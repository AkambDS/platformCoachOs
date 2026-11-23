"""CoachOS — clients/views.py"""
from rest_framework import viewsets, status, generics
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter
from django.db.models import Subquery, OuterRef
from django.conf import settings as dj_settings
import uuid, csv
from django.http import StreamingHttpResponse

# Office files OnlyOffice can open for real-time in-browser editing, by editor type
# (same mapping used by apps.library.views for Library items).
ONLYOFFICE_DOC_TYPES = {
    "doc": "word", "docx": "word", "odt": "word", "rtf": "word",
    "xls": "cell", "xlsx": "cell", "ods": "cell", "csv": "cell",
    "ppt": "slide", "pptx": "slide", "odp": "slide",
    "pdf": "pdf",
}

from django.shortcuts import get_object_or_404
from django.core.files.storage import default_storage
from django.utils import timezone
from datetime import timedelta
from .models import Client, Assessment, ClientGoal, Commitment, GoalProgress, ClientNote, ClientMessageDraft, EmailLog
from .serializers import (ClientListSerializer, ClientDetailSerializer,
                          AssessmentSerializer, ClientGoalSerializer,
                          CommitmentSerializer, GoalProgressSerializer,
                          ClientNoteSerializer, ClientMessageDraftSerializer,
                          CoachAvailabilityRuleSerializer)
from apps.accounts.permissions import IsAssistantOrAbove, IsCoachOrAbove, IsBusinessOwnerOrSuperuser, IsBusinessOwner, require_tab
from apps.accounts.onlyoffice_auth import sign_doc_url, doc_token_ok, signed_callback_body, internal_download_url


def _log(request, client, action, **metadata):
    from apps.audit.utils import log_access
    log_access(request, action, client=client, **metadata)


# Formats CSV import will accept for birth_date, tried in order — covers our own
# export (%Y-%m-%d) plus what Excel/Sheets tend to produce when someone hand-edits a
# date column. MM/DD is tried before DD/MM since that's the far more common default
# for coaches exporting from US-locale tools; genuinely ambiguous dates (e.g. 03/04)
# resolve to MM/DD under that assumption.
_DATE_FORMATS = ["%Y-%m-%d", "%m/%d/%Y", "%d/%m/%Y", "%m-%d-%Y", "%d-%m-%Y",
                  "%Y/%m/%d", "%B %d, %Y", "%b %d, %Y", "%m/%d/%y", "%d/%m/%y"]


def _parse_flexible_date(raw):
    """Best-effort date parse for CSV import — returns None (not an error) if nothing
    matches, since birth_date is an optional field and shouldn't block a row."""
    from datetime import datetime
    raw = (raw or "").strip()
    if not raw:
        return None
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    return None


def _client_qs(request):
    """Return the base Client queryset scoped to the requesting user.

    business_owner → all workspace clients
    coach / assistant → only clients where client.coach == request.user
    """
    qs = Client.objects.filter(workspace=request.user.workspace)
    if request.user.role != "business_owner":
        qs = qs.filter(coach=request.user)
    return qs


