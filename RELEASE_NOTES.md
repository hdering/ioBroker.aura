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
- feat: HTML - the static HTML field is now the code editor of the CSS & JS tab: syntax highlighting, a Format button (placeholders like `{dp}` stay intact), a live syntax check and suggestions for `aura.` inside `<script>` and `onclick` (#1103)
- fix: Code editor - Escape closes the suggestion list or search panel instead of the whole edit dialog
- fix: Thermostat, Climate - quick +/- taps now add up and the setpoint is written once after the last tap; the new value stays shown until the device confirms it instead of jumping back
- fix: Faster refresh after a wake-up - a dead connection after a long absence is replaced after 1.5 s instead of 3 s
- feat: Page assistant (beta) - new tabs from templates filled with your own devices: a start page, an Energy section (overview, electricity, gas, water), a Security section (batteries) and one tab per room; shows what was found per slot, lets you pick where several match and previews each page at the size of the guidelines; the templates are fetched from GitHub when the assistant opens, so new pages arrive without an update (offline: the last fetched or the built-in ones) (#1089)
- feat: Page assistant - new template "Weather": weather now with the outside sensor, outlook text, key figures, hourly and daily charts of forecast next to measured (#1089)
- feat: Advanced chart - new series source "Weather": the Open-Meteo forecast of a place (temperature, rain probability, precipitation, wind, gusts, pressure, humidity, clouds hourly; high, low, rain, gusts, sunshine per day), 14 days back and 16 ahead, the past optionally as the forecast of the day before - forecast next to measured without a script (#1089)
- feat: Advanced chart - "Max"/"Min" of a history series per calendar day (week, month …): the measured daily high and low as one point per day (#1089)
- feat: Weather - new layouts "Outlook text" (now, next 24 h, rain in 48 h, wind, pressure trend, week in six lines) and "Key figures" (next rain, frost, high, low, gusts, pressure trend) (#1089)
- fix: Weather - without a place of its own the widget uses the one from the ioBroker system settings instead of Munich
- feat: Value - new "Show" setting: the current rate computed from the last 15 minutes ("now", per hour: m³/h, kW), consumption today, yesterday, this/last week, this/last month or this/last year, counted from the meter's history (needs a history adapter on the datapoint, the tile says so when there is none); the page assistant uses it for gas/water today and this month, and for "now" when a meter has no rate state of its own (#1089)
