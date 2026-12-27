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

- feat: Timer - a period that follows its condition can be set to "Do not switch back": it then switches every time the condition becomes true, e.g. a forgotten light goes off whenever there was no motion for 2 minutes (#1134)
- fix: Timer - editing an event while it had switched the light on no longer leaves the light on (#1134)
- feat: Energy flow - every node and the house can have their own click action (open a popup, jump to a tab, open a link …)
- fix: Panels - slides with an embedded page (iFrame, HTML, camera, eCharts preset) can be swiped away on touch devices, using a narrow strip on the left and right edge (#288)
- feat: Panels - return to a chosen panel after an adjustable time without interaction (#288)
- feat: evcc - the charge level of the battery and the vehicles can be shown with up to 2 decimals, in every layout (#1138)
