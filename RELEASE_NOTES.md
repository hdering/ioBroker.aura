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
- fix: Amortisation - copying a tile together with the tiles that read its settings now links the copies to the copied tile instead of the original
- feat: Status overview - the widget settings now point out datapoints shown twice (as an alias and as the adapter's original), with one click to hide either side (#1120)
- fix: Widget settings - widgets with a text size of their own (calendar, JSON table, history table, adapter logs, adapter status, weather, feed ticker) no longer show a second "Font size (px)" that did the same; the mirror no longer offers one, it takes the size of the widget it shows (#1130)
- fix: Payback - widget settings no longer show the electricity price as missing when it comes from a datapoint (#1093)
