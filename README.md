# ioBroker.aura

<img src="https://raw.githubusercontent.com/hdering/ioBroker.aura/main/admin/aura.png" width="80" align="right" alt="Aura logo">

[![Number of installations](https://iobroker.live/badges/aura-installed.svg)](https://www.iobroker.net/#en/adapters)
[![Stable version](https://iobroker.live/badges/aura-stable.svg)](https://www.iobroker.net/#en/adapters)
[![NPM version](https://img.shields.io/npm/v/iobroker.aura.svg)](https://www.npmjs.com/package/iobroker.aura)

**Aura** is a modern, touch-friendly visualization dashboard for [ioBroker](https://www.iobroker.net/).
Build dashboards in the browser with a drag-and-drop editor - no code, no separate VIS project -
and use them on wall tablets, phones and desktops.

![Aura dashboard: clock, weather, calendar, history, status overview, waste collection](https://raw.githubusercontent.com/hdering/ioBroker.aura/main/docs/public/readme/overview-dark.png)

|   |   |
|---|---|
| 📖 **[Documentation](https://hdering.github.io/ioBroker.aura/)** | All widgets, settings and how-tos with screenshots (German) |
| 🚀 **[First steps](https://hdering.github.io/ioBroker.aura/start/)** | Set up your first dashboard in the right order |
| 🧩 **[Widgets](https://hdering.github.io/ioBroker.aura/widgets/)** | Lights, shutters, thermostats, charts, cameras, lists, status overview and more |
| 💬 **[Forum (help & questions)](https://forum.iobroker.net/topic/84910/test-adapter-aura)** | Questions, tips and feedback in the ioBroker forum |
| 🐞 **[Bugs & feature requests](https://github.com/hdering/ioBroker.aura/issues)** | Report on GitHub |

**Highlights:** drag-and-drop grid editor · themes with light and dark mode · own
layouts for tablet and phone · charts from history adapters · device cards and popups · PIN
protection · screensaver · home screen app · AI access via a built-in MCP server.

![Aura energy tab: evcc energy flow, PV yield per day, production and consumption](https://raw.githubusercontent.com/hdering/ioBroker.aura/main/docs/public/readme/energy-dark.png)

> ⚠️ **Version 1.7.0 and newer (Latest repository): port 8095 is deprecated.** Aura now runs inside
> the web adapter at `http://<iobroker-ip>:<web-port>/aura/` (usually port 8082). Existing
> installations keep port 8095 for now - switch to the web adapter with the
> [moving guide](https://hdering.github.io/ioBroker.aura/anleitungen/umzug-web-adapter) (German).
> **Stable 1.0.x is not affected** and still opens at `http://<iobroker-ip>:8095/`.

---

## Installation

### Step 1 – Install adapter

Install Aura via ioBroker Admin:

1. Open ioBroker Admin
2. Go to **Adapters**
3. Search for **Aura** and install it

### Step 2 – Create instance

After installation, create a new **Aura** instance (if not done automatically).

### Step 3 – Choose the web instance

Aura is served by the **web adapter** (`iobroker.web`, 8.0.0 or newer, installed along with Aura) under
`/aura/`. Open the **Aura** instance settings:

| Setting | Default | Meaning |
|---------|---------|---------|
| **Web instance (/aura/)** | picked automatically on a new installation | The `iobroker.web` instance Aura runs in. Its port, HTTPS, certificate and login apply to Aura. For the Visu App and remote access through ioBroker.pro choose the instance set in `cloud.0` (usually `web.0`) |

One web instance serves one Aura instance. A second Aura instance needs a web instance of its own
(e.g. `web.1` on another port).

> **Coming from port 8095?** Existing installations keep their own port until **Own port (deprecated)**
> is switched off; the old port then forwards every device to `/aura/` and takes its settings along.
> Checklist (kiosks, bookmarks, home screen app, reverse proxy, MCP):
> [Moving to the web adapter](https://hdering.github.io/ioBroker.aura/anleitungen/umzug-web-adapter) (German).

**If anything does not work — a blank dashboard, widgets with a load error, images that stay
empty — press *Check backend* in the instance settings first.** It tests the instance, the
socket connection and the file delivery live and says in plain words what is wrong; the report
is meant to be pasted into a forum post or a GitHub issue. Aura runs the same check at every
start and writes the result to the log and to `aura.0.info.backendCheck`.

### Step 4 – Open dashboard

The dashboard is available at (port and protocol of the chosen web instance):

```
http://<iobroker-ip>:8082/aura/
```

The admin interface at:

```
http://<iobroker-ip>:8082/aura/#/admin
```

---

## HTTPS / Reverse Proxy

HTTPS comes from the web instance: enable **Secure (HTTPS)** there and choose the certificates. Aura is
then served as `https://<iobroker-ip>:8082/aura/`.

> The default self-signed certificate triggers a browser warning. For a clean setup use proper
> certificates (e.g. Let's Encrypt) or put the web instance behind a reverse proxy.

### Reverse proxy

Point a reverse proxy (e.g. **nginx**, **Nginx Proxy Manager**, **Caddy**) with a valid TLS
certificate at the **web instance** and forward the **whole host**, not only `/aura/`, with
WebSockets. The frontend under `/aura/` also uses the top level of the domain: the web instance's
socket on `/` (`wss://<host>/?sid=…`), `/socket.io/socket.io.js`, and `/adapter/…` and `/lib/…`
for web components. A plain `location /aura/` on a shared domain gives a page without live values -
use a (sub)domain of its own for the web instance instead.

#### Nginx Proxy Manager – example configuration

| Field | Value |
|-------|-------|
| Forward Scheme | `http` (or `https` if the web instance runs HTTPS) |
| Forward Hostname / IP | `<iobroker-ip>` |
| Forward Port | `8082` (port of the web instance) |
| Websockets Support | enabled |
| Cache Assets | off (recommended) |

Optional redirect from `/` to `/aura/` (tab **Advanced**):

```nginx
if ($request_uri = "/") {
    return 302 /aura/;
}
```

> **Not** `location = / { return 302 /aura/; }` - `location` only looks at the path, so it also
> catches the WebSocket `/?sid=…` (302 instead of 101) and the dashboard gets no values.
> `$request_uri` includes the query string, so `/?sid=…` passes.

Then open `https://your-domain.com/aura/`. Examples for plain nginx and Caddy, checks with `curl`
and a troubleshooting table: [Reverse proxy](https://hdering.github.io/ioBroker.aura/anleitungen/reverse-proxy) (German).

> **Moving from port 8095:** point the proxy at the web instance **before** switching the own port
> off. Behind a proxy the old port cannot forward (it would send devices to `<host>:8082`); it shows
> what to change instead.

---

## Messages for scripts and AI agents

`sendTo('aura.0', 'help', {})` answers with a description of the messages (`notify`, scenes, `staggeredWrite`, …) and the command states of Aura for AI agents (e.g. pi-agent) and script authors; the answer lists all commands with `write` (whether a command changes something).

---

## Bugs & Feature Requests

Please report directly as a GitHub issue:

**[github.com/hdering/ioBroker.aura/issues](https://github.com/hdering/ioBroker.aura/issues)**

---

## Versioning

Aura uses a simple scheme so you can tell stable releases from test builds at a glance:

| Version | Meaning |
|---------|---------|
| `0.10.2-next1`, `0.10.2-next2`, … | **Test builds** for the upcoming `0.10.2` release. Pre-releases, published for testing only. |
| `0.10.1` in the **Latest** repo | A published release in ioBroker's *Latest* repository. Available to everyone, but still on probation — not yet promoted to *Stable*. |
| `0.10.1` in the **Stable** repo | The same version after it has proven itself error-free in the field. This is the truly stable build. |

- A **`-nextN` suffix** marks a pre-release. The number counts the test builds leading up to the next plain version (`next1`, `next2`, …). Pre-releases are **not** offered automatically in ioBroker; you only get them if you explicitly install that version.
- A **plain number** (`0.10.1`, `0.10.2`, …) is first published to ioBroker's **Latest** repository. This makes it generally available, but *Latest* is the proving ground — one step before truly stable.
- Once a *Latest* release has run long enough with no errors reported, the **same version** is promoted to the **Stable** repository. Only then is it considered fully stable.

So the path of any release is: `-nextN` test build → **Latest** (published, on probation) → **Stable** (promoted once confirmed error-free).

---

## Changelog

_Older releases: see [CHANGELOG_OLD.md](CHANGELOG_OLD.md)._

### 1.26.1 (2026-12-19)
- 🌟 **New feature:** Start assistant - new "Detailed" path walks through every design setting (grid size and gaps, fixed or stretching width, tablet and phone columns, header, section menu, tab bar, swipe and idle return, number format), each explained in plain words next to a live drawn preview
- 🌟 **New feature:** Frontend design - "Design assistant" button runs the same design steps at any time
- 🌟 **New feature:** Section menu - the docked sidebar can now sit on the right edge as well as the left
- 🐛 **Bug fix:** Quick-access chips - active highlight now works with boolean "active status" datapoints; a chip without a value counts as active when the datapoint is true ([#1113](https://github.com/hdering/ioBroker.aura/issues/1113))


### 1.26.0 (2026-12-18)
- 🌟 **New feature:** Payback - new widget that works out from lifetime meter readings when a PV system, battery or heat pump has paid for itself: progress bar, savings so far (self consumption and feed-in), expected date and return per year. Several cost items (e.g. a replacement inverter) and corrections for counters that started later; until every required input is there the widget lists what is still missing, and implausible inputs (production below feed-in, a price entered in cent) are pointed out with what to do ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🐛 **Bug fix:** Groups inside PIN-protected tabs or sections no longer lose their content when the AI assistant (MCP) deletes or rewrites something elsewhere, or when the editor saves without the protected content loaded. The MCP answer now names every group definition it tidies away
- 🌟 **New feature:** Payback - feedback from testing: choose "paid feed-in", "feed-in without payment" or "no feed-in" (no more hints about a missing tariff or export counter); earlier electricity prices with the date until which they applied; extra values from any datapoint (e.g. CO₂ from the inverter's adapter) and an optional CO₂ factor; results as datapoints under aura.0.payback.<widget> for gauges, fill levels and scripts, computed by the adapter with no browser open; optional recording that values every new kWh at the price of its moment, for dynamic tariffs such as evcc ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Payback - "Take from evcc": when an evcc instance exists, one click fills in the electricity price and feed-in tariff (dynamic tariffs included), the grid export counter, the currency and, where evcc's PV meters report energy, the production; a dynamic tariff also switches on recording at the price of the moment. The dialog lists what was filled in and what is still missing ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Payback - new layout "Rundskala": the progress as a ring with the percentage and the amount in the middle, split into self consumption and feed-in ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Page assistant - templates can now ask step by step (wizard): one question per step, found datapoints preselected, any other one pickable, a summary of what is still open, the preview following every answer. Templates without steps stay as they are ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Page assistant - new template "Amortisation" (Energie) as a wizard: system and costs, production counters (only one adapter's counters preselected, so a sum is not counted twice), feed-in, prices (with "Take from evcc"), corrections. The page: investment, paid back, still open, daily average, the payback card, the progress ring, split and per year, production per month ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Payback - new layout "Einzelwert" for one figure as a tile (investment, paid back, open, per day, per year, progress, split); such tiles can read another Amortisation widget's details, so they are entered once ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Payback - new layout "Verlauf": the savings in € over the years as a curve, the investment as a line, the forecast dashed up to the break-even day, with a hover tooltip. The curve's shape comes from the counters' history (History, InfluxDB, SQL); counters without history are spread evenly and the chart says "partly estimated". Today's value is always the widget's number. The Amortisation template shows it above the monthly chart ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Page assistant - Amortisation template: when an evcc instance exists, "Data from evcc" is the first step. One click enters prices, feed-in tariff, currency and the export counter; the counters show ticked in their own steps, inverter counters already found are kept. Without evcc the step is not shown. Prices from a datapoint no longer count as open in the price step ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🐛 **Bug fix:** Page assistant - counter steps show each candidate's current value; found counters that read nothing or 0 (an adapter that does not run) are no longer preselected, a live candidate is taken instead, so the preview does not stay empty. The Payback "investment" tile shows the investment even while counter readings are missing ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🐛 **Bug fix:** Page assistant - widgets in rows below each other line up: widths are rounded at their edges, so a card as wide as two tiles above it ends exactly where they end (it was a column wider with an odd column count) ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- change: Page assistant - no template is preselected when it opens ("Start" was ticked); "Next" becomes available once a template is chosen
- 🌟 **New feature:** Page assistant - test channel (Settings → Editor): the assistant then loads the templates straight from the source on GitHub, unpublished ones included, for trying new templates before they are released ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Page assistant - now a wizard from the start for every template: 1. choose templates (with their descriptions), 2. datapoints page by page (what was found is preselected and can be changed, any datapoint can be picked, templates with their own questions ask them here), 3. preview of every page, back to change, then create ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🌟 **New feature:** Page assistant - new look for choosing templates (cards with symbol and description, grouped by where the pages go, rooms as chips) and for the datapoints (page header with what was found, sections as cards, a status per place, page list with symbols); both steps use the full dialog width, the datapoint sections sit side by side; the preview gets the same page header (widgets, grid, scroll warning) and sits in a card ([#1093](https://github.com/hdering/ioBroker.aura/issues/1093))
- 🐛 **Bug fix:** Adapter - own datapoints no longer stand unconfirmed (ack=false) for days, which the Admin health check reported as commands the adapter never took: theme mode, timer settings, calendar requests, speech volume/mute and the self-clearing navigate/popup/speech datapoints are now acknowledged
- 🐛 **Bug fix:** Timer - an astro time with an offset now reads "16:39 (☀↓ +15m)": the shown time already includes the offset, the bracket names the rule; hovering shows e.g. "Sunset 16:24 + 15 min = 16:39" ([#1109](https://github.com/hdering/ioBroker.aura/issues/1109))
- 🌟 **New feature:** Timer - the values an event may write can now be set per timer ("Values to choose from"): value, label, icon and colour, or taken from the datapoint's states; without free input only these values are offered and the adapter ignores others. Without a list the event dialog now follows the target: on/off for a switch, the states of a mode datapoint, a number field with unit for a thermostat; the event list shows the label or the unit ([#1110](https://github.com/hdering/ioBroker.aura/issues/1110))
- 🌟 **New feature:** Add device - same look as the page assistant: device list as a card with highlighted selection, a header with the device and how many widgets are chosen, settings and widgets as cards with segmented switches, the preview in its own card ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🐛 **Bug fix:** Editor - a link to a widget (e.g. from the "Usages" tab of the ioBroker admin) no longer jumps back to the last edited tab once the configuration has loaded, and the widget is highlighted ([#1112](https://github.com/hdering/ioBroker.aura/issues/1112))
- 🌟 **New feature:** Start assistant - a fresh installation is greeted by a short setup assistant after the first admin login: target device and screen size (guidelines), how pages wrap on tablets and phones, design with light/dark and font size, and the name of the first layout. Nothing changes before the last step; it then saves and opens the page assistant to create the first pages. It can be skipped and started again any time from the "Getting started" card in the overview


### 1.25.0 (2026-12-16)
- 🌟 **New feature:** Page assistant - templates that find nothing now say what they searched for: which adapter (and whether an instance is installed), which datapoint, device type, meter or power ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🐛 **Bug fix:** Datapoint check - no longer reports leftover options of another widget type (e.g. media player chips on a value widget after switching the type), and switching the type now removes them
- 🌟 **New feature:** Timer - an event can require conditions ("only if someone is home", "only if the terrace door is closed"); the adapter checks them at the moment of the event and skips the event otherwise, shown as "skipped – condition not met". Switch on with "Allow conditions per event" ([#1107](https://github.com/hdering/ioBroker.aura/issues/1107))


### 1.24.1 (2026-12-16)
- 🌟 **New feature:** Schaltzentrale - scripts are now selected per widget in its settings, and timers and countdowns without a widget can be created and edited right in the widget (option "Create & edit"); the admin page Schaltzentrale is gone - scripts released there must be selected again in the widget ([#1096](https://github.com/hdering/ioBroker.aura/issues/1096))
- 🐛 **Bug fix:** Light - the option "Switch size (max.)" is greyed out with a hint when the on/off switch is only a tab-bar button (light with brightness, colour or colour temperature); its limit is now 480 px in the widget as in the editor ([#1108](https://github.com/hdering/ioBroker.aura/issues/1108))


### 1.24.0 (2026-12-15)
- 🌟 **New feature:** Device assistant - a wall thermostat can be inserted as thermostat or as room climate with an adjustable setpoint; datapoints and preview follow the chosen widget type ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Custom layout - the chart cell can draw its own history of the widget's main datapoint (time span, line or area, colour, axes, helper lines); "Advanced" turns it into a full chart widget. The device assistant offers this history for recorded readings, e.g. a plug's power ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Page assistant - the editor button shows the number of new or changed templates as a badge ("3 new") instead of a small dot ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🐛 **Bug fix:** Group - with "keep grid on phone" the children keep their desktop height, only the width is scaled; the group no longer shows a scrollbar on the phone ([#1106](https://github.com/hdering/ioBroker.aura/issues/1106))
- 🌟 **New feature:** Grid - new option "Centre grid": on screens wider than the layout the widgets sit in the middle instead of on the left; the editor stays left-aligned ([#1104](https://github.com/hdering/ioBroker.aura/issues/1104))
- 🌟 **New feature:** Control centre - new widget lists every timer and countdown of the dashboard in one place, whatever tab, popup or device card it sits on: next switching, on/off switch, start/pause/stop and +5 min for countdowns, grouping by kind, room or place, tap to jump to the widget; skip a timer's next switching, pause one timer until a chosen time, or pause all timers (holiday, party, visitors) until a time or until resumed - countdowns keep running, paused timers resume by themselves and nothing missed is caught up. New page Admin > Control centre: release scripts to switch them there (pause all stops the running ones and starts them again), and create timers and countdowns without putting a widget on a tab ([#1096](https://github.com/hdering/ioBroker.aura/issues/1096))
- 🌟 **New feature:** Timer - announcements per event can also be written to datapoints ("Output to datapoints" as in Admin > Announcements), e.g. an Alexa `Commands.speak`, `sayit.0.tts.text` or a Sonos speaker, with volume and optionally only there ([#918](https://github.com/hdering/ioBroker.aura/issues/918))
- 🌟 **New feature:** Announcements - "Find speakers" next to "Output to datapoints" lists Alexa devices by name, Sonos speakers, SayIt and other `media.tts` datapoints to tick on and off; a free datapoint still works (Admin > Announcements and Timer, ) ([#918](https://github.com/hdering/ioBroker.aura/issues/918))


### 1.23.2 (2026-12-15)
- 🐛 **Bug fix:** Device assistant - only add-on sensors are ticked by their live value; diagnostics such as a zigbee chip temperature stay unticked. Zigbee wireless buttons offer single/double/triple/hold as momentary buttons (not ticked) and show when the last press happened; the HmIP-SLO light sensor also offers average, highest and lowest illuminance and its battery voltage (not ticked); Shelly 3EM phase voltages are named L1-L3 and no longer listed twice; a device whose main tile is unticked keeps its header values on one widget instead of becoming loose tiles, a group wraps after four tiles per row, and a zigbee light group is one light instead of a second one on its hue/saturation ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))


### 1.23.1 (2026-12-15)
- 🌟 **New feature:** Page assistant - a dot on the editor's "Page assistant" button shows templates published since it was last opened; the new and changed ones are marked in the dialog ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🌟 **New feature:** Page assistant - new templates: Windows & doors, Smoke and water detectors, Cameras (Security); Adapters & instances, Scripts, Logs, Messages, Network from UniFi or a FRITZ!Box (System); Batteries moves to System ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))


### 1.23.0 (2026-12-14)
- 🌟 **New feature:** HTML - the static HTML field is now the code editor of the CSS & JS tab: syntax highlighting, a Format button (placeholders like `{dp}` stay intact), a live syntax check and suggestions for `aura.` inside `<script>` and `onclick` ([#1103](https://github.com/hdering/ioBroker.aura/issues/1103))
- 🐛 **Bug fix:** Code editor - Escape closes the suggestion list or search panel instead of the whole edit dialog
- 🐛 **Bug fix:** Thermostat, Climate - quick +/- taps now add up and the setpoint is written once after the last tap; the new value stays shown until the device confirms it instead of jumping back
- 🐛 **Bug fix:** Faster refresh after a wake-up - a dead connection after a long absence is replaced after 1.5 s instead of 3 s
- 🌟 **New feature:** Page assistant (beta) - new tabs from templates filled with your own devices: a start page, an Energy section (overview, electricity, gas, water), a Security section (batteries) and one tab per room; shows what was found per slot, lets you pick where several match and previews each page at the size of the guidelines; the templates are fetched from GitHub when the assistant opens, so new pages arrive without an update (offline: the last fetched or the built-in ones) ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🌟 **New feature:** Page assistant - new template "Weather": weather now with the outside sensor, outlook text, key figures, hourly and daily charts of forecast next to measured ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🌟 **New feature:** Advanced chart - new series source "Weather": the Open-Meteo forecast of a place (temperature, rain probability, precipitation, wind, gusts, pressure, humidity, clouds hourly; high, low, rain, gusts, sunshine per day), 14 days back and 16 ahead, the past optionally as the forecast of the day before - forecast next to measured without a script ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🌟 **New feature:** Advanced chart - "Max"/"Min" of a history series per calendar day (week, month …): the measured daily high and low as one point per day ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🌟 **New feature:** Weather - new layouts "Outlook text" (now, next 24 h, rain in 48 h, wind, pressure trend, week in six lines) and "Key figures" (next rain, frost, high, low, gusts, pressure trend) ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🐛 **Bug fix:** Weather - without a place of its own the widget uses the one from the ioBroker system settings instead of Munich
- 🌟 **New feature:** Value - new "Show" setting: the current rate computed from the last 15 minutes ("now", per hour: m³/h, kW), consumption today, yesterday, this/last week, this/last month or this/last year, counted from the meter's history (needs a history adapter on the datapoint, the tile says so when there is none); the page assistant uses it for gas/water today and this month, and for "now" when a meter has no rate state of its own ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))


### 1.22.9 (2026-12-13)
- 🌟 **New feature:** Add device - each suggested part can be placed by hand: as its own tile, in the header, in the status row, as a badge on the corner or as the window badge of the first tile; a reading can now also go into the status row or onto a corner badge as a value ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - live preview of the widget or group that will be inserted, with the device's current values; the dialog is wider for it ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Status symbols - two new click actions: "Enter a number" opens a number field with minus/plus (min, max and step from the entry or the datapoint), "Choice" opens the list of values (common.states or own); with display "value" a choice shows its text ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - settings of a device that have no function of their own (a run time such as the zigbee `countdown`, values with fixed choices such as `power_outage_memory`) are offered unticked and go into the status row as number field or choice ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))


### 1.22.8 (2026-12-13)
- 🌟 **New feature:** Lock - an optional door contact can block locking while the door is open, or ask before locking; the widget shows "Door open" ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))
- 🐛 **Bug fix:** Add device - zigbee plugs with a countdown (e.g. BlitzWolf BW-SHP15 / TS011F_plug_3) are offered as a socket with power, current, voltage and energy again, instead of a slider on the countdown; a run time in seconds or minutes is no longer offered as a slider, and a slider no longer takes an unrelated number as its actual value ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🐛 **Bug fix:** Add device - the feedback names the model of zigbee devices, and "Copy" works over plain HTTP as well ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))


### 1.22.7 (2026-12-12)
- 🌟 **New feature:** Add device - the device list filters by adapter and device kind, can hide devices that are already on the dashboard (also via aliases) and remembers the filters when pinned ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - Fully Kiosk Browser tablets are offered as screen switch and brightness (0-255) with battery and reachability, instead of a socket; volume, screensaver, motion detection and kiosk lock are offered unticked ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - devices of many more adapters get fitting widgets: air conditioners with a manufacturer profile (Mitsubishi, Daikin) one air control widget, Open-Meteo one weather widget, evcc the evcc widget, Worx mowers a mow switch with status, Denon/Marantz receivers power, volume and input, eufy cameras motion with battery; values with named states become a choice instead of a slider, sliders take min/max of the datapoint; settings and diagnostics of Alexa, UniFi and BackItUp are no longer offered ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - the feedback for can cover a whole adapter (one section per device kind) and, on request, current values (numbers and true/false only); serial numbers, MAC addresses and names in the datapoint paths are replaced by placeholders, and the text stays below the size of a GitHub comment ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))


### 1.22.6 (2026-12-12)
- 🌟 **New feature:** Status datapoints - battery can now be read as a voltage (`batteryMode` voltage with a threshold in V), and the lock widget picks up the HomeMatic `OPERATING_VOLTAGE` of an HmIP-DLD ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))


### 1.22.5 (2026-12-12)
- 🐛 **Bug fix:** Door lock - a lock widget that already has its datapoint (e.g. an HmIP-DLD) is detected when its editor opens, instead of staying on the default preset that neither shows the state nor locks ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))


### 1.22.4 (2026-12-12)
- 🌟 **New feature:** Door lock - new layout "Large" with a big state symbol in the middle; buttons can highlight the possible actions instead of the current state, and "Open" can get its own fixed colour ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))


### 1.22.3 (2026-12-12)
- 🐛 **Bug fix:** Editor - "Add device" assistant: classic Homematic dimmers (HM-LC-Dim1T) come out as one dimmer instead of three, and the HmIP-DLD door lock is recognised as a lock ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🐛 **Bug fix:** A new ioBroker or a re-created Aura instance on the same address no longer shows (and saves) the dashboard of the previous installation that the browser still had cached ([#1099](https://github.com/hdering/ioBroker.aura/issues/1099))
- 🌟 **New feature:** Editor - "Add device" assistant: several devices can be inserted at once - tick them in the list (or "Select all shown" with a room, function or search filter), each comes with its suggested widgets, or with the choice made for it when it was opened ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Editor - "Add device" assistant: "Suggestion wrong?" prepares a feedback text for issue to copy - adapter, model, channel types, roles and the current choice, without serial numbers or names; nothing is sent ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))


### 1.22.2 (2026-12-11)
- 🐛 **Bug fix:** Editor - "Add device" assistant: a Shelly relay with an add-on temperature/humidity sensor is one switch with both values in its header (was a climate tile with the switch in its status row); device profiles now refine single models - the Shelly add-on readings are ticked only when the sensor reports a current value, and the device's own temperature is left out ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Door lock - nuki-extended: log of who operated the lock, when and how (app, Nuki Web, keypad code, fingerprint, keypad button, button on the lock, automatic), failed attempts in red; the "last action" line shows the newest entry and opens the log on click. "Detect device" sets the log datapoint ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))


### 1.22.1 (2026-12-11)
- 🌟 **New feature:** The ioBroker admin shows where the dashboards use a state - in the object browser and before it is deleted (message `getStateUsages`)


### 1.22.0 (2026-12-11)
- 🌟 **New feature:** Editor - new "Add device" assistant (beta, detection still in progress - feedback in ): pick a device from ioBroker (filter by room, function or name), Aura detects what it can do from the roles of its datapoints (ioBroker type-detector) and inserts it as one finished tile with all datapoints filled in - side values such as humidity go into the header, a window contact becomes the window badge; readings can also go into the header and further switches into the status row ("One widget"), or every part becomes a tile of its own ("Separate widgets"); devices with several equal functions (e.g. two relays) start as a group. The device list is cached for the session and reloaded with "Refresh". Homematic devices are recognised by their channel types: floor heating valves show as read-only sensors named after their channel, window handles and water sensors are found, the CCU virtual keys and service values are left out ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098), [#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🐛 **Bug fix:** Overview - "widget references to missing DPs" no longer lists separator rows of a list (`divider:1`), and a URL typed into a datapoint field (e.g. a chip's write DP) is shown as "URL instead of a datapoint" rather than as a missing datapoint
- 🐛 **Bug fix:** Datapoint picker - when a search only matches states of inactive instances (adapter disabled or not marked enabled), the empty list now says how many matches are hidden and in which instances, with a button to show them, instead of just "No results"
- 🌟 **New feature:** Door lock - new preset "Nuki (nuki-extended)": "Detect device" fills in lock state, commands (`_ACTION`), battery level, last action and, if a Nuki door sensor is paired, the door contact; the "last action" line now shows the name of a numeric value (e.g. "Open" instead of "3"), and battery percentages found by the detection now warn when low ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))


### 1.21.0 (2026-12-10)
- 🌟 **New feature:** New door lock widget – shows locked / unlocked / open / moving / jammed and offers lock, unlock and open (with confirmation before opening); presets for Matter and ioBroker type-detector locks, Homematic IP HmIP-DLD, Homematic Keymatic, Nuki via nuki-local and NukiHub/MQTT, plus custom values; own icon and color per state; "Detect device" fills in all datapoints ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))


### 1.20.1 (2026-12-10)
- 🐛 **Bug fix:** Web components from the repository, adapter update offers and Aura's own update check work again with js-controller 8, which keeps the repository content in a file instead of system.repositories
- 🌟 **New feature:** Chart, Room climate - new option `showMinMaxAsValue` shows the lowest and highest value of the selected time range as numbers; the room climate custom layout gets a matching `minmax` field
- 🌟 **New feature:** List, Dynamic list - font size of the row name and the row value, list-wide (`labelFontSize`, `valueFontSize`) and per row (`fontSize`, `valueFontSize`); the row setting wins


## License

MIT License

Copyright (c) 2026 hdering <aura@dering-online.de>

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
















































































































































































































































































































































































































































































































































































































































































































































































































