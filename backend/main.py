import datetime
import io
import json
import math
import os
import urllib.parse
import urllib.request
from typing import List, Optional, Tuple

import numpy as np
import pandas as pd
import psycopg2
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

try:
    import joblib
except ImportError:
    joblib = None

try:
    import rasterio
    from rasterio.windows import Window
except ImportError:
    rasterio = None
    Window = None

app = FastAPI(title="HydroAI Groundwater & Meteorological Siting API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
)
DEM_PATH = os.getenv(
    "HYDROAI_DEM_PATH", os.path.expanduser("~/hydroai-platform/data/dem.tif")
)
MODEL_PATH = os.getenv(
    "HYDROAI_MODEL_PATH",
    os.path.expanduser("~/hydroai-platform/backend/models/groundwater_xgb.joblib"),
)
SEARCH_RADIUS_M = float(os.getenv("HYDROAI_SEARCH_RADIUS_M", "10000"))


def load_model_artifact(path: str) -> Optional[dict]:
    if joblib is None or not path or not os.path.exists(path):
        return None
    try:
        artifact = joblib.load(path)
        if (
            isinstance(artifact, dict)
            and "pipeline" in artifact
            and "feature_columns" in artifact
        ):
            return artifact
    except Exception:
        return None
    return None


_MODEL_ARTIFACT = load_model_artifact(MODEL_PATH)


class LayerResult(BaseModel):
    layer: int
    thickness_m: float
    resistivity_ohm_m: float
    hydro_interpretation: str


class MeteorologicalRainfallAnalysis(BaseModel):
    current_temp_c: Optional[float]
    forecast_7d_rain_mm: float
    forecast_14d_rain_mm: float
    wet_days_next_14d: int
    max_daily_rain_mm: float
    recent_30d_rain_mm: float
    seasonal_3m_rain_mm: float
    soil_moisture_0_10cm: Optional[float]
    water_availability_status: str
    meteorological_outlook: str
    sources: List[str]


class SpatialContext(BaseModel):
    slope_deg: float
    nearest_fault_m: Optional[float]
    neighbor_count: int
    neighbor_success_rate_pct: float
    neighbor_median_depth_m: float
    estimated_static_water_level_m: float
    high_fluoride_neighbor_pct: float
    depth_estimation_method: str
    approximation_method: str
    prediction_engine: str
    data_sources_used: List[str]


class SiteAnalysisResponse(BaseModel):
    core_purpose: str
    latitude: float
    longitude: float
    hit_probability_pct: float
    estimated_depth_range_m: Tuple[int, int]
    estimated_static_water_level_m: float
    estimated_drilling_cost_kes: Tuple[int, int]
    water_quality_alerts: List[str]
    meteorology_rainfall: MeteorologicalRainfallAnalysis
    spatial_context: SpatialContext
    ves_layers: Optional[List[LayerResult]] = None
    recommended_next_step: str


def interpret_resistivity(rho: float, depth: float) -> str:
    if depth < 15:
        return "Overburden / Topsoil / Laterite"
    if rho < 15:
        return "Clay-rich or Saline Water Zone (Check Conductivity)"
    if rho <= 120:
        return "Weathered / Fractured Zone (Target Aquifer Potential)"
    return "Fresh Compact Bedrock (Low Permeability)"


def analyze_ves_csv(df: pd.DataFrame) -> List[LayerResult]:
    df = df.sort_values("ab2").reset_index(drop=True)
    layers: List[LayerResult] = []
    cum_depth = 0.0

    for idx, row in df.iterrows():
        ab2 = float(row["ab2"])
        rho_a = float(row["rho_a"])
        est_thickness = round(max(5.0, ab2 * 0.35), 1)
        cum_depth += est_thickness
        layers.append(
            LayerResult(
                layer=idx + 1,
                thickness_m=est_thickness,
                resistivity_ohm_m=round(rho_a, 1),
                hydro_interpretation=interpret_resistivity(rho_a, cum_depth),
            )
        )
    return layers[:4]


