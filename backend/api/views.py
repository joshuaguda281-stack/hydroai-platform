import hashlib
import hmac
import json
import math
import mimetypes
import os
import re
import secrets
from datetime import timedelta
from pathlib import Path

import requests
from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db import IntegrityError, connection, transaction
from django.http import FileResponse, HttpResponse, JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt

from .hydrogeology import (
    build_earth_layout_to_core,
    build_parcel,
    build_soil_and_digging_assessment,
    detect_water_body,
    extract_spatial_features,
    fallback_slope_deg,
    fetch_rainfall,
    invert_ves_sounding,
    predict_feasibility,
)
from .models import (
    AdminAuditLog,
    AuthSession,
    Borehole,
    BoreholeEvidence,
    FaultLine,
    PlatformSetting,
    ProviderProfile,
    QuoteRequest,
    UserRecord,
)
from .passwords import hash_password, verify_password


COOKIE_NAME = "hydroai_session"
SESSION_TTL_HOURS = min(720, max(1, int(os.getenv("HYDROAI_SESSION_TTL_HOURS", "168"))))
DEFAULT_GOOGLE_CLIENT_ID = "295498713842-49uq6itcak4h76diksgr32ck0hgjq2qk.apps.googleusercontent.com"
ALLOWED_STATUS_TRANSITIONS = {
    "New": ["Contacted", "Site Visited", "Quoted", "Declined"],
    "Contacted": ["Site Visited", "Quoted", "Declined"],
    "Site Visited": ["Quoted", "Declined"],
    "Quoted": ["Declined"],
    "Declined": ["Contacted"],
}

MODEL_CLASSES = {
    "users": UserRecord,
    "boreholes": Borehole,
    "fault_lines": FaultLine,
    "providers": ProviderProfile,
    "quotes": QuoteRequest,
    "evidence": BoreholeEvidence,
    "settings": PlatformSetting,
    "audit_logs": AdminAuditLog,
}

MODEL_REGISTRY = {
    "users": {
        "label": "Users & Accounts", "singular": "User", "group": "Authentication & Access",
        "pk": "id", "editable": True, "searchable": ["name", "email", "role"],
        "filters": {"role": ["customer", "provider", "admin"], "is_active": ["true", "false"]},
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "name", "label": "Full Name", "type": "text", "required": True},
            {"name": "email", "label": "Email", "type": "email", "required": True},
            {"name": "role", "label": "Role", "type": "select", "options": ["customer", "provider", "admin"], "required": True},
            {"name": "is_active", "label": "Active", "type": "boolean", "default": True},
            {"name": "password", "label": "Set Password (optional on edit)", "type": "password", "writeOnly": True},
            {"name": "created_at", "label": "Created", "type": "datetime", "readOnly": True},
        ],
        "bulk_actions": ["activate", "deactivate", "delete"],
    },
    "boreholes": {
        "label": "Boreholes", "singular": "Borehole", "group": "Hydrogeology & Spatial Data",
        "pk": "id", "editable": True, "searchable": ["site_code", "area_name"],
        "filters": {"is_successful": ["true", "false"], "high_fluoride": ["true", "false"]},
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "site_code", "label": "Site Code", "type": "text", "required": True},
            {"name": "area_name", "label": "Area Name", "type": "text", "required": True},
            {"name": "latitude", "label": "Latitude", "type": "number", "required": True},
            {"name": "longitude", "label": "Longitude", "type": "number", "required": True},
            {"name": "total_depth_m", "label": "Depth (m)", "type": "number"},
            {"name": "yield_m3_hr", "label": "Yield (m³/hr)", "type": "number"},
            {"name": "is_successful", "label": "Successful", "type": "boolean", "default": True},
            {"name": "high_fluoride", "label": "High Fluoride", "type": "boolean", "default": False},
        ],
        "bulk_actions": ["mark_successful", "mark_dry", "delete"],
    },
    "fault_lines": {
        "label": "Fault Lines", "singular": "Fault Line", "group": "Hydrogeology & Spatial Data",
        "pk": "id", "editable": True, "searchable": ["name", "wkt_geometry"], "filters": {},
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "name", "label": "Lineament Name", "type": "text", "required": True},
            {"name": "wkt_geometry", "label": "WKT LINESTRING", "type": "text", "required": True},
        ],
        "bulk_actions": ["delete"],
    },
    "providers": {
        "label": "Drilling Providers", "singular": "Provider", "group": "Marketplace & Operations",
        "pk": "id", "editable": True, "searchable": ["business_name", "county", "contact_phone", "wra_licence_number"],
        "filters": {"verification_status": ["Pending", "Verified", "Rejected"], "availability_status": ["Available", "Paused"]},
        "fields": [
            {"name": "id", "label": "UUID", "type": "text", "readOnly": True},
            {"name": "user_id", "label": "User ID", "type": "number", "required": True},
            {"name": "business_name", "label": "Business Name", "type": "text", "required": True},
            {"name": "contact_phone", "label": "Phone", "type": "text", "required": True},
            {"name": "county", "label": "County", "type": "text", "required": True},
            {"name": "wra_licence_number", "label": "WRA Licence", "type": "text"},
            {"name": "nca_registration_number", "label": "NCA Reg", "type": "text"},
            {"name": "verification_status", "label": "Verification", "type": "select", "options": ["Pending", "Verified", "Rejected"]},
            {"name": "availability_status", "label": "Availability", "type": "select", "options": ["Available", "Paused"]},
            {"name": "rigs_and_equipment", "label": "Rigs & Equipment", "type": "textarea"},
        ],
        "bulk_actions": ["verify", "reject", "delete"],
    },
    "quotes": {
        "label": "Quote Requests", "singular": "Quote Request", "group": "Marketplace & Operations",
        "pk": "id", "editable": True, "searchable": ["customer_name", "customer_email", "provider_name", "area_label"],
        "filters": {"status": ["New", "Contacted", "Site Visited", "Quoted", "Declined"], "water_use": ["Domestic", "Irrigation", "Commercial"]},
        "fields": [
            {"name": "id", "label": "UUID", "type": "text", "readOnly": True},
            {"name": "customer_name", "label": "Customer", "type": "text", "required": True},
            {"name": "customer_email", "label": "Email", "type": "email", "required": True},
            {"name": "provider_name", "label": "Provider", "type": "text", "required": True},
            {"name": "area_label", "label": "Area", "type": "text", "required": True},
            {"name": "target_depth_m", "label": "Target Depth (m)", "type": "number"},
            {"name": "water_use", "label": "Water Use", "type": "select", "options": ["Domestic", "Irrigation", "Commercial"]},
            {"name": "estimated_drilling_kes", "label": "Est. Cost (KES)", "type": "number"},
            {"name": "quoted_total_kes", "label": "Quoted Total (KES)", "type": "number"},
            {"name": "status", "label": "Status", "type": "select", "options": ["New", "Contacted", "Site Visited", "Quoted", "Declined"]},
            {"name": "driller_notes", "label": "Driller Notes", "type": "textarea"},
        ],
        "bulk_actions": ["delete"],
    },
    "evidence": {
        "label": "Borehole Evidence", "singular": "Evidence Record", "group": "Hydrogeology & Spatial Data",
        "pk": "id", "editable": True, "searchable": ["source_name", "source_reference", "source_document_title", "reviewer"],
        "filters": {"review_status": ["unreviewed", "source_supported", "independently_verified", "rejected"]},
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "borehole_id", "label": "Borehole ID", "type": "number", "required": True},
            {"name": "source_type", "label": "Source Type", "type": "select", "options": ["wra_record", "completion_report", "pumping_test", "hydrogeological_survey", "government_dataset", "academic_publication", "contractor_record", "other"]},
            {"name": "source_name", "label": "Source Name", "type": "text", "required": True},
            {"name": "source_reference", "label": "Reference", "type": "text", "required": True},
            {"name": "reported_total_depth_m", "label": "Depth (m)", "type": "number"},
            {"name": "reported_yield_m3_hr", "label": "Yield (m³/hr)", "type": "number"},
            {"name": "review_status", "label": "Review Status", "type": "select", "options": ["unreviewed", "source_supported", "independently_verified", "rejected"]},
            {"name": "review_notes", "label": "Review Notes", "type": "textarea"},
        ],
        "bulk_actions": ["verify", "reject", "delete"],
    },
    "settings": {
        "label": "Platform & AI Settings", "singular": "Setting", "group": "System & AI Control",
        "pk": "key", "editable": True, "searchable": ["key", "value", "description"], "filters": {},
        "fields": [
            {"name": "key", "label": "Key", "type": "text", "required": True},
            {"name": "value", "label": "Value", "type": "text", "required": True},
            {"name": "description", "label": "Description", "type": "textarea"},
            {"name": "updated_at", "label": "Updated", "type": "datetime", "readOnly": True},
        ],
        "bulk_actions": [],
    },
    "audit_logs": {
        "label": "Admin Audit Logs", "singular": "Audit Log", "group": "System & AI Control",
        "pk": "id", "editable": False, "searchable": ["actor_email", "action", "entity_type", "entity_id"],
        "filters": {"action": ["CREATE", "UPDATE", "DELETE", "BULK"]},
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "actor_email", "label": "Actor", "type": "text", "readOnly": True},
            {"name": "action", "label": "Action", "type": "text", "readOnly": True},
            {"name": "entity_type", "label": "Model", "type": "text", "readOnly": True},
            {"name": "entity_id", "label": "Record ID", "type": "text", "readOnly": True},
            {"name": "created_at", "label": "Timestamp", "type": "datetime", "readOnly": True},
        ],
        "bulk_actions": [],
    },
}


