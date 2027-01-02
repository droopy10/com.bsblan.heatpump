# BSB-LAN for Homey

Homey Pro app (`com.bsblan.heatpump`) that controls heating controllers locally through a [BSB-LAN](https://github.com/fredlcore/BSB-LAN) adapter: heat pumps and boilers with a Siemens, Brötje or Elco type controller (BSB or LPB bus). No cloud involved.

*Version française plus bas.*

## Features

- **Automatic detection**: when you add the devices, the app queries every parameter it knows and only offers the devices and values your controller actually provides.
- **Control device**: heating, hot water and cooling modes, comfort and reduced setpoints, hot water boost (optionally raising the setpoint and setting it back afterwards), room temperature sent to the controller.
- **Status devices** (read-only): hot water, heating and cooling states, temperatures, setpoints, smart grid state, heat delivered, and today's time program (one tile per period).
- **Heating circuits 2 and 3**: one device per circuit, with mode, setpoints, state, temperatures and today's program.
- **Extra parameters**: in any device's settings, enter BSB parameter numbers (e.g. `8326, 8456`); each one becomes a read-only tile with the name and unit given by BSB-LAN.
- **Flow cards**: triggers and conditions on any value, set modes and setpoints, set the time programs, check whether a program is in a comfort period, send the room temperature, analyse the controller again.
- **Dashboard widget**: heating, cooling, hot water and heat pump at a glance, with a button to start or stop a hot water boost. Tap a block to see its last 24 hours.
- **Languages**: English, French, German, Dutch.

## Requirements

- Homey Pro (local platform, firmware 12.3 or later).
- A BSB-LAN adapter reachable on your local network. Tested with BSB-LAN 5.1 on a Siemens RVS61 heat pump controller; BSB-LAN 3.x or later recommended.

## Adding the devices

Devices → + → BSB-LAN. Enter the adapter's address (`192.168.1.50`, `address:port`, or `user:password@address` when HTTP authentication is enabled) and its passkey (`-` if none). The connection settings can be changed later in any device; they are tested and then copied to all devices of the same adapter.

## Development

```
npm install -g homey
homey login
homey app validate --level publish
homey app run          # run on your Homey while developing
homey app publish      # publish a new version (then release it on tools.developer.homey.app)
```

Never edit the root `app.json`: it is generated from `.homeycompose/`. The version in `.homeycompose/app.json` and `package.json` must match.

Main files: `app.js` (flow cards), `drivers/bsblan/driver.js` (pairing, detection, shared reading), `drivers/bsblan/device.js` (polling, writing, time programs, extra parameters), `lib/params.js` (BSB parameter ↔ Homey capability tables), `lib/detect.js`, `lib/schedule.js`, `lib/bsblan.js`, `lib/widget.js`, `lib/history.js` and `widgets/heating/` (dashboard widget).

## Support and contributions

Please report problems and ideas in the [issues](https://github.com/droopy10/com.bsblan.heatpump/issues), with your controller type, your BSB-LAN version and, if possible, the JSON returned by `http://<address>/<passkey>/JQ=<parameters>`. Pull requests are welcome.

## Licence

MIT, see [LICENSE](LICENSE). This app is not affiliated with the BSB-LAN project or with Siemens.

---

## En français

App Homey Pro qui pilote en local un régulateur de chauffage (pompe à chaleur ou chaudière, régulateur de type Siemens, Brötje ou Elco) via un adaptateur BSB-LAN. Elle détecte les valeurs que votre régulateur fournit, crée un appareil Régulation, des appareils Statut (chauffe-eau, chauffage, refroidissement), un appareil par circuit de chauffage 2 ou 3 s'il existe, et permet d'ajouter n'importe quel paramètre BSB par son numéro (réglage « Paramètres supplémentaires »). Signalez les problèmes dans les [issues](https://github.com/droopy10/com.bsblan.heatpump/issues).
