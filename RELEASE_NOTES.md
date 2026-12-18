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
- feat: Payback - feedback from testing: choose "paid feed-in", "feed-in without payment" or "no feed-in" (no more hints about a missing tariff or export counter); earlier electricity prices with the date until which they applied; extra values from any datapoint (e.g. CO₂ from the inverter's adapter) and an optional CO₂ factor; results as datapoints under aura.0.payback.<widget> for gauges, fill levels and scripts, computed by the adapter with no browser open; optional recording that values every new kWh at the price of its moment, for dynamic tariffs such as evcc (#1093)
- feat: Payback - "Take from evcc": when an evcc instance exists, one click fills in the electricity price and feed-in tariff (dynamic tariffs included), the grid export counter, the currency and, where evcc's PV meters report energy, the production; a dynamic tariff also switches on recording at the price of the moment. The dialog lists what was filled in and what is still missing (#1093)
- feat: Payback - new layout "Rundskala": the progress as a ring with the percentage and the amount in the middle, split into self consumption and feed-in (#1093)
- feat: Page assistant - templates can now ask step by step (wizard): one question per step, found datapoints preselected, any other one pickable, a summary of what is still open, the preview following every answer. Templates without steps stay as they are (#1093)
- feat: Page assistant - new template "Amortisation" (Energie) as a wizard: system and costs, production counters (only one adapter's counters preselected, so a sum is not counted twice), feed-in, prices (with "Take from evcc"), corrections. The page: investment, paid back, still open, daily average, the payback card, the progress ring, split and per year, production per month (#1093)
- feat: Payback - new layout "Einzelwert" for one figure as a tile (investment, paid back, open, per day, per year, progress, split); such tiles can read another Amortisation widget's details, so they are entered once (#1093)
- feat: Page assistant - test channel (Settings → Editor): the assistant then loads the templates straight from the source on GitHub, unpublished ones included, for trying new templates before they are released (#1093)
- feat: Page assistant - now a wizard from the start for every template: 1. choose templates (with their descriptions), 2. datapoints page by page (what was found is preselected and can be changed, any datapoint can be picked, templates with their own questions ask them here), 3. preview of every page, back to change, then create (#1093)
- feat: Page assistant - new look for choosing templates (cards with symbol and description, grouped by where the pages go, rooms as chips) and for the datapoints (page header with what was found, sections as cards, a status per place, page list with symbols); both steps use the full dialog width, the datapoint sections sit side by side; the preview gets the same page header (widgets, grid, scroll warning) and sits in a card (#1093)
- fix: Adapter - own datapoints no longer stand unconfirmed (ack=false) for days, which the Admin health check reported as commands the adapter never took: theme mode, timer settings, calendar requests, speech volume/mute and the self-clearing navigate/popup/speech datapoints are now acknowledged
- fix: Timer - an astro time with an offset now reads "16:39 (☀↓ +15m)": the shown time already includes the offset, the bracket names the rule; hovering shows e.g. "Sunset 16:24 + 15 min = 16:39" (#1109)