def _json(request):
    if not request.body:
        return {}
    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def _json_response(data, status=200):
    return JsonResponse(data, status=status, encoder=DjangoJSONEncoder, safe=not isinstance(data, list))


def _api_error(detail, status):
    return _json_response({"detail": detail}, status)


def _iso(value):
    return value.isoformat() if hasattr(value, "isoformat") else value


def _record(obj, model_name=None):
    data = {}
    for field in obj._meta.concrete_fields:
        key = field.attname
        if model_name == "users" and key == "password_hash":
            continue
        value = getattr(obj, key)
        data[key] = _iso(value)
    return data


def _normalize_email(value):
    email = str(value or "").strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise ValueError("Enter a valid email address.")
    return email


def _token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _current_user(request):
    token = request.COOKIES.get(COOKIE_NAME)
    if not token:
        return None
    try:
        session = AuthSession.objects.select_related("user").get(
            token_hash=_token_hash(token),
            expires_at__gt=timezone.now(),
            user__is_active=True,
        )
    except AuthSession.DoesNotExist:
        return None
    user = session.user
    profile = ProviderProfile.objects.filter(user_id=user.id).first()
    return {
        "id": user.id, "name": user.name, "email": user.email,
        "role": user.role, "provider_id": profile.id if profile else None,
        "is_active": user.is_active,
    }


def _auth(request, admin=False):
    user = _current_user(request)
    if user is None:
        detail = "Authentication required." if not request.COOKIES.get(COOKIE_NAME) else "Session expired or account disabled. Sign in again."
        return None, _api_error(detail, 401)
    if admin and user["role"] != "admin":
        return None, _api_error("Administrator privileges are required to access the Admin Portal.", 403)
    return user, None


def _session_cookie(response, request, token):
    secure = (
        request.is_secure()
        or request.headers.get("X-Forwarded-Proto") == "https"
        or os.getenv("HYDROAI_AUTH_COOKIE_SECURE") == "true"
    )
    response.set_cookie(
        COOKIE_NAME, token, max_age=SESSION_TTL_HOURS * 3600,
        httponly=True, secure=secure, samesite="None" if secure else "Lax", path="/",
    )
    return response


def _clear_session_cookie(response, request):
    secure = (
        request.is_secure()
        or request.headers.get("X-Forwarded-Proto") == "https"
        or os.getenv("HYDROAI_AUTH_COOKIE_SECURE") == "true"
    )
    response.delete_cookie(COOKIE_NAME, path="/", samesite="None" if secure else "Lax")
    if COOKIE_NAME in response.cookies:
        response.cookies[COOKIE_NAME]["secure"] = secure
    return response


def _create_session(user_id):
    AuthSession.objects.filter(expires_at__lte=timezone.now()).delete()
    token = secrets.token_urlsafe(32)
    AuthSession.objects.create(
        token_hash=_token_hash(token),
        user_id=user_id,
        expires_at=timezone.now() + timedelta(hours=SESSION_TTL_HOURS),
    )
    return token


def _user_payload(user):
    return {"id": user.id, "name": user.name, "email": user.email, "role": user.role}


