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

- fix: Web adapter extension - the local socket is no longer created in `iobroker-data`, where it made the ioBroker backup report an error (#1141)
- feat: Weather - layout "Effects": new option "Sky" with the choice "Bright": light colors and dark text by day in any weather, so rain and thunderstorm no longer stand out dark on a light dashboard
- feat: Editor - "Copy / move …" can also place a widget as a mirror: the target shows the original live instead of an independent copy
- feat: Device assistant - the layout of each widget can be chosen before inserting, with live preview; the dialog uses the full window width
- fix: Thermostat, shutter and selection field - layout "Circle menu": values in the header no longer overlap the status symbols
- fix: Page assistant - the "New" / "Changed" mark of a template stays until it is confirmed (per template or all at once) instead of disappearing after the first opening (#1089)
