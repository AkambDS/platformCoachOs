"""CoachOS — Base Settings"""
import environ
from pathlib import Path
from datetime import timedelta
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent.parent
env = environ.Env(DEBUG=(bool, False))
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("SECRET_KEY", default=None)
if not SECRET_KEY:
    raise ImproperlyConfigured(
        "SECRET_KEY environment variable is not set. "
        "Generate one with: python -c \"from django.utils.crypto import get_random_string; "
        "print(get_random_string(50))\" and add it to your .env file."
    )
DEBUG               = env("DEBUG", default="False")
ALLOWED_HOSTS       = env.list("ALLOWED_HOSTS", default=[])
REGISTRATION_OPEN   = env.bool("REGISTRATION_OPEN", default=False)

DJANGO_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    "django.contrib.sites",
]

THIRD_PARTY_APPS = [
    #"anymail",
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "allauth",
    "allauth.account",
    "allauth.socialaccount",
    "allauth.socialaccount.providers.google",
    "allauth.socialaccount.providers.zoom",
    "drf_spectacular",
    "djstripe",
    "django_celery_beat",
    "django_celery_results",
    "storages",
    "django_filters",
]

LOCAL_APPS = [
    "apps.accounts",
    "apps.clients",
    "apps.activities",
    "apps.pipeline",
    "apps.invoicing",
    "apps.reports",
    "apps.portal",
    "apps.library",
    "apps.settings_app",
    "apps.feedback",
    "apps.audit",
    "apps.superadmin",
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "allauth.account.middleware.AccountMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "config.middleware.WorkspaceTenantMiddleware",
    "config.middleware.DemoWorkspaceReadOnlyMiddleware",
]

ROOT_URLCONF    = "config.urls"
SITE_ID         = 1
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [BASE_DIR / "templates"],
    "APP_DIRS": True,
    "OPTIONS": {"context_processors": [
        "django.template.context_processors.debug",
        "django.template.context_processors.request",
        "django.contrib.auth.context_processors.auth",
        "django.contrib.messages.context_processors.messages",
    ]},
}]

DATABASES = {
    "default": env.db(
        "DATABASE_URL",
        default="postgresql://postgres:postgres@localhost:5432/coachos"
    )
}
# TCP keepalives: a connection whose other end has silently gone away (RDS failover or
# maintenance, network drop) raises an error within ~2 min (60 s idle + 5 × 10 s probes)
# instead of blocking forever. Incident 2026-12-17: celery-beat froze for 4 days, most
# likely on exactly that. config/beat.py's watchdog is the second line of defence.
DATABASES["default"]["OPTIONS"] = {
    "connect_timeout": 10,
    "keepalives": 1,
    "keepalives_idle": 60,
    "keepalives_interval": 10,
    "keepalives_count": 5,
}

_REDIS_URL = env("REDIS_URL", default="")
if _REDIS_URL:
    CACHES = {"default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": _REDIS_URL,
    }}
else:
    CACHES = {"default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
    }}

AUTH_USER_MODEL   = "accounts.User"
LANGUAGE_CODE     = "en-us"
TIME_ZONE         = "UTC"
USE_I18N          = True
USE_TZ            = True
STATIC_URL        = "/static/"
STATIC_ROOT       = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ── DRF ───────────────────────────────────────────────────────────────────
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "apps.accounts.authentication.CookieJWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
    ),
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "apps.accounts.error_logging.drf_exception_handler",
    "DEFAULT_PAGINATION_CLASS": "apps.accounts.pagination.DefaultPagination",
    "PAGE_SIZE": 25,
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    # Exactly one trusted proxy (nginx) sits in front of Django, so take the client IP
    # from the last X-Forwarded-For entry nginx appended — not the whole client-supplied
    # header, which anyone can forge to dodge every per-IP throttle below.
    "NUM_PROXIES": 1,
    # Rate limiting — applied per-view; these define the buckets.
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon":           "200/hour",   # general unauthenticated API calls
        "user":           "2000/hour",  # general authenticated API calls
        "login":          "10/minute",  # login attempts per IP
        "password_reset": "5/minute",   # password-reset requests per IP
        "register":       "5/hour",     # workspace registrations per IP
        "demo_lead":      "30/hour",    # demo-tour lead capture + tour-event pings per IP
        "portal_request_code": "5/minute",  # client-portal login-code requests per IP
    },
}