def _coerce_bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def _log_audit(actor, action, entity_type, entity_id, before=None, after=None, summary=None):
    AdminAuditLog.objects.create(
        actor_user_id=str(actor["id"]),
        actor_email=actor["email"],
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        before_data=json.dumps(before, cls=DjangoJSONEncoder) if before else None,
        after_data=json.dumps(after, cls=DjangoJSONEncoder) if after else None,
        summary=summary or None,
    )


@csrf_exempt
def health(request):
    try:
        connection.ensure_connection()
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        db_status = "ok"
    except Exception:
        db_status = "error"
    return _json_response({
        "status": "ok",
        "storage_mode": "postgres" if connection.vendor == "postgresql" else "sqlite",
        "database": db_status,
        "google_signin_configured": bool((os.getenv("HYDROAI_GOOGLE_CLIENT_ID") or DEFAULT_GOOGLE_CLIENT_ID).strip()),
        "scipy_inversion_enabled": True,
        "ml_model_loaded": False,
        "dem_available": False,
    })


def public_settings(request):
    return _json_response({item.key: item.value for item in PlatformSetting.objects.all()})


def spatial_layers(request):
    boreholes = [
        {
            "id": item.id, "site_code": item.site_code, "area_name": item.area_name,
            "latitude": item.latitude, "longitude": item.longitude,
            "total_depth_m": item.total_depth_m, "yield_m3_hr": item.yield_m3_hr,
            "is_successful": bool(item.is_successful), "high_fluoride": bool(item.high_fluoride),
        }
        for item in Borehole.objects.all()
    ]
    fault_lines = []
    for item in FaultLine.objects.all():
        match = re.search(r"LINESTRING\s*\(([^)]+)\)", item.wkt_geometry or "", re.I)
        if not match:
            continue
        try:
            coords = [[float(pair.split()[1]), float(pair.split()[0])] for pair in match.group(1).split(",")]
        except (ValueError, IndexError):
            continue
        if len(coords) >= 2:
            fault_lines.append({"id": item.id, "name": item.name, "coordinates": coords})
    return _json_response({"boreholes": boreholes, "fault_lines": fault_lines})


def geolocate_ip(request):
    forwarded = [part.strip() for part in request.headers.get("X-Forwarded-For", "").split(",") if part.strip()]
    ip = forwarded[0] if forwarded else request.META.get("REMOTE_ADDR", "")
    ip = ip.removeprefix("::ffff:")
    private = (
        not ip or ip == "::1" or ip.startswith(("127.", "10.", "192.168."))
        or re.match(r"^172\.(1[6-9]|2\d|3[0-1])\.", ip)
    )
    url = "https://ipwho.is/" if private else f"https://ipwho.is/{requests.utils.quote(ip, safe='')}"
    try:
        response = requests.get(url, headers={"Accept": "application/json"}, timeout=4.5)
        response.raise_for_status()
        data = response.json()
        lat, lon = float(data.get("latitude")), float(data.get("longitude"))
        if data.get("success") is False or not math.isfinite(lat) or not math.isfinite(lon):
            return _api_error("Could not resolve approximate location.", 503)
        return _json_response({
            "source": "ip_geolocation", "latitude": round(lat, 6), "longitude": round(lon, 6),
            "city": data.get("city") or "", "region": data.get("region") or "", "country": data.get("country") or "",
        })
    except (requests.RequestException, ValueError):
        return _api_error("IP geolocation lookup timed out.", 503)


@csrf_exempt
def analyze_site(request):
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    try:
        body = _json(request) if request.content_type == "application/json" else request.POST
        lat, lon = float(body.get("latitude")), float(body.get("longitude"))
        intended_use = str(body.get("intended_use") or "domestic").strip() or "domestic"
        if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
            return _api_error("Latitude must be between -90 and 90, and longitude between -180 and 180.", 400)
        ves = None
        uploaded = request.FILES.get("ves_csv")
        if uploaded and uploaded.size:
            ves = invert_ves_sounding(uploaded.read().decode("utf-8-sig"))
        setting = PlatformSetting.objects.filter(key="search_radius_m").first()
        radius = float(os.getenv("HYDROAI_SEARCH_RADIUS_M") or (setting.value if setting else 10000))
        water = detect_water_body(lat, lon)
        meteo = fetch_rainfall(lat, lon)
        slope = fallback_slope_deg(lat, lon)
        spatial = extract_spatial_features(
            Borehole.objects.all(), FaultLine.objects.all(), lat, lon, radius
        )
        prediction = predict_feasibility(lat, lon, slope, spatial, meteo, intended_use, ves, water)
        parcel = build_parcel(
            lat, lon, prediction["estimated_static_water_level_m"],
            prediction["estimated_depth_range_m"], water, spatial["used_boreholes"], ves is not None,
        )
        sources = [*water["sources"], *meteo["sources"], "Terrain slope model (no GeoTIFF)"]
        if spatial["used_faults"]:
            sources.append("Spatial fault_lines")
        if spatial["used_boreholes"]:
            sources.append("Spatial boreholes")
        if not spatial["used_faults"] and not spatial["used_boreholes"]:
            sources.append("Fallback spatial depth/probability estimate")
        if ves is not None:
            sources.append("1D VES Resistivity Inversion")
        spatial_context = {
            "slope_deg": slope,
            "nearest_fault_m": spatial["nearest_fault_m"],
            "neighbor_count": spatial["neighbor_count"],
            "neighbor_success_rate_pct": round(spatial["neighbor_success_rate"] * 1000) / 10,
            "neighbor_median_depth_m": round(spatial["neighbor_median_depth_m"] * 10) / 10,
            "estimated_static_water_level_m": prediction["estimated_static_water_level_m"],
            "estimated_yield_m3_hr_range": prediction.get("estimated_yield_m3_hr_range"),
            "recommended_screen_interval_m": prediction.get("recommended_screen_interval_m"),
            "high_fluoride_neighbor_pct": spatial["high_fluoride_neighbor_pct"],
            "depth_estimation_method": spatial["depth_estimation_method"],
            "approximation_method": spatial["approximation_method"],
            "prediction_engine": prediction["prediction_engine"],
            "data_sources_used": sources,
        }
        if water["is_open_water"]:
            next_step = f"This point is inside {water['water_body_name']} ({water['water_body_type']}). Select a dry onshore/land coordinate for borehole siting or evaluate surface intake & treatment options."
        elif ves:
            next_step = "Cross-check the inverted target aquifer depth, water-body proximity, rock/digging constraints, and recommended rig before permitting."
        else:
            next_step = "Upload a VES sounding CSV (ab2, rho_a) or verify local water-table depth and lithology before starting excavation or drilling."
        return _json_response({
            "core_purpose": "Realistic water-body & marine/lake detection, water-level & depth assessment, soil & manual-digging/rock evaluation, drilling method guidance, 30d rain-vs-ET0 balance, 14d rainfall forecast, earth profile to the core, and 1D VES inversion.",
            "latitude": lat, "longitude": lon, "intended_use": intended_use,
            "parcel_1cm2": parcel,
            "hit_probability_pct": prediction["hit_probability_pct"],
            "estimated_depth_range_m": prediction["estimated_depth_range_m"],
            "estimated_static_water_level_m": prediction["estimated_static_water_level_m"],
            "estimated_drilling_cost_kes": prediction["estimated_drilling_cost_kes"],
            "water_quality_alerts": prediction["water_quality_alerts"],
            "water_body": water, "meteorology_rainfall": meteo,
            "soil_and_digging": prediction["soil_and_digging"],
            "earth_layout_to_core": prediction["earth_layout_to_core"],
            "spatial_context": spatial_context,
            "ves_layers": ves["layers"] if ves else None,
            "ves_inversion": ves,
            "recommended_next_step": next_step,
        })
    except ValueError as exc:
        return _api_error(str(exc), 400)
    except (UnicodeDecodeError, TypeError) as exc:
        return _api_error(str(exc) or "Invalid analysis request.", 400)
    except Exception as exc:
        return _api_error(str(exc) or "Site analysis failed.", 500)


