'use strict';
// Données du widget (0.7.0) : rassemble les valeurs déjà lues par les appareils, sans rien demander de plus à BSB-LAN

const REREAD_MS = 4000; // après un forçage lancé ou arrêté : délai avant de relire l'état de l'eau chaude

// Les appareils du BSB-LAN affiché : celui de l'appareil « Régulation », sinon celui du premier appareil trouvé
function devicesOf(homey) {
  const driver = homey.drivers.getDriver('bsblan');
  const all = driver.getDevices();
  const control = all.find((d) => d.kind === 'control');
  const first = control || all[0];
  return { driver, control, devices: first ? driver.siblings(first.getStore().ip) : [] };
}

// Valeur d'un appareil, ou null s'il n'existe pas, n'a pas cette valeur ou ne l'a pas encore lue
function read(device, cap) {
  const v = device && device.hasCapability(cap) ? device.getCapabilityValue(cap) : null;
  return v === undefined ? null : v;
}

// Nom du mode dans la langue du Homey : choix donnés par le régulateur s'ils diffèrent (0.3.1), sinon ceux de l'app
function modeTitle(homey, device, cap) {
  const id = read(device, cap);
  if (id === null) return null;
  let own = null;
  try { own = device.getCapabilityOptions(cap).values; } catch (err) { /* aucune option enregistrée : Homey lève une erreur */ }
  const list = own || homey.manifest.capabilities[cap].values;
  const choice = list.find((v) => v.id === id);
  return choice ? choice.title[homey.i18n.getLanguage()] || choice.title.en : null;
}

// Un bloc dont aucune valeur n'est connue n'est pas affiché
function block(values) {
  const empty = (v) => v === null || (Array.isArray(v) && !v.length);
  return Object.values(values).every(empty) ? null : values;
}

// Chauffage ou refroidissement à l'arrêt (0.8.0) : mode 0, « Protection ». Sans appareil Régulation, on ne connaît que
// le texte du mode donné par BSB-LAN, dans la langue réglée sur l'adaptateur.
function isOff(control, cap, text) {
  const id = read(control, cap);
  return id !== null ? id === '0' : /prote[ck]|schutz|beveilig/i.test(text || '');
}

function summary(homey) {
  const { control, devices } = devicesOf(homey);
  const language = homey.i18n.getLanguage();
  if (!devices.length) return { language, found: false };

  // première valeur connue parmi les appareils de ce BSB-LAN
  const any = (cap) => devices.map((d) => read(d, cap)).find((v) => v !== null) ?? null;
  const phases = (group) => [1, 2, 3].map((n) => any(`bsb_${group}_phase${n}`)).filter((p) => p && p !== '—');
  const heater = any('bsb_dhw_heater');
  const push = any('bsb_dhw_push_active');
  const force = read(control, 'bsb_dhw_force');

  const room = any('measure_bsb_room_temp') ?? read(control, 'measure_temperature');
  const outside = any('measure_bsb_outside_temp');

  // Refroidissement (0.8.0) : absent si le régulateur n'en a pas
  const cooling = block({
    setpoint: read(control, 'bsb_cooling_setpoint') ?? any('measure_bsb_cool_nominal'),
    mode: modeTitle(homey, control, 'bsb_cooling_mode') ?? any('bsb_cooling_mode_state'),
    state: any('bsb_state_cool'),
    phases: phases('cool'),
    pump: any('bsb_cool_pump'),
  });
  const coolingOff = !!cooling && isOff(control, 'bsb_cooling_mode', cooling.mode);
  const heatingMode = modeTitle(homey, control, 'bsb_heating_mode') ?? any('bsb_heating_mode_state');

  return {
    language,
    found: true,
    reachable: devices.every((d) => d.getAvailable()),
    heating: block({
      room,
      setpoint: any('measure_bsb_room_setpoint') ?? read(control, 'target_temperature'),
      outside,
      mode: heatingMode,
      phases: phases('heat'),
    }),
    // un bloc réduit à une ligne ; le chauffage seulement si le refroidissement est actif, pour garder l'ambiante affichée
    heatingOff: !!cooling && !coolingOff && isOff(control, 'bsb_heating_mode', heatingMode),
    cooling: cooling && { room, outside, ...cooling },
    coolingOff,
    dhw: block({
      temperature: any('measure_bsb_dhw_temp'),
      setpoint: read(control, 'bsb_dhw_setpoint') ?? any('measure_bsb_dhw_nominal'),
      state: any('bsb_state_dhw'),
      phases: phases('dhw'),
      heater,
      // null : pas de bouton (pas d'appareil Régulation, ou régulateur sans forçage)
      force: control && control.hasCapability('bsb_dhw_force') ? force === true || push === true : null,
    }),
    heatpump: block({
      state: any('bsb_state_hp'),
      flow: any('measure_bsb_hp_flow_temp'),
      back: any('measure_bsb_hp_return_temp'),
    }),
  };
}

// Bouton « Forcer » : même chemin que la tuile et la carte de flow (consigne montée puis remise, selon les réglages)
async function forceDhw(homey, on) {
  const { driver, control, devices } = devicesOf(homey);
  if (!control) throw new Error(homey.__('errors.no_such_setting'));
  await control.setParam('bsb_dhw_force', on);
  homey.setTimeout(() => {
    driver.invalidate(control.getStore().ip, [8003]);
    for (const d of devices) if (d.hasCapability('bsb_dhw_push_active')) d.poll();
  }, REREAD_MS);
  return summary(homey);
}

module.exports = { summary, forceDhw };
