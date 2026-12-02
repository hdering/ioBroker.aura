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
- feat: Waste collection, waste schedule and calendar now match the static list (bold title, divider line under the header, list-sized row text); the header divider of these widgets and both lists can be switched off in the header dialog
- fix: Appearance - a newly added widget no longer shows "Reset" right away, and resetting keeps the widget type's default icon instead of switching to a different one
- feat: Waste schedule - the compact layout can now place its entries at the top, middle or bottom of the widget (Appearance > Vertical position)
- feat: Typography - the font size now also scales icons and controls (shutter up/stop/down buttons, toggles, checkboxes, +/− and player buttons, circle menus, custom-layout cells, list rows, status symbols, chips, tables, slider thumbs, countdown, timer, alarm and waste bins), not just the text; a separate "Icons & controls" size lets buttons and icons be scaled independently of the text (empty = follows the font size)
- fix: Binary sensor - the icon of the card and minimal layouts is no longer squeezed flat when the tile is too short for a larger font size
- feat: Web component - new option "Fit height to content": the tile grows and shrinks with components that support it (manifest size.autoHeight), e.g. when a section of the component is expanded (#1061)
- fix: Thermostat / Climate - the + and − of the step buttons sit in the middle of the button again instead of near its bottom edge, also in the dial and custom layouts
- fix: Weather - the compact and minimal layouts fill their tile again instead of shrinking to a tiny size (they were sized as if they drew the title row and the forecast)
- feat: Design - each layout or section can now have its own light/dark switching (Design > Theme); set a layout to "Fixed" to keep it dark while the other layouts follow the datapoint or the browser (#1063)
- feat: Appearance - new switch "Fit to content on phone/tablet" for lists and other content widgets: on the desktop they keep the height drawn to match their neighbours, in the stacked phone/tablet view they shrink to their content instead of leaving empty space (#1053)