@csrf_exempt
def signup(request):
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    data = _json(request)
    name, password, role = str(data.get("name") or "").strip(), str(data.get("password") or ""), data.get("role")
    if not name or len(name) > 100:
        return _api_error("Name cannot be blank.", 422)
    if len(password) < 12 or len(password) > 128:
        return _api_error("Password must be at least 12 characters.", 422)
    if role not in {"customer", "provider"}:
        return _api_error("Role must be 'customer' or 'provider'.", 422)
    try:
        email = _normalize_email(data.get("email"))
    except ValueError as exc:
        return _api_error(str(exc), 422)
    if UserRecord.objects.filter(email=email).exists():
        return _api_error("An account with this email already exists.", 409)
    try:
        with transaction.atomic():
            user = UserRecord.objects.create(name=name, email=email, password_hash=hash_password(password), role=role)
            token = _create_session(user.id)
    except IntegrityError:
        return _api_error("An account with this email already exists.", 409)
    return _session_cookie(_json_response({"user": _user_payload(user)}, 201), request, token)


@csrf_exempt
def signin(request):
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    data = _json(request)
    try:
        email = _normalize_email(data.get("email"))
    except ValueError:
        email = ""
    password = str(data.get("password") or "")
    user = UserRecord.objects.filter(email=email).first() if email else None
    if not user or not user.is_active or not verify_password(password, user.password_hash):
        return _api_error("Email or password is incorrect.", 401)
    return _session_cookie(_json_response({"user": _user_payload(user)}), request, _create_session(user.id))


def session_profile(request):
    user = _current_user(request)
    response = _json_response({"user": {key: user[key] for key in ("id", "name", "email", "role")} if user else None})
    if user is None and request.COOKIES.get(COOKIE_NAME):
        response = _clear_session_cookie(response, request)
    return response


@csrf_exempt
def signout(request):
    token = request.COOKIES.get(COOKIE_NAME)
    if token:
        AuthSession.objects.filter(token_hash=_token_hash(token)).delete()
    response = _json_response({"signed_out": True})
    return _clear_session_cookie(response, request)


def google_config(request):
    client_id = (os.getenv("HYDROAI_GOOGLE_CLIENT_ID") or DEFAULT_GOOGLE_CLIENT_ID).strip()
    if not client_id:
        return _api_error("Google sign-in is not configured. Set HYDROAI_GOOGLE_CLIENT_ID (a Google OAuth 2.0 Web client ID) and register this origin as an authorized JavaScript origin.", 503)
    return _json_response({"client_id": client_id})


@csrf_exempt
def google_signin(request):
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    data = _json(request)
    client_id = (os.getenv("HYDROAI_GOOGLE_CLIENT_ID") or DEFAULT_GOOGLE_CLIENT_ID).strip()
    credential = str(data.get("credential") or "").strip()
    if not credential or len(credential.split(".")) != 3:
        return _api_error("A Google ID token (credential) is required.", 422)
    try:
        from google.auth.transport import requests as google_requests
        from google.oauth2 import id_token

        payload = id_token.verify_oauth2_token(credential, google_requests.Request(), client_id)
        email = str(payload.get("email") or "").lower()
        if not email or payload.get("email_verified") is not True:
            return _api_error("A verified Google email address is required.", 422)
        google_sub = str(payload.get("sub") or "")
        bootstrap_email = os.getenv("HYDROAI_BOOTSTRAP_ADMIN_EMAIL", "joshuaguda281@gmail.com").lower()
        user = UserRecord.objects.filter(email=email).first()
        if user is None:
            role = "admin" if email == bootstrap_email else "provider" if data.get("role") == "provider" else "customer"
            user = UserRecord.objects.create(
                name=str(payload.get("name") or email.split("@")[0])[:100],
                email=email, google_sub=google_sub or None, role=role,
            )
        else:
            if not user.is_active:
                return _api_error("This account has been deactivated by an administrator.", 403)
            changed = False
            if google_sub and user.google_sub != google_sub:
                user.google_sub, changed = google_sub, True
            if payload.get("name") and user.name != payload["name"]:
                user.name, changed = str(payload["name"])[:100], True
            if email == bootstrap_email and user.role != "admin":
                user.role, changed = "admin", True
            if changed:
                user.save()
        return _session_cookie(_json_response({"user": _user_payload(user)}), request, _create_session(user.id))
    except Exception as exc:
        return _api_error(str(exc) or "Google sign-in could not be verified.", 401)


def provider_me(request):
    user, error = _auth(request)
    if error:
        return error
    if user["role"] != "provider":
        return _api_error("Only drilling provider accounts can access provider profiles.", 403)
    profile = ProviderProfile.objects.filter(user_id=user["id"]).first()
    return _json_response({"profile": _record(profile, "providers") if profile else None})


