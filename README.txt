Control your heating locally through a BSB-LAN adapter, with no cloud involved: heat pumps and boilers with a Siemens/Brötje/Elco-type controller (BSB or LPB bus).

The app reads and writes the controller's parameters over BSB-LAN's JSON API: heating, domestic hot water and cooling modes, comfort and reduced setpoints, hot water boost, time programs, and the room temperature sent to the controller.

When you add it, the app checks which values your controller provides and only offers those. It can create a Control device for settings and read-only status devices (hot water, heating, cooling) with states, temperatures, setpoints, today's time program and energy, all available in Insights and in Flows. If the controller has a 2nd or 3rd heating circuit, the app also offers one device per circuit, with its mode, setpoints, state and today's program. The "Extra parameters" setting also shows any other BSB parameter: just enter its number.

Requirements: a BSB-LAN adapter reachable on your local network (tested with BSB-LAN 5.1; version 3.x or later recommended). When adding the device, enter its address (for example 192.168.1.50, or 192.168.1.50:8080) and, if set, its passkey. If HTTP authentication is enabled in BSB-LAN, enter user:password@192.168.1.50.

During a hot water boost, the app can raise the hot water setpoint and set it back when the boost ends (off by default, see the Control device settings).

A dashboard widget shows heating, cooling, hot water and heat pump at a glance, with a button to start or stop a hot water boost.
