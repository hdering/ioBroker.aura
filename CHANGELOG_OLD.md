# Changelog (older entries)

## 1.24.0 (2026-12-15)
- 🌟 **New feature:** Device assistant - a wall thermostat can be inserted as thermostat or as room climate with an adjustable setpoint; datapoints and preview follow the chosen widget type ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Custom layout - the chart cell can draw its own history of the widget's main datapoint (time span, line or area, colour, axes, helper lines); "Advanced" turns it into a full chart widget. The device assistant offers this history for recorded readings, e.g. a plug's power ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Page assistant - the editor button shows the number of new or changed templates as a badge ("3 new") instead of a small dot ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🐛 **Bug fix:** Group - with "keep grid on phone" the children keep their desktop height, only the width is scaled; the group no longer shows a scrollbar on the phone ([#1106](https://github.com/hdering/ioBroker.aura/issues/1106))
- 🌟 **New feature:** Grid - new option "Centre grid": on screens wider than the layout the widgets sit in the middle instead of on the left; the editor stays left-aligned ([#1104](https://github.com/hdering/ioBroker.aura/issues/1104))
- 🌟 **New feature:** Control centre - new widget lists every timer and countdown of the dashboard in one place, whatever tab, popup or device card it sits on: next switching, on/off switch, start/pause/stop and +5 min for countdowns, grouping by kind, room or place, tap to jump to the widget; skip a timer's next switching, pause one timer until a chosen time, or pause all timers (holiday, party, visitors) until a time or until resumed - countdowns keep running, paused timers resume by themselves and nothing missed is caught up. New page Admin > Control centre: release scripts to switch them there (pause all stops the running ones and starts them again), and create timers and countdowns without putting a widget on a tab ([#1096](https://github.com/hdering/ioBroker.aura/issues/1096))
- 🌟 **New feature:** Timer - announcements per event can also be written to datapoints ("Output to datapoints" as in Admin > Announcements), e.g. an Alexa `Commands.speak`, `sayit.0.tts.text` or a Sonos speaker, with volume and optionally only there ([#918](https://github.com/hdering/ioBroker.aura/issues/918))
- 🌟 **New feature:** Announcements - "Find speakers" next to "Output to datapoints" lists Alexa devices by name, Sonos speakers, SayIt and other `media.tts` datapoints to tick on and off; a free datapoint still works (Admin > Announcements and Timer, ) ([#918](https://github.com/hdering/ioBroker.aura/issues/918))

## 1.23.2 (2026-12-15)
- 🐛 **Bug fix:** Device assistant - only add-on sensors are ticked by their live value; diagnostics such as a zigbee chip temperature stay unticked. Zigbee wireless buttons offer single/double/triple/hold as momentary buttons (not ticked) and show when the last press happened; the HmIP-SLO light sensor also offers average, highest and lowest illuminance and its battery voltage (not ticked); Shelly 3EM phase voltages are named L1-L3 and no longer listed twice; a device whose main tile is unticked keeps its header values on one widget instead of becoming loose tiles, a group wraps after four tiles per row, and a zigbee light group is one light instead of a second one on its hue/saturation ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))

## 1.23.1 (2026-12-15)
- 🌟 **New feature:** Page assistant - a dot on the editor's "Page assistant" button shows templates published since it was last opened; the new and changed ones are marked in the dialog ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🌟 **New feature:** Page assistant - new templates: Windows & doors, Smoke and water detectors, Cameras (Security); Adapters & instances, Scripts, Logs, Messages, Network from UniFi or a FRITZ!Box (System); Batteries moves to System ([#1089](https://github.com/hdering/ioBroker.aura/issues/1089))

## 1.23.0 (2026-12-14)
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

## 1.22.9 (2026-12-13)
- 🌟 **New feature:** Add device - each suggested part can be placed by hand: as its own tile, in the header, in the status row, as a badge on the corner or as the window badge of the first tile; a reading can now also go into the status row or onto a corner badge as a value ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - live preview of the widget or group that will be inserted, with the device's current values; the dialog is wider for it ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Status symbols - two new click actions: "Enter a number" opens a number field with minus/plus (min, max and step from the entry or the datapoint), "Choice" opens the list of values (common.states or own); with display "value" a choice shows its text ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - settings of a device that have no function of their own (a run time such as the zigbee `countdown`, values with fixed choices such as `power_outage_memory`) are offered unticked and go into the status row as number field or choice ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))

## 1.22.8 (2026-12-13)
- 🌟 **New feature:** Lock - an optional door contact can block locking while the door is open, or ask before locking; the widget shows "Door open" ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))
- 🐛 **Bug fix:** Add device - zigbee plugs with a countdown (e.g. BlitzWolf BW-SHP15 / TS011F_plug_3) are offered as a socket with power, current, voltage and energy again, instead of a slider on the countdown; a run time in seconds or minutes is no longer offered as a slider, and a slider no longer takes an unrelated number as its actual value ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🐛 **Bug fix:** Add device - the feedback names the model of zigbee devices, and "Copy" works over plain HTTP as well ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))

## 1.22.7 (2026-12-12)
- 🌟 **New feature:** Add device - the device list filters by adapter and device kind, can hide devices that are already on the dashboard (also via aliases) and remembers the filters when pinned ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - Fully Kiosk Browser tablets are offered as screen switch and brightness (0-255) with battery and reachability, instead of a socket; volume, screensaver, motion detection and kiosk lock are offered unticked ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - devices of many more adapters get fitting widgets: air conditioners with a manufacturer profile (Mitsubishi, Daikin) one air control widget, Open-Meteo one weather widget, evcc the evcc widget, Worx mowers a mow switch with status, Denon/Marantz receivers power, volume and input, eufy cameras motion with battery; values with named states become a choice instead of a slider, sliders take min/max of the datapoint; settings and diagnostics of Alexa, UniFi and BackItUp are no longer offered ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Add device - the feedback for can cover a whole adapter (one section per device kind) and, on request, current values (numbers and true/false only); serial numbers, MAC addresses and names in the datapoint paths are replaced by placeholders, and the text stays below the size of a GitHub comment ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))

## 1.22.6 (2026-12-12)
- 🌟 **New feature:** Status datapoints - battery can now be read as a voltage (`batteryMode` voltage with a threshold in V), and the lock widget picks up the HomeMatic `OPERATING_VOLTAGE` of an HmIP-DLD ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))

## 1.22.5 (2026-12-12)
- 🐛 **Bug fix:** Door lock - a lock widget that already has its datapoint (e.g. an HmIP-DLD) is detected when its editor opens, instead of staying on the default preset that neither shows the state nor locks ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))

## 1.22.4 (2026-12-12)
- 🌟 **New feature:** Door lock - new layout "Large" with a big state symbol in the middle; buttons can highlight the possible actions instead of the current state, and "Open" can get its own fixed colour ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))

## 1.22.3 (2026-12-12)
- 🐛 **Bug fix:** Editor - "Add device" assistant: classic Homematic dimmers (HM-LC-Dim1T) come out as one dimmer instead of three, and the HmIP-DLD door lock is recognised as a lock ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🐛 **Bug fix:** A new ioBroker or a re-created Aura instance on the same address no longer shows (and saves) the dashboard of the previous installation that the browser still had cached ([#1099](https://github.com/hdering/ioBroker.aura/issues/1099))
- 🌟 **New feature:** Editor - "Add device" assistant: several devices can be inserted at once - tick them in the list (or "Select all shown" with a room, function or search filter), each comes with its suggested widgets, or with the choice made for it when it was opened ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Editor - "Add device" assistant: "Suggestion wrong?" prepares a feedback text for issue to copy - adapter, model, channel types, roles and the current choice, without serial numbers or names; nothing is sent ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))

## 1.22.2 (2026-12-11)
- 🐛 **Bug fix:** Editor - "Add device" assistant: a Shelly relay with an add-on temperature/humidity sensor is one switch with both values in its header (was a climate tile with the switch in its status row); device profiles now refine single models - the Shelly add-on readings are ticked only when the sensor reports a current value, and the device's own temperature is left out ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098))
- 🌟 **New feature:** Door lock - nuki-extended: log of who operated the lock, when and how (app, Nuki Web, keypad code, fingerprint, keypad button, button on the lock, automatic), failed attempts in red; the "last action" line shows the newest entry and opens the log on click. "Detect device" sets the log datapoint ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))

## 1.22.1 (2026-12-11)
- 🌟 **New feature:** The ioBroker admin shows where the dashboards use a state - in the object browser and before it is deleted (message `getStateUsages`)

## 1.22.0 (2026-12-11)
- 🌟 **New feature:** Editor - new "Add device" assistant (beta, detection still in progress - feedback in ): pick a device from ioBroker (filter by room, function or name), Aura detects what it can do from the roles of its datapoints (ioBroker type-detector) and inserts it as one finished tile with all datapoints filled in - side values such as humidity go into the header, a window contact becomes the window badge; readings can also go into the header and further switches into the status row ("One widget"), or every part becomes a tile of its own ("Separate widgets"); devices with several equal functions (e.g. two relays) start as a group. The device list is cached for the session and reloaded with "Refresh". Homematic devices are recognised by their channel types: floor heating valves show as read-only sensors named after their channel, window handles and water sensors are found, the CCU virtual keys and service values are left out ([#1098](https://github.com/hdering/ioBroker.aura/issues/1098), [#1089](https://github.com/hdering/ioBroker.aura/issues/1089))
- 🐛 **Bug fix:** Overview - "widget references to missing DPs" no longer lists separator rows of a list (`divider:1`), and a URL typed into a datapoint field (e.g. a chip's write DP) is shown as "URL instead of a datapoint" rather than as a missing datapoint
- 🐛 **Bug fix:** Datapoint picker - when a search only matches states of inactive instances (adapter disabled or not marked enabled), the empty list now says how many matches are hidden and in which instances, with a button to show them, instead of just "No results"
- 🌟 **New feature:** Door lock - new preset "Nuki (nuki-extended)": "Detect device" fills in lock state, commands (`_ACTION`), battery level, last action and, if a Nuki door sensor is paired, the door contact; the "last action" line now shows the name of a numeric value (e.g. "Open" instead of "3"), and battery percentages found by the detection now warn when low ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))

## 1.21.0 (2026-12-10)
- 🌟 **New feature:** New door lock widget – shows locked / unlocked / open / moving / jammed and offers lock, unlock and open (with confirmation before opening); presets for Matter and ioBroker type-detector locks, Homematic IP HmIP-DLD, Homematic Keymatic, Nuki via nuki-local and NukiHub/MQTT, plus custom values; own icon and color per state; "Detect device" fills in all datapoints ([#1092](https://github.com/hdering/ioBroker.aura/issues/1092))

## 1.20.1 (2026-12-10)
- 🐛 **Bug fix:** Web components from the repository, adapter update offers and Aura's own update check work again with js-controller 8, which keeps the repository content in a file instead of system.repositories
- 🌟 **New feature:** Chart, Room climate - new option `showMinMaxAsValue` shows the lowest and highest value of the selected time range as numbers; the room climate custom layout gets a matching `minmax` field
- 🌟 **New feature:** List, Dynamic list - font size of the row name and the row value, list-wide (`labelFontSize`, `valueFontSize`) and per row (`fontSize`, `valueFontSize`); the row setting wins

## 1.20.0 (2026-12-10)
- 🌟 **New feature:** Editor - find & replace datapoints across all widgets: one id or a whole folder (`alias.0.livingroom` → `alias.0.living`), with a preview, per-match selection, a warning for ids that do not exist yet and a single undo step; also available from the overview's missing-datapoints card and as the MCP tool `aura_replace_datapoint` ([#681](https://github.com/hdering/ioBroker.aura/issues/681))
- 🐛 **Bug fix:** Overview - the check for widgets pointing to missing datapoints now also covers list rows, chart series and `dp` fields ([#681](https://github.com/hdering/ioBroker.aura/issues/681))

## 1.19.1 (2026-12-10)
- 🌟 **New feature:** Settings - new grid option "Every tab fills the width": with the fluid grid on design width Auto, each tab stretches to the full window width on its own, instead of narrower tabs keeping a gap on the right ([#1095](https://github.com/hdering/ioBroker.aura/issues/1095))

## 1.19.0 (2026-12-10)
- 🌟 **New feature:** Fill level - charge, discharge and connection status can match an exact value ("equals ..."), e.g. a status datapoint where 1 = charging and 2 = not charging
- 🐛 **Bug fix:** Admin login behind the web adapter with authentication (Basic, login page, OAuth/OIDC) no longer loops back to the PIN prompt - the session token now travels in its own `X-Aura-Token` header instead of `Authorization` ([#1082](https://github.com/hdering/ioBroker.aura/issues/1082))
- 🌟 **New feature:** Widgets - own CSS class names per widget (Edit → Advanced → "Own CSS classes"), several separated by spaces, to target one or several widgets from custom CSS ([#1083](https://github.com/hdering/ioBroker.aura/issues/1083))
- 🌟 **New feature:** CSS & JS - code editor with syntax highlighting, live syntax check (errors underlined in red), bracket matching, search & replace and suggestions for Aura CSS classes, theme variables, own widget classes and the window.aura API; "Format" button (Shift+Alt+F) tidies and indents the code ([#1084](https://github.com/hdering/ioBroker.aura/issues/1084))
- 🐛 **Bug fix:** Editor - resizing or moving the lowest widget at the bottom of the page no longer makes the page jump and the widget shrink further than the mouse moved ([#1085](https://github.com/hdering/ioBroker.aura/issues/1085))
- 🌟 **New feature:** Editor - widget size can be entered in grid cells (Edit → Advanced → width / height, with − / + buttons); widgets that would be covered move down, fields that a setting controls (content auto-height, mirror "Same size as source", folded widget) are greyed out with the reason ([#1086](https://github.com/hdering/ioBroker.aura/issues/1086))
- 🐛 **Bug fix:** Lists - name tokens like `{{parentname}}` no longer stay unresolved after the connection dropped (e.g. phone waking up); names that could not be read are fetched again on reconnect ([#1088](https://github.com/hdering/ioBroker.aura/issues/1088))
- 🌟 **New feature:** PIN protection for single widgets (widget menu "Access protection", using the named PINs from Access protection): "Protect the display" shows only a padlock until the PIN is entered - title, datapoints and settings stay in the adapter vault; "Protect the controls" keeps the widget visible but asks for the PIN before switching, pressing or adjusting it (also in its click popup), optionally only for chosen actions (e.g. only switching on, only opening a shutter, single enum values) or chosen datapoints (list rows by name), open for a few seconds / until the tab changes / until reload; covers every control of the widget, including camera buttons and intercom, scenes, status overview actions, script and adapter actions, announcements, timer schedules, group switching and writes from HTML widgets and web components
- 🌟 **New feature:** Admin - "Access protection" (named PINs and everything that uses them) is now a main menu entry of its own instead of a part of Layouts; old links still lead there; a new "Protected widgets" list shows every widget with a PIN of its own, popups included - display PIN, control PIN with the guarded actions or datapoints and how long it stays open, alarm keypad - with a jump to the widget in the editor
- 🐛 **Bug fix:** Calendar - events that have already ended disappear within a minute instead of staying until the next refresh (default every 30 minutes)
- 🌟 **New feature:** Admin - the "Load times" page is no longer in the Aura admin menu, and its "Performance diagnostics" settings are hidden in the instance configuration; measuring and the Load times widget are unchanged
- 🐛 **Bug fix:** Widgets - texts the widgets draw themselves (empty and loading notes, status lines, buttons, tooltips, fallback labels, relative times and dates) now follow the frontend language; many were always German, e.g. adapter status, script status, adapter logs, load times, shutter, camera, timer, status overview, bins, iFrame and list filters. The widget editor is translated as well: every settings panel of the edit dialog, the custom layout and condition editors, list, filter and sort editors, widget type names and hints
- 🐛 **Bug fix:** Web components - components now speak the language of the Aura frontend (`systemLang` is the frontend language, not the ioBroker system language), and switch along when it changes

## 1.18.3 (2026-12-06)
Release v1.18.3

## 1.18.2 (2026-12-06)
- 🌟 **New feature:** Timer - collapsed timers show the next switching and the target state in their header; existing collapsed timers get these header entries once, new ones on creation, and the header editor offers "Insert switching status" ([#1075](https://github.com/hdering/ioBroker.aura/issues/1075))
- 🌟 **New feature:** Calendar - the font size slider under Look shows the resulting size in px

## 1.18.1 (2026-12-05)
- 🐛 **Bug fix:** Energy flow (evcc) - the energy bar now shows every loadpoint of the evcc instance, also those beyond the configured loadpoint count (e.g. heating rods)
- 🌟 **New feature:** Energy flow (evcc) - energy bar: loadpoints are grouped under one bracket like in evcc (can be switched off)
- 🌟 **New feature:** Energy flow (evcc) - energy bar: metered consumers (e.g. smart plugs) get their own bracket and are taken out of the house consumption
- 🌟 **New feature:** Energy flow (evcc) - energy bar: consumers can be imported from the power datapoints ioBroker already has (smart plugs etc.), with name, room and a matching icon

## 1.18.0 (2026-12-05)
- 🌟 **New feature:** Status overview - firmware updates: HomeMatic IP FIRMWARE_UPDATE_STATE is recognised ("Update available", "Transferring", "Updating"), one row per device instead of two next to UPDATE_PENDING, and a new row button template "Shelly: start firmware update"; row buttons can be limited to datapoints matching a pattern ([#1070](https://github.com/hdering/ioBroker.aura/issues/1070))
- 🌟 **New feature:** Image widget - the fixed image URL now serves as default picture while the datapoint is empty or its picture fails to load; an empty datapoint without URL says "datapoint empty" instead of "not configured" ([#1071](https://github.com/hdering/ioBroker.aura/issues/1071))
- 🐛 **Bug fix:** Conditions - a widget hidden with "Reflow" keeps its state when it shows again on the desktop grid: HTML and iFrame widgets no longer reload their page with an empty card in between, charts and other widgets are not rebuilt ([#1072](https://github.com/hdering/ioBroker.aura/issues/1072))
- 🌟 **New feature:** Time switch - shows what it switches: the current value of the target datapoint in the header (On/Off, number with unit, "2/3 on" for several targets, a hand when it was changed manually after the last switching), the last and the next switching in the status line, and a marker on the event that switched last / switches next; new options `showTargetState`, `showLastRun`, `showNextRun`, adapter states `timers.<id>.lastRun` / `nextRun` ([#1073](https://github.com/hdering/ioBroker.aura/issues/1073))
- 🌟 **New feature:** Status symbols - an own status symbol can now be active by a condition over several datapoints (e.g. valve open AND pump on) instead of one datapoint value; AND/OR and brackets like in conditions, and a symbol may work without its own datapoint ([#1074](https://github.com/hdering/ioBroker.aura/issues/1074))

## 1.17.0 (2026-12-04)
- 🐛 **Bug fix:** Section menu - the open drawer sometimes showed the global theme instead of the layout's own light/dark design ([#1067](https://github.com/hdering/ioBroker.aura/issues/1067))
- 🐛 **Bug fix:** Announcements - output to a Sonos speaker (`sonos.N.root.<IP>.tts`) now plays: Sonos only plays audio files, so Aura sends it the URL of an MP3 of the online voice instead of the text ([#1068](https://github.com/hdering/ioBroker.aura/issues/1068))
- 🐛 **Bug fix:** Section bar - with a menu element (e.g. the clock) the sections only used half of the bar and were cut off although there was room up to the element; they now take all the free width ([#1069](https://github.com/hdering/ioBroker.aura/issues/1069))
- 🌟 **New feature:** Status overview - new category "Firmware updates" (off by default): lists devices with a pending firmware update (HomeMatic UPDATE_PENDING, zigbee2mqtt, Shelly, UniFi and similarly named datapoints, plus own patterns) ([#1070](https://github.com/hdering/ioBroker.aura/issues/1070))

## 1.16.0 (2026-12-03)
- 🐛 **Bug fix:** Editor - saving while another admin session saved changes in the meantime no longer overwrites them; both sessions' edits are merged (a value changed in both keeps the one being saved); a banner in the admin now tells you when another session saved

## 1.15.0 (2026-12-03)
- 🌟 **New feature:** Status overview - layout "Two lines" can mark entries put back with "Later" (chip with the date until when, grey dot), new option `markSnoozed`
- 🌟 **New feature:** Editor - "Copy / move …" in the widget menu opens a target picker: move or copy a widget into any group (in any tab or layout, nested ones included), out of a group or to another tab; a group child sent to another tab through the menu is now moved instead of copied ([#1066](https://github.com/hdering/ioBroker.aura/issues/1066))

## 1.14.1 (2026-12-03)
- 🐛 **Bug fix:** Status overview - the published `count` now matches the widget's chip: snoozed ("Later") and excluded entries no longer count, a snooze running out counts again, closed entries are reset to `active: false`, and entries every widget excludes are dropped from the list

## 1.14.0 (2026-12-03)
- 🌟 **New feature:** Icon picker - upload your own icons (SVG, PNG, GIF, WebP) under "Own icons", sorted into folders, and use them in any icon field; they are kept in the instance storage and included in the downloaded backup ([#1064](https://github.com/hdering/ioBroker.aura/issues/1064))
- 🌟 **New feature:** Conditions - new effects "Glow" (steady halo, no blinking), "Spin" (clockwise or counter-clockwise, e.g. for a fan icon), "Flip" and "Shake", plus a speed setting (slow / normal / fast, or taken from a datapoint - e.g. the fan level sets how fast its icon turns, 0 stops it) for every moving effect; available on widgets, their title / icon / value, list rows and grid cells ([#1065](https://github.com/hdering/ioBroker.aura/issues/1065))
- 🌟 **New feature:** Conditions - six more effects for a widget's title / value, list rows and grid cells: "Colour change" (alternates with a second colour and stays readable), "Heartbeat", "Highlight" (marker behind the text), "Flash on change" (lights up once whenever the value changes), "Alternating text" (shows a second text in turn, e.g. "fertig!") and "Ticker" (scrolls a text too long for its space); the last two on texts only ([#1065](https://github.com/hdering/ioBroker.aura/issues/1065))
- 🌟 **New feature:** Conditions of tabs and sections - "Glow" and "Shake" for the whole entry, plus an effect of its own for the label and the icon (every element effect, e.g. a spinning fan icon or an alternating text on the tab) ([#1065](https://github.com/hdering/ioBroker.aura/issues/1065))

## 1.13.0 (2026-12-02)
- 🌟 **New feature:** Waste collection, waste schedule and calendar now match the static list (bold title, divider line under the header, list-sized row text); the header divider of these widgets and both lists can be switched off in the header dialog
- 🐛 **Bug fix:** Appearance - a newly added widget no longer shows "Reset" right away, and resetting keeps the widget type's default icon instead of switching to a different one
- 🌟 **New feature:** Waste schedule - the compact layout can now place its entries at the top, middle or bottom of the widget (Appearance > Vertical position)
- 🌟 **New feature:** Typography - the font size now also scales icons and controls (shutter up/stop/down buttons, toggles, checkboxes, +/− and player buttons, circle menus, custom-layout cells, list rows, status symbols, chips, tables, slider thumbs, countdown, timer, alarm and waste bins), not just the text; a separate "Icons & controls" size lets buttons and icons be scaled independently of the text (empty = follows the font size)
- 🐛 **Bug fix:** Binary sensor - the icon of the card and minimal layouts is no longer squeezed flat when the tile is too short for a larger font size
- 🌟 **New feature:** Web component - new option "Fit height to content": the tile grows and shrinks with components that support it (manifest size.autoHeight), e.g. when a section of the component is expanded ([#1061](https://github.com/hdering/ioBroker.aura/issues/1061))
- 🐛 **Bug fix:** Thermostat / Climate - the + and − of the step buttons sit in the middle of the button again instead of near its bottom edge, also in the dial and custom layouts
- 🐛 **Bug fix:** Weather - the compact and minimal layouts fill their tile again instead of shrinking to a tiny size (they were sized as if they drew the title row and the forecast)
- 🌟 **New feature:** Design - each layout or section can now have its own light/dark switching (Design > Theme); set a layout to "Fixed" to keep it dark while the other layouts follow the datapoint or the browser ([#1063](https://github.com/hdering/ioBroker.aura/issues/1063))
- 🌟 **New feature:** Appearance - new switch "Fit to content on phone/tablet" for lists and other content widgets: on the desktop they keep the height drawn to match their neighbours, in the stacked phone/tablet view they shrink to their content instead of leaving empty space ([#1053](https://github.com/hdering/ioBroker.aura/issues/1053))

## 1.12.1 (2026-12-01)
- 🌟 **New feature:** Theme - CSS variables tuned for a layout or section can be saved as an own theme ("Save as own theme" in the CSS variables card) ([#1048](https://github.com/hdering/ioBroker.aura/issues/1048))

## 1.12.0 (2026-12-01)
- 🐛 **Bug fix:** Theme editor - long CSS variable values (e.g. gradients) now wrap and stay fully readable, and a pencil button takes the preset value over for editing ([#1055](https://github.com/hdering/ioBroker.aura/issues/1055))
- 🌟 **New feature:** Announcements - a rule can also write its text to datapoints, e.g. a Sonos speaker or SayIt, each with its own volume (`80;Text`), and optionally skip the Aura devices ([#1049](https://github.com/hdering/ioBroker.aura/issues/1049))
- 🌟 **New feature:** AI/MCP - the dashboard overview and the create answers now name the layout, section and tab ids a "jump to tab" click action needs, and a rename can change the slug on request ([#1056](https://github.com/hdering/ioBroker.aura/issues/1056))

## 1.11.0 (2026-11-30)
- 🐛 **Bug fix:** Faster start after a long pause on phones - Aura reconnects within about 3 s instead of up to 20 s when the old connection died in the background, and the weather widget shows the last forecast right away until fresh data arrives ([#1039](https://github.com/hdering/ioBroker.aura/issues/1039))
- 🌟 **New feature:** Slideshow - the viewer bar has a refresh button that re-reads the folder at once, independent of the rescan interval ([#1044](https://github.com/hdering/ioBroker.aura/issues/1044))
- 🐛 **Bug fix:** iFrame - single-page apps like Paperless-ngx work through the proxy under `/aura/` again: Safari no longer ends on a 404 page after the login, and pages load when the web instance requires a login ([#1047](https://github.com/hdering/ioBroker.aura/issues/1047))
- 🌟 **New feature:** Theme - designs and CSS variables can be set separately for light and dark per layout and section, without switching "follow the browser" on and off; a new light/dark switching setting picks fixed, datapoint or browser ("fixed" hides the sun/moon button). Layout designs now also apply while the theme follows the browser ([#1048](https://github.com/hdering/ioBroker.aura/issues/1048))
- 🌟 **New feature:** HTML widget - new "Fill tab" switch under "Look", as with the iFrame: the widget covers the whole tab area ([#1050](https://github.com/hdering/ioBroker.aura/issues/1050))
- 🐛 **Bug fix:** Popup designer - custom CSS (e.g. a custom font) now also applies to the popup canvas in the admin when "also apply in the editor" is on, as in the dashboard editor ([#1052](https://github.com/hdering/ioBroker.aura/issues/1052))
- 🐛 **Bug fix:** Less load on large installations, especially with the jsonl database - the idle-state summary and the idle-return countdown no longer scan the whole object database several times a minute
- 🐛 **Bug fix:** Selection - the security prompt now also applies to "Selection" cells in the custom layout: a cell that writes the widget's datapoint asks with the widget's prompt, and every selection cell has its own "Security prompt" switch ([#1054](https://github.com/hdering/ioBroker.aura/issues/1054))

## 1.10.0 (2026-11-28)
- 🐛 **Bug fix:** AI/MCP - the datapoint check no longer reports the condition placeholders `{dp}` and `{list:...}` as missing datapoints ([#1045](https://github.com/hdering/ioBroker.aura/issues/1045))
- 🌟 **New feature:** Slideshow - new layout "Viewer" to browse a folder by hand (e.g. camera recordings): arrows above or below the picture, counter, play/pause, skip 10 s, seek bar and mute for videos, newest first, keyboard arrows and fullscreen ([#1044](https://github.com/hdering/ioBroker.aura/issues/1044))

## 1.9.2 (2026-11-28)
Release v1.9.2

## 1.9.1 (2026-11-27)
- 🐛 **Bug fix:** Mirror - the mirror now shows its source's header (title colour and size, symbol place, header items) and can format its own header (Appearance -> Header); settings it leaves unset follow the source ([#1042](https://github.com/hdering/ioBroker.aura/issues/1042))
- 🐛 **Bug fix:** Web component - after a reconnect the component kept the light theme instead of the dark one ([#1043](https://github.com/hdering/ioBroker.aura/issues/1043))

## 1.9.0 (2026-11-27)
- 🌟 **New feature:** Chart (extended) - the hover tooltip can be switched off (Behavior > Tooltip on hover) ([#1040](https://github.com/hdering/ioBroker.aura/issues/1040))
- 🌟 **New feature:** Mirror - follows the source's "fit height to content" (e.g. HTML widget); can be switched on or off for the mirror alone; new option "Same size as source" keeps the mirror at the source's width and height ([#1041](https://github.com/hdering/ioBroker.aura/issues/1041))
- 🌟 **New feature:** Collapsible widgets - new "Link group" option: widgets with the same group name either collapse the others when one expands (only one open at a time) or expand and collapse together ([#1038](https://github.com/hdering/ioBroker.aura/issues/1038))

## 1.8.0 (2026-11-27)
- 🌟 **New feature:** Alarm system - works without the alarm adapter: every control (state, modes, zones, contacts, countdown, notices, panic, PIN request) can be bound to your own datapoints; mode buttons and zones come from a list in the settings or from a JSON datapoint and get their own labels, icons and colours; systems with one boolean per mode are supported, and the PIN can be checked by Aura against a named PIN ([#1037](https://github.com/hdering/ioBroker.aura/issues/1037))

## 1.7.0 (2026-11-26)
- ⚠️ **Breaking change:** Aura moves into the web adapter - reachable as <web-port>/aura/, the own port 8095 is deprecated; please follow the upgrade notice ([#997](https://github.com/hdering/ioBroker.aura/issues/997))
- 🌟 **New feature:** Status overview - greatly extended: tabbed configuration dialog, table layout with configurable rows, battery voltage/percent with own thresholds (also for 1.5 V cells), additional battery/alarm/window/light datapoints, own device names, documenting battery changes, counts as header values
- 🌟 **New feature:** Chart - selectable bar interval for consumption series (incl. per quarter), smoother live updates, command datapoint keeps external from/to fields in step ([#1036](https://github.com/hdering/ioBroker.aura/issues/1036))
- 🌟 **New feature:** Device card - further datapoints under short names, usable as {{name}} in the card's widgets ([#1007](https://github.com/hdering/ioBroker.aura/issues/1007))
- 🌟 **New feature:** Grid & Mobile - own column count for phones in landscape ([#1030](https://github.com/hdering/ioBroker.aura/issues/1030))
- 🌟 **New feature:** Web components - bind the edited value to a datapoint; clear message when a component cannot be loaded ([#958](https://github.com/hdering/ioBroker.aura/issues/958))
- 🌟 **New feature:** Click actions accept datapoint placeholders in URLs; the datapoint picker can pin its filters ([#1006](https://github.com/hdering/ioBroker.aura/issues/1006))
- 🌟 **New feature:** History - VictoriaMetrics recognised as history source ([#1020](https://github.com/hdering/ioBroker.aura/issues/1020))
- 🌟 **New feature:** New Aura icon for adapter, browser tab, home screen and loading screen
- 🐛 **Bug fix:** Performance and stability - faster tab switching with groups, no more stalls of large installations after updates or reconnects, dashboards reload reliably after an update
- 🐛 **Bug fix:** MCP server - far fewer false warnings and refusals when AI agents edit dashboards
- All 65 changes: https://github.com/hdering/ioBroker.aura/releases/tag/v1.7.0

## 1.4.0-next.0 (2026-11-21) — next/test release
- 🌟 **New feature:** Add widget dialog - the "Web components" section shows how many components are available
- 🌟 **New feature:** Status overview - the many settings moved from the options panel into a tabbed dialog "Configure status overview" (categories with a list on the left and their settings on the right, datapoints, reminder list, rows, names, battery types); the panel keeps only the quick display options
- 🌟 **New feature:** Status overview - new setting "Additional battery datapoints" in the battery category: datapoints matching these patterns (text or /regex/) count as batteries even without a battery role, e.g. Shelly devices mirrored over MQTT; numbers or text are read as a level in %, booleans as a low-battery flag

## 1.3.0-next.0 (2026-11-20) — next/test release
- 🐛 **Bug fix:** Status overview - aliases filed as alias.0.<room>.<device>.<state> now count as one device each instead of the whole room folder, so a percent battery alias no longer hides the voltage and LOWBAT aliases of the other devices in that room; device names and the battery level lookup follow ([#1002](https://github.com/hdering/ioBroker.aura/issues/1002))
- 🌟 **New feature:** Status overview - new layout "Table": every part of a row is a column lined up across all rows, so values, battery types and rooms sit under each other, with a header row of column names; new "Row layout" setting to order, place (left / behind the name / right; two-line layout: line 1 / line 2 / right) and hide the parts of a row, e.g. the battery type before the value ([#1003](https://github.com/hdering/ioBroker.aura/issues/1003))
- 🌟 **New feature:** Adapter - new message "help": a description of all messages for AI agents (e.g. pi-agent) and script authors, and common.supportedMessages.help
- 🌟 **New feature:** Datapoint picker - new "Pin filters" button: the chosen filters (e.g. adapter "alias") are remembered and every picker opens with them; changes are kept while pinned, "Unpin" goes back to the default ([#1005](https://github.com/hdering/ioBroker.aura/issues/1005))
- 🌟 **New feature:** Click actions - the URL of "External link" and "iFrame popup" may contain datapoint placeholders: {dp} is the value of the clicked list row (or the widget's datapoint), {adapter.0.id} that of any datapoint; e.g. http://{dp}/ opens an IP stored in a datapoint, a missing http:// is added ([#1006](https://github.com/hdering/ioBroker.aura/issues/1006))

## 1.2.0-next.0 (2026-11-19) — next/test release
- 🌟 **New feature:** Web components - bind the value a component edits (e.g. a schedule or a list) to a datapoint (new widget option value datapoint); JSON text arrives as an object and changes are written back ([#958](https://github.com/hdering/ioBroker.aura/issues/958))
- 🐛 **Bug fix:** Status overview - mains-powered HomeMatic IP devices (plugs, switches, dimmers) whose OPERATING_VOLTAGE reads 0 V are no longer reported as weak batteries; entries already remembered for them disappear ([#1000](https://github.com/hdering/ioBroker.aura/issues/1000))
- 🌟 **New feature:** Status overview - new "Detected datapoints" list in the widget editor: every found datapoint has a checkbox to hide it (stored in the existing exclusion list), and an alias and the datapoint it reads from are marked as duplicates, with one click to hide all originals or all aliases ([#1002](https://github.com/hdering/ioBroker.aura/issues/1002))


## 1.0.2 (2026-11-15)
- 🌟 **New feature:** Thin loading bar along the top edge while the values are refreshed after the app wakes up or reconnects ([#992](https://github.com/hdering/ioBroker.aura/issues/992))
- 🌟 **New feature:** Circle menu - hide single entries (e.g. Stop for shutters, −/+ for thermostats) with the eye in the order list; thermostat and room climate can drop the setpoint in the middle of the open menu ([#993](https://github.com/hdering/ioBroker.aura/issues/993))

## 1.1.0-next.3 (2026-11-18) — next/test release
- 🌟 **New feature:** Status overview - choose which battery datapoints count: boolean (LOWBAT), percent, volt and millivolt, with an own warning threshold in volts; a device shows one row (percent before voltage before LOWBAT), so battery voltages like OPERATING_VOLTAGE or a Zigbee "voltage" can be listed all the time ([#1000](https://github.com/hdering/ioBroker.aura/issues/1000))
- 🐛 **Bug fix:** Status overview - the adapter field under "Restriction" is now labelled as an include filter ("only these adapters, empty = all"), and the exclusion pattern shows how to hide a whole adapter ([#998](https://github.com/hdering/ioBroker.aura/issues/998))
- 🌟 **New feature:** Web components - when a component cannot be loaded, the widget now says why: its file is not served (upload the adapter again) or the shared React (/lib/esm/react-19.js) is missing, which behind the web extension needs web 9.2.0; the backend check ("Check backend") reports the same for the web extension's instance; behind the web extension (<web>/aura/) with web before 9.2.0, Aura now serves /lib/esm/react-19.js itself, so web components such as flow, TR-064 or Laundrylens load there too (after a restart of the web instance)
- 🐛 **Bug fix:** Universal widget (custom grid) - a cell without its own horizontal alignment is centred; the editor now marks "Centre" for it instead of "Left", so choosing "Left" takes effect right away ([#1001](https://github.com/hdering/ioBroker.aura/issues/1001))

## 1.1.0-next.2 (2026-11-17) — next/test release
- 🐛 **Bug fix:** Last change - the datapoint field for the timestamp is now also shown when the widget has its own datapoint; a fixed id left there (e.g. in a device card child) made every card show the same time and could not be seen or cleared ([#996](https://github.com/hdering/ioBroker.aura/issues/996))

## 1.1.0-next.1 (2026-11-17) — next/test release
- 🐛 **Bug fix:** Status overview - classic HomeMatic window/door contacts (role value.window, e.g. HM-Sec-SCo) are now found, one row per window; a heating group's window state no longer duplicates the contacts of its room
- 🌟 **New feature:** Status overview - better default names: generic channel names like "Channel sensor" give way to the device name, and a state name repeating its channel ("X:0.LOW_BAT") loses the prefix; new name filter preset to drop the HomeMatic channel number
- 🌟 **New feature:** Status overview - own display names per device ("Edit device names"), used for every row of the device, the remembered hints and the history

## 1.1.0-next.0 (2026-11-16) — next/test release
- 🐛 **Bug fix:** Adapter - no more "adapter is shutting down" warnings and "Connection is closed" rejection when the instance restarts itself right after an update
- 🌟 **New feature:** The loading bar along the top edge also runs while the connection to ioBroker is being established (start-up, reconnect) until the offline banner appears, so a page without any hint is always current

## 1.0.2 (2026-11-15)
- 🌟 **New feature:** Thin loading bar along the top edge while the values are refreshed after the app wakes up or reconnects ([#992](https://github.com/hdering/ioBroker.aura/issues/992))
- 🌟 **New feature:** Circle menu - hide single entries (e.g. Stop for shutters, −/+ for thermostats) with the eye in the order list; thermostat and room climate can drop the setpoint in the middle of the open menu ([#993](https://github.com/hdering/ioBroker.aura/issues/993))

## 1.0.1 (2026-11-15)
- 🐛 **Bug fix:** Clients - a client delete via clients.deleteRequest written with ack=true is now ignored and logged instead of executed; write it without ack
- 🐛 **Bug fix:** Network requests to the WebSocket proxy and through the web extension now time out instead of hanging
- 🐛 **Bug fix:** Device card - without frame, its widgets no longer end short on the right in the phone/tablet stack in browsers with classic scrollbars such as Fully Kiosk ([#989](https://github.com/hdering/ioBroker.aura/issues/989))
- 🌟 **New feature:** Section menu - new option to pin the hamburger in the tab bar, so it stays reachable when a tab further along is open (mainly on phones)
- 🐛 **Bug fix:** Tab bar - with centred or right-aligned tabs on phones, the section-menu hamburger was cut off and the first tabs could not be scrolled into view

## 1.0.0 (2026-11-14)
- 🐛 **Bug fix:** Device card - a frameless card no longer shows a phantom border (offset and wider gaps) on tablet and phone ([#989](https://github.com/hdering/ioBroker.aura/issues/989))
- 🐛 **Bug fix:** Device card - the last-change timestamp of a child whose datapoint uses {{parent}} is shown again ([#989](https://github.com/hdering/ioBroker.aura/issues/989))

## 0.115.1 (2026-11-14)
- 🐛 **Bug fix:** Group - a mirrored device card or group no longer scrolls inside a group on phones and tablets ([#988](https://github.com/hdering/ioBroker.aura/issues/988))

## 0.115.0 (2026-11-13)
- 🌟 **New feature:** Editor - arrange mode on touch devices: tap a widget, drag its grip to move it and its corner to resize it on tablets and phones ([#699](https://github.com/hdering/ioBroker.aura/issues/699))
- 🌟 **New feature:** Editor - a short note when "scale like the frontend" is switched on, explaining that the shown heights follow the preview while the design grid is saved

## 0.114.2 (2026-11-13)
- 🌟 **New feature:** Group / Device card - new "No frame" option: no background, border or inner spacing, the widgets inside sit on the tab grid with the same edges and height as outside ([#981](https://github.com/hdering/ioBroker.aura/issues/981))
- 🌟 **New feature:** Editor - resizing a widget shows its live size (grid cells and px) ([#981](https://github.com/hdering/ioBroker.aura/issues/981))
- 🌟 **New feature:** Editor - nested groups without a header (e.g. a device card in a group) no longer stack their toolbars: the innermost one is shown, a button switches to the parent, and each level has its own colour ([#981](https://github.com/hdering/ioBroker.aura/issues/981))
- 🐛 **Bug fix:** Editor - a widget menu opened inside a group or device card now closes on a click into an empty spot of the group ([#981](https://github.com/hdering/ioBroker.aura/issues/981))
- 🌟 **New feature:** Editor - new toolbar switch "Scale like the frontend": with the fluid grid the editor shows the widgets stretched exactly as the frontend does on the guidelines' target size; positions are still stored in grid cells ([#981](https://github.com/hdering/ioBroker.aura/issues/981))

## 0.114.1 (2026-11-13)
- 🐛 **Bug fix:** Editor - dragging a widget no longer stutters: the grid library is back on the smooth version (react-grid-layout 2.2.4), its text is not selected any more, picking a widget up no longer restyles the whole page, widgets making room jump to their place instead of gliding, dropping no longer re-renders every widget on the page, the admin editor no longer re-renders four times a second while idle, and returning to the browser window no longer re-reads every datapoint while the first drag runs ([#982](https://github.com/hdering/ioBroker.aura/issues/982))

## 0.114.0 (2026-11-13)
- 🐛 **Bug fix:** Datapoints - object names of timers, status overview and published lists are now English, and popup.close is a write-only button
- 🐛 **Bug fix:** Security - the built-in proxy (iframes, HTTP requests, feeds) no longer reaches services on the ioBroker host itself (localhost) or link-local addresses, and proxy and file routes refuse requests from foreign web pages; LAN devices stay reachable - use the LAN IP instead of localhost
- 🐛 **Bug fix:** Countdowns, announcements, status overview and published lists - a command to a device datapoint (not yet confirmed by its adapter) no longer counts as a value; script datapoints under 0_userdata and javascript still count right away
- 🐛 **Bug fix:** Client datapoints - reported values (lastSeen, screen resolution, idle.active, idle.enabled, speech.playing) are now read-only, and the auto-return and idle delays use the role level.timer
- 🌟 **New feature:** Instance settings - all texts of the adapter configuration are now available in all eleven admin languages
- 🐛 **Bug fix:** Speech output - SayIt's default browser instance FFFFFFFF now plays on every dashboard instead of on none
- 🐛 **Bug fix:** Widget editor - a right-click in a field of the edit dialog (e.g. the datapoint field) no longer closes the dialog; the browser's copy/paste menu opens instead
- 🌟 **New feature:** Tab bar / section bar - when the active tab or section changes (swipe, address, auto-return, click), a scrolling bar now centres it; on page load without animation, a bar moved by hand stays put until the active entry changes; the active entry carries aria-current ([#979](https://github.com/hdering/ioBroker.aura/issues/979))
- 🌟 **New feature:** Shutter and thermostat - optional security prompt (Behavior › Sicherheitsabfrage): every drive, slat change or setpoint change asks first and shows the target (e.g. "Close", "40% open", "21.5 °C"); Stop never asks, and the sliders then always send on release ([#977](https://github.com/hdering/ioBroker.aura/issues/977))
- 🌟 **New feature:** Web components - the "add widget" dialog also lists the components of adapters that are not installed yet, with name and picture from the repository (adapters with @iobroker/web-components 0.8 or newer)

## 0.113.3 (2026-11-12)
- 🐛 **Bug fix:** PIN protection - the "Editable via MCP" switch no longer turns itself off when the dashboard is saved, and a protected view no longer answers "wrong PIN" after a save that held it only as a locked placeholder
- 🐛 **Bug fix:** PIN protection - a tab the MCP added to a protected area no longer disappears when the admin editor saves before it has loaded that tab
- 🐛 **Bug fix:** Admin settings - the "Reachable on" option and its web-instance hint are now translated into all admin languages

## 0.113.2 (2026-11-12)
- 🐛 **Bug fix:** Web components - after an adapter update the browser loads the new files of its components instead of cached ones ([#954](https://github.com/hdering/ioBroker.aura/issues/954))
- 🐛 **Bug fix:** Thermostat - with a Homematic MANU_MODE datapoint the widget now shows the setpoint from SET_TEMPERATURE, so changes made on the device itself appear ([#973](https://github.com/hdering/ioBroker.aura/issues/973))
- 🌟 **New feature:** Timer and group actions - optional delay between target datapoints, so e.g. several shutters start one after another instead of all at once; the adapter runs the sequence and stop always acts on all at once ([#974](https://github.com/hdering/ioBroker.aura/issues/974))
- 🌟 **New feature:** Web components - settings of type selectSendTo and autocompleteSendTo (@iobroker/web-components 0.8) show the choices the adapter returns instead of a plain text field, e.g. the location of openmeteo-notify ([#975](https://github.com/hdering/ioBroker.aura/issues/975))

## 0.113.1 (2026-11-11)
- 🐛 **Bug fix:** PIN-protected sections - an unlocked view now picks up changes made via MCP (edited widgets, new tabs) without a page reload

## 0.113.0 (2026-11-11)
- 🌟 **New feature:** Adapter logs - all five ioBroker log levels (Silly, Debug, Info, Warn, Error) can be filtered separately; Silly entries no longer appear under Debug ([#969](https://github.com/hdering/ioBroker.aura/issues/969))
- 🌟 **New feature:** Adapter logs - adjustable font size for the log table ([#970](https://github.com/hdering/ioBroker.aura/issues/970))
- 🌟 **New feature:** Adapter status - adjustable font size and larger restart/update buttons with bigger touch targets ([#971](https://github.com/hdering/ioBroker.aura/issues/971))
- 🌟 **New feature:** Layouts - flow columns can be filled by height (masonry) or compactly with as few columns as needed, centred; columns are only re-dealt when a tab opens or the window width changes ([#939](https://github.com/hdering/ioBroker.aura/issues/939))

## 0.112.1 (2026-11-10)
- 🐛 **Bug fix:** MCP - a tab created in a PIN-protected section now goes into the PIN vault when the section is released for MCP editing, and is refused otherwise; the editor and "remove PIN" no longer drop tabs that exist only in the tab bar

## 0.112.0 (2026-11-10)
- 🌟 **New feature:** List - shutter rows get a button size option, like the Rollladen widget ([#943](https://github.com/hdering/ioBroker.aura/issues/943))
- 🐛 **Bug fix:** Web component - Aura draws the title, the component no longer adds its own second title (e.g. the name of the cameras' RTSP picture)
- 🌟 **New feature:** Web component - title and icon can come from the component instead of the widget (Title from / Icon from)
- 🌟 **New feature:** Web component - new option "Click on the component" (Off / Component): off by default - a click belongs to the widget and runs its normal click action; interactive components (e.g. calendar) need "Component"
- 🌟 **New feature:** Web component - dialogs of a component open as a popup of the widget and follow its popup options (size, fullscreen, look)
- 🐛 **Bug fix:** Adapter status - available updates follow the active repository: after switching back from Beta to Stable the Beta updates disappear right away instead of staying until admin's next repository check ([#962](https://github.com/hdering/ioBroker.aura/issues/962))

## 0.111.1 (2026-11-10)
- 🌟 **New feature:** Web components - dialogs of a component (a form or its own content) open in Aura's popup style instead of the browser dialog, full width on phones ([#957](https://github.com/hdering/ioBroker.aura/issues/957))
- 🌟 **New feature:** AI access (MCP) - new tool aura_web_components lists the installed web components with their tag, adapter, name, size and settings, so an AI can build web component widgets without guessing ([#956](https://github.com/hdering/ioBroker.aura/issues/956))
- 🐛 **Bug fix:** Web components - after an ioBroker restart or an adapter update the list of components no longer stays incomplete until the page is reloaded

## 0.111.0 (2026-11-09)
- 🌟 **New feature:** Timer - switching times are listed in ascending order of time instead of order of entry ([#960](https://github.com/hdering/ioBroker.aura/issues/960))
- 🐛 **Bug fix:** Web components - a component that subscribes to datapoints with a wildcard (e.g. `assistant-satellite.0.*`) now gets their changes ([#955](https://github.com/hdering/ioBroker.aura/issues/955))
- 🌟 **New feature:** Web components - a component can watch every object of a pattern (e.g. events of the calendar adapter); a component that throws in its object callback no longer breaks the object updates of the others ([#953](https://github.com/hdering/ioBroker.aura/issues/953))
- 🌟 **New feature:** Section menu - tabs can be listed as sub-entries under each section (collapsible or always open, per layout with a per-section override); a tap opens the tab directly ([#951](https://github.com/hdering/ioBroker.aura/issues/951))
- 🌟 **New feature:** Web components - own highlighted group "Web components" in "New widget" (tested, untested and missing-adapter entries plus "Other web component …") and in the widget type list; the edit dialog shows the component, its adapter and version; the fullcalendar calendar is now a tested component

## 0.110.0 (2026-11-08)
- 🌟 **New feature:** Advanced chart - a series can get its own y scale (e.g. valve position 0-100 % next to temperatures), hidden or shown on the far left or right in the series colour ([#959](https://github.com/hdering/ioBroker.aura/issues/959))
- 🌟 **New feature:** Advanced chart - reference lines and bands at a fixed value or a datapoint value (e.g. setpoint, comfort range), with label and value ([#959](https://github.com/hdering/ioBroker.aura/issues/959))

## 0.109.1 (2026-11-08)
- 🐛 **Bug fix:** Values written by widgets now follow the datapoint type - e.g. a shutter command "1" reaches a string datapoint (Mediola gateway) as text instead of being rejected as a number

## 0.109.0 (2026-11-08)
- 🌟 **New feature:** Dynamic list / status overview - name rules: a typed ">" now also matches the "›" separator, plus one-click presets "device only", "datapoint only" and "› to space" ([#950](https://github.com/hdering/ioBroker.aura/issues/950))
- 🌟 **New feature:** evcc - selectable power unit: kW (default), W or automatic (W below 1000 W) ([#947](https://github.com/hdering/ioBroker.aura/issues/947))

## 0.108.0 (2026-11-07)
- 🐛 **Bug fix:** PIN-protected tabs and sections can show their conditions and markers while locked - new option "Show markers and conditions while locked" in the PIN settings ([#944](https://github.com/hdering/ioBroker.aura/issues/944))
- 🐛 **Bug fix:** Mirror - a mirrored widget now shows its source's conditions, markers and click action; settings of the mirror itself still take precedence ([#945](https://github.com/hdering/ioBroker.aura/issues/945))
- 🐛 **Bug fix:** Web component - the flow diagram now updates as soon as it is changed and saved in the Flow tab of admin, without reloading the page ([#946](https://github.com/hdering/ioBroker.aura/issues/946))
- 🌟 **New feature:** Charts - pick a free date range from-to in the paging bar (e.g. a holiday); arrows page by its own length, linked charts follow, and an optional end datapoint makes it scriptable ([#931](https://github.com/hdering/ioBroker.aura/issues/931))
- 🌟 **New feature:** Charts - optionally return to the configured range and current date after N minutes without use, for wall tablets; linked charts follow ([#932](https://github.com/hdering/ioBroker.aura/issues/932))
- 🐛 **Bug fix:** Charts - windows up to 3 hours no longer break off for datapoints that log every few seconds; when the raw values exceed 1000 rows, the chart now fetches them in fine steps
- 🌟 **New feature:** Charts - computed series from several datapoints with a formula (e.g. voltage x current, sum of three meters); inputs logged on change keep their last value, works with delta bars and the previous-year comparison, plus a new period value "area over time" (W to Wh) for any series ([#930](https://github.com/hdering/ioBroker.aura/issues/930))
- 🐛 **Bug fix:** Menu - the header settings now work: title and icon can be shown above the menu entries (off by default, so existing menus stay unchanged) ([#949](https://github.com/hdering/ioBroker.aura/issues/949))
- 🌟 **New feature:** JSON table - the last row can be shown as a highlighted footer (e.g. a sum row) with its own colours, bold/italic and pinned to the bottom; it stays in place when sorting, searching or limiting rows. Header and footer settings now live together under Look ([#938](https://github.com/hdering/ioBroker.aura/issues/938))
- 🌟 **New feature:** Collapsible widgets - when expanded, the title row looks like the folded header (chevron in front, icon and title in the same place, same weight) and a click on it folds the widget again; switches and buttons in the row keep their own click ([#941](https://github.com/hdering/ioBroker.aura/issues/941))

## 0.107.0 (2026-11-06)
- 🌟 **New feature:** Map - own tile server is a regular map type again: URL template, min/max zoom as hard limits and attribution, e.g. for offline installs with a local tile cache ([#934](https://github.com/hdering/ioBroker.aura/issues/934))
- 🌟 **New feature:** Map - recorded tracks get the chart's time controls: range chips, paging by the active range, and linking with charts via link group or date/range datapoints; long tracks are simplified (Douglas-Peucker) instead of cut to the newest points ([#929](https://github.com/hdering/ioBroker.aura/issues/929))

## 0.106.2 (2026-11-06)
- 🐛 **Bug fix:** List / dynamic list - display "Auto" no longer shows a number datapoint as a switch while it reads 0 or 1
- 🐛 **Bug fix:** Camera - snapshot refresh no longer blanks the picture; the previous image stays until the next one has loaded

## 0.106.1 (2026-11-06)
- 🐛 **Bug fix:** Section menu / tab bar - datapoint, clock and text elements in a docked section bar or the tab bar no longer stick together; they get the same spacing as in the header. In the docked section bar the element position is now labelled left / right instead of top / bottom

## 0.106.0 (2026-11-06)
- 🐛 **Bug fix:** AI access (MCP) - backups taken before each change are now gzipped, a burst of changes within a minute shares one, and old ones are deleted (keep count and days configurable in the instance settings; existing files are cleaned up on start)
- 🐛 **Bug fix:** Chart - a series that drops out of a multi-series JSON datapoint now disappears from the time-series chart right away instead of staying drawn until reload ([#926](https://github.com/hdering/ioBroker.aura/issues/926))
- 🌟 **New feature:** Universal widget (custom grid) - new per-cell line height option, so large values fit flat cells instead of being cut at the top ([#933](https://github.com/hdering/ioBroker.aura/issues/933))
- 🌟 **New feature:** AI access (MCP) - with the web adapter extension switched on, the MCP endpoint is also reachable as `<web-port>/aura/mcp` and authenticates with its own token even when the web instance requires a login (needs a web adapter newer than 9.2.0)
- 🐛 **Bug fix:** Aura writes its own instance settings at most once per start - a PIN reset or an MCP token stored in clear text no longer restarts Aura (and the web instance with the extension switched on) several times in a row
- 🌟 **New feature:** Web components - every ioBroker web component of an installed adapter (e.g. the flow diagram of the flow adapter) appears as a widget of its own in the "New widget" dialog, with its own name, icon, size and settings, Aura's theme colors and tab navigation; the flow diagram can be added even before the flow adapter is installed (its settings name the missing adapter), the edit dialog shows the component's name as widget type, and title and icon are on by default ([#891](https://github.com/hdering/ioBroker.aura/issues/891))
- 🌟 **New feature:** Settings - new option "Reachable on: only via the web instance (/aura/)" closes Aura's own port 8095 for the network; instance links and the MCP client block then point to `<web-port>/aura/`
- 🌟 **New feature:** js-controller 8 - Aura's port and listen address show up in the host's used resources, and a port already held by another instance is named in the log
- 🐛 **Bug fix:** Web adapter extension - together with another web extension that handles its own WebSockets (e.g. victron-cerbo), every socket connection of the web instance was closed right after connecting ("ws connection error: CLOSE_ABNORMAL", endless reconnects); Aura now leaves the web instance's WebSocket listeners untouched
- 🐛 **Bug fix:** HTML widget - with "fit height to content" switched on, no scrollbar appears in the frame after resizing the browser window anymore; the "Allow scrolling" option is greyed out in that mode ([#940](https://github.com/hdering/ioBroker.aura/issues/940))

## 0.105.0 (2026-11-05)
- 🌟 **New feature:** Charts - range chips and paging bar can each be made bigger (touch size) and moved below the chart ([#871](https://github.com/hdering/ioBroker.aura/issues/871))
- 🐛 **Bug fix:** Fullscreen - the close button no longer covers the top-right corner of the widget ([#871](https://github.com/hdering/ioBroker.aura/issues/871))
- 🌟 **New feature:** Countdown - announce a text or sound file when the countdown ends, on the device that started it, on all devices or on selected ones ([#918](https://github.com/hdering/ioBroker.aura/issues/918))
- 🌟 **New feature:** New Announcements widget - create, switch and test announcement rules for this device right in the dashboard; Admin - Announcements shows them as "from device" and can take them over ([#918](https://github.com/hdering/ioBroker.aura/issues/918))
- 🐛 **Bug fix:** Popup views - widgets hidden by a "show on match" condition no longer flash briefly when the popup opens, and the popup opens straight at its final height instead of shrinking into it ([#924](https://github.com/hdering/ioBroker.aura/issues/924))
- 🌟 **New feature:** Timer - an event can announce a text or sound file when it fires, on the device it was saved on or on all devices; a timer may then run without target datapoint ([#918](https://github.com/hdering/ioBroker.aura/issues/918))
- 🐛 **Bug fix:** Mirror - status symbols (battery, reachability, own symbols) of mirrored Universal, Button, Gauge and similar widgets now show in the mirror too ([#927](https://github.com/hdering/ioBroker.aura/issues/927))
- 🐛 **Bug fix:** Dimmer, Shutter - after a slider drag that ended off the slider (cancelled touch, keyboard, pointer released elsewhere) the widget no longer sticks to the dragged value and follows status updates again ([#935](https://github.com/hdering/ioBroker.aura/issues/935))
- 🐛 **Bug fix:** Instance links - with "reachable via web adapter" switched on, the quick links now also offer the backend under `<web-port>/aura/#/admin` ([#936](https://github.com/hdering/ioBroker.aura/issues/936))
- 🐛 **Bug fix:** Universal widget - the "Fullscreen" switch of a cell's click action now sticks, and the cell popup opens fullscreen; same for a list row's own click action ([#937](https://github.com/hdering/ioBroker.aura/issues/937))
- 🌟 **New feature:** Light - colour temperature and brightness range follow the datapoint's min/max when the Min/Max fields are left empty, so one shared popup fits lamps with different ranges; typed values still override ([#923](https://github.com/hdering/ioBroker.aura/issues/923))
- 🌟 **New feature:** Light - new option "Detect datapoints when shown" finds switch, brightness, colour and colour temperature in the lamp's channel at runtime (alias names ON, DIMMER, TEMPERATURE, RGB, HUE/SAT …), so ONE light widget in a shared list popup fits every lamp - no helper script or popup variants; auto-detect now also recognises single RGB hex datapoints ([#925](https://github.com/hdering/ioBroker.aura/issues/925))
- 🌟 **New feature:** Lists - rows set to "Automatic" open a fitting built-in popup per device type (light, switch, dimmer, shutter, thermostat, window contact, sensor, value), editable under Admin › Popups; a lamp opens the light popup, which finds brightness, colour and colour temperature itself; the "Click on row" tab lists what each row was recognised as and which popup it opens; Admin › Popups › List rows picks another popup per type for all lists, e.g. an edited copy ([#925](https://github.com/hdering/ioBroker.aura/issues/925))
- 🐛 **Bug fix:** Datapoint roles - colour temperature datapoints are no longer taken for a thermostat, and motion or other sensor datapoints no longer for a switch ([#925](https://github.com/hdering/ioBroker.aura/issues/925))
- 🌟 **New feature:** Popups - new placeholder {{dpunit}} for the unit of the popup's datapoint ([#925](https://github.com/hdering/ioBroker.aura/issues/925))
- 🌟 **New feature:** Dynamic list - new options to hide rows whose device reports itself unreachable (UNREACH, available, online …; the row comes back once the device answers) and alias rows whose target datapoint does not exist ([#925](https://github.com/hdering/ioBroker.aura/issues/925))
- 🐛 **Bug fix:** Date picker - time/date fields on Chrome for Android are now really sized to their value and show the clock/calendar icon instead of a dropdown arrow; the fix in 0.104.0 did not detect real Android devices ([#920](https://github.com/hdering/ioBroker.aura/issues/920))
- 🌟 **New feature:** Widgets - own padding per widget (top/bottom and left/right) under Edit › Advanced; empty keeps the layout padding, e.g. for slim bars of chips or date fields next to normal tiles ([#928](https://github.com/hdering/ioBroker.aura/issues/928))
- 🌟 **New feature:** Chart (advanced) - one JSON series can now draw several lines: with "Several series from the JSON" every entry of the datapoint (name, data, optional color, line style, axis, type) becomes its own line, so new entries show up without editing the widget; JSON data also accepts [timestamp, value] pairs ([#926](https://github.com/hdering/ioBroker.aura/issues/926))

## 0.104.0 (2026-11-04)
- 🐛 **Bug fix:** Date picker - time and date fields in Chrome on Android no longer render too wide with a dropdown arrow; they fit their value and show the clock/calendar button ([#920](https://github.com/hdering/ioBroker.aura/issues/920))
- 🌟 **New feature:** Charts - series names (advanced chart) and group titles, labels and remainder label (distribution chart) can contain bindings, e.g. a forecast date from a datapoint as the bar label ([#919](https://github.com/hdering/ioBroker.aura/issues/919))
- 🌟 **New feature:** Media player - new option "Marquee": titles and artist/album that are too long scroll instead of being cut off ([#921](https://github.com/hdering/ioBroker.aura/issues/921))
- 🌟 **New feature:** Header - clicking the dashboard title or the menu title can go to the home tab, any tab or a link; set under Header and Section menu per layout ([#922](https://github.com/hdering/ioBroker.aura/issues/922))

## 0.103.0 (2026-11-04)
- 🐛 **Bug fix:** Group - the group action no longer makes the group and its children taller; the divider under the title stays at the same height with and without it ([#915](https://github.com/hdering/ioBroker.aura/issues/915))
- 🐛 **Bug fix:** News - the ticker no longer stops on touch screens after it was tapped or swiped over; pausing on hover now only applies to mouse pointers ([#916](https://github.com/hdering/ioBroker.aura/issues/916))
- 🌟 **New feature:** Tabs - linked tabs: a tab can be shown in further layouts via '+ Tab' > 'Link an existing tab' in the editor; name, icon and order stay per layout, the widgets and the PIN come from the original ([#896](https://github.com/hdering/ioBroker.aura/issues/896))
- 🌟 **New feature:** Tabs - tab and section conditions resolve {{clientId}} in their datapoints, so a tab can be shown or hidden per device ([#896](https://github.com/hdering/ioBroker.aura/issues/896))
- 🐛 **Bug fix:** Editor - the tab settings panel is more compact and no longer shows a second scrollbar; the editor page itself no longer scrolls by the height of the save bar
- 🐛 **Bug fix:** Date picker - in the compact layout without a title the field no longer sticks out past the right edge of narrow tiles; new option 'Field alignment' places the field left, centered or right in every layout ([#917](https://github.com/hdering/ioBroker.aura/issues/917))

## 0.102.0 (2026-11-03)
- 🌟 **New feature:** Distribution chart - per-entry value conversion (e.g. Wh → kWh), converted before delta/consumption is differenced; the group reference datapoint gets its own factor
- 🌟 **New feature:** Distribution chart - optional automatic unit (850 Wh, 1.25 kWh, 3.4 MWh) for values and totals
- 🌟 **New feature:** Value conversion - new preset Wh → MWh
- 🌟 **New feature:** News - adjustable ticker text size: default, fixed px, or automatic from the widget height ([#906](https://github.com/hdering/ioBroker.aura/issues/906))
- 🌟 **New feature:** Sections - conditions like on tabs: colour the icon/text/background, pulse/blink, hide or disable the menu entry ([#907](https://github.com/hdering/ioBroker.aura/issues/907))
- 🐛 **Bug fix:** Section bar - markers sit on the entry's corner instead of widening it, so entries no longer get pushed out of the bar on phones ([#907](https://github.com/hdering/ioBroker.aura/issues/907))
- 🌟 **New feature:** Tabs - a condition's accent colour now also colours the icon of an inactive tab ([#907](https://github.com/hdering/ioBroker.aura/issues/907))
- 🌟 **New feature:** Tab bar - new switch to hide the tab bar in the frontend (global, per layout or per section); tabs stay reachable through their address ([#910](https://github.com/hdering/ioBroker.aura/issues/910))
- 🌟 **New feature:** Navigation - swipe gestures on touch devices: left/right and up/down switch tab or section (configurable per direction, globally, per layout or per section); widgets with a swipe of their own keep it ([#908](https://github.com/hdering/ioBroker.aura/issues/908))
- 🐛 **Bug fix:** Weather - the comma after the condition text sits directly behind the word instead of after a gap ("Overcast, 3°C") ([#913](https://github.com/hdering/ioBroker.aura/issues/913))
- 🌟 **New feature:** Alarm - optional touch keypad in a popup for the PIN instead of the input field, for wall tablets ([#911](https://github.com/hdering/ioBroker.aura/issues/911))
- 🌟 **New feature:** Alarm - new option "Arm only with PIN": Armed and delayed arming ask for the alarm adapter's password ([#911](https://github.com/hdering/ioBroker.aura/issues/911))
- 🌟 **New feature:** Weather - optional air pressure (hPa) next to humidity, also available as a field in the custom layout ([#909](https://github.com/hdering/ioBroker.aura/issues/909))
- 🐛 **Bug fix:** Group - the group action now also controls mirrored widgets inside the group ([#912](https://github.com/hdering/ioBroker.aura/issues/912))

## 0.101.0 (2026-11-02)
- 🌟 **New feature:** Named PINs - create a PIN once (e.g. "Kids") and pick it for any section or tab; Layouts > Access protection lists every PIN with the views it guards, changing a PIN applies everywhere at once, and existing PINs are converted automatically
- 🐛 **Bug fix:** Slideshow - the chosen transition and its time now apply on devices with "reduce motion" turned on; only slide and page turn give way to a fade, with the set time ([#903](https://github.com/hdering/ioBroker.aura/issues/903))
- 🐛 **Bug fix:** iFrame - in fullscreen the tile underneath no longer keeps playing, so sound is not heard twice and out of step; also when the iFrame sits in a group ([#904](https://github.com/hdering/ioBroker.aura/issues/904))

## 0.100.1 (2026-11-01)
- 🐛 **Bug fix:** iOS - Safari now also shows the Aura icon in the browser tab; the PNG favicon was missing from the 0.100.0 bundle ([#899](https://github.com/hdering/ioBroker.aura/issues/899))

## 0.100.0 (2026-11-01)
- 🌟 **New feature:** Header items - text items support HTML (e.g. an image per moon phase); every item carries a CSS class by slot and position, e.g. .aura-header-item-r1-right-0 ([#883](https://github.com/hdering/ioBroker.aura/issues/883))
- 🌟 **New feature:** Header editor - tapping a slot in the overview no longer creates an item; use "Add item" ([#883](https://github.com/hdering/ioBroker.aura/issues/883))
- 🌟 **New feature:** Dynamic list, list and status overview - the name pattern resolves {{dpname}}, {{parentname}}, {{parent2name}} ... to the object names, like the device card ([#888](https://github.com/hdering/ioBroker.aura/issues/888))
- 🌟 **New feature:** Menu widget - new option "Show hidden" also lists sections and tabs hidden in the tab bar, e.g. room tabs reachable only from an overview tab ([#892](https://github.com/hdering/ioBroker.aura/issues/892))
- 🌟 **New feature:** HTML widget - option "Fit height to content": the tile grows and shrinks with the HTML, e.g. a table from a datapoint, on every screen width ([#884](https://github.com/hdering/ioBroker.aura/issues/884))
- 🌟 **New feature:** Conditions - list rows, list values, custom-grid cells and tabs can now be shown disabled (greyed out, not operable) while a rule matches ([#889](https://github.com/hdering/ioBroker.aura/issues/889))
- 🐛 **Bug fix:** Group - on the phone, a group inside a group grows to show all its children instead of scrolling inside its desktop height ([#897](https://github.com/hdering/ioBroker.aura/issues/897))
- 🌟 **New feature:** Map - markers on the same spot are drawn side by side instead of on top of each other, and a line chip can show/hide the person's marker together with the track (lines.markerId) ([#895](https://github.com/hdering/ioBroker.aura/issues/895))
- 🐛 **Bug fix:** Advanced chart - the tooltip lists every visible series at the hovered moment; a series without a point at exactly that time shows its last known value instead of disappearing ([#898](https://github.com/hdering/ioBroker.aura/issues/898))
- 🌟 **New feature:** List and dynamic list - new option "Row spacing" (compact / normal / spacious) sets the space between rows independently of the text size ([#890](https://github.com/hdering/ioBroker.aura/issues/890))
- 🐛 **Bug fix:** Datapoints - after a dropped connection, widgets show the values fetched on reconnect instead of keeping their old ones until the next change; most visible on "last update" timestamps of rarely reporting sensors ([#900](https://github.com/hdering/ioBroker.aura/issues/900))

## 0.99.0 (2026-10-31)
- 🌟 **New feature:** Shutter - the actuator convention (0 % = open) can now be set in the up/down and push-button control modes too ([#876](https://github.com/hdering/ioBroker.aura/issues/876))
- 🐛 **Bug fix:** Datapoints shown in the header, tab bar and section menu now load together with the active tab instead of last
- 🐛 **Bug fix:** Thermostat - header items in the dial layout get a row of their own above the scale instead of overlapping it on narrow cards
- 🐛 **Bug fix:** Thermostat and other widgets - switching to the custom layout keeps the status symbols when only own status items are configured
- 🐛 **Bug fix:** AI assistant (MCP) - height checks now count the header subtitle and report content that reaches into the card padding or is cut off without scrolling; the custom layout template carries the status badges cell; every browser measurement names the frontend build it came from, and one from an outdated browser no longer claims that nothing is cut off
- 🐛 **Bug fix:** Gauge, HTTP action and Countdown - new widgets start one or two rows taller, so their content no longer reaches into the card edge or gets cut off
- 🐛 **Bug fix:** iFrame - with the proxy enabled, searching in single-page apps such as Paperless-ngx no longer ends in "Missing url parameter"; plain search forms keep their input too ([#881](https://github.com/hdering/ioBroker.aura/issues/881))
- 🌟 **New feature:** Slideshow - the folder can now come from a datapoint, so a script or timer can switch the album ([#880](https://github.com/hdering/ioBroker.aura/issues/880))
- 🌟 **New feature:** Dashboard values appear right away instead of after the whole object database has loaded; widgets only read the objects of the datapoints they show, and the status overview gets its datapoints from the adapter instead of downloading every object — which matters most on large installations and mobile connections ([#882](https://github.com/hdering/ioBroker.aura/issues/882))
- 🌟 **New feature:** The dashboard no longer downloads its whole configuration again every 30 seconds and after every reconnect; it only reads what changed, which saves a lot of traffic on mobile connections ([#882](https://github.com/hdering/ioBroker.aura/issues/882))
- 🌟 **New feature:** Aura's web server lets the browser cache the app files and sends them compressed (5.7 MB → 1.4 MB), so the dashboard opens much faster, especially on mobile connections ([#882](https://github.com/hdering/ioBroker.aura/issues/882))
- 🌟 **New feature:** The editor warns when an image is embedded as Base64: it is saved with the configuration and loaded by every device on every start, so larger images are better added as a file or URL ([#882](https://github.com/hdering/ioBroker.aura/issues/882))
- 🐛 **Bug fix:** HTML widget - images and CSS backgrounds with ioBroker paths such as `/adapter/<name>/…` now load, like in vis and Lovelace ([#885](https://github.com/hdering/ioBroker.aura/issues/885))
- 🐛 **Bug fix:** Dynamic list - "remove entries that are no longer found" works again when a list-wide display is set; the sync no longer copies that display into every entry, existing lists are cleaned up on the next sync, and the "only relevant datapoints" switch now shows its actual default (on) ([#886](https://github.com/hdering/ioBroker.aura/issues/886))
- 🐛 **Bug fix:** Widget management - the search now also finds datapoints used inside widget options, e.g. the series of the advanced chart, custom-grid cells, background images and the widgets inside groups, panels and device cards (also by their title); rows without a main datapoint show the first one they use ([#887](https://github.com/hdering/ioBroker.aura/issues/887))
- 🌟 **New feature:** Dynamic list - the periodic search for new datapoints now runs in the adapter, so lists stay up to date even when no browser has them open, and several open devices no longer each save the dashboard ([#893](https://github.com/hdering/ioBroker.aura/issues/893))
- 🐛 **Bug fix:** Device card - the conditions and badges editors of a child widget show `{{dp}}` again instead of the resolved datapoint, so editing a rule no longer replaces the placeholder with the datapoint of the preview device ([#894](https://github.com/hdering/ioBroker.aura/issues/894))

## 0.98.0 (2026-10-30)
- 🐛 **Bug fix:** Advanced chart - optional label at the now line (e.g. "now {HH:mm}"), at the top or bottom of the line
- 🐛 **Bug fix:** Advanced chart - short explanations under the paging and forecast settings in the editor
- 🐛 **Bug fix:** Dimmer, slider, light and input bar sliders can be dragged with a finger again on phones and tablets; the dimmer shows the percentage while dragging in every layout
- 🐛 **Bug fix:** Charts - paging bar: the date now sits before the arrows, so ‹ › no longer move away from under the pointer while paging; on a narrow chart the bar moves to a row of its own instead of squeezing out the range chips
- 🐛 **Bug fix:** Popups - widgets in popup views and embedded widgets now look and behave exactly as on the tab: own title and icon colours, header items, status row, conditions (including a locked widget), style overrides, wrapped titles and the CSS classes for custom styles
- 🐛 **Bug fix:** Popups - an embedded widget keeps its proportions instead of being stretched to a square (the media player's controls were cut off)
- 🐛 **Bug fix:** Popup editor - a new widget gets its type's default size, and the toolbar wraps so the widget just added stays in view
- 🐛 **Bug fix:** Advanced chart - unit per series: the tooltip, value labels and current value use it ahead of the axis unit, e.g. for a series on a third y axis added via JSON
- 🐛 **Bug fix:** Advanced chart - a series without any point in the shown window (e.g. measured values on a forecast-only day) no longer draws a flat line at 0; its legend entry stays, greyed out
- 🐛 **Bug fix:** Charts - link groups can share the date only (navGroupMode / echartNavGroupMode "date"): linked charts page together while each keeps its own range
- 🐛 **Bug fix:** Advanced chart - custom layout: the chart itself is a cell component ("Diagram"), so buttons and texts can be placed around it; chart cells can mirror charts from popup views and say why a chart is not shown
- 🐛 **Bug fix:** Energy balance - pie and donut charts show up on iPhone and iPad again (Safari, Firefox and every other iOS browser) ([#877](https://github.com/hdering/ioBroker.aura/issues/877))
- 🐛 **Bug fix:** Popup editor - "New widget" opens the same dialog as the dashboard editor (search, templates, datapoint detection, recently used, presets), with {{dp}} prefilled; the type dropdown is gone
- 🐛 **Bug fix:** Layouts - Navigation: the idle and auto-return delays accept typed values again instead of jumping to the minimum on the first digit ([#878](https://github.com/hdering/ioBroker.aura/issues/878))
- 🐛 **Bug fix:** Custom layout - new vertical alignment "Baseline" for text cells: cells of one row sit on the same text line, e.g. a large value next to a smaller unit ([#879](https://github.com/hdering/ioBroker.aura/issues/879))

## 0.97.1 (2026-10-29)
- 🐛 **Bug fix:** Advanced chart - forecasts: the time series can reach into the future: a rolling lead per chip (`2d+36h`) or for all chips, paging forward up to the last forecast point or a fixed limit, and a current period that starts today

## 0.97.0 (2026-10-29)
- 🐛 **Bug fix:** Charts - a failing history query (e.g. InfluxDB refusing to average a datapoint) is now shown on the chart and logged to the browser console instead of drawing an empty or flat curve
- 🐛 **Bug fix:** Datapoints with a colon (or other characters ioBroker allows, like & = /) in their ID now update live instead of only after a page reload ([#874](https://github.com/hdering/ioBroker.aura/issues/874))
- 🐛 **Bug fix:** Speech output - devices whose browser has no voice of its own (e.g. Fully Kiosk on Android) now speak text announcements through an online voice served by Aura; can be switched off in the instance settings, then speech.lastResult reports unsupported ([#834](https://github.com/hdering/ioBroker.aura/issues/834))
- 🌟 **New feature:** Status symbols - an own status entry can now show its datapoint as a value (number with unit or text with bindings) instead of an icon, in any corner of the widget; optional highlight rule with comparisons like >30 ([#875](https://github.com/hdering/ioBroker.aura/issues/875))
- 🐛 **Bug fix:** Shutter - the position inversion option ("Actuator convention") is no longer labelled as HmIP-only; the hint now also names KNX actuators where 0 % means open ([#876](https://github.com/hdering/ioBroker.aura/issues/876))

## 0.96.0 (2026-10-28)
- 🌟 **New feature:** Phone/tablet column flow - a column block can split its width unevenly (e.g. 2:1, 1:2:1), so a widget can take two thirds next to one taking one third ([#851](https://github.com/hdering/ioBroker.aura/issues/851))
- 🌟 **New feature:** Announcements - new admin page "Ansagen": datapoint + condition → spoken text on chosen devices, with time window, weekdays and a lock such as at most once a day, no script needed ([#834](https://github.com/hdering/ioBroker.aura/issues/834))
- 🐛 **Bug fix:** Advanced chart - time axis labels no longer overlap on narrow charts; labels that would collide are left out; the approximate number of labels can be set under X axis ([#869](https://github.com/hdering/ioBroker.aura/issues/869))
- 🐛 **Bug fix:** Advanced chart - settings that do not apply to the selected mode are shown greyed out with the reason instead of disappearing; the horizontal lines switch now also works in comparison mode ([#869](https://github.com/hdering/ioBroker.aura/issues/869))
- 🐛 **Bug fix:** Universal widget - vertical and horizontal grid lines are now visible in borderless themes such as Lovelace and Material 3 ([#870](https://github.com/hdering/ioBroker.aura/issues/870))
- 🐛 **Bug fix:** Admin - all admin pages (overview, layouts, popups, messages, announcements, widgets, frontend design, settings …) now use the same heading size, the same distance to the top and the same gap between heading and content
- 🐛 **Bug fix:** Universal widget - a select cell shown as circle menu can show a second datapoint large in the button (e.g. the measured temperature), with the selected entry small below ([#864](https://github.com/hdering/ioBroker.aura/issues/864))
- 🌟 **New feature:** Image, slideshow and camera - new option "Fill tab" like the iFrame: the widget covers the whole tab area, e.g. as a photo frame on a wall tablet; "Fill tab" now also works in popup views, where the widget fills the fullscreen popup or the set popup size, and the popup view editor shows it covering the whole canvas ([#865](https://github.com/hdering/ioBroker.aura/issues/865))
- 🐛 **Bug fix:** Universal widget - slider cell gets an optional status datapoint like the slider widget: the position and value come from it, dragging still writes the main datapoint ([#866](https://github.com/hdering/ioBroker.aura/issues/866))
- 🌟 **New feature:** Advanced chart - paging steps by the selected range (day, week, month …) and switching the range keeps the browsed date; the picked date can be the end or the start of the window; charts with the same link group page together, and optional datapoints set or report date and range or page from a script/button (prev, next, today, now) ([#871](https://github.com/hdering/ioBroker.aura/issues/871))
- 🌟 **New feature:** Simple chart and distribution chart - same paging as the advanced chart (prev/next by the selected range, jump to current, date picker), link groups that work across all three chart types, and the date/range/command datapoints; the distribution chart also gets weeks, calendar months and years for its own range, a 1-year preset and own range chips ([#871](https://github.com/hdering/ioBroker.aura/issues/871))
- 🐛 **Bug fix:** Screensaver - new datapoints idle.allIdle (true once no panel is in use) and idle.inUse (number of panels in use) summarise the idle state of all devices; switched-off devices and devices with idle detection off are not counted ([#868](https://github.com/hdering/ioBroker.aura/issues/868))
- 🐛 **Bug fix:** Popups - in a fullscreen popup a single iFrame, camera, chart or other widget without its own content height now fills the whole screen edge to edge, also when embedded directly ("Show widget") and without "Fill tab"
- 🐛 **Bug fix:** Timer - new datapoint timers.<id>.reapply: set it to true (e.g. from a script) and the timer writes the value its schedule wants right now (the last due event or the active holiday/vacation value), e.g. after a power cut or manual switching; optional "Catch up on adapter start" does the same on every adapter start ([#872](https://github.com/hdering/ioBroker.aura/issues/872))

## 0.95.0 (2026-10-27)
- 🐛 **Bug fix:** Weather - the widget no longer overflows when a custom temperature font size or forecast row spacing is set
- 🐛 **Bug fix:** AI assistant (MCP) - size checks say "cannot be judged" instead of "fits" when the widget uses its own typography, and popup views can now be measured in the browser
- 🌟 **New feature:** New widget "News (RSS)" - shows RSS/Atom feeds or the rssfeed adapter as a list, cards, a ticker or a rotating headline; articles open in a popup or a new tab; optional unread marks, spoken announcements of new articles, a read-aloud button and loading images through Aura ([#854](https://github.com/hdering/ioBroker.aura/issues/854))
- 🐛 **Bug fix:** Overview - the "widget references to missing DPs" check now includes widgets inside groups and device cards right after a page reload, not only after clicking "Refresh" ([#859](https://github.com/hdering/ioBroker.aura/issues/859))
- 🐛 **Bug fix:** Slideshow - number fields such as the transition duration accept typed values again instead of jumping to the minimum on the first digit ([#860](https://github.com/hdering/ioBroker.aura/issues/860))
- 🌟 **New feature:** Popups - new datapoints popup.close (all devices) and clients.<id>.popup.close (one device): writing true closes every open popup on the device, whether opened by a click, a trigger or popup.open, stacked popups included ([#861](https://github.com/hdering/ioBroker.aura/issues/861))
- 🐛 **Bug fix:** Fill level (wave) - the charging bolt and the charging sweep stay inside the tank instead of spilling below it when the widget is taller than wide ([#863](https://github.com/hdering/ioBroker.aura/issues/863))
- 🐛 **Bug fix:** Popups - widgets in a popup view no longer stay squeezed to a fraction of the dialog (looking like the phone layout) when the popup was opened before its view had its final width, e.g. a screensaver popup ([#862](https://github.com/hdering/ioBroker.aura/issues/862))
- 🐛 **Bug fix:** Room climate - with placeholder datapoints such as {{parent}} the history series (temperature, humidity) and time range can be set again with the adapter instance left empty, so a popup can show the humidity history ([#857](https://github.com/hdering/ioBroker.aura/issues/857))
- 🌟 **New feature:** Thermostat - dial and circle menu can show the measured temperature large and the setpoint small (new option "Large display"); also for the room climate circle menu ([#864](https://github.com/hdering/ioBroker.aura/issues/864))
- 🌟 **New feature:** Phone and tablet layout - the column flow can be split into blocks with their own number of columns (1-4), e.g. four widgets in a row at the top and two wider ones below; set in the editor's mobile/tablet order panel ("+ Block" between blocks, the arrows move widgets from block to block) ([#851](https://github.com/hdering/ioBroker.aura/issues/851))

## 0.94.0 (2026-10-26)
- 🌟 **New feature:** Scenes - the widget settings can limit which datapoints "Add device" offers in the dashboard: whole instances or wildcard patterns like *.STATE ([#825](https://github.com/hdering/ioBroker.aura/issues/825))
- Popups - a popup that closes itself after n seconds now resets the idle datapoint clients.<id>.idle.active to false, so the screensaver popup comes back after the next idle period ([#856](https://github.com/hdering/ioBroker.aura/issues/856))
- 🌟 **New feature:** Slideshow - new widget that shows photos and videos from a folder on the server, sorted by capture date (EXIF) or at random, with fade-to-black, crossfade, slide and page-turn transitions and optional video sound; works as a tile or as a screensaver ([#848](https://github.com/hdering/ioBroker.aura/issues/848))
- Room climate - in a popup opened from a list row with {{parent}} datapoints the history chart now shows data: an empty history instance falls back to the triggering widget's instance or is detected from the datapoint ([#857](https://github.com/hdering/ioBroker.aura/issues/857))
- 🌟 **New feature:** Popups - a datapoint trigger can now combine several conditions with AND / OR and brackets, e.g. doorbell AND someone at home; the popup opens when the combination becomes true ([#849](https://github.com/hdering/ioBroker.aura/issues/849))
- Editor - the settings popovers of sections and tabs are wider while markers or conditions are open and can be dragged wider at their edge (double-click resets); a marker condition row wraps instead of squeezing the datapoint field ([#850](https://github.com/hdering/ioBroker.aura/issues/850))
- 🌟 **New feature:** JSON table - new per-column switch "Mapping" (Zuordnung): show chosen values as an icon and/or text in their own colour, e.g. a call list type 1/2/3 as incoming/missed/outgoing phone icons; the entries can be imported from common.states of a datapoint ([#852](https://github.com/hdering/ioBroker.aura/issues/852))
- 🌟 **New feature:** JSON table - a row click can open a popup for that entry: the row's fields, hidden columns included, are available as {{row_<field>}} (raw) and {{rowtext_<field>}} (as printed) in the popup title, an HTML popup or a popup view; HTML popups now resolve {{...}} placeholders in their static markup ([#858](https://github.com/hdering/ioBroker.aura/issues/858))
- Image / Camera - new option "Reload on change of" (reloadDp): every write to that datapoint reloads the picture or stream, e.g. after a script saved a new snapshot under the same name; the image widget also reloads when its source datapoint is written again with the same path, and its refresh interval now works for a datapoint source too ([#853](https://github.com/hdering/ioBroker.aura/issues/853))
- 🌟 **New feature:** iFrame - new sound button (on/off) and "start muted" option for videos and audio inside the embedded page; works for pages loaded through the proxy or served by Aura itself, e.g. a direct video link with the proxy switched on ([#855](https://github.com/hdering/ioBroker.aura/issues/855))
- Popups - in a popup without a fixed height, content-sized widgets (status overview, calendar, list …) now fill their grid slot like in the editor instead of ending at their content, and no longer jump in height while loading
- Connected devices - a device keeps its client id when the browser wipes its web storage (e.g. Fully kiosk), a ?client= link only applies while it is in the URL instead of sticking to the device for good, two identical tablets that start at the same time are told apart within a minute, and giving a device a fixed id no longer deletes an id that belongs to another device ([#844](https://github.com/hdering/ioBroker.aura/issues/844))

## 0.93.1 (2026-10-25)
- 🐛 **Bug fix:** Camera - .mp4/.webm clips (e.g. Ring Livestream.mp4) now play in a video player; new optional ready datapoint starts the stream when the recording is finished instead of after a fixed delay ([#843](https://github.com/hdering/ioBroker.aura/issues/843))

## 0.93.0 (2026-10-25)
- 🌟 **New feature:** Camera - intercom: an "Answer" button opens a two-way call through go2rtc (webrtc.html), with an optional call datapoint for the doorbell ([#836](https://github.com/hdering/ioBroker.aura/issues/836))
- 🐛 **Bug fix:** Universal - conditions on a switch cell in button mode now apply bold, italic, font size and text colour to the button caption; button, input and dropdown cells pick up the condition font size too ([#842](https://github.com/hdering/ioBroker.aura/issues/842))
- 🐛 **Bug fix:** Connected devices - two identical devices (e.g. two Fire tablets of the same model running Fully) no longer share one client ID; the second one moves to its own ID on its next connect ([#844](https://github.com/hdering/ioBroker.aura/issues/844))
- 🌟 New feature: Speech output - write a text, a sound file or "volume;text" to speech.say (all devices) or clients.<id>.speech.say and the dashboard speaks or plays it, queued one after another; JSON adds voice, language, rate, interrupt, "only with display on" and a target; per device: muted, volume, playing and lastResult; several tabs of one browser play an announcement once, and one older than 10 minutes (e.g. reaching a tab the browser had put to sleep) is skipped. If the browser blocks sound until a tap, an "Enable sound" button appears and the announcement plays on the next touch ([#834](https://github.com/hdering/ioBroker.aura/issues/834))
- 🌟 **New feature:** SayIt - announcements of a SayIt instance with output type "Browser" now also play on the Aura dashboards, the existing sayit.0.tts.text scripts stay unchanged ([#834](https://github.com/hdering/ioBroker.aura/issues/834))
- 🐛 **Bug fix:** Messages - new "speak" option reads title and text out on the device that shows the message; Admin → Messages → Defaults can switch it on per severity, e.g. for warnings and errors ([#834](https://github.com/hdering/ioBroker.aura/issues/834))
- 🌟 **New feature:** Room climate - new "Custom" layout: switching to it rebuilds the current layout as a custom grid, including the history chart, the value columns and the comfort badge ([#838](https://github.com/hdering/ioBroker.aura/issues/838))
- 🌟 **New feature:** Room climate - the target temperature can be set from the widget: "Target adjustable" adds -/+ beside the target and quick-select buttons, and the custom layout offers the circle menu as in the thermostat ([#838](https://github.com/hdering/ioBroker.aura/issues/838))
- 🐛 **Bug fix:** Thermostat, shutter, select - the circle menu is now also a component of the custom layout, and switching a circle layout to Custom keeps the round button ([#838](https://github.com/hdering/ioBroker.aura/issues/838))
- 🌟 **New feature:** Custom layout - the select cell can be shown as a circle menu: a round button with the current entry that fans all entries out, optionally with -/+ steps for numbers ([#838](https://github.com/hdering/ioBroker.aura/issues/838))
- 🌟 **New feature:** Custom layout - new cell type "Chart": mirrors an existing chart widget inside one cell, so a device and its history fit into one widget ([#838](https://github.com/hdering/ioBroker.aura/issues/838))
- 🐛 **Bug fix:** Device card - "Popup: widget content" on a child widget now shows the data of the card's own device instead of an empty chart or value ([#845](https://github.com/hdering/ioBroker.aura/issues/845))
- 🐛 **Bug fix:** Static list - the rule of a separator now also shows in borderless themes (Lovelace, Material 3, ...), where it stayed invisible ([#846](https://github.com/hdering/ioBroker.aura/issues/846))

## 0.92.0 (2026-10-24)
- 🌟 **New feature:** Background image - also accepts CSS colours and gradients (e.g. linear-gradient(#e66465, e5)), typed in or composed with the new gradient builder ([#9198](https://github.com/hdering/ioBroker.aura/issues/9198), [#830](https://github.com/hdering/ioBroker.aura/issues/830))
- Group - header items now sit in the group's own header bar (divider and spacing kept even with title and icon off, no more jumping row), and the title and icon colour can be set for the group header ([#832](https://github.com/hdering/ioBroker.aura/issues/832))
- 🌟 **New feature:** Alarm - with "Disarm only with PIN" the Off button now opens the PIN entry while the system is merely armed (it did nothing before); the PIN field has a cancel button and brings up the numeric keypad on phones and tablets
- Map - zoom in beyond level 19 (up to 22); past the tile server's last level the tiles are scaled up, handy for small plots like a mower's track ([#837](https://github.com/hdering/ioBroker.aura/issues/837))
- 🌟 **New feature:** Scenes - new widget for the ioBroker scenes adapter: trigger scenes with a tap and create them in Aura - pick any writable datapoint, set its value by hand or take the current one, and order the devices; scenes are managed in the widget settings and, optionally, right in the dashboard ([#825](https://github.com/hdering/ioBroker.aura/issues/825))
- 🌟 **New feature:** Mirror - can now show a whole tab: pick "Whole tab" as the source and the tab appears live inside the widget, scaled to its width, fitted entirely without scrolling, or at its original size; tabs behind a PIN and the mirror's own tab are not offered; the mirror editor is now translated
- Menu - entries de-selected in the menu widget stay hidden when a tab is renamed (renaming used to change the tab's URL slug and bring them back) ([#840](https://github.com/hdering/ioBroker.aura/issues/840))
- 🌟 **New feature:** Device card - new placeholders {{dpname}}, {{parentname}}, {{parent2name}} … show the object name (common.name) of the card's datapoint and of the channel/device above it, e.g. as card title; they work in popup views and popup titles as well ([#841](https://github.com/hdering/ioBroker.aura/issues/841))

## 0.91.0 (2026-10-22)
- Section menu - a popup opened by a widget inside the open section menu now appears on top of the menu instead of behind it
- Custom grid - clicking a cell in the edit dialog now highlights it in the preview even when an image or another spanning cell covers it
- 🌟 **New feature:** Thermostat and selection widgets - new circle menu layout: a round button fans out the preset temperatures with -/+ or all selection entries around it, like the shutter's circle menu ([#815](https://github.com/hdering/ioBroker.aura/issues/815))
- Universal widget: status icon and static icon cells now have an icon size slider in their content settings
- Connection lost banner - now has an opaque background in glass themes so the message stays readable over the dashboard ([#826](https://github.com/hdering/ioBroker.aura/issues/826))
- 🌟 **New feature:** List widgets - the -/+ stepper can show and read durations (mm:ss, hh:mm, hh:mm:ss) and write the value as number, text or time string, e.g. for Sprinkle Control running times ([#827](https://github.com/hdering/ioBroker.aura/issues/827))
- 🌟 **New feature:** Input, selection, dial, slider, dimmer and thermostat widgets - new optional status datapoint: the widget shows the confirmed value from there while still writing to the main datapoint, like the switch ([#828](https://github.com/hdering/ioBroker.aura/issues/828))
- Custom grid - cells placed on a spanning cell (e.g. lamps and values on a floor-plan image covering the whole grid) are now drawn on top of it, also as single cells
- Popups - click actions of widgets inside a popup view now work: a tab jump navigates and closes the popup, a popup action opens a further popup on top (up to three levels, Escape closes the topmost) ([#829](https://github.com/hdering/ioBroker.aura/issues/829))

## 0.90.0 (2026-10-21)
- Fill level - a narrow vertical battery now shows the limit value next to the battery instead of hiding it ([#819](https://github.com/hdering/ioBroker.aura/issues/819))
- 🌟 **New feature:** Screensaver - each device reports its idle state in clients.<id>.idle.active after a configurable time without input; a popup trigger on it (with {{clientId}} for every device) opens a screensaver popup that closes on the next touch ([#822](https://github.com/hdering/ioBroker.aura/issues/822))
- 🌟 **New feature:** Popups - new "Fullscreen" option makes a popup cover the whole screen without margin or frame; also available as "fullscreen": true in popup.open ([#822](https://github.com/hdering/ioBroker.aura/issues/822))
- Tab bar - a menu element set to "Center" now stands in the middle of the bar even when the tabs are aligned left or right; it used to appear on the right ([#820](https://github.com/hdering/ioBroker.aura/issues/820))
- Aura now ships a web app manifest with proper icons, so "Install" / "Add to Home Screen" in Chrome, Edge, Android and iOS creates an app named Aura with its own icon that opens without browser bars ([#823](https://github.com/hdering/ioBroker.aura/issues/823))
- 🌟 **New feature:** Shutter - new control mode "Move DP (up/down)" for actuators with a single up/down object such as KNX (DPT 1.008): one datapoint gets false for up and true for down, the values are configurable; the shutter popup now also uses the up/down datapoints of push-button and move mode
- Timer - astro events (sunrise/sunset) now reliably show their time in the frontend; on a slow connection the location was read before the connection was up, so only the sun symbol appeared until the next reload ([#498](https://github.com/hdering/ioBroker.aura/issues/498))

## 0.89.0 (2026-10-21)
- Settings - CSS/JS context chips mark the layouts where custom CSS or JS is switched on ([#818](https://github.com/hdering/ioBroker.aura/issues/818))
- 🌟 **New feature:** Shutter - new "Circle menu" layout: a round button that fans out open, quick-select positions, close and stop in a circle, in an adjustable order ([#815](https://github.com/hdering/ioBroker.aura/issues/815))

## 0.88.0 (2026-10-20)
- 🌟 **New feature:** Countdown - font size of the preset chips and the status text can now be set individually ([#812](https://github.com/hdering/ioBroker.aura/issues/812))
- 🌟 **New feature:** Switch - new control style "Button" with per-state caption and colours; the universal widget's switch cell gains the control style "Image"; both image modes take a URL, Base64, a file from the server or an upload from the PC
- iFrame - the fullscreen button now sits under Appearance like on every other widget, with corner choice, the "Fill screen" option and permanent visibility on touch devices; the embedded page stays operable in fullscreen ([#813](https://github.com/hdering/ioBroker.aura/issues/813))
- Theme editor - every field now shows the name of its CSS variable (e.g. `--app-surface`); a click copies it as `var(...)` ([#814](https://github.com/hdering/ioBroker.aura/issues/814))
- Section menu - the slide-in drawer is no longer see-through on the glass themes, and "Navigation → background" now colours the drawer and the docked sidebar like the section and tab bars ([#814](https://github.com/hdering/ioBroker.aura/issues/814))
- 🌟 **New feature:** Value conversion - new option "Adjust unit automatically": the value moves to the next unit prefix from 1000 up and below 1 down (850 Wh, 1.25 kWh, 3.4 MWh; also W, VA, V, A, Hz, g, m, l, bytes), with separate decimal places for the larger unit; works in the value widget, both lists including the second line and the universal widget's datapoint cell

## 0.87.1 (2026-10-20)
- iFrame - Energiefluss-erweitert pages now embed without the white box behind the diagram in dark themes ([#642](https://github.com/hdering/ioBroker.aura/issues/642))
- Energy flow (evcc) - new switch to invert the sign of a manual battery power datapoint that reports positive = charging ([#803](https://github.com/hdering/ioBroker.aura/issues/803))
- Chart (distribution) - font size of the group title, total, legend and percentage labels can now be set individually ([#804](https://github.com/hdering/ioBroker.aura/issues/804))

## 0.87.0 (2026-10-19)
- 🌟 **New feature:** Countdown - can start automatically when a watched datapoint switches on, e.g. turn a plug off 30 min after it was switched on elsewhere ([#796](https://github.com/hdering/ioBroker.aura/issues/796))
- 🌟 **New feature:** Lists and the status overview can publish their content to ioBroker (count, JSON list and ready-to-send text of the shown rows), computed by the adapter even without an open browser - e.g. for an evening report by mail or Telegram ([#798](https://github.com/hdering/ioBroker.aura/issues/798))
- Admin - the instance (e.g. aura.1) is shown next to the version in the sidebar, so several Aura instances can be told apart at a glance ([#801](https://github.com/hdering/ioBroker.aura/issues/801))

## 0.86.0 (2026-10-19)
- 🌟 **New feature:** List - value conversion can call your own functions from Custom JS: register them with aura.registerFn and use callback("name", dp) in the expression ([#794](https://github.com/hdering/ioBroker.aura/issues/794))
- Admin overview - "Getting started" and "AI access (MCP)" cards can be shown and hidden again via two switches in the page header ([#799](https://github.com/hdering/ioBroker.aura/issues/799))
- Groups - group contents could be wiped when the admin page was opened while the adapter was still restarting (e.g. right after an update); failed config reads are now retried instead of being taken as an empty config, and empty group contents are never saved over existing groups ([#800](https://github.com/hdering/ioBroker.aura/issues/800))

## 0.85.0 (2026-10-18)
- Map - all sections of the map settings now start folded when the settings open
- 🌟 **New feature:** Universal Widget / Custom layout - optional vertical and/or horizontal separator lines between the grid cells, with adjustable colour and thickness ([#793](https://github.com/hdering/ioBroker.aura/issues/793))
- 🌟 **New feature:** Device widgets - any number of own status symbols next to battery / reach / window (e.g. motion sensor locked), optionally toggled by a click, with a freely adjustable order; also placeable as single custom layout cells; the status row can sit in any corner or on the card edge so it no longer covers switches and sliders, and the fill level, air control, alarm, button, camera, gauge, evcc, calendar, trash, trash schedule, map, HTML and universal widgets show it too ([#792](https://github.com/hdering/ioBroker.aura/issues/792))
- AI assistant (MCP) - height check now computes the status overview card grid (columns, wrapped names, the +N more line) and warns when maxRows needs more rows than fit; the browser check reports the remaining space in px, treats a 1 px overflow as scrolling and can fill runtime lists to their worst case
- Settings - every widget dialog follows the same frame: "Visible fields" (show/hide toggles), "Datapoints", "Settings" (widget topics as sub-headings), "Look" and "Behavior", then the status datapoints; all sections start folded and look the same
- 🌟 **New feature:** Lists - the "+ datapoint of the device" picker for the second line now shows the object ID next to the name ([#795](https://github.com/hdering/ioBroker.aura/issues/795))
- 🌟 **New feature:** Static list - an entry can show one field of a JSON datapoint (JSON path button next to the datapoint), and the value conversion of both lists gains an "Expression" mode, e.g. `dp.objektName * 0.4 | fixed(2)` ([#794](https://github.com/hdering/ioBroker.aura/issues/794))
- Load times - the settings no longer show a datapoint field the widget does not use
- Settings - the layout row now shows for every widget, also where "Standard" is the only layout; the camera lists "Standard" first and calls its grid layout "Custom"; the section title picks its style under "Look"
- AI assistant (MCP) - device card and popup children with {{dp}} / {{parent}} placeholders are no longer rejected as missing datapoints when the shared layout is changed ([#789](https://github.com/hdering/ioBroker.aura/issues/789))
- Map - the satellite view now shows place names and borders on top of the imagery (switchable in the settings) ([#797](https://github.com/hdering/ioBroker.aura/issues/797))

## 0.84.0 (2026-10-17)
- Tab bar - a menu item next to left- or right-aligned tabs now only takes its own width instead of half the bar ([#791](https://github.com/hdering/ioBroker.aura/issues/791))
- 🌟 **New feature:** Map - show a route along the roads between two markers, with distance and travel time ([#790](https://github.com/hdering/ioBroker.aura/issues/790))
- 🌟 **New feature:** Map - draw recorded tracks from a JSON datapoint or from the history of a position datapoint, optionally with a dot per point showing time, speed and accuracy ([#410](https://github.com/hdering/ioBroker.aura/issues/410))
- 🌟 **New feature:** Map - day bar to browse recorded tracks day by day, chips to switch between lines, and a timeline of stays and trips with addresses under the map ([#410](https://github.com/hdering/ioBroker.aura/issues/410))
- 🌟 **New feature:** Map - the settings are grouped into collapsible sections, and each marker, line and quick-access chip folds down to its name
- 🌟 **New feature:** Map - a custom tile server can no longer be set up; maps that already use one keep it and can remove it in the settings

## 0.83.3 (2026-10-16)
- Overview - timers inside groups or device cards are no longer reported as orphaned datapoints on the first visit ([#788](https://github.com/hdering/ioBroker.aura/issues/788))
- 🌟 **New feature:** Group action - a click from the mixed state can now ask "all on or all off?" in a small popup (new option "Ask")

## 0.83.2 (2026-10-16)
- Popups - a web page (iFrame) popup now uses the configured width and height
- Frontend - tapping a widget on a touch tablet no longer selects the text on the whole page

## 0.83.1 (2026-10-16)
- Icons whose name contains a number (e.g. trash, table, layers, bar chart) were requested under a wrong name, so they never showed and logged "icon cache — fetch failed" without internet access ([#787](https://github.com/hdering/ioBroker.aura/issues/787))
- Messages - a message closed by a script (messages.dismiss) stayed open when another message was sent in the same moment, e.g. an error followed by its all-clear

## 0.83.0 (2026-10-15)
- Web adapter extension - with socket.io, the web adapter's WebSocket listeners are no longer re-wired; Aura only adds its own for /aura/ ([#784](https://github.com/hdering/ioBroker.aura/issues/784))
- 🌟 **New feature:** Timer - holiday and vacation days can be picked with a date picker in the frontend (special-days button next to the add-event button, labelled with the current or next special day) and are written to the holiday / vacation datapoint; flag datapoints are only shown ([#785](https://github.com/hdering/ioBroker.aura/issues/785))

## 0.82.10 (2026-10-14)
- 🌟 **New feature:** Popups - optional countdown in a corner of the popup (top/bottom, left/right) showing the seconds until it closes automatically

## 0.82.9 (2026-10-14)
- Advanced chart - the current-time line on a category axis now shows which label it hits, warns when none matches and offers the labels from the data to pick from
- MCP - the per-widget "last change" display options are now part of the widget schema; three false validator warnings are gone (frame options called ineffective, universal widget with a custom grid but no defId, JSON chart on a string datapoint)
- Timer - switches more reliably: an edited entry fires again on the same day when its time is moved later, an entry saved while the connection was briefly lost is sent again on reconnect, one broken entry no longer stops all other timers, and an event due in the split second between two checks is no longer skipped ([#778](https://github.com/hdering/ioBroker.aura/issues/778))
- Timer - inside a popup view or a device card, a timer whose target uses a placeholder like {{dp}} now keeps its own schedule and entries per device; before, all devices shared one schedule that only switched the device opened last ([#778](https://github.com/hdering/ioBroker.aura/issues/778))
- Countdown - inside a popup view or a device card, a countdown whose target uses a placeholder like {{dp}} now runs separately per device; before, starting it for one device ran it for the device shown last ([#778](https://github.com/hdering/ioBroker.aura/issues/778))
- Media player - shuffle and repeat now show their current state (accent color with a dot) and switch the mode back off on a second click (repeat steps through off / all / one); the cover no longer sticks to the previous track or freezes with Sonos ([#782](https://github.com/hdering/ioBroker.aura/issues/782))

## 0.82.8 (2026-10-13)
- Energy flow (evcc) - datapoint picker next to the production, consumption, grid and battery fields; with an evcc instance as source these fields now fill in automatically

## 0.82.7 (2026-10-13)
- Advanced chart - the current-time line also works on a JSON category axis, placed at the label containing a chosen text (e.g. "now")

## 0.82.6 (2026-10-13)
- Advanced chart - optional vertical line marking the current time, with a freely selectable colour
- Thermostat - on the round-scale layout, dragging the dial by touch now follows the finger instead of stopping after one step, and setting the temperature no longer triggers the widget click action ([#776](https://github.com/hdering/ioBroker.aura/issues/776))
- Timer - the datapoint picker now opens for the second switched datapoint too ([#777](https://github.com/hdering/ioBroker.aura/issues/777))

## 0.82.5 (2026-10-13)
- Settings - the guidelines page explains why the frontend hides the lines while "Fill window width" is on
- Status overview - classic HomeMatic battery devices (window contacts, handles, smoke detectors …) now show "battery low"; mains actuators stay out, one row per device
- Status overview - remembered batteries imported by their full datapoint id are now picked up by the widget (snooze, recheck, quiet entries)
- 🌟 **New feature:** Timer - switch any number of datapoints with one schedule (e.g. several thermostats), all get the same value ([#774](https://github.com/hdering/ioBroker.aura/issues/774))
- 🌟 **New feature:** Widgets - the background image (Advanced) can come from a datapoint holding a URL, path or Base64 image; the fixed image stays the fallback ([#775](https://github.com/hdering/ioBroker.aura/issues/775))

## 0.82.4 (2026-10-13)
- Status overview - dimmers in the "Light" function now count as lights ("On · 60 %"), and the "Off" row action sets them to 0
- Dynamic list - a list with filters but no entries searches right away instead of waiting for the sync interval; new option to drop entries the filters no longer find

## 0.82.3 (2026-10-13)
- HTML - the whole widget surface can now trigger the click action (e.g. open a popup), selectable via the new Interaction option like on the iFrame widget ([#773](https://github.com/hdering/ioBroker.aura/issues/773))

## 0.82.2 (2026-10-13)
- Status badges - an open window now shows in orange like low battery, and battery, reachability and window each get their own alarm color; with "alert only" each badge shows only while it is itself an alarm; the battery gets a free list of "low" values instead of the invert switch, and all value lists come prefilled with their defaults ([#767](https://github.com/hdering/ioBroker.aura/issues/767))
- Status badges - slider, knob, light, select, date picker and media player get the status datapoints in their settings; the window datapoint is offered for thermostat, room climate and shutter; knob draws the badges and light/select/shutter offer the status icons in the custom layout ([#767](https://github.com/hdering/ioBroker.aura/issues/767))

## 0.82.1 (2026-10-12)
- 🌟 **New feature:** Status badges - optional window datapoint shows an open/closed window badge next to battery and reachability, e.g. on the thermostat; auto-detected from WINDOW_OPEN_REPORTING / WINDOW_STATE ([#767](https://github.com/hdering/ioBroker.aura/issues/767))
- 🌟 **New feature:** iFrame / HTML - new "Height on phone" option: keep the desktop aspect ratio (default), use the grid row height (for responsive pages like Grafana) or a fixed pixel height ([#772](https://github.com/hdering/ioBroker.aura/issues/772))

## 0.82.0 (2026-10-12)
- 🌟 **New feature:** Switching a widget to the custom layout now asks how to start and can rebuild the previous layout (default, card, compact, minimal, dial) as an editable grid that looks the same — for value, binary sensor, window contact, state image, switch, thermostat, weather, knob, dimmer, shutter, slider, selection, button, HTTP request, text input, clock, time switch, countdown, media player, light, calendar and evcc ([#768](https://github.com/hdering/ioBroker.aura/issues/768))
- Thermostat - setpoints written as text (e.g. a time switch exception value "14,5") are shown instead of a fallback 20 °C, and time switch values accept a decimal comma ([#769](https://github.com/hdering/ioBroker.aura/issues/769))
- Waste collection - bins now sit at the top of the widget instead of being centered vertically when the widget is taller than its content
- 🌟 **New feature:** PIN protection - a section or tab can now reuse the PIN of another section or tab instead of a new one; the PIN stays linked, so changing it at the source changes it everywhere

## 0.81.5 (2026-10-12)
- Lost connection to ioBroker is now visible: after 5 s offline a banner shows since when, widgets are greyed out, and the status overview says "Status unknown" instead of "All clear"
- Shutter - "Re-set after drive" detects the end of a drive by the actual position reaching the target, so slow-reporting KNX actuators no longer get the slat angle mid-drive ([#745](https://github.com/hdering/ioBroker.aura/issues/745))

## 0.81.4 (2026-10-11)
- Click popups without a configured width now size to their content (e.g. the popup view's own width) instead of stopping at 600 px
- Chart / Advanced chart - time ranges can now be set in minutes (custom range and own range chips like `15m`) for watching live values ([#766](https://github.com/hdering/ioBroker.aura/issues/766))

## 0.81.3 (2026-10-11)
- Settings - web adapter extension: hint that the Visu App / ioBroker.pro remote access needs the same web instance as the cloud adapter (usually web.0) ([#688](https://github.com/hdering/ioBroker.aura/issues/688))
- 🌟 **New feature:** Group / List - group switch: choose whether a click from the mixed state turns all devices on or off ([#764](https://github.com/hdering/ioBroker.aura/issues/764))
- Status overview: the colour of the row buttons "Replaced/Acknowledge", "Later" and "Ignore" can be set per button, and each button carries its own CSS class.
- Fill level - LED segments: "Fill width" now keeps the configured segment count and spreads it over the tile (the old behaviour is the new "Adapt count to length" switch), up to 200 segments, and the value can sit below or beside the segments with its own font size ([#765](https://github.com/hdering/ioBroker.aura/issues/765))

## 0.81.2 (2026-10-11)
- Status overview - new row action "Ignore" (option latchIgnore, with confirmation) hides a false alarm such as an empty wallbox for good; ignored datapoints are never remembered again and can be shown and restored with showIgnored
- Status overview - commands on status.<cat>.cmd run one after another, accept several ids (remove:<id1>,<id2>) and report their outcome in status.<cat>.cmdResult; excluded datapoints (excludeIdPatterns) take effect in the adapter immediately, without a browser
- Status overview - remembered entries of datapoints with a bare name (e.g. vehicleSoc) are named after their channel or title

## 0.81.1 (2026-10-10)
- Shutter - without an activity datapoint, "Re-set after drive" waits until the actual position stops changing, and a preset counts as reached within ±2 points of the actual position ([#745](https://github.com/hdering/ioBroker.aura/issues/745))

## 0.81.0 (2026-10-10)
- 🌟 **New feature:** History table - per-column options like the JSON table (hide, order, width, alignment, wrap, background and text colour, prefix/suffix, value as date/time), sort rules and sorting by clicking a column title ([#760](https://github.com/hdering/ioBroker.aura/issues/760))
- Shutter - "Re-set after drive" now restores the slat angle only once, after a drive started from the widget; drives from a wall switch or logic no longer bring the old angle back ([#745](https://github.com/hdering/ioBroker.aura/issues/745))
- 🌟 **New feature:** History table - optional time grid: one row per interval (1 min to 1 day, e.g. every 30 minutes), showing the value at that moment or the average, minimum, maximum or sum of the interval ([#760](https://github.com/hdering/ioBroker.aura/issues/760))
- 🌟 **New feature:** Advanced chart - optional period value per series: consumption/yield, difference, minimum, maximum or average over the range shown, in the legend or in a row above the chart; follows the range buttons and day navigation ([#749](https://github.com/hdering/ioBroker.aura/issues/749))

## 0.80.4 (2026-10-09)
- 🌟 **New feature:** Conditions - new effect "Disable widget": while the condition matches, the widget is greyed out and cannot be operated; its look is adjustable under Theme & CSS

## 0.80.3 (2026-10-08)
- Popups - `popup.open` datapoints accept `width` and `height` (px) in the JSON payload to set the popup size ([#762](https://github.com/hdering/ioBroker.aura/issues/762))

## 0.80.2 (2026-10-08)
- Status overview - the two-line layout uses the standard text sizes, in line with the other widgets

## 0.80.1 (2026-10-08)
- Status overview - new layout "Recently changed" (history): lists every closed hint the adapter recorded in aura.0.status.<category>.history (survives restarts) with relative date, "by button" or "detected automatically", how long the battery was weak and how long the previous one lasted; "Reopen" takes back a change confirmed by mistake (reopen:<id>@<time> on .cmd); import:<JSON> on .cmd and a one-time takeover of 0_userdata.0.Batterien.Verlauf bring in an older record; retention is set in the instance settings (default 50 changes / 2 years)

## 0.80.0 (2026-10-08)
- Advanced chart - value labels at the chart edges no longer overlap the y-axis numbers or snap back over the edge after a redraw ([#703](https://github.com/hdering/ioBroker.aura/issues/703))
- 🌟 **New feature:** History table - new widget that lists the recorded values of a datapoint from a history adapter (history, sql, influxdb): the last N values or a time range, with date and time in one or two columns ([#760](https://github.com/hdering/ioBroker.aura/issues/760))
- Advanced chart - series aggregated as max, min or sum (and averages over 30 days and more) no longer end in a spike to the live value at the right edge; the current value above the chart still shows the live reading

## 0.79.0 (2026-10-08)
- 🌟 **New feature:** Status overview - new layout "Two lines": severity dot, bold device name, reading and facts on a second line, large touch buttons ("2 days later", "Replaced" with a second-tap confirmation)
- Auto height - widgets with "fit height to content" (also inside groups) no longer keep empty space below their content when the fluid grid stretches its rows ([#759](https://github.com/hdering/ioBroker.aura/issues/759))
- Timer - schedule entries added in the frontend are no longer lost when the widget is edited in the admin open in the same browser ([#758](https://github.com/hdering/ioBroker.aura/issues/758))
- Timer - optional fixed value for vacation and holiday days: written once when the exception starts, regular events pause meanwhile and the normal schedule is restored when it ends ([#757](https://github.com/hdering/ioBroker.aura/issues/757))
- Fill level - LED segments: configurable segment count and a "fill width" option that adds segments to span wide (or tall) tiles ([#756](https://github.com/hdering/ioBroker.aura/issues/756))

## 0.78.1 (2026-10-06)
- Timer - entries added in a timer that sits inside a popup view are now saved and survive a page reload ([#750](https://github.com/hdering/ioBroker.aura/issues/750))

## 0.78.0 (2026-10-05)
- iFrame - "Keep alive" now keeps the page across tab and section switches, also with "Fill tab"; without it, a hidden iFrame is unloaded and reloads fresh when shown again ([#65](https://github.com/hdering/ioBroker.aura/issues/65))
- 🌟 **New feature:** Widgets, popups and tabs can have a background image (fit, alignment, darken): per widget under Edit → Advanced, for popups globally, per popup view and per click action, behind a tab per tab, section or layout ([#442](https://github.com/hdering/ioBroker.aura/issues/442))
- Status overview - weak batteries and unreachable devices can be remembered until they are closed ("Changed"/"Acknowledge") or put back ("Later"); the adapter keeps the list for all browsers, rechecks after closing, can close on a voltage jump, and offers aura.0.status.<category>.cmd/.event for scripts
- Status overview - configurable row buttons that write a value with placeholders ({id}, {device}, {serial}, {name}, {room}), optionally after a second tap; "since …" can also be shown for batteries and reachability

## 0.77.4 (2026-10-05)
Release v0.77.4

## 0.77.3 (2026-10-05)
- Shutter - quick-select buttons can set only the slat angle, and skip the drive when the blind is already at the preset position ([#745](https://github.com/hdering/ioBroker.aura/issues/745))

## 0.77.2 (2026-10-04)
- Adapter log - startup and routine status messages moved from info to debug, so the log stays quiet unless something needs attention

## 0.77.1 (2026-10-04)
- 🌟 **New feature:** "Show last change" can now show the last update instead (datapoint written, even with the same value) — in the widget display settings, carousel items, list entries, dynamic lists and custom cells
- Opening Aura below a path other than its root (e.g. an old .../aura/ bookmark) loads the dashboard again instead of a blank page - it now redirects to the root (regression in 0.77.0)

## 0.77.0 (2026-10-04)
- 🌟 **New feature:** Settings - optional web adapter extension: Aura can additionally be opened as <web-port>/aura/, e.g. from the ioBroker Visu App or the cloud adapter; off by default, port 8095 keeps working
- Settings - the chosen socket backend instance is no longer cleared on every adapter start

## 0.76.0 (2026-10-03)
- Editor - saving no longer closes the "Edit widget" dialog on a tab in a PIN-protected section ([#740](https://github.com/hdering/ioBroker.aura/issues/740))
- 🌟 **New feature:** Groups - "Fit height to content" now works for widgets inside a group; the group grows and shrinks with the list ([#741](https://github.com/hdering/ioBroker.aura/issues/741))
- 🌟 **New feature:** Advanced chart - comparison mode can show a legend; clicking an entry hides that bar ([#742](https://github.com/hdering/ioBroker.aura/issues/742))
- Universal widget - a dropdown cell whose entries do not include the current value now shows a dash instead of the raw value ([#744](https://github.com/hdering/ioBroker.aura/issues/744))
- Shutter - quick-select buttons for fixed positions, optionally with a slat angle ([#745](https://github.com/hdering/ioBroker.aura/issues/745))
- 🌟 **New feature:** Datapoint picker - the setpoint, humidity and pressure fields of the climate widget (and the battery fill and panel fields) now open the picker on their own datapoint instead of the temperature ([#746](https://github.com/hdering/ioBroker.aura/issues/746))
- 🌟 **New feature:** Colors - every widget color can be taken from a datapoint: enter {id} or [[id]] in the color picker, also as the light or dark half of a pair (e.g. WLED colors for icons) ([#747](https://github.com/hdering/ioBroker.aura/issues/747))
- 🌟 **New feature:** New widget "Device card" - build a card once with {{dp}}/{{parent}} placeholders and reuse it for any number of identical devices; copies share the layout, so a change applies to all cards, and linked cards get the same colored frame in the editor ([#743](https://github.com/hdering/ioBroker.aura/issues/743))

## 0.75.0 (2026-10-02)
- Shutter - the up/stop/down buttons work again in the card itself; in a flat card the value and slider row covered them, so only the popup reacted ([#739](https://github.com/hdering/ioBroker.aura/issues/739))
- 🌟 **New feature:** Trash schedule - new option to limit the number of entries shown, e.g. only the next 3 pickups ([#736](https://github.com/hdering/ioBroker.aura/issues/736))
- 🌟 **New feature:** Universal widget - text cells can run vertically: turned 90° clockwise, 90° counter-clockwise or as upright stacked letters ([#734](https://github.com/hdering/ioBroker.aura/issues/734))
- 🌟 **New feature:** Timer - holiday and vacation lists accept date ranges ("2026-07-20/2026-08-07" or {"from","to"}) next to single days, and a plain true/false datapoint; examples in the settings are collapsed ([#738](https://github.com/hdering/ioBroker.aura/issues/738))
- 🌟 **New feature:** Advanced chart - series can be shifted back in time to compare periods, e.g. last year's monthly consumption next to this year's bars; "+ Add previous-year series" creates one in a click ([#730](https://github.com/hdering/ioBroker.aura/issues/730))
- Dynamic list - removed datapoints no longer come back with the next automatic sync: with a filter set they are added to the exclude list, and "Delete all" clears the stored filter

## 0.74.0 (2026-10-01)
- 🌟 **New feature:** Adapter logs - the search field can be preset in the widget settings; the frontend starts filtered and the text can still be changed; several terms separated by "|" match any of them ([#727](https://github.com/hdering/ioBroker.aura/issues/727))
- Camera - MJPEG stream URLs (e.g. `.../stream.mjpeg`) now always play live; the refresh interval no longer reloads them every few seconds
- 🌟 **New feature:** Universal widget - the grid is no longer capped at 20 rows and columns ([#735](https://github.com/hdering/ioBroker.aura/issues/735))
- Camera - a player page that reports its state (eusec `stream.html`) pauses the stream timeout while it waits for the HomeBase or plays, and names the camera the station is busy with; "start on tap" now also works without a wake-up datapoint
- Frontend - changes made in a widget on any tab other than the one last opened in the editor (timer events and master switch, auto-list sync, widgets shown in a popup) were silently dropped; they are saved again. Timers inside a group are saved too ([#731](https://github.com/hdering/ioBroker.aura/issues/731))
- 🌟 **New feature:** Custom layout - each cell can have a background colour (with transparency), filling the cell or only as a label behind its text; keeps values readable on a photo in the Image widget ([#732](https://github.com/hdering/ioBroker.aura/issues/732))
- 🌟 **New feature:** Universal widget - row heights can be set as a ratio per row, like the column widths (e.g. 1 / 0.25 / 1 for a thin separator row), or to auto ([#737](https://github.com/hdering/ioBroker.aura/issues/737))

## 0.73.0 (2026-09-30)
- 🌟 **New feature:** Universal widget - each display cell (text, value, image, icon, …) can have its own click action, e.g. a different popup view per cell ([#729](https://github.com/hdering/ioBroker.aura/issues/729))

## 0.72.4 (2026-09-30)
- Widget header items: each item now has its own icon size, icon colour, text size and text colour ([#725](https://github.com/hdering/ioBroker.aura/issues/725))
- Widget header: title and icon settings (show, icon, icon size) moved from Appearance into the header dialog, so everything about the header is set in one place ([#725](https://github.com/hdering/ioBroker.aura/issues/725))
- Widget header: the widget icon can now be placed on any header slot, including the middle of row 1 and all three places of row 2 ([#725](https://github.com/hdering/ioBroker.aura/issues/725))
- Widget header: the widget's own title and icon get their own colour and size, and all header settings line up in columns ([#725](https://github.com/hdering/ioBroker.aura/issues/725))
- Custom CSS - plain rules on `.aura-widget-title` and `.aura-widget-icon` now reach every widget type, and the six header slots have their own classes ([#726](https://github.com/hdering/ioBroker.aura/issues/726))
- Widget fullscreen - a chart opened in fullscreen no longer stays empty on a phone in landscape ([#728](https://github.com/hdering/ioBroker.aura/issues/728))

## 0.72.3 (2026-09-29)
- 🌟 **New feature:** Section menu - elements in the sidebar / overlay menu can be aligned left, centered or right

## 0.72.2 (2026-09-29)
- Room climate - humidity can be drawn in the history chart (own right axis, selectable colour), and the temperature series can be switched off ([#724](https://github.com/hdering/ioBroker.aura/issues/724))
- Room climate - settings regrouped per value (show switch, datapoint, icon and unit side by side) with one history section; the chart legend is now switchable ([#724](https://github.com/hdering/ioBroker.aura/issues/724))

## 0.72.1 (2026-09-29)
- Section title widget: the minimal style now shows the title as typed instead of forcing capitals; a new "Title in capitals" switch works in every style ([#723](https://github.com/hdering/ioBroker.aura/issues/723))

## 0.72.0 (2026-09-29)
- 🌟 **New feature:** "Fit height to content" is now one option in the Appearance block and also available for lists, dynamic lists, the JSON table, messages and adapter logs; resizing such a widget in the editor shows a hint why its height is fixed

## 0.71.1 (2026-09-28)
- Icon picker - picking a PNG/GIF adapter icon now asks right away whether it keeps its colours or is drawn in the icon colour, and the current icon's colour setting can be switched later at the bottom of the picker ([#716](https://github.com/hdering/ioBroker.aura/issues/716))
- 🌟 **New feature:** Universal widget / custom layout - the colour fields of a "State icon" and "Switch" cell now show the colour the cell really draws when none is set, instead of a green that was never applied ([#716](https://github.com/hdering/ioBroker.aura/issues/716))
- 🌟 **New feature:** Header items - a centred title now stays in the middle of the card when values or buttons sit on the right, and items on "Row 1 centre" sit beside the title instead of covering it - left, right or below, chosen per item; the header editor shows the row that way. Lists keep their header line and divider when only header items are shown, with title and icon off. New "Row 1 left" place. Title and icon are now tiles in the header editor: tap or drag them to move the title (left, centre, right) and the icon (far left, before or after the title, far right), and the title can move to the second row; Appearance only switches them on and off ([#676](https://github.com/hdering/ioBroker.aura/issues/676))
- Widget editor - Appearance groups icon, title, icon picker/size and the header in one compact block, and gets a reset button like Advanced ([#676](https://github.com/hdering/ioBroker.aura/issues/676))
- Fill level - the "Bar" layout can show the value inside the bar, which then uses the width the label gave up; orientation and bar size are now settable for this layout too ([#719](https://github.com/hdering/ioBroker.aura/issues/719))
- Fill level / Universal widget - the bar's fill colour, unfilled area and the value's text colour over each part can be set separately, the same settings in the fill level bar and the progress cell; the progress cell can also show its value beside the bar ([#720](https://github.com/hdering/ioBroker.aura/issues/720))

## 0.71.0 (2026-09-27)
- 🌟 **New feature:** Settings - "Fill window width" grid can now also stretch vertically: rows either scale with the width (widgets keep their aspect ratio) or fill the window height; off by default ([#413](https://github.com/hdering/ioBroker.aura/issues/413))
- 🌟 **New feature:** Widget fullscreen - browser fullscreen no longer drops back right after opening when entering it resizes the window across a layout breakpoint (Firefox on phones in landscape) ([#711](https://github.com/hdering/ioBroker.aura/issues/711))
- Chart - the tooltip now shows the year when the chart spans more than a month, crosses a year boundary or lies in an earlier year; daily values drop the meaningless 00:00 ([#712](https://github.com/hdering/ioBroker.aura/issues/712))
- 🌟 **New feature:** JSON table - columns can now have their own background and text colour ("Colours" switch in the column settings) ([#715](https://github.com/hdering/ioBroker.aura/issues/715))
- Chart - value labels on the highest bar or point no longer run into the legend or get cut off at the top edge ([#713](https://github.com/hdering/ioBroker.aura/issues/713))
- 🌟 **New feature:** Chart (advanced) - boolean datapoints plot as 0/1 on a clean 0…1 axis and draw as a step line by default; new "Step line" switch and "Texts instead of numbers" per series (e.g. 0=On; 1=Off), prefilled from the datapoint's own states ([#718](https://github.com/hdering/ioBroker.aura/issues/718))
- 🌟 **New feature:** Icon picker - icons of installed ioBroker icon adapters (e.g. icons-mfd-svg, icons-material-png, vis-icontwo) and vis-2 icon sets (e.g. Vis 2 inventwo Iconset) can now be picked, straight from the adapter; new "Source" filter for Aura's own icons, adapters and single Iconify sets, "Offline only" filter, optional tinting of single-coloured PNG sets, and the dialog can be moved ([#716](https://github.com/hdering/ioBroker.aura/issues/716))
- 🌟 **New feature:** Instance settings - new "Reset admin PIN on next start" checkbox for a forgotten admin PIN: the admin area asks for a new PIN afterwards, PINs of protected sections and tabs are kept
- 🌟 **New feature:** Custom layout - right-click a cell to insert a row above/below or a column left/right of it, or to delete its row/column, instead of only adding at the end; the cell context menu no longer closes the edit dialog ([#717](https://github.com/hdering/ioBroker.aura/issues/717))

## 0.70.1 (2026-09-25)
- Click action icon on widgets is now off by default and has to be switched on per widget

## 0.70.0 (2026-09-25)
- 🌟 **New feature:** Widget fullscreen can fill the whole screen: the new "Fill the screen" option uses the browser's fullscreen mode, hiding the address bar and task bar ([#711](https://github.com/hdering/ioBroker.aura/issues/711))
- 🌟 **New feature:** Settings - new grid option "Fill window width": widgets stretch to the full screen width on any resolution, the arrangement stays; off by default ([#413](https://github.com/hdering/ioBroker.aura/issues/413))

## 0.69.0 (2026-09-24)
- Custom CSS applied in the dashboard editor now styles only the dashboard preview, not the admin menu around it ([#710](https://github.com/hdering/ioBroker.aura/issues/710))
- Admin overview - the AI access (MCP) card can be dismissed, like the getting-started card
- 🌟 **New feature:** JSON table: sort rules like the static list - several columns in a row, compare as number, text, on/off or date (also dd.MM.yyyy), empty cells first or last; a header click still takes over ([#706](https://github.com/hdering/ioBroker.aura/issues/706))
- 🌟 **New feature:** JSON table: per-column thousands separator next to the decimal places; the "Umrechnung" switch is now called "Zahlenformat" and shows conversion, decimals and separator in one row ([#707](https://github.com/hdering/ioBroker.aura/issues/707))
- Media player: the volume quick-select buttons (25/50/75/100 %) can be hidden to save a row of height ([#708](https://github.com/hdering/ioBroker.aura/issues/708))
- 🌟 **New feature:** Chart / Advanced chart: define your own time-range chips for the frontend selector, e.g. only months (1, 2, 3, 6, 12, 24 months, total); custom ranges now also support weeks, months and years ([#709](https://github.com/hdering/ioBroker.aura/issues/709))
- 🌟 **New feature:** Grid & Mobile - the mobile view can now use 2-4 columns like the tablet view (setting "Mobile columns"); the mobile order panel in the editor then arranges columns and full-width bands; in Frontend design the mobile and tablet settings are grouped side by side, and both order panels link straight to them ([#413](https://github.com/hdering/ioBroker.aura/issues/413))

## 0.68.2 (2026-09-23)
- Design - every overridden setting of a layout or section now gets the orange marking, including the section menu, tab bar, theme and header title/elements

## 0.68.1 (2026-09-23)
- Section menu - the widget preview of a menu element is now as wide as the menu itself (docked sidebar or drawer) instead of the whole editor, the preview window hugs it, and the element uses the bar slot when the menu sits at the top or bottom

## 0.68.0 (2026-09-23)
- 🌟 **New feature:** Room climate - add any number of extra readings (CO2, VOC, dew point, comfort, air quality, brightness, presence) with their own units, colour bands and value labels; dew point, absolute humidity and comfort are calculated from temperature and humidity ([#698](https://github.com/hdering/ioBroker.aura/issues/698))
- Room climate - the chart can now draw those readings as extra series, on a second y axis where the scale differs ([#698](https://github.com/hdering/ioBroker.aura/issues/698))
- Settings - the Layouts and Frontend design pages no longer overflow or squeeze their buttons on a phone; their layout/scope tree folds into a bar above the detail
- List - on a phone the "Manage datapoints" dialog folds the datapoint list into a bar above the editor, so the selected entry can be configured
- 🌟 **New feature:** Widgets with a click action now show a small icon that runs it, also in the folded header of a collapsed widget; it can be switched off (also right in the click-action dialog), moved to another corner or given its own symbol under Appearance ([#702](https://github.com/hdering/ioBroker.aura/issues/702))
- 🌟 **New feature:** Widgets can show extra values in their header, expanded and collapsed: a datapoint, a value the widget already has (main value, list sum, average, count, thermostat and room-climate readings, custom-layout cells …), a text with bindings or the click-action icon, beside the title or in a second row, optionally only while a condition holds; set up under Appearance → Header ([#676](https://github.com/hdering/ioBroker.aura/issues/676))
- Settings - a protected tab or section no longer shows up empty in the editor after an update, and "Remove PIN" works again: a login kept from an older version now asks for the admin password once ([#704](https://github.com/hdering/ioBroker.aura/issues/704))
- Chart (advanced) - the labels of the first and last point of a JSON chart are no longer cut off at the edge ([#703](https://github.com/hdering/ioBroker.aura/issues/703))
- Settings - the overview no longer lists the mode-dependent datapoints of an air-conditioner widget (Daikin `{mode}`) as missing; they are only reported when no operation mode has them ([#701](https://github.com/hdering/ioBroker.aura/issues/701))
- Energy flow (evcc) - supports the new charge modes of evcc 0.316: Off · Smart · Now plus an "always charge" toggle; older evcc versions keep PV and Min+PV ([#700](https://github.com/hdering/ioBroker.aura/issues/700))
- AI access (MCP) - no longer marked as beta
- Popups - charts in the popup view editor now show the real history of a widget that opens the view (or a datapoint of your choice) instead of a sample curve; the source is picked in the bar below the editor toolbar

## 0.67.4 (2026-09-22)
- 🌟 **New feature:** JSON table - a column can now format its value: show a timestamp as date/time, convert it by factor/offset, and set its decimal places ([#697](https://github.com/hdering/ioBroker.aura/issues/697))
- Date picker - clearing the field now clears the datapoint, in the widget, in a Universal cell and in a list row ([#695](https://github.com/hdering/ioBroker.aura/issues/695))
- 🌟 **New feature:** Date picker - the input fields now take a font size and a text colour; in a Universal cell the cell's colour and bold/italic reach them too ([#696](https://github.com/hdering/ioBroker.aura/issues/696))
- Settings - each auto-backup now shows the Aura version that wrote it, and carries that version in its file name ([#694](https://github.com/hdering/ioBroker.aura/issues/694))

## 0.67.3 (2026-09-21)
- Colors - a light/dark colour pair now survives the entry, cell and table colour fields, and setting only the dark half no longer paints both themes ([#689](https://github.com/hdering/ioBroker.aura/issues/689))

## 0.67.2 (2026-09-21)
- 🌟 **New feature:** PIN protection - the padlock on a locked section or tab can now be hidden ([#692](https://github.com/hdering/ioBroker.aura/issues/692))

## 0.67.1 (2026-09-21)
- Colors - switching a color field between "Uniform" and "Light / dark" now keeps the colors of the other mode, so picking one uniform color no longer discards the light/dark pair ([#689](https://github.com/hdering/ioBroker.aura/issues/689))

## 0.67.0 (2026-09-21)
- 🌟 **New feature:** Tablet mode - between the mobile and a new tablet breakpoint (measured on the window width), widgets flow into a configurable number of columns (default 2) that fill the width instead of scrolling or being cut off; the editor's tablet panel shows those columns and lets you drag each widget into a column or make it full width (unassigned widgets alternate in the mobile order), and the section menu gets its own tablet placement (automatic = the docked sidebar becomes a hamburger) ([#413](https://github.com/hdering/ioBroker.aura/issues/413))
- 🌟 **New feature:** Settings - Frontend design page rebuilt around the three scope chains: the tab rows are now "Global", "Global → Layout" and "Global → Layout → Section", every group stays visible at every scope (locked rows explain why and jump up), a scope bar says what is being edited, own values are orange in the tree, on the tabs and on the control itself, each setting shows where it is inherited from or overridden below, and a "Levels" dialog lists one setting across all layouts and sections; browser sync, my themes, behavior and the wizard limit became groups of their own
- 🌟 **New feature:** Getting started - a new documentation guide walks through the first setup in order (target device, global basics, guidelines, grid and breakpoints, layouts and sections, first widgets, mobile check, device assignment, backup), the admin overview opens with a dismissible card linking to it and to each step's admin page, and an empty dashboard tab now links to the admin area and to the guide

## 0.66.0 (2026-09-20)
- JSON table - HTML columns get a width mode: own width, fill the column, or proportional (the longest value fills the column, shorter ones keep their ratio); bars built with `cellspacing` keep their gaps again ([#677](https://github.com/hdering/ioBroker.aura/issues/677))
- Select field - in the editor the entry list's value column now grows with the longest value, so text values stay readable instead of being cut off; the same applies to the Universal widget's select cell ([#679](https://github.com/hdering/ioBroker.aura/issues/679))
- 🌟 **New feature:** Colors - every color field now offers the theme colors and can hold one color per brightness, so an icon tuned for the light design no longer disappears on the dark one ([#689](https://github.com/hdering/ioBroker.aura/issues/689))
- 🌟 **New feature:** Fill level - a second status datapoint for discharging, with its own condition, effect, icon and color (orange by default), so a signed battery power can show charging in green and discharging in orange from the same datapoint ([#691](https://github.com/hdering/ioBroker.aura/issues/691))

## 0.65.1 (2026-09-20)
- 🌟 **New feature:** List / Dynamic list - sort criteria can now compare a datapoint's last change or last update instead of its value, including the datapoint chosen for the second line; the "own value order" sort mode was dropped ([#687](https://github.com/hdering/ioBroker.aura/issues/687))

## 0.65.0 (2026-09-19)
- Datapoint picker - the tree lists sub-folders before the datapoints of a folder ([#686](https://github.com/hdering/ioBroker.aura/issues/686))
- Datapoint picker - the "With History" filter now covers every logging adapter (history, influxdb, sql, ...) and no longer marks datapoints that only carry an iot/Alexa custom entry ([#686](https://github.com/hdering/ioBroker.aura/issues/686))
- Group - a child widget is now at least as tall inside a group as the same widget on the tab, so its content is no longer cut off; existing groups grow by about one row per five child rows ([#680](https://github.com/hdering/ioBroker.aura/issues/680))
- Group - the editor lets a group be dragged taller than its children again; the extra room is shared evenly among them and the frontend shows the same height ([#680](https://github.com/hdering/ioBroker.aura/issues/680))
- 🌟 **New feature:** Layouts - new "Preload icons for offline devices" switch (global or per layout): the device loads every icon of the layout right after start, keeps it locally and no longer asks the public Iconify hosts; Frontend design → Icons shows which icons the adapter already holds and preloads the missing ones ([#290](https://github.com/hdering/ioBroker.aura/issues/290))
- Adapter - `info.iconCache` lists the icons the adapter serves from its own cache, and every newly cached icon is logged ([#290](https://github.com/hdering/ioBroker.aura/issues/290))
- Group - a child can be pulled back onto the tab with a click on its grip; dropping it anywhere in the free tab area works too, and dropping it back onto its own group no longer loses it

## 0.64.1 (2026-09-19)
- 🌟 **New feature:** Slider, dial, dimmer and number input can convert their datapoint's unit - the value is converted for display and converted back on write, so a seconds datapoint can be operated in minutes or a 0-255 dimmer in percent ([#682](https://github.com/hdering/ioBroker.aura/issues/682))

## 0.64.0 (2026-09-19)
- Collapsed widgets - the folded card keeps a fixed slim padding and no longer shrinks onto the bare title row on dashboards with little widget padding, so the corner buttons stay inside the card ([#676](https://github.com/hdering/ioBroker.aura/issues/676))
- 🌟 **New feature:** Switch, dimmer, list rows, custom-layout cells and the group master switch can show a checkbox instead of the slide toggle ([#683](https://github.com/hdering/ioBroker.aura/issues/683))
- 🌟 **New feature:** Datapoint picker - a new toggle shows the ioBroker object tree instead of the flat list, the browser remembers the chosen view, and Escape now closes the picker itself instead of the dialog behind it ([#686](https://github.com/hdering/ioBroker.aura/issues/686))
- Editor - expanding or folding a collapsible widget no longer marks the widgets below it as changed ([#676](https://github.com/hdering/ioBroker.aura/issues/676))
- Advanced chart - the curve no longer bends backwards at its end after the browser has been open for a while, and the history is re-read periodically so the chart keeps up with the datapoint
- Selection field - with entries from a JSON datapoint, the picker and JSON-path buttons next to that datapoint are no longer squashed and match the height of the main datapoint row

## 0.63.1 (2026-09-19)
- Editor - the import dialog now closes with ESC like every other dialog ([#684](https://github.com/hdering/ioBroker.aura/issues/684))
- Chart (advanced) - rolling charts no longer draw a duplicate first bar from the reading before the window ([#685](https://github.com/hdering/ioBroker.aura/issues/685))
- Group - the editor no longer lets a group whose height follows its children be dragged taller or shorter than the frontend renders it; the box could show a height that was never saved and snapped back on the next edit ([#680](https://github.com/hdering/ioBroker.aura/issues/680))

## 0.63.0 (2026-09-18)
- Image - adapter assets such as Pirate Weather icons are now read straight from the ioBroker file storage, so they no longer depend on the configured socket port serving them ([#519](https://github.com/hdering/ioBroker.aura/issues/519))
- Groups - the editor sizes a group exactly like the frontend again: children stored with a gap between them (or next to a shorter widget) no longer leave an empty strip under the last child, and the children keep the size the frontend gives them ([#680](https://github.com/hdering/ioBroker.aura/issues/680))
- 🌟 **New feature:** Countdown - new widget: remaining time as hh:mm:ss with Start/Pause/Stop, ± buttons and preset chips; runs in the adapter, switches a datapoint at start and end, scriptable through its cmd state, and can also display a foreign remaining-time datapoint such as mytime ([#675](https://github.com/hdering/ioBroker.aura/issues/675))
- Settings - the web instance can now be picked from a list instead of typing its port; its port, bind address and HTTPS setting are then used automatically
- Settings - new "Check backend" button that tests the web instance, the socket connection and the file delivery and reports what is wrong in plain words; the same check runs at every start and writes its result to the log and to info.backendCheck
- Select - with a fixed dropdown width, a value that is missing from the widget's own entry list is no longer printed in the closed control; it now shows a dash just like the automatic width, so several selectors can share one datapoint ([#679](https://github.com/hdering/ioBroker.aura/issues/679))
- Status overview - card layout now shows the state first and the affected device below it
- New widget dialog - the two shading entries are merged into one "Rollladen / Jalousie / Markise"; a slat datapoint is still detected automatically and switches the tilt regulator on
- New widget dialog - double-clicking an entry adds it and closes the dialog again

## 0.62.0 (2026-09-18)
- 🌟 **New feature:** Layouts - the admin page is now a master-detail view like Frontend Design: a tree of layouts and sections on the left, the selected one on the right with labelled actions, a section list with default section and menu visibility, and a searchable tab list with default tab, hidden state and drag ordering
- 🌟 **New feature:** Menu widget - new "Overview" mode lists every section of the layout with its tabs as clickable chips, generated from the layout itself, with optional search field, group titles, chip size and an "all layouts" source ([#669](https://github.com/hdering/ioBroker.aura/issues/669))
- 🌟 **New feature:** Chart (Advanced) - a legend that wraps onto several rows no longer covers the chart; the plot now starts below the last legend row ([#673](https://github.com/hdering/ioBroker.aura/issues/673))
- 🌟 **New feature:** Select field - optional confirmation prompt before the picked entry is written to the datapoint, with a custom prompt text, like the input field already offers ([#674](https://github.com/hdering/ioBroker.aura/issues/674))
- 🌟 **New feature:** Select field - the dropdown size (small / medium / large) and a fixed width are configurable, so a long entry no longer resizes the control and the touch target can be made bigger ([#679](https://github.com/hdering/ioBroker.aura/issues/679))
- JSON table - HTML columns can stretch their content to the column width, so a bar chart built from an HTML table fills the column like it does in vis instead of shrinking to a few pixels ([#677](https://github.com/hdering/ioBroker.aura/issues/677))
- 🌟 **New feature:** Widgets - every widget can start collapsed: "Collapsed by default" (now in the Appearance section, moved there for the group as well) folds the card to a single row with icon and title, a tap expands it and the widgets below move up; while expanded a fold button sits in a configurable corner; optionally the editor shows the widget collapsed as well ([#676](https://github.com/hdering/ioBroker.aura/issues/676))
- JSON table - a table row no longer reserves half a font size of unused height, so a one-line table fits a small card instead of having the bottom of its letters cut off ([#678](https://github.com/hdering/ioBroker.aura/issues/678))
- 🌟 **New feature:** Fill level - optional datapoints for charging and connection: a bolt shows while the device charges, with an optional blinking or Knight-Rider effect on the fill, and a lost connection greys the widget out and shows its own icon; each datapoint can be read as a flag, an inverted flag (UNREACH) or a charge power ([#671](https://github.com/hdering/ioBroker.aura/issues/671))

## 0.61.0 (2026-09-17)
- 🌟 **New feature:** Advanced chart - can start on the current calendar day (00:00-24:00) instead of the rolling range
- 🌟 **New feature:** Editor - undo/redo for every edit: step-wise via Ctrl+Z / Ctrl+Y or the arrows in the save bar, also after saving; "Discard" reverts all unsaved changes and is itself undoable; the history menu in the save bar lists every step of the session by name plus the saved states from the auto-backups, restoring one writes a safety backup first and is a single undo step; the history survives a reload of the admin as long as nothing else changed the configuration in between. Unsaved changes are no longer saved automatically when the admin is reloaded but stay unsaved and are flagged as carried over from the last session; toggling a timer or an auto-list picking up new datapoints no longer saves the whole dashboard on its own either. Dropping a widget no longer re-renders every other widget on the tab, so releasing it no longer stutters on busy tabs, and the preview renders with the font scale of the layout being edited, so the admin shows what the frontend shows ([#668](https://github.com/hdering/ioBroker.aura/issues/668))
- Messages - the presentation defaults take part in undo/redo; undoing them back to the saved values disarms the save bar again
- Settings - the first change to a setting that was never saved before (fresh installation, unused datapoint groups) now arms the save bar and can be discarded like any other
- Adapter - a config datapoint (aura.0.config.*) written by a script or another tool without ack is backed up first; the previous value appears in the backup list as an external write
- Popups - a fresh installation no longer receives every built-in popup view and type assignment on the second load, a discard or a restore; only the datapoint view is seeded until a popup is actually configured
- Frontend - opened in the same browser as an admin, the frontend no longer mirrors the admin's unsaved edits live (every widget drag used to show up there at once); it shows the saved configuration, leaves the admin's copy and flags alone, and takes a save over the moment it arrives
- Value widget - in the "minimal" layout value and title shrink to stay inside the card instead of the title being cut off at the bottom edge ([#668](https://github.com/hdering/ioBroker.aura/issues/668))
- Value widget - a double click in the HTML template field selects the clicked word again instead of the whole template ([#670](https://github.com/hdering/ioBroker.aura/issues/670))
- 🌟 **New feature:** iFrame widget - the embedded page can be zoomed: one level for all devices in the editor, plus optional controls on the widget whose level is remembered for that device alone; where the content is locked, two fingers zoom it directly ([#667](https://github.com/hdering/ioBroker.aura/issues/667))

## 0.60.8 (2026-09-16)
- feat(diagnostics): measure whether the width is what moves ([#636](https://github.com/hdering/ioBroker.aura/issues/636))

## 0.60.7 (2026-09-16)
- Gauge, Dial, Level and Slider - the line under Min/Max now also reports when the datapoint declares no range at all, so a scale left on 0...100 is not mistaken for a bug ([#665](https://github.com/hdering/ioBroker.aura/issues/665))
- Fixed a redraw loop that made a dashboard rebuild itself dozens of times a second on some phones: the layout is no longer switched by a momentary zero-width measurement, which also brings back icons that never got the chance to finish loading ([#636](https://github.com/hdering/ioBroker.aura/issues/636))

## 0.60.6 (2026-09-16)
- Diagnostics - the `?diag=1` report now names the element a redraw loop runs on and the class it toggles, and prints the configuration of the widget causing it so the loop can be rebuilt elsewhere ([#636](https://github.com/hdering/ioBroker.aura/issues/636))

## 0.60.5 (2026-09-16)
- Gauge, Dial, Level and Slider - the scale now starts on the range the datapoint declares (common.min/max) instead of always 0...100; an existing widget gets a one-click hint in the editor ([#665](https://github.com/hdering/ioBroker.aura/issues/665))
- Diagnostics - the `?diag=1` report now names the elements a redraw loop mounts and discards, and counts state changes, reconnects and subscribed datapoints even when the report was opened on a page that was already running ([#636](https://github.com/hdering/ioBroker.aura/issues/636))

## 0.60.4 (2026-09-16)
- Safe area of the screen is now respected: on notched phones and installed web apps the content stays clear of the status bar and gesture bar, and the freed strip takes the colour of the adjacent bar - this also hides the blur iOS 26/27 paints over the top edge ([#662](https://github.com/hdering/ioBroker.aura/issues/662))
- iFrame widget - the embedded page now follows Aura's light/dark theme instead of the device setting; a new setting switches it back to the device or to a neutral transparent frame (Safari and Firefox only, Chrome always follows the device) ([#663](https://github.com/hdering/ioBroker.aura/issues/663))
- Diagnostics - the `?diag=1` report now names the widget a redraw loop happens in, splits the DOM changes by kind, and can be opened on a page that is already running (the socket counters say when they were switched on too late to count) ([#636](https://github.com/hdering/ioBroker.aura/issues/636))

## 0.60.3 (2026-09-16)
- Diagnostics - the `?diag=1` report now also measures what the page is doing: repaint rate, DOM changes, blocked main thread, socket messages and reconnects ([#636](https://github.com/hdering/ioBroker.aura/issues/636))

## 0.60.2 (2026-09-15)
- Custom CSS - the tab button in the tab bar is now `.aura-tab-btn`; `.aura-tab` again matches only a tab's content area ([#648](https://github.com/hdering/ioBroker.aura/issues/648))
- Documentation - new reference page listing every CSS class, data attribute and variable custom CSS can target ([#648](https://github.com/hdering/ioBroker.aura/issues/648))
- 🌟 **New feature:** Tab bar and section bar - new menu position "Even" spreads the entries over the full bar width, so the active marker runs wider than the label ([#661](https://github.com/hdering/ioBroker.aura/issues/661))

## 0.60.1 (2026-09-15)
- 🌟 **New feature:** Every widget can wrap long text over up to 4 lines instead of cutting it off (Design > Text wrap) ([#653](https://github.com/hdering/ioBroker.aura/issues/653))

## 0.60.0 (2026-09-15)
- 🌟 **New feature:** Keyboard shortcuts on Mac, iPad and iPhone now accept Cmd (and Option for copy-drag) and hint the matching key symbols ([#651](https://github.com/hdering/ioBroker.aura/issues/651))
- 🌟 **New feature:** Add widget - a search box filters the list as you type, and non-matching entries are hidden ([#652](https://github.com/hdering/ioBroker.aura/issues/652))
- Add widget - picking a type no longer adds it right away, so its hint stays readable and another type can be chosen ([#652](https://github.com/hdering/ioBroker.aura/issues/652))
- 🌟 **New feature:** Custom CSS - the tab bar carries .aura-tabs-top / .aura-tabs-bottom, so a rule can pad the footer bar only, and each tab carries .aura-tab / .aura-tab-active
- 🌟 **New feature:** AC control - Daikin air conditioners (daikin-cloud) can be picked as a manufacturer, filling every datapoint from one device ([#650](https://github.com/hdering/ioBroker.aura/issues/650))
- 🌟 **New feature:** AC control - setpoint, fan speed and vanes follow the operation mode where a device keeps one datapoint per mode, and take their limits from it ([#650](https://github.com/hdering/ioBroker.aura/issues/650))
- 🌟 **New feature:** AC control - vane positions are selectable, with a Powerful button and room humidity alongside them ([#650](https://github.com/hdering/ioBroker.aura/issues/650))
- 🌟 **New feature:** Widgets can show a fullscreen button, so a chart or list fills the screen on a phone ([#644](https://github.com/hdering/ioBroker.aura/issues/644))
- 🌟 **New feature:** Editor - a right-click opens the widget menu, where a single entry copies a widget's look and pastes it onto the next one: the full style within the same widget type, the card look (transparency, own CSS variables, title and icon) across types ([#654](https://github.com/hdering/ioBroker.aura/issues/654))
- Editor - widget controls are locked while designing, so a click picks up the card instead of switching the real device; the toolbar padlock unlocks them ([#655](https://github.com/hdering/ioBroker.aura/issues/655))
- 🌟 **New feature:** Tab bar - a footer bar marks the active tab with a line above the icon; the marker side is configurable ([#657](https://github.com/hdering/ioBroker.aura/issues/657))
- Theme - the navigation can cast a shadow: Design -> Theme -> Navigation has its own shadow field ([#640](https://github.com/hdering/ioBroker.aura/issues/640))
- Theme - switching light/dark in the header no longer keeps a colour from the other half, so the navigation background follows the design again ([#640](https://github.com/hdering/ioBroker.aura/issues/640))
- Theme - Navigation and Header moved to the top of the colour list, and the icon fields show the colour they really inherit instead of the accent ([#640](https://github.com/hdering/ioBroker.aura/issues/640))
- Theme - the Design page opens on the brightness that is on screen, so a colour set there is visible right away; pick "Shared" to set both ([#640](https://github.com/hdering/ioBroker.aura/issues/640))
- Theme - the header's light/dark button no longer switches the automatic one off: the next system switch, or a second press, hands the brightness back to it ([#640](https://github.com/hdering/ioBroker.aura/issues/640))

## 0.59.4 (2026-09-14)
- HTML widget - buttons and sliders in your own HTML can now write datapoints: aura.setState / toggle / getState / subscribe / sendTo, with ready-made examples in the editor ([#649](https://github.com/hdering/ioBroker.aura/issues/649))

## 0.59.3 (2026-09-13)
- AI assistant - the shipped widget schema, recipes and theme tokens are back in step with the app, so the newest options (slider scale, list timestamps, select cells, tab badges, own themes) are visible to a connected AI again, and the slider scale is now part of the measured minimum heights it plans with
- Theme - own colours for the navigation icons (tab bar, section bar/menu, menu widget) plus a colour for inactive labels; the section navigation now follows the navigation colours instead of the accent ([#640](https://github.com/hdering/ioBroker.aura/issues/640))
- Theme - the active chip colour is no longer overruled by the accent: the carousel honours it too and the tint behind an active chip is painted again ([#640](https://github.com/hdering/ioBroker.aura/issues/640))
- Theme - the light/dark choice above and below the theme editor is one choice now, and saving an own theme captures the half you are editing instead of the one your admin browser happens to show ([#640](https://github.com/hdering/ioBroker.aura/issues/640))

## 0.59.2 (2026-09-13)
- 🌟 **New feature:** Slider - optional scale showing the step values, min and max along the track; available in the Slider widget, list rows and the universal widget's slider cell ([#643](https://github.com/hdering/ioBroker.aura/issues/643))
- iFrame and HTML widgets - on phones the frame keeps its dashboard aspect ratio instead of the full row height, so the embedded page no longer sits in a tall empty box ([#645](https://github.com/hdering/ioBroker.aura/issues/645))
- 🌟 **New feature:** Static and dynamic list - a datapoint in the second line can show when it last changed (or was last written) instead of its value; relative by default, with time and date formats available, and an empty datapoint id means the row own datapoint ([#646](https://github.com/hdering/ioBroker.aura/issues/646))

## 0.59.1 (2026-09-13)
- Auto-return pause element - choose icon only, label only or both, with or without background

## 0.59.0 (2026-09-13)
- 🌟 **New feature:** Markers - the aggregate count of a tab or section can now count only conditional markers or sum the numbers of count markers, and a single marker can be excluded from it
- 🌟 **New feature:** Settings - with "theme follows browser" the light and the dark theme can now be picked and fine-tuned separately: the preset grid stays usable and CSS variables have a shared, a light and a dark tab ([#640](https://github.com/hdering/ioBroker.aura/issues/640))
- 🌟 **New feature:** Settings - own themes can be saved, renamed, duplicated, exported and imported, and are offered wherever a theme is picked - including as the light or dark half of the browser sync ([#640](https://github.com/hdering/ioBroker.aura/issues/640))

## 0.58.3 (2026-09-13)
- Diagnostics - add `?diag=1` to the dashboard URL to get an on-device report (icons, which bundle is running, what is on the wire, which background tabs still stream) for bug reports ([#636](https://github.com/hdering/ioBroker.aura/issues/636))
- Tab bar - hidden and disabled tabs no longer count towards the bar: a section left with a single visible tab shows no tab bar

## 0.58.2 (2026-09-12)
- Icons - icons that still have to be fetched on a cold device are now forced to repaint, so they no longer stay invisible on Android until you touch the screen ([#636](https://github.com/hdering/ioBroker.aura/issues/636))
- Menu elements - a widget added to the header, tab bar or section menu now starts at the size it would have on a dashboard and is resized by dragging the corner of its preview, pixel by pixel; the width/height fields and the per-element layout picker are gone, a new element opens itself and the whole row toggles it ([#634](https://github.com/hdering/ioBroker.aura/issues/634))

## 0.58.1 (2026-09-12)
- 🌟 **New feature:** Auto-return - new "Pause" element for the header, tab bar and section menu: one tap keeps the device on the page you are looking at, and the pause ends by itself ([#638](https://github.com/hdering/ioBroker.aura/issues/638))
- 🌟 **New feature:** Auto-return - controllable per device through `aura.0.clients.<id>.idleReturn.snoozeMinutes` and `.delay` (and for all devices through `aura.0.idleReturn.*`) ([#638](https://github.com/hdering/ioBroker.aura/issues/638))
- 🌟 **New feature:** Auto-return - can now be switched off per section and per tab; scrolling counts as activity and a fullscreen widget suspends it ([#638](https://github.com/hdering/ioBroker.aura/issues/638))
- Icons - every icon a device has already shown is kept on that device, so a reload paints them right away and asks for nothing: icons no longer stay invisible on Android browsers until you touch the screen ([#636](https://github.com/hdering/ioBroker.aura/issues/636))

## 0.58.0 (2026-09-11)
- 🌟 **New feature:** Lists, popups and messages - {{parent2}}, {{parent3}} ... address datapoints further up the tree, so a row can reach another channel of the same device (e.g. a HomeMatic maintenance channel); picking such a datapoint in the second-line template stores the pattern automatically ([#637](https://github.com/hdering/ioBroker.aura/issues/637))

## 0.57.0 (2026-09-11)
- 🌟 **New feature:** evcc - the widget is now called "Energiefluss (evcc)" and works far beyond evcc: the data source is a dropdown of the energy instances actually installed (evcc, SMA, Fronius, E3/DC, Kostal, SENEC, sonnen, Victron, Shelly and more) or "manual", picking a non-evcc one searches what that instance publishes and fills in the datapoints, and production and house consumption can now come from datapoints of your own just like grid and battery could, so with all five set the widget draws any PV system without an evcc instance; power datapoints in kW are converted automatically from the datapoint's own unit, a prefix can still be typed by hand and no longer snaps the old value back while you type, and a freshly added widget matches the text and icon size of every other widget and follows the global font scale instead of towering over them ([#629](https://github.com/hdering/ioBroker.aura/issues/629))
- Date/time fields - no more double picker icon: where a browser insists on drawing its own clock, Aura no longer puts a second one next to it ([#633](https://github.com/hdering/ioBroker.aura/issues/633))
- 🌟 **New feature:** Header, tab bar and section menu - the single clock and single datapoint slot became a list: add as many clocks, datapoints and texts as you like, left next to the title or on the right, with existing settings carried over automatically; a menu element can also be any widget, either a reference to one that already sits on a dashboard or an instance of its own, you pick which of the widget's layouts the menu draws (a fresh one starts on the densest, so a switch no longer towers over a 32px bar), and its conditions, badges and click actions work there just as they do on the dashboard ([#634](https://github.com/hdering/ioBroker.aura/issues/634))
- 🌟 **New feature:** Conditions - the AND/OR between two clauses can now be set per row instead of for the whole rule, and clauses can be bracketed; a preview line spells out what the rule reads as ([#635](https://github.com/hdering/ioBroker.aura/issues/635))
- Icons - widget, tab and list icons are now delivered by Aura itself instead of the public Iconify servers, so they also show up in Samsung Internet, Opera, Fully Kiosk and other browsers that block those hosts, and on a tablet with no internet; the icon search in the editor takes the same route ([#636](https://github.com/hdering/ioBroker.aura/issues/636))

## 0.56.4 (2026-09-09)
- General - verified on Node.js 26; the CI adapter tests now run on Node 22, 24 and 26 ([#631](https://github.com/hdering/ioBroker.aura/issues/631))
- Knob - only the dial reacts to touch now: a swipe on the free area next to it scrolls the page instead of turning the knob, and the value no longer skews on widgets that are not square ([#630](https://github.com/hdering/ioBroker.aura/issues/630))
- Settings - the admin PIN can be changed again: an expired admin session now says so and sends you to the login page instead of answering "Wrong PIN", and the password manager no longer prefills the new-PIN field ([#632](https://github.com/hdering/ioBroker.aura/issues/632))
- Admin login - every refusal now names its reason instead of "Wrong PIN": too many attempts (with the wait), an admin PIN that is already set, or no reachable Aura instance behind the page - which used to offer a first-run setup that could never succeed ([#632](https://github.com/hdering/ioBroker.aura/issues/632))

## 0.56.3 (2026-09-08)
- PIN protection - the "Editable via MCP" release now shows up as soon as a PIN is typed, instead of only after saving and reloading
- PIN protection - the PIN settings of a section or tab no longer vanish after saving
- PIN protection - sections and tabs got a "Remove PIN" button; a PIN kept server-side could not be taken back at all, because its input field is always empty. The adapter puts the protected content back into the configuration and forgets the vault entry in one step
- Section title - the MCP height check now treats the "framed" style as the card it is: it asks for the 3 rows the style needs to look right instead of the 2 it technically renders in, and follows the widget padding of the dashboard like every other card

## 0.56.2 (2026-09-08)
- MCP - a widget id that sits in a PIN-protected view is now refused with the release hint instead of "no widget with that id", and the structure note no longer lists aura_compact among the tools that work without a release
- Widget import - the datapoint is optional again: a widget that gets its values from a template or bindings can be imported without typing a dummy id ([#625](https://github.com/hdering/ioBroker.aura/issues/625))

## 0.56.1 (2026-09-08)
- MCP - PIN-protected sections and tabs are now reported as protected instead of empty; without a release the AI server only sees their structure (id, type, gridPos) and cannot write, and aura_review counts them as not checked
- MCP - new per-view switch "Editable via MCP" in the editor (section/tab gear, admin login required) releases a PIN-protected view for the AI server without ever revealing the PIN; aura_write_tab stays blocked there
- PIN protection - a section's own badges and badge aggregate no longer get lost when a PIN is set on it

## 0.56.0 (2026-09-08)
- Section title - the "Framed" style is now part of the AI widget schema, so the MCP accepts what the editor writes
- Layout styles come from one list for the editor, the AI schema and the documentation - styles no widget ever rendered are gone, and the light, camera and knob now show their real styles everywhere
- Editor - a stored layout the widget type does not know is now named instead of silently falling back to the default
- AI review - aura_review now checks the stored dashboard against the widget schema and reports values a write would refuse
- 🌟 **New feature:** PIN protection - section and tab PINs are now enforced server-side: the PIN and the protected widgets stay in the adapter and only reach the browser after the code is verified (scrypt hash + rate limit against guessing), so the gate holds up even against the dev tools
- 🌟 **New feature:** Admin login - now verified server-side instead of in the browser; please set the admin password once after this update (the previous one does not carry over)

## 0.55.4 (2026-09-08)
- List - a switch row with switchStyle "slide" plus on/off labels now keeps the slide toggle and puts the label next to it, instead of silently replacing the toggle with a text pill
- AI access - broad round of improvements for the MCP tools that let an AI read and build dashboards: more widget types report an honest height (weather and status overview are measured now, content from an instance or free HTML is flagged as "check it in the browser"), options that void a measurement say so instead of reporting "fits", aura_rendered can measure a tab nobody has open by rendering it off-screen at the real grid width, a section with a single tab is warned that its last grid row disappears once a second tab is added, aura_tab keeps embedded images readable via trimming plus images/groupDefs switches (and write tools refuse a trimmed payload), aura_validate hands back a token the write tools accept instead of sending a tab through the conversation twice, and theme colors are reported in the only form a configuration accepts, var(--light-on, var(--accent-yellow))

## 0.55.3 (2026-09-07)
- Section title - new "framed" style that looks like a normal widget card, subtitle now shows in the compact and minimal styles too, the accent bar spans title and subtitle, and the title is no longer clipped at the top of the mobile view; the rule can now be hidden or given its own color, title and subtitle take their own color and text size, and the subtitle accepts the same value bindings as the HTML widget
- Settings - deleting a connected device now removes its whole datapoint tree instead of leaving parts of it behind, works from the aura.0.clients.deleteRequest datapoint regardless of the ack flag, and a renamed or speaking client id is no longer cut after 8 characters in the object tree ([#624](https://github.com/hdering/ioBroker.aura/issues/624))
- Settings - the frontend notice about a new adapter version now waits for a confirmation instead of fading away after a few seconds, and comes back after a reload until it is answered; the new "Update notice has to be confirmed" option turns that off ([#617](https://github.com/hdering/ioBroker.aura/issues/617))

## 0.55.2 (2026-09-07)
- Input field - optional unit next to the field, in the Eingabefeld widget, the static and dynamic list rows and the Universal Widget cell ([#622](https://github.com/hdering/ioBroker.aura/issues/622))

## 0.55.1 (2026-09-07)
- 🌟 **New feature:** Popups - the inner padding is now adjustable (globally, per popup view, per click action), and the scrollbar lane is only reserved while the popup really scrolls, so list rows in a popup get the full width ([#621](https://github.com/hdering/ioBroker.aura/issues/621))

## 0.55.0 (2026-09-06)
- 🌟 **New feature:** Universal Widget - the select cell can now take its entries from a JSON datapoint, and shows icons, images and HTML inside the dropdown, just like the standalone select widget ([#615](https://github.com/hdering/ioBroker.aura/issues/615))
- MCP server - aura_rendered now lists every widget of the tab, including the ones that draw nothing, and prints the content height next to the rendered one; a card that is simply larger than it needs to be is no longer reported as a deviation
- 🌟 **New feature:** Calendar - the calendar name, the event title, the date, the location and the coloured marker each carry their own CSS class now; the coloured dot/bar can be switched off, the calendar name aligned and the calendar icon resized in the editor ([#618](https://github.com/hdering/ioBroker.aura/issues/618))
- 🌟 **New feature:** General - Aura now points out a newer adapter version: the admin sidebar shows it next to the version number, and an optional instance setting announces it in the frontend as a message ([#617](https://github.com/hdering/ioBroker.aura/issues/617))
- 🌟 **New feature:** Dynamic list - a row can be given its own icon size even when the icon itself comes from the list-wide setting; the entry's icon button now shows that inherited icon faintly ([#616](https://github.com/hdering/ioBroker.aura/issues/616))
- Settings - a device keeps its client ID: it is stored in the browser instead of being derived from the browser version, so a browser update no longer turns a named device into a new, nameless duplicate. A fixed, speaking ID can now be assigned per device, either in Connected Devices or by opening Aura with ?client=living-room-tablet ([#620](https://github.com/hdering/ioBroker.aura/issues/620))
- 🌟 **New feature:** General - condition rules can be reordered afterwards: drag the new grip in the rule header or use the up/down arrows. Works everywhere rules are edited - widget and tab conditions, the list-wide and per-entry rules of the static and dynamic list, the datapoints of a second line, and the cells of the universal widget ([#623](https://github.com/hdering/ioBroker.aura/issues/623))

## 0.54.2 (2026-09-05)
- Fill - dragging an adjustable limit no longer triggers the click action of the surrounding group ([#619](https://github.com/hdering/ioBroker.aura/issues/619))
- AI access (MCP) - the dashboard now reports the heights it really renders; aura_rendered shows what scrolls and where the estimate is off
- AI access (MCP) - aura_update_widgets changes several widgets in one validated write, so rearranging a column no longer fails on intermediate overlaps
- AI access (MCP) - aura_measure says how each widget type reacts to height, and aura_dashboard says on which row every tab ends
- AI access (MCP) - tab paths and popup names are accepted exactly as the error messages print them
- AI access (MCP) - new multiroom recipe, and an option a widget only reads on another layout is now reported instead of silently ignored

## 0.54.1 (2026-09-05)
- List - the icon size of a row can be set for every display type again, and an icon switch now has a size of its own ([#616](https://github.com/hdering/ioBroker.aura/issues/616))

## 0.54.0 (2026-09-05)
- Mediaplayer - a stop datapoint now works: a stop button appears next to play/pause when one is configured
- Mediaplayer - players found by device detection (Alexa, Sonos, Spotify, Kodi) can be edited through AI access again; their next/previous/shuffle/repeat datapoints were declared as switches and every write was refused
- AI access - widgets can be edited far more reliably: a leftover option no longer blocks every change, a position can be changed one value at a time, every write is read back and reported honestly, the new tool aura_compact clears editor-only overlaps, and height measurement now uses real content (charts, chips, media players, energy balances, carousels) with a row factor measured per list layout
- 🌟 **New feature:** Fill level - adjustable limits: any number of lines on the scale, each from its own datapoint, draggable in the dashboard and written straight back - charge ceiling, discharge floor, priority thresholds ([#613](https://github.com/hdering/ioBroker.aura/issues/613))
- 🌟 **New feature:** Fill level - the sections between two limits carry their own colour and their own icon, and the fill can switch colour as soon as a limit is reached ([#613](https://github.com/hdering/ioBroker.aura/issues/613))
- 🌟 **New feature:** Fill level - new "Balken" layout: a flat bar with rounded ends for a limit that is not a tank ([#613](https://github.com/hdering/ioBroker.aura/issues/613))

## 0.53.5 (2026-09-04)
- AI access (MCP) - below the delete permission, a write that leaves existing widgets out is now refused instead of removing them ([#614](https://github.com/hdering/ioBroker.aura/issues/614))

## 0.53.4 (2026-09-04)
- 🌟 **New feature:** Popups - the background colour can now be set globally, per popup view and per click action; new theme tokens `--popup-bg` / `--popup-border` colour every popup of a layout ([#611](https://github.com/hdering/ioBroker.aura/issues/611))
- AI (MCP) - aura_measure now computes heights for the dashboard's own font scale and widget padding instead of the default ones, and counts a section separator with a heading as the taller row it is; list heights used to come out too small from about four rows on
- Overview - new card explaining that Aura can now be controlled by an AI assistant over MCP, with the setup steps and a link to the documentation; it now sits above the health cards instead of below them, and once MCP is switched on it shrinks to a status line naming the level the assistant runs at, unfoldable back into the full guide
- Overview - the orphaned-datapoint and broken-reference lists show five entries each and move the rest into a "show all" dialog, so a damaged installation no longer stretches the page and pushes everything below it out of sight
- General - the loading screen now reports an unreachable ioBroker server after 8 seconds instead of spinning forever without explanation, and offers a reload button
- AI (MCP) - the endpoint can now be reached through `mcp-remote`, which is what Claude Desktop needs: OAuth discovery probes are answered with a plain 404 instead of the dashboard page, so the bridge no longer dies with `Unexpected token '<'`; a wrong token now reports itself as one instead of failing somewhere inside an OAuth flow, and browser-hosted clients get the CORS preflight they need ([#612](https://github.com/hdering/ioBroker.aura/issues/612))
- Settings - the MCP section now offers two ready-made client blocks side by side: the short HTTP one for Claude Code, and one that runs the same server through mcp-remote for Claude Desktop, which cannot speak HTTP itself ([#612](https://github.com/hdering/ioBroker.aura/issues/612))

## 0.53.3 (2026-09-03)
- MCP server - aura_measure counts the last-change line under a list row (+13.7 px): per affected row for the static list, for every row where the dynamic list switches it on list-wide
- MCP server - the widget schema no longer advertises 45 options a widget never reads: the option reader followed an import into another widget and attributed its options to the wrong type (the static list alone carried 25 of them, among them maxRows, entryDisplay and groupByRoom — all measured as ineffective)

## 0.53.2 (2026-09-03)
- Extended chart - the whole chart follows the theme now: series colours, axis labels, axis and grid lines, the legend and the gauge track. A var(--token) is resolved before it reaches the canvas, so the same colour rule holds for charts as for every other widget (a token the theme does not define is reported by aura_validate). Light themes gain the most — the grid lines were a near-black fixed grey
- Documentation - step-by-step guide for connecting the AI assistant (MCP): enabling the endpoint, generating the token, pasting the client block, and setting up the ioBroker MCP server it needs
- MCP server - aura_validate and aura_measure answer more accurately: aura_validate takes every payload shape the write tools take, a bare widget array included, and no longer reports a write on a read-only row (a state or contact display writes nothing, and a row with writable false is taken at its word); aura_measure charges the second line under a list entry only to the rows that have one (a list of twelve with four second lines was reported 123 px too big) and counts a separator as the shorter row it is

## 0.53.1 (2026-09-02)
- Editor - the "+ Tab" wizard button is gone; tabs are built with the MCP server or from single widgets
- Import dialog - the AI prompt generator is gone; the MCP server produces better widget JSON
- List - editing a list with two rows on the same datapoint no longer leaves stale rows behind
- MCP server - aura_measure sizes a list row by its display, so a list of window contacts is no longer reported as fitting while it scrolls
- MCP server - aura_validate warns about row settings the chosen display never reads (on/off labels on a value row, a state mapping without displayType "states")
- MCP server - the widget schema now spells out inline option shapes, so a contact row can be relabelled through contactAppearance (e.g. "heizt"/"zu" for a heating valve) instead of falling back to a state mapping

## 0.53.0 (2026-09-02)
- General - widget titles keep their descenders (g, p, y) when the font scale is above 100 %
- AI assistant (MCP) - now reads the editor guidelines as the target screen and builds tabs that fit it, instead of guessing the width from existing widgets
- AI assistant (MCP) - list heights are now measured per layout and per option (second line, header), and the answer names what the number leaves out
- AI assistant (MCP) - validation now warns when any control sits on a read-only datapoint: a switch row of a list, the up/stop/down of a shutter, the channels of a lamp - not just the widget datapoint
- AI assistant (MCP) - click actions are documented at last: every kind and its fields, an error for an invented one, and a plain note that no click action writes a datapoint (use chips, a list row, enum or httpRequest for that)
- AI assistant (MCP) - hands over the dashboard theme palette (new aura_theme tool, and the base tokens in aura_dashboard), so generated widgets use var(--accent-green) instead of a hard-coded hex that only fits one theme
- 🌟 **New feature:** Calendar - custom layout now reaches every visible event, not just the next one: each field takes an event number in the cell config, so a whole agenda can be built as one grid row per event ([#608](https://github.com/hdering/ioBroker.aura/issues/608))
- 🌟 **New feature:** Calendar - custom layout gains the end time, the time span (09:00 - 10:30) and a calendar week that only prints where the week changes; the calendar icon is now per event too ([#608](https://github.com/hdering/ioBroker.aura/issues/608))
- Dynamic list and status overview - new "maximum rows" setting: the widget now fits a planned height and shows the rest as a "+N more" line instead of cutting rows off silently
- AI assistant (MCP) - new recipe for one row rule covering a whole list (rowConditions with {{parent}}), and the recipes now use theme colour tokens instead of fixed hex values
- 🌟 **New feature:** Calendar - new "show end time" option: the date of a timed appointment now reads 09:00 - 10:30 in every layout ([#608](https://github.com/hdering/ioBroker.aura/issues/608))
- Calendar - new "always show calendar name" option: the default layout can now name its source even when only one calendar is configured ([#608](https://github.com/hdering/ioBroker.aura/issues/608))
- Editor - the "New widget" dialog is one step now: pick a datapoint or a type and it is added right away; a double click on a tile adds it directly, title, unit and layout stay in the widget editor
- Markers - a marker with a long label no longer disappears under the widget next to it: it hangs over the edge by a few px only, is clamped to its own card with an ellipsis, and is painted above its neighbours

## 0.52.9 (2026-09-02)
- MCP - aura_review no longer suggests folding a KPI row into a list: tiles with their own thresholds, conditions or badges are left out of the tile-row finding
- Custom layout - a matching cell condition now colors the bar of a progress or bar-style slider cell, not just the text on it
- 🌟 **New feature:** Markers - the label text of a widget, section or tab marker now shows datapoint values, e.g. "{0_userdata.0.Pool.MaxRun} min", including operation chains and expressions like free HTML

## 0.52.8 (2026-09-02)
- MCP - the history check now also runs while writing: aura_write_tab, aura_add_widget and aura_update_widget report a chart series on an unrecorded datapoint instead of writing it silently
- MCP - aura_measure no longer reads like a finding when a widget type has no measured height; the reason now says why there is no number instead of demanding a change

## 0.52.7 (2026-09-02)
- MCP - aura_validate and aura_review now report a chart series whose datapoint no history adapter records, plus a typo in a series datapoint
- MCP - aura_review takes a scope (one tab or the whole dashboard) and no longer reports element ids as missing datapoints or a power reading as a meter
- MCP - energy balance entries are checked for history too, a datapoint logged to an uninstalled instance is reported, and aura_dashboard names the available history adapters
- MCP - conditions.elements is now described in the schema (icon/title/value with their fields) instead of being an untyped object

## 0.52.6 (2026-09-01)
- MCP - aura_measure sizes widgets against measured heights, aura_review checks existing tabs for dead datapoints and ineffective options, aura_types fetches shared types once

## 0.52.5 (2026-09-01)
- Chart (advanced) - in "manage datapoints" the mode is picked on its description card (the duplicate button row is gone), and the JSON mode is now called "Categories (JSON)" to tell it apart from a time series with a JSON data source
- Chart (advanced) - a JSON series whose labels are no timestamps no longer fails silently in a time series: the empty chart and the series editor both name the reason, and the editor offers to switch to "Categories (JSON)"

## 0.52.4 (2026-09-01)
- Chart (advanced) - a JSON series now shows the accepted JSON shapes right under its datapoint, unfolded until the payload could be read

## 0.52.3 (2026-09-01)
- Settings - MCP fields are only shown when MCP is enabled, and the token is no longer displayed in clear text ([#610](https://github.com/hdering/ioBroker.aura/issues/610))
- Settings - the MCP token is now stored encrypted; a hand-typed token has to be entered once more after this update ([#610](https://github.com/hdering/ioBroker.aura/issues/610))

## 0.52.2 (2026-09-01)
- 🌟 **New feature:** Calendar - each calendar source can carry its own icon, shown in front of its entries ([#608](https://github.com/hdering/ioBroker.aura/issues/608))
- 🌟 **New feature:** Calendar - optional calendar week, printed at the first entry of every week ([#608](https://github.com/hdering/ioBroker.aura/issues/608))
- 🌟 **New feature:** Calendar - multi-day events can be shown as one entry per day ([#608](https://github.com/hdering/ioBroker.aura/issues/608))

## 0.52.1 (2026-09-01)
- AI assistant (MCP, beta) - two new tools aimed at the same thing: dashboards that use what AURA can do. aura_recipes hands the model finished, valid widgets for the jobs that come up - a room as one list instead of a row of value tiles, a counter as consumption bars, a tile with colour thresholds and conditions, a status overview, a thermostat dial, a whole room tab. aura_review goes the other way and looks over a tab that already exists, naming what would make it better: tile rows that belong in one list, numbers with no good or bad range, a meter shown as its raw reading, a bar chart without an aggregation, a list with no second line - each finding names the widgets and the recipe that fixes it, and stays a suggestion. On top of that the instructions now send the model to a recipe and to an existing tab of the dashboard before it reads the schema, so a generated view no longer comes back as the bare minimum the schema accepts
- Editor - the "AI prompt" dialog now pastes worked examples into the prompt (the same ones the MCP server hands out) and says what a good dashboard looks like, instead of only what is valid JSON. The old wording asked the model to leave options out, which is why generated views came back as bare tiles

## 0.52.0 (2026-09-01)
- 🌟 **New feature:** Sections and tabs can be protected with a PIN - the content only appears once the code was entered, no matter whether the section menu, the tab bar, a widget click action or a bookmarked URL led there. Set per section and per tab in the dashboard editor; a section and a tab inside it sharing the same code ask only once
- Dashboard editor - the section settings popover follows the admin theme again instead of showing up dark, and its marker editor starts collapsed like the tab settings
- 🌟 **New feature:** AI assistant (MCP, beta) - popup views and group children are now first class: every widget command works there too, and a single group tile can be added or changed without rewriting the whole group. New: reorder layouts, sections and tabs, copy or move a widget between tabs and whole tabs, sections, layouts and popup views, reusable widget templates (covered by backups), and a search that finds widgets by datapoint, type or title. Fewer silent failures: parallel edits no longer overwrite each other, an ambiguous widget id or view name is reported instead of guessed, an option written at the wrong level is an error instead of a no-op, deleting a group cleans up its leftover children, and slimmer schema answers keep prompts short

## 0.51.3 (2026-08-31)
- 🌟 **New feature:** Messages - [[dp]] placeholders in a message title or body now read live in the Meldungen widget, the header bell and the admin history, not only on the toast. A message sent by a condition freezes those values when the rule fires, so the archive keeps what the datapoint said at that moment ([#605](https://github.com/hdering/ioBroker.aura/issues/605))
- General - copying a tab, a section or a layout now gives every copied widget (and every group child) a new id, so the widget picker of a click action can tell the copies apart. Dashboards that already hold such twins are repaired on load ([#606](https://github.com/hdering/ioBroker.aura/issues/606))
- 🌟 **New feature:** Carousel - each element can carry its own caption per state, e.g. "Auto" while the datapoint is true and "Manuell" while it is false. Leaving a field empty falls back to the element label ([#603](https://github.com/hdering/ioBroker.aura/issues/603))
- 🌟 **New feature:** Distribution chart and Fill level - a group with a 100 % reference, and a fill level, can now switch to a warning colour once a configurable share is reached. Both cap at full, so an exceeded budget used to look exactly like a met one; the colour now says which it is. The remainder segment keeps its own colour ([#607](https://github.com/hdering/ioBroker.aura/issues/607))
- 🌟 **New feature:** Lists - a row can now be a select field: the dropdown of the select field widget with its full option set - values with text, colour, icon, image or HTML, entries from a JSON datapoint, the current entry as text, icon + text or icon only, and a fixed width. Available in the static and the dynamic list; the value list is shared with the button display, so switching between the two keeps it ([#609](https://github.com/hdering/ioBroker.aura/issues/609))

## 0.51.2 (2026-08-30)
- 🌟 **New feature:** Lists - a condition on a row now reaches every display type and every layout: text size and colour on the switch labels, sensor states, window contacts, sliders, steppers and the date/text fields, and the icon swap/hide in the minimal layout and on a datapoint of the second line ([#601](https://github.com/hdering/ioBroker.aura/issues/601))
- 🌟 **New feature:** Conditions - a condition can now send one message per triggering list row: on a row condition (Datenpunkte verwalten) or on a widget rule watching "one entry" of the list. The message can address the row that triggered with {{dp}} / {{parent}} / {{name}} - e.g. a title of "Motion: [[{{parent}}.NAME]]" ([#605](https://github.com/hdering/ioBroker.aura/issues/605))

## 0.51.1 (2026-08-29)
- Advanced chart - a consumption ("delta") chart no longer runs on past its own data: the time axis used to end half a bucket after the newest reading, leaving an empty strip on the right, and now ends where the data does - so the curve reaches the right edge just as the bars reach the left one ([#598](https://github.com/hdering/ioBroker.aura/issues/598))
- 🌟 **New feature:** Thermostat - new "Rundskala" layout: a 270 dial with a draggable handle, the setpoint in its centre and the +/- buttons in the arc gap; the scale colour is configurable, either fixed or from a colour-threshold scale ([#599](https://github.com/hdering/ioBroker.aura/issues/599))

## 0.51.0 (2026-08-29)
- 🌟 **New feature:** Distribution chart, fill level and gauge - the scale can now come from datapoints instead of fixed numbers: a group takes its 100 % from a datapoint (a prepayment, a budget), the unused part becomes a "Rest" segment and the bar stack direction can be flipped, so the used part sits at the bottom; the gauge min/max datapoints are now offered in the editor at all ([#596](https://github.com/hdering/ioBroker.aura/issues/596))
- Advanced chart - a consumption ("delta") bar series no longer pushes the time axis out past the selected period: the window now opens on the same day/hour boundary the bars sit on, so lines and bars start at the same point instead of the line appearing to begin half a day late ([#598](https://github.com/hdering/ioBroker.aura/issues/598))
- Advanced chart - decimal places and thousands separator moved from the options panel into the "Manage datapoints" dialog, whose tabs now run Mode (with a tip on what each mode is for), Number format, Series, Values - and a single series can override decimals and separator for itself ([#600](https://github.com/hdering/ioBroker.aura/issues/600))
- List / Dynamic list - the row displays caught up with their standalone widgets: the slider brings scale and step, colour, bar look, track size, value / unit / min-max labels, write-on-release and a read-only progress bar; the input field a number range and a multi-line text area; the buttons colour, icon, image or HTML per button, a JSON datapoint as their source and a dropdown for long lists; the shutter a position slider in the row, a feedback datapoint, inverted counting and the slat control; on top of that a value mapping can draw an image per state and compare with an operator, and a window/door contact can show a lock datapoint as a padlock
- List / Dynamic list - the per-datapoint editor now runs Datapoint, Label, Display, Second line, Conditions, Colour thresholds, Behaviour, so the display and its settings sit right below the name
- List / Dynamic list - two display fixes: the dynamic list's "Slider" and "Value" displays now actually render (a slider used to be drawn only when the datapoint name looked like a dimmer), and a switch entry in the card layout now fills its cell with the labelled button instead of keeping the compact toggle
- Dynamic list - the display of the datapoints (switch, slider, value mapping ...) can now be set once for the whole list in the datapoint dialog, including that display's own settings, while a single datapoint can still override it; decimals, thousands separator and the colour scale can now also be set per row instead of only list-wide
- 🌟 **New feature:** Conditions - a rule can now set the text size as well: per element (title / value) in the widget conditions, and in the row rules of both lists, their second line and the custom-layout cells; the field sits above the text colour and empty keeps the configured size
- Slider - the track thickness set in the editor is now applied (the field was written but never read)
- Editor - dialogs no longer open partly off screen after a switch to a smaller resolution: the remembered size is capped to the current window (and kept for the bigger screen), and a dialog can no longer be dragged out of reach

## 0.50.10 (2026-08-28)
- 🌟 **New feature:** Advanced chart - a timeseries chart can now mix history series with JSON datapoint series on one time axis, e.g. measured values plus a solar forecast ([#595](https://github.com/hdering/ioBroker.aura/issues/595))
- 🌟 **New feature:** Advanced chart - mode and series moved into the "Manage datapoints" dialog: series list on the left, the selected series in full detail on the right, global settings stay in the options panel
- 🌟 **New feature:** Advanced chart - switching the mode no longer overwrites the series: a chart with a JSON series kept its data source after a look into another mode and back
- Advanced chart - the value-label default and the stack percentage moved into the "Manage datapoints" dialog (tab "Values"), next to the series they apply to

## 0.50.9 (2026-08-28)
- Advanced chart - leaving the day navigation for a rolling range (7/30 days) no longer keeps the chart framed on that single day ([#594](https://github.com/hdering/ioBroker.aura/issues/594))

## 0.50.8 (2026-08-27)
- 🌟 **New feature:** Dynamic list - one icon for all rows (icon, size and colour), set in the new "Icon" tab of the datapoint dialog; a per-datapoint icon and conditions still override it
- Color picker - dragging a colour no longer freezes the UI: the value now reaches the config at most every 120 ms, with the final one always applied

## 0.50.7 (2026-08-27)
- 🌟 **New feature:** Image - datapoints holding raw SVG markup are now displayed, e.g. the guest WLAN QR code of fb-checkpresence ([#592](https://github.com/hdering/ioBroker.aura/issues/592))
- Image - optional background colour behind the picture, keeps transparent SVGs such as QR codes readable on dark themes ([#592](https://github.com/hdering/ioBroker.aura/issues/592))
- 🌟 **New feature:** Mediaplayer - device detection now recognises any adapter that follows the ioBroker media roles (yamaha, denon, volumio, ...), including its volume range, mute and input ([#593](https://github.com/hdering/ioBroker.aura/issues/593))
- Mediaplayer - play/pause button now reads playback states that are a numbered enum, e.g. a Yamaha receiver reporting 0 = Play ([#593](https://github.com/hdering/ioBroker.aura/issues/593))
- Static and dynamic list - the Switch display now offers the same options as the Switch widget: own write values per state (e.g. 0/255, ON/OFF), a separate status datapoint for devices that split command and feedback, condition-based on/off evaluation and an icon or image instead of the slide toggle ([#591](https://github.com/hdering/ioBroker.aura/issues/591))
- 🌟 **New feature:** Dynamic list - the Switch display now also works for string and enum datapoints and gained the switch style, on/off icons, icon size and confirmation prompt the static list already had ([#591](https://github.com/hdering/ioBroker.aura/issues/591))
- Charts, lists and value display - new "show as negative" option in the value conversion, for figures that are logged as positive but belong below the zero line, such as grid feed-in or battery charging ([#594](https://github.com/hdering/ioBroker.aura/issues/594))
- Advanced chart - consumption bars (delta aggregation) came out as a row of zeros when a negative display factor was set; the counter is now differenced before the sign is applied ([#594](https://github.com/hdering/ioBroker.aura/issues/594))
- Advanced chart - the day navigation gained a date field, so a day can be picked directly instead of stepping there one day at a time ([#594](https://github.com/hdering/ioBroker.aura/issues/594))
- Advanced chart - a bar axis now always includes zero, so bar lengths stay proportional to their values and a series drawn downwards keeps its zero line; pure line charts still fit their own range, and an explicit axis minimum still wins ([#594](https://github.com/hdering/ioBroker.aura/issues/594))
- Advanced chart - horizontal grid lines were missing when every series was assigned to the right y axis ([#594](https://github.com/hdering/ioBroker.aura/issues/594))

## 0.50.6 (2026-08-26)
Release v0.50.6

## 0.50.5 (2026-08-26)
- 🌟 **New feature:** Status overview - rotary handle contacts (HmIP-SRH, HM-Sec-RHS) are now recognised and reported as tilted or open, and the widget shows that data is still loading instead of reporting all-clear before the datapoints are in

## 0.50.4 (2026-08-26)
- Calendar - entries are no longer cut off on the left edge, keep the same spacing left and right, and follow the configured widget padding; the highlight bar of important events is visible again ([#590](https://github.com/hdering/ioBroker.aura/issues/590))
- 🌟 **New feature:** Lists - row conditions can now change the icon size, per datapoint and list-wide, in the static and the dynamic list ([#572](https://github.com/hdering/ioBroker.aura/issues/572))
- 🌟 **New feature:** List - the icon size of a row can now be set per datapoint, not only for the switch display ([#572](https://github.com/hdering/ioBroker.aura/issues/572))

## 0.50.3 (2026-08-25)
- 🌟 **New feature:** Frontend design - tab bar and area menu elements can now be reordered with up/down arrows

## 0.50.2 (2026-08-25)
- 🌟 **New feature:** The installed adapter version is now published as `aura.0.info.version`, so it can be shown anywhere in the frontend

## 0.50.1 (2026-08-25)
- 🌟 **New feature:** Chart (advanced) - values at the data points can be switched per series, and thinned out to every n-th value ([#584](https://github.com/hdering/ioBroker.aura/issues/584))

## 0.50.0 (2026-08-25)
- 🌟 **New feature:** Selection field - entries can now be read from a datapoint holding JSON instead of the manual list ([#577](https://github.com/hdering/ioBroker.aura/issues/577))
- 🌟 **New feature:** Conditions - rules can now override a widget's title, icon, icon size and value text, plus border width, corner radius and opacity ([#96](https://github.com/hdering/ioBroker.aura/issues/96))
- 🌟 **New feature:** Lists - conditions per row: colour, icon, text and visibility of name, value and icon; clause datapoints may use {{parent}} and are resolved per row ([#572](https://github.com/hdering/ioBroker.aura/issues/572))
- 🌟 **New feature:** Dynamic list - rows can now show an icon in front of the name, set per datapoint together with its size ([#572](https://github.com/hdering/ioBroker.aura/issues/572))
- 🌟 **New feature:** Lists - second line: value-to-text table (true becomes ONLINE) and its own conditions per datapoint ([#572](https://github.com/hdering/ioBroker.aura/issues/572))
- 🌟 **New feature:** Lists - a custom filter can now read the row name and exclude with "does not contain", which the search field cannot do ([#572](https://github.com/hdering/ioBroker.aura/issues/572))
- 🌟 **New feature:** Lists - sorting is now a dialog with a chain of criteria: row name, value or a datapoint of the second line, compared as number, text, active first or an order you type out; rows without a value stay at the end ([#572](https://github.com/hdering/ioBroker.aura/issues/572))
- 🌟 **New feature:** Universal - conditions are now offered for title, unit, text, field, icon, image and button cells as well
- 🌟 **New feature:** Conditions - the widget level gained bold/italic and the element level gained pulse/blink, so both offer the same set
- 🌟 **New feature:** Conditions - the rule dialog now puts the card style and the element blocks side by side instead of stacking them full width
- 🌟 **New feature:** Conditions - hiding the title now works in a custom layout too
- 🌟 **New feature:** HTML and value widgets - bindings now work with umlauts and other non-ASCII letters in datapoint ids ([#578](https://github.com/hdering/ioBroker.aura/issues/578))
- 🌟 **New feature:** Conditions - a rule now configures a widget's title, icon and value each in one place: visibility, text or icon, colour and weight; unset colour fields show an empty swatch and every field previews what the widget shows today
- 🌟 **New feature:** Conditions - a new effect pulses a ring around the frame instead of dimming the whole card, in a colour of its own, and border width, corner radius and opacity are picked from a list ([#96](https://github.com/hdering/ioBroker.aura/issues/96))
- 🌟 **New feature:** Conditions - the rule dialog for list rows, second-line datapoints and custom-layout cells now has the same two-column layout as the widget rules, and its visibility switch offers unchanged/adjust/hide
- 🌟 **New feature:** Lists - the settings sections (display, values & colours, statistics, ...) now start collapsed

## 0.49.2 (2026-08-24)
- 🌟 **New feature:** Chart (advanced) - new option to switch off the chart animation ([#574](https://github.com/hdering/ioBroker.aura/issues/574))

## 0.49.1 (2026-08-24)
- Static & dynamic list - title alignment (left/centre/right) now actually moves the header title ([#575](https://github.com/hdering/ioBroker.aura/issues/575))
- Dynamic list - the frontend filter chip can be hidden, like the static list already could ([#575](https://github.com/hdering/ioBroker.aura/issues/575))

## 0.49.0 (2026-08-24)
- 🌟 **New feature:** Dynamic list - the custom category filter now names the category in the closed field ("Floors: Upper floor, Attic"), so identically named entries from different categories stay distinguishable ([#568](https://github.com/hdering/ioBroker.aura/issues/568))
- Frontend design - a theme picked for a whole layout is now applied in the frontend; before that only per-section overrides had any effect ([#573](https://github.com/hdering/ioBroker.aura/issues/573))
- Frontend design - the header light/dark button and the themeMode.frontend datapoint now switch the *mode* only: a design that already matches the requested brightness is kept, and the configured design is no longer overwritten for good ([#573](https://github.com/hdering/ioBroker.aura/issues/573))
- Frontend design - the theme presets are greyed out with a hint while "theme follows browser" is on, and the admin says when a light/dark mode datapoint replaces the picked design ([#573](https://github.com/hdering/ioBroker.aura/issues/573))
- Status overview - the "All clear" message is now shown in the card and minimal layouts too; before that they stayed empty when nothing needed attention, and it can now be switched off entirely
- 🌟 **New feature:** Calendar - new option "adjust height to content": the widget grows with its entries instead of filling a fixed cell height, like the status overview
- 🌟 **New feature:** HTML and value widget - placeholders can now calculate: vis-style operation chains {id;round(1)}, named variables {a:id1;b:id2;a * b} and inline {{ ... }} expressions with Math functions, comparisons and filters ([#571](https://github.com/hdering/ioBroker.aura/issues/571))
- 🌟 **New feature:** HTML and value widget - the .ts / .lc suffixes render a datapoint's update and last-change timestamp, e.g. {id.lc;date(HH:mm)} ([#571](https://github.com/hdering/ioBroker.aura/issues/571))

## 0.48.4 (2026-08-22)
- Chart (advanced) - consumption/yield bars are now labelled by their own period on the time axis; a yearly bar no longer shows stray day numbers left and right of the year, and the tooltip names the period instead of the second it starts at ([#570](https://github.com/hdering/ioBroker.aura/issues/570))
- 🌟 **New feature:** Switch widget and custom layout - a switch can take its state from a separate status datapoint, so devices that split command and status (e.g. MQTT/Tasmota plugs with cmnd/stat) show the real state and label while switching still writes to the command datapoint; the switch widget (all layouts) and the switch, status text and status icon cells now also recognise the string "on", stop reading "OFF"/"false"/"0" as on, and can compare the state against any value ([#567](https://github.com/hdering/ioBroker.aura/issues/567))

## 0.48.3 (2026-08-22)
- 🌟 **New feature:** Custom layout - switch cells in button mode can now carry separate captions, background and text colours for ON / true / 1 and OFF / false / 0
- 🌟 **New feature:** Dynamic list - the datapoint search can now filter by custom enum categories (e.g. enum.floors); floors that hold rooms resolve down to the datapoints of those rooms, and a category that carries its members directly can be picked as a whole ([#568](https://github.com/hdering/ioBroker.aura/issues/568))
- 🌟 **New feature:** Advanced chart - new "Show percentage share of the stack" option labels each stacked value with its share of the stack total, alone or in brackets behind the value, and adds it to the tooltip ([#569](https://github.com/hdering/ioBroker.aura/issues/569))
- 🌟 **New feature:** HTML - the HTML code can now contain live datapoint placeholders: {any.dp.id} for any state, {dp} for the widget's own value datapoint, both with an optional JSON path ({dp}#battery.soc); placeholders are also filled in HTML that comes from a datapoint

## 0.48.2 (2026-08-21)
- 🌟 **New feature:** List and dynamic list - a row can now be a date picker: the new display type offers the same options as the Date picker widget (native pickers or a token pattern, time only, output format) and writes the picked value to the row's datapoint ([#566](https://github.com/hdering/ioBroker.aura/issues/566))
- Popups - the built-in popup views (dimmer, thermostat, switch, shutter, media player) are no longer set up in new installations; existing setups keep theirs unchanged, and Admin -> Popups can now remove the ones nothing uses
- Popups - a widget type default set to "no view" now stays that way after a reload instead of falling back to the built-in popup

## 0.48.1 (2026-08-20)
- Theme - reloading no longer flashes the previous theme before the datapoint-driven dark/light mode is applied

## 0.48.0 (2026-08-20)
- Chart (advanced) - y-axis bounds from a JSON datapoint are now found when the payload is wrapped in an array, min/max written the wrong way round are swapped, and the editor shows the accepted JSON shapes plus the paths that hold an array ([#550](https://github.com/hdering/ioBroker.aura/issues/550))
- Chart (Distribution) - the stacked bar now fills its full height with small readings too; totals below 1 (e.g. 0.01 + 0.04 + 0.02 kWh) used to shrink the bar to a sliver and clip the segment percentages ([#560](https://github.com/hdering/ioBroker.aura/issues/560))
- Chart (Distribution) - new "consumption/yield (increase)" aggregation for counters: it sums the increase over the period, so day counters that reset to 0 at midnight (sourceanalytix currentDay, PV day yield) add up instead of turning negative under "difference" ([#561](https://github.com/hdering/ioBroker.aura/issues/561))
- Chart (advanced) - the "consumption/yield (increase)" aggregation showed far too low values for the year and total ranges: a day counter's midnight reset was mistaken for a stray reading, which dropped every day that reached the previous day's level, and ranges over roughly four months were fetched too coarsely to see the daily resets at all ([#562](https://github.com/hdering/ioBroker.aura/issues/562))
- 🌟 **New feature:** Map - a quick-access chip can now be filled with its colour instead of showing it as a thin border only, switchable per chip ([#563](https://github.com/hdering/ioBroker.aura/issues/563))
- Popups - popups no longer disappear or fall back to a weeks-old state: loading the built-in popups marked the browser as having unsaved changes, so that browser stopped pulling the current popup configuration and pushed its own outdated copy back over it on the next admin visit
- Popups - a built-in popup you edited yourself is no longer reset to the shipped version when an update ships a new revision of it; use "Reset" in Admin - Popups to pull the new version on purpose
- Popups - editing a timer or syncing a dynamic list in the frontend no longer writes that browser's theme, group and popup configuration back to ioBroker along with the dashboard
- 🌟 **New feature:** Map - the map type can now be switched in the running frontend: optional chips over the map, placed in any corner, offering all or only the selected types ([#564](https://github.com/hdering/ioBroker.aura/issues/564))
- Settings - the automatic backups no longer fill up with one entry per editor visit: opening the editor rewrote the group and preset data every time, so the older backups worth restoring were pushed out of the list
- Groups and widget presets changed on another device now reach an already open editor again instead of being ignored until the next save
- 🌟 **New feature:** Settings - the number of automatic backups to keep now goes up to 100 (was 20) and defaults to 20 instead of 5, so a config problem noticed days later can still be rolled back

## 0.47.14 (2026-08-19)
- Mirror - every widget type can be mirrored now; the menu widget reported an unknown type
- Menu - a mirrored menu shows the layout being edited instead of the first one
- Advanced chart - stacked areas are now filled with the colour you picked instead of a paler mix with the background ([#557](https://github.com/hdering/ioBroker.aura/issues/557))
- 🌟 **New feature:** Advanced chart - new "Area opacity" option per series sets the fill strength of its area ([#557](https://github.com/hdering/ioBroker.aura/issues/557))
- 🌟 **New feature:** Chart & Climate - new "Horizontal grid lines" option draws helper lines at the y values, like in the advanced chart ([#558](https://github.com/hdering/ioBroker.aura/issues/558))
- List - the "+/-" display now colours its value with the configured colour scale ([#559](https://github.com/hdering/ioBroker.aura/issues/559))
- Value, Dimmer, Shutter, Thermostat & List - colour scales no longer depend on the order the thresholds were entered in ([#559](https://github.com/hdering/ioBroker.aura/issues/559))
- List - the global colour scale now sits in "Werte & Farben" next to the other list-wide colours ([#559](https://github.com/hdering/ioBroker.aura/issues/559))

## 0.47.13 (2026-08-18)
Release v0.47.13

## 0.47.12 (2026-08-18)
- 🌟 **New feature:** Advanced chart - the JSON datapoint may carry a min/max block that scales the Y axis ([#550](https://github.com/hdering/ioBroker.aura/issues/550))
- Advanced chart - Y axis min and max can be read from datapoints, in every mode ([#550](https://github.com/hdering/ioBroker.aura/issues/550))

## 0.47.11 (2026-08-18)
- Chart (advanced) - the current value can be taken from the first instead of the last data point, and shown on the left or the right ([#549](https://github.com/hdering/ioBroker.aura/issues/549))

## 0.47.10 (2026-08-18)
- Advanced chart - the consumption aggregation now also handles counters that reset every day, e.g. a PV day yield ([#545](https://github.com/hdering/ioBroker.aura/issues/545))

## 0.47.9 (2026-08-18)
- Chart (advanced) - axis labels and the gauge readout now follow the configured decimal places ([#548](https://github.com/hdering/ioBroker.aura/issues/548))

## 0.47.8 (2026-08-18)
- Date picker - custom patterns without a native field (e.g. `yyyy`, `dd.MM`) now open a picker list of their own instead of only accepting typed input
- 🌟 **New feature:** Shutter - slat tilt for venetian blinds and external blinds: its own datapoint with value range and inversion, a vertical regulator beside the blind graphic (left or right), step buttons or a popover in the flat layouts, and an option for whether the slats already follow the regulator while dragging ([#547](https://github.com/hdering/ioBroker.aura/issues/547))
- 🌟 **New feature:** Messages - unanswered messages now survive a page reload: per severity (errors by default) they reappear until someone confirms or closes them on any device

## 0.47.7 (2026-08-17)
- Messages - editing the presentation defaults under Admin -> Messages now activates the Save button instead of writing every keystroke straight to the instance; Undo restores the stored values
- 🌟 **New feature:** Messages - the send time can now be shown on the message card: pick the default under Admin -> Messages (clock, or date plus clock), and override it per message with `showTime` / `timeFormat`

## 0.47.6 (2026-08-17)
- 🌟 **New feature:** Advanced chart - stacked areas are drawn without an outline, so a series sitting at 0 no longer looks like a line; the outline can be switched back on per series, and line width can now be set to 0 ([#541](https://github.com/hdering/ioBroker.aura/issues/541))
- 🌟 **New feature:** Advanced chart - the right Y axis can be left unlabelled while still scaling its series, and the axis labels now take exactly the width they need instead of a fixed strip, so short labels no longer leave an empty band and long ones are no longer cut off ([#541](https://github.com/hdering/ioBroker.aura/issues/541))
- Date picker - a "HH:mm" field can now be picked in every browser: it always shows a button, and where the browser has no time picker of its own (Firefox) an hour/minute list opens instead of nothing; applies to the widget, custom layout cells and the timer event editor ([#544](https://github.com/hdering/ioBroker.aura/issues/544))

## 0.47.5 (2026-08-16)
- 🌟 **New feature:** Advanced chart - new option to show the values at the data points, now available in the JSON and timeseries modes as well ([#543](https://github.com/hdering/ioBroker.aura/issues/543))

## 0.47.4 (2026-08-16)
- 🌟 **New feature:** Status overview - new "text alignment" setting (left / centered / right) for rows, cards and the Minimal layout's pills
- 🌟 **New feature:** Chart (simple and advanced) - display-only value conversion, set with the fx button next to the datapoint field: presets like W to kW or Wh to kWh, or a custom factor and offset. The simple chart converts curve, current value, average and axis; the advanced one converts per series and fills in the unit of the axis the series belongs to. The datapoint and its history stay untouched ([#540](https://github.com/hdering/ioBroker.aura/issues/540))
- 🌟 **New feature:** Chart (advanced) - new "stack" switch per series: stacked series add up instead of overlapping, e.g. battery discharge plus grid draw as bands that together make up the house consumption. Left and right y axis stack separately, a stacked axis starts at zero, and the tooltip adds a total line next to the individual values ([#541](https://github.com/hdering/ioBroker.aura/issues/541))
- 🌟 **New feature:** Gauge - the value no longer sits under the needle hub, its font size is configurable, and it can be shown as a badge below the arc instead of (or next to) the big number - with its own label, like pointers 2 and 3. Each of the three pointers can now optionally take the colour of the zone its own value falls into ([#539](https://github.com/hdering/ioBroker.aura/issues/539))

## 0.47.3 (2026-08-15)
- 🌟 **New feature:** Messages - can now be sent with sendTo('aura.0','notify',{...}) as well; the call answers with the assigned id, and notifyAck / notifyDismiss confirm or close a message from a script ([#429](https://github.com/hdering/ioBroker.aura/issues/429))
- 🌟 **New feature:** Settings - Admin -> Messages now shows ready-to-copy setState and sendTo lines for the message you just built, plus a reference of every message datapoint ([#429](https://github.com/hdering/ioBroker.aura/issues/429))

## 0.47.2 (2026-08-15)
- Messages - height now sets the card height instead of only capping it, and content taller than the card scrolls rather than being cut off

## 0.47.1 (2026-08-15)
- 🌟 **New feature:** Messages - title and text now render HTML, so a notice can carry a table, a list or emphasis; scripts and event handlers are stripped
- 🌟 **New feature:** Messages - new look options: accent bar, fully filled card, outline or no accent, plus custom colours and text alignment

## 0.47.0 (2026-08-14)
- 🌟 **New feature:** Messages - scripts can raise info, warning and error notices in the dashboard by writing to aura.0.messages.send; they show as toasts in one of nine screen positions, with an optional countdown, forced confirmation, action buttons and a shared history ([#429](https://github.com/hdering/ioBroker.aura/issues/429))
- 🌟 **New feature:** Messages widget - lists the message history with severity, time-range and unread filters; a click opens the full message
- 🌟 **New feature:** Settings - new Admin -> Messages page builds the message JSON from a form, sends a test message and manages the history
- 🌟 **New feature:** Settings - optional message bell in the header showing the number of unconfirmed messages
- 🌟 **New feature:** Conditions - new effect "send a message", so a widget rule can raise a notice without a script
- 🌟 **New feature:** Messages - the Test senden button on the Admin page now shows the message right there instead of only on the dashboard

## 0.46.0 (2026-08-14)
- 🌟 **New feature:** List and dynamic list - name pattern can now read the row label from another datapoint, e.g. `[[{{parent}}.DeviceName]]` ([#524](https://github.com/hdering/ioBroker.aura/issues/524))
- 🌟 **New feature:** List - separators can be added like a datapoint and dragged into place, splitting the list into sections; optional heading with position, font size, colour and rule on/off. Sorting then applies within a section ([#524](https://github.com/hdering/ioBroker.aura/issues/524))

## 0.45.0 (2026-08-14)
- 🌟 **New feature:** Chart (advanced) - new "1 year" and "total" time ranges, selectable in the config and in the frontend range switcher ([#536](https://github.com/hdering/ioBroker.aura/issues/536))
- 🌟 **New feature:** Chart (advanced) - "total" charts everything the history adapter holds; the window start is detected per series instead of being configured ([#536](https://github.com/hdering/ioBroker.aura/issues/536))
- 🌟 **New feature:** Chart (advanced) - consumption series accept time unit "Automatic", deriving hour/day/month/year buckets from the active time range, plus a new "Per year" unit ([#536](https://github.com/hdering/ioBroker.aura/issues/536))
- 🌟 **New feature:** Chart (advanced) - time ranges beyond two months no longer lose data points to the query row limit
- 🌟 **New feature:** Conditions - new "Reload widget" effect: embedded content (iframe, camera, image) reloads when the rule fires, including widgets inside an open popup ([#537](https://github.com/hdering/ioBroker.aura/issues/537))
- 🌟 **New feature:** Conditions - new "Has changed" operator matching any new value of a datapoint, so a widget can reload whenever its data source moves ([#537](https://github.com/hdering/ioBroker.aura/issues/537))
- 🌟 **New feature:** Shutter - optional "actual position" datapoint for actuators whose real position lives on a read-only DP (e.g. HmIP-BROLL channel 3) while commands keep going to the controllable one; auto-detect fills it ([#538](https://github.com/hdering/ioBroker.aura/issues/538))

## 0.44.3 (2026-08-13)
- 🌟 **New feature:** Camera - info rows and grid tiles can now switch a datapoint too: a toggle (with optional custom on/off values) or a push button writing a fixed value, both with an optional icon and confirmation prompt ([#535](https://github.com/hdering/ioBroker.aura/issues/535))

## 0.44.2 (2026-08-12)
- fix(status-overview): show full device name in card and minimal layouts

## 0.44.1 (2026-08-12)
- 🌟 **New feature:** Popups - transparency and backdrop dim are now configurable, globally under Popups and per popup view or click action ([#534](https://github.com/hdering/ioBroker.aura/issues/534))
- 🌟 **New feature:** Room climate - optional air pressure datapoint, shown next to the humidity with its own icon, unit and decimals ([#531](https://github.com/hdering/ioBroker.aura/issues/531))

## 0.44.0 (2026-08-12)
- 🌟 **New feature:** The name of every widget, and the popup heading, resolve [[dp.id]] to that datapoint's live value, e.g. "Living room [[0_userdata.0.Temp]] °C"
- Popup heading now also resolves the {{dp}} / {{parent}} / {{name}} placeholders - for a list row against the clicked row, so one heading serves every row
- 🌟 **New feature:** Dynamic list - second line with additional datapoints, either per entry or as one template for every row via {{parent}} / {{dp}} / {{name}} placeholders, e.g. {{parent}}.BATTERY
- 🌟 **New feature:** Dynamic list - template rows whose datapoint a device does not have are left out instead of showing a dash
- 🌟 **New feature:** List and dynamic list - own display filters instead of just "only active / only inactive": rules with operator and value on the main datapoint, on the extra datapoints of the second line or on both, combined with AND/OR and offered by name in the filter menu
- 🌟 **New feature:** List and dynamic list - the filter value can be picked from the values the configured datapoints currently hold, and the editor shows live how many entries a filter matches
- 🌟 **New feature:** List and dynamic list - free-text search in the filter menu, matching the row name, the datapoint id and every value of a row

## 0.43.3 (2026-08-11)
- 🌟 **New feature:** Custom layout - column widths can now be set to "auto" (as wide as the content) instead of a ratio, so icon/title columns stay in place when the widget is rendered full-width on mobile
- Static and dynamic list - display-only value conversion (presets such as Wh to kWh, or a custom factor/offset) and time/date formatting, configurable per datapoint or list-wide, just like the value widget
- Static list, dynamic list and status overview - "row click" now defaults to "off": rows stay inert until a popup or navigation action is picked
- Manage datapoints - the datapoint id of the selected entry is shown in the same roomy field the value widget uses, instead of a cramped one-line strip; in the dynamic list the full path now wraps instead of being cut off
- 🌟 **New feature:** Static list - every row can show additional datapoints in a second line, each placed left, centre or right with its own label, icon, unit, decimals, font size and colour; datapoints of the same device are offered as a dropdown

## 0.43.2 (2026-08-11)
- 🌟 **New feature:** Lists - the row popup title can now be set per datapoint (and its title bar hidden), overriding the list-wide setting ([#524](https://github.com/hdering/ioBroker.aura/issues/524))
- 🌟 **New feature:** Lists - new "Eingabefeld" display type per datapoint, with the same options as the Eingabefeld widget (placeholder, field width, text/number, live or confirmed submit, send button, clear after send, confirmation, text alignment, read-only) ([#524](https://github.com/hdering/ioBroker.aura/issues/524))

## 0.43.1 (2026-08-11)
- iFrame/Camera - embedded pages no longer show a permanent scrollbar on desktop when interaction is set to "click action only" ([#529](https://github.com/hdering/ioBroker.aura/issues/529))
- Camera - HTML streams now offer the same interaction setting as the iFrame widget (click action / operable content) ([#529](https://github.com/hdering/ioBroker.aura/issues/529))
- Connected devices - devices that never finished registering (missing navigate and popup datapoints) now complete their object tree automatically on the next connect ([#532](https://github.com/hdering/ioBroker.aura/issues/532))
- Connected devices - "last seen" is now refreshed on every connect instead of only at first registration ([#532](https://github.com/hdering/ioBroker.aura/issues/532))
- List / Dynamic list / Status overview - a row click now opens the datapoints of the clicked device by default (same branch, relevant datapoints only); the previous role-based popup is still available as "Automatisch" ([#524](https://github.com/hdering/ioBroker.aura/issues/524))

## 0.43.0 (2026-08-10)
- 🌟 **New feature:** Lists and status overview - clicking a row now opens a detail popup for that datapoint: picked automatically from the datapoint's role, or configured per row (widget popup, jump to another tab, all datapoints of the device). Datapoints moved into a dedicated resizable dialog with the entry list next to a sectioned per-entry editor, the options panel is grouped into collapsible sections, and the datapoint search of the dynamic list now finds alias.0.* datapoints ([#524](https://github.com/hdering/ioBroker.aura/issues/524))

## 0.42.7 (2026-08-08)
- Camera - embedded streams (go2rtc and friends) reload when the device wakes from display standby instead of stopping on a play button; new "Reload after standby" option, on by default ([#526](https://github.com/hdering/ioBroker.aura/issues/526))
- iFrame - new "Reload after standby" option reloads embedded videos and streams after display standby, overriding "Keep alive" ([#526](https://github.com/hdering/ioBroker.aura/issues/526))

## 0.42.6 (2026-08-08)
- Popups now show current datapoint values on every open - previously a popup reopened with the values it had shown the last time, until the datapoint changed again ([#528](https://github.com/hdering/ioBroker.aura/issues/528))
- Widgets no longer stay on their placeholder when a value arrives from the load-time prefetch just after they appear ([#528](https://github.com/hdering/ioBroker.aura/issues/528))

## 0.42.5 (2026-08-08)
- iFrame - click action stays reachable while the embedded page is operable: a small action button is shown over the widget, and "Allow interaction" became a three-way "Interaction" setting ([#527](https://github.com/hdering/ioBroker.aura/issues/527))
- General - HTML, eCharts preset and camera widgets with an embedded page now offer the same action button for their click action ([#527](https://github.com/hdering/ioBroker.aura/issues/527))

## 0.42.4 (2026-08-08)
- A notice now explains when the browser has put the dashboard tab to sleep, including how to exclude the page from tab sleeping in Edge and Chrome ([#528](https://github.com/hdering/ioBroker.aura/issues/528))

## 0.42.3 (2026-08-08)
- Datapoints no longer stay stale after the browser tab was inactive for a long time - the dashboard now revalidates all values on reconnect and checks the connection when the tab becomes visible again ([#528](https://github.com/hdering/ioBroker.aura/issues/528))

## 0.42.2 (2026-08-07)
- 🌟 **New feature:** Status overview - room and the "open since ..." duration can each be hidden
- 🌟 **New feature:** Input field - new command mode: the field clears itself after sending, no longer mirrors the datapoint value across devices, and only sends on Enter / Send button ([#525](https://github.com/hdering/ioBroker.aura/issues/525))

## 0.42.1 (2026-08-07)
- Popups - datapoint triggers now offer popup actions only; picking a navigation action left an unusable overlay on screen ([#523](https://github.com/hdering/ioBroker.aura/issues/523))

## 0.42.0 (2026-08-05)
- 🌟 **New feature:** Popups - open a popup from a datapoint condition, with optional auto-reset of the trigger ([#523](https://github.com/hdering/ioBroker.aura/issues/523))
- 🌟 **New feature:** Popups - scripts can open a popup view via aura.0.popup.open or per client ([#523](https://github.com/hdering/ioBroker.aura/issues/523))

## 0.41.2 (2026-08-05)
- fix(lint): resolve remaining eslint warnings
- fix(ui): wrap German typographic quotes in JSX expressions

## 0.41.1 (2026-08-05)
- Editor - the "Sections:" label now links to Layout settings and opens the current layout expanded

## 0.41.0 (2026-08-05)
- Section menu - datapoint elements now show their value right away when the menu is opened (mobile hamburger no longer stuck on a placeholder)
- Status overview - no more stray horizontal scrollbar when there is enough space
- 🌟 **New feature:** Status overview, static list and dynamic list - new name pattern with name filter: reshape the placeholder texts with plain-language rules (remove/replace text, keep a segment, first/last words, upper/lower case) or regex, with one-click templates and a live preview of real datapoints; the filter dialog can be moved and resized ([#524](https://github.com/hdering/ioBroker.aura/issues/524))

## 0.40.0 (2026-08-03)
- 🌟 **New feature:** Conditions and badges - an empty datapoint field now falls back to the widget's main datapoint and replaces the separate "main DP" source, new "is active" / "is inactive" operators test a datapoint for > 0, true or non-empty, and a badge's visibility is now configured in one place through conditions
- 🌟 **New feature:** Conditions and badges - list and dynamic list widgets can match any/all/no list entry or use the entry count, active count, sum, average, min or max

## 0.39.5 (2026-08-03)
- 🌟 **New feature:** Panels - each widget now gets its own slide selector datapoint under aura.<n>.panels, so buttons, scripts or a select widget can jump straight to a slide; the slide names are published as common.states, swiping writes the value back, and a custom datapoint can be used instead ([#504](https://github.com/hdering/ioBroker.aura/issues/504))

## 0.39.4 (2026-08-02)
- 🌟 **New feature:** Date picker - output format and input now accept a custom pattern; the input pattern picks the matching field, so MM.yyyy shows a month picker ([#518](https://github.com/hdering/ioBroker.aura/issues/518))

## 0.39.3 (2026-08-02)
- 🌟 **New feature:** Widget management now lists the widgets of all layouts and sections instead of only the active one, with a layout filter and layout/section shown per widget
- 🌟 **New feature:** Chart (advanced) - new "Consumption (difference)" aggregation for ever-rising meters (electricity, water, gas): plots consumption per hour, day, week or month instead of the meter reading, with counter resets clamped to zero ([#521](https://github.com/hdering/ioBroker.aura/issues/521))

## 0.39.2 (2026-08-02)
- 🌟 **New feature:** Settings - popup views and widget type defaults are now sorted alphabetically, with a search box and a sort selector (alphabetical, newest first, oldest first) ([#520](https://github.com/hdering/ioBroker.aura/issues/520))

## 0.39.1 (2026-08-02)
- 🌟 **New feature:** Frontend Design - new "Values & Formatting" tab (global scope) holding the global decimals and DP name cleanup settings, which moved here from Settings
- 🌟 **New feature:** Values - new thousands separator for numeric values (off, 1.234,5, 1,234.5, 1 234,5, 1'234.5) with a matching decimal separator; set globally and overridable per widget, cell and list entry
- 🌟 **New feature:** Widget options - unit, decimals and thousands separator now sit together in one row

## 0.39.0 (2026-08-01)
- 🌟 **New feature:** Timestamp datapoints can be shown as time, date or both - in the value display, in custom-layout dp cells and per entry of the static and dynamic list

## 0.38.12 (2026-08-01)
- Image - datapoint values holding an adapter asset path (e.g. /adapter/pirate-weather/icons/...) now render instead of staying blank; same path handling in universal widget cells, JSON table image columns, image popups, state images, switch/window contact images, camera and HTML img tags
- Every image field now lists the accepted path formats (URL, adapter path, ioBroker file, local file, base64) - see the new "Bildpfade" doc page

## 0.38.11 (2026-08-01)
- 🌟 **New feature:** Clock - optional source datapoint: formats a time value from a datapoint (ISO timestamp, HH:mm or Unix time) instead of the current time, with a new REL token for relative output ("in 3 h 12 min")
- evcc - grid power is read again with evcc adapter 0.2.9+ (renamed states status.Grid.Power); optional custom grid power datapoint added
- JSON table - table header stays readable in light mode when the widget is set to transparent
- 🌟 **New feature:** Section menu - separate placement for mobile; a docked sidebar no longer forces the tab bar to stay visible with a single tab

## 0.38.10 (2026-07-31)
- Static list - statistics are shown on the same line as the title instead of a second header row
- Group - the editor now shows the same spacing as the frontend and never shows an inner scrollbar, at any grid row height or gap: children fill the group box in both views, grid settings, header height and fitted height are resolved identically, and a child too small for its own content is clipped the same way in both views
- Group - an empty group no longer collapses to a single grid row in the editor: it keeps its configured height and can be resized until the first child is added
- Group - new groups start wider and taller instead of as a narrow strip; default sizes dialog no longer caps width/height at 12
- 🌟 **New feature:** Settings - every Design card (theme, CSS variables, typography and spacing, grid and mobile, guidelines and resolution, header, section menu, navigation, tab bar) has a "Reset" button that restores the default values, or removes the layout/section overrides in scoped views

## 0.38.9 (2026-07-31)
- 🌟 **New feature:** Chart (Advanced) - new JSON mode: chart a JSON datapoint holding label/value entries, no history adapter needed
- 🌟 **New feature:** Chart (Advanced) - JSON mode can read the label as a timestamp (epoch ms/s or ISO) and draw a real time axis
- 🌟 **New feature:** Chart (Advanced) - JSON mode detects the label and value fields on its own and offers the datapoint's actual keys for picking

## 0.38.8 (2026-07-30)
- Calendar - event list scrolls when more entries are shown than fit the cell; max entries raised to 100
- Calendar - agenda layout aligns all event titles on one edge, whatever the calendar names are; the calendar column width can be set manually

## 0.38.7 (2026-07-30)
- 🌟 **New feature:** Calendar - calendar sources can now come from an ioBroker ical adapter instance or an iCal URL; no URL is required when adding the widget
- Calendar - agenda layout shows the full calendar name instead of cutting it off

## 0.38.6 (2026-07-30)
- Mirror - a mirrored group now shows its full content on mobile instead of only scrolling

## 0.38.5 (2026-07-30)
- 🌟 **New feature:** @ feat(climate): add UNREACH/LOWBAT status datapoints to Raumklima widget
- fix(echart): current value follows live state; add raw aggregation
- @ fix(calendar): expand recurring RRULE events so repeating feeds show up
- 🌟 **New feature:** feat(trashSchedule): add compact single-line layout

## 0.38.4 (2026-07-29)
- 🌟 **New feature:** Waste Collection Schedule - new compact layout showing a colored dot, bin name and pickup countdown on one line, each part individually hideable with optional date
- Calendar - recurring events (RRULE) are now expanded, so calendars built from repeating entries (e.g. waste-collection feeds) no longer appear empty
- Advanced Chart - the shown current value now follows the live datapoint (drops to 0 when the value does) instead of holding the last logged value, and a new "None (raw data)" aggregation option skips server-side bucket averaging
- 🌟 **New feature:** Room Climate - now supports the standard status datapoints (battery/UNREACH), auto-detected on insert and shown as badges like other sensor widgets

## 0.38.3 (2026-07-28)
- 🌟 **New feature:** Universal Widget - image cells can now take their source from a datapoint (URL / path / base64) and be sized in pixels

## 0.38.2 (2026-07-28)
- Copy/Move widget - target list is now grouped per section, so tabs with the same name (e.g. Dashboard) in different sections are no longer ambiguous
- Copy/Move widget - the target menu now scrolls when it has more entries than fit on the screen
- Copy/Move widget - each layout is highlighted in its own colour, and a section's tabs are laid out in up to 5 columns

## 0.38.1 (2026-07-28)
- Room climate - the show/hide toggles (actual/target temperature, humidity, comfort zone, temperature chart) moved from the generic Display section into the Room climate settings
- Popup views - with popup height set to auto, a list widget now grows the popup to fit all its rows instead of scrolling inside a fixed box
- Popup views - a widget placed away from the left edge in the editor is no longer stuck at the right edge of the popup; the used content is now centered

## 0.38.0 (2026-07-28)
- 🌟 **New feature:** Universal Widget - per-cell conditions: each grid cell can now react to its own or another datapoint and change text color, background, bold/italic, icon or hide itself — configured in a separate popup so only that cell is affected, not the whole widget

## 0.37.3 (2026-07-27)
- Mirror - picking a source now adopts its size and frame look, and a mirrored group hugs its children exactly like the original, so the mirror matches the source 1:1 from the start
- Mirror - the editor now marks a mirror widget with a badge showing which widget it reflects

## 0.37.2 (2026-07-27)
- Mirror - a mirrored group now renders full-bleed like the original instead of shrinking and clipping child badges

## 0.37.1 (2026-07-27)
- Import - tab/section/layout imports now keep their original size: exports record the source grid geometry and imports rescale widgets (and group children) to your grid, so a tab built on a larger grid no longer imports tiny and squeezed (legacy files without geometry are auto-fitted)

## 0.37.0 (2026-07-26)
- 🌟 **New feature:** AC Control - new widget to control air conditioners (power, mode, fan speed, vanes, eco) with per-manufacturer profiles and automatic datapoint filling; Mitsubishi (mitsubishi-local-control) supported first

## 0.36.6 (2026-07-26)
- 🌟 **New feature:** Calendar - multi-day events now show their end date as a range and an optional "ongoing / N days left" badge (configurable: span / badge / both / off)

## 0.36.5 (2026-07-26)
- Design - resetting per-layout header overrides now activates Save and persists after reload

## 0.36.4 (2026-07-26)
- Guidelines - horizontal guide line now lines up between the editor and the frontend (it accounts for the header and tab/section bar, so it marks the target device's bottom edge in both)

## 0.36.3 (2026-07-26)
- Timer - new option to hide the astro symbol so only the resolved time is shown
- JSON table - per-column prefix and suffix to decorate cell values (e.g. units or currency)
- Group - transparent groups now stay transparent when opened via the "Popup: widget content" click action
- Group - resizing a child in the editor no longer rescales the other children (fixed-grid pitch while editing)

## 0.36.2 (2026-07-25)
- Timer - astro events now show the resolved sunrise/sunset time next to the symbol
- Timer - all events are now shown in a scrollable list instead of being cut off at 4

## 0.36.1 (2026-07-25)
- Settings - Grid & Mobile can now hide the draggable dashboard scroll bar on touch devices

## 0.36.0 (2026-07-25)
- 🌟 **New feature:** Menu - new freely positionable navigation widget: shows the sections or the tabs as a menu, with per-widget de-selection of entries, four layouts (horizontal bar, vertical list, grid, pills) and four active styles

## 0.35.3 (2026-07-25)
- Universal widget - string datapoints are no longer coerced to numbers when no value factor/offset is set, so values like "0x004" display as-is instead of being parsed as hex

## 0.35.2 (2026-07-25)
- Popup (widget content) - embedded widget now fills the configured popup width/height instead of collapsing to a narrow box; without an explicit size it uses the widget's own designed size, so groups no longer squeeze their children

## 0.35.1 (2026-07-25)
- General - widget config changes (e.g. a widget's data point) no longer revert after saving when auto-backups are at their limit

## 0.35.0 (2026-07-25)
- 🌟 **New feature:** Mirror - new widget type that shows an existing widget live at a second position (no copy; source changes apply instantly)

## 0.34.0 (2026-07-25)
- 🌟 **New feature:** Editor - a whole tab (with its widgets) can now be moved or copied into another section from the tab settings
- 🌟 **New feature:** Layouts - a whole section (with its tabs and widgets) can now be moved or copied into another layout via a popup on each section

## 0.33.8 (2026-07-24)
- Carousel - compact layout settings plus corner radius, global background/text colours, and per-element colours (now also for popup/link items) that override the global ones
- Carousel - popup opened from an element now shows the element name as its heading instead of the carousel widget name

## 0.33.7 (2026-07-24)
- Settings - header HTML template field now grows across multiple lines

## 0.33.6 (2026-07-24)
- General - dashboard now shows a visible, draggable scrollbar on tablets and phones when the content overflows (native touch scrollbars stay hidden until you scroll)
- Quick-access chips - add an adjustable corner radius (square to pill), global background and text colours, plus per-chip background and text colour overrides
- Quick-access chips - in the grid (fixed columns) arrangement all chips now share the widest chip's width, and the alignment setting positions the label inside each chip

## 0.33.5 (2026-07-24)
- Section menu and tab bar now keep their configured center/right alignment on mobile instead of snapping to the left
- Tab bar and section menu bar now keep their subtle divider line facing the dashboard when placed as a footer

## 0.33.4 (2026-07-23)
- Group - now wraps its children with one equal spacing on all four sides and between widgets (no empty row below), with or without a title/icon; when title and icon are disabled the editor header strip is gone and the group's move/menu controls appear as a small toolbar on hover
- Group - an icon-only group (title off, icon on) now shows its icon header in the live view too, matching the editor

## 0.33.3 (2026-07-18)
- 🌟 **New feature:** EVCC - grid power now reads from the JSON `status.grid` object as well, so it keeps working on adapters that expose resolved/nested nodes instead of a flat gridPower state
- 🌟 **New feature:** Universal widget - button cells (switch in button mode) can now be sized to full cell width or matched to the widest label so buttons line up evenly regardless of text length

## 0.33.2 (2026-07-16)
- Distribution chart - configurable frontend time-range selector (1h/6h/24h/7d/30d/custom) with an option to lock the range

## 0.33.1 (2026-07-15)
- Editor - tab bar now always stays on top in the editor; the footer (bottom) position applies to the frontend only
- Editor - the section menu is only previewed in the editor when set to "fixed sidebar"; top/bottom bar placement no longer moves the editor preview
- Tab bar - global clock/datapoint/text items are now inherited by every layout and section (also on single-tab sections); per-scope items are added on top instead of hiding the global ones
- Tab bar - the datapoint template field now grows with multiple lines and hints that HTML is supported
- Tab bar - the datapoint item ID can now be chosen via the standard datapoint picker

## 0.33.0 (2026-07-14)
- 🌟 **New feature:** Static & Dynamic List - the "states" entry display was renamed to a more generic "value mapping"
- 🌟 **New feature:** Static & Dynamic List - new "window/door contact" entry display reusing the contact widget's value presets (HmIP / boolean / numeric / string / custom) to map values to open / tilted / closed, with editable label, color and icon per state

## 0.32.0 (2026-07-14)
- 🌟 **New feature:** Editor - docked section menu now collapses on mobile viewports so it no longer eats the editing area
- 🌟 **New feature:** Editor - editing on a touch device no longer accidentally repositions all widgets (grid drag/resize is disabled on touch-primary devices)
- 🌟 **New feature:** Section menu - can now be docked as a horizontal bar above or below the dashboard (like the tab bar), with the same height, entry style, font/icon size, alignment and hide-scroll-bar-on-mobile options; placed at the top it sits above the tab bar

## 0.31.4 (2026-07-14)
- 🌟 **New feature:** General - new read-only states info.activeLayout / info.activeSection / info.activeTab mirror the currently displayed view

## 0.31.3 (2026-07-14)
- Frontend Design - the section switcher is now consistently called "Section menu" (was "Layout menu"), since it navigates a layout's sections

## 0.31.2 (2026-07-14)
- Dynamic list - "states" display now shows the configured state label/icon/color instead of the raw value

## 0.31.1 (2026-07-13)
- 🌟 **New feature:** Status icon, state image and dimmer - active/on state can now be driven by a numeric condition (==, !=, >, >=, <, <=) instead of only boolean values
- 🌟 **New feature:** Static and dynamic lists - new "States" display maps each value to its own label, icon and color for multi-state sensors (e.g. window handle: closed/tilted/open), auto-filled from the datapoint's common.states

## 0.31.0 (2026-07-13)
- 🌟 **New feature:** Value & JSON-table widgets - `aura-file:` paths now resolve inside HTML `<img src>`, so images/icons from the ioBroker file system can be embedded the same way everywhere
- 🌟 **New feature:** JSON-table widget - new per-column width (px), text alignment and line-wrap options, plus an optional max-rows limit and click-to-sort column headers

## 0.30.1 (2026-07-13)
- 🌟 **New feature:** Section menu - entries can now show markers (badges) and an optional aggregate count of how many widgets across the section's tabs currently have a badge

## 0.30.0 (2026-07-13)
- 🌟 **New feature:** Layouts - new "Sections" level: each layout can now hold several sections (the left-hand menu), each with its own tabs; export/import works per section, and a per-layout default section is used on open and for idle-return
- 🌟 **New feature:** Design - settings now cascade global → layout → section: theme, typography, grid, guidelines and tab bar can be overridden per section, and header, layout menu and idle-return per layout
- 🌟 **New feature:** Design - optional toggles to show the section menu and the tab bar even with a single entry (previously only shown from two)
- 🌟 **New feature:** Tab bar - can now be positioned at the bottom (footer) instead of the top
- 🌟 **New feature:** Layout menu - datapoint elements: pick the datapoint via the standard picker, and the template field supports HTML

## 0.25.5 (2026-07-12)
- Custom layout - wrapped cell text now respects the configured alignment (e.g. centered titles stay centered across both lines)
- JSON table / Value widget - http:// images now load on HTTPS pages (mobile); they are routed through the proxy instead of being blocked as mixed content

## 0.25.4 (2026-07-12)
- Fill widget - horizontal battery layout keeps its aspect ratio and no longer stretches to full width on mobile

## 0.25.3 (2026-07-12)
- Media player - relative cover paths (e.g. Sonos album art) now display without a helper datapoint

## 0.25.2 (2026-07-11)
- 🌟 **New feature:** Timer - event value has On/Off quick-select buttons (free text still allowed)
- 🌟 **New feature:** Timer - event list now shows an On/Off pill so you can see whether an event switches the target on or off
- 🌟 **New feature:** Advanced - widget border color and width are now configurable per widget

## 0.25.1 (2026-07-11)
- 🌟 **New feature:** Static & dynamic list - the sum line can now also show average, minimum and maximum, each with its own icon and text prefix
- 🌟 **New feature:** Value display - the HTML template can now reference any other datapoint, e.g. {alias.0.Raeume.Draussen.Suedseite.ACTUAL}, in addition to {dp} for the widget's own value; new {color} (current threshold color, e.g. for an icon) and {unit} placeholders

## 0.25.0 (2026-07-11)
- Fill widget - horizontal battery layout now fills the whole cell instead of shrinking and leaving empty margins in short/wide widgets
- Fill widget - bar width/height now previews live while editing instead of only after leaving the field
- Input widget - add field alignment (left / center / right) to position a fixed-width input field within its cell
- Layout menu - configurable spacing: gap between the layout list and the element above it, space above/below the menu title, and space above/below each added element (clock / datapoint / text)
- 🌟 **New feature:** Group widget - add "collapsed by default" option: the group shows only its header and folds its body away until clicked to expand (frontend only)

## 0.24.2 (2026-07-10)
- Layouts can be hidden from the layout menu (still reachable via their direct URL)
- Layout menu can be hidden per layout — e.g. lock a wall tablet to a single layout

## 0.24.1 (2026-07-10)
- refactor(layout-menu): show the menu-title input in a SubGroup like placement
- refactor(layout-menu): group placement-dependent settings under the placement
- feat(layout-menu): show settings conditionally per placement
- refactor(layout-menu): put placement first as a prominent heading
- refactor(layout-menu): group hamburger size + auto-hide in one bordered box

## 0.24.0 (2026-07-10)
- 🌟 **New feature:** Layout menu - new "bullet + name" entry style, configurable selected style (colored/underline/filled/pill), font size and icon size
- 🌟 **New feature:** Layout menu - add custom elements (clock, datapoint, text) positioned above or below the layout list

## 0.23.6 (2026-07-10)
- Thermostat - quick-select preset buttons now shown directly on the widget (toggleable)
- Thermostat - color thresholds now apply to the actual temperature instead of the setpoint
- Value - add status datapoints (battery / reachability) with show-always or alert-only badges

## 0.23.5 (2026-07-10)
- Media player - relative cover paths (e.g. Sonos current_cover) now resolve automatically, no full-URL datapoint needed
- Widgets - transparency mode with partial strength now keeps rounded corners in the frontend instead of showing square edges
- Widgets - enabling transparency mode no longer shifts the widget content outward (padding and border box are preserved)

## 0.23.4 (2026-07-10)
- Input widget - field width is now adjustable (setting added after Placeholder)
- Tab bar - the mobile scroll bar under the tabs can now be hidden (Frontend Design → scope → Tab bar)
- iframe & eCharts widgets - fixed white background in dark mode

## 0.23.3 (2026-07-10)
- Guidelines - vertical target-width line now marks the device edge correctly with a docked sidebar menu (subtracts the menu width); a floating menu is not subtracted
- Editor - the docked sidebar layout menu now shows greyed-out in the layout editor preview (with a hint and a link to its setting), so the design area matches the frontend

## 0.23.2 (2026-07-10)
- Distribution chart - pie and donut now render for datapoints without a history adapter (falls back to the current value)
- Distribution chart - optionally show each datapoint's icon inside the bar segments and pie/donut slices, next to the percentage
- Distribution chart - small pie/donut slices can optionally show their percentage on a leader line outside the ring instead of hiding it

## 0.23.1 (2026-07-10)
- Layout menu - docked sidebar now collapses into the tab bar on mobile and re-docks on wider screens

## 0.23.0 (2026-07-10)
- 🌟 **New feature:** Admin - appearance settings reorganized into a new "Frontend Design" menu (theme, typography, grid, guidelines and tab bar, global or per layout) with a "Global frame" group for header, layout menu and navigation (auto-return to default tab); the layout menu gained a "docked sidebar" placement (permanent left menu with configurable width, entry height and optional title), the old "Frontend" menu was dissolved, and optimistic updates moved to "Settings"

## 0.22.5 (2026-07-09)
- Advanced chart - optional day navigation (prev day / today / next day) to browse single calendar days
- Advanced chart - per-series history aggregation option (average/minmax/max/min/total); minmax keeps true extremes for sparsely logged counters
- Advanced chart - monotone line smoothing, so flat data runs no longer wobble around their value
- Advanced chart - choose which time-range presets the frontend selector offers
- Advanced chart - a range without recorded changes draws a flat line at the current value instead of "no data"
- Advanced chart - fixed periodic chart flicker when adapters re-write unchanged values
- Panels - loop now wraps seamlessly onto the first/last slide instead of rewinding across the whole row
- Settings - new "Colored" tab-bar style that only tints the active tab's text (no underline)

## 0.22.4 (2026-07-09)
- Status Overview - remove leftover jump-to-device behavior (no more pointer cursor or navigation on row click)
- Datapoint picker - scene datapoints (scene.0.*) are now selectable and shown by default
- Popups - choosing "no view" for a widget type default now correctly disables the popup instead of falling back to the built-in one
- Tab bar - bottom-corner tab badges are no longer hidden behind iframe widgets that fill the tab
- Dark themes - native controls (dimmer/slider rails, scrollbars, dropdowns) now render dark instead of light, so the dimmer slider rail is no longer brighter in the frontend than in the admin backend
- Popups - widget visibility conditions now work inside popup/tab views (hide-widget and reflow "move others up"), matching how they behave on the dashboard

## 0.22.3 (2026-07-08)
- Settings - Connected Devices now show a device-type icon (phone/tablet/desktop), OS/browser, screen resolution and the client ID so each device is easy to identify
- Settings - optional on-screen badge (toggle in Connected Devices) shows each device its own client ID, so it can be identified without opening the backend

## 0.22.2 (2026-07-08)
- Settings - Connected Devices now show a device-type icon (phone/tablet/desktop), OS/browser and screen resolution so each client is easy to identify
- Settings - a client renamed from another device no longer reverts to its generic name on reconnect

## 0.22.1 (2026-07-08)
- Settings - Connected Devices now show a device-type icon (phone/tablet/desktop), OS/browser and screen resolution so each client is easy to identify

## 0.22.0 (2026-07-08)
- 🌟 **New feature:** Load times - add a dedicated backend page (Admin -> Ladezeiten) with live metrics, a per-widget breakdown showing each widget's tab with click-through to the editor, network breakdown metrics (TTFB, transfer, DNS, TCP/TLS) plus a backend ping (RTT) to spot high latency (e.g. over VPN), client names from Settings instead of raw ids, a toggleable chart legend, a refresh spinner, and an info popup on which metrics to watch; the old dashboard widget is superseded and hidden from the picker but keeps working
- Popup views - widgets now show their normal card background instead of always appearing transparent; a widget's own transparency setting is still respected

## 0.21.15 (2026-07-08)
- 🌟 **New feature:** Switch - control element can now be an image (URL or base64) with separate on/off images, alongside toggle and icon
- Color picker - typing a hex code (e.g. #ef4) is no longer auto-expanded while you type; the colour still previews live and normalizes on blur

## 0.21.14 (2026-07-08)
- fix(loadtimes): make view toggle label show the action (Details/Verlauf anzeigen)
- fix(loadtimes): stop breakdown list bloating over long sessions
- feat(loadtimes): split widget Name/Type columns + reset button + freshness time

## 0.21.13 (2026-07-07)
- feat(loadtimes): add refresh button that re-polls the backend

## 0.21.12 (2026-07-07)
- fix(loadtimes): add "ms" unit label to the chart Y-axis
- feat(loadtimes): explain Bereit/Render/Summe columns in an info popup
- feat(loadtimes): widget breakdown as ready|render|sum table with column headers
- Add Test section to README (#425)

## 0.21.11 (2026-07-07)
- Settings - fix admin configuration page failing to load (missing i18n property in jsonConfig)

## 0.21.10 (2026-07-07)
- fix(list): stop frontend value filter from resetting after config sync
- fix(list): apply frontend value filter instantly via local state

## 0.21.9 (2026-07-07)
- Static list / Auto list - frontend filter (all / active / inactive) now applies instantly instead of only when the admin config tab is open

## 0.21.8 (2026-07-07)
- feat(guidelines): drop "hide now" button from resolution hint
- fix(guidelines): show resolution badge in mobile view too

## 0.21.7 (2026-07-07)
- 🌟 **New feature:** Clients - store each client's current screen resolution in ioBroker (clients.<id>.info.resolutionWidth / resolutionHeight), updated on connect and on resize
- 🌟 **New feature:** Settings - the frontend resolution display is now its own block, independent of the guidelines (no longer requires guidelines to be active)
- Tab bar - fix tabs sticking to the top instead of being vertically centered (regression from the mobile scroll-hint change)

## 0.21.6 (2026-07-07)
- Fill level - value text now uses the theme text color for readable contrast in light mode (was tinted with the fill/zone color); in the wave and battery layouts the number is split at the fill line so both halves stay legible when the level crosses the middle of the digits

## 0.21.5 (2026-07-07)
- Tabs - the "more tabs" scroll hint no longer flickers on mobile and sits higher, right under the tabs

## 0.21.4 (2026-07-06)
- 🌟 **New feature:** Guidelines - show a live badge with the current device screen resolution; enabled by default on fresh installs with a dismissible hint on how to turn it off

## 0.21.3 (2026-07-06)
- Load times - color-coded good/ok/slow thresholds with reference lines and latest-value badges so numbers are interpretable at a glance
- Load times - samples are now tagged per client; widget defaults to the current device and can filter/compare individual clients
- Load times - time range (1h/6h/24h/7d/all) is now switchable live from the widget header, not only in edit mode
- Load times - new "Details" view attributes slowness per widget (render and ready time) and per backend command, so you can see which one is responsible
- Settings - add performance-diagnostics switches: record load-time metrics (default on) and optional per-widget timing (default off, higher overhead)

## 0.21.2 (2026-07-06)
- Chart (Distribution) - "last" values now show the true current value instead of a history bucket average (e.g. 0 was shown as non-zero)

## 0.21.1 (2026-07-06)
- Zeitschaltuhr - adding or editing events now saves when the widget is used inside a popup

## 0.21.0 (2026-07-06)
- Energiebilanz - legend position is now a single option (left/right/above/below) shown under "Show legend", instead of a per-bar dropdown
- Energiebilanz - added a legend text-alignment option (left/center/right)
- Energiebilanz - legend content can now show the label only
- Energiebilanz - bar title and total can now be aligned left/center/right
- 🌟 **New feature:** Energiebilanz - new display style: bars, pie or donut chart (donut shows the total in its center)
- Energiebilanz - fixed legend labels being cut off in pie/donut view
- Energiebilanz - renamed to "Diagramm (Verteilung)" and moved into the standard widget group (it works for any part-of-whole data, not just energy)
- Diagramm (Verteilung) - adjustable bar width (bars) and diagram size (pie/donut)

## 0.20.0 (2026-07-06)
- 🌟 **New feature:** Export - optionally anonymise datapoints, titles, URLs, coordinates and custom code when exporting a widget, tab, layout or popup

## 0.19.5 (2026-07-06)
- Layouts - changing the global theme preset now shows the Save button again

## 0.19.4 (2026-07-06)
- Map - corners are now rounded in the live view too (transparent map widgets used to render square outside the editor)

## 0.19.3 (2026-07-06)
- Map - opens on a sensible overview and zooms to the marker once its position resolves (no more long wait on a blank zoomed-in patch)
- Map - keeps following a slowly moving marker instead of staying put on small position changes
- Datapoint picker - adds a "Show inactive" toggle to reveal states of disabled/uninstalled adapters and orphaned or imported datapoints

## 0.19.2 (2026-07-05)
- Universal widget - slider cell now offers a decimal-places option (with Global fallback) when the value display is enabled

## 0.19.1 (2026-07-05)
- Map - now centers reliably on a marker positioned via two lat/lon datapoints instead of staying on the default view

## 0.19.0 (2026-07-05)
- 🌟 **New feature:** New "Load times" widget - charts frontend load performance over time (initial load, first paint, socket warm-up, tab switches, long tasks), recorded in the aura backend

## 0.18.5 (2026-07-05)
- Popup views - HTTP request, button, map and status overview widgets now render inside popups instead of showing "unknown type"

## 0.18.4 (2026-07-04)
- Status overview - each category now has a freely selectable background color in addition to the highlight color
- Status overview - enabled categories now group their settings in a card so it is clear which settings belong to which category
- Status overview - the hint-count chip in the top-right can now be hidden
- Status overview - new option to size the widget height to its content (auto height), in both the grid and the stacked/mobile view

## 0.18.3 (2026-07-04)
- Conditions - visibility can now show a widget or tab on match, not just hide it (new Hide/Show on match toggle)

## 0.18.2 (2026-07-04)
- Weather - card sizes to its content on mobile, removing the empty gap below it in the single-column layout

## 0.18.1 (2026-07-04)
- Input field - optional confirmation prompt before sending the value (input widget submit mode and universal-widget input cell)
- Universal widget - input cell now matches the input widget: submit-on-Enter/Send vs. live mode, an optional Send button, and a multi-line (textarea) mode
- Input field - add a number input type with optional Min/Max/Step

## 0.18.0 (2026-07-04)
- Settings - Frontend options reordered (Header first) with clearer grouping for sub-settings, and a note that the layout menu only appears with 2+ layouts
- General - adapter readme link now points to the online documentation instead of a dead iobroker.net page
- 🌟 **New feature:** Energiebilanz - new widget: any number of stacked bars, each from multiple datapoints with history aggregation (e.g. Production/Consumption)

## 0.17.5 (2026-07-03)
- Groups - widgets keep their current size when dropped into a group instead of resetting to the type default

## 0.17.4 (2026-07-03)
- Script Status, Adapter Status, Adapter Logs - add optional zebra striping (like the JSON table widget)

## 0.17.3 (2026-07-03)
- Weather - fixed weather condition labels (WMO codes 1-3 were shifted; code 1 now correctly shows "Mainly clear")

## 0.17.2 (2026-07-03)
- Script status - list entries, filter buttons and search box now respect transparent mode
- JSON table - header and search box now respect transparent mode
- Adapter logs - filter buttons, source buttons, search box, table header and log rows now respect transparent mode
- Adapter status - filter buttons, search box and instance rows now respect transparent mode

## 0.17.1 (2026-07-03)
- feat(config): apply typed hex color live in ColorPicker

## 0.17.0 (2026-07-03)
- 🌟 **New feature:** Color pickers - add a 0-100% transparency (alpha) slider plus a hex input to every color control (widgets and settings).

## 0.16.0 (2026-07-03)
- 🌟 **New feature:** Map - add quick-access chips that recenter the map to a configured position on click; each chip supports the same position sources as markers (JSON datapoint, two datapoints, fixed coordinates or address) plus an optional zoom, and can be placed below the map or as an overlay in any corner

## 0.15.5 (2026-07-03)
- Settings - the global decimal-places setting now applies on all browsers/devices, not just the one where it was configured

## 0.15.4 (2026-07-02)
- Tabs - badges are no longer clipped by the header
- Weather - fix jumbled/incorrect forecast weekday labels when using adapter data source (open-meteo-weather emits DD.MM.YYYY dates)
- Weather - forecast now shows rain amount consistently (0 mm on dry days) instead of hiding it, so the column no longer looks ragged
- fix(lint): wrap German typographic quotes in StatusOverviewConfig JSX
- Auswahlfeld - current selection can now be shown as text, icon, or icon + text; entries gained per-entry icons and a compact single-row editor. The Universal widget's DP-select cell matches this: import entries from the datapoint's common.states, per-entry icons, and a tidied entry row
- 🌟 **New feature:** Status overview - new widget that automatically surfaces low batteries, open windows, lights left on, unreachable/offline devices and smoke/water alarms, with an "all clear" state and click-to-jump to the affected device; offers list/Card/Minimal layouts with per-category colors, shows battery type and count, uses robust reachability detection, and includes a battery-type assignment page to identify and manage battery devices

## 0.15.3 (2026-07-02)
- Weather - fix jumbled/incorrect forecast weekday labels when using adapter data source (open-meteo-weather emits DD.MM.YYYY dates)
- Weather - forecast now shows rain amount consistently (0 mm on dry days) instead of hiding it, so the column no longer looks ragged
- fix(lint): wrap German typographic quotes in StatusOverviewConfig JSX
- Auswahlfeld - current selection can now be shown as text, icon, or icon + text; entries gained per-entry icons and a compact single-row editor. The Universal widget's DP-select cell matches this: import entries from the datapoint's common.states, per-entry icons, and a tidied entry row
- 🌟 **New feature:** Status overview - new widget that automatically surfaces low batteries, open windows, lights left on, unreachable/offline devices and smoke/water alarms, with an "all clear" state and click-to-jump to the affected device; offers list/Card/Minimal layouts with per-category colors, shows battery type and count, uses robust reachability detection, and includes a battery-type assignment page to identify and manage battery devices

## 0.15.2 (2026-07-02)
- fix(lint): wrap German typographic quotes in StatusOverviewConfig JSX
- Auswahlfeld - current selection can now be shown as text, icon, or icon + text; entries gained per-entry icons and a compact single-row editor. The Universal widget's DP-select cell matches this: import entries from the datapoint's common.states, per-entry icons, and a tidied entry row
- 🌟 **New feature:** Status overview - new widget that automatically surfaces low batteries, open windows, lights left on, unreachable/offline devices and smoke/water alarms, with an "all clear" state and click-to-jump to the affected device; offers list/Card/Minimal layouts with per-category colors, shows battery type and count, uses robust reachability detection, and includes a battery-type assignment page to identify and manage battery devices

## 0.15.1 (2026-07-02)
- Auswahlfeld - current selection can now be shown as text, icon, or icon + text; entries gained per-entry icons and a compact single-row editor. The Universal widget's DP-select cell matches this: import entries from the datapoint's common.states, per-entry icons, and a tidied entry row
- 🌟 **New feature:** Status overview - new widget that automatically surfaces low batteries, open windows, lights left on, unreachable/offline devices and smoke/water alarms, with an "all clear" state and click-to-jump to the affected device; offers list/Card/Minimal layouts with per-category colors, shows battery type and count, uses robust reachability detection, and includes a battery-type assignment page to identify and manage battery devices

## 0.15.0 (2026-07-02)
- 🌟 **New feature:** Status overview - new widget that automatically surfaces low batteries, open windows, lights left on, unreachable/offline devices and smoke/water alarms, with an "all clear" state and click-to-jump to the affected device; offers list/Card/Minimal layouts with per-category colors, shows battery type and count, uses robust reachability detection, and includes a battery-type assignment page to identify and manage battery devices

## 0.14.2 (2026-07-01)
- Map - zoom level is now configurable (fixed zoom, or max-zoom cap when auto-centering on markers)
- Click action "Jump: Widget" now pulse-highlights and scrolls to the target widget after switching tabs
- Badges - renamed to "Marker" in the German UI

## 0.14.1 (2026-07-01)
- Badges - renamed to "Marker" in the German UI

## 0.14.0 (2026-06-30)
- 🌟 **New feature:** Dynamic List - optionally group datapoints by room with the room name as a section heading
- 🌟 **New feature:** Dynamic List - room section headings now support custom font size, text color and background color
- Tabs - fix tab switching needing multiple clicks after auto-return to the default tab
- General - fix datapoints with a JSON path (e.g. dp?soc) in header, tab bar and camera fields being rejected; the nested value is now shown

## 0.13.0 (2026-06-29)
- 🌟 **New feature:** Map - new widget: plot positions (car, person, …) from lat/lon or JSON datapoints, fixed coordinates, or a plain address on an OpenStreetMap map, with optional distance from a reference point
- 🌟 **New feature:** Map - choose a map style: standard map, satellite, or terrain/topo

## 0.12.1 (2026-06-29)
Release v0.12.1

## 0.12.0 (2026-06-29)
- 🌟 **New feature:** Badges - add configurable badges (colored dot, datapoint count, or label/icon) that sit on the edge of widgets, groups and tabs; visible always or when a condition is met, with a free corner position
- 🌟 **New feature:** Tabs - optional aggregate badge counting how many widgets on a tab currently show a badge

## 0.11.5 (2026-06-28)
- Widget menu - Copy/Move target list now uses 2–3 columns and grows to the right when there are many tabs, so entries no longer fall off the bottom of the screen

## 0.11.4 (2026-06-27)
- Popups - removing a widget-type default in the backend now stops auto-linking the built-in popup (e.g. dimmers no longer force the Standard Dimmer popup)

## 0.11.3 (2026-06-27)
- Widget editor - datapoint buttons reordered to "from ioBroker", "JSON path", "transform"
- Widget editor - unified the datapoint picker icon across all widgets (HTML, iframe, camera, carousel, chips, weather, trash, static list)

## 0.11.2 (2026-06-27)
- Universal widget - select cell now re-sends the value when the already-selected entry is picked again

## 0.11.1 (2026-06-26)
- Switch / Dimmer - toggle knob now vertically centered instead of sitting too low

## 0.11.0 (2026-06-26)
- Adapter now requires admin >= 7.8.23
- Clock / astro timers - more accurate sunrise/sunset times (suncalc 2.0)

## 0.10.5 (2026-06-26)
- Editor - reordered tab settings (Name, Icon, URL slug, options, export, conditions) and highlighted the conditions section
- Editor - tabs hidden from the tab bar now show an eye-off icon in the tab list

## 0.10.4 (2026-06-25)
- fix(thermostat): drop "Soll:" label from target temperature
- fix(thermostat): inline "Soll:" label and fix doubled °CC unit

## 0.10.3 (2026-06-25)
- feat(tabs): add "hide from tab bar" option (still reachable via direct link)
- fix(alarm): make acknowledge (quit_changes) button actually clear state
- fix(alarm): wrap long log entries instead of truncating
- feat(alarm): allow hiding individual mode buttons (off/sharp/inside/night)
- feat(light): add hex color mode for single #RRGGBB string datapoints
- fix(light): power entry toggles directly instead of duplicating switch
- feat(list): per-entry icon-switch icons and confirmation prompt
- feat(weather): add separate size factor for warnings
- fix(weather): give warnings their own flex/scroll region, stop them inflating
- fix(weather): size warnings into auto-scale baseline so they fit without scroll
- fix(weather): render DWD warning content instead of empty yellow box
- fix(adapter-status): show schedule-mode adapters as 'scheduled' not 'stopped'
- fix(editor): keep tab settings panel on-screen when conditions expand
- fix(tabbar): keep settings panel on-screen for far-right tabs
- fix(chart): show full German unit word for custom range button
- feat(group): per-group option to keep grid layout on mobile
- fix(group): fill and scroll inside fixed-height containers on mobile
- fix(panels): prevent viewport collapse in mobile portrait layout

## 0.10.2 (2026-06-25)
- chore(build): rebuild www frontend bundle
- chore(build): rebuild www frontend bundle
- Merge pull request #383 from hdering/chore/ws-upgrade-log-debug
- chore(proxy): lower WS-upgrade diagnostic log to debug level
- chore(build): rebuild www frontend bundle
- style(prettier): auto-format code files
- Merge pull request #382 from hdering/fix/pure-ws-sid-diag
- fix(proxy): inject sid also when empty + log WS upgrades (pure-ws diag)
- chore(build): rebuild www frontend bundle
- Merge pull request #381 from hdering/fix/pure-ws-ensure-sid
- fix(proxy): guarantee a sid on pure-ws root upgrades (fixes 5s reconnect loop)
- chore(build): rebuild www frontend bundle
- style(prettier): auto-format code files
- Merge pull request #380 from hdering/fix/adaptive-forwarded-for
- fix(proxy): only forward X-Forwarded-For for engine.io socket modes
- chore(build): rebuild www frontend bundle
- Merge pull request #369 from hdering/fix/proxy-x-forwarded-for
- feat(proxy): forward X-Forwarded-For/Proto to the socket backend
- chore(build): rebuild www frontend bundle
- Merge pull request #368 from hdering/fix/pin-zustand-v4-prod-loop
- fix(deps): pin zustand to v4 — v5 causes prod-only infinite render loop
- chore(build): rebuild www frontend bundle
- Merge pull request #359 from hdering/fix/force-websockets-transport
- fix(socket): connect websocket-first so "Force web sockets" works
- chore(deps): bump actions/checkout from 6 to 7 (#356)
- chore(deps): bump zustand to v5 and migrate equality-fn store hooks (#358)
- chore(build): rebuild www frontend bundle
- chore(deps-dev): bump typescript from 5.9.3 to 6.0.3 (#330)
- chore(deps): bump @iobroker/adapter-core from 3.3.2 to 3.4.1 (#331)
- chore(deps): bump ioBroker/testing-action-check from 1 to 2 (#327)

## 0.10.0 (2026-06-24) — beta/test release
- Merge pull request #357 from hdering/pr218-pure-ws-followup
- fix(socket): resolve no-use-before-define in load guard
- fix(socket): dev-proxy pure-ws root upgrade + socket-lib load guard
- Support pure WebSocket transport (load socket.io client at runtime)

## 0.9.299 (2026-06-22)
- fix(io-package): restore required common.licenseInformation (E1015/E1105)

## 0.9.298 (2026-06-22)
- fix(backup): decode binary .gz reads so backups aren't reported empty

## 0.9.297 (2026-06-22)
- fix(custom-grid): align default custom-layout font sizes across all widgets
- fix(value-widget): match custom-layout font sizes to other layouts

## 0.9.296 (2026-06-22)
- fix(reset): land on backend overview after reset, not the frontend

## 0.9.295 (2026-06-22)
- test: drop licenseInformation from required io-package fields
- fix(backup): keep change-comment after reload by falling back to ioBroker cache

[Older changelogs can be found there](CHANGELOG_OLD.md)

## 0.9.294 (2026-06-22)
- fix(reset): wipe backend config states on "reset everything", not just localStorage

## 0.9.293 (2026-06-22)
- chore(io-package): remove licenseInformation to skip admin license dialog

## 0.9.292 (2026-06-20)
- fix(group-defs): actually run gcGroupDefs to clean orphaned defs
- fix(broken-dp): skip orphaned group defs, deep-link popup-hosted children

## 0.9.291 (2026-06-20)
- fix(broken-dp): deep-link group/panels and nested-group children to editor

## 0.9.290 (2026-06-20)
- fix(lint): auto-fix mixed typographic quotes
- chore(deps): keep suncalc only in dependencies (backend runtime require)
- feat(universal-widget): deprecate standalone Button (DP) cell type
- feat(universal-widget): add button control mode to switch (DP) cell
- style(prettier): auto-format code files
- fix(timers): compute astro times with bundled suncalc instead of host getAstroDate

## 0.9.289 (2026-06-20)
- fix(settings): let device and backup lists grow together symmetrically
- fix(settings): let the backup list grow with its content

## 0.9.288 (2026-06-20)
- style(prettier): auto-format code files
- fix(settings): let the device list fill the full card height
- fix(settings): scroll the device edit/delete-confirm row into view

## 0.9.287 (2026-06-19)
- fix(enum): theme the Auswahlfeld dropdown from its anchor so it matches the layout theme

## 0.9.286 (2026-06-19)
- fix(panels): track hover and focus separately so open dropdowns don't slide away

## 0.9.285 (2026-06-19)
- fix(panels): let child clicks through; capture pointer only on real swipe

## 0.9.284 (2026-06-19)
- fix(panels): pause autoplay while pointer over or focus inside panel

## 0.9.283 (2026-06-19)
- feat(popup): default importer datapoint to {{dp}}
- feat(popup): import widgets in the popup-view editor
- @ feat(editor): copy/move dashboard widget into a popup view

## 0.9.282 (2026-06-19)
- feat(enum): per-entry render mode (text/image/html/icon) with pickers
- feat(enum): support HTML in Auswahlfeld entry labels

## 0.9.281 (2026-06-19)
- feat(editor): surface save-blocked hint in the save bar

## 0.9.280 (2026-06-19)
- style(list): use template literal for invalid-entry marker (prefer-template)
- fix(list): stop id-less entries from crashing list widgets and config

## 0.9.279 (2026-06-19)
- style(prettier): auto-format code files
- chore: stop tracking .vite-dev.log dev artifact
- feat(admin-widgets): collapse all type sections by default + clickable summary chips

## 0.9.278 (2026-06-19)
- perf(panels): keep slide track on its own GPU layer to reduce autoplay jank

## 0.9.277 (2026-06-19)
- fix(theme): rename config.themeMode.admin → adminUi (hidden by Admin tree)

## 0.9.276 (2026-06-19)
- fix(persist): acknowledge config-storage DP writes (ack=true)

## 0.9.275 (2026-06-19)
- fix(theme): upsert themeMode sub-states so admin DP actually persists

## 0.9.274 (2026-06-17)
- fix(widgets): keep last-change timestamp inside narrow widgets

## 0.9.273 (2026-06-17)
- fix(popup): keep long popup-view fully scrollable and stop scrollbar overlap

## 0.9.272 (2026-06-17)
Release v0.9.272

## 0.9.271 (2026-06-17)
- feat(widgets): derive panels/group add-widget pickers from registry

## 0.9.270 (2026-06-17)
- docs(widgets): expand every widget page with layout & option details

## 0.9.269 (2026-06-17)
- docs(widgets): document all remaining widgets with screenshots

## 0.9.268 (2026-06-17)
- fix: apply value transform to numeric string states
- docs: click-to-zoom lightbox + modest inline image sizing
- docs(admin): document the full admin area with screenshots
- style: wrap configLoader persistManager import (prettier)
- feat(docs): add switch custom-layout screenshot
- feat(docs): screenshot harness + real switch widget screenshots

## 0.9.267 (2026-06-17)
- fix(objects): use role 'text' for navigate.target selector

## 0.9.266 (2026-06-17)
- fix(backup): gzip auto-backups to stay under socket.io frame limit

## 0.9.265 (2026-06-17)
- style(prettier): auto-format code files
- feat(binarysensor): add active/inactive label color pickers, fix icon toggle wobble

## 0.9.264 (2026-06-17)
- style(prettier): auto-format code files
- feat(group): add autoShrink option that collapses group height when child widgets are condition-hidden

## 0.9.263 (2026-06-17)
- feat(panels): block save when group-defs unhydrated, rename slides→panels, move to Spezial
- fix(panels): align defId seeding to GroupWidget + loading state
- feat(panels): re-add slide-of-widgets carousel as new 'panels' widget

## 0.9.262 (2026-06-16)
- fix(navigate): create per-client navigate.target for existing clients
- fix(popup-editor): copy widgets within the popup, drop cross-tab move

## 0.9.261 (2026-06-16)
- feat(navigate): add view/tab selector datapoint

## 0.9.260 (2026-06-16)
- fix(value-transform): persist selected preset so presets sharing a factor stay distinct

## 0.9.259 (2026-06-16)
- fix(image-widget): write selected datapoint to imageDatapoint option

## 0.9.258 (2026-06-16)
- feat(adapter-status): add "Deaktiviert" filter for disabled instances

## 0.9.257 (2026-06-16)
- feat(popup): auto-detect history adapter for charts opened from value widgets

## 0.9.256 (2026-06-16)
- feat(widgets): display-only value transform (factor/offset) with preset dropdown
- chore(deps-dev): bump lucide-react from 1.17.0 to 1.20.0 (#332)

## 0.9.255 (2026-06-16)
- style(prettier): auto-format code files
- feat(widget-editor): card framing with amber tint for Darstellung/Erweitert sections

## 0.9.254 (2026-06-16)
- chore(frontend): silence benign recharts zero-size container warning

## 0.9.253 (2026-06-16)
- refactor(echart): single shared time range, drop per-series ranges
- feat(echart-config): auto-select sole history adapter per series
- fix(echart): fit Y-axis to data range (scale) to remove empty space
- feat(echart): current value, frontend range selector, grid-line toggle

## 0.9.252 (2026-06-16)
- fix(useIoBroker): allow spaces in state IDs

## 0.9.251 (2026-06-15)
- feat(adapter-logs): multi-select adapter filter in the frontend

## 0.9.250 (2026-06-15)
- style(prettier): auto-format code files
- build(adapter-logs): rebuild www so widget sends instances pre-filter
- feat(adapter-logs): comma-separated instance filter in getRecentLogs backend

## 0.9.249 (2026-06-15)
- fix(dp): use `?` not `#` as JSON-path separator so IDs containing `#` stay writable

## 0.9.248 (2026-06-15)
- @ feat(theme): element-specific CSS variables for widgets (#313)

## 0.9.247 (2026-06-15)
- fix(lint): auto-fix mixed typographic quotes
- feat(backup): generic list-item change detection across all widget types
- feat(backup): record per-entity change details in backup list

## 0.9.246 (2026-06-15)
- fix(clients): only register client when new or renamed

## 0.9.245 (2026-06-15)
- fix(theme): readable preset names + explain what a preset changes (#307)
- feat(layouts): export/import complete layouts with all tabs, widgets and groups

## 0.9.244 (2026-06-15)
- chore: ignore examples/ directory
- chore: remove examples/testdata-generator.js from repo
- fix(editor): hide 'card' layout option for header widget in new-widget dialog

## 0.9.243 (2026-06-15)
- style(prettier): auto-format code files
- fix(universal-widget): apply preselected state-text colors initially

## 0.9.242 (2026-06-15)
- feat(popup): sample chart preview + visible history instance in editor

## 0.9.241 (2026-06-14)
- fix(popup): inherit history adapter instance into popup charts
- Merge branch 'fix/309-open-in-dashboard-editor'
- docs(popup): add concrete placeholder examples in popup-view editor

## 0.9.240 (2026-06-13)
- feat(widgets): add "open in dashboard editor" button to widget rows (#309)

## 0.9.239 (2026-06-13)
- fix(popup): resolve {{placeholders}} in nested option arrays (#314)

## 0.9.238 (2026-06-13)
- style(prettier): auto-format code files

## 0.9.237 (2026-06-12)
- feat(datapoint): JSON path support on datapoint refs (id#path)
- feat(group): show loading spinner while group children hydrate

## 0.9.236 (2026-06-12)
- revert(tabbar): remove tab-bar settings preview
- feat(tabbar): live preview in tab-bar settings for the edited scope

## 0.9.235 (2026-06-12)
- fix(tabbar): guard undefined global tabBar for pre-existing configs
- feat(tabbar): make tab-bar settings global with per-layout override
- fix(lint): wrap shutter help text in JS string to avoid JSX typographic quotes

## 0.9.234 (2026-06-12)
- fix(lint): auto-fix mixed typographic quotes
- fix(group-action): resolve target checklist labels like the list does
- refactor(auto-list): compact general per-entry settings to match static list
- refactor(static-list): compact general per-entry settings layout
- refactor(static-list): move font size up to general settings (paired with decimals)
- fix(list-widgets): hide switch-only styling for Auto display type too
- feat(list-widgets): hide switch-only entry styling for non-switch display types
- refactor(static-list): move per-entry icon picker up next to label/unit
- feat(list-widgets): support HomeMatic LEVEL position control for shutter entries

## 0.9.233 (2026-06-12)
- style(list-widgets): use template literal in shutter DP scope check
- style(prettier): auto-format code files
- feat(list-widgets): add shutter DP auto-detection to entry controls
- feat(admin-widgets): sort widget type listing alphabetically by label

## 0.9.232 (2026-06-12)
- style(prettier): auto-format code files
- refactor(backup): drop legacy dashboard_backup state and one-time migration

## 0.9.231 (2026-06-12)
- feat(popup): derive {{parent}}/{{name}} placeholders and add optional popup DP override
- chore(deps): ignore Vite major version bumps in Dependabot
- chore(deps): ignore React major version bumps in Dependabot
- chore(deps): bump actions/checkout from 4 to 6 (#222)
- chore(deps): bump actions/deploy-pages from 4 to 5 (#223)
- chore(deps): bump actions/configure-pages from 5 to 6 (#224)
- chore(deps): bump actions/upload-pages-artifact from 3 to 5 (#225)
- chore(deps): bump dependabot/fetch-metadata from 2 to 3 (#262)

## 0.9.230 (2026-06-11)
- feat(admin): add tab bar icon size control

## 0.9.229 (2026-06-11)
- fix(ci): drop broken npm dist-tag fixup; add missing 0.9.228 changelog
- fix(ci): skip npm publish when version already published (E403 guard)

## 0.9.228 (2026-06-11)
Release v0.9.228

## 0.9.227 (2026-06-11)
- chore(deps): bump echarts/postcss, drop orphaned vitest & react-resizable (W0083)

## 0.9.226 (2026-06-11)
- chore(lint): disable prettier/prettier for main.js
- chore(deps): migrate recharts 2.12.7 -> 3.8.1 (W0083)
- chore(deps): drop @types/dompurify, use bundled types (W0083)
- fix(checker): use globalThis.setTimeout in test-socket.mjs (E5005)

## 0.9.225 (2026-06-11)
- chore(deps): migrate react-grid-layout 1.4.4 -> 2.2.3 via /legacy (W0083)
- chore(deps): bump autoprefixer, vitepress, globals, lucide-react, eslint-config (W0083)
- fix(checker): resolve E5004/E5005/E6022 (globalThis timers, CHANGELOG_OLD link)

## 0.9.224 (2026-06-11)
Release v0.9.224

## 0.9.223 (2026-06-11)
- style(prettier): auto-format src-vis and main.js
- style(prettier): format main.js (indent + collapse aligned requires)

## 0.9.222 (2026-06-11)
- fix(checker): resolve adapter-checker warnings (deps, roles, timers, prettier)

## 0.9.221 (2026-06-10)
- fix(lint): auto-fix mixed typographic quotes
- feat(group-action): per-target checklist to exclude DPs
- refactor(editor): hide empty widget-settings card for group widget
- refactor(editor): move group action into its own card outside the widget box
- feat(group-action): selectable action type (switch/dimmer/shutter/momentary)
- feat(lists): add shutter, stepper, value-presets and momentary controls

## 0.9.220 (2026-06-10)
- style: fix prettier formatting in TabBarSection
- feat(admin): tab bar height + font size as px sliders extendable beyond range

## 0.9.219 (2026-06-10)
- feat(admin): make image/file picker root folders (fsRoots) editable in settings

## 0.9.218 (2026-06-10)
- fix(editor): sort 'Weitere Widgets' by displayed label so new widget types auto-order alphabetically

## 0.9.217 (2026-06-10)
- fix(lint): prettier formatting + wrap German quotes in JSX expressions
- feat(widgets): per-column width ratios for custom-grid layout
- feat(widgets): add 'last change' custom-grid cell type (DP-only timestamp)

## 0.9.216 (2026-06-10)
- feat(editor): peek mode to hide edit chrome while holding Ctrl+Alt
- fix(widgets): add visible label to empty group master switch placeholder
- feat(widgets): show group master switch placeholder in editor when empty

## 0.9.215 (2026-06-10)
- @ fix(groups): stop empty group-defs store from clobbering ioBroker on reload

## 0.9.214 (2026-06-10)
- fix(widgets): keep list subscriptions alive under StrictMode
- feat(settings): optimistic writes with instant UI feedback
- fix(widgets): make group master switch confirm writes via getState
- @ fix(widgets): give group master switch instant optimistic feedback
- @ feat(widgets): add group master switch for lists and groups

## 0.9.213 (2026-06-09)
- fix(meta): remove unpublished 0.9.212 from io-package news (E2004)

## 0.9.212 (2026-06-09)
- fix(ci): remove release trigger to prevent E3032 run cancellation

## 0.9.211 (2026-06-09)
- chore(lint): remove obsolete eslint devDeps, fix workflow concurrency

## 0.9.210 (2026-06-09)
- fix(ts): use optional chain for unsubscribe call in CalendarWidget

## 0.9.209 (2026-06-09)
- fix(lint): suppress no-explicit-any in lazyWithReload generic bound


## 0.9.208 (2026-06-09)
- chore: add .eslintcache to .gitignore
- chore(ci): drop Node 20 from test matrix

## 0.9.207 (2026-06-09)
- fix(lint): remove unused eslint-disable directives

## 0.9.206 (2026-06-09)
- fix(lint): apply prettier formatting + fix ESLint config for ESLint 10
- fix(lint): make ESLint work with @iobroker/eslint-config
- fix(ci): fix E3032/E6025/E8917 adapter checker violations
- chore: fix adapter checker E0077/E0078/E302x violations

## 0.9.205 (2026-06-09)
- fix(adapter): migrate stale themeMode role on adapter start
- fix(adapter): fix ioBroker adapter checker role violations

## 0.9.204 (2026-06-09)
- feat(custom-layout): extend last-change to all data-bearing cell types
- feat(custom-layout): add last-change timestamp to data cells

## 0.9.203 (2026-06-09)
- fix(frontend): stabilize idle-return timer via ref — prevent spurious resets
- fix(frontend): guard idleReturnDelay against undefined (NaN setTimeout)
- feat(frontend): idle return — auto-switch to default tab after inactivity

## 0.9.202 (2026-06-09)
- fix(carousel): disable scroll-snap CSS when autoRotate is active

## 0.9.201 (2026-06-09)
- revert(light): remove onValue/offValue + controlMode from LightWidget
- feat(light): add An/Aus-Werte + Schiebeschalter/Icon for switchDp
- fix(custom-grid): move An/Aus-Werte directly below DP field for switch cell
- fix(switch): move An/Aus-Werte directly below DP field in widget options
- feat(dimmer): add custom on/off write values for switchDp
- fix(custom-grid): reorder switch cell settings to match widget panel order

## 0.9.200 (2026-06-09)
- feat(switch): add custom on/off write values (onValue/offValue)

## 0.9.199 (2026-06-09)
- feat(custom-grid): auto-sort cell type options alphabetically per optgroup
- feat(custom-grid): group cell type options with optgroup (widget vs. own DP vs. static)

## 0.9.198 (2026-06-08)
- fix(lazy): auto-reload on stale chunk hashes after deploy

## 0.9.197 (2026-06-08)
- fix(multi-instance): route sendTo messages to running namespace

## 0.9.196 (2026-06-08)
- chore(settings): equal-height row for Admin URL + DP + Decimals
- chore(settings): move Clients+Backup below config row; let them stretch to equal height
- chore(settings): pair Clients+Backup, group Admin URL+DP+Decimals
- fix(settings): cap Clients + Backup list height with internal scroll
- chore(settings): reorder cards — Admin URL + Backup side-by-side above Clients/DP/Decimals
- chore(admin): reorder sidebar nav
- refactor(admin): split Frontend page from Layouts, switch to master-detail

## 0.9.195 (2026-06-08)
- feat(adapter): per-instance state namespace (multi-instance support)

## 0.9.194 (2026-06-08)
- feat(custom-grid): configurable on/off values for switch cell
- feat(dimmer): icon control mode for on/off button
- fix(dimmer): align showToggle default with editor convention

## 0.9.193 (2026-06-08)
- fix(guidelines): make vertical-line label background hug content
- fix(guidelines): offset lines by header/tab-bar height

## 0.9.192 (2026-06-08)
- feat(adapter): allow multiple instances and surface port collisions

## 0.9.191 (2026-06-02)
- fix(backup): include group children and popup views in backups

## 0.9.190 (2026-06-01)
- fix(CarouselWidget): icon flicker, focus auto-scroll, low-speed rotation, more

## 0.9.189 (2026-06-01)
Release v0.9.189

## 0.9.188 (2026-06-01)
Release v0.9.188

## 0.9.187 (2026-06-01)
- feat(CarouselWidget): per-item state, colors, icon sizing + customCSSInEditor toggle

## 0.9.186 (2026-06-01)
Release v0.9.186

## 0.9.185 (2026-06-01)
- feat(CarouselWidget): replace slide-of-widgets carousel with chip-strip carousel

## 0.9.184 (2026-06-01)
- fix(ChartWidget): use var(--text-primary) instead of hardcoded #000000 for unit color default in card layout so dark mode reads correctly

## 0.9.183 (2026-05-31)
- fix(ImportWidgetDialog): default target tab to the active tab instead of the first tab

## 0.9.182 (2026-05-31)
- feat: add aura-last-change CSS class to all last-change render sites for global styling
- feat(TimerWidget): allow icon instead of '+ Add Event' text
- fix(CustomGrid): keep cell selected on re-click

## 0.9.181 (2026-05-31)
- fix(ListWidget,AutoListWidget): keep label visible with wrapText + add labelMinPercent option
- feat(ListWidget,AutoListWidget): wrap text values too, rename wrapLabels → wrapText
- feat(ListWidget,AutoListWidget): add wrapLabels option
- feat(CustomGridView): add per-cell wrap option for long text

## 0.9.180 (2026-05-31)
- fix(ioBroker): getState writes to stateCache (#281 follow-up)

## 0.9.179 (2026-05-31)
- fix(echart): object override on series array merges as per-item defaults

## 0.9.178 (2026-05-31)
- fix(conditions): suppress reflow until all condition DPs are known (#281)

## 0.9.177 (2026-05-31)
- fix(conditions): stop grid<->offscreen bounce on first paint
- feat(conditions): add opt-in debug logging for hidden-widget diagnostics

## 0.9.176 (2026-05-30)
- feat(widgets): add transparency strength slider for transparent mode

## 0.9.175 (2026-05-30)
- fix(shutter): reserve slider space so status badges do not overlap thumb
- feat(shutter): add resize options for value, buttons and slider

## 0.9.174 (2026-05-30)
- fix(camera): honor transparent option in all layouts

## 0.9.173 (2026-05-30)
- fix(popup): register ChipsWidget in widgetMap
- feat(chips): raise chipSize max from 240 to 500 px
- feat(evcc): add showLoadpoints toggle to hide loadpoint cards

## 0.9.172 (2026-05-30)
- feat(echart): per-series custom history range

## 0.9.171 (2026-05-30)
- feat(static-list): allow changing datapoint of an existing entry

## 0.9.170 (2026-05-30)
- fix(weather): retry online fetch every 30s while no data

## 0.9.169 (2026-05-30)
- fix(alarm): hide datapoint-id field in widget edit panel

## 0.9.168 (2026-05-29)
- fix(lint): auto-fix mixed typographic quotes
- feat(alarm): new widget for ioBroker.alarm adapter

## 0.9.167 (2026-05-29)
- feat(evcc): responsive auto-scale + per-section size sliders
- feat(chips): raise chipSize slider max from 96 to 240 px
- feat(chips): replace sm/md/lg dropdown with px slider (16-96)

## 0.9.166 (2026-05-28)
- chore(theme): add verbose [themeMode] init logging to diagnose missing admin DP

## 0.9.165 (2026-05-28)
- fix(theme): always create themeMode admin/frontend DPs even when migration throws

## 0.9.164 (2026-05-28)
- fix(theme): make themeMode.frontend DP override sticky

## 0.9.163 (2026-05-28)
- refactor(theme): split themeMode into separate frontend & admin DPs

## 0.9.162 (2026-05-28)
- refactor(theme): rename config.darkMode to config.themeMode

## 0.9.161 (2026-05-28)
- fix(io-package): drop empty-key state from config.darkMode states map
- fix(theme): frontend now reacts to config.darkMode DP

## 0.9.160 (2026-05-28)
- feat(theme): add aura.0.config.darkMode DP for bidirectional dark/light sync

## 0.9.159 (2026-05-28)
- feat(input-widget): add text alignment option and cap width to maxLength

## 0.9.158 (2026-05-28)
- feat(custom-grid): flash the matching preview cell when an editor cell is clicked

## 0.9.157 (2026-05-28)
- fix(custom-grid): respect alignment for select cells in display-only mode
- feat(custom-grid): clear selected cell with Delete/Backspace key

## 0.9.156 (2026-05-28)
- feat(iconpicker): live Iconify online search beyond curated categories

## 0.9.155 (2026-05-28)
- feat(jsontable): per-column Iconify toggle for inline mdi: tokens

## 0.9.154 (2026-05-28)
- feat(jsontable): rewrite admin image paths via adminBaseUrl + per-column prefix

## 0.9.153 (2026-05-28)
- fix(enum): apply per-entry color to value cell in custom layout

## 0.9.152 (2026-05-28)
- feat(scriptstatus): configurable search scope (name/path/both)

## 0.9.151 (2026-05-28)
- feat(input-widget): add compact layout (title + field + submit in one row)

## 0.9.150 (2026-05-28)
- feat(adapterlogs): table layout (Quelle/Zeitstempel/Typ/Nachricht) + newestFirst option

## 0.9.149 (2026-05-27)
- fix(adapterlogs): add logTransporter flag so requireLog actually forwards logs

## 0.9.148 (2026-05-27)
- fix(adapterlogs): switch to polling + show backend-not-answering hint
- fix(adapterlogs): relay logs through aura backend so anonymous web users receive them

## 0.9.147 (2026-05-27)
- feat(adapterlogs): new widget streaming iobroker logs with filters

## 0.9.146 (2026-05-27)
- feat(scriptstatus): new widget listing javascript scripts with run/stop filter

## 0.9.145 (2026-05-27)
- fix(input-widget): submit button no longer fills full row in default layout

## 0.9.144 (2026-05-26)
- feat(weather/custom): bar sizing options + rainLine combined field
- feat(weather): add adapter data source for offline use
- chore(deps-dev): bump @typescript-eslint/parser from 8.58.2 to 8.60.0 (#229)
- feat(clock): add city, sunrise, sunset, calendar week

## 0.9.143 (2026-05-26)
- feat(clock): add city, sunrise, sunset, calendar week

## 0.9.142 (2026-05-26)
- feat(custom-js): expose getObject, getObjectView, sendTo on window.aura

## 0.9.141 (2026-05-26)
- feat(iframe): sandbox preset dropdown for html/iframe/popup widgets

## 0.9.140 (2026-05-26)
- feat(timer): re-add custom layout + placeable elements

## 0.9.139 (2026-05-26)
- feat(widgets): add input widget + refactor edit dialog to template

## 0.9.138 (2026-05-26)
- chore: rebuild www bundle
- feat(widgets): add aura-widget-* CSS hook classes across all widgets
- fix(echart): make history instance optional in comparison mode

## 0.9.137 (2026-05-26)
- feat(camera): allow stream URL to come from a datapoint

## 0.9.136 (2026-05-26)
Release v0.9.136

## 0.9.135 (2026-05-26)
- feat(brokenDps): pulse-highlight the focused widget in the editor preview
- feat(brokenDps): route deep links to the dashboard editor's tab instead of the widgets list

## 0.9.134 (2026-05-26)
- feat(brokenDps): deep-link group children to their host group widget
- feat(orphans): show channel common.name next to orphan DP IDs

## 0.9.133 (2026-05-25)
- feat(customJs): show import-order hint above editor
- feat(customJs): support @import url() at top of custom JS

## 0.9.132 (2026-05-25)
- feat(brokenDps): deep-link to the broken widget from the overview panel
- fix(brokenDps): skip handlebars placeholders ({{dp}}) in popup widgets

## 0.9.131 (2026-05-25)
- fix(lint): auto-fix mixed typographic quotes
- fix(StaticListConfig): wrap German typographic quotes in JS expression
- feat(orphans): widget->DP reference check across all widgets
- feat(orphans): always-visible panel with timer + list DP detection
- feat(timer): orphan detector in overview with refresh + confirm-cleanup

## 0.9.130 (2026-05-25)
- fix(timer): only rename channel on explicit save, not per keystroke

## 0.9.129 (2026-05-25)
- fix(timer): rename channel/states when title changes in AdminWidgets
- feat(timer): mirror widget title into ioBroker channel + state names

## 0.9.128 (2026-05-25)
- fix(timer): route DP deletion through adapter sendTo (delObject is web-socket-gated)
- debug(timer): log unpublish path + surface delObject errors
- fix(timer): unpublish ioBroker DPs when widget is deleted

## 0.9.127 (2026-05-25)
- perf(chart): cache getObject + drop duplicate fetch in history path

## 0.9.126 (2026-05-25)
- fix(useDatapointList): skip rows with missing value.common
- fix(lists): declare list-count state writable to silence ioBroker read-only warning

## 0.9.125 (2026-05-24)
- fix(useIoBroker): allow '#' in state IDs so Shelly DPs subscribe

## 0.9.124 (2026-05-23)
- feat(admin): add Custom JS feature and 'CSS & JS' menu page

## 0.9.123 (2026-05-23)
Release v0.9.123

## 0.9.122 (2026-05-23)
- style(value): remove bold weight from value text
- fix(value): use text-primary for compact title to match SwitchWidget

## 0.9.121 (2026-05-23)
- fix(timer): keep copied widgets in sync without F5 + register them without adapter restart
- feat(autolist): global toggle to show last-change timestamp per entry

## 0.9.120 (2026-05-23)
- feat(timer): decouple Zeitschaltuhr backend path from widget id

## 0.9.119 (2026-05-23)
- fix(timer): also freshen Timer event ids when cloning groups that contain a Zeitschaltuhr
- fix(timer): regenerate event ids and clone options when duplicating a Zeitschaltuhr widget

## 0.9.118 (2026-05-22)
- feat(timer): remove custom layout option from Zeitschaltuhr

## 0.9.117 (2026-05-22)
- feat(trashSchedule): raise max for bin/font size sliders (HiDPI/touch)

## 0.9.116 (2026-05-22)
- fix(socket): refuse subscribe for invalid ID patterns
- fix(iframe): guard iframeUrlDp against URL strings

## 0.9.115 (2026-05-22)
- fix(value): isolate htmlTemplate textarea from parent re-renders
- fix(value): defer htmlTemplate select() and add Copy button fallback
- feat(value): double-click on htmlTemplate textarea selects all
- fix(value): htmlTemplate as textarea for proper copy/select behavior
- fix(value): htmlTemplate replaces only value block, not whole widget
- feat(clock,value): font-size options for time, date, custom, value

## 0.9.114 (2026-05-22)
- feat(timer): allow per-event value override (admin-gated)

## 0.9.113 (2026-05-22)
- fix(widgets): guard null state in last-change subscribers

## 0.9.112 (2026-05-21)
- feat(chart): option to hide X-axis in simple and advanced chart widgets

## 0.9.111 (2026-05-21)
- feat(static-list): per-DP icon/font size, switch icon style, last-change, hide filter

## 0.9.110 (2026-05-21)
- feat(universal-widget): slider cell can show DP value at left/right/top/bottom

## 0.9.109 (2026-05-21)
- feat(adapter-status): add frontend filter pills (admin-toggleable)
- chore(adapter-status): remove backend-health ping, status row, and debug console output

## 0.9.108 (2026-05-21)
- fix(adapter-status): set common.messagebox=true so sendTo actually reaches aura

## 0.9.107 (2026-05-21)
- fix(adapter-status): better aura detection + retry button + console diagnostics

## 0.9.106 (2026-05-21)
- feat(adapter-status): backend ping + timeout + visible backend health row

## 0.9.105 (2026-05-21)
- feat(adapter-status): backend onMessage handlers for restart + upgrade
- feat(widget): add adapter-status widget (instances list with optional restart/update)

## 0.9.104 (2026-05-21)
- feat(widget-config): raise max input limits for fonts, icons and sizes (HiDPI/10\" touch use case)

## 0.9.103 (2026-05-21)
- docs(custom-layout): add shared doc page for custom grid + cell move/copy
- fix(custom-layout): close cell context menu on outside click via document listener
- feat(custom-layout): ctrl+drag copy, right-click menu and ctrl+c/x/v for cells
- feat(custom-layout): in-app overwrite dialog for cell drag&drop
- feat(custom-layout): drag & drop cells in grid editor with overwrite confirm
- feat(custom-layout): raise grid max from 8x8 to 20x20

## 0.9.102 (2026-05-21)
Release v0.9.102

## 0.9.101 (2026-05-21)
- fix(lint): stabilise hook deps and drop unused catch binding

## 0.9.100 (2026-05-21)
- fix(knob): remove legacy auto/1fr/auto axis sizes so dial stays centered
- fix(custom-grid): use minmax(0, 1fr) so cell contents don't unbalance tracks
- fix(docs): drop unresolved screenshot placeholders for timer page
- fix(lint): wrap typographic quotes in JSX expressions
- Revert "chore: bump version to 99.99.99"

## 0.9.99 (2026-05-20)
- fix(lint): auto-fix mixed typographic quotes
- fix(lint): typographic quote in timer empty-state text
- docs(timer): add Zeitschaltuhr widget reference

## 0.9.98 (2026-05-20)
- fix(timer): read-only in edit mode, frontend save flush, no object warnings
- fix(timer): icon size, hide DP picker, custom layout, hide-able master
- fix(timer): adopt template config panel layout
- fix(timer): non-dismissible backdrop on event modal
- fix(timer): admin-only target DP, layout list, modal theme, DP examples
- feat(timer): Zeitschaltuhr widget with backend scheduler

## 0.9.97 (2026-05-20)
Release v0.9.97

## 0.9.96 (2026-05-20)
- feat(weather): bar-only temp-strahl variant in custom layout

## 0.9.95 (2026-05-20)
- feat(list): toggle row dividers in static and auto list widgets
- feat(static-list): drag-handle to reorder data point entries

## 0.9.94 (2026-05-20)
- fix(custom-grid): prevent descender clipping on free-text cells
- ci: add dependabot auto-merge workflow (S8913)
- fix(ci): match ioBroker.example concurrency pattern exactly (E3009)

## 0.9.93 (2026-05-20)
- chore(repo): adapter-checker compliance (E3008/E3009/W0050)

## 0.9.92 (2026-05-20)
Release v0.9.92

## 0.9.91 (2026-05-20)
Release v0.9.91

## 0.9.90 (2026-05-19)
- feat(universal-widget): hide dropdown option for select cell

## 0.9.89 (2026-05-19)
- fix(layout-drawer): disable both placement buttons when header is on
- fix(layout-drawer): disable 'in tab bar' when header on or auto-hide on
- feat(layout-drawer): customize title and entry display style
- feat(layouts): drag to reorder layouts in admin list
- feat(layout-drawer): add 'in tab bar' placement option
- fix(layout-drawer): allow inline trigger width to fit icon + name

## 0.9.88 (2026-05-19)
- fix(knob): use knob default grid as editor fallback
- feat(knob): empty default custom grid except dial at 2/2
- fix(knob): honour titleAlign in bogen/skala/endless layouts
- feat(custom-grid): allow fontSize as explicit pixel size on component cells
- feat(knob): add custom layout with selectable dial style

## 0.9.87 (2026-05-19)
- fix(knob): auto-compute label decimals to avoid duplicate scale labels

## 0.9.86 (2026-05-19)
- fix(editor): sort widget types alphabetically within each category

## 0.9.85 (2026-05-19)
- feat(knob): add knob widget with 3 layouts (Bogen / Skala / Endlos 3D)

## 0.9.84 (2026-05-19)
- fix(editor): keep widget type when changing DP; ask before auto-switch on new widgets

## 0.9.83 (2026-05-19)
- feat(weather): pre-populate custom grid from standard layout settings

## 0.9.82 (2026-05-18)
- fix(conditions): hidden+reflow widgets inside groups now hide and slide up

## 0.9.81 (2026-05-18)
- fix(icons): allow null fallback in getWidgetIcon
- fix(icons): broken Iconify IDs fall back to widget default; picker filters them
- fix(jsontable): autoHeight effect no longer clobbers option toggles

## 0.9.80 (2026-05-18)
- fix(conditions): hidden+reflow widgets reappear on live DP change

## 0.9.79 (2026-05-17)
- fix(light): autoDetect mixed DPs from different zigbee devices

## 0.9.78 (2026-05-17)
Release v0.9.78

## 0.9.69 (2026-05-17)
- fix(fill): center horizontal battery silhouette in viewBox
- feat(list): configurable alignment + font size for sum line

## 0.9.66 (2026-05-17)
- chore(backup): surface writeBackup errors and server ack in console

## 0.9.64 (2026-05-17)
- feat(list): show sum of numeric values in static/dynamic list

## 0.9.62 (2026-05-17)
- fix(backup): auto-save also writes auto-backup

## 0.9.60 (2026-05-17)
- feat(json-table): add image column type

## 0.9.58 (2026-05-17)
- feat(universal): add 'Auswahlfeld' cell type
- docs(schalter): remove YAML example — aura uses admin UI, not config files

## v0.9.91 (2026-05-20)

Release v0.9.91

## v0.9.90 (2026-05-19)

- feat(universal-widget): hide dropdown option for select cell

## v0.9.89 (2026-05-19)

- fix(layout-drawer): disable both placement buttons when header is on
- fix(layout-drawer): disable 'in tab bar' when header on or auto-hide on
- feat(layout-drawer): customize title and entry display style
- feat(layouts): drag to reorder layouts in admin list
- feat(layout-drawer): add 'in tab bar' placement option
- fix(layout-drawer): allow inline trigger width to fit icon + name

## v0.9.88 (2026-05-19)

- fix(knob): use knob default grid as editor fallback
- feat(knob): empty default custom grid except dial at 2/2
- fix(knob): honour titleAlign in bogen/skala/endless layouts
- feat(custom-grid): allow fontSize as explicit pixel size on component cells
- feat(knob): add custom layout with selectable dial style

## v0.9.87 (2026-05-19)

- fix(knob): auto-compute label decimals to avoid duplicate scale labels

## v0.9.86 (2026-05-19)

- fix(editor): sort widget types alphabetically within each category

## v0.9.85 (2026-05-19)

- feat(knob): add knob widget with 3 layouts (Bogen / Skala / Endlos 3D)

## v0.9.84 (2026-05-19)

- fix(editor): keep widget type when changing DP; ask before auto-switch on new widgets

## v0.9.83 (2026-05-19)

- feat(weather): pre-populate custom grid from standard layout settings

## v0.9.82 (2026-05-18)

- fix(conditions): hidden+reflow widgets inside groups now hide and slide up

## v0.9.81 (2026-05-18)

- fix(icons): allow null fallback in getWidgetIcon
- fix(icons): broken Iconify IDs fall back to widget default; picker filters them
- fix(jsontable): autoHeight effect no longer clobbers option toggles

## v0.9.80 (2026-05-18)

- fix(conditions): hidden+reflow widgets reappear on live DP change

## v0.9.79 (2026-05-17)

- fix(light): autoDetect mixed DPs from different zigbee devices

## v0.9.78 (2026-05-17)

Release v0.9.78

## v0.9.76 (2026-05-17)

- fix(backup): create `aura.0.backups` meta namespace in onReady so the file-based auto-backup write succeeds (previous attempt failed with "aura.0 is not an object of type meta")

## v0.9.74 (2026-05-17)

- fix(backup): store auto-backups as files under `aura.0:backups/` instead of a single state — bypasses the 1 MB socket frame limit that caused saves to be silently dropped on large dashboards
- chore(backup): one-time migration of existing `aura.0.config.dashboard_backup` blob into per-file backups on first save after upgrade

## v0.9.69 (2026-05-17)

- fix(fill): center horizontal battery silhouette in viewBox
- feat(list): configurable alignment + font size for sum line

## v0.9.66 (2026-05-17)

- chore(backup): surface writeBackup errors and server ack in console

## v0.9.65 (2026-05-17)

- chore(backup): log writeBackup events + server ack to browser console for diagnostics

## v0.9.64 (2026-05-17)

- feat(list): show sum of numeric values in static/dynamic list

## v0.9.62 (2026-05-17)

- fix(backup): auto-save also writes auto-backup

## v0.9.61 (2026-05-17)

- fix(backup): auto-save now also writes an auto-backup (previously only manual save did)

## v0.9.60 (2026-05-17)

- feat(json-table): add image column type

## v0.9.58 (2026-05-17)

- feat(universal): add 'Auswahlfeld' cell type
- docs(schalter): remove YAML example — aura uses admin UI, not config files

## v0.9.56 (2026-05-17)

- docs+widgets: move Universal-Widget from Layout to Steuerung & Anzeige
- docs(widgets): list all widget types — Schalter linked, rest 'geplant'
- docs: link documentation in README and admin sidebar
- docs(schalter): balanced style — short prose + tables + one example
- docs(schalter): strip prose, tables-only style
- ci: auto-enable GitHub Pages in docs workflow
- chore: ignore VitePress cache and dist
- docs: add VitePress site with Schalter widget page

## v0.9.55 (2026-05-16)

- fix(universal): confirm popup inherits anchor theme (v0.9.54)
- fix(universal): switch-cell confirm as small popup near the button (v0.9.53)

## v0.9.53 (2026-05-16)

- fix(universal): switch-cell confirm dialog as centered popup (v0.9.52)

## v0.9.51 (2026-05-16)

- fix(list): backendValueFilter is editor-only, decoupled from publish

## v0.9.50 (2026-05-16)

- fix(list): backend filter visible always + count actually updates

## v0.9.49 (2026-05-16)

- refactor(list): replace publishFilter with parallel backend value filter
- feat(list): independent backend-publish filter

## v0.9.47 (2026-05-16)

- feat(list): publish filtered count to ioBroker state

## v0.9.46 (2026-05-16)

- feat(list): full ON/OFF customization (text, text color, bg) global + per DP

## v0.9.45 (2026-05-16)

- feat(list): configurable active color + per-DP/global entry background

## v0.9.43 (2026-05-16)

- fix(light): power button square + size sliders for switch/brightness/CT

## v0.9.41 (2026-05-16)

- fix(dirty): tab/layout switch no longer marks dashboard as unsaved

## v0.9.39 (2026-05-16)

Release v0.9.39

## v0.9.38 (2026-05-16)

- feat(light): adjustable color wheel size + fix egg deformation

## v0.9.37 (2026-05-16)

- feat(light): decouple status from title
- fix(light): remove duplicate icon-size slider in Layout section
- feat(light): color palette size as free slider (12-96 px)
- feat(light): adjustable color palette size + editable widget title

## v0.9.32 (2026-05-15)

- feat(popups): Built-in Views als JSON-Dateien + Import/Export pro View
- feat(frontend): Hamburger LayoutDrawer für Layout-Wechsel (Desktop + Mobile)

## v0.9.31 (2026-05-15)

- fix(light): Schalt-DP fügt Power-Tab in Standard-Layouts hinzu

## v0.9.29 (2026-05-15)

Release v0.9.29

## v0.9.28 (2026-05-15)

- feat(widget-config): Auto-Erkennen Button-Styling vereinheitlicht

## v0.9.26 (2026-05-15)

- refactor(universal): Taster-Modus mit Toggle-Schalter wie Sicherheitsabfrage
- feat(universal): Sicherheitsabfrage für Switch-Cells
- fix(universal): einheitliche Textfarbe für alle statischen Cells (schwarz)

## v0.9.22 (2026-05-15)

Release v0.9.22

## v0.9.21 (2026-05-15)

- fix(editor): DP-Feld im 'Widget manuell hinzufügen' Step 2 ist nicht mehr Pflicht

## v0.9.19 (2026-05-15)

- fix(light): conic-gradient back to 'from 0deg' so red sits at 12 o'clock

## v0.9.18 (2026-05-15)

- fix(light): color wheel knob aligned with palette colors

## v0.9.17 (2026-05-15)

- feat(light): auto-detect DPs from siblings (Hue / HmIP / WLED)

## v0.9.16 (2026-05-15)

- feat(light): decouple status text from title — own toggle + alignment
- fix(light): suppress legacy Name/Stil sections that duplicated Darstellung
- fix(light): add 'light' to Darstellung/Erweitert/Icon-picker allow-lists
- feat(light): rename 'Alle Tabs' to 'Standard'; custom layout uses 3x3 grid
- fix(widgets): register light widget in WidgetFrame's local getWidgetMap
- feat(widgets): add light widget for RGB/CCT/dimmer lights
- feat(custom-grid): add momentary (Taster) mode to switch cells

## v0.9.15 (2026-05-15)

- fix(sync): prevent deleted widgets from reappearing after F5 / cross-browser saves

## v0.9.14 (2026-05-14)

Release v0.9.14

## v0.9.13 (2026-05-14)

Release v0.9.13

## v0.7.47 (2026-05-13)

- fix(editor): show widget settings in mobile view
- fix(admin): mobile layout fixes – Popups stacked + sidebar auto-close

## v0.7.46 (2026-05-13)

- feat(echart): Vergleichsmodus – Balkendiagramm mit aktuellen Werten als Kategorien

## v0.7.45 (2026-05-13)

- feat(picker): Spaltenansicht mit Wert/Einheit/Typ/History + Filter für Einheit und History

## v0.7.44 (2026-05-13)

- feat: Tab-Export und -Import im Dashboard-Editor

## v0.7.43 (2026-05-13)

- feat(climate): Auto-Erkennen für Luftfeuchtigkeit- und Soll-Temperatur-DP

## v0.7.42 (2026-05-13)

- fix(lint): unescaped quotes in ShutterWidget hint text

## v0.7.41 (2026-05-13)

- feat(universal): Bar-Stil für Schieberegler-Zelle (barStyle/barSize/orientation)

## v0.7.40 (2026-05-13)

Release v0.7.40

## v0.7.39 (2026-05-13)

Release v0.7.39

## v0.7.38 (2026-05-12)

- fix(popup): mobile-Breite nutzt Viewport besser (calc(100vw-16px) statt 90vw)

## v0.7.36 (2026-05-12)

- fix(widget): Klick auf Action-Buttons triggert nicht mehr das Popup

## v0.7.34 (2026-05-12)

- feat(slider): readOnly-Modus als Fortschrittsanzeige

## v0.7.33 (2026-05-12)

- feat(universal): Icon-Picker für Custom-Grid-Zellen
- feat(universal): Switch-Zelle mit optionalem Icon-Modus

## v0.7.32 (2026-05-12)

- feat(switch): optional Icon-Modus statt Schiebeschalter

## v0.7.31 (2026-05-12)

- chore(enum): Darstellung-Label umbenennen 'Aktuelles Label' → 'Aktuelle Auswahl'

## v0.7.30 (2026-05-12)

- feat(enum): Standard-Custom-Layout (3×3 CustomGridView)
- revert(enum): Custom-Layout entfernen – nur Universal-Widget hat das erweiterte Custom-Layout
- feat(enum): aktuelles Label additiv anzeigen + Custom-Layout

## v0.7.29 (2026-05-12)

- fix(enum): register EnumWidget in WidgetFrame's local widget-map
- fix(enum): widget.enum i18n key + rebuild bundle
- feat(enum): Auswahlfeld widget – DP-Werte auf Labels mappen + Dropdown-Schreibback

## v0.7.27 (2026-05-12)

- feat(static-list): per-entry displayType override

## v0.7.26 (2026-05-12)

- feat(static-list): zweite Sortierebene als Tiebreaker

## v0.7.25 (2026-05-12)

Release v0.7.25

## v0.7.24 (2026-05-12)

Release v0.7.24

## v0.7.23 (2026-05-12)

- feat: auto-reload frontend when adapter version changes

## v0.7.21 (2026-05-12)

- feat(dimmer): optional switchDp for separate on/off datapoint

## v0.7.20 (2026-05-12)

- feat(evcc): detect heating loadpoints and show 'Heizen' instead of 'Laden'
- feat(evcc): remove 'Karte' and 'Minimal' layouts from selector

## v0.7.19 (2026-05-12)

- feat(popup): three-level auto-close (global > view > click-action)

## v0.7.18 (2026-05-12)

- fix(climate): wire showAverage and showAverageAsValue options
- fix(climate): respect showYAxis/yAxisCompact options on Raumklima chart

## v0.7.16 (2026-05-12)

- feat(calendar): wire iCal lastUpdated into generic 'Letzte Änderung anzeigen' overlay

## v0.7.15 (2026-05-12)

- fix(evcc): show loadpoint title instead of generic 'Vehicle' fallback

## v0.7.13 (2026-05-12)

- fix(jsontable): re-apply auto-height when external writes revert gridPos.h
- debug(jsontable): log every config.gridPos.h change + onConfigChange calls
- debug(jsontable): log resolved gridGap/gridRowHeight values
- fix(jsontable): auto-height honors global gridGap/gridRowHeight settings
- build: rebuild frontend bundle to include auto-height fixes and debug logs
- debug(jsontable): log all measurements in auto-height effect
- fix(jsontable): handle table-wrapper overflow:auto clipping in auto-height

## v0.7.12 (2026-05-12)

Release v0.7.12

## v0.7.11 (2026-05-12)

- fix(jsontable): include widget padding+border in auto-height calc
- Revert "refactor(socket): load socket library from web/socketio adapter at runtime"
- refactor(socket): load socket library from web/socketio adapter at runtime
- fix(proxy): handle string socketPort and IPv6 bind addresses
- fix(proxy): auto-detect socket.io backend host from web/socketio instance (#195)

## v0.7.10 (2026-05-11)

- fix(clock): respect display setting in custom layout
- ui(conditions): wider settings popup with fluid layout
- feat(conditions): allow comparing two datapoints (DP vs DP)

## v0.7.9 (2026-05-11)

- ui(conditions): wider settings popup with fluid layout for DP comparison

## v0.7.8 (2026-05-11)

- feat(conditions): allow comparing two datapoints (DP vs DP) in widget conditions

## v0.7.7 (2026-05-11)

- fix(chart): tighten Y-axis width in compact mode (22px) vs full (36px)

## v0.7.6 (2026-05-11)

- feat(chart): optional Y-axis with compact notation (7000 → 7K)

## v0.7.5 (2026-05-11)

- feat(weather): expose tomorrow's symbol & values in custom layout
- feat(weather): responsive scaling, temperature color scale & custom-layout components

## v0.7.4 (2026-05-11)

- feat(autolist): add secondary sort level as tiebreaker

## v0.7.3 (2026-05-11)

- feat(trashschedule): add configurable icon sizes for default and list layouts

## v0.7.1 (2026-05-11)

- feat(autolist): expose cardMinWidth config field in card layout
- feat: add list layout and text size options to TrashScheduleWidget

## v0.7.0 (2026-05-11)

- fix: apply colorThresholds to compact layout thermostat value
- fix: add px-2 pt-2 padding to iframe widget title row
- fix: pin climate widget title+icon to top (shrink-0)
- fix: show °C instead of ° in all thermostat layouts
- fix: show degree symbol inline with thermostat setpoint, remove unit from label
- fix: center button label horizontally and vertically in default layout
- fix: center time display in ClockWidget default layout
- fix: ChipsWidget title always stays top, valign only affects chip area
- fix: align ChipsWidget to template standard + remove old layout duplicates
- feat: remove unused layouts from six widgets
- fix: remove extra px-3 from list/autolist header — aligns with widget padding
- fix: add padding to EChartsPresetWidget title/icon row
- fix: move Icon/Icon-Größe from DARSTELLUNG to widget settings for stateimage
- fix: remove duplicate Darstellung fields for stateimage/windowcontact/binarysensor
- fix: align SliderWidget title font size to standard (text-xs)
- fix: reduce status-label font size in default layout for boolean/state widgets
- Create FUNDING.yml
- test: set all widget value font sizes to text-xl font-bold
- fix: align font sizes in all widgets per widget-config-template standard
- fix: align value font sizes across widgets to ValueWidget standard
- fix: change default iconSize from 36px to 20px across all widgets

## v0.6.29 (2026-05-09)

Release v0.6.29

## v0.6.28 (2026-05-09)

- fix: barTrack height in DimmerWidget default/compact/minimal/card layouts
- feat: add Bar-Stil to DimmerWidget (copied from SliderWidget)

## v0.6.27 (2026-05-09)

- fix: remove unused editMode param from ThermostatWidget

## v0.6.26 (2026-05-09)

- fix: hide average ReferenceLine when showAverageAsValue is active (default layout)

## v0.6.25 (2026-05-09)

- feat: filter LayoutPicker to only show layouts available for widget type
- fix: apply admin portal theme vars to LayoutPicker dropdown
- fix: render LayoutPicker dropdown via portal to escape overflow-hidden clip
- feat: restrict popup-view type-defaults to specific widget layouts
- fix: persist removed builtin type-defaults across rehydration

## v0.6.24 (2026-05-09)

- fix: remove remaining clickable (detail-popup) toggle from WidgetFrame thermostat panel
- feat: remove clickable (detail-popup) setting from thermostat widget
- feat: merge Backup & Restore and Auto-Backup into single BackupCard
- feat: remove unused ioBroker Web-Adapter URL setting from expert panel

## v0.6.23 (2026-05-09)

- fix: revert shutter slider direction — slider mirrors displayed value
- fix: shutter slider always right=open; replace invertPosition toggle with actor-preset

## v0.6.22 (2026-05-09)

- feat: apply global decimals + per-cell override to custom layout
- fix: add px-2 pt-1 padding to IframeWidget title/icon row

## v0.6.21 (2026-05-09)

- fix: remove showTitle/titleAlign from MediaplayerWidget — track title always visible
- feat: convert MediaplayerWidget + 8 more widgets to DARSTELLUNG/ERWEITERT template
- fix: HeaderWidget subtitle toggle and title alignment
- feat: convert HeaderWidget, GroupWidget, ButtonWidget to DARSTELLUNG/ERWEITERT template
- feat: convert HtmlWidget and DatePickerWidget to DARSTELLUNG/ERWEITERT template
- feat: convert IframeWidget and JsonTableWidget to DARSTELLUNG/ERWEITERT template
- feat: convert TrashWidget and TrashScheduleWidget to DARSTELLUNG/ERWEITERT template
- feat: ImageWidget template compliance — titleAlign, title/icon row on image, WidgetIcon in placeholder
- feat: add showTitle/showIcon/titleAlign/WidgetIcon to CameraWidget (all layout states)
- feat: add showTitle/showIcon to all evcc layouts (battery, production, consumption, loadpoints, compact, no-connection)
- fix: calendar visFields removed from layout section; iconSize uncapped; no-sources shows title/icon
- fix: add title/icon to calendar minimal layout; cap header icon size to 14px
- feat: add showTitle/showIcon/titleAlign to calendar, evcc, camera, image widgets
- feat: convert WeatherWidget to unified DARSTELLUNG panel
- feat: convert ClockWidget to unified DARSTELLUNG panel
- feat: convert HttpRequestWidget to unified DARSTELLUNG panel
- feat: convert ButtonWidget to unified DARSTELLUNG panel
- feat: convert ChipsWidget to unified DARSTELLUNG panel
- feat: convert StateImageWidget to unified DARSTELLUNG panel
- feat: convert BinarySensorWidget to unified DARSTELLUNG panel
- feat: convert WindowContactWidget to unified DARSTELLUNG panel
- feat: convert FillWidget to unified DARSTELLUNG panel structure
- feat: convert AutoListWidget to new Darstellung/Erweitert panel structure
- fix: title position not applied in ListWidget
- feat: convert ListWidget to new Darstellung/Erweitert panel structure
- fix: show title/icon in EChartsPresetWidget no-preset placeholder
- feat: convert EChartsPresetWidget to new Darstellung/Erweitert panel structure
- feat: convert EChartWidget to new Darstellung/Erweitert panel structure
- feat: convert ClimateWidget to new Darstellung/Erweitert panel structure
- fix: title position not applied in ChartWidget
- feat: convert ChartWidget to new Darstellung/Erweitert panel structure
- feat: convert GaugeWidget to new Darstellung/Erweitert panel structure
- feat: convert ValueWidget to new Darstellung/Erweitert panel structure
- feat: convert ThermostatWidget to new Darstellung/Erweitert panel structure
- fix: define iconSize in SliderWidget
- fix: use iconSize for WidgetIcon in SliderWidget
- feat: convert SliderWidget to new Darstellung/Erweitert panel structure
- fix: use CompactIcon (custom icon) in all DimmerWidget layouts
- feat: convert DimmerWidget to new Darstellung/Erweitert panel structure
- fix: decouple icon visibility from title visibility in default layout
- feat: convert SwitchWidget to new Darstellung/Erweitert panel structure
- fix: apply titleAlign correctly in ShutterWidget default layout
- fix: respect showIcon toggle in ShutterWidget across all layouts
- fix: move Name above Widget-Typ, collapse Darstellung+Erweitert by default
- feat: add consolidated Darstellung panel for ShutterWidget
- feat: replace quickButtons with An/Aus toggle in DimmerWidget
- feat: add quickButtons (Schnellwahl) to DimmerWidget

## v0.6.20 (2026-05-08)

- fix: rename G-button label from 'G' to 'Global' across all widgets
- fix: invert shutter slider direction when showClosedPercent is enabled

## v0.6.19 (2026-05-08)

- fix: swap decimals input and G-button order — value first, button second
- feat: add global decimals setting with per-widget G-button override for list widgets
- feat: add global decimal places support to thermostat widget
- feat: add global decimal places support to climate widget

## v0.6.18 (2026-05-08)

- feat: add global decimal places support to value, chart and echart widgets
- feat: global default decimal places with per-widget override

## v0.6.17 (2026-05-08)

Release v0.6.17

## v0.6.16 (2026-05-07)

- feat: add colSpan to custom grid component cells for dimmer slider sizing

## v0.6.15 (2026-05-07)

- fix: create config.popup-config object in onReady

## v0.6.14 (2026-05-07)

- feat: replace curated icon grid with IconPickerModal in AdminEditor tab settings
- feat: replace curated icon grid in tab settings with full IconPickerModal

## v0.6.13 (2026-05-07)

- feat: allow URL datapoint in IframeWidget
- fix: show target temp when targetDatapoint is configured

## v0.6.12 (2026-05-07)

- fix: ClimateWidget icon, icon size, title align, layouts, humidity icon, last-change
- feat: add ClimateWidget (Raumklima)

## v0.6.11 (2026-05-07)

Release v0.6.11

## v0.6.10 (2026-05-06)

Release v0.6.10

## v0.6.9 (2026-05-06)

Release v0.6.9

## v0.6.8 (2026-05-06)

Release v0.6.8

## v0.6.7 (2026-05-06)

- fix: escape quotes in JSX text to satisfy no-unescaped-entities lint rule

## v0.6.6 (2026-05-06)

- feat: reset-to-type-default button in click action editor
- fix: type-default popup-view follows admin changes for unmodified widgets
- fix: auto-set type-default popup-view on first editor open
- feat: allow per-widget opt-out of type-level popup default

## v0.6.5 (2026-05-06)

- fix: chart in popup-view with {{dp}} now auto-detects and loads history

## v0.6.4 (2026-05-06)

- fix: center popup body content horizontally and vertically

## v0.6.3 (2026-05-06)

- feat: SliderWidget Bar-Stil (custom div-Slider, pointer events, barSize %)

## v0.6.2 (2026-05-06)

- fix: route HttpRequestWidget fetch through /proxy to bypass CORS

## v0.6.1 (2026-05-06)

- feat: AdminPopups 2-column layout (views left, type-defaults right)
- feat: remove width cap from Admin Widgets and Popups pages
- Revert "feat: popup uses full width, grid scales to fill container"
- feat: popup uses full width, grid scales to fill container

## v0.6.0 (2026-05-06)

- fix: add 24px padding buffer to popup naturalMinWidth
- feat: auto-size popup to content width
- refactor: replace legacy popup-* click action kinds with popup-view+builtin
- feat: allow direct editing of builtin views in super-admin mode
- feat: super-admin mode via secret URL key for builtin view protection
- feat: restore deleted standard popup views
- feat: auto-fill popup placeholder options + show all keys in toolbar
- fix: always show {{dp}} placeholder pill in view editor toolbar
- feat: show all used {{key}} placeholders in popup view editor toolbar
- feat: generalize popup placeholder substitution to all widget options
- feat: standard views read-only — copy-only workflow
- feat: popup phase 2 — {{dp}} substitution + predefined standard views
- refactor: remove popup groups, expose popup-view directly in click action
- feat: grid-based popup view editor with drag/resize positioning
- feat: popup views as standalone mini-dashboards (Phase 1)
- feat: implement 3-level popup configuration system

## v0.5.90 (2026-05-06)

- chore: delete unused AddWidgetDialog.tsx, fix stale comment in widgetRegistry
- fix: show hint for selected DP template (was only showing for further-widgets)
- feat: add hint texts to all DP_TEMPLATES, show hint for both template and further-widget selection
- feat: merge related templates in ManualWidgetDialog
- feat: move mediaplayer to further widgets (remove from DP_TEMPLATES)
- fix: dialog step1 wider (max-w-5xl), flex layout — only template grid scrolls
- fix: move further-widget hint outside scroll area to avoid layout shift and scrollbar
- fix: reserve space for "Erkannt als" line to prevent layout shift
- fix: remove inline hint from further-widgets to prevent scrollbar/layout shift
- fix: use visibility instead of minHeight for hint area to prevent scrollbar
- fix: reserve hint space in ManualWidgetDialog to prevent layout shift on double-click
- feat: double-click on widget in ManualWidgetDialog advances to step 2
- fix: widget naming in ManualWidgetDialog — template label as default title, full labels + hints for further widgets

## v0.5.88 (2026-05-06)

- feat: button widget — add custom layout support
- fix: apply iconSize in button compact layout
- fix: button widget — show title, hideable icon, no datapoint field
- feat: add button widget type (layout group, click-action only)

## v0.5.87 (2026-05-06)

- feat: httpRequest widget — remove card layout, add custom grid support
- fix: hide datapoint field for httpRequest widget
- feat: add HTTP-Aktion widget (GET/POST button)

## v0.5.86 (2026-05-05)

- feat: add FilePicker (image/*) for local ioBroker files in image config fields

## v0.5.85 (2026-05-05)

Release v0.5.85

## v0.5.84 (2026-05-05)

- fix: GroupWidget fitHeight bottom padding with non-default gridGap
- fix: GroupWidget fitHeight scrollbar with small gridGap

## v0.5.83 (2026-05-05)

Release v0.5.83

## v0.5.82 (2026-05-05)

- fix: PortalDropdown re-clamps on submenu expand to prevent viewport overflow

## v0.5.80 (2026-05-05)

Release v0.5.80

## v0.5.69 (2026-05-03)

- docs: README.md wiederherstellen mit Changelog seit v0.5.17
- feat: ShutterWidget — Option '% geschlossen anzeigen'
- feat: EvccWidget — optimistic UI für Modus und Ziel-SoC am Ladepunkt
- fix: WeatherWidget — entferne Hinweis "eigener Sensor"
- fix: MediaPlayer — Alexa Mute via Volume=0 (muteViaVolume)
- feat: MediaPlayer — Cover volle Höhe, Lautstärke-Redesign, Geräteerkennung mit echtem Namen
- feat: MediaPlayer-Widget — Icon, responsives Layout, mobile-vertikal, Chip-Reihenfolge
- feat: Klick-Aktion — neue Popups, Auto-Select, Schließen-Fix
- fix: Klick-Aktion — Tab-Navigation + Auto-Select für Dimmer/Thermostat
- feat: Widget-Klick-Aktion — Popups + Navigation per Widget konfigurierbar

## v0.5.66 (2026-05-03)

- feat: ShutterWidget ÔÇö Option '% geschlossen anzeigen'
- feat: EvccWidget ÔÇö optimistic UI f├╝r Modus und Ziel-SoC am Ladepunkt
- fix: WeatherWidget ÔÇö entferne Hinweis "eigener Sensor"
- fix: MediaPlayer ÔÇö Alexa Mute via Volume=0 (muteViaVolume)
- feat: MediaPlayer ÔÇö Cover volle H├Âhe, Lautst├ñrke-Redesign, Ger├ñteerkennung mit echtem Namen
- feat: MediaPlayer-Widget ÔÇö Icon, responsives Layout, mobile-vertikal, Chip-Reihenfolge
- feat: Klick-Aktion ÔÇö neue Popups, Auto-Select, Schlie├ƒen-Fix
- fix: Klick-Aktion ÔÇö Tab-Navigation + Auto-Select f├╝r Dimmer/Thermostat
- feat: Widget-Klick-Aktion ÔÇö Popups + Navigation per Widget konfigurierbar

## v0.5.65 (2026-05-03)

- feat: ShutterWidget ÔÇö Option '% geschlossen anzeigen'
- feat: EvccWidget ÔÇö optimistic UI f├╝r Modus und Ziel-SoC am Ladepunkt
- fix: WeatherWidget ÔÇö entferne Hinweis "eigener Sensor"
- fix: MediaPlayer ÔÇö Alexa Mute via Volume=0 (muteViaVolume)
- feat: MediaPlayer ÔÇö Cover volle H├Âhe, Lautst├ñrke-Redesign, Ger├ñteerkennung mit echtem Namen
- feat: MediaPlayer-Widget ÔÇö Icon, responsives Layout, mobile-vertikal, Chip-Reihenfolge
- feat: Klick-Aktion ÔÇö neue Popups, Auto-Select, Schlie├ƒen-Fix
- fix: Klick-Aktion ÔÇö Tab-Navigation + Auto-Select f├╝r Dimmer/Thermostat
- feat: Widget-Klick-Aktion ÔÇö Popups + Navigation per Widget konfigurierbar

## v0.5.64 (2026-05-03)

- feat: ShutterWidget ÔÇö Option '% geschlossen anzeigen'
- feat: EvccWidget ÔÇö optimistic UI f├╝r Modus und Ziel-SoC am Ladepunkt
- fix: WeatherWidget ÔÇö entferne Hinweis "eigener Sensor"
- fix: MediaPlayer ÔÇö Alexa Mute via Volume=0 (muteViaVolume)
- feat: MediaPlayer ÔÇö Cover volle H├Âhe, Lautst├ñrke-Redesign, Ger├ñteerkennung mit echtem Namen
- feat: MediaPlayer-Widget ÔÇö Icon, responsives Layout, mobile-vertikal, Chip-Reihenfolge
- feat: Klick-Aktion ÔÇö neue Popups, Auto-Select, Schlie├ƒen-Fix
- fix: Klick-Aktion ÔÇö Tab-Navigation + Auto-Select f├╝r Dimmer/Thermostat
- feat: Widget-Klick-Aktion ÔÇö Popups + Navigation per Widget konfigurierbar

