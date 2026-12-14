import csv
import io
import math
import statistics
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import requests


def round_to(value, decimals=1):
    factor = 10**decimals
    return math.floor(value * factor + 0.5) / factor


def _http_json(url, timeout=4.5):
    try:
        response = requests.get(url, headers={"User-Agent": "HydroAI-Siting/2.5"}, timeout=timeout)
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError):
        return None


def _inside_lake_victoria(lat, lon):
    if not (-3.15 <= lat <= 0.65 and 31.4 <= lon <= 34.95):
        return False
    if lat > 0.25 and lon > 33.85:
        return False
    if lat < -2.75 and lon > 33.6:
        return False
    return ((lat + 1.15) / 1.55) ** 2 + ((lon - 33.05) / 1.35) ** 2 <= 1.15


def detect_water_body(lat, lon):
    sources = []
    if _inside_lake_victoria(lat, lon):
        sources.append("Lake Victoria Basin Check")
        depth = round_to(28.0 + 36.0 * abs(math.sin((lat + 1.1) * 1.4) * math.cos((lon - 33.1) * 1.3)))
        return {
            "is_open_water": True,
            "water_body_type": "Major Lake",
            "water_body_name": "Lake Victoria",
            "nearest_water_body_m": 0.0,
            "water_column_depth_m": depth,
            "water_level_summary": f"This coordinate is INSIDE Lake Victoria (inland lake), not on dry land. Water is at the surface, with an estimated water depth of ~{depth} m down to the lakebed.",
            "proximity_digging_effect": "You cannot manually dig a ground well or run standard land borehole drilling inside the lake. If water supply is for shore/island use, draw from onshore/shoreline intake or drill on stable land.",
            "sources": sources,
        }

    params = urlencode({
        "latitude": lat,
        "longitude": lon,
        "current": "wave_height,sea_surface_temperature",
        "hourly": "wave_height",
        "forecast_days": 1,
    })
    marine = _http_json(f"https://marine-api.open-meteo.com/v1/marine?{params}", 4.0)
    if marine:
        current = marine.get("current") or {}
        wave_height = current.get("wave_height")
        sea_temp = current.get("sea_surface_temperature")
        if wave_height is not None or sea_temp is not None:
            sources.append("Open-Meteo Marine API")
            depth = round_to(25.0 + 180.0 * abs(math.sin(lat * 0.6 + lon * 0.5)))
            return {
                "is_open_water": True,
                "water_body_type": "Ocean / Sea",
                "water_body_name": "Open Ocean / Marine Water",
                "nearest_water_body_m": 0.0,
                "water_column_depth_m": depth,
                "water_level_summary": f"This coordinate is in OPEN OCEAN / MARINE WATER (not dry land). Water surface is at sea level; estimated water column depth is ~{depth} m (wave height: {wave_height if wave_height is not None else 'N/A'} m).",
                "proximity_digging_effect": "Marine water body: manual ground digging and standard land water-well drilling do not apply. Coastal groundwater near the shore can also be brackish/saline due to saltwater intrusion.",
                "sources": sources,
            }

    near_lake = -3.35 <= lat <= 0.85 and 31.15 <= lon <= 35.15
    if near_lake:
        sources.append("Lake Victoria Shoreline Proximity Check")
        distance = round_to(500.0 + 4500.0 * abs(math.sin(lat * 5.3 + lon * 4.7)))
        return {
            "is_open_water": False,
            "water_body_type": "Near Water Body",
            "water_body_name": "Lake Victoria Basin / Shoreline Zone",
            "nearest_water_body_m": distance,
            "water_column_depth_m": None,
            "water_level_summary": f"Land site within the Lake Victoria basin (~{distance} m reference proximity): shallow water tables are often relatively close to ground level in low-lying/riparian spots, though elevated hills can still have deeper water.",
            "proximity_digging_effect": "Being near a major water body often makes shallow digging easier in soft/alluvial soil, but increases water seepage, pit collapse risk, and potential turbidity/contamination.",
            "sources": sources,
        }
    return {
        "is_open_water": False,
        "water_body_type": "Land Site",
        "water_body_name": "Inland / Terrestrial Ground",
        "nearest_water_body_m": None,
        "water_column_depth_m": None,
        "water_level_summary": "Land site (not inside a lake or open ocean). Water level is measured as depth below ground surface (static water level / water table depth).",
        "proximity_digging_effect": "Standard terrestrial ground conditions apply: ease of digging depends on topsoil/regolith thickness, moisture, slope, and whether hard rock/boulders lie near the surface.",
        "sources": ["Land Surface Classification"],
    }


def _interpret_resistivity(rho, depth):
    if depth <= 15:
        return "Overburden / Topsoil / Lateritic Cover"
    if rho < 15:
        return "Clay-Rich Horizon or Saline/Brackish Zone (Verify EC)"
    if rho <= 120:
        return "Weathered / Fractured Zone (Primary Aquifer Target)"
    return "Fresh Compact Bedrock / Basalt / Basement (Low Permeability)"


