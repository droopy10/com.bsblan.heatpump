'use strict';
const Homey = require('homey');
const History = require('./lib/history');
module.exports = class BsbLanApp extends Homey.App {
  async onInit() {
    const f = this.homey.flow;
    // langue du Homey parmi celles de l'app (0.6.0 : allemand et néerlandais), sinon l'anglais
    const lang = () => (['fr', 'de', 'nl'].includes(this.homey.i18n.getLanguage()) ? this.homey.i18n.getLanguage() : 'en');
    const id = (v) => (v && typeof v === 'object' ? v.id : v); // dropdown / autocomplete

    // liste déroulante dynamique : seules les valeurs que l'appareil choisi possède
    const auto = (card, arg, types, writableOnly = false) => card.registerArgumentAutocompleteListener(arg,
      async (query, args) => args.device.listCaps(types, lang(), writableOnly)
        .filter((c) => c.name.toLowerCase().includes((query || '').toLowerCase())));

    // ---- QUAND
    const t = (n) => f.getDeviceTriggerCard(n);
    auto(t('value_changed'), 'measure', ['number']);
    t('value_changed').registerRunListener(async (a, s) => id(a.measure) === s.cap);
    auto(t('value_above'), 'measure', ['number']);
    t('value_above').registerRunListener(async (a, s) => id(a.measure) === s.cap && s.prev <= a.threshold && s.value > a.threshold);
    auto(t('value_below'), 'measure', ['number']);
    t('value_below').registerRunListener(async (a, s) => id(a.measure) === s.cap && s.prev >= a.threshold && s.value < a.threshold);
    auto(t('mode_changed'), 'mode', ['enum']);
    t('mode_changed').registerRunListener(async (a, s) => id(a.mode) === s.cap);
    auto(t('flag_changed'), 'flag', ['bool']);
    t('flag_changed').registerRunListener(async (a, s) => id(a.flag) === s.cap && (id(a.state) === 'on') === s.value);
    auto(t('text_changed'), 'text', ['state', 'text']);
    t('text_changed').registerRunListener(async (a, s) => id(a.text) === s.cap);

    // ---- ET
    const c = (n) => f.getConditionCard(n);
    auto(c('value_compare'), 'measure', ['number']);
    c('value_compare').registerRunListener(async (a) => {
      const v = a.device.getCapabilityValue(id(a.measure));
      return typeof v === 'number' && v > a.threshold; // "supérieur" ; l'inversion donne "inférieur ou égal"
    });
    auto(c('flag_is'), 'flag', ['bool']);
    c('flag_is').registerRunListener(async (a) => a.device.getCapabilityValue(id(a.flag)) === true);
    c('heating_mode_is').registerRunListener(async (a) => a.device.getCapabilityValue('bsb_heating_mode') === id(a.mode));
    c('cooling_mode_is').registerRunListener(async (a) => a.device.getCapabilityValue('bsb_cooling_mode') === id(a.mode));
    c('dhw_mode_is').registerRunListener(async (a) => a.device.getCapabilityValue('bsb_dhw_mode') === id(a.mode));
    c('in_comfort_phase').registerRunListener(async (a) => a.device.inComfortPhase(id(a.program)));
    auto(c('text_contains'), 'text', ['state', 'text']);
    c('text_contains').registerRunListener(async (a) => String(a.device.getCapabilityValue(id(a.text)) || '')
      .toLowerCase().includes(String(a.contains || '').toLowerCase()));

    // ---- ALORS
    const a_ = (n) => f.getActionCard(n);
    a_('set_heating_mode').registerRunListener(async (a) => a.device.setParam('bsb_heating_mode', id(a.mode)));
    a_('set_cooling_mode').registerRunListener(async (a) => a.device.setParam('bsb_cooling_mode', id(a.mode)));
    a_('set_dhw_mode').registerRunListener(async (a) => a.device.setParam('bsb_dhw_mode', id(a.mode)));
    auto(a_('set_setpoint'), 'setpoint', ['number'], true);
    a_('set_setpoint').registerRunListener(async (a) => a.device.setParam(id(a.setpoint), Number(a.value)));
    a_('set_dhw_force').registerRunListener(async (a) => a.device.setParam('bsb_dhw_force', id(a.state) === 'on'));
    a_('refresh').registerRunListener(async (a) => a.device.poll());
    a_('rescan').registerRunListener(async (a) => a.device.driver.rescan(a.device));
    a_('set_time_program').registerRunListener(async (a) => a.device.setTimeProgram(id(a.program), id(a.days), a.slots));
    a_('send_room_temperature').registerRunListener(async (a) => a.device.sendRoomTemperature(a.temperature));

    this.history = new History(this.homey); // courbes du widget (0.9.0)
    this.log('BSB-LAN app démarrée');
  }

  async onUninit() {
    if (this.history) this.history.save(); // arrêt ou mise à jour de l'app : on garde les dernières mesures
  }
};