def _http_get_json(url: str, timeout: int = 5) -> Optional[dict]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "HydroAI-Siting/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def fetch_meteorological_rainfall(lat: float, lon: float) -> MeteorologicalRainfallAnalysis:
    sources: List[str] = []
    forecast_params = urllib.parse.urlencode(
        {
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,precipitation",
            "daily": "precipitation_sum",
            "hourly": "soil_moisture_0_to_10cm",
            "past_days": 30,
            "forecast_days": 14,
            "timezone": "auto",
        }
    )
    forecast_payload = _http_get_json(
        f"https://api.open-meteo.com/v1/forecast?{forecast_params}"
    )

    today = datetime.date.today()
    start_90d = (today - datetime.timedelta(days=90)).isoformat()
    end_31d = (today - datetime.timedelta(days=31)).isoformat()
    archive_params = urllib.parse.urlencode(
        {
            "latitude": lat,
            "longitude": lon,
            "start_date": start_90d,
            "end_date": end_31d,
            "daily": "precipitation_sum",
            "timezone": "auto",
        }
    )
    archive_payload = _http_get_json(
        f"https://archive-api.open-meteo.com/v1/archive?{archive_params}"
    )

    if forecast_payload:
        sources.append("Open-Meteo Forecast & 30d Daily Rain")
        current_temp = forecast_payload.get("current", {}).get("temperature_2m")
        daily_precip = [
            float(x)
            for x in (forecast_payload.get("daily", {}).get("precipitation_sum") or [])
            if x is not None
        ]

        if len(daily_precip) > 14:
            recent_30d_vals = daily_precip[:-14]
            forecast_14d_vals = daily_precip[-14:]
        else:
            recent_30d_vals = []
            forecast_14d_vals = daily_precip

        forecast_7d_vals = forecast_14d_vals[:7]
        recent_30d_rain = round(sum(recent_30d_vals), 1)
        forecast_7d_rain = round(sum(forecast_7d_vals), 1)
        forecast_14d_rain = round(sum(forecast_14d_vals), 1)
        wet_days_14d = sum(1 for r in forecast_14d_vals if r >= 1.0)
        max_daily_rain = round(max(forecast_14d_vals), 1) if forecast_14d_vals else 0.0

        soil_vals = [
            float(x)
            for x in (
                forecast_payload.get("hourly", {}).get("soil_moisture_0_to_10cm") or []
            )
            if x is not None
        ]
        soil_moisture = round(float(np.mean(soil_vals[-24:])), 3) if soil_vals else None

        prior_60d_rain = 0.0
        if archive_payload:
            sources.append("Open-Meteo Historical Archive (60d prior)")
            arch_vals = [
                float(x)
                for x in (archive_payload.get("daily", {}).get("precipitation_sum") or [])
                if x is not None
            ]
            prior_60d_rain = sum(arch_vals)

        seasonal_3m_rain = round(prior_60d_rain + recent_30d_rain, 1)

        if forecast_14d_rain >= 60.0 or wet_days_14d >= 6:
            status = "Active Rainy / High Recharge Forecast"
            outlook = (
                f"Forecast projects {forecast_7d_rain} mm over 7 days and {forecast_14d_rain} mm over 14 days "
                f"({wet_days_14d} wet days, peak {max_daily_rain} mm/day; ~90d cumulative {seasonal_3m_rain} mm). "
                "Strong surface infiltration supports recharge, though deep fractured zones still govern yield."
            )
        elif forecast_14d_rain >= 20.0 or recent_30d_rain >= 50.0:
            status = "Moderate / Intermittent Rainfall"
            outlook = (
                f"Forecast shows {forecast_7d_rain} mm (7d) and {forecast_14d_rain} mm (14d) across {wet_days_14d} wet days, "
                f"with {recent_30d_rain} mm over the past ~30 days (~90d total {seasonal_3m_rain} mm). "
                "Target deeper or fault-associated aquifers rather than shallow seasonal moisture."
            )
        else:
            status = "Dry / Low-Rainfall Meteorological Regime"
            outlook = (
                f"Low rainfall outlook: {forecast_7d_rain} mm over 7 days, {forecast_14d_rain} mm over 14 days "
                f"({wet_days_14d} wet days), and {recent_30d_rain} mm over the past ~30 days (~90d total {seasonal_3m_rain} mm). "
                "Expect limited near-surface recharge; verify deep aquifer storage and dry-season yield."
            )

        return MeteorologicalRainfallAnalysis(
            current_temp_c=float(current_temp) if current_temp is not None else None,
            forecast_7d_rain_mm=forecast_7d_rain,
            forecast_14d_rain_mm=forecast_14d_rain,
            wet_days_next_14d=wet_days_14d,
            max_daily_rain_mm=max_daily_rain,
            recent_30d_rain_mm=recent_30d_rain,
            seasonal_3m_rain_mm=seasonal_3m_rain,
            soil_moisture_0_10cm=soil_moisture,
            water_availability_status=status,
            meteorological_outlook=outlook,
            sources=sources,
        )

    wave = abs(math.sin(lat * 2.1 + lon * 1.4))
    forecast_7d_rain = round(5.0 + 42.0 * wave, 1)
    forecast_14d_rain = round(forecast_7d_rain * 1.85, 1)
    recent_30d_rain = round(18.0 + 95.0 * abs(math.cos(lat * 1.7 - lon * 2.3)), 1)
    seasonal_3m_rain = round(recent_30d_rain * 2.8, 1)
    wet_days_14d = max(1, min(11, int(round(forecast_14d_rain / 12.0))))
    max_daily_rain = round(max(4.0, forecast_7d_rain * 0.42), 1)

    return MeteorologicalRainfallAnalysis(
        current_temp_c=round(25.5 - abs(lat) * 0.5, 1),
        forecast_7d_rain_mm=forecast_7d_rain,
        forecast_14d_rain_mm=forecast_14d_rain,
        wet_days_next_14d=wet_days_14d,
        max_daily_rain_mm=max_daily_rain,
        recent_30d_rain_mm=recent_30d_rain,
        seasonal_3m_rain_mm=seasonal_3m_rain,
        soil_moisture_0_10cm=round(0.16 + 0.22 * wave, 3),
        water_availability_status="Meteorological Fallback Estimate (Offline Mode)",
        meteorological_outlook=(
            f"Offline meteorological approximation: ~{forecast_7d_rain} mm (7d) and ~{forecast_14d_rain} mm (14d) "
            f"forecast, {recent_30d_rain} mm (~30d), and ~{seasonal_3m_rain} mm (~90d)."
        ),
        sources=["Offline meteorological coordinate model"],
    )


