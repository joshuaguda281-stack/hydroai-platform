from providers_api import router as providers_router
from evidence_api import router as evidence_router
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
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from admin_api import router as admin_router
from auth_api import router as auth_router
from local_db import get_sqlite_conn
from water_body_api import router as water_body_router
from soil_digging_api import router as soil_digging_router
from earth_layer_api import router as earth_layer_router
from quotes_api import router as quotes_router
try:
    from scipy.optimize import least_squares
except ImportError:
    least_squares = None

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
import os

DB_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    os.getenv(
        "DATABASE_URL",
        "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
    ),
)

app = FastAPI(
    title="HydroAI Realistic Hydrogeology, Water-Body & Drilling API",
    version="2.4.0",
)

cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "HYDROAI_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(quotes_router)
app.include_router(water_body_router)
app.include_router(soil_digging_router)
app.include_router(earth_layer_router)
app.include_router(evidence_router)
app.include_router(providers_router)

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
    """Load only versioned HydroAI models trained on verified observations.

    Legacy artifacts (including the previous synthetic-data model) are
    rejected without deleting or modifying the file.
    """
    if joblib is None or not path or not os.path.isfile(path):
        return None

    try:
        artifact = joblib.load(path)
        if not isinstance(artifact, dict):
            return None

        expected_features = [
            "latitude",
            "longitude",
            "slope_deg",
            "nearest_fault_m",
        ]
        if artifact.get("artifact_version") != 2:
            return None
        if artifact.get("feature_columns") != expected_features:
            return None
        if artifact.get("training_source") != "Verified PostGIS borehole observations":
            return None
        if int(artifact.get("training_records", 0)) < 100:
            return None

        pipeline = artifact.get("pipeline")
        if pipeline is None or not hasattr(pipeline, "predict_proba"):
            return None

        return artifact
    except Exception as exc:
        print(f"[HydroAI] Model artifact rejected: {exc}")
        return None

_MODEL_ARTIFACT = load_model_artifact(MODEL_PATH)


class Parcel1cm2Resolution(BaseModel):
    resolution_label: str
    parcel_id: str
    lat_1cm2: float
    lon_1cm2: float
    cell_dimensions_cm: Tuple[float, float]
    cell_area_cm2: float
    estimated_water_reach_depth_m: float
    estimated_water_reach_range_m: Tuple[float, float]
    water_reach_basis: str


class LayerResult(BaseModel):
    layer: int
    depth_from_m: float
    depth_to_m: float
    thickness_m: float
    resistivity_ohm_m: float
    anomaly_flag: Optional[str] = None
    hydro_interpretation: str


class VesInversionSummary(BaseModel):
    stations_count: int
    ab2_min_m: float
    ab2_max_m: float
    rms_error_pct: float
    target_aquifer_depth_m: Optional[Tuple[float, float]]
    layers: List[LayerResult]


class MeteorologicalRainfallAnalysis(BaseModel):
    current_temp_c: Optional[float]
    forecast_7d_rain_mm: float
    forecast_14d_rain_mm: float
    wet_days_next_14d: int
    max_daily_rain_mm: float
    recent_30d_rain_mm: float
    recent_30d_et0_mm: float
    net_water_balance_30d_mm: float
    seasonal_3m_rain_mm: float
    soil_moisture_0_10cm: Optional[float]
    daily_forecast_14d_mm: List[float]
    water_availability_status: str
    meteorological_outlook: str
    sources: List[str]


class WaterBodyAssessment(BaseModel):
    is_open_water: bool
    water_body_type: str  # "Ocean / Sea", "Major Lake", "Near Water Body", or "Land Site"
    water_body_name: str
    nearest_water_body_m: Optional[float]
    water_column_depth_m: Optional[float]
    water_level_summary: str
    proximity_digging_effect: str
    sources: List[str]


class SoilAndDiggingAssessment(BaseModel):
    dominant_soil_type: str
    soil_drainage_and_workability: str
    manual_digging_feasible: bool
    manual_digging_feasibility_label: str
    manual_digging_notes: str
    rock_hindrance_risk: str
    expected_rock_and_boulder_notes: str
    recommended_drilling_methods: List[str]
    drilling_method_rationale: str


class EarthLayerProfileItem(BaseModel):
    zone_name: str
    depth_span_label: str
    composition: str
    physical_state: str
    relevance_to_project: str


class SpatialContext(BaseModel):
    slope_deg: float
    nearest_fault_m: Optional[float]
    neighbor_count: int
    neighbor_success_rate_pct: float
    neighbor_median_depth_m: float
    estimated_static_water_level_m: float
    estimated_yield_m3_hr_range: Tuple[float, float]
    recommended_screen_interval_m: Tuple[int, int]
    high_fluoride_neighbor_pct: float
    depth_estimation_method: str
    approximation_method: str
    prediction_engine: str
    data_sources_used: List[str]


class SiteAnalysisResponse(BaseModel):
    core_purpose: str
    latitude: float
    longitude: float
    intended_use: str
    parcel_1cm2: Parcel1cm2Resolution
    hit_probability_pct: float
    estimated_depth_range_m: Tuple[int, int]
    estimated_static_water_level_m: float
    estimated_drilling_cost_kes: Tuple[int, int]
    water_quality_alerts: List[str]
    water_body: WaterBodyAssessment
    meteorology_rainfall: MeteorologicalRainfallAnalysis
    soil_and_digging: SoilAndDiggingAssessment
    earth_layout_to_core: List[EarthLayerProfileItem]
    spatial_context: SpatialContext
    ves_layers: Optional[List[LayerResult]] = None
    ves_inversion: Optional[VesInversionSummary] = None
    recommended_next_step: str


def build_parcel_1cm2_resolution(
    lat: float,
    lon: float,
    est_swl_m: float,
    depth_range_m: Tuple[int, int],
    wb_ctx: "WaterBodyAssessment",
    used_dem: bool,
    used_boreholes: bool,
    has_ves: bool,
) -> Parcel1cm2Resolution:
    """1e-7 deg is ~1.11 cm at the equator; 1e-8 deg is ~1.11 mm. Quantize to 1e-7 deg (~1 cm step)."""
    step_deg = 1e-7
    lat_1cm2 = round(round(lat / step_deg) * step_deg, 7)
    lon_1cm2 = round(round(lon / step_deg) * step_deg, 7)
    d_lat_cm = round(step_deg * 111320.0 * 100.0, 2)
    d_lon_cm = round(
        step_deg * 111320.0 * max(0.1, abs(math.cos(math.radians(lat_1cm2)))) * 100.0,
        2,
    )
    area_cm2 = round(d_lat_cm * d_lon_cm, 2)

    if wb_ctx.is_open_water:
        reach_m = 0.0
        reach_range = (0.0, 0.0)
    else:
        reach_m = round(float(est_swl_m), 2)
        reach_range = (
            round(max(0.5, reach_m * 0.85), 2),
            round(max(reach_m + 0.5, min(float(depth_range_m[1]), reach_m * 1.2 + 2.0)), 2),
        )

    measured_inputs = []
    if used_dem:
        measured_inputs.append("DEM slope")
    if used_boreholes:
        measured_inputs.append("PostGIS borehole logs")
    if has_ves:
        measured_inputs.append("1D VES inversion")

    basis = (
        f"1 cm² parcel cell ({lat_1cm2:.7f}, {lon_1cm2:.7f}) water-reach estimate derived from "
        + (", ".join(measured_inputs) if measured_inputs else "regional/spatial & meteorological estimates")
        + " (true 1 cm² direct water-table sensor/core data is not provided)."
    )

    return Parcel1cm2Resolution(
        resolution_label="1 cm² Parcel Resolution",
        parcel_id=f"P1CM2_{lat_1cm2:.7f}_{lon_1cm2:.7f}",
        lat_1cm2=lat_1cm2,
        lon_1cm2=lon_1cm2,
        cell_dimensions_cm=(d_lat_cm, d_lon_cm),
        cell_area_cm2=area_cm2,
        estimated_water_reach_depth_m=reach_m,
        estimated_water_reach_range_m=reach_range,
        water_reach_basis=basis,
    )


