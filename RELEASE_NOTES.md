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
- feat: Timer - daily period from a time or sun event to a time or sun event, e.g. sunset to sunrise; a period that follows its condition can keep the target on for an off delay (light on motion at night) (#1117)
- feat: Chart (advanced) - energy bars from a power value: with the consumption aggregation a series can read a datapoint in W and shows kWh per hour, day, week or month; works in formula series too, e.g. battery efficiency per month (#1093)
- fix: Automation hub - the dialogs of a timer or countdown edited in the hub (new event, special days, duration) opened behind the editor and could not be used (#1118)
- feat: Fill tab - new option "Keep edge margin": the widget keeps the margin the other tabs have around their widgets instead of running edge to edge up to the menu, adjustable in px; also in fullscreen popups (#1119)
- fix: Timer, countdown and announcement actions are now logged at debug level instead of info, so routine switching no longer fills the log
- fix: Batteries - X-Sense detectors (xsense adapter) are now recognised by their model, so their battery type is filled in automatically; each detector is its own device instead of all of them being grouped under the base station (#1120)
- feat: Map - a track from the history can now come from two separate datapoints for latitude and longitude (places, Life360, vehicle adapters), no helper script needed; values written within 2 s make one point, and a value that did not change keeps its last reading (#1121)
- feat: Energy flow (evcc) - works without evcc from any meter: with no house consumption datapoint the widget calculates it from PV, grid and battery minus the charging points, e.g. for a Shelly 3EM that only measures the grid (#629)
- feat: Distribution chart (energiebilanz) - new entry option Sign: only the positive or only the negative part of a signed power value, so one grid or battery datapoint gives import and export or discharge and charge as separate segments
- feat: List - new option "Rows as boxes" for the standard layout: every row becomes a rounded box with its icon in a circle, and the boxes share the widget's height - a compact status panel like energy manager / optimiser / battery
- feat: Energy flow (evcc) - new layout "Flow with consumers": the house in the middle, PV, grid and battery around it, charging points and your own metered consumers below, with running dots and state-of-charge rings; the charging point cards below can be switched off. The "Flow only" layout stays as it was
- feat: New widget "Energy flow" - the house in the middle and any number of nodes around it (PV, grid, battery, consumers), each a power datapoint on a side of your choice, ordered by the list, with state-of-charge rings and optional daily values; works with any adapter and can take its nodes over from evcc (incl. charging points) or another detected energy adapter; the diagram can be placed at the top, centre or bottom of the tile and left, centre or right (or spread over the full width)
- feat: Status overview - new layout "Columns": compact rows side by side, one counter per category; tapping a light switches it off, "All off" switches off all of them
- feat: Status overview - new layout "Big figure": the number of hints as one large figure, e.g. for weak batteries

- feat: The evcc widget is now called "evcc - Charging & energy" in the widget catalog, so it no longer mixes up with the new "Energy flow" widget
- fix: Timer - times are now computed in a configurable time zone (instance settings "Time zone"); a server running in UTC (e.g. Docker) ended a range "until 23:00" at midnight local time. The event dialog warns when the adapter and the device use different time zones and adopts the device's zone with one click (#1124)
- feat: Control center - timer rows now show the last and the next switching with value and reason, plus the current state of the switched datapoint; every field (type icon, state, last/next switching, reason, place) can be switched on or off (#1122)
- fix: Timer - a range that follows its condition (e.g. sunset to sunrise) now takes effect at once when it is created, edited or switched on while it is running, instead of waiting for its next start (#1122)
- feat: Page assistant - new template "Energy flow" in the Energy group, laid out like the energy overview from the forum: on the left the power bar over current production/consumption and today's balance, the power curve below; on the right the energy flow around the house and - with evcc - a car card (picture, charge level, range) next to boxes for optimisation and home battery; it takes PV, grid, house and battery from any adapter (evcc, Shelly 3EM, inverter scripts), each asked only once (#1089)
- feat: Page assistant - every datapoint in step 2 now has a short line saying what it should be: a power value with its unit and signs (grid + import / - feed-in, battery + discharging / - charging), a meter reading that only counts up and what AURA computes from it, the kind of device or the adapter; templates can give their own text (#1089)
