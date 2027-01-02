'use strict';
// Historique du widget (0.9.0) : une mesure toutes les 5 minutes pendant 24 h, sans rien demander de plus à BSB-LAN
const { summary } = require('./widget');

const STEP = 5;           // minutes entre deux mesures
const KEEP = 24 * 60;     // durée gardée, en minutes
const SAVE_EVERY = 2;     // enregistrement à la première mesure, puis toutes les 2 mesures (10 min)

const minutes = () => Math.floor(Date.now() / 60000);
const round = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : null);

module.exports = class History {
  constructor(homey) {
    this.homey = homey;
    this.points = homey.settings.get('widgetHistory') || []; // [minute, ambiante, consigne, consigne froid, eau chaude, consigne]
    this.count = 0;
    homey.setTimeout(() => this.add(), 60000); // première mesure une minute après le démarrage (0.9.1)
    homey.setInterval(() => this.add(), STEP * 60000);
  }

  add() {
    try {
      const s = summary(this.homey);
      if (!s.found || !s.reachable) return; // valeurs anciennes : un trou dans la courbe plutôt qu'une fausse mesure
      const { heating, cooling, dhw } = s;
      this.points.push([minutes(), round(heating?.room ?? cooling?.room), round(heating?.setpoint),
        round(cooling?.setpoint), round(dhw?.temperature), round(dhw?.setpoint)]);
      this.points = this.recent();
      this.count += 1;
      if (this.count === 1 || this.count % SAVE_EVERY === 0) this.save();
    } catch (err) {
      this.homey.app.error('Historique du widget :', err.message);
    }
  }

  recent() {
    const now = minutes();
    return this.points.filter(([t]) => t > now - KEEP && t <= now);
  }

  save() {
    this.homey.settings.set('widgetHistory', this.points);
  }

  // Courbes d'un bloc du widget : [minute, température, consigne]
  get(block) {
    const columns = { heating: [1, 2], cooling: [1, 3], dhw: [4, 5] }[block];
    if (!columns) throw new Error(`Bloc inconnu : ${block}`);
    const [value, setpoint] = columns;
    return { now: minutes(), points: this.recent().map((p) => [p[0], p[value], p[setpoint]]) };
  }
};