@csrf_exempt
def provider_profile(request):
    user, error = _auth(request)
    if error:
        return error
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    if user["role"] != "provider":
        return _api_error("Only drilling provider accounts can create provider profiles.", 403)
    if ProviderProfile.objects.filter(user_id=user["id"]).exists():
        return _api_error("This account already has a provider profile.", 409)
    data = _json(request)
    name, phone, county = (str(data.get(k) or "").strip() for k in ("business_name", "contact_phone", "county"))
    areas = list(dict.fromkeys(str(x).strip() for x in data.get("service_areas", []) if str(x).strip()))
    services = list(dict.fromkeys(str(x).strip() for x in data.get("services", []) if str(x).strip()))
    if len(name) < 2 or len(phone) < 7 or len(county) < 2:
        return _api_error("Business name, phone number and county are required.", 422)
    if not areas or not services:
        return _api_error("Provide at least one service area and one service.", 422)
    now = timezone.now()
    profile = ProviderProfile.objects.create(
        user_id=user["id"], business_name=name, contact_phone=phone, county=county,
        service_areas=areas, services=services,
        rigs_and_equipment=str(data.get("rigs_and_equipment") or "").strip(),
        wra_licence_number=str(data.get("wra_licence_number") or "").strip() or None,
        nca_registration_number=str(data.get("nca_registration_number") or "").strip() or None,
        verification_status="Pending", availability_status="Available",
        created_at=now, updated_at=now,
    )
    return _json_response({"message": "Provider profile created. It is pending verification.", "profile": _record(profile, "providers")}, 201)


@csrf_exempt
def quotes(request):
    user, error = _auth(request)
    if error:
        return error
    if request.method == "POST":
        if user["role"] != "customer":
            return _api_error("Only customer accounts can submit borehole quote requests.", 403)
        data = _json(request)
        try:
            depth, rate, lat, lon = [float(data.get(k)) for k in ("target_depth_m", "rate_per_m_kes", "latitude", "longitude")]
        except (TypeError, ValueError):
            return _api_error("Invalid quote request parameters.", 422)
        if not all(math.isfinite(x) for x in (depth, rate, lat, lon)) or depth <= 0 or rate <= 0:
            return _api_error("Invalid quote request parameters.", 422)
        now = timezone.now()
        item = QuoteRequest.objects.create(
            customer_id=user["id"], customer_name=user["name"], customer_email=user["email"],
            provider_id=str(data.get("provider_id") or ""), provider_name=str(data.get("provider_name") or ""),
            area_label=str(data.get("area_label") or "Selected site"), latitude=lat, longitude=lon,
            parcel_id=str(data["parcel_id"]) if data.get("parcel_id") else None,
            target_depth_m=math.floor(depth + 0.5), water_use=str(data.get("water_use") or "Domestic"),
            include_permits=data.get("include_permits", True) is not False,
            rate_per_m_kes=math.floor(rate + 0.5), estimated_drilling_kes=math.floor(depth * rate + 0.5),
            site_notes=str(data["site_notes"]) if data.get("site_notes") else None,
            site_snapshot=data.get("site_snapshot") or {}, status="New", created_at=now, updated_at=now,
        )
        return _json_response(_record(item, "quotes"), 201)
    if request.method != "GET":
        return _api_error("Method not allowed.", 405)
    items = QuoteRequest.objects.all()
    if user["role"] == "customer":
        items = items.filter(customer_id=user["id"])
    elif user["role"] == "provider":
        if not user["provider_id"]:
            return _json_response([])
        if request.GET.get("provider_id") and request.GET["provider_id"] != user["provider_id"]:
            return _api_error("You can only view requests assigned to your provider profile.", 403)
        items = items.filter(provider_id=user["provider_id"])
    elif user["role"] != "admin":
        return _api_error("Unsupported role.", 403)
    if request.GET.get("quote_status"):
        items = items.filter(status=request.GET["quote_status"])
    return _json_response([_record(item, "quotes") for item in items])


@csrf_exempt
def quote_status(request, quote_id):
    user, error = _auth(request)
    if error:
        return error
    if request.method != "PATCH":
        return _api_error("Method not allowed.", 405)
    if user["role"] != "provider":
        return _api_error("Only drilling providers can update quote request status.", 403)
    if not user["provider_id"]:
        return _api_error("This provider account is not yet linked to a drilling provider profile.", 403)
    item = QuoteRequest.objects.filter(id=quote_id, provider_id=user["provider_id"]).first()
    if item is None:
        return _api_error("Quote not found.", 404)
    data = _json(request)
    next_status = data.get("status")
    if next_status != item.status and next_status not in ALLOWED_STATUS_TRANSITIONS.get(item.status, []):
        return _api_error(f"Invalid status transition from '{item.status}' to '{next_status}'.", 409)
    item.status = next_status
    if data.get("quoted_total_kes") is not None:
        item.quoted_total_kes = math.floor(float(data["quoted_total_kes"]) + 0.5)
    if data.get("driller_notes") is not None:
        item.driller_notes = str(data["driller_notes"])
    item.updated_at = timezone.now()
    item.save()
    return _json_response(_record(item, "quotes"))


@csrf_exempt
def borehole_evidence(request, borehole_id):
    if request.method == "POST":
        key_error = _evidence_key(request)
        if key_error:
            return key_error
        data = _json(request)
        source_name = str(data.get("source_name") or "").strip()
        source_reference = str(data.get("source_reference") or "").strip()
        if not source_name or not source_reference:
            return _api_error("source_name and source_reference must not be blank.", 422)
        try:
            item = BoreholeEvidence.objects.create(
                borehole_id=borehole_id,
                source_type=data.get("source_type") or "other",
                source_name=source_name,
                source_reference=source_reference,
                source_document_title=data.get("source_document_title") or None,
                source_date=data.get("source_date") or None,
                reported_outcome=data.get("reported_outcome"),
                reported_total_depth_m=data.get("reported_total_depth_m"),
                reported_yield_m3_hr=data.get("reported_yield_m3_hr"),
                reported_water_level_m=data.get("reported_water_level_m"),
                reported_static_water_level_m=data.get("reported_static_water_level_m"),
                reported_ec_us_cm=data.get("reported_ec_us_cm"),
                reported_tds_mg_l=data.get("reported_tds_mg_l"),
                review_status="unreviewed",
            )
        except IntegrityError:
            return _api_error("Borehole not found.", 404)
        return _json_response({"message": "Evidence entry created as unreviewed.", "evidence": _record(item, "evidence")}, 201)
    if request.method != "GET":
        return _api_error("Method not allowed.", 405)
    borehole = Borehole.objects.filter(id=borehole_id).first()
    if not borehole:
        return _api_error("Borehole not found.", 404)
    evidence = BoreholeEvidence.objects.filter(borehole_id=borehole_id).order_by("-id")
    return _json_response({"borehole_id": borehole_id, "count": evidence.count(), "evidence": [_record(item, "evidence") for item in evidence]})