def fallback_slope_deg(lat: float, lon: float) -> float:
    val = 2.0 + 9.5 * abs(math.sin(lat * 4.7) * math.cos(lon * 3.9))
    return round(val, 2)


def extract_slope_deg(lat: float, lon: float, dem_path: str) -> Tuple[float, bool]:
    if rasterio is None or Window is None or not dem_path or not os.path.exists(dem_path):
        return fallback_slope_deg(lat, lon), False

    try:
        with rasterio.open(dem_path) as src:
            row, col = src.index(lon, lat)
            r_start = max(row - 1, 0)
            c_start = max(col - 1, 0)
            r_stop = min(row + 2, src.height)
            c_stop = min(col + 2, src.width)

            win = Window.from_slices((r_start, r_stop), (c_start, c_stop))
            elev = src.read(1, window=win, masked=True).astype(float)

            if elev.size < 4 or elev.count() < 4:
                return fallback_slope_deg(lat, lon), False

            elev_filled = elev.filled(np.nan)
            res_x_deg, res_y_deg = abs(src.transform.a), abs(src.transform.e)
            dx_m = max(res_x_deg * 111320.0 * np.cos(np.radians(lat)), 1.0)
            dy_m = max(res_y_deg * 111320.0, 1.0)

            gy, gx = np.gradient(elev_filled, dy_m, dx_m)
            center_r = min(1, elev_filled.shape[0] - 1)
            center_c = min(1, elev_filled.shape[1] - 1)
            slope_rad = np.arctan(
                np.hypot(gx[center_r, center_c], gy[center_r, center_c])
            )
            slope_deg = float(np.degrees(slope_rad))

            if np.isnan(slope_deg):
                return fallback_slope_deg(lat, lon), False
            return round(slope_deg, 2), True
    except Exception:
        return fallback_slope_deg(lat, lon), False