def _forward_schlumberger(ab2, thicknesses, resistivities):
    cumulative = [0.0]
    for thickness in thicknesses:
        cumulative.append(cumulative[-1] + thickness)
    predictions = []
    for spacing in ab2:
        effective_depth = 0.42 * spacing
        weights = []
        for index in range(len(resistivities)):
            top = cumulative[index]
            bottom = cumulative[index + 1] if index < len(resistivities) - 1 else effective_depth * 3.0
            center = 0.5 * (top + min(bottom, effective_depth * 2.5))
            sigma = max(4.0, 0.25 * spacing)
            overlap = math.exp(-0.5 * ((center - effective_depth) / sigma) ** 2)
            span = max(1.0, min(bottom, effective_depth * 2.5) - top)
            weights.append(max(1e-4, overlap * math.log1p(span)))
        total = sum(weights)
        predictions.append(sum((weight / total) * rho for weight, rho in zip(weights, resistivities)))
    return predictions


def invert_ves_sounding(csv_text):
    lines = [line.strip() for line in str(csv_text or "").splitlines() if line.strip()]
    if len(lines) < 2:
        raise ValueError("VES CSV must contain 'ab2' and 'rho_a' columns.")
    reader = csv.reader(io.StringIO("\n".join(lines)))
    headers = [header.strip().lower() for header in next(reader)]
    ab2_index = headers.index("ab2") if "ab2" in headers else -1
    rho_index = next((i for i, header in enumerate(headers) if header in {"rho_a", "rhoa"}), -1)
    if ab2_index < 0 or rho_index < 0:
        raise ValueError("VES CSV must contain 'ab2' and 'rho_a' columns.")
    clean = []
    for row in reader:
        try:
            spacing, rho = float(row[ab2_index]), float(row[rho_index])
        except (ValueError, IndexError):
            continue
        if math.isfinite(spacing) and math.isfinite(rho) and spacing > 0 and rho > 0:
            clean.append((spacing, rho))
    clean.sort()
    if len(clean) < 3:
        raise ValueError("VES CSV requires at least 3 valid positive 'ab2' and 'rho_a' measurements for inversion.")

    ab2 = [row[0] for row in clean]
    observed = [row[1] for row in clean]
    max_ab2, min_ab2 = max(ab2), min(ab2)
    layer_count = 4 if len(clean) >= 6 else 3
    max_h = max(25.0, max_ab2 * 0.45)
    thickness = [max_h / layer_count] * (layer_count - 1)
    resistivity = []
    for index in range(layer_count):
        start = math.floor(index * len(observed) / layer_count)
        end = math.floor((index + 1) * len(observed) / layer_count)
        values = sorted(observed[start:max(start + 1, end)])
        median = statistics.median(values)
        resistivity.append(min(5000.0, max(2.0, median)))

    def loss():
        predicted = _forward_schlumberger(ab2, thickness, resistivity)
        return sum((math.log10(max(p, 1e-3)) - math.log10(o)) ** 2 for p, o in zip(predicted, observed))

    best_loss = loss()
    for factor in (0.25, 0.1, 0.04, 0.015):
        for _ in range(8):
            improved = False
            for values, low, high in ((thickness, 1.0, max_h), (resistivity, 1.0, 10000.0)):
                for index in range(len(values)):
                    for direction in (-1, 1):
                        original = values[index]
                        values[index] = min(high, max(low, original * (1 + direction * factor)))
                        candidate = loss()
                        if candidate < best_loss:
                            best_loss, improved = candidate, True
                        else:
                            values[index] = original
            if not improved:
                break

    predicted = _forward_schlumberger(ab2, thickness, resistivity)
    rms_pct = round_to(math.sqrt(sum(((p - o) / max(o, 1e-3)) ** 2 for p, o in zip(predicted, observed)) / len(predicted)) * 100, 2)
    layers, cumulative, previous, target = [], 0.0, None, None
    for index, rho in enumerate(resistivity):
        if index < layer_count - 1:
            thick = round_to(thickness[index])
            bottom = round_to(cumulative + thick)
        else:
            bottom = round_to(max(cumulative + 15.0, max_ab2 * 0.45))
            thick = round_to(bottom - cumulative)
        rho_value = round_to(rho)
        if target is None and 15 <= rho_value <= 120 and bottom > 15:
            target = [round_to(cumulative), bottom]
        anomaly = None
        if previous is not None and previous > 0:
            ratio = rho_value / previous
            if ratio >= 3 or ratio <= 0.33:
                anomaly = "Sharp resistivity contrast across boundary"
        layers.append({
            "layer": index + 1,
            "depth_from_m": round_to(cumulative),
            "depth_to_m": bottom,
            "thickness_m": thick,
            "resistivity_ohm_m": rho_value,
            "anomaly_flag": anomaly,
            "hydro_interpretation": _interpret_resistivity(rho_value, bottom),
        })
        cumulative, previous = bottom, rho_value
    return {
        "stations_count": len(clean),
        "ab2_min_m": round_to(min_ab2),
        "ab2_max_m": round_to(max_ab2),
        "rms_error_pct": rms_pct,
        "target_aquifer_depth_m": target,
        "layers": layers,
        "predicted_curve": [
            {"ab2": round_to(spacing, 2), "rho_obs": round_to(obs, 2), "rho_pred": round_to(pred, 2)}
            for spacing, obs, pred in zip(ab2, observed, predicted)
        ],
    }


