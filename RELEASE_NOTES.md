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
- feat: Add device - the device list filters by adapter and device kind, can hide devices that are already on the dashboard (also via aliases) and remembers the filters when pinned (#1098)
- feat: Add device - Fully Kiosk Browser tablets are offered as screen switch and brightness (0-255) with battery and reachability, instead of a socket; volume, screensaver, motion detection and kiosk lock are offered unticked (#1098)
- feat: Add device - devices of many more adapters get fitting widgets: air conditioners with a manufacturer profile (Mitsubishi, Daikin) one air control widget, Open-Meteo one weather widget, evcc the evcc widget, Worx mowers a mow switch with status, Denon/Marantz receivers power, volume and input, eufy cameras motion with battery; values with named states become a choice instead of a slider, sliders take min/max of the datapoint; settings and diagnostics of Alexa, UniFi and BackItUp are no longer offered (#1098)
- feat: Add device - the feedback for #1098 can cover a whole adapter (one section per device kind) and, on request, current values (numbers and true/false only); serial numbers, MAC addresses and names in the datapoint paths are replaced by placeholders, and the text stays below the size of a GitHub comment (#1098)