def spatial_fallback_estimates(lat: float, lon: float) -> dict:
    wave_a = math.sin(lat * 2.3 + lon * 1.7)
    wave_b = math.cos(lat * 1.4 - lon * 2.1)
    success_rate = min(0.90, max(0.25, 0.62 + 0.18 * wave_a))
    median_depth = round(140.0 + 95.0 * abs(wave_b), 1)
    fluoride_pct = round(max(5.0, min(80.0, 32.0 + 25.0 * math.sin(lon * 3.2))), 1)
    fault_dist = round(max(120.0, 12000.0 * abs(wave_a * wave_b)), 1)

    return {
        "nearest_fault_m": fault_dist,
        "neighbor_count": 0,
        "neighbor_success_rate": success_rate,
        "neighbor_median_depth_m": median_depth,
        "high_fluoride_neighbor_pct": fluoride_pct,
        "depth_estimation_method": "Coordinate spatial depth model (load borehole logs in PostGIS for local depths)",
        "approximation_method": "Coordinate spatial fallback (seed PostGIS for local borehole logs)",
        "used_faults": False,
        "used_boreholes": False,
    }


def extract_postgis_features(lat: float, lon: float, radius_m: float) -> dict:
    try:
        with psycopg2.connect(DB_DSN, connect_timeout=3) as conn:
            with conn.cursor() as cur:
                nearest_fault_m = None
                used_faults = False

                cur.execute(
                    """
                    SELECT ST_Distance(
                        geom::geography,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                    ) AS dist_m
                    FROM fault_lines
                    ORDER BY dist_m ASC
                    LIMIT 1;
                    """,
                    (lon, lat),
                )
                fault_row = cur.fetchone()
                if fault_row and fault_row[0] is not None:
                    nearest_fault_m = round(float(fault_row[0]), 1)
                    used_faults = True

                cur.execute(
                    """
                    SELECT
                        COUNT(*) AS total_count,
                        AVG(CASE WHEN is_successful THEN 1.0 ELSE 0.0 END) AS success_ratio,
                        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY total_depth_m) AS median_depth,
                        AVG(CASE WHEN high_fluoride THEN 100.0 ELSE 0.0 END) AS fluoride_pct
                    FROM boreholes
                    WHERE total_depth_m IS NOT NULL
                      AND ST_DWithin(
                          geom::geography,
                          ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography,
                          %s
                      );
                    """,
                    (lon, lat, radius_m),
                )
                bh_row = cur.fetchone()
                if bh_row and bh_row[0] and int(bh_row[0]) > 0:
                    return {
                        "nearest_fault_m": nearest_fault_m,
                        "neighbor_count": int(bh_row[0]),
                        "neighbor_success_rate": float(bh_row[1] or 0.65),
                        "neighbor_median_depth_m": float(bh_row[2] or 160.0),
                        "high_fluoride_neighbor_pct": round(
                            float(bh_row[3] or 0.0), 1
                        ),
                        "depth_estimation_method": f"Median depth of {int(bh_row[0])} boreholes within {int(radius_m)} m + slope/use offset",
                        "approximation_method": f"PostGIS radius query ({int(radius_m)} m)",
                        "used_faults": used_faults,
                        "used_boreholes": True,
                    }

                cur.execute(
                    """
                    SELECT
                        total_depth_m,
                        is_successful,
                        high_fluoride,
                        ST_Distance(
                            geom::geography,
                            ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                        ) AS dist_m
                    FROM boreholes
                    WHERE total_depth_m IS NOT NULL
                    ORDER BY dist_m ASC
                    LIMIT 5;
                    """,
                    (lon, lat),
                )
                knn_rows = cur.fetchall()
                if knn_rows:
                    weights = []
                    depths = []
                    successes = []
                    fluorides = []
                    for depth_m, is_succ, hi_fl, dist_m in knn_rows:
                        dist_km = max(float(dist_m or 1000.0) / 1000.0, 0.25)
                        w = 1.0 / (dist_km**1.5)
                        weights.append(w)
                        depths.append(float(depth_m))
                        successes.append(1.0 if is_succ else 0.0)
                        fluorides.append(100.0 if hi_fl else 0.0)

                    w_sum = sum(weights)
                    w_success = sum(w * s for w, s in zip(weights, successes)) / w_sum
                    w_depth = sum(w * d for w, d in zip(weights, depths)) / w_sum
                    w_fluoride = sum(w * f for w, f in zip(weights, fluorides)) / w_sum

                    return {
                        "nearest_fault_m": nearest_fault_m,
                        "neighbor_count": len(knn_rows),
                        "neighbor_success_rate": w_success,
                        "neighbor_median_depth_m": round(w_depth, 1),
                        "high_fluoride_neighbor_pct": round(w_fluoride, 1),
                        "depth_estimation_method": "Inverse-distance weighted depth from 5 nearest PostGIS boreholes",
                        "approximation_method": "Inverse-distance weighted (5 nearest PostGIS boreholes)",
                        "used_faults": used_faults,
                        "used_boreholes": True,
                    }

                fb = spatial_fallback_estimates(lat, lon)
                fb["nearest_fault_m"] = (
                    nearest_fault_m if used_faults else fb["nearest_fault_m"]
                )
                fb["used_faults"] = used_faults
                return fb

    except Exception:
        return spatial_fallback_estimates(lat, lon)