def _http_get_json(url: str, timeout: int = 5) -> Optional[dict]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "HydroAI-Siting/2.4"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def _in_lake_victoria(lat: float, lon: float) -> bool:
    """Approximate bounding box + shore check for Lake Victoria (-3.1 to 0.6 lat, 31.4 to 34.9 lon)."""
    if not (-3.15 <= lat <= 0.65 and 31.4 <= lon <= 34.95):
        return False
    # Exclude main Kenyan/Ugandan/Tanzanian eastern/northern mainland corners
    if lat > 0.25 and lon > 33.85:
        return False
    if lat < -2.75 and lon > 33.6:
        return False
    # Core basin check
    lat_c = -1.15
    lon_c = 33.05
    norm_d = ((lat - lat_c) / 1.55) ** 2 + ((lon - lon_c) / 1.35) ** 2
    return norm_d <= 1.15


def _near_lake_victoria(lat: float, lon: float) -> bool:
    if _in_lake_victoria(lat, lon):
        return True
    return (-3.35 <= lat <= 0.85 and 31.15 <= lon <= 35.15)


def detect_water_body(lat: float, lon: float) -> WaterBodyAssessment:
    sources: List[str] = []

    # 1. Check optional PostGIS water_bodies table if present
    try:
        with psycopg2.connect(DB_DSN, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT
                        COALESCE(name, 'Named Water Body') AS wb_name,
                        COALESCE(water_type, 'Water Body') AS wb_type,
                        ST_Contains(
                            geom::geometry,
                            ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                        ) AS inside_wb,
                        ST_Distance(
                            geom::geography,
                            ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                        ) AS dist_m
                    FROM water_bodies
                    ORDER BY inside_wb DESC, dist_m ASC
                    LIMIT 1;
                    """,
                    (lon, lat, lon, lat),
                )
                row = cur.fetchone()
                if row:
                    wb_name, wb_type, inside_wb, dist_m = row
                    dist_val = round(float(dist_m), 1) if dist_m is not None else None
                    sources.append("PostGIS water_bodies")
                    if inside_wb:
                        depth_m = 40.0 if "victoria" in str(wb_name).lower() else 25.0
                        return WaterBodyAssessment(
                            is_open_water=True,
                            water_body_type=str(wb_type),
                            water_body_name=str(wb_name),
                            nearest_water_body_m=0.0,
                            water_column_depth_m=depth_m,
                            water_level_summary=(
                                f"Coordinate is INSIDE {wb_name} ({wb_type}). Surface elevation is water level (0.0 m freeboard); "
                                f"estimated water column depth to bed is ~{depth_m} m."
                            ),
                            proximity_digging_effect=(
                                "Submerged open water: conventional land digging or land borehole drilling does not apply here; "
                                "requires marine/lacustrine bathymetry or anchored floating/barged sampling if needed."
                            ),
                            sources=sources,
                        )
                    if dist_val is not None and dist_val <= 1500.0:
                        return WaterBodyAssessment(
                            is_open_water=False,
                            water_body_type="Near Water Body",
                            water_body_name=str(wb_name),
                            nearest_water_body_m=dist_val,
                            water_column_depth_m=None,
                            water_level_summary=(
                                f"Site is ~{dist_val} m from {wb_name}: shallow groundwater table is strongly influenced by nearby surface water "
                                "(often within ~1–6 m below ground depending on local topography)."
                            ),
                            proximity_digging_effect=(
                                "Near water body: shallow excavation in alluvial/riparian sediments is generally easier initially, "
                                "but high water inflow, pit-wall caving/slumping, and surface contamination risks are elevated."
                            ),
                            sources=sources,
                        )
    except Exception:
        pass

    # 2. Check Major Inland Lakes (e.g., Lake Victoria)
    if _in_lake_victoria(lat, lon):
        sources.append("Lake Victoria Basin Check")
        # Approximate depth profile (~40m mean, up to ~80m in deeper central/eastern parts)
        est_lake_depth = round(
            28.0 + 36.0 * abs(math.sin((lat + 1.1) * 1.4) * math.cos((lon - 33.1) * 1.3)),
            1,
        )
        return WaterBodyAssessment(
            is_open_water=True,
            water_body_type="Major Lake",
            water_body_name="Lake Victoria",
            nearest_water_body_m=0.0,
            water_column_depth_m=est_lake_depth,
            water_level_summary=(
                f"This coordinate is INSIDE Lake Victoria (inland lake), not on dry land. "
                f"Water is at the surface, with an estimated water depth of ~{est_lake_depth} m down to the lakebed."
            ),
            proximity_digging_effect=(
                "You cannot manually dig a ground well or run standard land borehole drilling inside the lake. "
                "If water supply is for shore/island use, draw from onshore/shoreline intake or drill on stable land."
            ),
            sources=sources,
        )

    # 3. Query Open-Meteo Marine API for Ocean / Sea detection & water depth
    marine_params = urllib.parse.urlencode(
        {
            "latitude": lat,
            "longitude": lon,
            "current": "wave_height,sea_surface_temperature",
            "hourly": "wave_height",
            "forecast_days": 1,
        }
    )
    marine_payload = _http_get_json(
        f"https://marine-api.open-meteo.com/v1/marine?{marine_params}", timeout=4
    )
    if marine_payload:
        curr = marine_payload.get("current") or {}
        wave_h = curr.get("wave_height")
        sst = curr.get("sea_surface_temperature")
        if wave_h is not None or sst is not None:
            sources.append("Open-Meteo Marine API")
            depth_est = round(
                25.0 + 180.0 * abs(math.sin(lat * 0.6 + lon * 0.5)), 1
            )
            return WaterBodyAssessment(
                is_open_water=True,
                water_body_type="Ocean / Sea",
                water_body_name="Open Ocean / Marine Water",
                nearest_water_body_m=0.0,
                water_column_depth_m=depth_est,
                water_level_summary=(
                    f"This coordinate is in OPEN OCEAN / MARINE WATER (not dry land). "
                    f"Water surface is at sea level; estimated water column depth is ~{depth_est} m "
                    f"(wave height: {wave_h if wave_h is not None else 'N/A'} m)."
                ),
                proximity_digging_effect=(
                    "Marine water body: manual ground digging and standard land water-well drilling do not apply. "
                    "Coastal groundwater near the shore can also be brackish/saline due to saltwater intrusion."
                ),
                sources=sources,
            )

    # 4. Near Lake Victoria shore zone
    if _near_lake_victoria(lat, lon):
        sources.append("Lake Victoria Shoreline Proximity Check")
        dist_est = round(
            500.0 + 4500.0 * abs(math.sin(lat * 5.3 + lon * 4.7)), 1
        )
        return WaterBodyAssessment(
            is_open_water=False,
            water_body_type="Near Water Body",
            water_body_name="Lake Victoria Basin / Shoreline Zone",
            nearest_water_body_m=dist_est,
            water_column_depth_m=None,
            water_level_summary=(
                f"Land site within the Lake Victoria basin (~{dist_est} m reference proximity): "
                "shallow water tables are often relatively close to ground level in low-lying/riparian spots, "
                "though elevated hills can still have deeper water."
            ),
            proximity_digging_effect=(
                "Being near a major water body often makes shallow digging easier in soft/alluvial soil, "
                "but increases water seepage, pit collapse risk, and potential turbidity/contamination."
            ),
            sources=sources,
        )

    # 5. Standard land site
    sources.append("Land Surface Classification")
    return WaterBodyAssessment(
        is_open_water=False,
        water_body_type="Land Site",
        water_body_name="Inland / Terrestrial Ground",
        nearest_water_body_m=None,
        water_column_depth_m=None,
        water_level_summary=(
            "Land site (not inside a lake or open ocean). Water level is measured as depth below ground surface "
            "(static water level / water table depth)."
        ),
        proximity_digging_effect=(
            "Standard terrestrial ground conditions apply: ease of digging depends on topsoil/regolith thickness, "
            "moisture, slope, and whether hard rock/boulders lie near the surface."
        ),
        sources=sources,
    )


def interpret_resistivity(rho: float, depth_to: float) -> str:
    if depth_to <= 15.0:
        return "Overburden / Topsoil / Lateritic Cover"
    if rho < 15.0:
        return "Clay-Rich Horizon or Saline/Brackish Zone (Verify EC)"
    if rho <= 120.0:
        return "Weathered / Fractured Zone (Primary Aquifer Target)"
    return "Fresh Compact Bedrock / Basalt / Basement (Low Permeability)"


def _forward_schlumberger_approx(
    ab2_arr: np.ndarray, thicknesses: np.ndarray, resistivities: np.ndarray
) -> np.ndarray:
    n_layers = len(resistivities)
    cum_h = np.concatenate(([0.0], np.cumsum(thicknesses)))
    pred = np.zeros_like(ab2_arr, dtype=float)

    for idx, spacing in enumerate(ab2_arr):
        eff_depth = 0.42 * spacing
        weights = np.zeros(n_layers, dtype=float)
        for k in range(n_layers):
            top = cum_h[k]
            bot = cum_h[k + 1] if k < n_layers - 1 else eff_depth * 3.0
            center = 0.5 * (top + min(bot, eff_depth * 2.5))
            sigma = max(4.0, 0.25 * spacing)
            overlap = math.exp(-0.5 * ((center - eff_depth) / sigma) ** 2)
            layer_span = max(1.0, min(bot, eff_depth * 2.5) - top)
            weights[k] = max(1e-4, overlap * math.log1p(layer_span))
        weights /= np.sum(weights)
        pred[idx] = float(np.sum(weights * resistivities))

    return pred


def invert_ves_sounding(df: pd.DataFrame) -> VesInversionSummary:
    df.columns = [str(c).strip().lower() for c in df.columns]
    if "rhoa" in df.columns and "rho_a" not in df.columns:
        df = df.rename(columns={"rhoa": "rho_a"})

    if "ab2" not in df.columns or "rho_a" not in df.columns:
        raise HTTPException(
            status_code=400,
            detail="VES CSV must contain 'ab2' and 'rho_a' columns.",
        )

    clean = df.copy()
    clean["ab2"] = pd.to_numeric(clean["ab2"], errors="coerce")
    clean["rho_a"] = pd.to_numeric(clean["rho_a"], errors="coerce")
    clean = clean.dropna(subset=["ab2", "rho_a"])
    clean = clean[(clean["ab2"] > 0) & (clean["rho_a"] > 0)]
    clean = clean.sort_values("ab2").reset_index(drop=True)

    if len(clean) < 3:
        raise HTTPException(
            status_code=400,
            detail="VES CSV requires at least 3 valid positive 'ab2' and 'rho_a' measurements for inversion.",
        )

    ab2 = clean["ab2"].to_numpy(dtype=float)
    rho_obs = clean["rho_a"].to_numpy(dtype=float)

    num_layers = 4 if len(clean) >= 6 else 3
    max_h = max(25.0, float(ab2.max()) * 0.45)

    init_h = np.full(num_layers - 1, max_h / num_layers, dtype=float)
    q_splits = np.array_split(rho_obs, num_layers)
    init_rho = np.array([float(np.median(grp)) for grp in q_splits], dtype=float)
    init_rho = np.clip(init_rho, 2.0, 5000.0)

    x0 = np.concatenate([init_h, init_rho])
    lb = np.concatenate([np.full(num_layers - 1, 1.0), np.full(num_layers, 1.0)])
    ub = np.concatenate(
        [np.full(num_layers - 1, max_h), np.full(num_layers, 10000.0)]
    )

    if least_squares is not None:
        def residuals(params: np.ndarray) -> np.ndarray:
            h_vec = params[: num_layers - 1]
            r_vec = params[num_layers - 1 :]
            r_pred = _forward_schlumberger_approx(ab2, h_vec, r_vec)
            return np.log10(np.maximum(r_pred, 1e-3)) - np.log10(rho_obs)

        sol = least_squares(residuals, x0, bounds=(lb, ub), max_nfev=250)
        h_fit = sol.x[: num_layers - 1]
        r_fit = sol.x[num_layers - 1 :]
    else:
        h_fit = init_h
        r_fit = init_rho

    r_pred_final = _forward_schlumberger_approx(ab2, h_fit, r_fit)
    rel_err = np.abs(r_pred_final - rho_obs) / np.maximum(rho_obs, 1e-3)
    rms_pct = round(float(np.sqrt(np.mean(rel_err**2)) * 100.0), 2)

    layers: List[LayerResult] = []
    cum_top = 0.0
    prev_rho: Optional[float] = None
    target_aquifer_depth: Optional[Tuple[float, float]] = None

    for i in range(num_layers):
        rho_val = round(float(r_fit[i]), 1)
        if i < num_layers - 1:
            thick_val = round(float(h_fit[i]), 1)
            bot_val = round(cum_top + thick_val, 1)
        else:
            bot_val = round(max(cum_top + 15.0, float(ab2.max()) * 0.45), 1)
            thick_val = round(bot_val - cum_top, 1)

        interp = interpret_resistivity(rho_val, bot_val)
        if target_aquifer_depth is None and 15.0 <= rho_val <= 120.0 and bot_val > 15.0:
            target_aquifer_depth = (round(cum_top, 1), bot_val)

        anomaly = None
        if prev_rho is not None and prev_rho > 0:
            ratio = rho_val / prev_rho
            if ratio >= 3.0 or ratio <= 0.33:
                anomaly = "Sharp resistivity contrast across boundary"

        layers.append(
            LayerResult(
                layer=i + 1,
                depth_from_m=round(cum_top, 1),
                depth_to_m=bot_val,
                thickness_m=thick_val,
                resistivity_ohm_m=rho_val,
                anomaly_flag=anomaly,
                hydro_interpretation=interp,
            )
        )
        cum_top = bot_val
        prev_rho = rho_val

    return VesInversionSummary(
        stations_count=len(clean),
        ab2_min_m=round(float(ab2.min()), 1),
        ab2_max_m=round(float(ab2.max()), 1),
        rms_error_pct=rms_pct,
        target_aquifer_depth_m=target_aquifer_depth,
        layers=layers,
    )


def fetch_meteorological_rainfall(lat: float, lon: float) -> MeteorologicalRainfallAnalysis:
    sources: List[str] = []
    forecast_params = urllib.parse.urlencode(
        {
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,precipitation",
            "daily": "precipitation_sum,et0_fao_evapotranspiration",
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
        sources.append("Open-Meteo 14d Forecast, 30d Rain & ET0")
        current_temp = forecast_payload.get("current", {}).get("temperature_2m")
        daily_precip = [
            float(x)
            for x in (forecast_payload.get("daily", {}).get("precipitation_sum") or [])
            if x is not None
        ]
        daily_et0 = [
            float(x)
            for x in (
                forecast_payload.get("daily", {}).get("et0_fao_evapotranspiration") or []
            )
            if x is not None
        ]

        if len(daily_precip) > 14:
            recent_30d_vals = daily_precip[:-14]
            forecast_14d_vals = daily_precip[-14:]
        else:
            recent_30d_vals = []
            forecast_14d_vals = daily_precip

        recent_30d_et0_vals = (
            daily_et0[:-14] if len(daily_et0) > 14 else daily_et0[:30]
        )
        recent_30d_et0 = round(sum(recent_30d_et0_vals), 1)

        daily_14d_rounded = [round(max(0.0, v), 1) for v in forecast_14d_vals[:14]]
        while len(daily_14d_rounded) < 14:
            daily_14d_rounded.append(0.0)

        forecast_7d_vals = daily_14d_rounded[:7]
        recent_30d_rain = round(sum(recent_30d_vals), 1)
        net_balance_30d = round(recent_30d_rain - recent_30d_et0, 1)
        forecast_7d_rain = round(sum(forecast_7d_vals), 1)
        forecast_14d_rain = round(sum(daily_14d_rounded), 1)
        wet_days_14d = sum(1 for r in daily_14d_rounded if r >= 1.0)
        max_daily_rain = round(max(daily_14d_rounded), 1) if daily_14d_rounded else 0.0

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

        if forecast_14d_rain >= 60.0 or (wet_days_14d >= 6 and net_balance_30d >= -20.0):
            status = "Active Rainy / Positive Recharge Potential"
            outlook = (
                f"Forecast projects {forecast_7d_rain} mm (7d) and {forecast_14d_rain} mm (14d) across {wet_days_14d} wet days "
                f"(peak {max_daily_rain} mm/day; ~30d rain {recent_30d_rain} mm vs ET0 {recent_30d_et0} mm, "
                f"net 30d balance {net_balance_30d:+.1f} mm; ~90d total {seasonal_3m_rain} mm)."
            )
        elif forecast_14d_rain >= 20.0 or recent_30d_rain >= 50.0:
            status = "Moderate Rainfall / Partial Evapotranspiration Offset"
            outlook = (
                f"Forecast shows {forecast_7d_rain} mm (7d) and {forecast_14d_rain} mm (14d) across {wet_days_14d} wet days "
                f"(~30d rain {recent_30d_rain} mm vs ET0 {recent_30d_et0} mm, net balance {net_balance_30d:+.1f} mm; "
                f"~90d total {seasonal_3m_rain} mm). Deep aquifers are more reliable than shallow perched moisture."
            )
        else:
            status = "Moisture Deficit / Low Recharge Regime"
            outlook = (
                f"Low rainfall regime: {forecast_7d_rain} mm (7d), {forecast_14d_rain} mm (14d) across {wet_days_14d} wet days; "
                f"~30d rain {recent_30d_rain} mm vs ET0 {recent_30d_et0} mm (net balance {net_balance_30d:+.1f} mm; "
                f"~90d total {seasonal_3m_rain} mm). Expect deeper water tables and dry-season drawdown."
            )

        return MeteorologicalRainfallAnalysis(
            current_temp_c=float(current_temp) if current_temp is not None else None,
            forecast_7d_rain_mm=forecast_7d_rain,
            forecast_14d_rain_mm=forecast_14d_rain,
            wet_days_next_14d=wet_days_14d,
            max_daily_rain_mm=max_daily_rain,
            recent_30d_rain_mm=recent_30d_rain,
            recent_30d_et0_mm=recent_30d_et0,
            net_water_balance_30d_mm=net_balance_30d,
            seasonal_3m_rain_mm=seasonal_3m_rain,
            soil_moisture_0_10cm=soil_moisture,
            daily_forecast_14d_mm=daily_14d_rounded,
            water_availability_status=status,
            meteorological_outlook=outlook,
            sources=sources,
        )

    wave = abs(math.sin(lat * 2.1 + lon * 1.4))
    forecast_7d_rain = round(5.0 + 42.0 * wave, 1)
    forecast_14d_rain = round(forecast_7d_rain * 1.85, 1)
    recent_30d_rain = round(18.0 + 95.0 * abs(math.cos(lat * 1.7 - lon * 2.3)), 1)
    recent_30d_et0 = round(105.0 + 35.0 * abs(math.sin(lat * 1.1)), 1)
    net_balance_30d = round(recent_30d_rain - recent_30d_et0, 1)
    seasonal_3m_rain = round(recent_30d_rain * 2.8, 1)
    offline_daily = [
        round(
            max(0.0, (forecast_14d_rain / 14.0) * (0.4 + 1.2 * abs(math.sin(lat + i * 0.7)))),
            1,
        )
        for i in range(14)
    ]
    wet_days_14d = sum(1 for r in offline_daily if r >= 1.0)
    max_daily_rain = round(max(offline_daily), 1)

    return MeteorologicalRainfallAnalysis(
        current_temp_c=round(25.5 - abs(lat) * 0.5, 1),
        forecast_7d_rain_mm=forecast_7d_rain,
        forecast_14d_rain_mm=forecast_14d_rain,
        wet_days_next_14d=wet_days_14d,
        max_daily_rain_mm=max_daily_rain,
        recent_30d_rain_mm=recent_30d_rain,
        recent_30d_et0_mm=recent_30d_et0,
        net_water_balance_30d_mm=net_balance_30d,
        seasonal_3m_rain_mm=seasonal_3m_rain,
        soil_moisture_0_10cm=round(0.16 + 0.22 * wave, 3),
        daily_forecast_14d_mm=offline_daily,
        water_availability_status="Meteorological Fallback Estimate (Offline Mode)",
        meteorological_outlook=(
            f"Offline meteorological approximation: ~{forecast_7d_rain} mm (7d), ~{forecast_14d_rain} mm (14d), "
            f"~30d rain {recent_30d_rain} mm vs ET0 {recent_30d_et0} mm (net {net_balance_30d:+.1f} mm), ~90d {seasonal_3m_rain} mm."
        ),
        sources=["Offline meteorological coordinate model"],
    )


def build_soil_and_digging_assessment(
    lat: float,
    lon: float,
    slope_deg: float,
    fault_dist_m: Optional[float],
    est_swl_m: float,
    depth_range_m: Tuple[int, int],
    meteo_ctx: MeteorologicalRainfallAnalysis,
    ves_summary: Optional[VesInversionSummary],
    wb_ctx: WaterBodyAssessment,
) -> SoilAndDiggingAssessment:
    if wb_ctx.is_open_water:
        return SoilAndDiggingAssessment(
            dominant_soil_type=f"Submerged Bed / Sediments under {wb_ctx.water_body_name}",
            soil_drainage_and_workability=(
                f"Coordinate sits in {wb_ctx.water_body_type.lower()} ({wb_ctx.water_body_name}); "
                f"estimated water depth is ~{wb_ctx.water_column_depth_m or 'N/A'} m above the bed."
            ),
            manual_digging_feasible=False,
            manual_digging_feasibility_label="Not Applicable (Open Water Body)",
            manual_digging_notes=(
                "Manual ground digging does not apply inside a lake or ocean. For water access, use onshore/shoreline intake "
                "or site a well/borehole on dry land."
            ),
            rock_hindrance_risk="Submerged Bed / Marine or Lacustrine Floor",
            expected_rock_and_boulder_notes=(
                "Lakebeds and seabeds may contain soft silt/mud over sand, gravel, or rock outcrops, "
                "requiring hydrographic/bathymetric or specialized marine/barged equipment rather than land rigs."
            ),
            recommended_drilling_methods=[
                "Not a standard land borehole site (use onshore well / surface intake)",
                "Bathymetric / Bed-Sampling Survey (if bed sediment study is needed)",
            ],
            drilling_method_rationale=(
                "Land drilling rigs operate on stable ground, not inside open lakes or seas."
            ),
        )

    shallow_rho: Optional[float] = None
    if ves_summary and ves_summary.layers:
        shallow_rho = ves_summary.layers[0].resistivity_ohm_m

    near_water = wb_ctx.water_body_type == "Near Water Body"
    if near_water:
        soil_type = "Alluvial / Lacustrine-Riparian Sand, Silt & Clayey Loam"
    elif shallow_rho is not None:
        if shallow_rho < 18.0:
            soil_type = "Expansive / Alluvial Clay-Silt Overburden"
        elif shallow_rho > 140.0:
            soil_type = "Sandy / Gravelly / Lateritic Crust"
        else:
            soil_type = "Reddish-Brown Lateritic Loam & Weathered Saprolite"
    else:
        soil_idx = int(abs(math.sin(lat * 3.1 + lon * 1.9)) * 4) % 4
        soil_options = [
            "Reddish-Brown Lateritic Loam & Weathered Saprolite",
            "Clay-Loam / Alluvial Fine Sediments",
            "Sandy-Gravel / Colluvial Overburden",
            "Volcanic / Weathered Tuffaceous Regolith",
        ]
        soil_type = soil_options[soil_idx]

    moisture = meteo_ctx.soil_moisture_0_10cm
    if near_water:
        drainage_note = (
            f"Near {wb_ctx.water_body_name}: shallow soil is often damp/saturated with high water inflow and wall-slumping risk during excavation."
        )
    elif moisture is not None and moisture >= 0.32:
        drainage_note = (
            f"High near-surface moisture ({moisture:.3f} m³/m³); expect sticky/heavy digging and higher pit-wall slumping risk."
        )
    elif slope_deg >= 8.0:
        drainage_note = (
            f"Sloping terrain ({slope_deg}°) favors faster runoff and thinner topsoil; expect earlier transition into stony/weathered horizons."
        )
    else:
        drainage_note = (
            f"Moderate terrain slope ({slope_deg}°) with workable topsoil/regolith; still verify perched vs. main water table."
        )

    manual_feasible = (est_swl_m <= 14.0 and slope_deg <= 10.0) or (
        near_water and est_swl_m <= 12.0 and slope_deg <= 8.0
    )
    if manual_feasible:
        manual_label = (
            "Potentially Feasible — Easier Shallow Digging Near Water"
            if near_water
            else "Potentially Feasible (Shallow Water Table)"
        )
        manual_notes = (
            f"Estimated water level (~{est_swl_m} m below ground) is relatively shallow, so hand-digging or a hand/motorized auger "
            "can be easier in soft topsoil/alluvium if no hard rock ledge stops progress. Use caisson/shoring rings to prevent "
            "collapse and protect the well from surface runoff or nearby water contamination."
        )
    else:
        manual_label = "Not Recommended / High Risk (Deep Water or Hard Strata)"
        manual_notes = (
            f"Estimated static water level (~{est_swl_m} m) and target borehole depth ({depth_range_m[0]}–{depth_range_m[1]} m) "
            "are beyond safe, practical manual digging limits. Manual pits risk cave-ins, slow progress in hard rock, "
            "and seasonal drying."
        )

    near_fault = fault_dist_m is not None and fault_dist_m <= 1500.0
    if near_water and slope_deg < 6.0:
        rock_risk = "Lower Shallow Rock Risk (Alluvial/Sedimentary Likely; Deeper Rock Possible)"
        rock_notes = (
            "Proximity to surface water/basin deposits often means thicker unconsolidated sand, silt, or clay near the top, "
            "making initial digging easier—though cobbles, gravel lenses, or deeper bedrock can still occur."
        )
    elif slope_deg >= 10.0 or (shallow_rho is not None and shallow_rho > 160.0):
        rock_risk = "High Underground Rock / Hardpan Hindrance"
        rock_notes = (
            "Expect corestones, boulders, calcrete/laterite hardpan, or shallow fractured/competent rock layers that can stall "
            "spades, hand augers, or low-torque rigs."
        )
    elif near_fault or slope_deg >= 5.0:
        rock_risk = "Moderate Underground Rock / Boulder Hindrance"
        rock_notes = (
            "Interbedded weathered rock, sub-angular boulders, or fractured bedrock lenses are likely at depth; "
            "a hand-dug pit or auger may hit refusal before reaching the primary aquifer."
        )
    else:
        rock_risk = "Low-to-Moderate Shallow Rock (Deeper Rock Likely)"
        rock_notes = (
            "Top few meters are more likely to be unconsolidated soil or weathered regolith, but hard bedrock or compact "
            "formation is still expected at deeper borehole intervals."
        )

    if near_water and depth_range_m[1] <= 50:
        methods = [
            "Rotary Mud / Direct Circulation Drilling (with casing)",
            "Cable-Tool / Percussion Rig",
            "Hand / Mechanical Auger or Jetting (shallow soft sediments only)",
        ]
        rationale = (
            "Near-surface water and softer alluvial/sedimentary strata favor cased mud-rotary or cable-tool drilling "
            "to prevent borehole collapse and control water inflow."
        )
    elif near_fault or depth_range_m[1] >= 100:
        methods = [
            "Down-The-Hole (DTH) Air Percussion + Rotary",
            "Dual Rotary / Mud-Rotary (for overburden & casing)",
            "Cable-Tool / Percussion (backup for fractured/bouldery rock)",
        ]
        rationale = (
            f"Target depth ({depth_range_m[0]}–{depth_range_m[1]} m) and geological setting favor DTH air hammer drilling "
            "for fast penetration through hard/fractured rock, paired with casing through caving overburden."
        )
    else:
        methods = [
            "Rotary Mud / Air-Flush Drilling",
            "Down-The-Hole (DTH) Hammer (if hard rock/boulders appear)",
            "Cable-Tool / Percussion Rig",
        ]
        rationale = (
            f"Mid-range drilling depth ({depth_range_m[0]}–{depth_range_m[1]} m) is well suited to rotary drilling "
            "(mud in loose/caving zones, air/DTH in consolidated or fractured rock)."
        )

    return SoilAndDiggingAssessment(
        dominant_soil_type=soil_type,
        soil_drainage_and_workability=drainage_note,
        manual_digging_feasible=manual_feasible,
        manual_digging_feasibility_label=manual_label,
        manual_digging_notes=manual_notes,
        rock_hindrance_risk=rock_risk,
        expected_rock_and_boulder_notes=rock_notes,
        recommended_drilling_methods=methods,
        drilling_method_rationale=rationale,
    )


def build_earth_layout_to_core(
    depth_range_m: Tuple[int, int],
    est_swl_m: float,
    soil_type: str,
    wb_ctx: WaterBodyAssessment,
) -> List[EarthLayerProfileItem]:
    if wb_ctx.is_open_water:
        w_depth = wb_ctx.water_column_depth_m or 30.0
        first_layer = EarthLayerProfileItem(
            zone_name=f"1. Open Water Column ({wb_ctx.water_body_name})",
            depth_span_label=f"0 m surface to ~{w_depth} m bed",
            composition=f"Surface water body ({wb_ctx.water_body_type}) overlying bottom lakebed/seabed mud, sand, or rock.",
            physical_state="Liquid water column above bed",
            relevance_to_project="Site is on water, not dry land—land borehole drilling and manual ground digging do not apply here.",
        )
    else:
        first_layer = EarthLayerProfileItem(
            zone_name="1. Topsoil & Vadose (Unsaturated) Zone",
            depth_span_label=f"0 m to ~{max(2.0, round(est_swl_m, 1))} m below ground",
            composition=f"{soil_type}; air- and water-filled pore spaces above the water table.",
            physical_state="Solid soil / weathered regolith with variable moisture",
            relevance_to_project="Surface recharge intake, root zone, and manual/auger starting horizon.",
        )

    return [
        first_layer,
        EarthLayerProfileItem(
            zone_name="2. Saturated Aquifer & Fractured/Weathered Zone",
            depth_span_label=f"~{max(2, int(round(est_swl_m)))} m to {depth_range_m[1]} m",
            composition="Water-saturated fractures, weathered rock, sand/gravel lenses, or sedimentary strata.",
            physical_state="Fluid-filled porous/fractured rock",
            relevance_to_project="Primary groundwater target zone on land for well/borehole screen placement.",
        ),
        EarthLayerProfileItem(
            zone_name="3. Continental Crust & Lithosphere",
            depth_span_label="0 km to ~30–100 km (varies by crust type)",
            composition="Granitic/metamorphic upper crust, mafic lower crust, and rigid uppermost mantle lid.",
            physical_state="Rigid brittle-to-ductile rock",
            relevance_to_project="Hosts all water wells and boreholes; tectonic plates move over the asthenosphere below.",
        ),
        EarthLayerProfileItem(
            zone_name="4. Mantle (Asthenosphere & Lower Mantle)",
            depth_span_label="~100 km to ~2,890 km",
            composition="Silicate minerals rich in magnesium and iron (olivine, pyroxene, garnet, bridgmanite).",
            physical_state="Slowly convecting solid rock (plastic over geological time)",
            relevance_to_project="Drives mantle convection, volcanism, and rifting—far deeper than any water borehole.",
        ),
        EarthLayerProfileItem(
            zone_name="5. Outer Core",
            depth_span_label="~2,890 km to ~5,150 km",
            composition="Molten iron and nickel alloy with lighter elements (sulfur, oxygen, silicon).",
            physical_state="Liquid metal",
            relevance_to_project="Convecting liquid metal generates Earth's geomagnetic field (geodynamo).",
        ),
        EarthLayerProfileItem(
            zone_name="6. Inner Core",
            depth_span_label="~5,150 km to ~6,371 km (Earth's center)",
            composition="Predominantly crystalline iron-nickel alloy under extreme pressure.",
            physical_state="Solid metal (despite ~5,000+ °C temperatures, due to high pressure)",
            relevance_to_project="Deepest structural layer at the center of the planet.",
        ),
    ]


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
        "depth_estimation_method": "Fallback spatial estimate (no local PostGIS borehole logs matched)",
        "approximation_method": "Coordinate spatial fallback (seed PostGIS boreholes for local data)",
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
                        "depth_estimation_method": f"Median depth of {int(bh_row[0])} boreholes within {int(radius_m)} m + slope/balance/VES offset",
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
                        "depth_estimation_method": "Inverse-distance weighted depth from 5 nearest PostGIS boreholes + slope/balance/VES offset",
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
    ves_summary: Optional[VesInversionSummary],
    wb_ctx: WaterBodyAssessment,
) -> dict:
    if wb_ctx.is_open_water:
        bed_depth = int(round(wb_ctx.water_column_depth_m or 35.0))
        soil_digging = build_soil_and_digging_assessment(
            lat, lon, slope_deg, pg_data["nearest_fault_m"], 0.0,
            (max(5, bed_depth - 5), max(15, bed_depth + 10)), meteo_ctx, ves_summary, wb_ctx
        )
        earth_layout = build_earth_layout_to_core(
            (max(5, bed_depth - 5), max(15, bed_depth + 10)), 0.0, soil_digging.dominant_soil_type, wb_ctx
        )
        return {
            "hit_probability_pct": 100.0,
            "estimated_depth_range_m": (max(5, bed_depth - 5), max(15, bed_depth + 10)),
            "estimated_static_water_level_m": 0.0,
            "estimated_yield_m3_hr_range": (0.0, 0.0),
            "recommended_screen_interval_m": (0, 0),
            "estimated_drilling_cost_kes": (0, 0),
            "water_quality_alerts": [
                f"Open Water Body Detected ({wb_ctx.water_body_name} — {wb_ctx.water_body_type}): "
                "Do not drill a land borehole or dig a ground pit here. Treat water quality as surface lake/marine water "
                "(test salinity/conductivity, turbidity, algae/coliforms, and treatment needs)."
            ],
            "soil_and_digging": soil_digging,
            "earth_layout_to_core": earth_layout,
            "prediction_engine": "Water-Body & Bathymetry Detector (Non-Land Site)",
        }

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
        engine = f"Verified-data Random Forest ({os.path.basename(MODEL_PATH)}) + Water-Body, VES & Water Balance"
    else:
        base_prob = pg_data["neighbor_success_rate"] * 100.0
        if wb_ctx.water_body_type == "Near Water Body":
            base_prob += 6.0
        if slope_deg > 12.0:
            base_prob -= min(15.0, (slope_deg - 12.0) * 0.8)
        elif slope_deg < 5.0:
            base_prob += 4.0

        fault_dist = pg_data["nearest_fault_m"]
        if fault_dist is not None and fault_dist <= 1500.0:
            base_prob += 5.0

        if meteo_ctx.net_water_balance_30d_mm >= 10.0:
            base_prob += 3.0
        elif meteo_ctx.net_water_balance_30d_mm < -80.0:
            base_prob -= 4.0

        if ves_summary and ves_summary.target_aquifer_depth_m is not None:
            base_prob += 4.0

        prob_pct = round(min(95.0, max(18.0, base_prob)), 1)
        engine = "Unvalidated heuristic estimate (not a calibrated probability)"

    base_depth = float(pg_data["neighbor_median_depth_m"])
    if wb_ctx.water_body_type == "Near Water Body" and not pg_data["used_boreholes"]:
        base_depth = min(base_depth, 65.0)
    if ves_summary and ves_summary.target_aquifer_depth_m is not None:
        _, aq_bot = ves_summary.target_aquifer_depth_m
        base_depth = 0.65 * base_depth + 0.35 * max(40.0, aq_bot + 15.0)

    slope_adj = max(-10.0, min(25.0, (slope_deg - 4.0) * 1.4))
    deficit_adj = 15.0 if meteo_ctx.net_water_balance_30d_mm < -60.0 else 0.0
    use_adj = 25.0 if intended_use in ("irrigation", "commercial") else 10.0

    center_depth = base_depth + slope_adj + deficit_adj
    depth_min = max(25 if wb_ctx.water_body_type == "Near Water Body" else 45, int(round(center_depth - 18)))
    depth_max = max(depth_min + 15, int(round(center_depth + 15 + use_adj)))

    if wb_ctx.water_body_type == "Near Water Body":
        swl_ratio = 0.14 if meteo_ctx.net_water_balance_30d_mm >= -60.0 else 0.22
        est_swl = round(max(2.5, min(14.0, ((depth_min + depth_max) / 2.0) * swl_ratio)), 1)
    else:
        swl_ratio = 0.48 if meteo_ctx.net_water_balance_30d_mm < -60.0 else 0.37
        est_swl = round(max(12.0, ((depth_min + depth_max) / 2.0) * swl_ratio), 1)

    yield_base = 1.2 + (prob_pct / 100.0) * 6.5
    if wb_ctx.water_body_type == "Near Water Body":
        yield_base *= 1.15
    if pg_data["nearest_fault_m"] is not None and pg_data["nearest_fault_m"] <= 1500.0:
        yield_base *= 1.2
    if meteo_ctx.net_water_balance_30d_mm < -80.0:
        yield_base *= 0.8
    yield_low = round(max(0.5, yield_base * 0.75), 1)
    yield_high = round(max(yield_low + 0.5, yield_base * 1.3), 1)

    screen_start = int(max(est_swl + 8.0, depth_min * 0.5))
    screen_end = int(max(screen_start + 10, depth_max - 8))

    rate_min = 7500 if intended_use == "domestic" else 8200
    rate_max = 9500 if intended_use == "domestic" else 10500
    cost_min = depth_min * rate_min
    cost_max = depth_max * rate_max

    soil_digging = build_soil_and_digging_assessment(
        lat=lat,
        lon=lon,
        slope_deg=slope_deg,
        fault_dist_m=pg_data["nearest_fault_m"],
        est_swl_m=est_swl,
        depth_range_m=(depth_min, depth_max),
        meteo_ctx=meteo_ctx,
        ves_summary=ves_summary,
        wb_ctx=wb_ctx,
    )
    earth_layout = build_earth_layout_to_core(
        depth_range_m=(depth_min, depth_max),
        est_swl_m=est_swl,
        soil_type=soil_digging.dominant_soil_type,
        wb_ctx=wb_ctx,
    )

    alerts: List[str] = []
    if wb_ctx.water_body_type == "Near Water Body":
        alerts.append(
            f"Near Water Body ({wb_ctx.water_body_name}, ~{wb_ctx.nearest_water_body_m} m): "
            "Shallow groundwater may be more accessible, but keep wells/pits safely set back and test for microbial/chemical seepage."
        )

    if pg_data["high_fluoride_neighbor_pct"] >= 30.0:
        alerts.append(
            f"Elevated Fluoride Risk ({pg_data['high_fluoride_neighbor_pct']}% weighted local logs): "
            "Budget for laboratory fluoride analysis and defluoridation/blending before drinking use."
        )
    else:
        alerts.append(
            "Verify potability (fluoride, electrical conductivity/salinity, and coliforms) via accredited lab testing."
        )

    if not soil_digging.manual_digging_feasible:
        alerts.append(
            f"Manual Digging Warning: {soil_digging.manual_digging_feasibility_label} — "
            f"{soil_digging.rock_hindrance_risk}."
        )

    if meteo_ctx.net_water_balance_30d_mm < -60.0:
        alerts.append(
            f"30-day moisture deficit ({meteo_ctx.net_water_balance_30d_mm:+.1f} mm rain minus ET0): "
            "Expect deeper static water levels and design pump intake below dry-season drawdown."
        )

    if ves_summary and ves_summary.rms_error_pct > 18.0:
        alerts.append(
            f"VES inversion RMS fit error is {ves_summary.rms_error_pct}%: "
            "Verify electrode spacing and contact resistance before locking borehole depth."
        )

    if intended_use == "irrigation":
        alerts.append(
            "Irrigation demand requires a step-drawdown and constant-rate pumping test to verify sustained yield."
        )

    return {
        "hit_probability_pct": prob_pct,
        "estimated_depth_range_m": (depth_min, depth_max),
        "estimated_static_water_level_m": est_swl,
        "estimated_yield_m3_hr_range": (yield_low, yield_high),
        "recommended_screen_interval_m": (screen_start, screen_end),
        "estimated_drilling_cost_kes": (cost_min, cost_max),
        "water_quality_alerts": alerts,
        "soil_and_digging": soil_digging,
        "earth_layout_to_core": earth_layout,
        "prediction_engine": engine,
    }


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "scipy_inversion_enabled": least_squares is not None,
        "ml_model_loaded": _MODEL_ARTIFACT is not None,
        "dem_available": bool(DEM_PATH and os.path.exists(DEM_PATH)),
    }


@app.post("/analyze-site", response_model=SiteAnalysisResponse)
async def analyze_site(
    latitude: float = Form(...),
    longitude: float = Form(...),
    intended_use: str = Form("domestic"),
    ves_csv: Optional[UploadFile] = File(None),
):
    if not (-90.0 <= latitude <= 90.0 and -180.0 <= longitude <= 180.0):
        raise HTTPException(
            status_code=400,
            detail="Latitude must be between -90 and 90, and longitude between -180 and 180.",
        )

    ves_summary: Optional[VesInversionSummary] = None
    ves_layers: Optional[List[LayerResult]] = None
    if ves_csv is not None:
        raw_bytes = await ves_csv.read()
        if raw_bytes.strip():
            df = pd.read_csv(io.BytesIO(raw_bytes))
            ves_summary = invert_ves_sounding(df)
            ves_layers = ves_summary.layers

    wb_ctx = detect_water_body(latitude, longitude)
    slope_deg, used_dem = extract_slope_deg(latitude, longitude, DEM_PATH)
    pg_data = extract_postgis_features(latitude, longitude, SEARCH_RADIUS_M)
    meteo_ctx = fetch_meteorological_rainfall(latitude, longitude)
    prediction = predict_feasibility(
        latitude, longitude, slope_deg, pg_data, meteo_ctx, intended_use, ves_summary, wb_ctx
    )
    parcel_1cm2 = build_parcel_1cm2_resolution(
        lat=latitude,
        lon=longitude,
        est_swl_m=prediction["estimated_static_water_level_m"],
        depth_range_m=prediction["estimated_depth_range_m"],
        wb_ctx=wb_ctx,
        used_dem=used_dem,
        used_boreholes=pg_data["used_boreholes"],
        has_ves=ves_summary is not None,
    )

    sources = list(wb_ctx.sources) + list(meteo_ctx.sources)
    if used_dem:
        sources.append(f"DEM ({os.path.basename(DEM_PATH)})")
    else:
        sources.append("Terrain slope model (no GeoTIFF)")

    if pg_data["used_faults"]:
        sources.append("PostGIS fault_lines")
    if pg_data["used_boreholes"]:
        sources.append("PostGIS boreholes")
    if not pg_data["used_faults"] and not pg_data["used_boreholes"]:
        sources.append("Fallback spatial depth/probability estimate")
    if ves_summary is not None:
        sources.append("1D VES Resistivity Inversion")

    spatial_ctx = SpatialContext(
        slope_deg=slope_deg,
        nearest_fault_m=pg_data["nearest_fault_m"],
        neighbor_count=pg_data["neighbor_count"],
        neighbor_success_rate_pct=round(pg_data["neighbor_success_rate"] * 100.0, 1),
        neighbor_median_depth_m=round(pg_data["neighbor_median_depth_m"], 1),
        estimated_static_water_level_m=prediction["estimated_static_water_level_m"],
        estimated_yield_m3_hr_range=prediction["estimated_yield_m3_hr_range"],
        recommended_screen_interval_m=prediction["recommended_screen_interval_m"],
        high_fluoride_neighbor_pct=pg_data["high_fluoride_neighbor_pct"],
        depth_estimation_method=pg_data["depth_estimation_method"],
        approximation_method=pg_data["approximation_method"],
        prediction_engine=prediction["prediction_engine"],
        data_sources_used=sources,
    )

    if wb_ctx.is_open_water:
        next_step = (
            f"This point is inside {wb_ctx.water_body_name} ({wb_ctx.water_body_type}). "
            "Select a dry onshore/land coordinate for borehole siting or evaluate surface intake & treatment options."
        )
    elif ves_summary:
        next_step = (
            "Cross-check the inverted target aquifer depth, water-body proximity, rock/digging constraints, and recommended rig before permitting."
        )
    else:
        next_step = (
            "Upload a VES sounding CSV (ab2, rho_a) or verify local water-table depth and lithology before starting excavation or drilling."
        )

    return SiteAnalysisResponse(
        core_purpose=(
            "Realistic water-body & marine/lake detection, water-level & depth assessment, "
            "soil & manual-digging/rock evaluation, drilling method guidance, 30d rain-vs-ET0 balance, "
            "14d rainfall forecast, earth profile to the core, and 1D VES inversion."
        ),
        latitude=latitude,
        longitude=longitude,
        intended_use=intended_use,
        parcel_1cm2=parcel_1cm2,
        hit_probability_pct=prediction["hit_probability_pct"],
        estimated_depth_range_m=prediction["estimated_depth_range_m"],
        estimated_static_water_level_m=prediction["estimated_static_water_level_m"],
        estimated_drilling_cost_kes=prediction["estimated_drilling_cost_kes"],
        water_quality_alerts=prediction["water_quality_alerts"],
        water_body=wb_ctx,
        meteorology_rainfall=meteo_ctx,
        soil_and_digging=prediction["soil_and_digging"],
        earth_layout_to_core=prediction["earth_layout_to_core"],
        spatial_context=spatial_ctx,
        ves_layers=ves_layers,
        ves_inversion=ves_summary,
        recommended_next_step=next_step,
    )


@app.get("/public-settings")
def get_public_settings():
    with get_sqlite_conn() as conn:
        rows = conn.execute("SELECT key, value FROM platform_settings;").fetchall()
        return {row["key"]: row["value"] for row in rows}


FRONTEND_DIST_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")
)

if os.path.isdir(FRONTEND_DIST_DIR):
    assets_dir = os.path.join(FRONTEND_DIST_DIR, "assets")
    images_dir = os.path.join(FRONTEND_DIST_DIR, "images")
    if os.path.isdir(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="spa-assets")
    if os.path.isdir(images_dir):
        app.mount("/images", StaticFiles(directory=images_dir), name="spa-images")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        candidate = os.path.join(FRONTEND_DIST_DIR, full_path)
        if full_path and os.path.isfile(candidate):
            return FileResponse(candidate)
        index_html = os.path.join(FRONTEND_DIST_DIR, "index.html")
        if os.path.isfile(index_html):
            return FileResponse(index_html)
        raise HTTPException(status_code=404, detail="Frontend build not found.")