def evidence_summary(request):
    evidence = BoreholeEvidence.objects.all()
    statuses = {status: evidence.filter(review_status=status).count() for status in ("unreviewed", "source_supported", "independently_verified", "rejected")}
    return _json_response({"evidence_registry": {
        "total_evidence": evidence.count(),
        "boreholes_with_evidence": evidence.values("borehole_id").distinct().count(),
        **statuses,
    }})


def evidence_registry(request):
    evidence = BoreholeEvidence.objects.order_by("-created_at")[:150]
    boreholes = Borehole.objects.order_by("-created_at")[:150]
    return _json_response({"evidence": [_record(item, "evidence") for item in evidence], "boreholes": [_record(item, "boreholes") for item in boreholes]})


def _evidence_key(request):
    configured = os.getenv("HYDROAI_EVIDENCE_API_KEY", "").strip()
    if not configured:
        return _api_error("Evidence write operations are disabled. Configure HYDROAI_EVIDENCE_API_KEY in the backend environment.", 503)
    provided = request.headers.get("X-Evidence-API-Key", "")
    if not hmac.compare_digest(provided, configured):
        return _api_error("A valid X-Evidence-API-Key header is required.", 401)
    return None


@csrf_exempt
def evidence_review(request, evidence_id):
    key_error = _evidence_key(request)
    if key_error:
        return key_error
    if request.method != "PATCH":
        return _api_error("Method not allowed.", 405)
    item = BoreholeEvidence.objects.filter(id=evidence_id).first()
    if not item:
        return _api_error("Evidence entry not found.", 404)
    data = _json(request)
    reviewer = str(data.get("reviewer") or "").strip() or None
    status = data.get("review_status")
    if status == "independently_verified" and not reviewer:
        return _api_error("A named reviewer is required for independently_verified evidence.", 422)
    item.review_status, item.reviewer = status, reviewer
    item.reviewed_at = timezone.now() if status != "unreviewed" and reviewer else None
    item.review_notes = data.get("review_notes", item.review_notes)
    item.save()
    return _json_response({
        "message": "Evidence review status updated.",
        "warning": "This changes only the evidence entry. It does not change boreholes.outcome_verified or any borehole measurement.",
        "evidence": _record(item, "evidence"),
    })


def _model_collection(name):
    model = MODEL_CLASSES.get(name)
    return model.objects.all() if model else None


def _admin_actor(request):
    return _auth(request, admin=True)


def admin_overview(request):
    actor, error = _admin_actor(request)
    if error:
        return error
    counts = {name: _model_collection(name).count() for name in MODEL_REGISTRY}
    models = [{
        "name": name, "label": meta["label"], "singular": meta["singular"], "group": meta["group"],
        "count": counts[name], "editable": meta["editable"], "creatable": meta["editable"],
    } for name, meta in MODEL_REGISTRY.items()]
    settings_rows = [_record(item, "settings") for item in PlatformSetting.objects.all()]
    recent = [_record(item, "audit_logs") for item in AdminAuditLog.objects.order_by("-id")[:12]]
    return _json_response({
        "admin_user": {key: actor[key] for key in ("id", "name", "email")},
        "storage_mode": "postgres" if connection.vendor == "postgresql" else "sqlite",
        "is_seeded": PlatformSetting.objects.filter(key="seed_v1").exists(),
        "models": models, "counts": counts, "recent_actions": recent, "settings": settings_rows,
    })


@csrf_exempt
def seed_evidence(request):
    actor, error = _admin_actor(request)
    if error:
        return error
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    templates = [
        (1, "wra_record", "Water Resources Authority (WRA)", "WRA-NRB-2024-019", "Upper Hill Completion Log", True, 195, 4.5, "independently_verified", actor["email"], "Verified against WRA borehole registry."),
        (3, "pumping_test", "Karen Aquifer Consortium", "PT-KRN-882", "24-Hour Constant Discharge Test", True, 145, 5.2, "source_supported", None, "Awaiting final fluoride lab cross-check."),
        (5, "hydrogeological_survey", "Kajiado County Water Dept", "KJD-SUR-041", "Dry Corridor Geophysical Report", False, 275, 0.3, "unreviewed", None, "Uploaded for admin QA review."),
    ]
    inserted = 0
    now = timezone.now()
    for borehole_id, kind, source, ref, title, outcome, depth, yield_value, status, reviewer, notes in templates:
        if BoreholeEvidence.objects.filter(source_reference=ref).exists():
            continue
        BoreholeEvidence.objects.create(
            borehole_id=borehole_id, source_type=kind, source_name=source,
            source_reference=ref, source_document_title=title, reported_outcome=outcome,
            reported_total_depth_m=depth, reported_yield_m3_hr=yield_value,
            review_status=status, reviewer=reviewer, reviewed_at=now if status != "unreviewed" else None,
            review_notes=notes, created_at=now,
        )
        inserted += 1
    PlatformSetting.objects.get_or_create(
        key="seed_v1", defaults={"value": "true", "description": "One-time sample hydrogeology seed marker"}
    )
    _log_audit(actor, "CREATE", "seed_v1", "seed_v1", after={"inserted": inserted}, summary=f"Initialized sample hydrogeology records ({inserted} new evidence rows)")
    return _json_response({
        "seeded": inserted > 0, "inserted": inserted,
        "message": "Initialized sample boreholes, fault line, evidence, and settings." if inserted else "Sample dataset already initialized.",
    })


