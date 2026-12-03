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
- feat: Icon picker - upload your own icons (SVG, PNG, GIF, WebP) under "Own icons", sorted into folders, and use them in any icon field; they are kept in the instance storage and included in the downloaded backup (#1064)
- feat: Conditions - new effects "Glow" (steady halo, no blinking), "Spin" (clockwise or counter-clockwise, e.g. for a fan icon), "Flip" and "Shake", plus a speed setting (slow / normal / fast, or taken from a datapoint - e.g. the fan level sets how fast its icon turns, 0 stops it) for every moving effect; available on widgets, their title / icon / value, list rows and grid cells (#1065)
- feat: Conditions - six more effects for a widget's title / value, list rows and grid cells: "Colour change" (alternates with a second colour and stays readable), "Heartbeat", "Highlight" (marker behind the text), "Flash on change" (lights up once whenever the value changes), "Alternating text" (shows a second text in turn, e.g. "fertig!") and "Ticker" (scrolls a text too long for its space); the last two on texts only (#1065)
- feat: Conditions of tabs and sections - "Glow" and "Shake" for the whole entry, plus an effect of its own for the label and the icon (every element effect, e.g. a spinning fan icon or an alternating text on the tab) (#1065)
