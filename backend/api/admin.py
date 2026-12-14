from django.contrib import admin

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


@admin.register(UserRecord)
class UserRecordAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "email", "role", "is_active", "created_at")
    list_filter = ("role", "is_active")
    search_fields = ("name", "email")
    readonly_fields = ("password_hash", "google_sub", "created_at")


@admin.register(Borehole)
class BoreholeAdmin(admin.ModelAdmin):
    list_display = ("id", "site_code", "area_name", "latitude", "longitude", "total_depth_m", "is_successful")
    list_filter = ("is_successful", "high_fluoride")
    search_fields = ("site_code", "area_name")


@admin.register(FaultLine)
class FaultLineAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "created_at")
    search_fields = ("name", "wkt_geometry")
    readonly_fields = ("created_at",)


@admin.register(ProviderProfile)
class ProviderProfileAdmin(admin.ModelAdmin):
    list_display = ("id", "business_name", "county", "verification_status", "availability_status")
    list_filter = ("verification_status", "availability_status")
    search_fields = ("business_name", "county", "contact_phone", "wra_licence_number")
    readonly_fields = ("created_at", "updated_at")


@admin.register(QuoteRequest)
class QuoteRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "customer_name", "provider_name", "area_label", "status", "created_at")
    list_filter = ("status", "water_use")
    search_fields = ("customer_name", "customer_email", "provider_name", "area_label")
    readonly_fields = ("created_at", "updated_at")


@admin.register(BoreholeEvidence)
class BoreholeEvidenceAdmin(admin.ModelAdmin):
    list_display = ("id", "borehole", "source_name", "source_reference", "review_status", "created_at")
    list_filter = ("source_type", "review_status")
    search_fields = ("source_name", "source_reference", "source_document_title", "reviewer")
    readonly_fields = ("created_at",)


@admin.register(PlatformSetting)
class PlatformSettingAdmin(admin.ModelAdmin):
    list_display = ("key", "value", "description", "updated_at")
    search_fields = ("key", "value", "description")
    readonly_fields = ("updated_at",)


@admin.register(AdminAuditLog)
class AdminAuditLogAdmin(admin.ModelAdmin):
    list_display = ("id", "actor_email", "action", "entity_type", "entity_id", "created_at")
    list_filter = ("action", "entity_type")
    search_fields = ("actor_email", "entity_type", "entity_id", "summary")
    readonly_fields = tuple(field.name for field in AdminAuditLog._meta.fields)


@admin.register(AuthSession)
class AuthSessionAdmin(admin.ModelAdmin):
    list_display = ("token_hash", "user", "expires_at")
    search_fields = ("user__email",)
    readonly_fields = ("token_hash", "user", "expires_at")
