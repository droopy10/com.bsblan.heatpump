'use strict';
// Programmes horaires (0.4.0) : vérifier, écrire et lire les plages de confort.
// BSB-LAN donne un paramètre par jour (lundi … dimanche) dont la valeur ressemble à
// « 05:00-06:00 15:30-16:50 ##:##-##:## » : jusqu'à 3 plages, « ##:##-##:## » = plage non utilisée.

// Paramètre du lundi de chaque programme (le mardi est +1 … le dimanche +6)
const PROGRAM_BASE = {
  heating: 501, heating2: 521, heating3: 541, dhw: 561,
}; // circuits 2 et 3 : 0.4.1
// Refroidissement : le programme dépend de la ligne 907 du régulateur (Libération)
//   1 = programme horaire chauffage, 2 = programme refroidissement 1, 3 = 24h/24, 4 = programme horaire 5
const COOL_BY_907 = { 1: 'heating', 2: 471, 3: 'h24', 4: 601 };
// Jours proposés par la carte (0 = lundi … 6 = dimanche)
const DAYS = {
  all: [0, 1, 2, 3, 4, 5, 6],
  mon_fri: [0, 1, 2, 3, 4],
  sat_sun: [5, 6],
  mon: [0], tue: [1], wed: [2], thu: [3], fri: [4], sat: [5], sun: [6],
};
const MAX_SLOTS = 3;

// Erreur avec une clé de traduction (locales/…, rubrique « errors »)
function fail(key, data = {}) {
  return Object.assign(new Error(key), { key, data });
}

// « 05:30 » → 330 minutes ; null si l'heure n'est pas valable (24:00 est permis, comme sur le régulateur)
function toMinutes(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

// 330 → « 05:30 »
function toText(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

// Texte saisi dans la carte (« 05:00-06:00 15:30-16:50 ») → plages vérifiées, triées
function parseSlots(text) {
  const tokens = String(text || '').trim().split(/[\s,;]+/).filter((t) => t);
  if (!tokens.length || tokens.length > MAX_SLOTS) throw fail('slots_count');
  const slots = tokens.map((t) => {
    const [a, b] = t.split('-');
    const start = toMinutes(a || '');
    const end = toMinutes(b || '');
    if (start === null || end === null) throw fail('slot_format', { slot: t });
    if (start >= end) throw fail('slot_order', { slot: t });
    return { start, end };
  }).sort((x, y) => x.start - y.start);
  for (let i = 1; i < slots.length; i += 1) {
    if (slots[i].start < slots[i - 1].end) throw fail('slot_overlap');
  }
  return slots;
}

// Plages → texte écrit dans le régulateur (seulement les plages utilisées)
function formatSlots(slots) {
  return slots.map((s) => `${toText(s.start)}-${toText(s.end)}`).join(' ');
}

// Valeur lue sur BSB-LAN → plages (les « ##:##-##:## » et les morceaux illisibles sont ignorés)
function slotsFromValue(value) {
  return String(value || '').trim().split(/\s+/).map((t) => {
    const [a, b] = t.split('-');
    const start = toMinutes(a || '');
    const end = toMinutes(b || '');
    return start === null || end === null ? null : { start, end };
  }).filter((s) => s);
}

// Heure actuelle dans le fuseau du Homey, en minutes depuis minuit
function nowMinutes(timeZone) {
  try {
    const t = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone,
    }).format(new Date());
    const v = toMinutes(t);
    if (v !== null) return v;
  } catch (err) { /* fuseau inconnu : heure du système */ }
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

module.exports = {
  PROGRAM_BASE, COOL_BY_907, DAYS, fail, parseSlots, formatSlots, slotsFromValue, nowMinutes,
};
