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
- feat: Fill level - charge, discharge and connection status can match an exact value ("equals ..."), e.g. a status datapoint where 1 = charging and 2 = not charging
- fix: Admin login behind the web adapter with authentication (Basic, login page, OAuth/OIDC) no longer loops back to the PIN prompt - the session token now travels in its own `X-Aura-Token` header instead of `Authorization` (#1082)
- feat: Widgets - own CSS class names per widget (Edit → Advanced → "Own CSS classes"), several separated by spaces, to target one or several widgets from custom CSS (#1083)
- feat: CSS & JS - code editor with syntax highlighting, live syntax check (errors underlined in red), bracket matching, search & replace and suggestions for Aura CSS classes, theme variables, own widget classes and the window.aura API; "Format" button (Shift+Alt+F) tidies and indents the code (#1084)
- fix: Editor - resizing or moving the lowest widget at the bottom of the page no longer makes the page jump and the widget shrink further than the mouse moved (#1085)
- feat: Editor - widget size can be entered in grid cells (Edit → Advanced → width / height, with − / + buttons); widgets that would be covered move down, fields that a setting controls (content auto-height, mirror "Same size as source", folded widget) are greyed out with the reason (#1086)
- fix: Lists - name tokens like `{{parentname}}` no longer stay unresolved after the connection dropped (e.g. phone waking up); names that could not be read are fetched again on reconnect (#1088)
- feat: PIN protection for single widgets (widget menu "Access protection", using the named PINs from Access protection): "Protect the display" shows only a padlock until the PIN is entered - title, datapoints and settings stay in the adapter vault; "Protect the controls" keeps the widget visible but asks for the PIN before switching, pressing or adjusting it (also in its click popup), optionally only for chosen actions (e.g. only switching on, only opening a shutter, single enum values) or chosen datapoints (list rows by name), open for a few seconds / until the tab changes / until reload; covers every control of the widget, including camera buttons and intercom, scenes, status overview actions, script and adapter actions, announcements, timer schedules, group switching and writes from HTML widgets and web components
- feat: Admin - "Access protection" (named PINs and everything that uses them) is now a main menu entry of its own instead of a part of Layouts; old links still lead there; a new "Protected widgets" list shows every widget with a PIN of its own, popups included - display PIN, control PIN with the guarded actions or datapoints and how long it stays open, alarm keypad - with a jump to the widget in the editor
- fix: Calendar - events that have already ended disappear within a minute instead of staying until the next refresh (default every 30 minutes)
- feat: Admin - the "Load times" page is no longer in the Aura admin menu, and its "Performance diagnostics" settings are hidden in the instance configuration; measuring and the Load times widget are unchanged
- fix: Widgets - texts the widgets draw themselves (empty and loading notes, status lines, buttons, tooltips, fallback labels, relative times and dates) now follow the frontend language; many were always German, e.g. adapter status, script status, adapter logs, load times, shutter, camera, timer, status overview, bins, iFrame and list filters. The widget editor is translated as well: every settings panel of the edit dialog, the custom layout and condition editors, list, filter and sort editors, widget type names and hints
- fix: Web components - components now speak the language of the Aura frontend (`systemLang` is the frontend language, not the ioBroker system language), and switch along when it changes
