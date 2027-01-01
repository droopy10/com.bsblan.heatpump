'use strict';
// Les deux adresses que la page du widget peut appeler (déclarées dans widget.compose.json)
const { summary, forceDhw } = require('../../lib/widget');

module.exports = {
  async getStatus({ homey }) {
    return summary(homey);
  },

  async setDhwForce({ homey, body }) {
    return forceDhw(homey, body.on === true);
  },
};