# ── JWT ───────────────────────────────────────────────────────────────────
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME":    timedelta(minutes=30),  # was 8h — short window limits damage if stolen
    "REFRESH_TOKEN_LIFETIME":   timedelta(days=7),      # was 30d — 7 days is standard for SaaS
    "ROTATE_REFRESH_TOKENS":    True,   # every refresh issues a new refresh token
    "BLACKLIST_AFTER_ROTATION": True,   # old refresh token immediately invalidated
    "UPDATE_LAST_LOGIN":        True,
    "SIGNING_KEY":              env("JWT_SIGNING_KEY", default=SECRET_KEY),
    "AUTH_HEADER_TYPES":        ("Bearer",),
    "TOKEN_OBTAIN_SERIALIZER":  "apps.accounts.serializers.CoachOSTokenObtainPairSerializer",
}

# ── OpenAPI ───────────────────────────────────────────────────────────────
SPECTACULAR_SETTINGS = {
    "TITLE": "CoachOS API",
    "DESCRIPTION": "Executive Coaching Platform V1",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

FRONTEND_URL   = env("FRONTEND_URL",   default="http://localhost:5173")
BACKEND_URL    = env("BACKEND_URL",    default="http://localhost:8000")
CRON_SECRET    = env("CRON_SECRET",    default="")
RESEND_API_KEY = env("RESEND_API_KEY", default="")
GOOGLE_CALENDAR_WEBHOOK_TOKEN = env("GOOGLE_CALENDAR_WEBHOOK_TOKEN", default="")
GOOGLE_CLIENT_ID     = env("GOOGLE_CLIENT_ID",     default="")
GOOGLE_CLIENT_SECRET = env("GOOGLE_CLIENT_SECRET", default="")
# One OAuth app ("CoachOS"), registered once on Zoom's Marketplace as an OAuth
# (user-managed) app — NOT the Server-to-Server app type. Every coach connects their
# own Zoom account against this same client id/secret; see docs/integrations.md.
ZOOM_CLIENT_ID       = env("ZOOM_CLIENT_ID",       default="")
ZOOM_CLIENT_SECRET   = env("ZOOM_CLIENT_SECRET",   default="")
# Interim rollout flag (2026-09-30) — the OAuth app above is still blocked on an
# unresolved "Invalid redirect" error from Zoom's own console, so the old
# Server-to-Server flow (apps.settings_app.views._get_zoom_token) stays live and
# reachable while that gets sorted out, instead of leaving Zoom scheduling broken.
# False = one platform-wide Server-to-Server app, credentials below, shared by every
# workspace (no per-workspace setup — see the block comment in settings_app/views.py
# for why that's a deliberate, temporary tradeoff). True = new per-coach "Connect
# Zoom" OAuth flow, matching Google Calendar, using ZOOM_CLIENT_ID/SECRET above
# instead. Flip once Zoom OAuth is confirmed working in prod, then this flag, the
# two env vars below, and the Server-to-Server code path they feed can all be
# deleted — see docs/integrations.md.
ZOOM_OAUTH_ENABLED   = env.bool("ZOOM_OAUTH_ENABLED", default=False)
ZOOM_S2S_ACCOUNT_ID    = env("ZOOM_S2S_ACCOUNT_ID",    default="")
ZOOM_S2S_CLIENT_ID     = env("ZOOM_S2S_CLIENT_ID",     default="")
ZOOM_S2S_CLIENT_SECRET = env("ZOOM_S2S_CLIENT_SECRET", default="")
ANTHROPIC_API_KEY    = env("ANTHROPIC_API_KEY",    default="")
# Dev-only: bypass the real Anthropic call and return canned suggestions, so the
# accept/reject UI can be exercised without API credit. Never set true in production.
AI_NOTES_MOCK        = env.bool("AI_NOTES_MOCK",   default=False)

# ── CORS ──────────────────────────────────────────────────────────────────
CORS_ALLOWED_ORIGINS  = env.list(
    "CORS_ALLOWED_ORIGINS",
    default=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
)
CORS_ALLOWED_ORIGIN_REGEXES = []
CORS_ALLOW_CREDENTIALS = True

# ── Allauth ───────────────────────────────────────────────────────────────
AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
    "allauth.account.auth_backends.AuthenticationBackend",
]
ACCOUNT_EMAIL_REQUIRED        = True
ACCOUNT_USERNAME_REQUIRED     = False
ACCOUNT_AUTHENTICATION_METHOD = "email"
# Our User model has no username field at all (see apps.accounts.models.User) —
# without this, allauth's default user_display() crashes on getattr(user, "username").
ACCOUNT_USER_MODEL_USERNAME_FIELD = None
SOCIALACCOUNT_PROVIDERS = {
    "google": {
        # calendar.events (not the full "calendar" scope) — every Calendar API call this
        # app makes (tasks/calendar.py) is event create/update/delete/watch/list on the
        # coach's own primary calendar; nothing touches calendar management, sharing/ACLs,
        # or settings, so the narrower scope covers 100% of actual usage. Matters for
        # Google's OAuth verification tier — the full "calendar" scope sits in a stricter
        # tier than "calendar.events" (confirm current tiers on Google's scope docs before
        # relying on this, they're periodically revised).
        "SCOPE": ["profile", "email", "https://www.googleapis.com/auth/calendar.events"],
        "AUTH_PARAMS": {"access_type": "offline", "prompt": "consent"},
    },
    "zoom": {
        # meeting:write:meeting ("Create a meeting for a user") covers the only Zoom
        # API call this app makes — POST /v2/users/me/meetings (see
        # apps/settings_app/views.py::zoom_create_meeting). This is the current
        # granular scope name Zoom's newer Marketplace console uses; the classic
        # "meeting:write"/"user:read" pair this used to list doesn't exist as a
        # selectable scope on an app created under that console anymore, so
        # requesting it here made every authorize request fail as an "Invalid
        # redirect" (Zoom's authorize endpoint lumps a granted-scope mismatch into
        # that same generic error). Must match whatever scope is actually enabled
        # on the Zoom app itself in the Marketplace dashboard — this setting alone
        # does not grant it; see integrations.md. Unlike Google, Zoom always returns
        # a refresh token on every authorization, so no extra AUTH_PARAMS (no
        # "offline access" equivalent needed) are required here.
        "SCOPE": ["meeting:write:meeting"],
    },
}
# Defaults to False in allauth — without this, SocialAccount rows get created on
# connect but the actual access/refresh token is discarded, so tasks.calendar's
# Google Calendar API calls silently no-op forever ("No Google token — skipping").
SOCIALACCOUNT_STORE_TOKENS = True
# Skip allauth's intermediate "Continue" confirmation page — go straight to Google
# on GET, so the frontend's "Connect Google Calendar" link works in one click.
SOCIALACCOUNT_LOGIN_ON_GET = True
# Our User model has no settable first_name/last_name (see allauth_adapters.py) —
# without this, every Google connect attempt 500s in allauth's populate_user().
SOCIALACCOUNT_ADAPTER = "apps.accounts.allauth_adapters.SocialAccountAdapter"
# Where allauth sends the browser back after the OAuth connect flow completes.
LOGIN_REDIRECT_URL = f"{FRONTEND_URL}/settings?google_calendar=connected"

