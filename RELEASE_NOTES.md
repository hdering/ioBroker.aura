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
- fix: Popups - the auto-close time no longer starts over whenever the widget that opened the popup gets a new value, so a popup of a frequently updated widget now closes on time
- fix: Dynamic list - with "Remove entries no longer found" the last entry is now removed as well once nothing matches any more; it used to stay in the list as a row with raw placeholders
- feat: eCharts - a chart on a hidden tab or section no longer keeps running in the background: its frame is unloaded and the chart reloads when you return; the new option "Keep alive (no reload)" keeps it loaded as before
- fix: Page assistant - the cameras template now finds eufy cameras of the eusec adapter (live stream, wake-up, battery) and the cameras configured in the cameras adapter; it used to find no camera at all (#1089)
