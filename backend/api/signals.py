import csv
from pathlib import Path

from django.conf import settings
from django.db.models.signals import post_migrate
from django.dispatch import receiver
from django.utils import timezone

from .models import (
    AdminAuditLog,
    Borehole,
    BoreholeEvidence,
    FaultLine,
    PlatformSetting,
    ProviderProfile,
    UserRecord,
)
from .passwords import hash_password


@receiver(post_migrate)
def seed_initial_data(sender, **kwargs):
    if sender.name != "api" or UserRecord.objects.exists():
        return

    created = timezone.now()
    users = [
        UserRecord(name="Platform Admin", email="admin@hydroai.local", password_hash=hash_password("HydroAdmin2026!"), role="admin", created_at=created),
        UserRecord(name="Amina Wanjiku", email="customer@hydroai.local", password_hash=hash_password("CustomerPass2026!"), role="customer", created_at=created),
        UserRecord(name="Rift Valley Drillers Ltd", email="provider@hydroai.local", password_hash=hash_password("ProviderPass2026!"), role="provider", created_at=created),
    ]
    UserRecord.objects.bulk_create(users)

    boreholes = [
        ("NRB-01", "Nairobi CBD / Upper Hill", -1.292, 36.817, 195.0, 4.5, True, False),
        ("NRB-02", "Kilimani / Westlands", -1.275, 36.798, 180.0, 3.8, True, False),
        ("NRB-03", "Karen / Langata", -1.32, 36.71, 145.0, 5.2, True, True),
        ("KJD-01", "Kitengela / Athi Plains", -1.475, 36.958, 240.0, 2.4, True, True),
        ("KJD-02", "Kajiado Dry Corridor", -1.852, 36.782, 275.0, 0.3, False, True),
        ("MCK-01", "Machakos Valley", -1.517, 37.263, 160.0, 3.4, True, False),
        ("MCK-02", "Machakos Uplands", -1.545, 37.29, 210.0, 0.4, False, False),
        ("KSM-01", "Kisumu Basin", -0.0917, 34.768, 115.0, 6.0, True, False),
    ]
    for row in boreholes:
        Borehole.objects.create(
            site_code=row[0], area_name=row[1], latitude=row[2], longitude=row[3],
            total_depth_m=row[4], yield_m3_hr=row[5], is_successful=row[6],
            high_fluoride=row[7], created_at=created,
        )

    csv_path = settings.BASE_DIR / "data" / "boreholes.csv"
    if csv_path.exists():
        with csv_path.open(encoding="utf-8", newline="") as stream:
            for idx, row in enumerate(csv.DictReader(stream), start=1):
                try:
                    if Borehole.objects.filter(site_code=row.get("site_code") or f"CSV-{idx}").exists():
                        continue
                    Borehole.objects.create(
                        site_code=row.get("site_code") or f"CSV-{idx}",
                        area_name=row.get("area_name") or "Imported Site",
                        latitude=float(row["latitude"]),
                        longitude=float(row["longitude"]),
                        total_depth_m=float(row["total_depth_m"]) if row.get("total_depth_m") else None,
                        yield_m3_hr=float(row["yield_m3_hr"]) if row.get("yield_m3_hr") else None,
                        is_successful=(row.get("is_successful", "true").lower() in {"true", "1", "yes"}),
                        high_fluoride=(row.get("high_fluoride", "false").lower() in {"true", "1", "yes"}),
                        created_at=created,
                    )
                except (KeyError, TypeError, ValueError):
                    continue

    for name, geometry in [
        ("Ngong-Rift Lineament", "LINESTRING(36.65 -1.38, 36.88 -1.18)"),
        ("Kajiado-Athi Fracture Zone", "LINESTRING(36.75 -1.85, 37.10 -1.55)"),
        ("Machakos Basement Shear Zone", "LINESTRING(37.15 -1.62, 37.38 -1.42)"),
    ]:
        FaultLine.objects.create(name=name, wkt_geometry=geometry, created_at=created)

    ProviderProfile.objects.create(
        user_id=users[2].id,
        business_name="Rift Valley HydroDrillers Ltd",
        contact_phone="+254 712 345 678",
        county="Nairobi",
        service_areas=["Nairobi", "Kajiado", "Kiambu", "Machakos"],
        services=["Hydrogeological Survey", "Rotary Drilling", "Test Pumping", "Solar Pump Installation"],
        rigs_and_equipment="2x Atlas Copco DTH Rigs (up to 350m), Terrameter SAS 4000 VES",
        wra_licence_number="WRA/DRL/0421",
        nca_registration_number="NCA-4/W/88912",
        verification_status="Verified",
        availability_status="Available",
        created_at=created,
        updated_at=created,
    )

    evidence = [
        (1, "wra_record", "Water Resources Authority (WRA)", "WRA-NRB-2024-019", "Upper Hill Completion Log", True, 195.0, 4.5, "independently_verified", "admin@hydroai.local", "Verified against WRA borehole registry."),
        (3, "pumping_test", "Karen Aquifer Consortium", "PT-KRN-882", "24-Hour Constant Discharge Test", True, 145.0, 5.2, "source_supported", None, "Awaiting final fluoride lab cross-check."),
        (5, "hydrogeological_survey", "Kajiado County Water Dept", "KJD-SUR-041", "Dry Corridor Geophysical Report", False, 275.0, 0.3, "unreviewed", None, "Uploaded for admin QA review."),
    ]
    for borehole_id, source_type, source_name, source_reference, title, outcome, depth, yield_value, status, reviewer, notes in evidence:
        BoreholeEvidence.objects.create(
            borehole_id=borehole_id, source_type=source_type, source_name=source_name,
            source_reference=source_reference, source_document_title=title,
            reported_outcome=outcome, reported_total_depth_m=depth,
            reported_yield_m3_hr=yield_value, review_status=status, reviewer=reviewer,
            reviewed_at=created if status == "independently_verified" else None,
            review_notes=notes, created_at=created,
        )

    settings_rows = [
        ("search_radius_m", "10000", "Default neighbor borehole search radius in meters"),
        ("default_map_layer", "satellite", "Default map layer on desktop and mobile (satellite | street)"),
        ("ai_confidence_threshold_pct", "65", "Minimum feasibility threshold for high-confidence siting badge"),
        ("enable_public_signup", "true", "Allow new customer and provider registrations"),
        ("enable_marketplace_quotes", "true", "Allow customers to submit drilling quote requests"),
        ("maintenance_mode", "false", "Put public site into maintenance banner mode"),
        ("platform_announcement", "HydroAI v2.5 — Satellite & Subsurface AI Active", "Banner message shown across the platform"),
        ("seed_v1", "true", "One-time sample hydrogeology seed marker"),
    ]
    PlatformSetting.objects.bulk_create([
        PlatformSetting(key=key, value=value, description=description, updated_at=created)
        for key, value, description in settings_rows
    ])
