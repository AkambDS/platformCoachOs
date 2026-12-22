"""celery-beat freeze watchdog (config/beat.py). Incident 2026-12-17: beat froze for 4 days."""
import pytest

from config import beat
from config.beat import Watchdog, WatchedDatabaseScheduler


class FakeClock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


@pytest.fixture
def files(tmp_path, monkeypatch):
    hb, tripped = tmp_path / "hb", tmp_path / "tripped"
    monkeypatch.setattr(beat, "HEARTBEAT_FILE", hb)
    monkeypatch.setattr(beat, "TRIPPED_FILE", tripped)
    return hb, tripped


def test_not_stale_does_nothing(files):
    clock, calls = FakeClock(), []
    wd = Watchdog(stale_seconds=300, clock=clock, on_stale=calls.append)
    clock.t += 299
    assert wd.check() is False and calls == []


def test_stale_trips(files):
    clock, calls = FakeClock(), []
    wd = Watchdog(stale_seconds=300, clock=clock, on_stale=calls.append)
    clock.t += 301
    assert wd.check() is True and calls == [301]


def test_beat_resets_timer_and_touches_heartbeat(files):
    hb, _ = files
    clock, calls = FakeClock(), []
    wd = Watchdog(stale_seconds=300, clock=clock, on_stale=calls.append)
    clock.t += 290
    wd.beat()
    clock.t += 290
    assert wd.check() is False and calls == []
    assert hb.exists()


def test_trip_writes_marker_and_exits(files, monkeypatch):
    _, tripped = files
    def fake_exit(code):
        raise SystemExit(code)
    monkeypatch.setattr(beat.os, "_exit", fake_exit)
    clock = FakeClock()
    wd = Watchdog(stale_seconds=300, clock=clock)
    clock.t += 400
    with pytest.raises(SystemExit) as e:
        wd.check()
    assert e.value.code == 1
    assert "no scheduler tick for 400s" in tripped.read_text()


def test_tick_records_heartbeat(files, monkeypatch):
    hb, _ = files
    monkeypatch.setattr(beat.DatabaseScheduler, "tick", lambda self, *a, **k: 5.0)
    sched = object.__new__(WatchedDatabaseScheduler)     # no DB / app needed for tick()
    clock = FakeClock()
    sched._watchdog = Watchdog(stale_seconds=300, clock=clock, on_stale=lambda idle: None)
    clock.t += 250
    assert sched.tick() == 5.0
    assert sched._watchdog.last_beat == clock.t and hb.exists()


def test_no_marker_reports_nothing(files, monkeypatch):
    called = []
    monkeypatch.setattr("apps.accounts.error_logging.capture_error", lambda *a, **k: called.append(a))
    beat.report_previous_trip()
    assert called == []


@pytest.mark.django_db
def test_previous_trip_is_recorded_once(files, monkeypatch):
    from apps.accounts.models import ErrorLog
    _, tripped = files
    sent = []
    monkeypatch.setattr("tasks.email.send_error_alert_email", lambda entry_id: sent.append(entry_id))
    tripped.write_text("2026-12-17 01:05:00 UTC\ncelery-beat watchdog: no scheduler tick for 301s")

    beat.report_previous_trip()

    row = ErrorLog.objects.get(error_type="BeatFrozen")
    assert row.source == "celery" and row.severity == "error"
    assert "restarted automatically" in row.message and "301s" in row.message
    assert sent == [str(row.id)]            # platform admin emailed
    assert not tripped.exists()             # marker cleared → not reported twice
    beat.report_previous_trip()
    assert ErrorLog.objects.filter(error_type="BeatFrozen").count() == 1
