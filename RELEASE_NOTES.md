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
- fix: Device assistant - only add-on sensors are ticked by their live value; diagnostics such as a zigbee chip temperature stay unticked. Zigbee wireless buttons offer single/double/triple/hold as momentary buttons (not ticked) and show when the last press happened; the HmIP-SLO light sensor also offers average, highest and lowest illuminance and its battery voltage (not ticked); Shelly 3EM phase voltages are named L1-L3 and no longer listed twice; a device whose main tile is unticked keeps its header values on one widget instead of becoming loose tiles, a group wraps after four tiles per row, and a zigbee light group is one light instead of a second one on its hue/saturation (#1098)
