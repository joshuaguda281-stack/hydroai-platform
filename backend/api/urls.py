from django.urls import path, re_path

from . import views


urlpatterns = [
    path("health", views.health),
    path("public-settings", views.public_settings),
    path("spatial-layers", views.spatial_layers),
    path("geolocate-ip", views.geolocate_ip),
    path("analyze-site", views.analyze_site),
    path("auth/signup", views.signup),
    path("auth/signin", views.signin),
    path("auth/session", views.session_profile),
    path("auth/signout", views.signout),
    path("auth/google/config", views.google_config),
    path("auth/google", views.google_signin),
    path("providers/me", views.provider_me),
    path("providers/profile", views.provider_profile),
    path("quotes", views.quotes),
    path("quotes/<str:quote_id>/status", views.quote_status),
    path("api/boreholes/<int:borehole_id>/evidence", views.borehole_evidence),
    path("api/evidence/summary", views.evidence_summary),
    path("api/evidence/registry", views.evidence_registry),
    path("api/evidence/<int:evidence_id>/review", views.evidence_review),
    path("admin-api/overview", views.admin_overview),
    path("admin-api/seed-evidence", views.seed_evidence),
    path("admin-api/models/<str:model_name>", views.admin_model_collection),
    path("admin-api/models/<str:model_name>/bulk", views.admin_model_bulk),
    path("admin-api/models/<str:model_name>/<str:item_id>", views.admin_model_record),
    path("water-body/health", views.water_body_health),
    path("water-body/check", views.water_body_check),
    path("soil-digging/health", views.soil_health),
    path("soil-digging/assess", views.soil_assess),
    path("earth-layer/health", views.earth_health),
    path("earth-layer/profile", views.earth_profile),
    path("", views.frontend),
    re_path(r"^(?P<path>.*)$", views.frontend),
]