# ── Email ─────────────────────────────────────────────────────────────────
# Use SMTP when EMAIL_HOST is set (e.g. Mailpit on port 1025 in dev).
# Falls back to console backend so local dev without Docker still works.
_EMAIL_HOST = env("EMAIL_HOST", default="")
if _EMAIL_HOST:
    EMAIL_BACKEND  = "django.core.mail.backends.smtp.EmailBackend"
    EMAIL_HOST     = _EMAIL_HOST
    EMAIL_PORT     = env.int("EMAIL_PORT",     default=1025)
    EMAIL_USE_TLS  = env.bool("EMAIL_USE_TLS", default=False)
    EMAIL_USE_SSL  = env.bool("EMAIL_USE_SSL", default=False)
    EMAIL_HOST_USER     = env("EMAIL_HOST_USER",     default="")
    EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", default="")
else:
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="CoachOS <noreply@coachos.app>")

# ── Celery ────────────────────────────────────────────────────────────────
CELERY_BROKER_URL      = _REDIS_URL or "memory://"
CELERY_RESULT_BACKEND  = "django-db"
CELERY_ACCEPT_CONTENT  = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_TIMEZONE        = "UTC"
# Session reminder lead times (hours before start) that tasks.reminders actually sends,
# for every workspace. 1h was turned off 2026-11-15 (24h only); add 1 back to re-enable:
# SESSION_REMINDER_HOURS=24,1 in backend/.env — no code or DB change needed.
SESSION_REMINDER_HOURS = env.list("SESSION_REMINDER_HOURS", cast=int, default=[24])

