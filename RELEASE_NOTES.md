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

- fix: Install as app - Aura can also be installed as an app when the web adapter requires a login; the browser got the login page instead of the app manifest (#1140)
- feat: Tab bar and section menu bar - "Hide scroll bar" now also works on tablets, not only on phones (#440)
- feat: Page assistant - new template "Rooms": one page per room from the rooms and functions in ioBroker, with a status band (temperature, humidity, windows, lights, motion, faults), lists for lights and shutters, thermostat, climate history and media player; the pages fill the screen from a 1280 x 800 tablet upwards and use two columns below that (#1089)
- feat: Page assistant - no longer marked as beta (#1089)
- feat: Page assistant - pages made with it can be updated when their template gets a newer version: the assistant lists them, builds them again with your datapoints and shows the old and the new page; pages you edited are only replaced if you say so, otherwise the new page becomes a tab of its own, and a version can be skipped. Works for pages created from this version on (#1089)
- feat: Weather - layout "Effects": the sky is brighter by day, above all in sunshine; night, fog and thunderstorm keep their dark sky
