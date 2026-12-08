"""Unified database helper for HydroAI.

Uses PostgreSQL when available, and automatically falls back to a persistent
SQLite database (data/hydroai_local.db) when PostgreSQL is not running so that
authentication, marketplace, evidence, and the Django-style Admin Portal
always remain fully functional.
"""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import psycopg2
from psycopg2.extras import RealDictCursor

from db_config import DB_DSN

ROOT_DIR = Path(__file__).resolve().parent.parent
LOCAL_DB_PATH = Path(
    os.getenv("HYDROAI_LOCAL_DB_PATH", str(ROOT_DIR / "data" / "hydroai_local.db"))
)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived_key = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=64,
    )
    return f"scrypt${salt.hex()}${derived_key.hex()}"


def pg_available() -> bool:
    try:
        conn = psycopg2.connect(DB_DSN, connect_timeout=2)
        conn.close()
        return True
    except psycopg2.Error:
        return False


@contextmanager
def get_pg_conn():
    conn = psycopg2.connect(DB_DSN, connect_timeout=3)
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def _init_sqlite(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS hydroai_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('customer', 'provider', 'admin')),
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS hydroai_sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES hydroai_users(id) ON DELETE CASCADE,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS boreholes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            site_code TEXT,
            area_name TEXT,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            total_depth_m REAL,
            yield_m3_hr REAL,
            is_successful INTEGER NOT NULL DEFAULT 1,
            high_fluoride INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS fault_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            wkt_geometry TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS provider_profiles (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL UNIQUE REFERENCES hydroai_users(id) ON DELETE CASCADE,
            business_name TEXT NOT NULL,
            contact_phone TEXT NOT NULL,
            county TEXT NOT NULL,
            service_areas TEXT NOT NULL DEFAULT '[]',
            services TEXT NOT NULL DEFAULT '[]',
            rigs_and_equipment TEXT NOT NULL DEFAULT '',
            wra_licence_number TEXT,
            nca_registration_number TEXT,
            verification_status TEXT NOT NULL DEFAULT 'Pending'
                CHECK (verification_status IN ('Pending', 'Verified', 'Rejected')),
            availability_status TEXT NOT NULL DEFAULT 'Available'
                CHECK (availability_status IN ('Available', 'Paused')),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS quote_requests (
            id TEXT PRIMARY KEY,
            customer_id INTEGER NOT NULL REFERENCES hydroai_users(id) ON DELETE CASCADE,
            customer_name TEXT NOT NULL,
            customer_email TEXT NOT NULL,
            provider_id TEXT NOT NULL,
            provider_name TEXT NOT NULL,
            area_label TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            parcel_id TEXT,
            target_depth_m INTEGER NOT NULL,
            water_use TEXT NOT NULL CHECK (water_use IN ('Domestic', 'Irrigation', 'Commercial')),
            include_permits INTEGER NOT NULL DEFAULT 1,
            rate_per_m_kes INTEGER NOT NULL,
            estimated_drilling_kes INTEGER NOT NULL,
            quoted_total_kes INTEGER,
            site_notes TEXT,
            driller_notes TEXT,
            site_snapshot TEXT NOT NULL DEFAULT '{}',
            status TEXT NOT NULL DEFAULT 'New'
                CHECK (status IN ('New', 'Contacted', 'Site Visited', 'Quoted', 'Declined')),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS borehole_evidence (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            borehole_id INTEGER NOT NULL REFERENCES boreholes(id) ON DELETE CASCADE,
            source_type TEXT NOT NULL,
            source_name TEXT NOT NULL,
            source_reference TEXT NOT NULL,
            source_document_title TEXT,
            source_date TEXT,
            reported_outcome INTEGER,
            reported_total_depth_m REAL,
            reported_yield_m3_hr REAL,
            reported_water_level_m REAL,
            reported_static_water_level_m REAL,
            reported_ec_us_cm REAL,
            reported_tds_mg_l REAL,
            review_status TEXT NOT NULL DEFAULT 'unreviewed'
                CHECK (review_status IN ('unreviewed', 'source_supported', 'independently_verified', 'rejected')),
            reviewer TEXT,
            reviewed_at TEXT,
            review_notes TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS admin_audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_user_id INTEGER REFERENCES hydroai_users(id) ON DELETE SET NULL,
            actor_email TEXT NOT NULL,
            action TEXT NOT NULL,
            entity_type TEXT NOT NULL,
            entity_id TEXT,
            before_data TEXT,
            after_data TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS platform_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        """
    )

    # Seed default users if empty
    cur.execute("SELECT COUNT(*) FROM hydroai_users")
    if cur.fetchone()[0] == 0:
        cur.executemany(
            "INSERT INTO hydroai_users (name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?)",
            [
                ("Platform Admin", "admin@hydroai.local", hash_password("HydroAdmin2026!"), "admin", 1),
                ("Amina Wanjiku", "customer@hydroai.local", hash_password("CustomerPass2026!"), "customer", 1),
                ("Rift Valley Drillers Ltd", "provider@hydroai.local", hash_password("ProviderPass2026!"), "provider", 1),
            ],
        )

    # Seed boreholes if empty
    cur.execute("SELECT COUNT(*) FROM boreholes")
    if cur.fetchone()[0] == 0:
        cur.executemany(
            """
            INSERT INTO boreholes (site_code, area_name, latitude, longitude, total_depth_m, yield_m3_hr, is_successful, high_fluoride)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                ("NRB-01", "Nairobi CBD / Upper Hill", -1.2920, 36.8170, 195.0, 4.5, 1, 0),
                ("NRB-02", "Kilimani / Westlands", -1.2750, 36.7980, 180.0, 3.8, 1, 0),
                ("NRB-03", "Karen / Langata", -1.3200, 36.7100, 145.0, 5.2, 1, 1),
                ("KJD-01", "Kitengela / Athi Plains", -1.4750, 36.9580, 240.0, 2.4, 1, 1),
                ("KJD-02", "Kajiado Dry Corridor", -1.8520, 36.7820, 275.0, 0.3, 0, 1),
                ("MCK-01", "Machakos Valley", -1.5170, 37.2630, 160.0, 3.4, 1, 0),
                ("MCK-02", "Machakos Uplands", -1.5450, 37.2900, 210.0, 0.4, 0, 0),
                ("KSM-01", "Kisumu Basin", -0.0917, 34.7680, 115.0, 6.0, 1, 0),
            ],
        )

    # Seed fault lines if empty
    cur.execute("SELECT COUNT(*) FROM fault_lines")
    if cur.fetchone()[0] == 0:
        cur.executemany(
            "INSERT INTO fault_lines (name, wkt_geometry) VALUES (?, ?)",
            [
                ("Ngong-Rift Lineament", "LINESTRING(36.65 -1.38, 36.88 -1.18)"),
                ("Kajiado-Athi Fracture Zone", "LINESTRING(36.75 -1.85, 37.10 -1.55)"),
                ("Machakos Basement Shear Zone", "LINESTRING(37.15 -1.62, 37.38 -1.42)"),
            ],
        )

    # Seed provider profiles if empty
    cur.execute("SELECT COUNT(*) FROM provider_profiles")
    if cur.fetchone()[0] == 0:
        cur.execute("SELECT id FROM hydroai_users WHERE email = 'provider@hydroai.local'")
        prow = cur.fetchone()
        if prow:
            cur.execute(
                """
                INSERT INTO provider_profiles (
                    id, user_id, business_name, contact_phone, county,
                    service_areas, services, rigs_and_equipment,
                    wra_licence_number, nca_registration_number,
                    verification_status, availability_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    prow[0],
                    "Rift Valley HydroDrillers Ltd",
                    "+254 712 345 678",
                    "Nairobi",
                    json.dumps(["Nairobi", "Kajiado", "Kiambu", "Machakos"]),
                    json.dumps(["Hydrogeological Survey", "Rotary Drilling", "Test Pumping", "Solar Pump Installation"]),
                    "2x Atlas Copco DTH Rigs (up to 350m), Terrameter SAS 4000 VES",
                    "WRA/DRL/0421",
                    "NCA-4/W/88912",
                    "Verified",
                    "Available",
                ),
            )

    # Seed evidence if empty
    cur.execute("SELECT COUNT(*) FROM borehole_evidence")
    if cur.fetchone()[0] == 0:
        cur.executemany(
            """
            INSERT INTO borehole_evidence (
                borehole_id, source_type, source_name, source_reference,
                source_document_title, reported_outcome, reported_total_depth_m,
                reported_yield_m3_hr, review_status, reviewer, review_notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (1, "wra_record", "Water Resources Authority (WRA)", "WRA-NRB-2024-019", "Upper Hill Completion Log", 1, 195.0, 4.5, "independently_verified", "admin@hydroai.local", "Verified against WRA borehole registry."),
                (3, "pumping_test", "Karen Aquifer Consortium", "PT-KRN-882", "24-Hour Constant Discharge Test", 1, 145.0, 5.2, "source_supported", None, "Awaiting final fluoride lab cross-check."),
                (5, "hydrogeological_survey", "Kajiado County Water Dept", "KJD-SUR-041", "Dry Corridor Geophysical Report", 0, 275.0, 0.3, "unreviewed", None, "Uploaded for admin QA review."),
            ],
        )

    # Seed platform settings if empty
    cur.execute("SELECT COUNT(*) FROM platform_settings")
    if cur.fetchone()[0] == 0:
        cur.executemany(
            "INSERT INTO platform_settings (key, value, description) VALUES (?, ?, ?)",
            [
                ("search_radius_m", "10000", "Default PostGIS neighbor borehole search radius in meters"),
                ("default_map_layer", "satellite", "Default map layer on desktop and mobile (satellite | street)"),
                ("ai_confidence_threshold_pct", "65", "Minimum feasibility threshold for high-confidence siting badge"),
                ("enable_public_signup", "true", "Allow new customer and provider registrations"),
                ("enable_marketplace_quotes", "true", "Allow customers to submit drilling quote requests"),
                ("maintenance_mode", "false", "Put public site into maintenance banner mode"),
                ("platform_announcement", "HydroAI v2.5 — Satellite & Subsurface AI Active", "Banner message shown across the platform"),
            ],
        )

    conn.commit()


@contextmanager
def get_sqlite_conn():
    LOCAL_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(LOCAL_DB_PATH), timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    _init_sqlite(conn)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
