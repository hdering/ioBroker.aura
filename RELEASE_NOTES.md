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
- fix: Advanced chart - consumption bars match the selected range (7 days = 7 bars, 1 year = 12 months), and a period picked in the calendar no longer shows an empty day at the end (#1142)
- feat: Install as app - the admin, a layout or a section can be installed as an app of its own with its own name; the app starts on that page and keeps a `?client=` id, and the admin has its own icon (#1149)
- feat: Icon inventory - click a missing icon to see where it is used, with a link to the widget, tab, popup or menu (#1150)
- feat: Icon selection - new source "Used in this project" lists the icons already in use, most used first (#1150)
- fix: Icon inventory - icons of widgets inside groups are now included and preloaded for offline devices (#1150)
- feat: Dashboard editor - sections can be renamed and deleted right in the section bar; deleting warns with a list of the tabs they still contain
- feat: Tabs - new tab setting "Grid fills the screen": the widgets of a single tab share the full width and height, or keep the fixed grid, independent of the section (#1147)
- fix: Install as app - the home screen icon now also shows on iPhone and iPad behind a login or a self-signed certificate (#1149)
- fix: Section title - the text was missing in the stacked view on older iPads (Safari 15)
- feat: Settings - a QR code under the web instance sets up the ioBroker Visu app with the address, the ioBroker.pro account and Aura as the application (#1151)
- fix: Templates (`htmlTemplate`), HTML widgets, charts, the adapter weather and several widgets on one datapoint no longer keep an old value after opening a tab or after a reconnect; a popup trigger no longer opens its popup for a change from before its tab was opened
