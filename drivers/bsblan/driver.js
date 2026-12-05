'use strict';
const Homey = require('homey');
const { parseAddress, baseUrl, authHeaders } = require('../../lib/bsblan');
const { detect, capsFor, kindAvailable } = require('../../lib/detect');
const TITLES = require('../../lib/titles');
const enqueue = require('../../lib/queue');

// Lecture partagée (0.6.0) : une valeur lue par un appareil sert aux autres appareils du même BSB-LAN pendant 20 s
const CACHE_MS = 20000;

// Types d'appareils : Régulation, un appareil Statut par usage (lecture seule), puis les circuits de chauffage 2 et 3.
// Depuis la 0.3.0, seuls ceux que le régulateur sait alimenter sont proposés, avec leurs seules valeurs qui répondent.
// Leurs noms affichés sont dans locales/*.json (clé « kinds »), en anglais, français, allemand et néerlandais.
const KINDS = [
  { kind: 'control', cls: 'thermostat' }, // 0.6.0 : « heatpump » seulement si l'état PAC (8006) répond (voir plus bas)
  { kind: 'dhw', cls: 'sensor' },
  { kind: 'heating', cls: 'sensor' },
  { kind: 'cooling', cls: 'sensor' },
  // 0.4.1 : circuits de chauffage 2 et 3, un appareil par circuit détecté (réglages et état réunis)
  { kind: 'heating2', cls: 'thermostat' },
  { kind: 'heating3', cls: 'thermostat' },
];
const CIRCUIT = { heating2: 2, heating3: 3 };