# DatabaseScheduler + freeze watchdog/heartbeat (config/beat.py)
CELERY_BEAT_SCHEDULER  = "config.beat:WatchedDatabaseScheduler"

from celery.schedules import crontab
CELERY_BEAT_SCHEDULE = {
    # Scan for upcoming activities and fire email/SMS reminders — runs every 15 minutes
    "dispatch-activity-reminders": {
        "task": "tasks.reminders.dispatch_activity_reminders",
        "schedule": crontab(minute="*/15"),
    },
    # Google Calendar push-notification channels expire (~1 week max) — renew daily
    "renew-calendar-watch-channels": {
        "task": "tasks.calendar.renew_expiring_watch_channels",
        "schedule": crontab(hour=3, minute=0),
    },
    # Auto-clear a pending client reschedule proposal the coach never confirmed/
    # declined within the workspace's configured TTL (calendar.md §7.2/§9.2 Task 5)
    "expire-stale-reschedule-requests": {
        "task": "tasks.reminders.expire_stale_reschedule_requests",
        "schedule": crontab(hour=4, minute=0),
    },
    # Flip Sent invoices with no payment at all past their due date to Overdue —
    # runs before dispatch-subscription-invoices so a freshly-cloned period invoice
    # never gets swept up by the same run.
    "mark-overdue-invoices": {
        "task": "tasks.invoicing.mark_overdue_invoices",
        "schedule": crontab(hour=6, minute=0),
    },
    # Recurring/subscription invoices — generate + send the next period's invoice once
    # its due date arrives
    "dispatch-subscription-invoices": {
        "task": "tasks.invoicing.dispatch_subscription_invoices",
        "schedule": crontab(hour=7, minute=0),
    },
    # Pipeline follow-up emails for deals stuck past their stage's threshold. Runs every
    # hour; each workspace is handled at 8 AM in its own timezone (tasks.pipeline.SEND_HOUR),
    # so it's 8 AM Eastern year-round regardless of DST.
    "dispatch-pipeline-alerts": {
        "task": "tasks.pipeline.dispatch_pipeline_alerts",
        "schedule": crontab(minute=0),
    },
    # Retry any invite email that failed to send at invitation-creation time
    "retry-pending-invites": {
        "task": "tasks.email.retry_pending_invites",
        "schedule": crontab(minute="*/5"),
    },
    # Site reachability + SSL cert expiry — runs from inside our own infra rather than
    # depending on the public site being reachable to alert about itself. Added after
    # the 2026-09 incident where certbot's renewal silently failed for months with
    # nothing watching for it.
    "check-site-health": {
        "task": "tasks.health.check_site_health",
        "schedule": crontab(minute="*/30"),
    },
}
# The site-health job above only does anything where this is on — production.py turns it
# on; local/dev leave it off so a sleeping laptop doesn't email "Site unreachable".
SITE_HEALTH_CHECK_ENABLED = env.bool("SITE_HEALTH_CHECK_ENABLED", default=False)

# "Payment Received" email to the workspace owner for every card payment
# (tasks.email.send_payment_received_email). Platform-wide; set to False in .env to stop it.
PAYMENT_RECEIVED_EMAIL_ENABLED = env.bool("PAYMENT_RECEIVED_EMAIL_ENABLED", default=True)

# ── Stripe (platform-level — dj-stripe, CoachOS's own billing) ─────────────
STRIPE_LIVE_MODE          = env.bool("STRIPE_LIVE_MODE", default=False)
STRIPE_TEST_SECRET_KEY    = env("STRIPE_TEST_SECRET_KEY", default="")
STRIPE_LIVE_SECRET_KEY    = env("STRIPE_LIVE_SECRET_KEY", default="")
DJSTRIPE_WEBHOOK_SECRET   = env("STRIPE_WEBHOOK_SECRET", default="")
DJSTRIPE_FOREIGN_KEY_TO_FIELD = "id"

