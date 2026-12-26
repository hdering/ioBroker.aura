# Release notes for the NEXT version — English only (the release linter rejects German).
# One bullet per user-facing change; these become the ioBroker changelog, then this
# file is auto-reset to this template on the next stable release. Suggested style:
#   <Widget type> - <what changed>          e.g.  Thermostat - target temperature now shown inline
#   <General / widget-independent change>    e.g.  Tabs can be hidden from the tab bar
#   Settings - <what changed>               e.g.  Settings - add hex color mode for RGB lights
# Issue reference (optional): append (#519) — or paste the full issue URL — and the
# release turns it into a changelog link. release.ps1 also asks per entry.
# Kind (recommended): start the bullet with 'feat:' or 'fix:' - the release turns it
# into the New feature / Bug fix marker; unmarked entries are asked for (or stay unmarked).
# 'breaking:' marks a change users must act on - it becomes the Breaking change marker
# and is listed first (bold in the admin). Use `backticks` for paths, ports, option names.
# Pair it with an upgrade notice in io-package.json common.messages (release.ps1 warns if missing).
# Long list before a stable release: put a '## Summary' block above an '## All changes' heading
# (about 10 bullets, same style). The stable release then puts only the summary into the
# admin news and README; the full list goes to the GitHub release notes. Betas ignore it.
## Summary
- feat: Access protection - sections, tabs and widgets can be limited to ioBroker users and groups, kept server-side; choose "PIN only" (as before), "ioBroker users only" or "Both" on the page or in the start assistant. Needs AURA behind the web instance (`/aura/`) with authentication; the web instance has to restart once after the update (#1091)
- feat: Access protection - per user or group a start layout and read-only, an overview of everything restricted, locked items optionally shown with a padlock (#1091)
- feat: Access protection - trusted devices, ioBroker users and groups can be exempt from a named PIN; the alarm keypad always asks (#1100)
- feat: Timer - own "When on" / "When off" values per target datapoint, conditions "Unchanged for" / "Changed within", height that fits the content and a confirmation before deleting an event (#1132, #1134, #1135)
- feat: Device assistant - more readings to tick: current, voltage, frequency, battery level and voltage, further virtual channels of Homematic IP relays (#1098)
- fix: Backup - the regular ioBroker backup (BackItUp) now includes PINs and protected content; older backups lack them, so create a new one after the update. On Windows hosts copy the folder `iobroker-data/aura.0` by hand
- fix: AURA behind the web instance with "Basic authentication" no longer stays offline without widgets
- fix: Client ID - `?client=` is now also accepted in links to a layout, section or tab (#1136)
- fix: Popups fit into the dialog on small screens; Advanced chart - no more numbers between the value texts of an axis (#1137)
- fix: Status overview - deleted widgets stop watching their batteries; Admin overview - list conditions are no longer reported as missing datapoints (#1131, #1133)
- fix: Smaller fixes for the first start in a new browser, Weather custom layouts, the timer dialog and the card layout of the status overview

## All changes
- fix: Status overview - deleting a widget with a remembered battery list now drops its registration and open entries when the dashboard is saved, instead of watching the batteries for another 30 days; assistant previews register nothing (#1131)
- feat: Access protection - sections and tabs can be limited to ioBroker users and groups, kept server-side like PIN content; per user or group a start layout and read-only (also derived from the ioBroker group permissions). Needs AURA behind the web instance (`/aura/`) with authentication; the web instance has to restart once after the update to load the new extension, if it does not do so itself (#1091)
- feat: Access protection - choose what protects AURA: "PIN only" (as before), "ioBroker users only" (backend only for the ioBroker group administrator, view PINs do not apply) or "Both". "ioBroker users only" can only be chosen while signed in as an ioBroker administrator; resetting the admin PIN in the instance settings switches it back to "Both" (#1091)
- feat: Access protection - a single widget can be limited to ioBroker users and groups (widget menu > Access protection > Visible to), kept server-side like a restricted tab (#1091)
- fix: AURA behind the web instance with "Basic authentication" loaded but stayed offline and showed no widgets - the login now reaches the socket connection too
- fix: A browser opening the dashboard for the first time (incognito, new tablet) shows "Loading dashboard" instead of "No widgets configured" until the configuration is there
- feat: Access protection - new overview as the first part of the page: every section, tab and widget restricted by a view PIN, a control PIN or "Visible to", per layout, filterable by kind (sections, tabs, widgets), layout and ioBroker user or group; what the chosen mode does not apply is struck through, a click opens the setting (#1091)
- feat: Access protection - optional "Show locked items with a padlock": sections, tabs and widgets a user may not see appear with a padlock and "No permission" instead of being left out; the content still stays on the server (#1091)
- feat: Access protection - "Users and groups" shows groups and users in a card each; a group lists its members, a user its groups (#1091)
- feat: Access protection - a hint (and a warning in the ioBroker log) when "Both" or "ioBroker users only" runs without a login at the web instance: no web instance set, the instance missing, or its authentication off. Without a login every viewer is anonymous and nothing restricted by "Visible to" is shown (#1091)
- feat: Start assistant - new step "Login": choose "PIN only", "Both" or "ioBroker users only", with how and where one logs in afterwards and a hint when the web instance asks for no login; applied with the rest on "Apply" (#1091)
- fix: Admin overview - conditions and badges that use a list as their source ("List: any entry", "List: count" ...) are no longer reported as widget references to missing datapoints (#1133)
- fix: Client ID - `?client=` is now also accepted in links to a layout, section or tab (`/aura/#/view/tablet?client=kitchen`); so far it was ignored behind the `#` and the device registered under its own ID (#1136)
- fix: Weather - switching the layouts "Outlook text" and "Key figures" to "Custom" now starts from that layout instead of the generic grid; both blocks are available as components in the custom grid
- fix: Timer - adopting the browser's time zone from the timer dialog on the dashboard now asks for the control PIN of the widget
- fix: Status overview - card layout: the state text no longer loses the bottom of letters such as "g" and "p"; the AI access can calculate the height of this layout again
- fix: Backup - the regular ioBroker backup (BackItUp) now includes the data folder `iobroker-data/aura.0` with the PINs and the content of PIN-protected or restricted sections, tabs and widgets; older backups lack it, so create a new one after the update. On Windows hosts js-controller skips data folders - copy the folder by hand there
- feat: Device assistant - more readings to tick: current, voltage and frequency of metering plugs and switches, the battery level and battery voltage of battery devices, and the further virtual channels of single Homematic IP relays (HmIP-PSM, HmIP-BSM ...) (#1098)
- fix: Popups - a popup view wider than the screen (phone, small window, set popup width) now fits into the dialog instead of running past its right edge and moving sideways: the columns get narrower, on much smaller screens the widgets move below each other (#1137)
- fix: Advanced chart - on an axis with value texts, a level without a text stays blank instead of showing a number with the unit between the texts ("Stage 1", "2.00 Stage", "Stage 3") (#1137)
- feat: Access protection - clearer names for the PIN parts of the page: "Create PINs", "PINs for sections/tabs" and "PINs for widgets"
- feat: Timer - deleting an event now asks first; when the event list is empty, "Add event" is shown even if the button is hidden, so a new event can always be created (#1132)
- feat: Timer - "Fit height to content" (Appearance): the widget grows and shrinks with its events, also only on phone/tablet (#1132)
- feat: Timer - every target datapoint has its own values "When on" / "When off" in one table, e.g. a switch `true` / `false` and the brightness `5` / `0`; "When off" is also written at the end of a period (thermostat `21` / `17`), empty fields behave as before; the settings warn when a value does not fit the type of its datapoint (#1135)
- feat: Timer - event conditions can ask when a datapoint last changed: "Unchanged for" / "Changed within" N minutes, e.g. light off only when the last motion was 10 minutes ago; with "Catch up" the event waits for it (#1134)
- feat: Access protection - exempt trusted devices, ioBroker users and groups from a named PIN: sections, tabs, widgets and controls behind it open there without the keypad, every other device is still asked; a device is chosen from the connected devices, under Access protection > Trusted devices or right at the PIN; the alarm keypad always asks (#1100)
