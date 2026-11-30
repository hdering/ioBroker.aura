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
- fix: Faster start after a long pause on phones - Aura reconnects within about 3 s instead of up to 20 s when the old connection died in the background, and the weather widget shows the last forecast right away until fresh data arrives (#1039)
- feat: Slideshow - the viewer bar has a refresh button that re-reads the folder at once, independent of the rescan interval (#1044)
- fix: iFrame - single-page apps like Paperless-ngx work through the proxy under `/aura/` again: Safari no longer ends on a 404 page after the login, and pages load when the web instance requires a login (#1047)
- feat: Theme - designs and CSS variables can be set separately for light and dark per layout and section, without switching "follow the browser" on and off; a new light/dark switching setting picks fixed, datapoint or browser ("fixed" hides the sun/moon button). Layout designs now also apply while the theme follows the browser (#1048)
- feat: HTML widget - new "Fill tab" switch under "Look", as with the iFrame: the widget covers the whole tab area (#1050)
- fix: Popup designer - custom CSS (e.g. a custom font) now also applies to the popup canvas in the admin when "also apply in the editor" is on, as in the dashboard editor (#1052)
- fix: Less load on large installations, especially with the jsonl database - the idle-state summary and the idle-return countdown no longer scan the whole object database several times a minute
- fix: Selection - the security prompt now also applies to "Selection" cells in the custom layout: a cell that writes the widget's datapoint asks with the widget's prompt, and every selection cell has its own "Security prompt" switch (#1054)
