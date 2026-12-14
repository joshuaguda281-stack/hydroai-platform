import os
import shlex
from pathlib import Path
from urllib.parse import unquote, urlparse


BASE_DIR = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "local-development-only-change-me")
DEBUG = os.getenv("DJANGO_DEBUG", "false").lower() == "true"
ALLOWED_HOSTS = [host.strip() for host in os.getenv("DJANGO_ALLOWED_HOSTS", "*").split(",") if host.strip()]
ROOT_URLCONF = "hydroai.urls"
WSGI_APPLICATION = "hydroai.wsgi.application"
USE_TZ = True
TIME_ZONE = "UTC"
DEFAULT_AUTO_FIELD = "django.db.models.AutoField"

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "api.apps.ApiConfig",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "api.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]


def parse_database_url(value):
    if "://" not in value:
        parts = dict(part.split("=", 1) for part in shlex.split(value) if "=" in part)
        return {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": parts.get("dbname", ""),
            "USER": parts.get("user", ""),
            "PASSWORD": parts.get("password", ""),
            "HOST": parts.get("host", ""),
            "PORT": parts.get("port", "5432"),
            "CONN_MAX_AGE": int(os.getenv("PGPOOL_MAX_AGE", "60")),
        }
    parsed = urlparse(value)
    if parsed.scheme in {"postgres", "postgresql", "postgresql+psycopg"}:
        return {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": unquote(parsed.path.lstrip("/")),
            "USER": unquote(parsed.username or ""),
            "PASSWORD": unquote(parsed.password or ""),
            "HOST": parsed.hostname or "",
            "PORT": parsed.port or 5432,
            "CONN_MAX_AGE": int(os.getenv("PGPOOL_MAX_AGE", "60")),
        }
    if parsed.scheme == "sqlite":
        name = unquote(parsed.path)
        if name in {"", "/"}:
            name = str(BACKEND_DIR / "hydroai.sqlite3")
        return {"ENGINE": "django.db.backends.sqlite3", "NAME": name}
    raise ValueError("DATABASE_URL must use postgres://, postgresql://, or sqlite://.")


database_url = (os.getenv("DATABASE_URL") or os.getenv("HYDROAI_DB_DSN") or "").strip()
if database_url:
    DATABASES = {"default": parse_database_url(database_url)}
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": str(BACKEND_DIR / "hydroai.sqlite3"),
        }
    }

STATIC_URL = "/static/"
STATIC_ROOT = str(BASE_DIR / "staticfiles")
