'use strict';
const Homey = require('homey');
const PARAMS = require('../../lib/params');
const enqueue = require('../../lib/queue');
const TITLES = require('../../lib/titles');
const {
  parseAddress, baseUrl, authHeaders, weekdayIndex, phaseText,
} = require('../../lib/bsblan');
const { capsFor } = require('../../lib/detect');
const {
  PROGRAM_BASE, COOL_BY_907, DAYS, parseSlots, formatSlots, slotsFromValue, nowMinutes,
} = require('../../lib/schedule');

const CONN_KEYS = ['bsb_address', 'bsb_passkey', 'bsb_user', 'bsb_pass']; // réglages de connexion (0.3.0)
// Programme horaire du refroidissement (0.3.1) : réglage 907 du régulateur → programme lu (lundi = …)
const COOL_RELEASE = { 1: 'hc1', 2: 'cc1', 3: 'h24', 4: 'tp5' };
const COOL_BASE = { hc1: 501, cc1: 471, tp5: 601 };
const ALL_DAY = '00:00-24:00 ##:##-##:## ##:##-##:##';         // « 24h/24 » : une seule phase, toute la journée
const MODE_CAPS = ['bsb_heating_mode', 'bsb_dhw_mode', 'bsb_cooling_mode']; // modes (listes lues par /JC)
// Appareils qui ont des réglages : « Régulation » et, depuis la 0.4.1, les circuits de chauffage 2 et 3
const SETTING_KINDS = ['control', 'heating2', 'heating3'];
// 0.5.0 : une tuile courte par plage (1, 2 et 3). Anciennes tuiles à remplacer : phases 1 et 2 (0.2.0 à 0.4.0)
// et « Programme du jour » (0.4.1). Le groupe donne le programme : dhw, heat, cool, hc2 ou hc3.
const OLD_PROGRAM_CAP = /^bsb_(dhw|heat|cool|hc2|hc3)_(phase[12]|program_today)$/;
// Paramètres personnalisés (0.5.0) : au plus 20 par appareil, lus en lecture seule
const CUSTOM_MAX = 20;
// Le même texte dans toutes les langues de l'app (noms donnés par BSB-LAN, dans sa propre langue)
const same = (text) => ({ en: text, fr: text, de: text, nl: text });
// Température ambiante envoyée au régulateur, par appareil (0.6.0 : circuits 2 et 3)
const ROOM_PARAM = { control: 10000, heating2: 10001, heating3: 10002 };

const TIMEOUT_MS = 20000;            // BSB-LAN (ESP32/Arduino) peut être lent à répondre
const FAILS_BEFORE_UNAVAILABLE = 3;  // n'afficher "injoignable" qu'après plusieurs échecs d'affilée
const DEFAULT_PUSH_SETPOINT = 58;           // consigne eau chaude (1610) pendant un forçage, si le réglage est vide
const PUSH_START_TIMEOUT_MS = 10 * 60000;   // forçage jamais vu actif : consigne remise après 10 min
const PUSH_MAX_MS = 4 * 3600000;            // sécurité : consigne remise au plus tard après 4 h