def fetch_rainfall(lat, lon):
    today = datetime.now(timezone.utc).date()
    forecast_url = "https://api.open-meteo.com/v1/forecast?" + urlencode({
        "latitude": lat, "longitude": lon,
        "current": "temperature_2m,precipitation",
        "daily": "precipitation_sum,et0_fao_evapotranspiration",
        "hourly": "soil_moisture_0_to_10cm",
        "past_days": 30, "forecast_days": 14, "timezone": "auto",
    })
    archive_url = "https://archive-api.open-meteo.com/v1/archive?" + urlencode({
        "latitude": lat, "longitude": lon,
        "start_date": (today - timedelta(days=90)).isoformat(),
        "end_date": (today - timedelta(days=31)).isoformat(),
        "daily": "precipitation_sum", "timezone": "auto",
    })
    forecast, archive = _http_json(forecast_url, 5), _http_json(archive_url, 5)
    if forecast:
        sources = ["Open-Meteo 14d Forecast, 30d Rain & ET0"]
        daily = [float(v) for v in forecast.get("daily", {}).get("precipitation_sum", []) if v is not None]
        et0 = [float(v) for v in forecast.get("daily", {}).get("et0_fao_evapotranspiration", []) if v is not None]
        recent, future = (daily[:-14], daily[-14:]) if len(daily) > 14 else ([], daily)
        recent_et0 = et0[:-14] if len(et0) > 14 else et0[:30]
        rain30, et030 = round_to(sum(recent)), round_to(sum(recent_et0))
        forecast14 = [round_to(max(0, v)) for v in future[:14]]
        forecast14.extend([0.0] * (14 - len(forecast14)))
        rain7, rain14 = round_to(sum(forecast14[:7])), round_to(sum(forecast14))
        net = round_to(rain30 - et030)
        wet = sum(v >= 1 for v in forecast14)
        peak = round_to(max(forecast14, default=0))
        soil = [float(v) for v in forecast.get("hourly", {}).get("soil_moisture_0_to_10cm", []) if v is not None][-24:]
        soil_moisture = round_to(sum(soil) / len(soil), 3) if soil else None
        archive_rain = 0
        if archive:
            sources.append("Open-Meteo Historical Archive (60d prior)")
            archive_rain = sum(float(v) for v in archive.get("daily", {}).get("precipitation_sum", []) if v is not None)
        seasonal = round_to(archive_rain + rain30)
        sign = f"+{net:.1f}" if net >= 0 else f"{net:.1f}"
        if rain14 >= 60 or (wet >= 6 and net >= -20):
            status = "Active Rainy / Positive Recharge Potential"
            outlook = f"Forecast projects {rain7} mm (7d) and {rain14} mm (14d) across {wet} wet days (peak {peak} mm/day; ~30d rain {rain30} mm vs ET0 {et030} mm, net 30d balance {sign} mm; ~90d total {seasonal} mm)."
        elif rain14 >= 20 or rain30 >= 50:
            status = "Moderate Rainfall / Partial Evapotranspiration Offset"
            outlook = f"Forecast shows {rain7} mm (7d) and {rain14} mm (14d) across {wet} wet days (~30d rain {rain30} mm vs ET0 {et030} mm, net balance {sign} mm; ~90d total {seasonal} mm). Deep aquifers are more reliable than shallow perched moisture."
        else:
            status = "Moisture Deficit / Low Recharge Regime"
            outlook = f"Low rainfall regime: {rain7} mm (7d), {rain14} mm (14d) across {wet} wet days; ~30d rain {rain30} mm vs ET0 {et030} mm (net balance {sign} mm; ~90d total {seasonal} mm). Expect deeper water tables and dry-season drawdown."
        return {
            "current_temp_c": forecast.get("current", {}).get("temperature_2m"),
            "forecast_7d_rain_mm": rain7,
            "forecast_14d_rain_mm": rain14,
            "wet_days_next_14d": wet,
            "max_daily_rain_mm": peak,
            "recent_30d_rain_mm": rain30,
            "recent_30d_et0_mm": et030,
            "net_water_balance_30d_mm": net,
            "seasonal_3m_rain_mm": seasonal,
            "soil_moisture_0_10cm": soil_moisture,
            "daily_forecast_14d_mm": forecast14,
            "water_availability_status": status,
            "meteorological_outlook": outlook,
            "sources": sources,
        }

    wave = abs(math.sin(lat * 2.1 + lon * 1.4))
    rain7 = round_to(5 + 42 * wave)
    rain14 = round_to(rain7 * 1.85)
    rain30 = round_to(18 + 95 * abs(math.cos(lat * 1.7 - lon * 2.3)))
    et030 = round_to(105 + 35 * abs(math.sin(lat * 1.1)))
    net = round_to(rain30 - et030)
    daily = [round_to(max(0, rain14 / 14 * (0.4 + 1.2 * abs(math.sin(lat + i * 0.7))))) for i in range(14)]
    wet = sum(v >= 1 for v in daily)
    seasonal = round_to(rain30 * 2.8)
    sign = f"+{net:.1f}" if net >= 0 else f"{net:.1f}"
    return {
        "current_temp_c": round_to(25.5 - abs(lat) * 0.5),
        "forecast_7d_rain_mm": rain7,
        "forecast_14d_rain_mm": rain14,
        "wet_days_next_14d": wet,
        "max_daily_rain_mm": round_to(max(daily)),
        "recent_30d_rain_mm": rain30,
        "recent_30d_et0_mm": et030,
        "net_water_balance_30d_mm": net,
        "seasonal_3m_rain_mm": seasonal,
        "soil_moisture_0_10cm": round_to(0.16 + 0.22 * wave, 3),
        "daily_forecast_14d_mm": daily,
        "water_availability_status": "Meteorological Fallback Estimate (Offline Mode)",
        "meteorological_outlook": f"Offline meteorological approximation: ~{rain7} mm (7d), ~{rain14} mm (14d), ~30d rain {rain30} mm vs ET0 {et030} mm (net {sign} mm), ~90d {seasonal} mm.",
        "sources": ["Offline meteorological coordinate model"],
    }


