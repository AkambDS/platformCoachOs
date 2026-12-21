# Change Log — 2026-12-21

Fix for "login fails after a deploy until nginx is restarted". **Ops only:** nginx config and
deploy/health scripts. No app code, no database changes (no migrations), no rebuild needed.

| Part | Change | Reaches prod users? |
|---|---|---|
| **A** | nginx finds the backend at request time, so a recreated backend is picked up without a restart | Yes (login keeps working after every deploy) |
| **B** | Deploys reload nginx automatically; new `make reload-nginx` | No (operator only) |
| **C** | Health check makes a real API call through nginx; gunicorn start-up line no longer a false warning | No (operator only) |

---

## What happened (2026-12-21)
After deploying the 2026-12-18 changes with `docker compose -f docker-compose.prod.yml up -d --build`,
`make health` said HEALTHY, but **nobody could log in** ("Login failed. Check your credentials").
Restarting nginx fixed it.

**Why:**
- `nginx/nginx.conf` had `upstream backend { server backend:8000; }`. nginx looks that name up
  **once, when it starts**, and keeps the backend container's IP address.
- `up -d --build` **recreated** the backend container, and Docker gave it a **new IP**. nginx
  wasn't recreated (it had been up 4 weeks), so every `/api/` call went to the old, dead
  address and got a 502.
- The pages still loaded, because nginx serves them itself, so only API calls failed. The login
  page shows any error as "Check your credentials".
- The health check tested only `/`, `/login` and `/client-portal`, which are pages nginx serves
  itself, so it missed the problem.
- `make deploy-safe` had the same gap: it restarted nginx only when `nginx/` itself had changed.

---

# Part A — nginx looks up the backend at request time

`nginx/nginx.conf`:
- Removed the `upstream backend` and `upstream onlyoffice` blocks.
- Added `resolver 127.0.0.11 valid=10s ipv6=off;`, which is Docker's internal DNS, and `resolver_timeout 5s;`.
- Main server: `set $backend_up http://backend:8000;`. All 7 `proxy_pass http://backend;` lines
  are now `proxy_pass $backend_up;`. The variable is what makes nginx look the name up at request
  time; the result is cached for 10 s. The request URI is passed through unchanged, as before.
- OnlyOffice server (:8443): the same pattern with `$onlyoffice_up` (`http://onlyoffice:80`).
- Side benefit: nginx now starts even if the backend or OnlyOffice is down. Before, it refused to
  start with "host not found in upstream".

---

# Part B — Deploys reload nginx

- `ops/deploy.sh` (`make deploy-safe`): in prod, after the backend is up, it runs
  `nginx -s reload` whenever the backend was rebuilt or the compose file changed. If the reload
  fails, it prints the restart command.
- `Makefile`:
  - `make deploy` and `make deploy-backend` end with `nginx -s reload`;
  - new **`make reload-nginx`** runs `nginx -t`, then `nginx -s reload`. Reload has zero downtime,
    and if the test fails nothing is reloaded. Use it after any manual `docker compose … up -d --build`.

---

# Part C — Health check calls the API

`ops/postdeploy_health.sh`:
- New section **"API (through nginx → backend)"**. It sends a GET to `/api/auth/login/`, which
  must answer with **JSON from Django** (405 Method Not Allowed). nginx's own 502/504 pages and
  the SPA fallback are HTML, so they fail the check.
  - It retries for about 60 s after a restart.
  - A failure is a **hard fail** (❌), with the reload command printed.
  - Local stack: `http://localhost:8000/api/auth/login/` (direct, no nginx locally).
- Backend log scan ignores the `[entrypoint] Starting: gunicorn … --error-logfile -` line, which
  was reported as "1 warning" on every deploy.

---

## Tests (local, 2026-12-21)
- **nginx 1.25-alpine (the prod image) with a stand-in backend container.** The backend was
  recreated with a new IP (172.21.0.2 → 0.4) without restarting nginx:
  - **old config: 502**, which reproduces the incident;
  - **new config: answered correctly**;
  - `nginx -t` passes; the SPA is still served; nginx started without OnlyOffice running.
- **Health check, local stack:** the API line passes (405, `application/json`), and the result is
  HEALTHY with no warnings. The check logic **fails** on an HTML 200 (SPA) and on a dead address.
- **Scripts:** `bash -n` passes on both; `make -n deploy` shows the reload step.
- Not run on EC2. The `make reload-nginx` step below is the prod test.

## Deploy
Nothing to rebuild. On EC2:
```
git pull
make reload-nginx      # nginx -t, then reload (no downtime)
make health            # new "API (through nginx → backend)" line → ✅
```
If `nginx -t` fails, nginx keeps the old config and nothing changes. Send the output.

Also record what's running, so `make deploy-plan` works next time:
```
git rev-parse HEAD > .deploy_state_prod
```

## Post-deploy checks
1. `make health`: HEALTHY, with the API line ✅.
2. Log in at https://coachos.rass-consulting.com/login.
3. On the next backend deploy, login keeps working without touching nginx.

## Rollback
`git checkout c3fbf95 -- nginx/nginx.conf && make reload-nginx`, or, before `git pull`, just
don't pull. There are no images or database changes to roll back.