module.exports = class BsbLanDriver extends Homey.Driver {
  async onPair(session) {
    let creds = null;
    let found = null;

    session.setHandler('login', async ({ username, password }) => {
      const { ip, user, pass } = parseAddress(username);
      if (!ip) throw new Error(this.homey.__('errors.address_missing'));
      const key = (password || '').trim() === '-' ? '' : (password || '').trim();
      const conn = { ip, passkey: key, user, pass };
      const read = async (ids) => {
        const res = await fetch(`${baseUrl(conn)}/JQ=${ids.join(',')}`, {
          headers: authHeaders(conn),
          signal: AbortSignal.timeout(30000),
        });
        if (res.status === 401) throw new Error(this.homey.__('errors.unauthorized'));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      };
      const first = await read([700]);
      if (!first['700']) throw new Error(this.homey.__('errors.unexpected_response'));
      // détection : quels paramètres répondent sur ce régulateur (quelques secondes)
      found = await detect(read, this.homey.clock.getTimezone());
      creds = { ip, key, user, pass };
      return true;
    });

    session.setHandler('list_devices', async () => KINDS.filter(({ kind }) => kindAvailable(kind, found)).map(({ kind, cls }) => {
      const caps = capsFor(kind, found);
      const dev = {
        name: `${this.homey.__('device_prefix')} – ${this.homey.__(`kinds.${kind}`)}`,
        class: kind === 'control' && found.ok.has(8006) ? 'heatpump' : cls,
        // l'appareil "Régulation" garde l'identifiant historique pour ne pas être ajouté en double
        data: { id: kind === 'control' ? `bsblan-${creds.ip}` : `bsblan-${creds.ip}-${kind}` },
        store: {
          ip: creds.ip, passkey: creds.key, user: creds.user, pass: creds.pass, kind, caps,
        },
        settings: {
          bsb_address: creds.ip,
          bsb_passkey: creds.key,
          bsb_user: creds.user,
          bsb_pass: creds.pass,
          // 0.6.0 : pour un nouvel appareil, le forçage eau chaude ne monte plus la consigne tant qu'on ne l'a pas choisi
          dhw_push_raise: false,
        },
        capabilities: kind === 'control' ? [...caps, 'measure_temperature'] : caps,
      };
      if (kind === 'control') {
        dev.capabilitiesOptions = {
          target_temperature: { min: 10, max: 35, step: 0.5, title: TITLES.target_temperature },
          measure_temperature: { title: TITLES.measure_temperature },
          'target_temperature.cooling': { min: 15, max: 35, step: 0.5, title: TITLES['target_temperature.cooling'] },
        };
      }
      if (CIRCUIT[kind]) {
        const t = (c) => TITLES[`${kind}:${c}`];
        dev.capabilitiesOptions = {
          target_temperature: { min: 10, max: 35, step: 0.5, title: t('target_temperature') },
          measure_temperature: { title: t('measure_temperature') },
          bsb_heating_mode: { title: t('bsb_heating_mode') },
          bsb_reduced_setpoint: { title: t('bsb_reduced_setpoint') },
        };
      }
      return dev;
    }));
  }

  // Lecture partagée (0.6.0). Plusieurs appareils lisent souvent les mêmes valeurs (températures, programmes…) presque
  // au même moment. On garde chaque réponse 20 s par adresse : seuls les numéros absents ou trop anciens sont demandés.
  // Le calcul se fait dans la file d'attente, pour que deux appareils qui lisent l'un après l'autre en profitent.
  readValues(origin, ids) {
    const ip = origin.getStore().ip;
    if (!this.cache) this.cache = new Map();
    if (!this.cache.has(ip)) this.cache.set(ip, new Map());
    const cache = this.cache.get(ip);
    return enqueue(ip, async () => {
      const now = Date.now();
      const missing = ids.filter((p) => !(cache.has(p) && now - cache.get(p).at < CACHE_MS));
      if (missing.length) {
        const json = await origin.fetchJson(`/JQ=${missing.join(',')}`);
        for (const p of missing) if (json[p]) cache.set(p, { e: json[p], at: Date.now() });
      }
      return Object.fromEntries(ids.filter((p) => cache.has(p)).map((p) => [p, cache.get(p).e]));
    });
  }

  // Oublie des valeurs gardées (après une écriture) : la lecture suivante les redemandera au BSB-LAN
  invalidate(ip, params) {
    const cache = this.cache && this.cache.get(ip);
    if (cache) for (const p of params) cache.delete(p);
  }

  // Les appareils qui parlent au même BSB-LAN (même adresse enregistrée)
  siblings(ip) {
    return this.getDevices().filter((d) => d.getStore().ip === ip);
  }

  // « Analyser à nouveau » (carte de flow) : refait la détection et ajoute aux appareils de ce BSB-LAN
  // les valeurs qui répondent désormais. Ne retire jamais rien : les valeurs muettes sont seulement signalées.
  async rescan(origin) {
    const found = await detect((ids) => origin.request(`/JQ=${ids.join(',')}`), this.homey.clock.getTimezone());
    const added = [];
    const lost = [];
    for (const d of this.siblings(origin.getStore().ip)) {
      const r = await d.applyDetection(found);
      added.push(...r.added);
      lost.push(...r.lost);
    }
    const lang = ['fr', 'de', 'nl'].includes(this.homey.i18n.getLanguage()) ? this.homey.i18n.getLanguage() : 'en';
    const names = [...new Set(lost)].map((c) => (TITLES[c] && TITLES[c][lang]) || c);
    const excerpt = this.homey.__('notifications.rescan', {
      added: added.length, lost: lost.length, list: names.length ? ` : ${names.join(', ')}` : '',
    });
    await this.homey.notifications.createNotification({ excerpt }).catch(this.error);
    this.log(excerpt);
    // 0.4.1 : un type d'appareil disponible mais pas encore ajouté (par exemple un 2e circuit) est signalé
    const have = new Set(this.siblings(origin.getStore().ip).map((d) => d.kind));
    const missing = KINDS.filter(({ kind }) => !have.has(kind) && kindAvailable(kind, found))
      .map(({ kind }) => this.homey.__(`kinds.${kind}`));
    if (missing.length) {
      const note = this.homey.__('notifications.new_kinds', { list: missing.join(', ') });
      await this.homey.notifications.createNotification({ excerpt: note }).catch(this.error);
      this.log(note);
    }
    return true;
  }
};
