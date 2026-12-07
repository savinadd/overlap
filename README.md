# Overlap

Overlap helps friends find a time to get together by comparing their availability within an event window.

## Requirements

- Node.js 24 (`nvm use` if you use nvm)

The app uses Node's built-in HTTP server and SQLite. No dependencies or frontend build step are required.

## Run locally

```bash
npm start
```

Open http://localhost:3000 to create an event and share its invite link. The server listens on port 3000 by default. Event and availability data is stored in a local SQLite database in `data/`.

## Project layout

- `server.mjs` — HTTP routes, validation, and SQLite storage.
- `public/` — HTML, CSS, and browser JavaScript.
- `test/` — server integration test, including persistence across restarts.
- `render.yaml` — deployment configuration.

## Checks

```bash
npm run check
npm test
```

Tests use a temporary database and an available local port, leaving your app data untouched.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port; hosting providers usually set this. |
| `DB_PATH` | `data/app.sqlite` beside the server | SQLite file; use a persistent disk path when deployed. |

Set these in your shell or hosting dashboard. The app does not automatically load `.env` files. The database directory and tables are created on startup. `GET /health` checks that the server and database respond.

## Deploy to Render

1. Push this repository to GitHub.
2. In Render, create a **Blueprint** and select this repository. Render reads `render.yaml`.
3. Review the paid Starter service and 1 GB persistent disk, then deploy.
4. Open the service URL, create an event, and test its invite in a second browser. Redeploy and confirm the event is still there.

The configuration runs the checks before starting, uses Node 24, and stores SQLite at `/var/data/app.sqlite` on the persistent disk. Future pushes to the connected branch deploy automatically. Keep one service instance for this SQLite setup. Disk-backed services have a brief interruption during deploys.

Persistent disks require a paid service; Render's free ephemeral storage would lose events on restart or redeploy. See [Render's disk documentation](https://render.com/docs/disks). Any other host with Node 24 and a persistent disk can run the same app with `npm start` and `DB_PATH` set to that disk.

Vercel Functions cannot persist this local SQLite database. Deploying there would require a hosted database and changes to the storage code. See [Vercel's filesystem documentation](https://vercel.com/docs/functions/runtimes#file-system-support).

## Current limits

Anyone with an invite link can view the event and join. Editing access is saved in the browser where someone joined; it does not follow them to other devices. Before relying on the app for important plans, arrange database backups: stop the service before copying the SQLite file, or use a SQLite-aware backup tool.
