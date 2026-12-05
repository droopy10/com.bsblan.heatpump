'use strict';
// Une seule requête à la fois par adresse BSB-LAN, tous appareils confondus
const queues = new Map();
module.exports = function enqueue(key, fn) {
  const run = (queues.get(key) || Promise.resolve()).then(fn);
  queues.set(key, run.catch(() => {}));
  return run;
};
