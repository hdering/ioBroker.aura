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
- feat: Payback - new widget that works out from lifetime meter readings when a PV system, battery or heat pump has paid for itself: progress bar, savings so far (self consumption and feed-in), expected date and return per year. Several cost items (e.g. a replacement inverter) and corrections for counters that started later; until every required input is there the widget lists what is still missing, and implausible inputs (production below feed-in, a price entered in cent) are pointed out with what to do (#1093)
- fix: Groups inside PIN-protected tabs or sections no longer lose their content when the AI assistant (MCP) deletes or rewrites something elsewhere, or when the editor saves without the protected content loaded. The MCP answer now names every group definition it tidies away