def _admin_list(request, model_name):
    meta = MODEL_REGISTRY.get(model_name)
    if not meta:
        return _api_error(f"Unknown model '{model_name}'.", 404)
    items = list(_model_collection(model_name))
    search = request.GET.get("search", "").strip().lower()
    filter_key, filter_val = request.GET.get("filter_key"), request.GET.get("filter_val")
    if search:
        items = [item for item in items if any(search in str(getattr(item, col, "") or "").lower() for col in meta["searchable"])]
    if filter_key and filter_val and filter_key in meta["filters"]:
        if filter_key in {"is_active", "is_successful", "high_fluoride"}:
            expected = filter_val.lower() == "true"
            items = [item for item in items if bool(getattr(item, filter_key)) == expected]
        else:
            items = [item for item in items if str(getattr(item, filter_key, "")) == filter_val]
    pk = meta["pk"]
    if pk == "id" and model_name in {"providers", "quotes"}:
        items.sort(key=lambda item: item.created_at, reverse=True)
    elif pk == "id":
        items.sort(key=lambda item: getattr(item, "id"), reverse=True)
    else:
        items.sort(key=lambda item: str(getattr(item, pk)))
    total = len(items)
    try:
        limit = min(500, max(1, int(request.GET.get("limit", 100))))
        offset = max(0, int(request.GET.get("offset", 0)))
    except ValueError:
        return _api_error("Invalid pagination values.", 400)
    return _json_response({
        "model": model_name, "meta": meta, "total": total,
        "items": [_record(item, model_name) for item in items[offset:offset + limit]],
    })


def _convert_admin_value(value, name):
    if name in {"is_active", "is_successful", "high_fluoride"}:
        return _coerce_bool(value)
    if name in {"target_depth_m", "estimated_drilling_kes", "quoted_total_kes", "borehole_id", "user_id"}:
        return None if value is None or value == "" else int(float(value))
    if name in {"latitude", "longitude", "total_depth_m", "yield_m3_hr", "reported_total_depth_m", "reported_yield_m3_hr"}:
        return None if value is None or value == "" else float(value)
    return value


@csrf_exempt
def admin_model_collection(request, model_name):
    actor, error = _admin_actor(request)
    if error:
        return error
    if request.method == "GET":
        return _admin_list(request, model_name)
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    meta = MODEL_REGISTRY.get(model_name)
    if not meta or not meta["editable"]:
        return _api_error(f"Model '{model_name}' does not support creation.", 400)
    data = (_json(request).get("data") or {})
    now = timezone.now()
    try:
        if model_name == "users":
            password = str(data.get("password") or "HydroTemp2026!")
            if len(password) < 8:
                return _api_error("Password must be at least 8 characters.", 422)
            email = str(data.get("email") or "").strip().lower()
            if UserRecord.objects.filter(email=email).exists():
                return _api_error("An account with this email already exists.", 409)
            obj = UserRecord.objects.create(
                name=str(data.get("name") or "").strip(), email=email,
                password_hash=hash_password(password), role=data.get("role") or "customer",
                is_active=_coerce_bool(data.get("is_active", True)), created_at=now,
            )
        elif model_name == "boreholes":
            obj = Borehole.objects.create(
                site_code=data.get("site_code") or "", area_name=data.get("area_name") or "",
                latitude=float(data.get("latitude")), longitude=float(data.get("longitude")),
                total_depth_m=float(data["total_depth_m"]) if data.get("total_depth_m") not in (None, "") else None,
                yield_m3_hr=float(data["yield_m3_hr"]) if data.get("yield_m3_hr") not in (None, "") else None,
                is_successful=_coerce_bool(data.get("is_successful", True)),
                high_fluoride=_coerce_bool(data.get("high_fluoride", False)),
            )
        elif model_name == "fault_lines":
            obj = FaultLine.objects.create(name=str(data.get("name") or ""), wkt_geometry=str(data.get("wkt_geometry") or ""))
        elif model_name == "providers":
            obj = ProviderProfile.objects.create(
                user_id=int(data.get("user_id")), business_name=str(data.get("business_name") or ""),
                contact_phone=str(data.get("contact_phone") or ""), county=str(data.get("county") or ""),
                service_areas=data.get("service_areas") if isinstance(data.get("service_areas"), list) else [],
                services=data.get("services") if isinstance(data.get("services"), list) else [],
                rigs_and_equipment=str(data.get("rigs_and_equipment") or ""),
                wra_licence_number=data.get("wra_licence_number") or None,
                nca_registration_number=data.get("nca_registration_number") or None,
                verification_status=data.get("verification_status") or "Pending",
                availability_status=data.get("availability_status") or "Available",
                created_at=now, updated_at=now,
            )
        elif model_name == "evidence":
            obj = BoreholeEvidence.objects.create(
                borehole_id=int(data.get("borehole_id")),
                source_type=data.get("source_type") or "wra_record",
                source_name=str(data.get("source_name") or ""), source_reference=str(data.get("source_reference") or ""),
                source_document_title=data.get("source_document_title") or None,
                reported_total_depth_m=float(data["reported_total_depth_m"]) if data.get("reported_total_depth_m") not in (None, "") else None,
                reported_yield_m3_hr=float(data["reported_yield_m3_hr"]) if data.get("reported_yield_m3_hr") not in (None, "") else None,
                review_status=data.get("review_status") or "unreviewed", review_notes=data.get("review_notes") or None,
                reviewer=actor["email"], created_at=now,
            )
        elif model_name == "settings":
            key = str(data.get("key") or "").strip()
            obj, created = PlatformSetting.objects.update_or_create(
                key=key, defaults={"value": str(data.get("value") or ""), "description": str(data.get("description") or ""), "updated_at": now},
            )
        else:
            return _api_error("Unsupported model creation.", 400)
    except IntegrityError:
        return _api_error("Related record was not found or a unique value already exists.", 409)
    except (TypeError, ValueError) as exc:
        return _api_error(str(exc) or "Invalid model data.", 422)
    after = _record(obj, model_name)
    _log_audit(actor, "CREATE", model_name, getattr(obj, meta["pk"]), after=after)
    return _json_response({"item": after}, 201)


@csrf_exempt
def admin_model_record(request, model_name, item_id):
    actor, error = _admin_actor(request)
    if error:
        return error
    meta = MODEL_REGISTRY.get(model_name)
    if not meta:
        return _api_error(f"Unknown model '{model_name}'.", 404)
    model = MODEL_CLASSES[model_name]
    pk = meta["pk"]
    item = model.objects.filter(**{pk: item_id}).first()
    if not item:
        return _api_error("Record not found.", 404)
    if request.method == "PATCH":
        if not meta["editable"]:
            return _api_error(f"Model '{model_name}' is read-only.", 400)
        before = _record(item, model_name)
        allowed = {field["name"] for field in meta["fields"] if not field.get("readOnly")}
        data = (_json(request).get("data") or {})
        try:
            for key, value in data.items():
                if key not in allowed:
                    continue
                if model_name == "users" and key == "password":
                    if str(value or "").strip():
                        item.password_hash = hash_password(str(value))
                else:
                    setattr(item, key, _convert_admin_value(value, key))
            if model_name in {"providers", "quotes", "settings"}:
                item.updated_at = timezone.now()
            if model_name == "evidence" and "review_status" in data:
                item.reviewer, item.reviewed_at = actor["email"], timezone.now()
            item.save()
        except (TypeError, ValueError, IntegrityError) as exc:
            return _api_error(str(exc) or "Invalid model data.", 422)
        after = _record(item, model_name)
        _log_audit(actor, "UPDATE", model_name, item_id, before=before, after=after)
        return _json_response({"item": after})
    if request.method == "DELETE":
        if not meta["editable"]:
            return _api_error(f"Model '{model_name}' cannot be deleted.", 400)
        if model_name == "users" and str(actor["id"]) == str(item_id):
            return _api_error("You cannot delete your own active admin account.", 400)
        before = _record(item, model_name)
        item.delete()
        _log_audit(actor, "DELETE", model_name, item_id, before=before)
        return _json_response({"deleted": True, "id": item_id})
    return _api_error("Method not allowed.", 405)


