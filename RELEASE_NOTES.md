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
- feat: Lock - an optional door contact can block locking while the door is open, or ask before locking; the widget shows "Door open" (#1092)
- fix: Add device - zigbee plugs with a countdown (e.g. BlitzWolf BW-SHP15 / TS011F_plug_3) are offered as a socket with power, current, voltage and energy again, instead of a slider on the countdown; a run time in seconds or minutes is no longer offered as a slider, and a slider no longer takes an unrelated number as its actual value (#1098)
- fix: Add device - the feedback names the model of zigbee devices, and "Copy" works over plain HTTP as well (#1098)
