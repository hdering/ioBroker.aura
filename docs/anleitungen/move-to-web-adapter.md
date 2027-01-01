# Moving to the web adapter

[Deutsche Fassung](./umzug-web-adapter)

Aura is reached through a web instance as `<web-port>/aura/`, e.g. `http://192.168.1.10:8082/aura/`. Its own port `8095` is deprecated and will be removed in a coming major version ([#997](https://github.com/hdering/ioBroker.aura/issues/997)).

| | before | now |
| --- | --- | --- |
| Dashboard | `http://<ip>:8095/` | `http://<ip>:8082/aura/` |
| Admin area | `http://<ip>:8095/#/admin` | `http://<ip>:8082/aura/#/admin` |
| MCP (AI access) | `http://<ip>:8095/mcp` | `http://<ip>:8082/aura/mcp` |
| HTTPS, certificate, login | in the Aura instance | from the web instance |
| Web adapter | optional | required (8.0.0 or newer), installed with Aura |

Port and `https://` follow the chosen web instance.

## Who is affected?

| Installation | After the update |
| --- | --- |
| Existing (e.g. stable 1.0.x) | Port `8095` keeps working unchanged until **Own port (deprecated)** is switched off. A free, enabled web instance on the same host is entered as well (from 2.0.1 on), so `/aura/` works right away. The instance restarts once more on its first start |
| New, web instance on the same host | No own port, web instance picked automatically |
| New, no web instance on the host | Own port as before |

## Moving

| Step | |
| --- | --- |
| 1. Check the web instance | ioBroker admin → Instances → Aura → **Web instance (/aura/)** at the top; choose one if the field is empty. Notes about HTTPS and login are shown right below. For the Visu App and remote access use the instance set in `cloud.0` (usually `web.0`) |
| 2. Test the new address | Open `http://<ip>:<web-port>/aura/`, the admin area at `…/aura/#/admin` |
| 3. Move the devices | See the [checklist](#checklist) |
| 4. Switch the own port off | Change a reverse proxy first (see checklist). Section **Aura server** → **Own port (deprecated)** off → confirm → save. The option is gone afterwards |
| 5. Watch the forward | While **Forward the old port (transition)** is on, the log names every device that still comes over `:8095` |
| 6. Switch the forward off | Once the log names no device any more |

## Checklist

| What | Change |
| --- | --- |
| HTTPS of the web instance | Every device has to trust the certificate, see [HTTPS and certificate](#https-and-certificate) |
| Bookmarks | Save the new address |
| Kiosk / Fully Kiosk | Start URL to `…/aura/` (including `?client=…` if set) |
| Home screen app (PWA) | Remove the old app, add it again at the new address |
| Reverse proxy (nginx, NPM, Caddy) | **Before** switching the own port off: target = port of the web instance, whole host (not only `/aura/`), WebSockets on, redirect `/` → `/aura/` only with `$request_uri` – [README: Reverse proxy](https://github.com/hdering/ioBroker.aura#https--reverse-proxy). Behind a proxy the old port does not forward; the page then says what to change |
| AI clients (MCP) | Copy the configuration block from the instance settings again |
| Scripts with links | `navigate.url`, notifications, links in other visualisations |
| Login of the web instance | If it is on, it now applies to Aura as well: after the forward every device sees the login page first, its settings are there afterwards. For kiosk devices without a login add a web instance of its own without authentication (not reachable through the cloud) |

## HTTPS and certificate

If Aura was opened as `http://<ip>:8095/` and the web instance uses HTTPS, the certificate is new to the devices. No device knows the self-signed default certificate of ioBroker. This also applies when the own port already used HTTPS: browsers remember a confirmed warning per port.

| Option | |
| --- | --- |
| Accept the certificate | Before switching the own port off, open `https://<ip>:<web-port>/aura/` once on every device and confirm the warning. Kiosk browsers usually have a setting for it (ignore SSL errors) |
| Valid certificate | Set it in the web instance or put a reverse proxy in front |
| Web instance without HTTPS | Add one for the home network only, e.g. `web.1` on port `8083`, and choose it in Aura |

A device that cannot open the new address stays on the page of the old port. It names the reason and tries again every 10 seconds (from 2.0.1 on).

## Forwarding the old port

With the own port off and **Forward the old port (transition)** on:

| Request to `:8095` | Answer |
| --- | --- |
| Page (browser, kiosk) | On to `<web-port>/aura/` with the same route (`#/…`) and `?client=…` |
| Device settings | Come along: admin views, zoom, datapoint picker, seen messages, dismissed hints. Client ID and device stay (cookie `aura-device`) |
| Open dashboard | Stays connected and moves to the new address by itself after the next Aura update |
| MCP | Error with the new address |
| Everything else (vault, files, proxy) | `410 Gone` |

| Note | |
| --- | --- |
| Default | On for installations that used the own port, off for new ones |
| Same host name | The client ID only comes along when the old and the new address use the same name or IP |
| Admin login | Log in once more |
| Edit history | Undo/redo of the last session stays at the old port |

## Size of switches and icons

The font size now scales icons and controls as well. When updating from 1.0.x with a changed font size, Aura sets their size to 100 % once, so the dashboards look as before. A value of your own stays.

| Goal | Setting |
| --- | --- |
| Controls grow with the font | Admin → Frontend Design → Typography → **Link to font size**; lists then need more height |
| Look as in 1.0.x (e.g. after an update via a version in between) | Admin → Frontend Design → Typography → **Icons & controls** to 100 % |

## Several Aura instances

| | |
| --- | --- |
| Rule | A web instance serves exactly one Aura instance under `/aura/` |
| Second Aura instance | Add a web instance of its own (e.g. `web.1` on another port), or run it without a web instance on its own port |
| Chosen twice | Note below the selection, warning in both logs and in the web log, error in the backend check |

## Problems

| Problem | Solution |
| --- | --- |
| `/aura/` shows "Aura is not reachable here" | Start the Aura instance and choose this web instance in its settings; the page reloads by itself |
| "This device cannot open the new address" | Accept the [certificate](#https-and-certificate); is the web instance running? |
| Kiosk stays on the login page | Use a web instance without a login (see [checklist](#checklist)) |
| Device settings are missing after the login | Web adapter older than 9.2.1: update it |
| Port `8095` is still open after switching it off | No usable web instance on the host – the log names the reason (`opening port 8095 anyway`) |
| "Aura has moved into the web adapter" instead of a forward | The request comes through a reverse proxy that still points at port 8095 |
| Page under /aura/ without live values (behind a proxy) | The proxy only forwards `/aura/` or redirects `/?sid=…` |
| Empty dashboard, widgets with a load error | Instance settings → **Check backend** |
