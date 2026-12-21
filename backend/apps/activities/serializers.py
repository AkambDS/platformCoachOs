import threading
import datetime
from dateutil.relativedelta import relativedelta
from rest_framework import serializers
from django.utils import timezone
from apps.accounts.tenancy import WorkspaceScopedSerializerMixin
from .models import Activity

_REPEAT_DELTA = {
    'daily':    relativedelta(days=1),
    'weekly':   relativedelta(weeks=1),
    'biweekly': relativedelta(weeks=2),
    'monthly':  relativedelta(months=1),
    'yearly':   relativedelta(years=1),
}
_RRULE_MAP = {
    'daily':    'FREQ=DAILY',
    'weekly':   'FREQ=WEEKLY',
    'biweekly': 'FREQ=WEEKLY;INTERVAL=2',
    'monthly':  'FREQ=MONTHLY',
    'yearly':   'FREQ=YEARLY',
}

def _parse_rrule(rrule_str: str):
    """Return the repeat key for a stored RRULE string, or None if none."""
    if not rrule_str:
        return None
    if 'INTERVAL=2' in rrule_str:
        return 'biweekly'
    if 'FREQ=DAILY' in rrule_str:
        return 'daily'
    if 'FREQ=WEEKLY' in rrule_str:
        return 'weekly'
    if 'FREQ=MONTHLY' in rrule_str:
        return 'monthly'
    if 'FREQ=YEARLY' in rrule_str:
        return 'yearly'
    return None


def _generate_series(parent: Activity, repeat: str, repeat_until):
    """Bulk-create recurring child activities linked to parent."""
    delta      = _REPEAT_DELTA[repeat]
    rrule_str  = _RRULE_MAP[repeat]
    duration   = (parent.end_at - parent.start_at) if parent.end_at else None

    # Store rrule and repeat_until on parent, mark it as its own series root
    Activity.objects.filter(pk=parent.pk).update(
        rrule=rrule_str, recurrence_id=parent.pk, repeat_until=repeat_until or None
    )

    if repeat_until:
        end_date = (repeat_until if isinstance(repeat_until, datetime.date)
                    else datetime.date.fromisoformat(str(repeat_until)))
    else:
        end_date = parent.start_at.date() + relativedelta(years=1)

    from django.utils import timezone
    now = timezone.now()
    to_create   = []
    current_start = parent.start_at + delta
    while current_start.date() <= end_date:
        to_create.append(Activity(
            workspace     = parent.workspace,
            coach         = parent.coach,
            client        = parent.client,
            activity_type = parent.activity_type,
            title         = parent.title,
            # A series entered after the fact: repeats that have already happened take
            # the first session's Completed status (set from the "date has passed" note
            # in the booking form); repeats still ahead stay Scheduled.
            status        = (Activity.Status.COMPLETED
                             if parent.status == Activity.Status.COMPLETED and current_start <= now
                             else Activity.Status.SCHEDULED),
            start_at      = current_start,
            end_at        = (current_start + duration) if duration else None,
            location      = parent.location,
            notes         = parent.notes,
            deal          = parent.deal,
            affiliation   = parent.affiliation,
            rrule         = rrule_str,
            recurrence_id = parent.pk,
        ))
        current_start = current_start + delta

    Activity.objects.bulk_create(to_create)


def _fire(fn, *args):
    """Run fn(*args) in a daemon thread — works with or without a Celery worker."""
    threading.Thread(target=fn, args=args, daemon=True).start()