module.exports = class BsbLanDevice extends Homey.Device {
  async onInit() {
    // les appareils ajoutés avant l'arrivée des 3 types sont des appareils "Régulation"
    this.kind = this.getStore().kind || 'control';
    await this.migrateCaps();
    this.loadMap();
    this.failures = 0;
    // réglages de connexion encore vides (appareil ajouté avant la 0.3.0) : on les remplit avec le store
    if (!this.getSetting('bsb_address')) await this.setSettings(this.connSettings(this.getStore())).catch(this.error);
    this.coolRelease = this.getStoreValue('coolRelease') || 1; // dernière valeur lue du 907 (1 = programme chauffage)
    this.enumCodes = this.getStoreValue('enumCodes') || {};    // codes des modes acceptés par le régulateur
    this.polling = false;

    // met à jour les titres affichés (avec le numéro de paramètre) et retire les anciennes valeurs
    await this.applyTitles();

    // ajoute les capabilities apparues dans une nouvelle version de l'app
    for (const [, cap] of this.map) {
      if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    }
    if (this.kind === 'control' && !this.hasCapability('measure_temperature')) {
      await this.addCapability('measure_temperature').catch(this.error);
    }
    // 0.6.0 : les titres propres (circuits 2 et 3) s'appliquent aussi aux valeurs qui viennent d'être ajoutées
    await this.applyTitles();
    await this.applyCoolingThermostatOptions();
    // « Forçage eau chaude » resté sur actif alors qu'aucun forçage n'est suivi (avant la 0.1.17) : remis sur inactif
    if (this.kind === 'control' && this.getCapabilityValue('bsb_dhw_force') === true && !this.getStoreValue('dhwRestore')) {
      await this.updateValue('bsb_dhw_force', 'bool', false);
    }
    for (const [, cap, type, writable] of this.map) {
      if (writable) this.registerCapabilityListener(cap, (value) => this.writeParam(cap, value).then(() => this.updateValue(cap, type, value)));
    }

    this.startPolling();
    this.poll();
    if (SETTING_KINDS.includes(this.kind)) this.loadModeValues().catch((err) => this.error(`Lecture des modes : ${err.message}`));
  }

  // Un appareil ajouté avec la détection garde sa liste de valeurs (« caps »). Depuis la 0.5.0, les anciennes tuiles
  // de programme horaire y sont remplacées par les trois tuiles « Plage 1, 2 et 3 du jour »
  async migrateCaps() {
    const caps = this.getStoreValue('caps');
    if (!Array.isArray(caps)) return;
    const out = [...new Set(caps.flatMap((c) => {
      const m = OLD_PROGRAM_CAP.exec(c);
      return m ? [1, 2, 3].map((n) => `bsb_${m[1]}_phase${n}`) : [c];
    }))];
    // n'écrit dans le store que si la liste change (une seule fois, au premier démarrage en 0.5.0)
    if (out.length !== caps.length || out.some((c, i) => c !== caps[i])) await this.setStoreValue('caps', out);
  }

  // Titre d'une valeur pour ce type d'appareil : un circuit 2 ou 3 a ses propres titres pour les valeurs partagées ;
  // un paramètre personnalisé (0.5.0) garde le nom donné par BSB-LAN
  titleOf(cap) {
    const custom = (this.getStoreValue('custom') || []).find((c) => c.cap === cap);
    return TITLES[`${this.kind}:${cap}`] || TITLES[cap] || (custom && custom.title);
  }

  // Paramètres personnalisés (0.5.0) : le réglage « Paramètres supplémentaires » contient des numéros BSB
  // (« 8326, 8456 »). Chacun devient une tuile en lecture seule, avec le nom et l'unité donnés par BSB-LAN :
  // un nombre (measure_bsb_custom.pNNNN, avec graphique) ou un texte (bsb_custom_text.pNNNN).
  async setCustomParams(text) {
    const params = [...new Set(String(text || '').split(/[\s,;]+/).filter(Boolean))];
    const wrong = params.filter((p) => !/^\d{1,5}$/.test(p));
    if (wrong.length) throw new Error(this.homey.__('errors.custom_format', { list: wrong.join(', ') }));
    if (params.length > CUSTOM_MAX) throw new Error(this.homey.__('errors.custom_count', { max: CUSTOM_MAX }));
    // on interroge BSB-LAN : un numéro inconnu du régulateur est refusé (le réglage n'est alors pas enregistré)
    const json = params.length ? await this.request(`/JQ=${params.join(',')}`) : {};
    const unknown = params.filter((p) => !json[p] || json[p].error || !String(json[p].name || '').trim());
    if (unknown.length) throw new Error(this.homey.__('errors.custom_unknown', { list: unknown.join(', ') }));
    const custom = params.map((p) => {
      const e = json[p];
      // famille « VALS » = un nombre ; les versions de BSB-LAN sans ce champ donnent seulement dataType (0 = nombre)
      const isNumber = e.dataType_family ? e.dataType_family === 'VALS' : e.dataType === 0;
      return {
        param: Number(p),
        cap: isNumber ? `measure_bsb_custom.p${p}` : `bsb_custom_text.p${p}`,
        type: isNumber ? 'number' : 'state',
        title: same(`${e.name} (${p})`),
        unit: isNumber ? String(e.unit || '') : '',
      };
    });
    // tuiles retirées (numéro enlevé du réglage), puis tuiles ajoutées avec leur titre et leur unité
    const keep = custom.map((c) => c.cap);
    for (const c of this.getStoreValue('custom') || []) {
      if (!keep.includes(c.cap) && this.hasCapability(c.cap)) await this.removeCapability(c.cap).catch(this.error);
    }
    for (const c of custom) {
      if (!this.hasCapability(c.cap)) await this.addCapability(c.cap).catch(this.error);
      const opts = { title: c.title };
      if (c.unit) opts.units = same(c.unit);
      await this.setCapabilityOptions(c.cap, opts).catch(this.error);
    }
    await this.setStoreValue('custom', custom);
    this.loadMap();
    this.log(`Paramètres personnalisés : ${params.join(', ') || 'aucun'}`);
    this.homey.setTimeout(() => this.poll(), 1000);
  }

  // 0.3.1 : lit dans le régulateur la liste des choix de chaque mode (/JC). Si les codes sont ceux de l'app, rien ne change.
  // Sinon (autre régulateur), les tuiles prennent les choix du régulateur. Dans tous les cas, les codes sont gardés
  // pour refuser clairement un mode inconnu (writeParam).
  async loadModeValues() {
    const caps = MODE_CAPS.filter((c) => this.paramByCap[c]);
    if (!caps.length) return;
    const json = await this.request(`/JC=${caps.map((c) => this.paramByCap[c]).join(',')}`);
    for (const cap of caps) {
      const e = json[this.paramByCap[cap]];
      const list = e && e.possibleValues;
      if (!Array.isArray(list) || !list.length) continue;
      const codes = list.map((v) => String(v.enumValue));
      this.enumCodes[cap] = codes;
      const mine = ((this.homey.manifest.capabilities[cap] || {}).values || []).map((v) => v.id);
      const same = codes.length === mine.length && codes.every((c) => mine.includes(c));
      if (!same) {
        const values = list.map((v) => ({ id: String(v.enumValue), title: same(v.desc) }));
        await this.setCapabilityOptions(cap, { ...this.getCapabilityOptions(cap), values, title: this.titleOf(cap) }).catch(this.error);
        this.log(`Mode ${cap} : choix du régulateur (${codes.join(', ')}) au lieu de ceux de l'app (${mine.join(', ')})`);
      }
    }
    await this.setStoreValue('enumCodes', this.enumCodes);
  }

  // Table de l'appareil. Depuis la 0.3.0, un appareil ajouté avec la détection garde dans son store (« caps »)
  // la liste des valeurs qui répondaient : on ne lit que celles-là. Les appareils plus anciens gardent la table complète.
  loadMap() {
    const full = PARAMS[this.kind];
    const caps = this.getStoreValue('caps');
    this.map = Array.isArray(caps) ? full.filter((m) => caps.includes(m[1])) : full;
    // 0.5.0 : les paramètres personnalisés de cet appareil s'ajoutent à la table (lecture seule)
    const custom = this.getStoreValue('custom') || [];
    this.map = [...this.map, ...custom.map((c) => [c.param, c.cap, c.type, 0])];
    this.paramByCap = Object.fromEntries(this.map.map(([p, c]) => [c, p]));
  }

  get base() {
    return baseUrl(this.getStore());
  }

  // Numéro réellement lu pour une ligne de la table : pour un programme horaire (type « phase »),
  // celui du jour, à partir du paramètre du lundi (501 = lundi … 507 = dimanche). Pour le refroidissement,
  // le réglage « programme horaire » peut désigner le programme refroidissement 1 (471 = lundi … 477 = dimanche).
  paramOf([param, cap, type]) {
    if (type !== 'phase') return param;
    let base = param;
    if (cap.startsWith('bsb_cool_phase')) {
      const src = this.coolSource();
      if (src === 'h24') return null; // 24h/24 : rien à lire
      base = COOL_BASE[src] || param;
    }
    return base + weekdayIndex(this.homey.clock.getTimezone());
  }

  // Programme horaire du refroidissement : toujours celui indiqué par la ligne 907 du régulateur (0.4.0)
  coolSource() {
    return COOL_RELEASE[this.coolRelease] || 'hc1';
  }

  get coolAuto() {
    return this.kind === 'cooling';
  }

  // Réglages du forçage eau chaude (appareil Régulation) : monter la consigne ou non, et à quelle valeur
  get pushSetpoint() {
    const v = Number(this.getSetting('dhw_push_setpoint'));
    return Number.isFinite(v) && v > 0 ? v : DEFAULT_PUSH_SETPOINT;
  }

  get pushRaise() {
    return this.getSetting('dhw_push_raise') !== false;
  }

  startPolling() {
    if (this.timer) this.homey.clearInterval(this.timer);
    const s = (this.getSetting('interval') || 60) * 1000;
    this.timer = this.homey.setInterval(() => this.poll(), s);
  }

  async onSettings({ newSettings, changedKeys }) {
    if (changedKeys.some((k) => CONN_KEYS.includes(k))) await this.changeConnection(newSettings);
    if (changedKeys.includes('custom_params')) await this.setCustomParams(newSettings.custom_params);
    if (changedKeys.includes('interval')) setTimeout(() => this.startPolling(), 100);
  }

  // Valeurs des réglages de connexion à partir d'une connexion { ip, passkey, user, pass }
  connSettings({ ip, passkey, user, pass }) {
    return {
      bsb_address: ip || '', bsb_passkey: passkey || '', bsb_user: user || '', bsb_pass: pass || '',
    };
  }

  // Nouvelle adresse, passkey, utilisateur ou mot de passe (0.3.0) : on teste d'abord la connexion.
  // Si le test échoue, l'erreur est affichée et Homey garde les anciens réglages.
  // Sinon, la connexion est enregistrée dans tous les appareils de ce BSB-LAN (même adresse d'origine).
  async changeConnection(s) {
    const parsed = parseAddress(s.bsb_address);
    if (!parsed.ip) throw new Error(this.homey.__('errors.address_missing'));
    const conn = {
      ip: parsed.ip,
      passkey: String(s.bsb_passkey || '').trim(),
      user: parsed.user || String(s.bsb_user || '').trim(),
      pass: parsed.user ? parsed.pass : String(s.bsb_pass || ''),
    };
    let json;
    try {
      const res = await fetch(`${baseUrl(conn)}/JQ=700`, { headers: authHeaders(conn), signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 401) throw new Error(this.homey.__('errors.unauthorized'));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      json = await res.json();
    } catch (err) {
      throw new Error(this.homey.__('errors.connection_failed', { msg: err.message }));
    }
    if (!json['700']) throw new Error(this.homey.__('errors.unexpected_response'));
    const oldIp = this.getStore().ip;
    for (const d of this.driver.getDevices()) {
      if (d.getStore().ip === oldIp) await d.applyConnection(conn, d !== this);
    }
    this.log(`Connexion modifiée : ${oldIp} → ${conn.ip}`);
  }

  // Enregistre une connexion dans cet appareil (et dans ses réglages s'il ne s'agit pas de celui qu'on modifie)
  async applyConnection(conn, updateSettings) {
    for (const k of ['ip', 'passkey', 'user', 'pass']) await this.setStoreValue(k, conn[k]);
    if (updateSettings) await this.setSettings(this.connSettings(conn)).catch(this.error);
    this.homey.setTimeout(() => this.poll(), 1000);
  }

  // « Analyser à nouveau » (0.3.0) : ajoute les valeurs qui répondent désormais, ne retire jamais rien.
  // Renvoie les valeurs ajoutées et celles qui ne répondent plus (conservées).
  async applyDetection(found) {
    const want = capsFor(this.kind, found);
    const stored = this.getStoreValue('caps');
    const current = Array.isArray(stored) ? stored : PARAMS[this.kind].map((m) => m[1]);
    const added = want.filter((c) => !current.includes(c));
    const lost = current.filter((c) => !want.includes(c));
    if (added.length) {
      await this.setStoreValue('caps', [...current, ...added]);
      this.loadMap();
      for (const [, cap, type, writable] of this.map) {
        if (!added.includes(cap)) continue;
        if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
        if (writable) this.registerCapabilityListener(cap, (value) => this.writeParam(cap, value).then(() => this.updateValue(cap, type, value)));
      }
      this.homey.setTimeout(() => this.poll(), 1000);
    }
    return { added, lost };
  }

  async onDeleted() {
    if (this.timer) this.homey.clearInterval(this.timer);
  }

  // Une seule requête à la fois vers un même BSB-LAN (tous appareils confondus)
  request(path, options) {
    return enqueue(this.getStore().ip, () => this.fetchJson(path, options));
  }

  // GET/POST JSON avec timeout long et une nouvelle tentative après 3 s
  async fetchJson(path, options = {}) {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const headers = { ...authHeaders(this.getStore()), ...(options.headers || {}) };
        const res = await fetch(`${this.base}${path}`, { ...options, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.status === 401) throw new Error(this.homey.__('errors.unauthorized'));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        lastErr = err;
        if (attempt === 0) await new Promise((r) => this.homey.setTimeout(r, 3000));
      }
    }
    throw lastErr;
  }

  async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      // pendant un forçage, l'appareil Régulation lit aussi l'état eau chaude (8003) pour en voir la fin
      const restore = this.kind === 'control' ? this.getStoreValue('dhwRestore') : null;
      const ids = [...new Set(this.map.map((m) => this.paramOf(m)))].filter((p) => p !== null);
      if (restore && !ids.includes(8003)) ids.push(8003);
      if (this.coolAuto) ids.push(907); // programme qui libère le refroidissement
      // 0.6.0 : lecture partagée entre les appareils de ce BSB-LAN (une valeur lue il y a moins de 20 s n'est pas relue)
      const json = await this.driver.readValues(this, ids);

      for (const entry of this.map) {
        const [, cap, type, , match] = entry;
        const p = this.paramOf(entry);
        const e = p === null ? { value: ALL_DAY } : json[p];
        if (!e || e.error || e.value === '---' || e.value === '' || e.value === undefined) continue;

        let v;
        if (type === 'number') v = parseFloat(e.value);
        else if (type === 'bool') v = match ? new RegExp(match, 'i').test(e.desc || e.value) : parseInt(e.value, 10) === 1;
        else if (type === 'enum') v = String(parseInt(e.value, 10));
        else if (type === 'state') v = e.desc && e.desc !== '' ? String(e.desc) : String(e.value);
        else if (type === 'phase') v = phaseText(e.value, match, this.homey.i18n.getLanguage());
        else if (type === 'generic') {
          v = `${e.value}${e.unit ? ' ' + e.unit : ''}`;
          if (e.name) await this.setCapabilityOptions(cap, { title: same(e.name) }).catch(() => {});
        } else v = String(e.value); // text

        if (!(typeof v === 'number' && Number.isNaN(v))) {
          const prev = this.getCapabilityValue(cap);
          await this.setCapabilityValue(cap, v).catch(this.error);
          if (prev !== null && prev !== v) this.fireTriggers(cap, type, prev, v);
        }
      }
      if (restore) await this.checkDhwRestore(restore, json[8003]);
      // 907 lu (refroidissement en automatique) : s'il a changé, on le garde et on relit tout de suite les bonnes phases
      const rel = this.coolAuto && json[907] && parseInt(json[907].value, 10);
      if (rel && rel !== this.coolRelease) {
        this.coolRelease = rel;
        await this.setStoreValue('coolRelease', rel);
        this.homey.setTimeout(() => this.poll(), 1000);
      }
      this.failures = 0;
      if (!this.getAvailable()) await this.setAvailable();
    } catch (err) {
      this.failures += 1;
      this.error(`Lecture échouée (${this.failures}/${FAILS_BEFORE_UNAVAILABLE}) : ${err.message}`);
      if (this.failures >= FAILS_BEFORE_UNAVAILABLE) {
        await this.setUnavailable(this.homey.__('errors.unreachable', { msg: err.message })).catch(() => {});
      }
    } finally {
      this.polling = false;
    }
  }

  // Cartes "Quand" : déclenchées quand une valeur lue sur BSB-LAN change
  fireTriggers(cap, type, prev, value) {
    const state = { cap, prev, value };
    const go = (id, tokens = {}) => this.homey.flow.getDeviceTriggerCard(id).trigger(this, tokens, state).catch(this.error);
    if (type === 'number') {
      go('value_changed', { value });
      go('value_above', { value });
      go('value_below', { value });
    } else if (type === 'enum') go('mode_changed', { value });
    else if (type === 'bool') go('flag_changed');
    else go('text_changed', { text: String(value) });
  }

  // Valeurs proposées dans les listes déroulantes des cartes de flow
  listCaps(types, lang, writableOnly) {
    return this.map
      // le thermostat de la tuile est un doublon de « Consigne refroidissement (902) » : pas proposé dans les listes
      .filter(([, cap, type, writable]) => cap !== 'target_temperature.cooling'
        && types.includes(type) && (!writableOnly || writable))
      .map(([, cap]) => ({ id: cap, name: (this.titleOf(cap) && this.titleOf(cap)[lang]) || cap }));
  }

  // Écrit un paramètre puis met à jour la tuile (utilisé par les cartes "Alors")
  async setParam(cap, value) {
    if (!this.paramByCap[cap]) throw new Error(this.homey.__('errors.no_such_setting'));
    await this.writeParam(cap, value);
    const type = (this.map.find((m) => m[1] === cap) || [])[2];
    const v = type === 'number' ? Number(value) : type === 'bool' ? !!value : String(value);
    await this.updateValue(cap, type, v);
    return true;
  }

  async writeParam(cap, value) {
    // mode inconnu du régulateur (codes lus par /JC, 0.3.1) : on refuse plutôt que d'envoyer une valeur au hasard
    const codes = this.enumCodes[cap];
    if (codes && !codes.includes(String(value))) throw new Error(this.homey.__('errors.mode_unknown', { value, codes: codes.join(', ') }));
    // consigne eau chaude réglée à la main pendant un forçage : on garde ce choix, pas de retour automatique
    if (cap === 'bsb_dhw_setpoint') await this.cancelDhwRestore();
    // forçage demandé : on suit le forçage jusqu'à sa fin, et la consigne monte d'abord (58 °C par défaut, voir les réglages)
    if (cap === 'bsb_dhw_force' && value === true) await this.raiseDhwForPush();
    await this.sendParam(this.paramByCap[cap], value);
    // forçage arrêté à la main : fin du suivi et consigne d'origine remise tout de suite
    if (cap === 'bsb_dhw_force' && value === false) await this.endDhwPush('forçage arrêté à la main');
    this.homey.setTimeout(() => this.poll(), 3000);
  }

  // Message traduit pour une erreur de lib/schedule.js (sinon l'erreur telle quelle)
  scheduleError(err) {
    return err.key ? new Error(this.homey.__(`errors.${err.key}`, err.data)) : err;
  }

  // Paramètre du lundi d'un programme (0.4.0). Pour le refroidissement, on lit la ligne 907 du régulateur :
  // il peut suivre le programme chauffage (« heating »), être libéré 24h/24 (« h24 »), ou avoir son propre programme.
  async programBase(program) {
    if (program !== 'cooling') return PROGRAM_BASE[program];
    const json = await this.request('/JQ=907');
    const rel = parseInt(json['907'] && json['907'].value, 10);
    return COOL_BY_907[rel] || 'heating';
  }

  // Carte « Régler le programme horaire » (0.4.0) : écrit les plages pour les jours choisis, puis relit pour vérifier
  async setTimeProgram(program, days, text) {
    let slots;
    try { slots = parseSlots(text); } catch (err) { throw this.scheduleError(err); }
    const base = await this.programBase(program);
    if (base === 'h24') throw new Error(this.homey.__('errors.cooling_24h'));
    if (base === 'heating') throw new Error(this.homey.__('errors.cooling_uses_heating'));
    const value = formatSlots(slots);
    const params = (DAYS[days] || []).map((d) => base + d);
    if (!params.length) throw new Error(this.homey.__('errors.no_such_setting'));
    for (const p of params) await this.sendParam(p, value);
    // relecture : chaque jour doit avoir exactement les plages demandées
    const json = await this.request(`/JQ=${params.join(',')}`);
    const bad = params.filter((p) => formatSlots(slotsFromValue(json[p] && json[p].value)) !== value);
    if (bad.length) throw new Error(this.homey.__('errors.program_check', { params: bad.join(', ') }));
    this.log(`Programme ${program} (${params.join(', ')}) : ${value}`);
    // les appareils Statut de ce BSB-LAN relisent leurs phases du jour
    for (const d of this.driver.siblings(this.getStore().ip)) this.homey.setTimeout(() => d.poll(), 1000);
    return true;
  }

  // Carte « … est dans une phase de confort » (0.4.0) : lit le programme du jour et compare avec l'heure actuelle
  async inComfortPhase(program) {
    let base = await this.programBase(program);
    if (base === 'h24') return true;
    if (base === 'heating') base = PROGRAM_BASE.heating;
    const tz = this.homey.clock.getTimezone();
    const p = base + weekdayIndex(tz);
    const json = await this.request(`/JQ=${p}`);
    const now = nowMinutes(tz);
    return slotsFromValue(json[p] && json[p].value).some((s) => s.start <= now && now < s.end);
  }

  // Envoie une valeur à un paramètre BSB (message SET)
  async sendParam(param, value) {
    const v = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    this.driver.invalidate(this.getStore().ip, [param]); // la prochaine lecture relira ce paramètre
    const json = await this.request('/JS', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Parameter: String(param), Value: String(v), Type: '1' }),
    });
    const status = json[param] && json[param].status;
    if (status !== 1) throw new Error(this.homey.__('errors.write_refused', { param, status }));
  }

  // Début d'un forçage : on note le départ (pour en voir la fin) et la consigne à remettre, puis on monte la consigne
  async raiseDhwForPush() {
    const target = this.pushSetpoint;      // 58 °C par défaut, réglable dans les réglages de l'appareil
    const pending = this.getStoreValue('dhwRestore');
    const current = this.getCapabilityValue('bsb_dhw_setpoint');
    // consigne à remettre après : celle d'un forçage précédent pas terminé, sinon l'actuelle si elle est sous la cible
    let value = null;
    if (pending) value = typeof pending.value === 'number' ? pending.value : null;
    else if (this.pushRaise && typeof current === 'number' && current < target) value = current;
    await this.setStoreValue('dhwRestore', { value, since: Date.now(), seen: false });
    // réglage « monter la consigne » décoché, rien à remettre ou consigne déjà assez haute : on ne change rien
    if (!this.pushRaise || value === null || current >= target) return;
    await this.sendParam(1610, target);
    await this.updateValue('bsb_dhw_setpoint', 'number', target);
    this.log(`Forçage : consigne eau chaude ${current} → ${target} °C`);
  }

  // À chaque lecture pendant un forçage : regarde avec l'état 8003 si le forçage est terminé
  async checkDhwRestore(restore, e) {
    const age = Date.now() - restore.since;
    if (e && !e.error) {
      const active = /push/i.test(e.desc || e.value || '');
      if (active && !restore.seen) {
        restore.seen = true;
        await this.setStoreValue('dhwRestore', restore);
      }
      if (restore.seen && !active) return this.endDhwPush('forçage terminé');
      if (!restore.seen && age > PUSH_START_TIMEOUT_MS) return this.endDhwPush('forçage jamais vu actif après 10 min');
    }
    if (age > PUSH_MAX_MS) return this.endDhwPush('délai de sécurité de 4 h');
    return null;
  }

  // Fin du forçage : « Forçage eau chaude » repasse sur inactif (cartes « Quand » déclenchées), consigne d'origine remise
  async endDhwPush(reason) {
    const restore = this.getStoreValue('dhwRestore');
    if (!restore) return;
    await this.updateValue('bsb_dhw_force', 'bool', false);
    try {
      if (typeof restore.value === 'number') {
        await this.sendParam(1610, restore.value);
        await this.updateValue('bsb_dhw_setpoint', 'number', restore.value);
      }
      await this.unsetStoreValue('dhwRestore');
      this.log(typeof restore.value === 'number'
        ? `Forçage terminé (${reason}) : consigne eau chaude remise à ${restore.value} °C`
        : `Forçage terminé (${reason})`);
    } catch (err) {
      this.error(`Remise de la consigne eau chaude échouée, nouvel essai à la prochaine lecture : ${err.message}`);
    }
  }

  // Consigne réglée à la main pendant un forçage : plus de retour automatique, mais on suit toujours la fin du forçage
  async cancelDhwRestore() {
    const restore = this.getStoreValue('dhwRestore');
    if (restore && typeof restore.value === 'number') {
      await this.setStoreValue('dhwRestore', { ...restore, value: null });
      this.log('Consigne eau chaude modifiée à la main : pas de retour automatique après le forçage');
    }
  }

  // Envoie la température ambiante au régulateur : message INF (Type 0 dans l'API JSON : 0 = INF, 1 = SET).
  // Circuit 1 depuis « Régulation » (paramètre 10000) ; depuis la 0.6.0, circuits 2 et 3 depuis leur appareil (10001, 10002)
  async sendRoomTemperature(temperature) {
    const param = ROOM_PARAM[this.kind];
    if (!param) throw new Error(this.homey.__('errors.control_only'));
    const t = Math.round(Number(temperature) * 10) / 10;
    if (!Number.isFinite(t) || t < 0 || t > 50) throw new Error(this.homey.__('errors.invalid_temperature', { value: temperature }));
    const json = await this.request('/JS', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Parameter: String(param), Value: String(t), Type: '0' }),
    });
    const status = json[param] && json[param].status;
    if (status !== 1) throw new Error(this.homey.__('errors.send_refused', { param, status }));
    // « Régulation » affiche la valeur envoyée ; un circuit 2 ou 3 relira sa température ambiante (8770, 8800)
    if (this.kind === 'control') await this.setCapabilityValue('measure_temperature', t).catch(this.error);
    else {
      this.driver.invalidate(this.getStore().ip, [this.paramByCap.measure_temperature]);
      this.homey.setTimeout(() => this.poll(), 3000);
    }
    return true;
  }

  // Met à jour la tuile et déclenche les cartes « Quand » si la valeur a changé (réglage fait depuis Homey ou un flow)
  async updateValue(cap, type, v) {
    const prev = this.getCapabilityValue(cap);
    await this.setCapabilityValue(cap, v).catch(this.error);
    if (prev !== null && prev !== v) this.fireTriggers(cap, type, prev, v);
  }

  // Titres des tuiles standard (avec le n° de paramètre) ; retire aussi une ancienne valeur supprimée
  async applyTitles() {
    // retire les valeurs qui ne sont plus prévues dans la table de l'appareil. Depuis la 0.2.0, cela concerne aussi
    // « Régulation » : sa page de valeurs en lecture seule (905, 501, 561, 8830) est passée dans les appareils Statut
    const keep = new Set(this.map.map((m) => m[1]));
    if (this.kind === 'control') keep.add('measure_temperature');
    for (const cap of this.getCapabilities()) if (!keep.has(cap)) await this.removeCapability(cap).catch(this.error);
    // tuiles standard, et valeurs partagées par les circuits 2 et 3 (0.4.1) : titre avec le bon n° de paramètre
    for (const cap of this.getCapabilities()) {
      const own = TITLES[`${this.kind}:${cap}`];
      if (!own && !['target_temperature', 'measure_temperature'].includes(cap)) continue;
      const title = this.titleOf(cap);
      if (title) await this.setCapabilityOptions(cap, { ...this.getCapabilityOptions(cap), title }).catch(this.error);
    }
  }

  // Thermostat refroidissement (902) : plage et titre, appliqués aussi aux appareils déjà ajoutés
  async applyCoolingThermostatOptions() {
    const cap = 'target_temperature.cooling';
    if (!this.hasCapability(cap)) return;
    await this.setCapabilityOptions(cap, {
      min: 15, max: 35, step: 0.5, title: TITLES[cap],
    }).catch(this.error);
  }
};