class ClientViewSet(viewsets.ModelViewSet):
    """
    GET    /api/clients/         — list (filterable by tags, active_flag, coach)
    POST   /api/clients/         — create new client  [Coach+]
    GET    /api/clients/{id}/    — full client detail + engagement history
    PUT    /api/clients/{id}/    — update  [Coach+]
    DELETE /api/clients/{id}/    — permanent delete  [Coach+]
    POST   /api/clients/import/  — CSV bulk import  [Coach+]
    """
    permission_classes = [IsAssistantOrAbove]

    def get_permissions(self):
        if self.action == "destroy":
            return [IsBusinessOwnerOrSuperuser()]
        if self.action in ("invite_portal", "revoke_portal"):
            # Granting/removing a client's portal login (and emailing them the invite) is a
            # workspace-owner decision only — coaches/assistants can't, whatever their tabs.
            return [IsBusinessOwner()]
        if self.action in ("create", "update", "partial_update"):
            return [IsAssistantOrAbove(), require_tab("clients", "edit")()]
        if self.action == "csv_import":
            # Import creates clients, so it needs the same Clients "edit" right as the
            # New Client form — a coach the owner limited to view-only can't bulk-create.
            return [IsCoachOrAbove(), require_tab("clients", "edit")()]
        if self.action == "csv_export":
            return [IsCoachOrAbove(), require_tab("clients", "view")()]
        return [IsAssistantOrAbove(), require_tab("clients", "view")()]
    # No OrderingFilter — archived/inactive clients need to always sort last regardless of
    # which field the user sorts by, which get_queryset below handles directly. Leaving
    # OrderingFilter in would re-apply a plain `.order_by(ordering)` afterward and silently
    # discard that grouping.
    filter_backends    = [DjangoFilterBackend, SearchFilter]
    filterset_fields   = ["active_flag", "status", "coach"]
    search_fields      = ["first_name", "last_name", "email", "company"]
    # "recent" = clients this user most recently opened or worked on (AccessLog), never-
    # touched ones after, by last name.
    ordering_fields    = ["recent", "first_name", "last_name", "created_at"]

    def retrieve(self, request, *args, **kwargs):
        from apps.audit.models import AccessLog
        client = self.get_object()
        # Feeds the "Recently viewed" sort and the audit trail. One row per user/client per
        # 10 minutes — the detail page refetches on every save/tab switch.
        if not AccessLog.objects.filter(
            user=request.user, client_id=client.pk, action="viewed_client",
            created_at__gte=timezone.now() - timedelta(minutes=10),
        ).exists():
            _log(request, client, "viewed_client")
        return Response(self.get_serializer(client).data)

    def get_queryset(self):
        from apps.pipeline.models import Deal
        from apps.audit.models import AccessLog
        from django.db.models import Case, When, Value, IntegerField, F
        from django.db.models.functions import Lower
        qs = _client_qs(self.request).select_related("coach")
        tags = self.request.query_params.getlist("tag")
        if tags:
            qs = qs.filter(tags__contains=tags)
        # Clients list "All affiliations" filter — an id from Settings → Affiliation. The
        # workspace filter above already limits it to this workspace's clients.
        affiliation = self.request.query_params.get("affiliation")
        if affiliation and affiliation.isdigit():
            qs = qs.filter(affiliations__id=int(affiliation))
        if self.action == "list":
            qs = qs.prefetch_related("affiliations")   # Affiliations column, one query
            # Deal's own Meta.ordering (-updated_at) makes [:1] the most-recently-touched
            # deal — matches how ClientDetail.tsx already picks "the" deal for a client.
            last_deal = Deal.objects.filter(client=OuterRef("pk"))
            status_rank = Case(
                When(status__iexact="archive", then=Value(2)),
                When(status__iexact="inactive", then=Value(1)),
                default=Value(0),
                output_field=IntegerField(),
            )
            qs = qs.annotate(
                pipeline_stage=Subquery(last_deal.values("stage")[:1]),
                # Lets a caller (bulk edit) target the existing deal with a PATCH instead
                # of blindly creating a second one — pipeline_stage alone only says what
                # stage it's in, not which Deal row that is.
                pipeline_deal_id=Subquery(last_deal.values("id")[:1]),
                _status_rank=status_rank,
            )
            ordering = self.request.query_params.get("ordering") or "recent"
            if ordering.lstrip("-") not in self.ordering_fields:
                ordering = "recent"
            # Case-insensitive names: "bhatlap" and "Bhatlapanumarti" sort together, not
            # capitals-first (Postgres collation differs local vs RDS, so don't rely on it).
            last, first = Lower("last_name"), Lower("first_name")
            if ordering == "recent":
                qs = qs.annotate(_last_seen=Subquery(
                    AccessLog.objects.filter(user=self.request.user, client_id=OuterRef("pk"))
                    .order_by("-created_at").values("created_at")[:1]))
                keys = [F("_last_seen").desc(nulls_last=True), last, first]
            elif ordering.lstrip("-") == "first_name":
                keys = [first, last]
            elif ordering.lstrip("-") == "last_name":
                keys = [last, first]
            else:
                keys = [F("created_at")]
            if ordering.startswith("-") and ordering != "recent":
                keys = [k.desc() if hasattr(k, "desc") else k for k in keys]
            qs = qs.order_by("_status_rank", *keys, "pk")
        return qs

    def perform_destroy(self, instance):
        from apps.invoicing.models import Invoice, Payment
        _log(self.request, instance, "deleted_client")
        # Payment.invoice is PROTECT; Invoice.client is PROTECT — delete in order
        invoice_ids = Invoice.objects.filter(client=instance).values_list("id", flat=True)
        Payment.objects.filter(invoice_id__in=invoice_ids).delete()
        Invoice.objects.filter(client=instance).delete()
        instance.delete()

    def get_serializer_class(self):
        if self.action == "list":
            return ClientListSerializer
        return ClientDetailSerializer

    def perform_create(self, serializer):
        if not self.request.user.workspace_id:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({"detail": "Your account is not linked to a workspace. Contact your administrator."})
        coach = serializer.validated_data.get('coach') or self.request.user
        serializer.save(
            workspace=self.request.user.workspace,
            coach=coach,
        )
        _log(self.request, serializer.instance, "created_client")

    def perform_update(self, serializer):
        serializer.save()
        _log(self.request, serializer.instance, "updated_client")

    @action(detail=True, methods=["post"], url_path="invite-portal")
    def invite_portal(self, request, pk=None):
        """POST /api/clients/{id}/invite-portal/ — grant portal access and email the client."""
        client = self.get_object()
        if not client.email:
            return Response({"detail": "Client has no email address."}, status=400)
        client.portal_access = True
        client.save(update_fields=["portal_access"])
        try:
            import threading
            from tasks.email import send_portal_invite_email
            threading.Thread(target=send_portal_invite_email, args=(str(client.id),), daemon=True).start()
        except Exception as exc:
            import logging
            logging.getLogger(__name__).error("send_portal_invite_email failed: %s", exc)
        from .serializers import ClientDetailSerializer
        return Response(ClientDetailSerializer(client, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="revoke-portal")
    def revoke_portal(self, request, pk=None):
        """POST /api/clients/{id}/revoke-portal/ — remove portal access."""
        client = self.get_object()
        client.portal_access = False
        client.save(update_fields=["portal_access"])
        from .serializers import ClientDetailSerializer
        return Response(ClientDetailSerializer(client, context={"request": request}).data)

    @action(detail=False, methods=["get"], url_path="export")
    def csv_export(self, request):
        """GET /api/clients/export/ — download all clients as CSV.
        Column set mirrors the New Client form exactly (see csv_import below)."""
        if not request.user.workspace_id:
            return Response({"detail": "Your account is not linked to a workspace."}, status=400)

        from apps.pipeline.models import Deal
        from apps.accounts.models import User

        # Mirrors csv_import's default: a client with no coach assigned exports with the
        # workspace owner's email rather than a blank column, since that's the effective
        # coach for an unassigned client (the owner can see/manage all of them regardless).
        # Keeps a round-trip (export → re-import) stable instead of blank → re-defaulted.
        workspace_owner = User.objects.filter(
            workspace=request.user.workspace, role="business_owner"
        ).first()
        owner_email = workspace_owner.email if workspace_owner else ""

        # Column order matches a common external CRM export layout (name/birthday/
        # company, then phone 1/2 groups, then email, then address) so a coach who's
        # used to that format can find things where they expect — our own field names
        # underneath differ, but csv_import reads by header name, not position, so
        # this order has no effect on what re-imports correctly. communication_tag and
        # pipeline are appended at the very end (rather than inserted alongside their
        # renamed siblings) so a script or spreadsheet already built around this layout
        # only ever sees columns added past what it expects, never shifted.
        fields = ["first_name", "last_name", "birth_date", "company",
                  "phone_1", "phone_1_ext", "phone_1_type",
                  "phone_2", "phone_2_ext", "phone_2_type",
                  "email_1", "email_2",
                  "street_address_1", "street_address_2", "city", "state", "zip",
                  "job_title", "client_status", "lead_source", "coach_email", "client_tag", "notes",
                  "communication_tag", "pipeline"]

        # Most-recently-updated deal per client (Deal's own Meta.ordering makes this the
        # "current" one), translated slug → label so the export reads the same stage
        # name a coach sees on the Pipeline board rather than a raw internal slug.
        last_deal = Deal.objects.filter(client=OuterRef("pk")).order_by("-updated_at")
        clients_qs = _client_qs(request).annotate(
            _pipeline_stage=Subquery(last_deal.values("stage")[:1])
        ).order_by("last_name")
        from apps.pipeline.models import PipelineStageConfig
        stage_labels = {
            s.slug: s.label
            for s in PipelineStageConfig.objects.filter(workspace=request.user.workspace)
        }

        def rows():
            yield ",".join(fields) + "\r\n"
            for c in clients_qs:
                addr = c.primary_address or {}
                pipeline_label = stage_labels.get(c._pipeline_stage, c._pipeline_stage or "")
                row = [
                    c.first_name, c.last_name,
                    c.birth_date.isoformat() if c.birth_date else "",
                    c.company or "",
                    c.phone or "", c.phone_ext or "", c.phone_type or "",
                    c.phone_2 or "", c.phone_2_ext or "", c.phone_2_type or "",
                    c.email, c.email_2 or "",
                    addr.get("street", ""), addr.get("street2", ""), addr.get("city", ""),
                    addr.get("state", ""), addr.get("zip", ""),
                    c.job_title or "", c.status or "Lead", c.lead_source or "",
                    c.coach.email if c.coach else owner_email,
                    "|".join(c.tags or []),
                    (c.notes or "").replace("\r\n", " ").replace("\n", " "),
                    "|".join(c.communication_tags or []),
                    pipeline_label,
                ]
                yield ",".join(f'"{v.replace(chr(34), chr(34)+chr(34))}"' for v in row) + "\r\n"

        resp = StreamingHttpResponse(rows(), content_type="text/csv")
        resp["Content-Disposition"] = 'attachment; filename="clients.csv"'
        return resp

    @action(detail=False, methods=["post"], url_path="import",
            parser_classes=[MultiPartParser])
    def csv_import(self, request):
        """POST /api/clients/import/ — CSV bulk import. Column set mirrors the New Client
        form: first_name/last_name/email_1 are mandatory (same fields marked * there);
        everything else (email_2, phone_1[_ext/_type], phone_2[_ext/_type], job_title,
        company, client_status, lead_source, birth_date, street_address_1/2, city, state,
        zip, coach_email, client_tag, notes, communication_tag, pipeline) is optional.
        "status"/"tags" are still accepted as pre-rename aliases for client_status/
        client_tag. "pipeline" is the only column with no matching Client field — a
        non-blank value creates a Deal for the row at that stage, same as "Create deal"
        on the New Client form."""
        if not request.user.workspace_id:
            return Response({"detail": "Your account is not linked to a workspace."}, status=400)
        file = request.FILES.get("file")
        if not file:
            return Response({"detail": "No file provided."}, status=400)

        import io
        try:
            text = file.read().decode("utf-8-sig")
        except UnicodeDecodeError:
            return Response({"detail": "File must be UTF-8 encoded."}, status=400)

        # Duplicate guard — re-importing a previously exported CSV (or any file that
        # overlaps with existing records) would otherwise create exact copies since
        # Client has no unique constraint on email/name. Match by email when the row
        # has one (the reliable identity signal — what export always fills in); fall
        # back to first+last name only for rows with no email. Seeded from what's
        # already in the workspace and updated as we go, so duplicates *within* the
        # same file (not just against the DB) are also caught.
        existing_qs     = Client.objects.filter(workspace=request.user.workspace)
        existing_emails = set(e.lower() for e in existing_qs.exclude(email="").values_list("email", flat=True))
        existing_names  = set(
            (f.strip().lower(), l.strip().lower())
            for f, l in existing_qs.values_list("first_name", "last_name")
        )
        # coach_email resolves against workspace coaches only — same pool the New
        # Client form's "Assign Coach" dropdown offers — cached once, not per row.
        # workspace_owner is the fallback for rows with no matching coach_email (see below).
        from apps.accounts.models import User
        coaches_by_email = {
            u.email.lower(): u
            for u in User.objects.filter(workspace=request.user.workspace, role="coach")
        }
        workspace_owner = User.objects.filter(
            workspace=request.user.workspace, role="business_owner"
        ).first()

        # "pipeline" is optional and, unlike every other column, doesn't map onto a
        # Client field at all — a non-blank value creates a Deal for the row's new
        # client at that stage (same as checking "Create deal" on the New Client form,
        # just with an explicit stage instead of always defaulting to Lead – New).
        # Accepts either the stage's display label (what export writes, e.g. "Lead –
        # New") or its raw slug (e.g. "lead_new"), matched case-insensitively.
        from apps.pipeline.models import Deal, StageHistory, PipelineStageConfig
        from apps.settings_app.views import _seed_pipeline_stages
        _seed_pipeline_stages(request.user.workspace)
        stage_by_label = {
            s.label.strip().lower(): s.slug
            for s in PipelineStageConfig.objects.filter(workspace=request.user.workspace)
        }
        valid_slugs = set(stage_by_label.values())

        reader  = csv.DictReader(io.StringIO(text))
        created  = 0
        skipped  = 0
        errors   = []
        warnings = []
        # get_any() falls back to the pre-rename header (e.g. "email") for CSVs
        # exported before email/phone/street_address were split into numbered pairs,
        # so an older template someone already has downloaded still imports cleanly.
        def get_any(row, *keys):
            for k in keys:
                v = row.get(k)
                if v:
                    return v.strip()
            return ""

        fieldnames = reader.fieldnames or []

        # Column names this importer actually reads anywhere below — used both to
        # detect "this isn't our CSV format at all" up front and to flag leftover
        # columns (e.g. a raw CRM export's "Birthday"/"Company Name"/"Postal Code")
        # that get silently ignored otherwise.
        _RECOGNIZED_COLUMNS = {
            "first_name", "last_name", "email_1", "email", "email_2",
            "phone_1", "phone", "phone_1_ext", "phone_1_type",
            "phone_2", "phone_2_ext", "phone_2_type",
            "company", "job_title", "lead_source", "birth_date",
            "street_address_1", "street_address", "street_address_2",
            "city", "state", "zip", "coach_email", "notes",
            # "tags"/"status" are the pre-rename names (a CSV exported before Client Tags
            # were split from Communication Tags, and status from pipeline stage) —
            # recognized alongside their replacements so an already-downloaded template
            # or a file re-exported from an older version of this app still imports
            # cleanly with no changes required.
            "client_tag", "tags", "communication_tag",
            "client_status", "status", "pipeline",
        }
        found_columns = {f.strip() for f in fieldnames if f and f.strip()}
        has_name  = "first_name" in found_columns or "last_name" in found_columns
        has_email = "email_1" in found_columns or "email" in found_columns
        if not (has_name or has_email):
            # None of the mandatory identity columns are present at all — every row
            # would silently fall into the "blank row" skip path below, reporting
            # "0 imported" with no explanation. This is almost always a file whose
            # columns don't match CoachOS's expected names (e.g. a CRM export with
            # "First Name"/"Last Name" instead of "first_name"/"last_name") rather
            # than a file that's genuinely empty — fail loudly and say exactly why.
            return Response({
                "detail": (
                    "This file's columns don't match the expected import format — none of "
                    "\"first_name\", \"last_name\", or \"email_1\" were found. "
                    f"Found columns: {', '.join(f for f in fieldnames if f) or '(none)'}. "
                    "Rename your columns to match the CSV format guide (ⓘ next to Import CSV), "
                    "or use \"Export CSV\" first to get a template with the right headers."
                ),
                "expected_columns": ["first_name", "last_name", "email_1"],
                "found_columns": [f for f in fieldnames if f],
            }, status=400)
        extra_columns = sorted(found_columns - _RECOGNIZED_COLUMNS)

        def recover_crammed_row(row):
            """Some spreadsheet round-trips (copy-pasting a raw CSV row into a single
            cell, then re-exporting) end up with an ENTIRE data row jammed into the
            first_name column as one quoted comma-separated blob, with every other
            column blank. That's a distinctive, safe-to-detect shape: re-parse the
            blob as its own CSV row and use those as the real column values instead.
            Returns None if the row doesn't match this pattern."""
            populated = [(k, v) for k, v in row.items() if k and v]
            if len(populated) != 1 or populated[0][0] != fieldnames[0]:
                return None
            blob = populated[0][1]
            if "," not in blob:
                return None
            try:
                parsed = next(csv.reader(io.StringIO(blob)))
            except Exception:
                return None
            if len(parsed) < 2:
                return None
            return dict(zip(fieldnames, parsed))

        for i, row in enumerate(reader, start=2):
            # A row with fewer commas than the header (common in hand-edited/exported-
            # from-elsewhere CSVs — e.g. trailing empty columns just omitted rather than
            # left as ",,,") gets those missing columns filled with None by DictReader,
            # not "" — even though row.get(key, "") looks like it should default safely,
            # it doesn't: the key IS present, just mapped to None, so every .strip() call
            # below would crash the entire import instead of skipping one blank field.
            short_row = any(v is None for v in row.values())
            row = {k: (v if v is not None else "") for k, v in row.items()}
            recovered = recover_crammed_row(row)
            if recovered is not None:
                row = recovered
                short_row = len(row) < len(fieldnames)
            first = row.get("first_name", "").strip()
            last  = row.get("last_name", "").strip()
            email = get_any(row, "email_1", "email")
            if not first and not last and not email:
                skipped += 1
                continue

            # Mandatory fields — same three the New Client form marks with *.
            missing = [name for name, val in (("first_name", first), ("last_name", last), ("email_1", email)) if not val]
            if missing:
                errors.append({"row": i, "error": f'"{f"{first} {last}".strip() or email or "(blank)"}" — missing required field(s): {", ".join(missing)}.'})
                continue

            email_key = email.lower()
            name_key  = (first.lower(), last.lower())
            display_name = f"{first} {last}".strip()
            if email_key in existing_emails:
                errors.append({"row": i, "error": f'"{display_name}" — a client with email "{email}" already exists in this workspace.'})
                continue
            # Same name but a genuinely different email is common in real contact lists
            # (an old email vs a new one, two different people who share a name, etc.) —
            # email_1 is mandatory now, so it's the reliable identity signal; blocking
            # on name alone here silently dropped legitimate, distinct rows that just
            # happened to share a name with someone else already imported. Flag it as a
            # warning instead so it's still imported, with a nudge to double-check.
            name_already_seen = name_key in existing_names

            raw_tags = get_any(row, "client_tag", "tags")
            tags = [t.strip() for t in raw_tags.replace(",", "|").split("|") if t.strip()]
            raw_comm_tags = get_any(row, "communication_tag", "communication_tags")
            communication_tags = [t.strip() for t in raw_comm_tags.replace(",", "|").split("|") if t.strip()]
            client_status = get_any(row, "client_status", "status") or "Lead"
            active = client_status.lower() == "active"

            pipeline_raw = get_any(row, "pipeline")
            pipeline_slug = None
            if pipeline_raw:
                pipeline_slug = stage_by_label.get(pipeline_raw.strip().lower())
                if not pipeline_slug and pipeline_raw.strip().lower() in valid_slugs:
                    pipeline_slug = pipeline_raw.strip().lower()

            # Tries several common date formats (see _DATE_FORMATS) — optional field,
            # so a date we still can't parse is dropped rather than failing the row.
            birth_date = _parse_flexible_date(row.get("birth_date", ""))

            street  = get_any(row, "street_address_1", "street_address")
            street2 = row.get("street_address_2", "").strip()
            city    = row.get("city", "").strip()
            state   = row.get("state", "").strip()
            zip_    = row.get("zip", "").strip()
            primary_address = (
                {"street": street, "street2": street2, "city": city, "state": state, "zip": zip_}
                if (street or street2 or city or state or zip_) else {}
            )

            # When coach_email is blank or doesn't match a real coach in this workspace,
            # default to the workspace owner rather than leaving coach unset — the owner
            # can see/manage every client regardless, so this is a safe, stable default
            # (unlike defaulting to whoever happens to run the import, which would
            # misattribute ownership for clients that were never actually that person's).
            coach_email = row.get("coach_email", "").strip().lower()
            coach = coaches_by_email.get(coach_email) or workspace_owner

            try:
                client_obj = Client.objects.create(
                    workspace=request.user.workspace,
                    coach=coach,
                    first_name=first,
                    last_name=last,
                    email=email,
                    email_2=row.get("email_2", "").strip(),
                    phone=get_any(row, "phone_1", "phone"),
                    phone_ext=row.get("phone_1_ext", "").strip(),
                    phone_type=row.get("phone_1_type", "").strip(),
                    phone_2=row.get("phone_2", "").strip(),
                    phone_2_ext=row.get("phone_2_ext", "").strip(),
                    phone_2_type=row.get("phone_2_type", "").strip(),
                    company=row.get("company", "").strip(),
                    job_title=row.get("job_title", "").strip(),
                    lead_source=row.get("lead_source", "").strip(),
                    birth_date=birth_date,
                    primary_address=primary_address,
                    tags=tags,
                    communication_tags=communication_tags,
                    status=client_status,
                    active_flag=active,
                    notes=row.get("notes", "").strip(),
                )
                created += 1
                existing_emails.add(email_key)
                existing_names.add(name_key)
                if pipeline_raw and not pipeline_slug:
                    warnings.append({
                        "row": i,
                        "warning": f'"{display_name}" — pipeline value "{pipeline_raw}" didn\'t match any '
                                   f'configured stage (Settings → Pipeline); client was imported without a deal.',
                    })
                elif pipeline_slug:
                    deal = Deal.objects.create(
                        workspace=request.user.workspace, client=client_obj,
                        coach=coach, stage=pipeline_slug,
                    )
                    StageHistory.objects.create(
                        workspace=request.user.workspace, deal=deal,
                        to_stage=pipeline_slug, changed_by=request.user,
                    )
                if recovered is not None:
                    warnings.append({
                        "row": i,
                        "warning": f'"{display_name}" — this row\'s data was packed into a single column in the '
                                   f'source file; it was automatically unpacked and imported. Please double-check '
                                   f'it, especially job_title/status/lead_source/coach_email/tags/notes.',
                    })
                elif short_row:
                    warnings.append({
                        "row": i,
                        "warning": f'"{display_name}" — this row has fewer columns than the header row. '
                                   f'Imported, but double-check job_title/status/lead_source/coach_email/tags/notes '
                                   f'for this client — the source file may have shifted or dropped columns.',
                    })
                if name_already_seen:
                    warnings.append({
                        "row": i,
                        "warning": f'"{display_name}" — another client with this exact name (different email) '
                                   f'already exists in this workspace. Imported as a separate client; please '
                                   f'verify these aren\'t the same person before keeping both.',
                    })
            except Exception as e:
                errors.append({"row": i, "error": str(e)})

        return Response({
            "created": created, "skipped": skipped, "errors": errors, "warnings": warnings,
            "extra_columns": extra_columns,
        }, status=201)


class ClientNoteViewSet(viewsets.ModelViewSet):
    """CRUD /api/clients/{client_pk}/notes/"""
    serializer_class   = ClientNoteSerializer
    permission_classes = [IsCoachOrAbove]

    def _get_client(self):
        return get_object_or_404(_client_qs(self.request), pk=self.kwargs["client_pk"])

    def get_queryset(self):
        return ClientNote.objects.filter(
            workspace=self.request.user.workspace,
            client_id=self.kwargs["client_pk"],
            client__in=_client_qs(self.request),
        )

    def list(self, request, *args, **kwargs):
        client = self._get_client()
        _log(request, client, "viewed_notes")
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        client = self._get_client()
        note = serializer.save(workspace=self.request.user.workspace,
                        client=client, created_by=self.request.user)
        _log(self.request, client, "created_note")
        if note.visible_to_client:
            from tasks.email import send_note_shared_email
            send_note_shared_email.delay(str(note.id))

    def perform_update(self, serializer):
        was_visible = serializer.instance.visible_to_client
        instance = serializer.save()
        _log(self.request, instance.client, "updated_note")
        if not was_visible and instance.visible_to_client:
            from tasks.email import send_note_shared_email
            send_note_shared_email.delay(str(instance.id))

    def perform_destroy(self, instance):
        _log(self.request, instance.client, "deleted_note")
        instance.delete()

    @action(detail=False, methods=["post"], url_path="suggest")
    def suggest(self, request, client_pk=None):
        """POST /api/clients/{client_pk}/notes/suggest/ — AI drafts for a session note.

        Body: {"notes": "<raw session notes>"}. Returns tightened notes, a coach
        reflection, and a commitment draft. Nothing is persisted here — the coach
        accepts/rejects each field client-side, then saves through the normal
        create/update endpoints as usual.
        """
        from .ai_notes import generate_session_suggestions, AISuggestionError

        client = self._get_client()
        try:
            suggestions = generate_session_suggestions(request.data.get("notes", ""))
        except AISuggestionError as exc:
            return Response({"detail": str(exc)}, status=400)
        _log(request, client, "requested_ai_note_suggestion")
        return Response(suggestions)

    @action(detail=False, methods=["get"], url_path="export")
    def export(self, request, client_pk=None):
        """GET /api/clients/{client_pk}/notes/export/ — download all notes as plain text."""
        import json
        from django.http import HttpResponse
        client = self._get_client()
        notes  = self.get_queryset().order_by("-created_at")

        lines = [
            f"Notes Export — {client.full_name}",
            f"Exported by: {request.user.full_name}",
            "=" * 60,
            "",
        ]
        for n in notes:
            created = n.created_at.strftime("%a %b %d, %Y at %I:%M %p UTC")
            author  = n.created_by.full_name if n.created_by else "Unknown"
            lines.append(f"[{n.note_type.upper()}]  {created}  —  {author}")
            lines.append("-" * 60)

            # Structured session notes
            if n.text.startswith("##STRUCTURED##"):
                try:
                    data = json.loads(n.text[len("##STRUCTURED##"):])
                    if data.get("notes"):
                        lines += ["NOTES:", data["notes"], ""]
                    if data.get("reflection"):
                        lines += ["COACH REFLECTION:", data["reflection"], ""]
                    if data.get("commitment"):
                        lines += ["COMMITMENT:", data["commitment"], ""]
                except Exception:
                    lines.append(n.text)
            else:
                lines.append(n.text)
            lines.append("")

        content = "\n".join(lines)
        safe_name = client.full_name.replace(" ", "_")
        response = HttpResponse(content, content_type="text/plain; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="notes_{safe_name}.txt"'
        return response


class AssessmentViewSet(viewsets.ModelViewSet):
    """GET/DELETE /api/clients/{client_id}/assessments/ + POST upload/"""
    serializer_class   = AssessmentSerializer
    permission_classes = [IsAssistantOrAbove]

    def get_permissions(self):
        if self.action == "destroy":
            return [IsBusinessOwnerOrSuperuser()]
        # onlyoffice_file/onlyoffice_callback are called by the OnlyOffice Document
        # Server itself (no user session) — their own JWT check is the real gate,
        # so this class-level override must not force IsAssistantOrAbove on them.
        if self.action in ("onlyoffice_file", "onlyoffice_callback"):
            return [AllowAny()]
        return [IsAssistantOrAbove()]

    def _get_client(self):
        return get_object_or_404(_client_qs(self.request), pk=self.kwargs["client_pk"])

    def get_queryset(self):
        return Assessment.objects.filter(
            workspace=self.request.user.workspace,
            client_id=self.kwargs["client_pk"],
            client__in=_client_qs(self.request),
        )

    def list(self, request, *args, **kwargs):
        client = self._get_client()
        _log(request, client, "viewed_assessments")
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        _log(request, instance.client, "downloaded_file", file_name=instance.file_name)
        return super().retrieve(request, *args, **kwargs)

    def perform_create(self, serializer):
        client = self._get_client()
        serializer.save(workspace=self.request.user.workspace,
                        client=client, uploaded_by=self.request.user)

    def perform_destroy(self, instance):
        _log(self.request, instance.client, "deleted_file", file_name=instance.file_name)
        instance.delete()

    @action(detail=False, methods=["post"], url_path="upload",
            parser_classes=[MultiPartParser])
    def upload(self, request, client_pk=None):
        """POST /api/clients/{id}/assessments/upload/ — upload file to S3"""
        file = request.FILES.get("file")
        if not file:
            return Response({"detail": "No file provided."}, status=400)

        assessment_type = request.data.get("assessment_type", "other")
        date_str        = request.data.get("date", timezone.now().date().isoformat())
        visible         = request.data.get("visible_to_client", "false").lower() == "true"

        ext     = file.name.rsplit(".", 1)[-1].lower() if "." in file.name else "bin"
        s3_key  = f"assessments/{request.user.workspace.id}/{client_pk}/{uuid.uuid4()}.{ext}"

        try:
            default_storage.save(s3_key, file)
        except Exception as e:
            return Response({"detail": str(e)}, status=500)

        client = get_object_or_404(_client_qs(request), pk=client_pk)
        obj    = Assessment.objects.create(
            workspace=request.user.workspace,
            client=client,
            uploaded_by=request.user,
            assessment_type=assessment_type,
            date=date_str,
            file_s3_key=s3_key,
            file_name=file.name,
            visible_to_client=visible,
        )
        _log(request, client, "uploaded_file", file_name=file.name)
        return Response(AssessmentSerializer(obj, context={"request": request}).data,
                        status=201)

    def _doc_server_file_url(self, obj):
        """Mirrors apps.library.views._doc_server_file_url — routes the OnlyOffice
        container through our own backend rather than a presigned S3/MinIO URL, since
        JWT + presigned-query-string auth can't coexist on the same request. Carries a
        `doc` token bound to this one file (apps.accounts.onlyoffice_auth)."""
        if not obj.file_s3_key:
            return None
        return sign_doc_url(
            f"{dj_settings.ONLYOFFICE_CALLBACK_BASE_URL}"
            f"/api/clients/{obj.client_id}/assessments/{obj.id}/onlyoffice-file/",
            "assessment-file", obj.id,
        )

    @action(detail=True, methods=["get"], url_path="edit-config")
    def edit_config(self, request, pk=None, client_pk=None):
        """GET /api/clients/{client_pk}/assessments/{id}/edit-config/?mode=view|edit —
        OnlyOffice editor config, same pattern as library.KnowledgeItemViewSet.edit_config."""
        obj = self.get_object()
        if not obj.file_s3_key:
            return Response({"detail": "No file to preview."}, status=status.HTTP_400_BAD_REQUEST)

        from apps.accounts.permissions import has_tab_access
        is_owner    = request.user.role == "business_owner"
        is_uploader = obj.uploaded_by_id == request.user.id
        # The client's coach (get_object is already limited to clients this user can
        # see) may edit, as anyone with Clients → edit — same right as editing the client.
        can_edit    = is_owner or is_uploader or has_tab_access(request.user, "clients", "edit")

        requested_mode = request.query_params.get("mode", "view")
        from config.middleware import is_demo_workspace_id, DEMO_INTEGRATIONS_DISABLED_DETAIL
        if requested_mode == "edit" and is_demo_workspace_id(obj.workspace_id):
            return Response({"detail": DEMO_INTEGRATIONS_DISABLED_DETAIL}, status=status.HTTP_403_FORBIDDEN)
        if requested_mode == "edit" and not can_edit:
            return Response({"detail": "You don't have permission to edit this client's files."},
                             status=status.HTTP_403_FORBIDDEN)
        mode = "edit" if (requested_mode == "edit" and can_edit) else "view"

        ext = obj.file_name.rsplit(".", 1)[-1].lower() if "." in obj.file_name else ""
        doc_type = ONLYOFFICE_DOC_TYPES.get(ext)
        if not doc_type:
            return Response({"detail": "This file type can't be previewed with the document editor."},
                             status=status.HTTP_400_BAD_REQUEST)

        file_url = self._doc_server_file_url(obj)
        if not file_url:
            return Response({"detail": "File is unavailable."}, status=status.HTTP_400_BAD_REQUEST)

        import hashlib
        key = hashlib.md5(
            f"{obj.id}-{obj.version}-{obj.updated_at.timestamp()}".encode()
        ).hexdigest()
        callback_url = sign_doc_url(
            f"{dj_settings.ONLYOFFICE_CALLBACK_BASE_URL}"
            f"/api/clients/{obj.client_id}/assessments/{obj.id}/onlyoffice-callback/",
            "assessment-callback", obj.id,
        )

        config = {
            "document": {
                "fileType": ext,
                "key":      key,
                "title":    obj.file_name,
                "url":      file_url,
                "permissions": {"edit": mode == "edit", "download": True, "print": True},
            },
            "documentType": doc_type,
            "editorConfig": {
                "callbackUrl": callback_url,
                "user": {"id": str(request.user.id), "name": request.user.full_name or request.user.email},
                "mode": mode,
                "customization": {"forcesave": mode == "edit"},
            },
        }
        if dj_settings.ONLYOFFICE_JWT_SECRET:
            import jwt
            config["token"] = jwt.encode(config, dj_settings.ONLYOFFICE_JWT_SECRET, algorithm="HS256")

        return Response({"config": config, "server_url": dj_settings.ONLYOFFICE_SERVER_URL})

    @action(detail=True, methods=["post"], url_path="convert-to-pdf")
    def convert_to_pdf(self, request, pk=None, client_pk=None):
        """POST /api/clients/{client_pk}/assessments/{id}/convert-to-pdf/ — converts an
        Office document to PDF via OnlyOffice's ConvertService and saves the result as
        a NEW client File (the original is untouched), so it can be downloaded or attached
        to a Client Communication email as a real PDF. Body may include `assessment_type`
        (which File category/"folder" to file the PDF under — defaults to the source
        file's own category) and `visible_to_client` (defaults to false, same as before)."""
        obj = self.get_object()
        if not obj.file_s3_key:
            return Response({"detail": "No file to convert."}, status=status.HTTP_400_BAD_REQUEST)

        ext = obj.file_name.rsplit(".", 1)[-1].lower() if "." in obj.file_name else ""
        if ext == "pdf":
            return Response({"detail": "This file is already a PDF."}, status=status.HTTP_400_BAD_REQUEST)
        if ext not in ONLYOFFICE_DOC_TYPES:
            return Response({"detail": "This file type can't be converted to PDF."},
                             status=status.HTTP_400_BAD_REQUEST)

        assessment_type = request.data.get("assessment_type") or obj.assessment_type
        valid_types = {c[0] for c in Assessment.AssessmentType.choices}
        if assessment_type not in valid_types:
            return Response({"detail": "Invalid assessment_type."}, status=status.HTTP_400_BAD_REQUEST)
        visible_to_client = str(request.data.get("visible_to_client", "false")).lower() == "true"

        import hashlib, uuid as uuid_lib, requests

        # ConvertService fetches `url` itself; the file-bound `doc` token in the URL is
        # what onlyoffice_file checks.
        source_url = self._doc_server_file_url(obj)
        if not source_url:
            return Response({"detail": "File is unavailable."}, status=status.HTTP_400_BAD_REQUEST)

        convert_key = hashlib.md5(f"convert-{obj.id}-{uuid_lib.uuid4()}".encode()).hexdigest()
        payload = {
            "async": False,
            "filetype": ext,
            "outputtype": "pdf",
            "title": obj.file_name,
            "key": convert_key,
            "url": source_url,
        }
        if dj_settings.ONLYOFFICE_JWT_SECRET:
            import jwt
            payload["token"] = jwt.encode(payload, dj_settings.ONLYOFFICE_JWT_SECRET, algorithm="HS256")

        try:
            resp = requests.post(
                f"{dj_settings.ONLYOFFICE_INTERNAL_URL}/ConvertService.ashx",
                json=payload,
                headers={"Accept": "application/json"},
                timeout=60,
            )
            data = resp.json()
        except Exception as e:
            return Response({"detail": f"Conversion request failed: {e}"}, status=status.HTTP_502_BAD_GATEWAY)

        if data.get("error"):
            return Response({"detail": f"Conversion failed (error {data['error']})."},
                             status=status.HTTP_502_BAD_GATEWAY)
        file_url = data.get("fileUrl")
        if not file_url:
            return Response({"detail": "Conversion did not return a file."}, status=status.HTTP_502_BAD_GATEWAY)

        try:
            pdf_resp = requests.get(file_url, timeout=60)
            pdf_resp.raise_for_status()
        except Exception as e:
            return Response({"detail": f"Could not download converted file: {e}"},
                             status=status.HTTP_502_BAD_GATEWAY)

        from django.core.files.base import ContentFile
        base_name = obj.file_name.rsplit(".", 1)[0] if "." in obj.file_name else obj.file_name
        new_file_name = f"{base_name}.pdf"
        new_key = f"assessments/{obj.workspace_id}/{obj.client_id}/{uuid_lib.uuid4()}.pdf"
        default_storage.save(new_key, ContentFile(pdf_resp.content))

        new_obj = Assessment.objects.create(
            workspace=obj.workspace, client=obj.client, uploaded_by=request.user,
            assessment_type=assessment_type, date=timezone.now().date(),
            file_s3_key=new_key, file_name=new_file_name, visible_to_client=visible_to_client,
        )
        _log(request, obj.client, "converted_to_pdf", file_name=obj.file_name)
        return Response(AssessmentSerializer(new_obj, context={"request": request}).data,
                        status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["get"], url_path="onlyoffice-file",
            permission_classes=[AllowAny], authentication_classes=[])
    def onlyoffice_file(self, request, pk=None, client_pk=None):
        """GET .../onlyoffice-file/ — serves the raw file to the OnlyOffice Document
        Server (editor and ConvertService). Not user-authenticated: requires the `doc`
        token we put in the URL, valid only for this file."""
        if not doc_token_ok(request, "assessment-file", pk):
            return Response({"detail": "Invalid or missing document token."}, status=status.HTTP_403_FORBIDDEN)

        try:
            obj = Assessment.objects.get(pk=pk, client_id=client_pk)
        except Assessment.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        if not obj.file_s3_key:
            return Response(status=status.HTTP_404_NOT_FOUND)

        import mimetypes
        from django.http import FileResponse
        content_type = mimetypes.guess_type(obj.file_name)[0] or "application/octet-stream"
        return FileResponse(default_storage.open(obj.file_s3_key, "rb"), content_type=content_type)

    @action(detail=True, methods=["post"], url_path="onlyoffice-callback",
            permission_classes=[AllowAny], authentication_classes=[])
    def onlyoffice_callback(self, request, pk=None, client_pk=None):
        """POST from the OnlyOffice Document Server when a document is saved.
        Not user-authenticated. Requires the file-bound `doc` token from the callback URL
        AND a body signed by the doc server; only the signed body's values are used —
        same as apps.library.views.onlyoffice_callback."""
        if not doc_token_ok(request, "assessment-callback", pk):
            return Response({"error": 1})
        body = signed_callback_body(request)
        if body is None:
            return Response({"error": 1})

        try:
            obj = Assessment.objects.get(pk=pk, client_id=client_pk)
        except Assessment.DoesNotExist:
            return Response({"error": 1})

        # Same as apps.library.views.onlyoffice_callback: never save into the demo workspace.
        from config.middleware import is_demo_workspace_id
        if is_demo_workspace_id(obj.workspace_id):
            return Response({"error": 0})

        # status 2 = ready for saving (editor closed), 6 = force-save while still open
        if body.get("status") in (2, 6):
            download_url = internal_download_url(body.get("url"))
            if download_url:
                import requests
                resp = requests.get(download_url, timeout=30)
                if resp.status_code == 200:
                    from django.core.files.base import ContentFile
                    ext = obj.file_name.rsplit(".", 1)[-1] if "." in obj.file_name else "bin"
                    new_key = f"assessments/{obj.workspace_id}/{obj.client_id}/{uuid.uuid4()}.{ext}"
                    default_storage.save(new_key, ContentFile(resp.content))

                    prev = list(obj.previous_versions or [])
                    if obj.file_s3_key:
                        prev.append({"version": obj.version, "s3_key": obj.file_s3_key,
                                      "replaced_at": timezone.now().isoformat()})
                    obj.previous_versions = prev
                    obj.version += 1
                    obj.file_s3_key = new_key
                    obj.save(update_fields=["file_s3_key", "version", "previous_versions", "updated_at"])

        return Response({"error": 0})


class ClientMessageDraftViewSet(viewsets.ModelViewSet):
    """CRUD /api/clients/{client_pk}/messages/ — draft/edit client-communication emails.
    Owner-only for now — there's no dedicated tab permission for this yet (same call
    made for the Email Communication page), so it's locked down rather than left open
    to every coach by the older, coarser role check."""
    serializer_class   = ClientMessageDraftSerializer
    permission_classes = [IsBusinessOwner]

    def _get_client(self):
        return get_object_or_404(_client_qs(self.request), pk=self.kwargs["client_pk"])

    def get_queryset(self):
        return ClientMessageDraft.objects.filter(
            workspace=self.request.user.workspace,
            client_id=self.kwargs["client_pk"],
            client__in=_client_qs(self.request),
        )

    def list(self, request, *args, **kwargs):
        client = self._get_client()
        _log(request, client, "viewed_message_drafts")
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        client = self._get_client()
        serializer.save(workspace=self.request.user.workspace,
                        client=client, created_by=self.request.user)
        _log(self.request, client, "created_message_draft")

    def perform_update(self, serializer):
        instance = serializer.save()
        _log(self.request, instance.client, "updated_message_draft")

    def perform_destroy(self, instance):
        _log(self.request, instance.client, "deleted_message_draft")
        instance.delete()

    @action(detail=True, methods=["post"], url_path="send")
    def send(self, request, client_pk=None, pk=None):
        """POST /api/clients/{client_pk}/messages/{id}/send/ — email this draft to the
        client now, and log it as a completed Activity so it shows up in their timeline."""
        draft = self.get_object()
        if not draft.client.email:
            return Response({"detail": "This client has no email address on file."}, status=400)
        if not draft.subject.strip() and not draft.intro.strip():
            return Response({"detail": "Add a subject or message before sending."}, status=400)

        from tasks.email import send_client_communication_email
        try:
            send_client_communication_email(str(draft.id))
        except Exception as e:
            return Response({"detail": f"Failed to send: {e}"}, status=502)

        draft.refresh_from_db()

        from apps.activities.models import Activity
        from django.utils import timezone
        now = timezone.now()
        Activity.objects.create(
            workspace=request.user.workspace,
            coach=request.user,
            client=draft.client,
            activity_type=Activity.ActivityType.CLIENT_COMMUNICATION,
            title=f"Email: {draft.subject or '(no subject)'}",
            status=Activity.Status.COMPLETED,
            start_at=now, end_at=now,
            notes=draft.intro,
        )
        _log(request, draft.client, "sent_message", subject=draft.subject)
        return Response(ClientMessageDraftSerializer(draft, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="attach",
            parser_classes=[MultiPartParser])
    def attach(self, request, client_pk=None, pk=None):
        """POST /api/clients/{client_pk}/messages/{id}/attach/ — attach a file (ad-hoc, per-message)."""
        file = request.FILES.get("file")
        if not file:
            return Response({"detail": "No file provided."}, status=400)
        if file.size > 25 * 1024 * 1024:
            return Response({"detail": "File must be under 25 MB."}, status=400)

        draft = self.get_object()
        ext    = file.name.rsplit(".", 1)[-1].lower() if "." in file.name else "bin"
        s3_key = f"message-attachments/{request.user.workspace.id}/{draft.id}/{uuid.uuid4()}.{ext}"
        try:
            default_storage.save(s3_key, file)
        except Exception as e:
            return Response({"detail": str(e)}, status=500)

        attachments = list(draft.attachments or [])
        attachments.append({"s3_key": s3_key, "file_name": file.name, "size": file.size})
        draft.attachments = attachments
        draft.save(update_fields=["attachments", "updated_at"])
        return Response(ClientMessageDraftSerializer(draft, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="attach-existing")
    def attach_existing(self, request, client_pk=None, pk=None):
        """POST /api/clients/{client_pk}/messages/{id}/attach-existing/  Body: {assessment_id}
        Attach one of this client's existing Files (Assessment records) by reference —
        no re-upload, just points at the same S3 object."""
        draft = self.get_object()
        assessment_id = request.data.get("assessment_id")
        if not assessment_id:
            return Response({"detail": "assessment_id is required."}, status=400)

        assessment = get_object_or_404(
            Assessment.objects.filter(workspace=request.user.workspace, client_id=client_pk),
            pk=assessment_id,
        )

        attachments = list(draft.attachments or [])
        if not any(a.get("s3_key") == assessment.file_s3_key for a in attachments):
            try:
                size = default_storage.size(assessment.file_s3_key)
            except Exception:
                size = None
            attachments.append({
                "s3_key": assessment.file_s3_key,
                "file_name": assessment.file_name,
                "size": size,
            })
            draft.attachments = attachments
            draft.save(update_fields=["attachments", "updated_at"])
        return Response(ClientMessageDraftSerializer(draft, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="remove-attachment")
    def remove_attachment(self, request, client_pk=None, pk=None):
        """POST /api/clients/{client_pk}/messages/{id}/remove-attachment/  Body: {s3_key}"""
        draft  = self.get_object()
        s3_key = request.data.get("s3_key")
        attachments = [a for a in (draft.attachments or []) if a.get("s3_key") != s3_key]
        if len(attachments) != len(draft.attachments or []):
            # Don't delete the underlying S3 object if it's actually a client File
            # (Assessment) attached by reference — only ad-hoc uploads own their object.
            is_referenced_file = Assessment.objects.filter(
                workspace=request.user.workspace, file_s3_key=s3_key,
            ).exists()
            if not is_referenced_file:
                try:
                    default_storage.delete(s3_key)
                except Exception:
                    pass
            draft.attachments = attachments
            draft.save(update_fields=["attachments", "updated_at"])
        return Response(ClientMessageDraftSerializer(draft, context={"request": request}).data)


class ClientGoalViewSet(viewsets.ModelViewSet):
    serializer_class   = ClientGoalSerializer
    permission_classes = [IsCoachOrAbove]

    def get_queryset(self):
        return ClientGoal.objects.filter(
            workspace=self.request.user.workspace,
            client_id=self.kwargs["client_pk"],
            client__in=_client_qs(self.request),
        ).select_related("created_by").prefetch_related("progress_entries")

    def list(self, request, *args, **kwargs):
        client = get_object_or_404(_client_qs(request), pk=self.kwargs["client_pk"])
        _log(request, client, "viewed_goals")
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        client = get_object_or_404(_client_qs(self.request), pk=self.kwargs["client_pk"])
        goal = serializer.save(workspace=self.request.user.workspace,
                        client=client, created_by=self.request.user)
        if goal.visible_to_client:
            from tasks.email import send_goal_shared_email
            send_goal_shared_email.delay(str(goal.id))

    def perform_update(self, serializer):
        was_visible = serializer.instance.visible_to_client
        goal = serializer.save()
        # Only the share action itself (False -> True) notifies — editing an
        # already-shared goal's title/date, or unsharing it, stays silent.
        if not was_visible and goal.visible_to_client:
            from tasks.email import send_goal_shared_email
            send_goal_shared_email.delay(str(goal.id))


# ── Coach Availability tab ───────────────────────────────────────────────────────
# Weekly open-hours blocks the assigned coach offers THIS specific client — scoped
# per (coach, client) pair, not shared across the coach's whole caseload (confirmed
# product decision, not an oversight — see CoachAvailabilityRule's model docstring).
class CoachAvailabilityRuleViewSet(viewsets.ModelViewSet):
    serializer_class   = CoachAvailabilityRuleSerializer
    permission_classes = [IsCoachOrAbove]

    def get_queryset(self):
        from apps.activities.models import CoachAvailabilityRule
        return CoachAvailabilityRule.objects.filter(
            workspace=self.request.user.workspace,
            client_id=self.kwargs["client_pk"],
            client__in=_client_qs(self.request),
        )

    def perform_create(self, serializer):
        client = get_object_or_404(_client_qs(self.request), pk=self.kwargs["client_pk"])
        # The assigned coach's own availability for this client — not whoever happens
        # to be adding the rule (relevant when a business owner edits a coach's client).
        coach = client.coach or self.request.user
        serializer.save(workspace=self.request.user.workspace, client=client, coach=coach)


# ── Email Communication tab ─────────────────────────────────────────────────────
# Two read-only endpoints powering the Email Communication page: what's actually gone
# out (EmailLog, written by tasks.email.send_* on every client-facing send) and what's
# expected to go out next (computed live from subscription billing schedules + pending
# session reminders — nothing "scheduled" is persisted, it's a projection).

from rest_framework.decorators import api_view, permission_classes as _pc
from datetime import timedelta


def _email_log_row(e):
    from tasks.email_log import type_info
    label = type_info(e.use_case)[0] if e.use_case else e.get_category_display()
    return {
        "id": str(e.id),
        "use_case": e.use_case or e.category,
        "category": e.category,
        "category_label": label,
        "label": label,
        "audience": e.audience,
        "status": e.status,
        "error": e.error,
        "subject": e.subject,
        "recipient_email": e.recipient_email,
        "client_id": str(e.client_id) if e.client_id else None,
        "client_name": e.client.full_name if e.client_id else "",
        "sent_at": e.sent_at.isoformat(),
        "related_id": e.related_id,
    }


@api_view(["GET"])
@_pc([IsBusinessOwner])
def email_log_sent(request):
    """GET /api/clients/email-log/?days=30&client=&audience=&status=&use_case= — every
    workspace email sent (or failed) in the last N days, to clients, coaches and team.
    audience: client | coach | team; status: sent | failed."""
    try:
        days = int(request.query_params.get("days", 30))
    except ValueError:
        days = 30
    since = timezone.now() - timedelta(days=days)
    qs = (EmailLog.objects
          .filter(workspace=request.user.workspace, sent_at__gte=since)
          .select_related("client"))
    for param, field in (("client", "client_id"), ("category", "category"), ("audience", "audience"),
                         ("status", "status"), ("use_case", "use_case")):
        value = request.query_params.get(param)
        if value:
            qs = qs.filter(**{field: value})
    return Response([_email_log_row(e) for e in qs[:1000]])


@api_view(["GET"])
@_pc([IsBusinessOwner])
def email_log_detail(request, pk):
    """GET /api/clients/email-log/<id>/ — full detail for one sent email, including the
    body_html snapshot captured at send time (what the recipient actually saw, not a
    live re-render — templates/branding may have changed since)."""
    try:
        e = EmailLog.objects.select_related("client").get(pk=pk, workspace=request.user.workspace)
    except EmailLog.DoesNotExist:
        return Response({"detail": "Not found."}, status=404)
    return Response({**_email_log_row(e), "body_html": e.body_html})


@api_view(["GET"])
@_pc([IsBusinessOwner])
def email_log_scheduled(request):
    """GET /api/clients/email-log/scheduled/?days=30 — every email the scheduled jobs will
    send in the next N days (session reminders + coach copies, recurring invoices,
    pipeline follow-ups to owner / coach / client), computed live by
    tasks.email_forecast.scheduled_items from the same rules the senders use."""
    try:
        days = min(int(request.query_params.get("days", 30)), 90)
    except ValueError:
        days = 30
    from tasks.email_forecast import scheduled_items
    return Response(scheduled_items(request.user.workspace, days))


@api_view(["GET"])
@_pc([IsBusinessOwner])
def email_log_scheduled_preview(request):
    """GET /api/clients/email-log/scheduled/preview/?kind=reminder|invoice|pipeline&… —
    the upcoming email rendered with real data (the item's `preview` params from the
    scheduled list). Nothing is sent, logged or saved."""
    from tasks.email_forecast import preview
    data = preview(request.user.workspace, request.query_params)
    if not data:
        return Response({"detail": "This email can't be previewed right now."}, status=404)
    return Response(data)
