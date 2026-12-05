# AG Caller Backend (GitHub + Render deployment package)

This repository provides AG Caller lookup endpoints and a server-side ParseAPI CNAM bridge.

## Deploy

1. Create a **new public GitHub repository** named `ag-caller-backend` (public is simplest for Render free tier; never place API secrets in this repository).
2. Upload the contents of this folder to the repository root. In GitHub, choose **Add file → Upload files**, drag all files, and commit.
3. In Render, choose **New → Web Service**, connect GitHub, select `ag-caller-backend`.
4. Set runtime Node, build command `npm install`, start command `npm start`; health path `/health`.
5. In Render Environment, add `PARSEAPI_KEY` with the ParseAPI secret key. Do not commit the key.
6. Deploy. Check `https://YOUR-RENDER-SERVICE.onrender.com/health` and expect JSON `{ "ok": true, ... }`.
7. Use the Render HTTPS base URL in AG Caller Settings as its lookup backend URL.

`render.yaml` predefines service configuration; `PARSEAPI_KEY` is intentionally prompted as a secret.

## Endpoints

- `GET /health`
- `GET /lookup?phone=%2B18004633339` — ParseAPI CNAM is queried only for NANP (+1) numbers, as supported by ParseAPI; community/business data may be fallback.
- `POST /report` — submit community business/spam report.

## Limitations and privacy

ParseAPI CNAM listings are not available for every +1 number and don't identify +91 numbers. Free plan Caller ID allowance is 100 CNAM lookups/month (distinct from the general API request quota). A Render free service may sleep while idle. SQLite data on a free instance's ephemeral filesystem can be lost on redeploy/restart; this package is for testing, not production persistence. Do not collect or submit private names without consent. Keep secret API keys only in Render environment variables.
