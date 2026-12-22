"""Celery beat scheduler with a freeze watchdog.

Incident 2026-12-17: celery-beat stopped scheduling at 01:00 UTC and stayed silent for 4 days.
The container was "Up" and logged nothing, so session reminders, the site health check and
every other periodic job just stopped. The likely cause is a beat call to the database that
blocked on a dead connection to RDS.

`WatchedDatabaseScheduler` is django-celery-beat's DatabaseScheduler plus:

* a heartbeat: every completed `tick()` records the time and touches HEARTBEAT_FILE. The
  celery-beat container's healthcheck reads that file, so `docker ps` and `make health`
  show the container as unhealthy when beat stops ticking;
* a watchdog thread: if no tick has completed for BEAT_WATCHDOG_STALE_SECONDS (default 5
  min; DatabaseScheduler ticks at least every 5 s), it writes a marker file and kills the
  process. `restart: always` then starts beat again. Waiting on a socket releases the GIL,
  so the watchdog keeps running even while the main loop is stuck on the database;
* an alert: when beat next starts and finds the marker, it records an ErrorLog row
  (`capture_error`, which also emails the platform admin), so the restart doesn't go unnoticed.

Prevention is in settings: TCP keepalives on the database connection (base.py) make a
dead connection raise an error within about 2 minutes instead of blocking forever.
"""
from __future__ import annotations

import logging
import os
import threading
import time
from pathlib import Path

from django_celery_beat.schedulers import DatabaseScheduler

logger = logging.getLogger(__name__)

HEARTBEAT_FILE = Path(os.environ.get("BEAT_HEARTBEAT_FILE", "/tmp/celery-beat-heartbeat"))
TRIPPED_FILE = Path(os.environ.get("BEAT_WATCHDOG_TRIPPED_FILE", "/tmp/celery-beat-watchdog-tripped"))
STALE_SECONDS = int(os.environ.get("BEAT_WATCHDOG_STALE_SECONDS", "300"))
CHECK_EVERY = 30


class BeatFrozen(RuntimeError):
    """Recorded in ErrorLog after the watchdog restarted a frozen beat."""


class Watchdog:
    """Kills the process when `beat()` hasn't been called for `stale_seconds`.

    `clock` and `on_stale` are injectable for tests."""

    def __init__(self, stale_seconds=STALE_SECONDS, clock=time.monotonic, on_stale=None):
        self.stale_seconds = stale_seconds
        self.clock = clock
        self.on_stale = on_stale or self._trip
        self.last_beat = clock()

    def beat(self):
        self.last_beat = self.clock()
        try:
            HEARTBEAT_FILE.touch()
        except OSError:
            pass

    def check(self) -> bool:
        """True (and on_stale called) if the scheduler is frozen."""
        idle = self.clock() - self.last_beat
        if idle < self.stale_seconds:
            return False
        self.on_stale(idle)
        return True

    def _trip(self, idle):
        msg = (f"celery-beat watchdog: no scheduler tick for {int(idle)}s "
               f"(limit {self.stale_seconds}s); exiting so the container restarts")
        logger.critical(msg)
        try:
            TRIPPED_FILE.write_text(f"{time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime())}\n{msg}\n")
        except OSError:
            pass
        os._exit(1)   # not sys.exit: the main thread is stuck, so a clean shutdown wouldn't finish

    def run_forever(self):
        while True:
            time.sleep(CHECK_EVERY)
            self.check()


def report_previous_trip():
    """On start-up: if the watchdog restarted beat last time, record it (ErrorLog + email)."""
    if not TRIPPED_FILE.exists():
        return
    try:
        detail = TRIPPED_FILE.read_text().strip()
    except OSError:
        detail = "(marker unreadable)"
    try:
        from apps.accounts.error_logging import capture_error
        capture_error(BeatFrozen(f"celery-beat was frozen and has been restarted automatically. {detail}"),
                      endpoint="celery-beat watchdog", source="celery", severity="error")
        TRIPPED_FILE.unlink(missing_ok=True)
    except Exception:
        # keep the marker so the next start tries again
        logger.exception("celery-beat watchdog: couldn't record the previous restart")


class WatchedDatabaseScheduler(DatabaseScheduler):
    def setup_schedule(self):
        super().setup_schedule()
        self._watchdog = Watchdog()
        self._watchdog.beat()
        threading.Thread(target=self._watchdog.run_forever, name="beat-watchdog", daemon=True).start()
        logger.info("celery-beat watchdog on: restarts beat after %ss without a tick", STALE_SECONDS)
        report_previous_trip()

    def tick(self, *args, **kwargs):
        interval = super().tick(*args, **kwargs)
        watchdog = getattr(self, "_watchdog", None)
        if watchdog:
            watchdog.beat()
        return interval
