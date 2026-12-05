'use strict';
// Outils communs pour parler à BSB-LAN (adresse, authentification, programmes horaires)

// Adresse saisie à l'ajout : « adresse », « adresse:port », ou « utilisateur:motdepasse@adresse[:port] »
// quand l'authentification HTTP (utilisateur et mot de passe) est activée dans BSB-LAN
function parseAddress(input) {
  let s = String(input || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  let user = '';
  let pass = '';
  const at = s.lastIndexOf('@');
  if (at >= 0) {
    const cred = s.slice(0, at);
    s = s.slice(at + 1);
    const i = cred.indexOf(':');
    user = i >= 0 ? cred.slice(0, i) : cred;
    pass = i >= 0 ? cred.slice(i + 1) : '';
  }
  return { ip: s, user, pass };
}

// Début de l'adresse web : http://adresse, suivi de /passkey s'il y en a un
function baseUrl({ ip, passkey }) {
  return `http://${ip}${passkey ? '/' + passkey : ''}`;
}

// En-tête d'authentification HTTP « Basic », seulement si un utilisateur est défini
function authHeaders({ user, pass }) {
  if (!user) return {};
  return { Authorization: `Basic ${Buffer.from(`${user}:${pass || ''}`).toString('base64')}` };
}

// Jour de la semaine dans le fuseau horaire du Homey : 0 = lundi … 6 = dimanche
function weekdayIndex(timeZone) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  try {
    const d = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(new Date());
    if (days.includes(d)) return days.indexOf(d);
  } catch (err) { /* fuseau inconnu : on prend l'heure du système */ }
  return (new Date().getDay() + 6) % 7;
}

// Programme horaire d'un jour, par exemple « 04:00-17:00 ##:##-##:## ##:##-##:## » : renvoie la plage n (1 à 3),
// ou « — » si elle n'est pas utilisée (##:##). Depuis la 0.5.0, en français, au format court : « 4h–17h », « 15h30–16h50 ».
function phaseText(value, n, lang = 'fr') {
  const part = String(value || '').trim().split(/\s+/)[n - 1];
  if (!part || part.includes('#')) return '—';
  const [start, end] = part.split('-');
  return `${shortTime(start, lang)}–${shortTime(end, lang)}`;
}

// « 05:00 » → « 5h », « 15:30 » → « 15h30 » (en anglais, l'heure reste « 05:00 »)
function shortTime(t, lang) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
  if (!m || lang !== 'fr') return t;
  return `${Number(m[1])}h${m[2] === '00' ? '' : m[2]}`;
}

module.exports = { parseAddress, baseUrl, authHeaders, weekdayIndex, phaseText };