@csrf_exempt
def admin_model_bulk(request, model_name):
    actor, error = _admin_actor(request)
    if error:
        return error
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    meta = MODEL_REGISTRY.get(model_name)
    if not meta:
        return _api_error(f"Unknown model '{model_name}'.", 404)
    data = _json(request)
    action = data.get("action")
    ids = [str(value) for value in data.get("ids", [])] if isinstance(data.get("ids"), list) else []
    if model_name == "users" and action in {"deactivate", "delete"}:
        ids = [item_id for item_id in ids if item_id != str(actor["id"])]
    if not ids:
        return _json_response({"updated": 0})
    model = MODEL_CLASSES[model_name]
    pk = meta["pk"]
    items = list(model.objects.filter(**{f"{pk}__in": ids}))
    if action == "delete":
        affected = len(items)
        model.objects.filter(**{f"{pk}__in": ids}).delete()
    else:
        affected = 0
        now = timezone.now()
        for item in items:
            if action == "activate" and model_name == "users":
                item.is_active = True
            elif action == "deactivate" and model_name == "users":
                item.is_active = False
            elif action == "mark_successful" and model_name == "boreholes":
                item.is_successful = True
            elif action == "mark_dry" and model_name == "boreholes":
                item.is_successful = False
            elif action == "verify" and model_name == "providers":
                item.verification_status = "Verified"
            elif action == "reject" and model_name == "providers":
                item.verification_status = "Rejected"
            elif action == "verify" and model_name == "evidence":
                item.review_status, item.reviewer, item.reviewed_at = "independently_verified", actor["email"], now
            elif action == "reject" and model_name == "evidence":
                item.review_status, item.reviewer, item.reviewed_at = "rejected", actor["email"], now
            else:
                return _api_error(f"Unsupported bulk action '{action}' for {model_name}.", 400)
            item.save()
            affected += 1
    _log_audit(actor, "BULK", model_name, ",".join(ids), after={"action": action, "count": affected})
    return _json_response({"updated": affected})


def water_body_health(request):
    return _json_response({"status": "ok", "router": "water_body"})


def water_body_check(request):
    try:
        lat, lon = float(request.GET.get("latitude")), float(request.GET.get("longitude"))
    except (TypeError, ValueError):
        return _api_error("Invalid coordinates.", 400)
    if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
        return _api_error("Invalid coordinates.", 400)
    return _json_response({"latitude": lat, "longitude": lon, **detect_water_body(lat, lon)})


def soil_health(request):
    return _json_response({"status": "ok", "router": "soil_digging"})


@csrf_exempt
def soil_assess(request):
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    data = _json(request)
    try:
        depth_min = float(data.get("depth_min_m") or 80)
        depth_max = max(depth_min + 10, float(data.get("depth_max_m") or 140))
        lat, lon = float(data.get("latitude", -1.29)), float(data.get("longitude", 36.82))
        slope = float(data.get("slope_deg", 3.0))
        fault_dist = float(data["nearest_fault_m"]) if data.get("nearest_fault_m") is not None else None
        swl = float(data.get("estimated_static_water_level_m", 25))
        ves = {"layers": [{"resistivity_ohm_m": float(data["shallow_resistivity_ohm_m"])}]} if data.get("shallow_resistivity_ohm_m") else None
    except (TypeError, ValueError):
        return _api_error("Invalid assessment parameters.", 400)
    water = {
        "is_open_water": bool(data.get("is_open_water")),
        "water_body_type": data.get("water_body_type") or "Land Site",
        "water_body_name": data.get("water_body_name") or "Inland / Terrestrial Ground",
        "water_column_depth_m": data.get("water_column_depth_m"),
    }
    return _json_response(build_soil_and_digging_assessment(
        lat, lon, slope, fault_dist, swl, [depth_min, depth_max],
        {"soil_moisture_0_10cm": data.get("soil_moisture_0_10cm")}, ves, water,
    ))


def earth_health(request):
    return _json_response({"status": "ok", "router": "earth_layer"})


@csrf_exempt
def earth_profile(request):
    if request.method != "POST":
        return _api_error("Method not allowed.", 405)
    data = _json(request)
    try:
        depth_min = float(data.get("depth_min_m") or 80)
        depth_max = max(depth_min + 10, float(data.get("depth_max_m") or 140))
        swl = float(data.get("estimated_static_water_level_m", 25))
    except (TypeError, ValueError):
        return _api_error("Invalid profile parameters.", 400)
    water = {
        "is_open_water": bool(data.get("is_open_water")),
        "water_body_type": data.get("water_body_type") or "Land Site",
        "water_body_name": data.get("water_body_name") or "Inland / Terrestrial Ground",
        "water_column_depth_m": data.get("water_column_depth_m"),
    }
    return _json_response({"layers": build_earth_layout_to_core(
        [depth_min, depth_max], swl,
        data.get("dominant_soil_type") or "Reddish-Brown Lateritic Loam & Weathered Saprolite",
        water,
    )})


def frontend(request, path=""):
    root = (Path(settings.BASE_DIR) / "frontend" / "dist").resolve()
    if path:
        asset = (root / path).resolve()
        if asset.is_relative_to(root) and asset.is_file():
            return FileResponse(asset.open("rb"), content_type=mimetypes.guess_type(asset.name)[0])
    index = root / "index.html"
    if index.exists():
        return HttpResponse(index.read_text(encoding="utf-8"), content_type="text/html; charset=utf-8")
    return _api_error("Frontend build not found.", 404)