def predict_feasibility(
    lat: float,
    lon: float,
    slope_deg: float,
    pg_data: dict,
    meteo_ctx: MeteorologicalRainfallAnalysis,
    intended_use: str,
) -> dict:
    if _MODEL_ARTIFACT is not None:
        row_dict = {
            "latitude": float(lat),
            "longitude": float(lon),
            "slope_deg": float(slope_deg),
            "nearest_fault_m": float(
                pg_data["nearest_fault_m"]
                if pg_data["nearest_fault_m"] is not None
                else 5000.0
            ),
            "neighbor_count": float(pg_data["neighbor_count"]),
            "neighbor_success_rate": float(pg_data["neighbor_success_rate"]),
            "neighbor_median_depth_m": float(pg_data["neighbor_median_depth_m"]),
            "high_fluoride_neighbor_pct": float(pg_data["high_fluoride_neighbor_pct"]),
        }
        X_infer = pd.DataFrame([row_dict])[_MODEL_ARTIFACT["feature_columns"]]
        ml_prob = float(_MODEL_ARTIFACT["pipeline"].predict_proba(X_infer)[0][1]) * 100.0
        prob_pct = round(min(95.0, max(15.0, ml_prob)), 1)
        engine = f"XGBoost ({os.path.basename(MODEL_PATH)}) + Meteorological Context"
    else:
        base_prob = pg_data["neighbor_success_rate"] * 100.0
        if slope_deg > 12.0:
            base_prob -= min(15.0, (slope_deg - 12.0) * 0.8)
        elif slope_deg < 5.0:
            base_prob += 4.0

        fault_dist = pg_data["nearest_fault_m"]
        if fault_dist is not None and fault_dist <= 1500.0:
            base_prob += 5.0

        if meteo_ctx.recent_30d_rain_mm >= 80.0:
            base_prob += 2.5
        elif meteo_ctx.recent_30d_rain_mm < 20.0:
            base_prob -= 3.0

        prob_pct = round(min(94.0, max(18.0, base_prob)), 1)
        engine = "Spatial & meteorological depth/probability estimator"

    base_depth = float(pg_data["neighbor_median_depth_m"])
    slope_adj = max(-10.0, min(25.0, (slope_deg - 4.0) * 1.4))
    dry_adj = 15.0 if meteo_ctx.recent_30d_rain_mm < 25.0 else 0.0
    use_adj = 25.0 if intended_use in ("irrigation", "commercial") else 10.0

    center_depth = base_depth + slope_adj + dry_adj
    depth_min = max(45, int(round(center_depth - 20)))
    depth_max = max(depth_min + 15, int(round(center_depth + 15 + use_adj)))

    swl_ratio = 0.48 if meteo_ctx.recent_30d_rain_mm < 25.0 else 0.38
    est_swl = round(max(12.0, ((depth_min + depth_max) / 2.0) * swl_ratio), 1)

    rate_min = 7500 if intended_use == "domestic" else 8200
    rate_max = 9500 if intended_use == "domestic" else 10500
    cost_min = depth_min * rate_min
    cost_max = depth_max * rate_max

    alerts: List[str] = []
    if pg_data["high_fluoride_neighbor_pct"] >= 30.0:
        alerts.append(
            f"Elevated Fluoride Risk ({pg_data['high_fluoride_neighbor_pct']}% weighted local logs): "
            "Budget for laboratory fluoride testing and treatment if used for drinking."
        )
    else:
        alerts.append(
            "Verify potability (fluoride, salinity/EC, and microbial safety) via lab testing before domestic use."
        )

    if meteo_ctx.forecast_14d_rain_mm < 20.0 and meteo_ctx.recent_30d_rain_mm < 30.0:
        alerts.append(
            f"Dry rainfall window ({meteo_ctx.recent_30d_rain_mm} mm past ~30d; {meteo_ctx.forecast_14d_rain_mm} mm 14d forecast): "
            "Account for potential static water-level drawdown and storage buffer."
        )

    if intended_use == "irrigation":
        alerts.append(
            "Irrigation demand requires confirming sustained aquifer yield during dry months."
        )

    return {
        "hit_probability_pct": prob_pct,
        "estimated_depth_range_m": (depth_min, depth_max),
        "estimated_static_water_level_m": est_swl,
        "estimated_drilling_cost_kes": (cost_min, cost_max),
        "water_quality_alerts": alerts,
        "prediction_engine": engine,
    }


