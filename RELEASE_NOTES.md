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
- fix: Editor - "Add device" assistant: classic Homematic dimmers (HM-LC-Dim1T) come out as one dimmer instead of three, and the HmIP-DLD door lock is recognised as a lock (#1098)
- fix: A new ioBroker or a re-created Aura instance on the same address no longer shows (and saves) the dashboard of the previous installation that the browser still had cached (#1099)
- feat: Editor - "Add device" assistant: several devices can be inserted at once - tick them in the list (or "Select all shown" with a room, function or search filter), each comes with its suggested widgets, or with the choice made for it when it was opened (#1098)
- feat: Editor - "Add device" assistant: "Suggestion wrong?" prepares a feedback text for issue #1098 to copy - adapter, model, channel types, roles and the current choice, without serial numbers or names; nothing is sent (#1098)
