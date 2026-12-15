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
- feat: Device assistant - a wall thermostat can be inserted as thermostat or as room climate with an adjustable setpoint; datapoints and preview follow the chosen widget type (#1098)
- feat: Custom layout - the chart cell can draw its own history of the widget's main datapoint (time span, line or area, colour, axes, helper lines); "Advanced" turns it into a full chart widget. The device assistant offers this history for recorded readings, e.g. a plug's power (#1098)
- feat: Page assistant - the editor button shows the number of new or changed templates as a badge ("3 new") instead of a small dot (#1089)
- fix: Group - with "keep grid on phone" the children keep their desktop height, only the width is scaled; the group no longer shows a scrollbar on the phone (#1106)
- feat: Grid - new option "Centre grid": on screens wider than the layout the widgets sit in the middle instead of on the left; the editor stays left-aligned (#1104)
- feat: Control centre - new widget lists every timer and countdown of the dashboard in one place, whatever tab, popup or device card it sits on: next switching, on/off switch, start/pause/stop and +5 min for countdowns, grouping by kind, room or place, tap to jump to the widget; skip a timer's next switching, pause one timer until a chosen time, or pause all timers (holiday, party, visitors) until a time or until resumed - countdowns keep running, paused timers resume by themselves and nothing missed is caught up. New page Admin > Control centre: release scripts to switch them there (pause all stops the running ones and starts them again), and create timers and countdowns without putting a widget on a tab (#1096)
- feat: Timer - announcements per event can also be written to datapoints ("Output to datapoints" as in Admin > Announcements), e.g. an Alexa `Commands.speak`, `sayit.0.tts.text` or a Sonos speaker, with volume and optionally only there (#918)
- feat: Announcements - "Find speakers" next to "Output to datapoints" lists Alexa devices by name, Sonos speakers, SayIt and other `media.tts` datapoints to tick on and off; a free datapoint still works (Admin > Announcements and Timer, #918)
