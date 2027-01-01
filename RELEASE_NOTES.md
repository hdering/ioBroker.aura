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
- breaking: Coming from 1.0.x - Aura moves into the web adapter (`<web-port>/aura/`). Existing installations keep port `8095` for now: check the web instance at the top of the Aura settings, move your devices, then switch off "Own port (deprecated)". Guide: https://hdering.github.io/ioBroker.aura/anleitungen/move-to-web-adapter (#997)
- breaking: Coming from 1.0.x with a font size other than 100 % - icons and controls now scale with it, so lists may need more height. To get the old look back set Frontend Design - Typography - "Icons & controls" to 100 %
- fix: Update from 1.0.x - a free web instance is now entered automatically, so `/aura/` works right after the update; before, it showed "Aura is not running" until one was chosen (#997)
- fix: Forwarding the old port - a device that does not trust the HTTPS certificate of the web instance stays on a page that explains it and tries again, instead of ending on the browser's error page (#997)
- fix: Forwarding the old port - the device settings now also come along when the web instance asks for a login (web adapter 9.2.1 or newer) (#997)
- fix: Restored installation without its data folder keeps port `8095` instead of being treated as a new one (#997)
- feat: Settings - a note below the web instance says what its HTTPS certificate or login means for wall tablets and kiosks before the own port is switched off (#997)
- feat: Weather - layout "Effects": the sky now follows the theme by default: light colors with dark text in a light theme, a dark sky with white text in a dark theme, by day and at night; the previous look is available as "Sky" = "Natural"
