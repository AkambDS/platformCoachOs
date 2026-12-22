# Change Log — 2026-12-21

Fixes after the 2026-12-17 to 12-21 production incidents: login failing after a deploy until
nginx was restarted (A–C), and celery-beat freezing silently for 4 days (D). No database changes
(no migrations).

| Part | Change | Reaches prod users? |
|---|---|---|
| **A** | nginx finds the backend at request time, so a recreated backend is picked up without a restart | Yes (login keeps working after every deploy) |
| **B** | Deploys reload nginx automatically; new `make reload-nginx` | No (operator only) |
| **C** | Health check makes a real API call through nginx; gunicorn start-up line no longer a false warning | No (operator only) |
| **D** | **Scheduler freeze guard**: database keepalives, a watchdog that restarts a frozen celery-beat and alerts, a container healthcheck | Indirectly (reminders and invoices keep going out) |
| **E** | `make backup` dumps the real database (RDS), not the empty `db` container | No (operator only) |

A–C were deployed 2026-12-21 (commit `dfc47de`). **D needs a backend rebuild**; see "Deploy Part D". E is script-only and ships with D.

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
- *(Follow-up, same day, after the first prod run)* The backend log scan also skips normal web
  request lines with a 1xx–4xx status. Opening Superadmin's **Errors** tab
  (`GET …/errors/ … 200`) was flagged only because the address contains "errors". Request lines
  with a 5xx status are still reported, under "BACKEND 500s", and tracebacks are still flagged.
  Tested on sample lines: the 200 and 404 lines are skipped, while the 500 line and the
  traceback are kept.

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

---

# Part D — Scheduler freeze guard

## What happened (2026-12-17 to 12-21)
celery-beat stopped scheduling at **2026-12-17 01:00 UTC** and stayed silent until it was
restarted by hand on 12-21 at 18:25 UTC. The container stayed "Up" and logged nothing, so no alert
fired; the site health check is itself a beat job, so it froze too.
- Session reminders for Dec 17–21 were never sent.
- No subscription invoices were due in that window.
- Most likely cause: a beat query blocked forever on a dead connection to RDS. This wasn't confirmed.

## Change
- **Prevention** (`backend/config/settings/base.py`): the database connection now uses TCP
  keepalives (`keepalives_idle 60`, `interval 10`, `count 5`), next to the existing
  `connect_timeout 10`. A connection whose other end has vanished now **errors within about
  2 min** instead of blocking. The beat process then exits and `restart: always` brings it
  back. This applies to every process (web, worker, beat), which is harmless for the others.
- **Watchdog** (new `backend/config/beat.py`, `WatchedDatabaseScheduler`): this is
  DatabaseScheduler plus a heartbeat.
  - Every completed tick updates a timestamp and touches `/tmp/celery-beat-heartbeat`. Beat
    ticks at least every 5 s.
  - A background thread checks the timestamp every 30 s. If there has been **no tick for 5 min**
    (`BEAT_WATCHDOG_STALE_SECONDS`, default 300), it logs CRITICAL, writes a marker file and
    exits the process. `restart: always` then restarts the container. This covers hangs that
    keepalives can't catch.
  - On the next start, if the marker exists, it records an **ErrorLog row (`BeatFrozen`,
    source celery)**, and `capture_error` **emails the platform admin**. The marker is then
    cleared, so the alert is sent once.
- **Visibility** (`docker-compose.prod.yml`, celery-beat): a healthcheck
  `find /tmp/celery-beat-heartbeat -mmin -3`. The container shows **unhealthy** after 3 min
  without a tick, and `make health` already treats an unhealthy container as a hard fail.
- **Wiring**:
  - `CELERY_BEAT_SCHEDULER` and the beat `command` in both compose files now use
    `config.beat:WatchedDatabaseScheduler`.
  - `ops/deploy.sh` runs `test_beat_watchdog.py` with the regression tests, in the new image,
    before anything is restarted.

## Tests (local, 2026-12-21)
- **`test_beat_watchdog.py`: 7 passed.**
  - not stale → nothing happens;
  - stale → trips;
  - a tick resets the timer and touches the heartbeat;
  - a trip writes the marker and exits with code 1;
  - `tick()` records the heartbeat;
  - no marker → no report;
  - marker → one ErrorLog row and one alert email, and not reported twice.
