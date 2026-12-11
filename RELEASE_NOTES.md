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
- feat: Editor - new "Add device" assistant (beta, detection still in progress - feedback in #1098): pick a device from ioBroker (filter by room, function or name), Aura detects what it can do from the roles of its datapoints (ioBroker type-detector) and inserts it as one finished tile with all datapoints filled in - side values such as humidity go into the header, a window contact becomes the window badge; readings can also go into the header and further switches into the status row ("One widget"), or every part becomes a tile of its own ("Separate widgets"); devices with several equal functions (e.g. two relays) start as a group. The device list is cached for the session and reloaded with "Refresh". Homematic devices are recognised by their channel types: floor heating valves show as read-only sensors named after their channel, window handles and water sensors are found, the CCU virtual keys and service values are left out (#1089, #1098)
- fix: Overview - "widget references to missing DPs" no longer lists separator rows of a list (`divider:1`), and a URL typed into a datapoint field (e.g. a chip's write DP) is shown as "URL instead of a datapoint" rather than as a missing datapoint
- fix: Datapoint picker - when a search only matches states of inactive instances (adapter disabled or not marked enabled), the empty list now says how many matches are hidden and in which instances, with a button to show them, instead of just "No results"
- feat: Door lock - new preset "Nuki (nuki-extended)": "Detect device" fills in lock state, commands (`_ACTION`), battery level, last action and, if a Nuki door sensor is paired, the door contact; the "last action" line now shows the name of a numeric value (e.g. "Open" instead of "3"), and battery percentages found by the detection now warn when low (#1092)
