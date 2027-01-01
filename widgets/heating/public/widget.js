'use strict';
// Page du widget (0.7.0) : demande les valeurs à l'app toutes les 15 s et les affiche

const REFRESH = 15 * 1000;      // l'app répond de mémoire : BSB-LAN n'est pas sollicité
const RETRY = 5 * 1000;         // l'app ne répond pas (elle démarre peut-être)
const HOLD = 60 * 1000;         // après un appui, temps laissé au régulateur pour confirmer
const ERROR_TIME = 10 * 1000;   // durée d'affichage d'une erreur d'écriture

const el = (id) => document.getElementById(id);

// Homey appelle cette fonction quand la page est prête
function onHomeyReady(Homey) {
  const t = (key, tokens) => Homey.__(`widget.${key}`, tokens);
  let language = 'en';
  let timer = null;
  let height = 0;
  let ready = false;     // le widget est affiché par Homey
  let shown = false;     // des valeurs ont déjà été affichées
  let forcing = false;   // état affiché par le bouton
  let wanted = null;     // dernier appui pas encore confirmé : { on, until }
  let busy = false;      // écriture en cours
  let error = null;      // erreur d'écriture à afficher : { text, until }

  const text = (id, value) => { el(id).textContent = value || ''; el(id).hidden = !value; };
  const degrees = (v) => (typeof v === 'number'
    ? `${v.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°` : '–');
  const setpoint = (v) => (typeof v === 'number' ? t('setpoint', { value: degrees(v) }) : '');

  // La hauteur suit le contenu (un bloc absent, une alerte en plus)
  function fit() {
    const style = getComputedStyle(document.body);
    const h = Math.ceil(el('content').offsetHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom));
    if (h === height) return;
    height = h;
    if (ready) Homey.setHeight(h);
  }

  function showMessage(value) {
    text('message', value);
    fit();
  }

  function showButton() {
    el('force').textContent = t(forcing ? 'stop' : 'force');
    el('force').classList.toggle('on', forcing);
    el('force').disabled = busy;
  }

  function render(data) {
    language = data.language;
    const { heating, cooling, dhw, heatpump } = data;
    el('heating').hidden = !heating;
    el('cooling').hidden = !cooling;
    el('dhw').hidden = !dhw;
    el('heatpump').hidden = !heatpump;
    el('content').classList.toggle('stale', data.found && !data.reachable);

    // le chauffage ou le refroidissement à l'arrêt tient sur une ligne, sous celui qui est actif (0.8.0)
    el('heating').classList.toggle('off', !!data.heatingOff);
    el('cooling').classList.toggle('off', !!data.coolingOff);
    if (data.heatingOff) el('cooling').after(el('heating'));
    else el('heating').after(el('cooling'));

    if (heating) {
      text('heating-title', t('heating'));
      text('heating-off', data.heatingOff ? heating.mode : '');
      text('room', degrees(heating.room));
      text('room-setpoint', setpoint(heating.setpoint));
      text('outside-label', heating.outside === null ? '' : t('outside'));
      text('outside', heating.outside === null ? '' : degrees(heating.outside));
      text('heating-info', [heating.mode, ...heating.phases].filter(Boolean).join(' · '));
    }
    if (cooling) {
      text('cooling-title', t('cooling'));
      text('cooling-off', data.coolingOff ? cooling.mode : '');
      text('cooling-room', degrees(cooling.room));
      text('cooling-setpoint', setpoint(cooling.setpoint));
      // la température extérieure est déjà dans le bloc chauffage s'il est affiché en entier
      const outside = cooling.outside !== null && (!heating || data.heatingOff);
      text('cooling-outside-label', outside ? t('outside') : '');
      text('cooling-outside', outside ? degrees(cooling.outside) : '');
      text('cooling-info', [cooling.mode, ...cooling.phases].filter(Boolean).join(' · '));
      text('cooling-state', [cooling.state, cooling.pump ? t('cooling_pump') : ''].filter(Boolean).join(' · '));
    }
    if (dhw) {
      text('dhw-title', t('dhw'));
      text('dhw-temperature', degrees(dhw.temperature));
      text('dhw-setpoint', setpoint(dhw.setpoint));
      text('dhw-state', dhw.state);
      text('dhw-phases', dhw.phases.length ? t('today', { value: dhw.phases.join(' · ') }) : '');
      text('heater', dhw.heater ? t('heater') : '');
      // l'appui reste affiché tant que le régulateur ne l'a pas confirmé, une minute au plus
      if (wanted && (dhw.force === wanted.on || Date.now() > wanted.until)) wanted = null;
      forcing = wanted ? wanted.on : dhw.force === true;
      el('force').hidden = dhw.force === null;
      showButton();
    }
    if (heatpump) {
      text('heatpump-title', t('heatpump'));
      text('hp-state', heatpump.state);
      text('flow-label', heatpump.flow === null ? '' : t('flow'));
      text('flow', heatpump.flow === null ? '' : degrees(heatpump.flow));
      text('back-label', heatpump.back === null ? '' : t('return'));
      text('back', heatpump.back === null ? '' : degrees(heatpump.back));
    }

    if (error && Date.now() > error.until) error = null;
    if (!data.found) showMessage(t('no_device'));
    else if (error) showMessage(error.text);
    else if (!data.reachable) showMessage(t('unreachable'));
    else showMessage(heating || cooling || dhw || heatpump ? '' : t('no_value'));
  }

  async function refresh() {
    clearTimeout(timer);
    let delay = REFRESH;
    try {
      const data = await Homey.api('GET', '/');
      render(data);
      shown = data.found;
      if (!data.found) delay = RETRY;
    } catch (err) {
      console.error(err);
      delay = RETRY;
      if (shown) el('content').classList.add('stale');
      showMessage([t('no_answer'), err && err.message].filter(Boolean).join(' : '));
    }
    clearTimeout(timer);
    timer = setTimeout(refresh, delay);
  }

  // Appui sur « Forcer » ou « Arrêter »
  el('force').addEventListener('click', async () => {
    if (busy) return;
    try { Homey.hapticFeedback(); } catch (err) { /* pas d'écran tactile : pas de vibration */ }
    const on = !forcing;
    busy = true;
    error = null;
    wanted = { on, until: Infinity }; // pas de retour en arrière pendant l'écriture
    forcing = on;
    showButton();
    try {
      await Homey.api('POST', '/dhw-force', { on });
      wanted = { on, until: Date.now() + HOLD };
    } catch (err) {
      console.error(err);
      wanted = null;
      error = { text: err.message || t('no_answer'), until: Date.now() + ERROR_TIME };
    }
    busy = false;
    refresh();
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh().finally(() => {
    ready = true;
    Homey.ready({ height });
  });
}