- **Real freeze, local stack:** the local database container was paused for 7 minutes.
  - A test beat with a 20 s limit blocked on its next database access. The watchdog fired after
    25 s ("no scheduler tick for 25s"), and the process exited with code 1.
  - On its next start it wrote the `BeatFrozen` ErrorLog row, and the alert email
    **"[CoachOS ERROR] BeatFrozen"** arrived in Mailpit. The marker was cleared.
  - The real local beat (5 min limit) went through the keepalive/timeout path. It got
    `OperationalError … timeout expired`, exited and was restarted. While the database stayed
    down it retried about every 40 s, instead of hanging silently. Once the database was back,
    it recovered by itself and the healthcheck passed.
  - Expected detail: beat reads the database only every 3–5 min, so a freeze is noticed at its
    next database access, not straight away.
- **Full backend suite:** 163 passed, 1 failed. The failure is the old
  `test_scheduled_forecast_covers_pipeline_and_reminders`, which still expects the removed 1 h
  reminder.
- **`docker compose -f docker-compose.prod.yml config`:** valid, and the healthcheck renders.

## Known limits
- A restart caused by a **database error** (the keepalive path) is logged as CRITICAL in the
  container log but sends **no email**. Only the watchdog path sends an alert. During a real
  RDS outage the web app's own errors show it anyway.
- If the **whole server** is down, nothing on it can send an alert. That needs an outside
  monitor (e.g. UptimeRobot), which is still to do.

## Deploy Part D
Backend code, settings and the compose file changed, so rebuild the backend services:
```
git pull
make deploy-plan       # should list backend + docker-compose.prod.yml, no migrations
make deploy-safe       # runs the watchdog tests in the new image, recreates backend/celery/celery-beat, reloads nginx
```
Or the manual route: `docker compose -f docker-compose.prod.yml up -d --build`, then
`make reload-nginx`.

## Post-deploy checks (Part D)
1. `make health`: HEALTHY. In the CONTAINERS list, `celery-beat` shows **(healthy)** after
   about 2 min. It shows `(health: starting)` before that.
2. `docker compose -f docker-compose.prod.yml logs --since 5m celery-beat | grep watchdog` shows
   `celery-beat watchdog on: restarts beat after 300s without a tick`.
3. After the next quarter hour, reminders run: `logs celery | grep dispatch_activity_reminders`.

## Rollback (Part D)
`make rollback` restores the previous images. Also revert `docker-compose.prod.yml`, because the
old image has no `config/beat.py`: `git checkout dfc47de -- docker-compose.prod.yml`, then
`docker compose -f docker-compose.prod.yml up -d`.

---

# Part E — `make backup` backs up RDS

## What was wrong
`make backup` ran `pg_dump` inside the `db` container. In prod, `DATABASE_URL` points at **AWS RDS**,
so that container is empty: every "backup" it made held no customer data.

## Change
- New **`ops/backup_db.sh`** (`make backup` now runs `ops/backup_db.sh prod`):
  - It reads the database settings from the **running backend container**, the same
    `DATABASE_URL` the app uses, and asks the server for its Postgres major version.
  - It runs `pg_dump` from the matching official `postgres:<version>-alpine` image. That container
    shares the backend's network, so it reaches RDS in prod and the `db` service locally.
  - The password goes in as the `PGPASSWORD` environment variable. It never appears on a command
    line and is never printed.
  - Output: `backups/coachos_<env>_<UTC time>.dump` (custom format, compressed, mode 600, folder
    mode 700). It keeps the newest 7 (`KEEP=` to change).
  - Each dump is checked with `pg_restore --list`. A dump with no table data is reported as a
    failure.
- `.gitignore`: `backups/`. Dumps contain customer data and must never be committed.
- `DEPLOY.md` "Backup database" and `CLAUDE.md` §2 are updated to match.

## Tests (local, 2026-12-21)
- `ops/backup_db.sh local`: Postgres 16 detected, a 1.8 MB dump with 137 tables of data, in about
  4 s.
- **Restore test:** the dump was restored into a scratch database. Row counts matched the live
  database exactly: clients 90/90, sessions 11/11, invoices 5/5, payments 1/1, users 20/20. No
  restore errors. The scratch database was then dropped.
- Not run against RDS yet. The first `make backup` on EC2 is the prod test.

## First run on EC2
```
make backup
ls -lh backups/
```
- It should print `Backup saved: backups/coachos_prod_… (<size>, <N> tables with data)`.
- The first run downloads the `postgres:<version>-alpine` image (about 80 MB, once).
- A `pg_dump: error: … permission denied` message means the RDS user can't read some object.
  Send the output.

## Note
This copy sits on the **same server**. It protects against mistakes (a bad migration, deleted
rows), not against losing the server. RDS automated backups and snapshots stay the main safety
net. Copy important dumps off the server with `scp`.
