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
- feat: Status overview - firmware updates: HomeMatic IP FIRMWARE_UPDATE_STATE is recognised ("Update available", "Transferring", "Updating"), one row per device instead of two next to UPDATE_PENDING, and a new row button template "Shelly: start firmware update"; row buttons can be limited to datapoints matching a pattern (#1070)
- feat: Image widget - the fixed image URL now serves as default picture while the datapoint is empty or its picture fails to load; an empty datapoint without URL says "datapoint empty" instead of "not configured" (#1071)
- fix: Conditions - a widget hidden with "Reflow" keeps its state when it shows again on the desktop grid: HTML and iFrame widgets no longer reload their page with an empty card in between, charts and other widgets are not rebuilt (#1072)
- feat: Time switch - shows what it switches: the current value of the target datapoint in the header (On/Off, number with unit, "2/3 on" for several targets, a hand when it was changed manually after the last switching), the last and the next switching in the status line, and a marker on the event that switched last / switches next; new options `showTargetState`, `showLastRun`, `showNextRun`, adapter states `timers.<id>.lastRun` / `nextRun` (#1073)
- feat: Status symbols - an own status symbol can now be active by a condition over several datapoints (e.g. valve open AND pump on) instead of one datapoint value; AND/OR and brackets like in conditions, and a symbol may work without its own datapoint (#1074)
