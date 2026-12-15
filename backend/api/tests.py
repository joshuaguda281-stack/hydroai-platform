import json
import os
from unittest.mock import patch

from django.test import TestCase

from .hydrogeology import invert_ves_sounding
from .models import Borehole, BoreholeEvidence, UserRecord


class BackendApiTests(TestCase):
    def sign_in(self, email="admin@hydroai.local", password="HydroAdmin2026!"):
        return self.client.post(
            "/auth/signin",
            data=json.dumps({"email": email, "password": password}),
            content_type="application/json",
        )

    def test_seeded_admin_can_sign_in_and_open_admin_api(self):
        response = self.sign_in()
        self.assertEqual(response.status_code, 200)
        self.assertIn("hydroai_session", response.cookies)
        overview = self.client.get("/admin-api/overview")
        self.assertEqual(overview.status_code, 200)
        self.assertEqual(overview.json()["admin_user"]["email"], "admin@hydroai.local")

    def test_non_admin_is_denied_admin_api(self):
        response = self.sign_in("customer@hydroai.local", "CustomerPass2026!")
        self.assertEqual(response.status_code, 200)
        response = self.client.get("/admin-api/overview")
        self.assertEqual(response.status_code, 403)

    def test_django_admin_uses_its_separate_superuser_login(self):
        response = self.client.get("/django-admin/")
        self.assertEqual(response.status_code, 302)
        self.assertIn("/django-admin/login/", response["Location"])

    def test_signup_creates_persistent_cookie_session(self):
        response = self.client.post(
            "/auth/signup",
            data=json.dumps({
                "name": "New Customer",
                "email": "new@example.com",
                "password": "a-long-test-password",
                "role": "customer",
            }),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertTrue(UserRecord.objects.filter(email="new@example.com").exists())
        session = self.client.get("/auth/session")
        self.assertEqual(session.json()["user"]["email"], "new@example.com")

    def test_signout_clears_the_persistent_session(self):
        signin = self.sign_in("customer@hydroai.local", "CustomerPass2026!")
        self.assertEqual(signin.status_code, 200)
        signout = self.client.post("/auth/signout")
        self.assertEqual(signout.status_code, 200)
        self.assertEqual(self.client.cookies["hydroai_session"].value, "")
        session = self.client.get("/auth/session")
        self.assertIsNone(session.json()["user"])

    def test_spatial_layers_and_evidence_registry_return_seeded_data(self):
        spatial = self.client.get("/spatial-layers").json()
        registry = self.client.get("/api/evidence/registry").json()
        self.assertGreaterEqual(len(spatial["boreholes"]), 8)
        self.assertTrue(spatial["fault_lines"])
        self.assertTrue(registry["evidence"])

    def test_analysis_returns_frontend_contract_without_network_calls(self):
        water = {
            "is_open_water": False,
            "water_body_type": "Land Site",
            "water_body_name": "Inland / Terrestrial Ground",
            "nearest_water_body_m": None,
            "water_column_depth_m": None,
            "sources": ["Land Surface Classification"],
        }
        rainfall = {
            "net_water_balance_30d_mm": -10,
            "soil_moisture_0_10cm": 0.2,
            "sources": ["Offline meteorological coordinate model"],
            "forecast_7d_rain_mm": 1,
        }
        with patch("api.views.detect_water_body", return_value=water), patch(
            "api.views.fetch_rainfall", return_value=rainfall
        ):
            response = self.client.post(
                "/analyze-site",
                data={"latitude": "-1.292", "longitude": "36.8219", "intended_use": "domestic"},
            )
        self.assertEqual(response.status_code, 200, response.content)
        result = response.json()
        self.assertIn("parcel_1cm2", result)
        self.assertIn("estimated_depth_range_m", result)
        self.assertIn("meteorology_rainfall", result)
        self.assertIn("earth_layout_to_core", result)

    def test_analysis_rejects_invalid_coordinates(self):
        response = self.client.post(
            "/analyze-site",
            data={"latitude": "95", "longitude": "36"},
        )
        self.assertEqual(response.status_code, 400)

    def test_evidence_writes_require_an_api_key(self):
        with patch.dict(os.environ, {"HYDROAI_EVIDENCE_API_KEY": ""}):
            response = self.client.post(
                f"/api/boreholes/{Borehole.objects.first().id}/evidence",
                data=json.dumps({"source_name": "Test", "source_reference": "TEST-1"}),
                content_type="application/json",
            )
        self.assertEqual(response.status_code, 503)

    def test_evidence_write_with_key_creates_unreviewed_record(self):
        borehole = Borehole.objects.first()
        with patch.dict(os.environ, {"HYDROAI_EVIDENCE_API_KEY": "test-key"}):
            response = self.client.post(
                f"/api/boreholes/{borehole.id}/evidence",
                data=json.dumps({"source_name": "Test source", "source_reference": "TEST-2"}),
                content_type="application/json",
                HTTP_X_EVIDENCE_API_KEY="test-key",
            )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["evidence"]["review_status"], "unreviewed")
        self.assertTrue(BoreholeEvidence.objects.filter(source_reference="TEST-2").exists())

    def test_ves_inversion_returns_station_curve_and_layers(self):
        result = invert_ves_sounding("ab2,rho_a\n1,120\n5,75\n20,30\n60,18\n")
        self.assertEqual(result["stations_count"], 4)
        self.assertTrue(result["layers"])
        self.assertEqual(len(result["predicted_curve"]), 4)
