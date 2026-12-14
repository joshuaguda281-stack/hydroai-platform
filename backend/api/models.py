import uuid

from django.db import models
from django.utils import timezone


class UserRecord(models.Model):
    name = models.TextField()
    email = models.TextField(unique=True)
    password_hash = models.TextField(null=True, blank=True)
    google_sub = models.TextField(null=True, blank=True)
    role = models.TextField(default="customer")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "users"


class Borehole(models.Model):
    site_code = models.TextField()
    area_name = models.TextField()
    latitude = models.FloatField()
    longitude = models.FloatField()
    total_depth_m = models.FloatField(null=True, blank=True)
    yield_m3_hr = models.FloatField(null=True, blank=True)
    is_successful = models.BooleanField(default=True)
    high_fluoride = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "boreholes"


class FaultLine(models.Model):
    name = models.TextField()
    wkt_geometry = models.TextField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "fault_lines"


class ProviderProfile(models.Model):
    id = models.CharField(primary_key=True, max_length=64, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(UserRecord, db_column="user_id", on_delete=models.CASCADE)
    business_name = models.TextField()
    contact_phone = models.TextField()
    county = models.TextField()
    service_areas = models.JSONField(default=list)
    services = models.JSONField(default=list)
    rigs_and_equipment = models.TextField(default="")
    wra_licence_number = models.TextField(null=True, blank=True)
    nca_registration_number = models.TextField(null=True, blank=True)
    verification_status = models.TextField(default="Pending")
    availability_status = models.TextField(default="Available")
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "provider_profiles"


class QuoteRequest(models.Model):
    id = models.CharField(primary_key=True, max_length=64, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(UserRecord, db_column="customer_id", on_delete=models.CASCADE)
    customer_name = models.TextField()
    customer_email = models.TextField()
    provider_id = models.TextField(default="")
    provider_name = models.TextField(default="")
    area_label = models.TextField(default="Selected site")
    latitude = models.FloatField()
    longitude = models.FloatField()
    parcel_id = models.TextField(null=True, blank=True)
    target_depth_m = models.IntegerField()
    water_use = models.TextField(default="Domestic")
    include_permits = models.BooleanField(default=True)
    rate_per_m_kes = models.IntegerField()
    estimated_drilling_kes = models.IntegerField()
    quoted_total_kes = models.IntegerField(null=True, blank=True)
    site_notes = models.TextField(null=True, blank=True)
    driller_notes = models.TextField(null=True, blank=True)
    site_snapshot = models.JSONField(default=dict)
    status = models.TextField(default="New")
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "quote_requests"


class BoreholeEvidence(models.Model):
    borehole = models.ForeignKey(Borehole, db_column="borehole_id", on_delete=models.CASCADE)
    source_type = models.TextField(default="other")
    source_name = models.TextField()
    source_reference = models.TextField()
    source_document_title = models.TextField(null=True, blank=True)
    source_date = models.TextField(null=True, blank=True)
    reported_outcome = models.BooleanField(null=True, blank=True)
    reported_total_depth_m = models.FloatField(null=True, blank=True)
    reported_yield_m3_hr = models.FloatField(null=True, blank=True)
    reported_water_level_m = models.FloatField(null=True, blank=True)
    reported_static_water_level_m = models.FloatField(null=True, blank=True)
    reported_ec_us_cm = models.FloatField(null=True, blank=True)
    reported_tds_mg_l = models.FloatField(null=True, blank=True)
    review_status = models.TextField(default="unreviewed")
    reviewer = models.TextField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_notes = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "borehole_evidence"


class PlatformSetting(models.Model):
    key = models.TextField(primary_key=True)
    value = models.TextField(default="")
    description = models.TextField(default="")
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "platform_settings"


class AdminAuditLog(models.Model):
    actor_user_id = models.TextField()
    actor_email = models.TextField()
    action = models.TextField()
    entity_type = models.TextField()
    entity_id = models.TextField(null=True, blank=True)
    before_data = models.TextField(null=True, blank=True)
    after_data = models.TextField(null=True, blank=True)
    summary = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "admin_audit_logs"


class AuthSession(models.Model):
    token_hash = models.CharField(primary_key=True, max_length=64)
    user = models.ForeignKey(UserRecord, db_column="user_id", on_delete=models.CASCADE)
    expires_at = models.DateTimeField()

    class Meta:
        db_table = "auth_sessions"
