# SmartCut License Admin

Local-only admin UI for the SmartCut license server.

## Start

```powershell
cd E:\DEV_CONTEXT_PROJECTs\smart-cut-quote-tauri\license-server
npm run admin:ui
```

Open:

```text
http://127.0.0.1:8790
```

## Configuration

The local server reads:

- `ADMIN_SECRET` from environment or `license-server/.dev.vars`
- `LICENSE_ADMIN_API_URL`, default `https://smartcut-license.truyentungoc.workers.dev`
- `LICENSE_ADMIN_PORT`, default `8790`

`ADMIN_SECRET` is used only by the local Node proxy. It is not sent to the browser.

## Features

- Test Cloudflare Worker connection.
- Create license key.
- List license keys.
- Search/filter by customer, key, plan, or status.
- Copy key.
- Revoke key.
