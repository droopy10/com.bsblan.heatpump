'use strict';
// Détection (0.3.0) : quels paramètres des tables répondent vraiment sur ce régulateur
const PARAMS = require('./params');
const { weekdayIndex } = require('./bsblan');

// Paramètres en écriture seule : ils ne se relisent jamais. On les garde si leur paramètre « témoin » répond
// (le forçage eau chaude 10019 se suit grâce à l'état eau chaude 8003).
const WRITE_ONLY = { 10019: 8003 };
// Un appareil Statut n'est proposé que si l'un de ses paramètres « clés » répond.
const KEY_PARAMS = { dhw: [8003, 8830], heating: [8000, 700], cooling: [8004] };
// Circuits de chauffage 2 et 3 (0.4.1) : le régulateur répond pour leur mode même s'ils ne sont pas raccordés,
// et leur état vaut alors « 0 » avec le texte « --- ». Un circuit n'est proposé que si son état a un vrai texte.
const CIRCUITS = { heating2: { state: 8001, mode: 1000 }, heating3: { state: 8002, mode: 1300 } };
const CHUNK = 15;          // numéros par requête : BSB-LAN lit chaque paramètre sur le bus, une à une
const RETRY_MS = 3000;     // deuxième essai pour les paramètres muets, au cas où ils n'étaient pas prêts

// Réponse utilisable : présente, sans erreur, ni « --- » ni vide (même règle que la lecture régulière)
function usable(e) {
  return !!e && !e.error && e.value !== '---' && e.value !== '' && e.value !== undefined;
}

// Numéro lu pour une ligne de table : pour un programme horaire (type « phase »), celui du jour
function lookupParam([param, , type], day) {
  return type === 'phase' ? param + day : param;
}

// readJQ(ids) doit renvoyer la réponse JSON de BSB-LAN pour ces numéros.
// Renvoie les numéros qui répondent (ok), ceux dont la réponse a en plus un vrai texte (active, 0.4.1) et le jour utilisé.
async function detect(readJQ, timeZone, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const day = weekdayIndex(timeZone);
  const all = [...new Set(Object.values(PARAMS).flat().map((m) => lookupParam(m, day)))]
    .filter((p) => !WRITE_ONLY[p]);
  const ok = new Set();
  const active = new Set(); // réponses qui ont aussi un vrai texte (pas « --- ») : sert aux états des circuits
  const ask = async (ids) => {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      const json = await readJQ(part);
      for (const p of part) {
        if (!usable(json[p])) continue;
        ok.add(p);
        if (String(json[p].desc || '').trim() !== '---') active.add(p);
      }
    }
  };
  await ask(all);
  const silent = all.filter((p) => !ok.has(p));
  if (silent.length) {
    await wait(RETRY_MS);
    await ask(silent);
  }
  return { ok, active, day };
}

// Capabilities d'un type d'appareil dont le paramètre a répondu
function capsFor(kind, { ok, day }) {
  return PARAMS[kind].filter((m) => {
    const p = lookupParam(m, day);
    return WRITE_ONLY[p] ? ok.has(WRITE_ONLY[p]) : ok.has(p);
  }).map((m) => m[1]);
}

// Faut-il proposer ce type d'appareil ?
function kindAvailable(kind, { ok, active }) {
  if (kind === 'control') return ok.has(700) || ok.has(710);
  const c = CIRCUITS[kind];
  if (c) return !!active && active.has(c.state) && ok.has(c.mode);
  return (KEY_PARAMS[kind] || []).some((p) => ok.has(p));
}

module.exports = { detect, capsFor, kindAvailable, usable };
