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
- feat: Add device - each suggested part can be placed by hand: as its own tile, in the header, in the status row, as a badge on the corner or as the window badge of the first tile; a reading can now also go into the status row or onto a corner badge as a value (#1098)
- feat: Add device - live preview of the widget or group that will be inserted, with the device's current values; the dialog is wider for it (#1098)
- feat: Status symbols - two new click actions: "Enter a number" opens a number field with minus/plus (min, max and step from the entry or the datapoint), "Choice" opens the list of values (common.states or own); with display "value" a choice shows its text (#1098)
- feat: Add device - settings of a device that have no function of their own (a run time such as the zigbee `countdown`, values with fixed choices such as `power_outage_memory`) are offered unticked and go into the status row as number field or choice (#1098)
