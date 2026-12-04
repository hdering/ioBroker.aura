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
- fix: Section menu - the open drawer sometimes showed the global theme instead of the layout's own light/dark design (#1067)
- fix: Announcements - output to a Sonos speaker (`sonos.N.root.<IP>.tts`) now plays: Sonos only plays audio files, so Aura sends it the URL of an MP3 of the online voice instead of the text (#1068)
- fix: Section bar - with a menu element (e.g. the clock) the sections only used half of the bar and were cut off although there was room up to the element; they now take all the free width (#1069)
- feat: Status overview - new category "Firmware updates" (off by default): lists devices with a pending firmware update (HomeMatic UPDATE_PENDING, zigbee2mqtt, Shelly, UniFi and similarly named datapoints, plus own patterns) (#1070)