# ── Field-level encryption (apps/accounts/crypto.py) ───────────────────────
# Protects third-party secrets stored in a workspace's `integrations` JSON blob — e.g.
# each workspace's own Stripe secret/webhook key (see apps/settings_app/views.py
# stripe_settings), which is unrelated to the platform-level Stripe config above.
# Comma-separated so a rotation can prepend a new key without invalidating old values —
# see apps/accounts/crypto.py's module docstring. Generate one with:
#   python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
FIELD_ENCRYPTION_KEYS = [k for k in env("FIELD_ENCRYPTION_KEY", default="").split(",") if k]

# ── File Storage ─────────────────────────────────────────────────────────
# Dev: set MINIO_ENDPOINT to use local MinIO.
# Prod: leave MINIO_ENDPOINT empty → uses real AWS S3 via IAM instance role.
_minio_endpoint         = env("MINIO_ENDPOINT", default="")
AWS_S3_ENDPOINT_URL     = _minio_endpoint if _minio_endpoint else None

# Bucket — prefer AWS_S3_BUCKET_NAME in prod; fall back to MINIO_BUCKET for dev
AWS_STORAGE_BUCKET_NAME = env("AWS_S3_BUCKET_NAME", default=env("MINIO_BUCKET", default="coachos-files"))
AWS_S3_REGION_NAME      = env("AWS_S3_REGION_NAME", default="us-east-1")
# Force SigV4: without an explicit signature version, boto3 falls back to the legacy
# SigV2 query-string scheme (AWSAccessKeyId/Signature/Expires) for custom (MinIO)
# endpoints. SigV2's signature covers the raw query-string values byte-for-byte, so
# any HTTP client that re-encodes the URL even slightly differently (observed with
# OnlyOffice's Node-based downloader) gets a 400 from MinIO. SigV4 is the modern,
# universally-compatible standard and avoids this class of bug entirely.
AWS_S3_SIGNATURE_VERSION = "s3v4"

# Credentials — only set explicitly when running with MinIO (dev).
# In production on EC2 with IAM instance role, boto3 picks up credentials
# automatically via the instance metadata service — no keys needed.
_access_key = env("AWS_ACCESS_KEY_ID",     default=env("MINIO_ACCESS_KEY", default=""))
_secret_key = env("AWS_SECRET_ACCESS_KEY", default=env("MINIO_SECRET_KEY", default=""))
if _access_key:
    AWS_ACCESS_KEY_ID     = _access_key
    AWS_SECRET_ACCESS_KEY = _secret_key

MINIO_PUBLIC_URL      = env("MINIO_PUBLIC_URL", default="")
AWS_DEFAULT_ACL       = "private"
AWS_S3_FILE_OVERWRITE = False
AWS_QUERYSTRING_AUTH  = True          # presigned URLs for private objects
AWS_QUERYSTRING_EXPIRE = 1800         # presigned URLs expire in 30 minutes

# Django 4.2+ requires STORAGES dict — DEFAULT_FILE_STORAGE alone is ignored.
STORAGES = {
    "default": {
        "BACKEND": "storages.backends.s3boto3.S3Boto3Storage",
    },
    "staticfiles": {
        "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
    },
}

# ── OnlyOffice Document Server (real-time Word/Excel/PPT editing) ──────────
ONLYOFFICE_SERVER_URL       = env("ONLYOFFICE_SERVER_URL", default="http://localhost:8082")
ONLYOFFICE_CALLBACK_BASE_URL = env("ONLYOFFICE_CALLBACK_BASE_URL", default="http://api:8000")
ONLYOFFICE_JWT_SECRET       = env("ONLYOFFICE_JWT_SECRET", default="")
# OnlyOffice's save callback includes a "download the edited file from here" URL built
# from ONLYOFFICE_SERVER_URL (the browser-facing address) — e.g. http://localhost:8082/cache/...
# in dev, or https://domain:8443/cache/... in prod. Our backend can't reach that host from
# inside its own container, so we rewrite it to the docker-network-internal address before
# fetching. Defaults to the dev compose service name; override in prod (see .env.production.template).
ONLYOFFICE_INTERNAL_URL     = env("ONLYOFFICE_INTERNAL_URL", default="http://onlyoffice")

# ── SMS ───────────────────────────────────────────────────────────────────
SMS_BACKEND        = env("SMS_BACKEND",        default="mock")
TWILIO_ACCOUNT_SID = env("TWILIO_ACCOUNT_SID", default="")
TWILIO_AUTH_TOKEN  = env("TWILIO_AUTH_TOKEN",  default="")
TWILIO_FROM_NUMBER = env("TWILIO_FROM_NUMBER", default="")