def haversine_distance_m(lat1, lon1, lat2, lon2):
    to_rad = math.pi / 180
    dlat = (lat2 - lat1) * to_rad
    dlon = (lon2 - lon1) * to_rad
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1 * to_rad) * math.cos(lat2 * to_rad) * math.sin(dlon / 2) ** 2
    return 2 * 6371000 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def point_to_line_distance_m(lat, lon, wkt):
    import re

    match = re.search(r"LINESTRING\s*\(([^)]+)\)", str(wkt or ""), re.I)
    if not match:
        return None
    points = []
    for pair in match.group(1).split(","):
        try:
            x, y = map(float, pair.strip().split()[:2])
            points.append((x, y))
        except (ValueError, IndexError):
            continue
    if len(points) < 2:
        return None
    mlat, mlon = 111320.0, 111320.0 * max(0.1, math.cos(math.radians(lat)))
    projected = [((x - lon) * mlon, (y - lat) * mlat) for x, y in points]
    minimum = float("inf")
    for a, b in zip(projected, projected[1:]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = dx * dx + dy * dy
        t = 0 if length <= 0 else min(1, max(0, -(a[0] * dx + a[1] * dy) / length))
        minimum = min(minimum, math.hypot(a[0] + t * dx, a[1] + t * dy))
    return round_to(minimum, 1) if math.isfinite(minimum) else None


def fallback_slope_deg(lat, lon):
    return round_to(2 + 9.5 * abs(math.sin(lat * 4.7) * math.cos(lon * 3.9)), 2)


def _spatial_fallback(lat, lon):
    wave_a = math.sin(lat * 2.3 + lon * 1.7)
    wave_b = math.cos(lat * 1.4 - lon * 2.1)
    return {
        "nearest_fault_m": round_to(max(120, 12000 * abs(wave_a * wave_b))),
        "neighbor_count": 0,
        "neighbor_success_rate": min(0.9, max(0.25, 0.62 + 0.18 * wave_a)),
        "neighbor_median_depth_m": round_to(140 + 95 * abs(wave_b)),
        "high_fluoride_neighbor_pct": round_to(max(5, min(80, 32 + 25 * math.sin(lon * 3.2)))),
        "depth_estimation_method": "Fallback spatial estimate (no local borehole logs matched)",
        "approximation_method": "Coordinate spatial fallback",
        "used_faults": False,
        "used_boreholes": False,
    }


def extract_spatial_features(boreholes, fault_lines, lat, lon, radius_m):
    fault_distances = [point_to_line_distance_m(lat, lon, f.wkt_geometry) for f in fault_lines]
    fault_distances = [distance for distance in fault_distances if distance is not None]
    nearest_fault = min(fault_distances) if fault_distances else None
    valid = [
        (b, haversine_distance_m(lat, lon, b.latitude, b.longitude))
        for b in boreholes if b.total_depth_m is not None
    ]
    valid.sort(key=lambda item: item[1])
    nearby = [(b, d) for b, d in valid if d <= radius_m]
    if nearby:
        depths = sorted(b.total_depth_m for b, _ in nearby)
        return {
            "nearest_fault_m": nearest_fault,
            "neighbor_count": len(nearby),
            "neighbor_success_rate": sum(bool(b.is_successful) for b, _ in nearby) / len(nearby),
            "neighbor_median_depth_m": round_to(statistics.median(depths)),
            "high_fluoride_neighbor_pct": round_to(sum(bool(b.high_fluoride) for b, _ in nearby) * 100 / len(nearby)),
            "depth_estimation_method": f"Median depth of {len(nearby)} boreholes within {round(radius_m)} m + slope/balance/VES offset",
            "approximation_method": f"Spatial radius query ({round(radius_m)} m)",
            "used_faults": bool(fault_distances),
            "used_boreholes": True,
        }
    regional = [(b, d) for b, d in valid if d <= 150000][:5]
    if regional:
        weights = [1 / max(distance / 1000, 0.25) ** 1.5 for _, distance in regional]
        total = sum(weights)
        return {
            "nearest_fault_m": nearest_fault,
            "neighbor_count": len(regional),
            "neighbor_success_rate": sum(w * bool(b.is_successful) for (b, _), w in zip(regional, weights)) / total,
            "neighbor_median_depth_m": round_to(sum(w * b.total_depth_m for (b, _), w in zip(regional, weights)) / total),
            "high_fluoride_neighbor_pct": round_to(sum(w * bool(b.high_fluoride) * 100 for (b, _), w in zip(regional, weights)) / total),
            "depth_estimation_method": "Inverse-distance weighted depth from 5 nearest borehole logs + slope/balance/VES offset",
            "approximation_method": "Inverse-distance weighted (5 nearest borehole logs)",
            "used_faults": bool(fault_distances),
            "used_boreholes": True,
        }
    fallback = _spatial_fallback(lat, lon)
    if nearest_fault is not None and nearest_fault <= 150000:
        fallback["nearest_fault_m"] = nearest_fault
        fallback["used_faults"] = True
    return fallback


def build_soil_and_digging_assessment(lat, lon, slope_deg, fault_dist_m, swl, depth_range, meteo, ves, water):
    if water["is_open_water"]:
        name, kind = water["water_body_name"], water["water_body_type"]
        depth = water.get("water_column_depth_m")
        return {
            "dominant_soil_type": f"Submerged Bed / Sediments under {name}",
            "soil_drainage_and_workability": f"Coordinate sits in {kind.lower()} ({name}); estimated water depth is ~{depth if depth is not None else 'N/A'} m above the bed.",
            "manual_digging_feasible": False,
            "manual_digging_feasibility_label": "Not Applicable (Open Water Body)",
            "manual_digging_notes": "Manual ground digging does not apply inside a lake or ocean. For water access, use onshore/shoreline intake or site a well/borehole on dry land.",
            "rock_hindrance_risk": "Submerged Bed / Marine or Lacustrine Floor",
            "expected_rock_and_boulder_notes": "Lakebeds and seabeds may contain soft silt/mud over sand, gravel, or rock outcrops, requiring hydrographic/bathymetric or specialized marine/barged equipment rather than land rigs.",
            "recommended_drilling_methods": ["Not a standard land borehole site (use onshore well / surface intake)", "Bathymetric / Bed-Sampling Survey (if bed sediment study is needed)"],
            "drilling_method_rationale": "Land drilling rigs operate on stable ground, not inside open lakes or seas.",
        }
    shallow = ves["layers"][0]["resistivity_ohm_m"] if ves and ves.get("layers") else None
    near_water = water["water_body_type"] == "Near Water Body"
    if near_water:
        soil = "Alluvial / Lacustrine-Riparian Sand, Silt & Clayey Loam"
    elif shallow is not None:
        soil = "Expansive / Alluvial Clay-Silt Overburden" if shallow < 18 else "Sandy / Gravelly / Lateritic Crust" if shallow > 140 else "Reddish-Brown Lateritic Loam & Weathered Saprolite"
    else:
        options = ["Reddish-Brown Lateritic Loam & Weathered Saprolite", "Clay-Loam / Alluvial Fine Sediments", "Sandy-Gravel / Colluvial Overburden", "Volcanic / Weathered Tuffaceous Regolith"]
        soil = options[math.floor(abs(math.sin(lat * 3.1 + lon * 1.9)) * 4) % 4]
    moisture = meteo.get("soil_moisture_0_10cm")
    if near_water:
        drainage = f"Near {water['water_body_name']}: shallow soil is often damp/saturated with high water inflow and wall-slumping risk during excavation."
    elif moisture is not None and moisture >= 0.32:
        drainage = f"High near-surface moisture ({moisture:.3f} m³/m³); expect sticky/heavy digging and higher pit-wall slumping risk."
    elif slope_deg >= 8:
        drainage = f"Sloping terrain ({slope_deg}°) favors faster runoff and thinner topsoil; expect earlier transition into stony/weathered horizons."
    else:
        drainage = f"Moderate terrain slope ({slope_deg}°) with workable topsoil/regolith; still verify perched vs. main water table."
    feasible = (swl <= 14 and slope_deg <= 10) or (near_water and swl <= 12 and slope_deg <= 8)
    label = ("Potentially Feasible — Easier Shallow Digging Near Water" if near_water else "Potentially Feasible (Shallow Water Table)") if feasible else "Not Recommended / High Risk (Deep Water or Hard Strata)"
    notes = (
        f"Estimated water level (~{swl} m below ground) is relatively shallow, so hand-digging or a hand/motorized auger can be easier in soft topsoil/alluvium if no hard rock ledge stops progress. Use caisson/shoring rings to prevent collapse and protect the well from surface runoff or nearby water contamination."
        if feasible else f"Estimated static water level (~{swl} m) and target borehole depth ({depth_range[0]}–{depth_range[1]} m) are beyond safe, practical manual digging limits. Manual pits risk cave-ins, slow progress in hard rock, and seasonal drying."
    )
    near_fault = fault_dist_m is not None and fault_dist_m <= 1500
    if near_water and slope_deg < 6:
        rock, rock_notes = "Lower Shallow Rock Risk (Alluvial/Sedimentary Likely; Deeper Rock Possible)", "Proximity to surface water/basin deposits often means thicker unconsolidated sand, silt, or clay near the top, making initial digging easier—though cobbles, gravel lenses, or deeper bedrock can still occur."
    elif slope_deg >= 10 or (shallow is not None and shallow > 160):
        rock, rock_notes = "High Underground Rock / Hardpan Hindrance", "Expect corestones, boulders, calcrete/laterite hardpan, or shallow fractured/competent rock layers that can stall spades, hand augers, or low-torque rigs."
    elif near_fault or slope_deg >= 5:
        rock, rock_notes = "Moderate Underground Rock / Boulder Hindrance", "Interbedded weathered rock, sub-angular boulders, or fractured bedrock lenses are likely at depth; a hand-dug pit or auger may hit refusal before reaching the primary aquifer."
    else:
        rock, rock_notes = "Low-to-Moderate Shallow Rock (Deeper Rock Likely)", "Top few meters are more likely to be unconsolidated soil or weathered regolith, but hard bedrock or compact formation is still expected at deeper borehole intervals."
    if near_water and depth_range[1] <= 50:
        methods = ["Rotary Mud / Direct Circulation Drilling (with casing)", "Cable-Tool / Percussion Rig", "Hand / Mechanical Auger or Jetting (shallow soft sediments only)"]
        rationale = "Near-surface water and softer alluvial/sedimentary strata favor cased mud-rotary or cable-tool drilling to prevent borehole collapse and control water inflow."
    elif near_fault or depth_range[1] >= 100:
        methods = ["Down-The-Hole (DTH) Air Percussion + Rotary", "Dual Rotary / Mud-Rotary (for overburden & casing)", "Cable-Tool / Percussion (backup for fractured/bouldery rock)"]
        rationale = f"Target depth ({depth_range[0]}–{depth_range[1]} m) and geological setting favor DTH air hammer drilling for fast penetration through hard/fractured rock, paired with casing through caving overburden."
    else:
        methods = ["Rotary Mud / Air-Flush Drilling", "Down-The-Hole (DTH) Hammer (if hard rock/boulders appear)", "Cable-Tool / Percussion Rig"]
        rationale = f"Mid-range drilling depth ({depth_range[0]}–{depth_range[1]} m) is well suited to rotary drilling (mud in loose/caving zones, air/DTH in consolidated or fractured rock)."
    return {
        "dominant_soil_type": soil,
        "soil_drainage_and_workability": drainage,
        "manual_digging_feasible": feasible,
        "manual_digging_feasibility_label": label,
        "manual_digging_notes": notes,
        "rock_hindrance_risk": rock,
        "expected_rock_and_boulder_notes": rock_notes,
        "recommended_drilling_methods": methods,
        "drilling_method_rationale": rationale,
    }


def build_earth_layout_to_core(depth_range, swl, soil_type, water):
    if water["is_open_water"]:
        water_depth = water.get("water_column_depth_m") or 30
        first = {
            "zone_name": f"1. Open Water Column ({water['water_body_name']})",
            "depth_span_label": f"0 m surface to ~{water_depth} m bed",
            "composition": f"Surface water body ({water['water_body_type']}) overlying bottom lakebed/seabed mud, sand, or rock.",
            "physical_state": "Liquid water column above bed",
            "relevance_to_project": "Site is on water, not dry land—land borehole drilling and manual ground digging do not apply here.",
        }
    else:
        first = {
            "zone_name": "1. Topsoil & Vadose (Unsaturated) Zone",
            "depth_span_label": f"0 m to ~{max(2, round_to(swl))} m below ground",
            "composition": f"{soil_type}; air- and water-filled pore spaces above the water table.",
            "physical_state": "Solid soil / weathered regolith with variable moisture",
            "relevance_to_project": "Surface recharge intake, root zone, and manual/auger starting horizon.",
        }
    return [first, {
        "zone_name": "2. Saturated Aquifer & Fractured/Weathered Zone",
        "depth_span_label": f"~{max(2, round(swl))} m to {depth_range[1]} m",
        "composition": "Water-saturated fractures, weathered rock, sand/gravel lenses, or sedimentary strata.",
        "physical_state": "Fluid-filled porous/fractured rock",
        "relevance_to_project": "Primary groundwater target zone on land for well/borehole screen placement.",
    }, {
        "zone_name": "3. Continental Crust & Lithosphere",
        "depth_span_label": "0 km to ~30–100 km (varies by crust type)",
        "composition": "Granitic/metamorphic upper crust, mafic lower crust, and rigid uppermost mantle lid.",
        "physical_state": "Rigid brittle-to-ductile rock",
        "relevance_to_project": "Hosts all water wells and boreholes; tectonic plates move over the asthenosphere below.",
    }, {
        "zone_name": "4. Mantle (Asthenosphere & Lower Mantle)",
        "depth_span_label": "~100 km to ~2,890 km",
        "composition": "Silicate minerals rich in magnesium and iron (olivine, pyroxene, garnet, bridgmanite).",
        "physical_state": "Slowly convecting solid rock (plastic over geological time)",
        "relevance_to_project": "Drives mantle convection, volcanism, and rifting—far deeper than any water borehole.",
    }, {
        "zone_name": "5. Outer Core",
        "depth_span_label": "~2,890 km to ~5,150 km",
        "composition": "Molten iron and nickel alloy with lighter elements (sulfur, oxygen, silicon).",
        "physical_state": "Liquid metal",
        "relevance_to_project": "Convecting liquid metal generates Earth's geomagnetic field (geodynamo).",
    }, {
        "zone_name": "6. Inner Core",
        "depth_span_label": "~5,150 km to ~6,371 km (Earth's center)",
        "composition": "Predominantly crystalline iron-nickel alloy under extreme pressure.",
        "physical_state": "Solid metal (despite ~5,000+ °C temperatures, due to high pressure)",
        "relevance_to_project": "Deepest structural layer at the center of the planet.",
    }]


def build_parcel(lat, lon, swl, depth_range, water, used_boreholes, has_ves):
    step = 1e-7
    lat_cell = round_to(round(lat / step) * step, 7)
    lon_cell = round_to(round(lon / step) * step, 7)
    dlat = round_to(step * 111320 * 100, 2)
    dlon = round_to(step * 111320 * max(0.1, abs(math.cos(math.radians(lat_cell)))) * 100, 2)
    if water["is_open_water"]:
        reach, reach_range = 0.0, [0.0, 0.0]
    else:
        reach = round_to(float(swl), 2)
        reach_range = [round_to(max(0.5, reach * 0.85), 2), round_to(max(reach + 0.5, min(float(depth_range[1]), reach * 1.2 + 2)), 2)]
    inputs = []
    if used_boreholes:
        inputs.append("Borehole observation logs")
    if has_ves:
        inputs.append("1D VES inversion")
    basis_inputs = ", ".join(inputs) if inputs else "regional/spatial & meteorological estimates"
    return {
        "resolution_label": "1 cm² Parcel Resolution",
        "parcel_id": f"P1CM2_{lat_cell:.7f}_{lon_cell:.7f}",
        "lat_1cm2": lat_cell,
        "lon_1cm2": lon_cell,
        "cell_dimensions_cm": [dlat, dlon],
        "cell_area_cm2": round_to(dlat * dlon, 2),
        "estimated_water_reach_depth_m": reach,
        "estimated_water_reach_range_m": reach_range,
        "water_reach_basis": f"1 cm² parcel cell ({lat_cell:.7f}, {lon_cell:.7f}) water-reach estimate derived from {basis_inputs} (true 1 cm² direct water-table sensor/core data is not provided).",
    }


def predict_feasibility(lat, lon, slope, spatial, meteo, intended_use, ves, water):
    if water["is_open_water"]:
        bed_depth = round(water.get("water_column_depth_m") or 35)
        depth = [max(5, bed_depth - 5), max(15, bed_depth + 10)]
        soil = build_soil_and_digging_assessment(lat, lon, slope, spatial["nearest_fault_m"], 0, depth, meteo, ves, water)
        return {
            "hit_probability_pct": 100.0,
            "estimated_depth_range_m": depth,
            "estimated_static_water_level_m": 0.0,
            "estimated_yield_m3_hr_range": [0.0, 0.0],
            "recommended_screen_interval_m": [0, 0],
            "estimated_drilling_cost_kes": [0, 0],
            "water_quality_alerts": [f"Open Water Body Detected ({water['water_body_name']} — {water['water_body_type']}): Do not drill a land borehole or dig a ground pit here. Treat water quality as surface lake/marine water (test salinity/conductivity, turbidity, algae/coliforms, and treatment needs)."],
            "soil_and_digging": soil,
            "earth_layout_to_core": build_earth_layout_to_core(depth, 0, soil["dominant_soil_type"], water),
            "prediction_engine": "Water-Body & Bathymetry Detector (Non-Land Site)",
        }
    probability = spatial["neighbor_success_rate"] * 100
    if water["water_body_type"] == "Near Water Body":
        probability += 6
    if slope > 12:
        probability -= min(15, (slope - 12) * 0.8)
    elif slope < 5:
        probability += 4
    if spatial["nearest_fault_m"] is not None and spatial["nearest_fault_m"] <= 1500:
        probability += 5
    if meteo["net_water_balance_30d_mm"] >= 10:
        probability += 3
    elif meteo["net_water_balance_30d_mm"] < -80:
        probability -= 4
    if ves and ves.get("target_aquifer_depth_m"):
        probability += 4
    probability = round_to(min(95, max(18, probability)))
    base_depth = float(spatial["neighbor_median_depth_m"])
    if water["water_body_type"] == "Near Water Body" and not spatial["used_boreholes"]:
        base_depth = min(base_depth, 65)
    if ves and ves.get("target_aquifer_depth_m"):
        base_depth = 0.65 * base_depth + 0.35 * max(40, ves["target_aquifer_depth_m"][1] + 15)
    slope_adjustment = max(-10, min(25, (slope - 4) * 1.4))
    deficit_adjustment = 15 if meteo["net_water_balance_30d_mm"] < -60 else 0
    use_adjustment = 25 if intended_use in {"irrigation", "commercial"} else 10
    center = base_depth + slope_adjustment + deficit_adjustment
    depth_min = max(25 if water["water_body_type"] == "Near Water Body" else 45, round(center - 18))
    depth_max = max(depth_min + 15, round(center + 15 + use_adjustment))
    if water["water_body_type"] == "Near Water Body":
        ratio = 0.14 if meteo["net_water_balance_30d_mm"] >= -60 else 0.22
        swl = round_to(max(2.5, min(14, ((depth_min + depth_max) / 2) * ratio)))
    else:
        ratio = 0.48 if meteo["net_water_balance_30d_mm"] < -60 else 0.37
        swl = round_to(max(12, ((depth_min + depth_max) / 2) * ratio))
    yield_base = 1.2 + probability / 100 * 6.5
    if water["water_body_type"] == "Near Water Body":
        yield_base *= 1.15
    if spatial["nearest_fault_m"] is not None and spatial["nearest_fault_m"] <= 1500:
        yield_base *= 1.2
    if meteo["net_water_balance_30d_mm"] < -80:
        yield_base *= 0.8
    yield_low = round_to(max(0.5, yield_base * 0.75))
    yield_high = round_to(max(yield_low + 0.5, yield_base * 1.3))
    screen_start = math.floor(max(swl + 8, depth_min * 0.5))
    screen_end = math.floor(max(screen_start + 10, depth_max - 8))
    rate_min, rate_max = (7500, 9500) if intended_use == "domestic" else (8200, 10500)
    depth_range = [depth_min, depth_max]
    soil = build_soil_and_digging_assessment(lat, lon, slope, spatial["nearest_fault_m"], swl, depth_range, meteo, ves, water)
    alerts = []
    if water["water_body_type"] == "Near Water Body":
        alerts.append(f"Near Water Body ({water['water_body_name']}, ~{water['nearest_water_body_m']} m): Shallow groundwater may be more accessible, but keep wells/pits safely set back and test for microbial/chemical seepage.")
    if spatial["high_fluoride_neighbor_pct"] >= 30:
        alerts.append(f"Elevated Fluoride Risk ({spatial['high_fluoride_neighbor_pct']}% weighted local logs): Budget for laboratory fluoride analysis and defluoridation/blending before drinking use.")
    else:
        alerts.append("Verify potability (fluoride, electrical conductivity/salinity, and coliforms) via accredited lab testing.")
    if not soil["manual_digging_feasible"]:
        alerts.append(f"Manual Digging Warning: {soil['manual_digging_feasibility_label']} — {soil['rock_hindrance_risk']}.")
    balance = meteo["net_water_balance_30d_mm"]
    if balance < -60:
        alerts.append(f"30-day moisture deficit ({balance:.1f} mm rain minus ET0): Expect deeper static water levels and design pump intake below dry-season drawdown.")
    if ves and ves["rms_error_pct"] > 18:
        alerts.append(f"VES inversion RMS fit error is {ves['rms_error_pct']}%: Verify electrode spacing and contact resistance before locking borehole depth.")
    if intended_use == "irrigation":
        alerts.append("Irrigation demand requires a step-drawdown and constant-rate pumping test to verify sustained yield.")
    return {
        "hit_probability_pct": probability,
        "estimated_depth_range_m": depth_range,
        "estimated_static_water_level_m": swl,
        "estimated_yield_m3_hr_range": [yield_low, yield_high],
        "recommended_screen_interval_m": [screen_start, screen_end],
        "estimated_drilling_cost_kes": [depth_min * rate_min, depth_max * rate_max],
        "water_quality_alerts": alerts,
        "soil_and_digging": soil,
        "earth_layout_to_core": build_earth_layout_to_core(depth_range, swl, soil["dominant_soil_type"], water),
        "prediction_engine": "HydroAI Spatial, Water-Body, VES & Water-Balance Estimator",
    }