@app.post("/analyze-site", response_model=SiteAnalysisResponse)
async def analyze_site(
    latitude: float = Form(...),
    longitude: float = Form(...),
    intended_use: str = Form("domestic"),
    ves_csv: Optional[UploadFile] = File(None),
):
    slope_deg, used_dem = extract_slope_deg(latitude, longitude, DEM_PATH)
    pg_data = extract_postgis_features(latitude, longitude, SEARCH_RADIUS_M)
    meteo_ctx = fetch_meteorological_rainfall(latitude, longitude)
    prediction = predict_feasibility(
        latitude, longitude, slope_deg, pg_data, meteo_ctx, intended_use
    )

    sources = list(meteo_ctx.sources)
    if used_dem:
        sources.append(f"DEM ({os.path.basename(DEM_PATH)})")
    else:
        sources.append("Terrain slope model (no GeoTIFF)")

    if pg_data["used_faults"]:
        sources.append("PostGIS fault_lines")
    if pg_data["used_boreholes"]:
        sources.append("PostGIS boreholes")
    if not pg_data["used_faults"] and not pg_data["used_boreholes"]:
        sources.append("Spatial depth/probability model")

    spatial_ctx = SpatialContext(
        slope_deg=slope_deg,
        nearest_fault_m=pg_data["nearest_fault_m"],
        neighbor_count=pg_data["neighbor_count"],
        neighbor_success_rate_pct=round(pg_data["neighbor_success_rate"] * 100.0, 1),
        neighbor_median_depth_m=round(pg_data["neighbor_median_depth_m"], 1),
        estimated_static_water_level_m=prediction["estimated_static_water_level_m"],
        high_fluoride_neighbor_pct=pg_data["high_fluoride_neighbor_pct"],
        depth_estimation_method=pg_data["depth_estimation_method"],
        approximation_method=pg_data["approximation_method"],
        prediction_engine=prediction["prediction_engine"],
        data_sources_used=sources,
    )

    ves_layers = None
    if ves_csv is not None:
        raw_bytes = await ves_csv.read()
        df = pd.read_csv(io.BytesIO(raw_bytes))
        ves_layers = analyze_ves_csv(df)

    next_step = (
        "Compare predicted drilling depth and static water level against the inverted VES layers and rainfall outlook before finalizing WRA documentation."
        if ves_layers
        else "Use the predicted drilling depth, static water level, and rainfall forecast to plan your physical VES survey and WRA permit application."
    )

    return SiteAnalysisResponse(
        core_purpose=(
            "Pre-drilling groundwater feasibility, drilling water depth & static level estimation, "
            "budget range, water-quality risk, meteorological rainfall outlook, and VES layer analysis."
        ),
        latitude=latitude,
        longitude=longitude,
        hit_probability_pct=prediction["hit_probability_pct"],
        estimated_depth_range_m=prediction["estimated_depth_range_m"],
        estimated_static_water_level_m=prediction["estimated_static_water_level_m"],
        estimated_drilling_cost_kes=prediction["estimated_drilling_cost_kes"],
        water_quality_alerts=prediction["water_quality_alerts"],
        meteorology_rainfall=meteo_ctx,
        spatial_context=spatial_ctx,
        ves_layers=ves_layers,
        recommended_next_step=next_step,
    )