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
- fix: Editor - "Add device" assistant: a Shelly relay with an add-on temperature/humidity sensor is one switch with both values in its header (was a climate tile with the switch in its status row); device profiles now refine single models - the Shelly add-on readings are ticked only when the sensor reports a current value, and the device's own temperature is left out (#1098)
- feat: Door lock - nuki-extended: log of who operated the lock, when and how (app, Nuki Web, keypad code, fingerprint, keypad button, button on the lock, automatic), failed attempts in red; the "last action" line shows the newest entry and opens the log on click. "Detect device" sets the log datapoint (#1092)