class ActivitySerializer(WorkspaceScopedSerializerMixin, serializers.ModelSerializer):
    client_name = serializers.CharField(source="client.full_name", read_only=True)
    coach_name  = serializers.CharField(source="coach.full_name",  read_only=True)
    affiliation_name  = serializers.CharField(source="affiliation.name",  read_only=True, default="")
    affiliation_color = serializers.CharField(source="affiliation.color", read_only=True, default="")
    # Frontend passes send_confirmation=false to suppress confirmation email
    send_confirmation = serializers.BooleanField(write_only=True, required=False, default=True)
    # Frontend passes send_update=false to suppress reschedule email on edit
    send_update = serializers.BooleanField(write_only=True, required=False, default=True)
    # Recurrence
    repeat       = serializers.ChoiceField(
        choices=['none', 'daily', 'weekly', 'biweekly', 'monthly', 'yearly'],
        write_only=True, required=False, allow_null=True,
    )
    repeat_until = serializers.DateField(required=False, allow_null=True)
    # Series edit scope
    edit_scope   = serializers.ChoiceField(
        choices=['this', 'all'],
        write_only=True, required=False, allow_null=True,
    )

    class Meta:
        model  = Activity
        fields = ["id", "activity_type", "title", "status", "start_at", "end_at",
                  "location", "meeting_link", "notes", "rrule", "recurrence_id",
                  "google_cal_uid", "client", "client_name", "coach", "coach_name",
                  "deal", "affiliation", "affiliation_name", "affiliation_color",
                  "edit_history", "created_at", "send_confirmation", "send_update",
                  "email_template_id",
                  "repeat", "repeat_until", "edit_scope",
                  "confirmation_sent_at", "cancellation_sent_at",
                  "reminder_24h_sent", "reminder_24h_sent_at",
                  "reminder_1h_sent",  "reminder_1h_sent_at",
                  "client_confirmed",  "client_confirmed_at",
                  "client_rsvp_status", "client_rsvp_synced_at",
                  "requested_start_at"]
        read_only_fields = ["id", "google_cal_uid", "caldav_uid", "edit_history", "created_at",
                            "confirmation_sent_at", "cancellation_sent_at",
                            "reminder_24h_sent", "reminder_24h_sent_at",
                            "reminder_1h_sent",  "reminder_1h_sent_at",
                            "client_confirmed",  "client_confirmed_at",
                            "client_rsvp_status", "client_rsvp_synced_at",
                            "requested_start_at"]

    def validate(self, attrs):
        # Postgres rejects tstzrange(start_at, end_at) with end before start (the
        # no-overlap exclusion constraint) as a DataError → raw 500. Catch it here as a
        # clear 400. Equal start/end stays allowed (zero-duration log entries).
        start = attrs.get("start_at", getattr(self.instance, "start_at", None))
        end   = attrs.get("end_at",   getattr(self.instance, "end_at", None))
        if start and end and end < start:
            raise serializers.ValidationError({"end_at": "End time must be after the start time."})

        # Status changes from the "Mark as" menu (or any PATCH). A cancelled session has
        # already emailed the client and freed its slot — reviving it here would leave the
        # client believing it's off, so book a new one instead. Completed/Missed only make
        # sense once the session has started.
        new_status = attrs.get("status")
        if self.instance and new_status and new_status != self.instance.status:
            if self.instance.status == Activity.Status.CANCELLED:
                raise serializers.ValidationError(
                    {"status": "This session was cancelled and the client was told — schedule a new session instead."})
            if new_status in (Activity.Status.COMPLETED, Activity.Status.MISSED) and start and start > timezone.now():
                raise serializers.ValidationError(
                    {"status": "A session can only be marked Completed or Missed once it has started."})
        elif not self.instance and new_status in (Activity.Status.COMPLETED, Activity.Status.MISSED) \
                and start and start > timezone.now():
            # New session saved as Completed/Missed (booking form's "date has passed" note).
            raise serializers.ValidationError(
                {"status": "A session can only be saved as Completed or Missed if its start time has passed."})
        return super().validate(attrs)

    def create(self, validated_data):
        request = self.context["request"]
        send_confirmation = validated_data.pop("send_confirmation", True)
        validated_data.pop("send_update", None)
        repeat       = validated_data.pop("repeat", None) or None
        repeat_until = validated_data.pop("repeat_until", None)
        validated_data.pop("edit_scope", None)
        validated_data["workspace"] = request.user.workspace
        if not validated_data.get("coach"):
            client = validated_data.get("client")
            validated_data["coach"] = (
                client.coach if client and client.coach else request.user
            )
        activity = super().create(validated_data)

        if repeat and repeat != "none" and repeat in _REPEAT_DELTA:
            _generate_series(activity, repeat, repeat_until)

        # Google Calendar sync (Celery task — optional, fire-and-forget)
        try:
            from tasks.calendar import sync_to_google_calendar
            sync_to_google_calendar.delay(str(activity.id), "create")
        except Exception:
            pass

        # Client confirmation email with .ics invite — fire in background thread
        if send_confirmation and activity.client.email:
            from tasks.email import send_activity_confirmation_email
            _fire(send_activity_confirmation_email, str(activity.id))

        return activity

    def update(self, instance, validated_data):
        from django.db.models import Q
        request = self.context["request"]
        validated_data.pop("send_confirmation", None)
        send_update  = validated_data.pop("send_update", True)
        edit_scope   = validated_data.pop("edit_scope", "this") or "this"
        repeat       = validated_data.pop("repeat", None)        # None = not changed
        repeat_until = validated_data.pop("repeat_until", None)
        # Fields safe to broadcast across all events in a series
        propagatable = {k: validated_data[k] for k in ("title", "activity_type", "location", "notes", "affiliation") if k in validated_data}

        # Detect cancellation before saving
        new_status = validated_data.get("status")
        # Includes RESCHEDULED (not just SCHEDULED) — a session awaiting a pending
        # client-proposed time is still an active booking. Previously this only matched
        # SCHEDULED, so directly editing a pending-reschedule session's time here (as
        # opposed to using the dedicated confirm-reschedule action) silently sent no
        # email to anyone — being_cancelled and the reschedule-email branch below both
        # fell through, since neither condition ever saw a RESCHEDULED session as "was
        # previously active."
        was_active = instance.status in (Activity.Status.SCHEDULED, Activity.Status.RESCHEDULED)
        being_cancelled = new_status == Activity.Status.CANCELLED and was_active

        # Detect scheduling changes that warrant a reschedule email.
        # Use try/except because comparing tz-aware (DB) vs tz-naive (submitted) datetimes
        # raises TypeError — treat that as "changed" so the email still fires.
        scheduling_fields = {"start_at", "end_at", "title", "location"}
        scheduling_changed = False
        for k, v in validated_data.items():
            if k not in scheduling_fields:
                continue
            try:
                if getattr(instance, k) != v:
                    scheduling_changed = True
                    break
            except TypeError:
                scheduling_changed = True
                break

        # Narrower than scheduling_changed (which also counts title/location) — only
        # the actual time moving invalidates the reminder-sent flags below.
        time_changed = False
        for k in ("start_at", "end_at"):
            if k not in validated_data:
                continue
            try:
                if getattr(instance, k) != validated_data[k]:
                    time_changed = True
                    break
            except TypeError:
                time_changed = True
                break

        # Record edit history — values must be JSON-safe (datetimes/UUIDs → strings)
        def _json_safe(val):
            import datetime, uuid
            if isinstance(val, (datetime.datetime, datetime.date)):
                return val.isoformat()
            if isinstance(val, uuid.UUID):
                return str(val)
            return val

        diff = {}
        for k, v in validated_data.items():
            try:
                old = getattr(instance, k)
                changed = old != v
            except TypeError:
                changed = True
                old = getattr(instance, k)
            if changed:
                diff[k] = [_json_safe(old), _json_safe(v)]
        if diff:
            instance._append_edit(request.user, diff)

        activity = super().update(instance, validated_data)

        if time_changed:
            # Stale reminder flags from the old time would either never fire again (if
            # already sent) or fire with the wrong "in 24 hours"/"in 1 hour" framing
            # relative to a time that's no longer real — same correctness issue fixed
            # for the dedicated confirm-reschedule action, applying here too since a
            # coach can move a session's time through this normal edit path as well.
            Activity.objects.filter(pk=activity.pk).update(
                reminder_24h_sent=False, reminder_24h_sent_at=None,
                reminder_1h_sent=False, reminder_1h_sent_at=None,
            )

        # ── Series handling ───────────────────────────────────────────────────
        series_root_id = activity.recurrence_id

        if edit_scope == "all" and series_root_id:
            # Propagate shared fields to every other event in the series
            if propagatable:
                Activity.objects.filter(
                    Q(id=series_root_id) | Q(recurrence_id=series_root_id)
                ).exclude(pk=activity.pk).update(**propagatable)

            if repeat is not None:
                if repeat == "none":
                    # Stop the series: delete future occurrences, detach root
                    Activity.objects.filter(
                        recurrence_id=series_root_id,
                        start_at__gt=activity.start_at,
                    ).delete()
                    Activity.objects.filter(pk=series_root_id).update(recurrence_id=None, rrule="")
                    activity.recurrence_id = None
                    activity.rrule = ""
                elif repeat in _REPEAT_DELTA and repeat != _parse_rrule(activity.rrule):
                    # Repeat pattern changed — find root, wipe children, regenerate
                    try:
                        root = (activity if str(activity.pk) == str(series_root_id)
                                else Activity.objects.get(pk=series_root_id, workspace=activity.workspace))
                    except Activity.DoesNotExist:
                        root = activity
                    Activity.objects.filter(recurrence_id=root.pk).exclude(pk=root.pk).delete()
                    _generate_series(root, repeat, repeat_until)

        elif repeat and repeat != "none" and repeat in _REPEAT_DELTA and not series_root_id:
            # Standalone activity → start a new recurring series from it
            _generate_series(activity, repeat, repeat_until)

        # Google Calendar sync
        try:
            from tasks.calendar import sync_to_google_calendar
            sync_to_google_calendar.delay(str(activity.id), "update")
        except Exception:
            pass

        # Cancellation email — fire in background thread
        if being_cancelled and activity.client.email:
            from tasks.email import send_activity_cancellation_email
            _fire(send_activity_cancellation_email, str(activity.id))
        # Reschedule/update notification email — also covers a coach directly editing a
        # session that still had a pending client-proposed time (requested_start_at was
        # already cleared above, in the view's perform_update, once start_at/end_at
        # changed here); send_activity_reschedule_email already includes a "coach copy"
        # block, so this one call covers both recipients. .delay() (not the bare-thread
        # _fire helper used elsewhere) so this can't silently drop on a worker recycle —
        # same reliability fix already applied to the dedicated confirm-reschedule path.
        elif send_update and scheduling_changed and was_active and activity.client.email:
            from tasks.email import send_activity_reschedule_email
            send_activity_reschedule_email.delay(str(activity.id))

        return activity
