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

- feat: Energy flow - nodes can hang behind another node ("Connected to"), e.g. appliances behind a sub-distribution or PV strings behind an inverter; a node without its own datapoint shows their sum, one with a datapoint can show the rest
- feat: Weather - new layout "Effects": an animated sky behind the widget that follows the current weather (rain, snow, sunshine, clouds, fog, thunderstorm, moon and stars at night); can be frozen for slow tablets and is also available behind the custom layout
- fix: Weather - a newly added widget no longer starts with a scrollbar: it is added larger, and the content shrinks to fit its tile
- fix: Weather - freezing rain, snow showers, snow grains and thunderstorms with hail are named instead of shown as "unknown"
- feat: Timer - each value to choose from per event can be opened to set an own value for every target datapoint, e.g. "Dimmed" = switch `true` + brightness `10` and "Bright" = `true` + `60` (#1135)
- fix: Popups - a fullscreen popup fills the screen on older tablets too (browser or WebView before version 108); it shrank to a narrow bar without content (#1139)
- feat: Popups - the close X can be hidden per click action or popup trigger, e.g. for a slideshow as screensaver (#1139)
- feat: Page assistant - in the Weather template the outlook in the middle uses the new layout "Effects": current weather and forecast on an animated sky (#1089)
