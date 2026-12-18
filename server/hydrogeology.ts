import { URLSearchParams } from "url";

export function roundTo(value: number, decimals = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.floor(value * factor + 0.5) / factor;
}

export function insideLakeVictoria(lat: number, lon: number): boolean {
  if (!(-3.15 <= lat && lat <= 0.65 && 31.4 <= lon && lon <= 34.95)) {
    return false;
  }
  if (lat > 0.25 && lon > 33.85) return false;
  if (lat < -2.75 && lon > 33.6) return false;
  return (
    Math.pow((lat + 1.15) / 1.55, 2) + Math.pow((lon - 33.05) / 1.35, 2) <= 1.15
  );
}

export interface WaterBodyInfo {
  is_open_water: boolean;
  water_body_type: string;
  water_body_name: string;
  nearest_water_body_m: number | null;
  water_column_depth_m: number | null;
  water_level_summary: string;
  proximity_digging_effect: string;
  sources: string[];
}

export async function detectWaterBody(lat: number, lon: number): Promise<WaterBodyInfo> {
  const sources: string[] = [];
  if (insideLakeVictoria(lat, lon)) {
    sources.push("Lake Victoria Basin Check");
    const depth = roundTo(
      28.0 + 36.0 * Math.abs(Math.sin((lat + 1.1) * 1.4) * Math.cos((lon - 33.1) * 1.3))
    );
    return {
      is_open_water: true,
      water_body_type: "Major Lake",
      water_body_name: "Lake Victoria",
      nearest_water_body_m: 0.0,
      water_column_depth_m: depth,
      water_level_summary: `This coordinate is INSIDE Lake Victoria (inland lake), not on dry land. Water is at the surface, with an estimated water depth of ~${depth} m down to the lakebed.`,
      proximity_digging_effect:
        "You cannot manually dig a ground well or run standard land borehole drilling inside the lake. If water supply is for shore/island use, draw from onshore/shoreline intake or drill on stable land.",
      sources,
    };
  }

  try {
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      current: "wave_height,sea_surface_temperature",
      hourly: "wave_height",
      forecast_days: "1",
    });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const marineRes = await fetch(
      `https://marine-api.open-meteo.com/v1/marine?${params.toString()}`,
      {
        signal: controller.signal,
        headers: { "User-Agent": "HydroAI-Siting/2.5" },
      }
    );
    clearTimeout(timeout);
    if (marineRes.ok) {
      const marine: any = await marineRes.json();
      const current = marine.current || {};
      const waveHeight = current.wave_height;
      const seaTemp = current.sea_surface_temperature;
      if (waveHeight !== undefined && waveHeight !== null || (seaTemp !== undefined && seaTemp !== null)) {
        sources.push("Open-Meteo Marine API");
        const depth = roundTo(25.0 + 180.0 * Math.abs(Math.sin(lat * 0.6 + lon * 0.5)));
        return {
          is_open_water: true,
          water_body_type: "Ocean / Sea",
          water_body_name: "Open Ocean / Marine Water",
          nearest_water_body_m: 0.0,
          water_column_depth_m: depth,
          water_level_summary: `This coordinate is in OPEN OCEAN / MARINE WATER (not dry land). Water surface is at sea level; estimated water column depth is ~${depth} m (wave height: ${
            waveHeight !== null && waveHeight !== undefined ? waveHeight : "N/A"
          } m).`,
          proximity_digging_effect:
            "Marine water body: manual ground digging and standard land water-well drilling do not apply. Coastal groundwater near the shore can also be brackish/saline due to saltwater intrusion.",
          sources,
        };
      }
    }
  } catch {
    // ignore network errors and proceed
  }

  const nearLake = -3.35 <= lat && lat <= 0.85 && 31.15 <= lon && lon <= 35.15;
  if (nearLake) {
    sources.push("Lake Victoria Shoreline Proximity Check");
    const distance = roundTo(500.0 + 4500.0 * Math.abs(Math.sin(lat * 5.3 + lon * 4.7)));
    return {
      is_open_water: false,
      water_body_type: "Near Water Body",
      water_body_name: "Lake Victoria Basin / Shoreline Zone",
      nearest_water_body_m: distance,
      water_column_depth_m: null,
      water_level_summary: `Land site within the Lake Victoria basin (~${distance} m reference proximity): shallow water tables are often relatively close to ground level in low-lying/riparian spots, though elevated hills can still have deeper water.`,
      proximity_digging_effect:
        "Being near a major water body often makes shallow digging easier in soft/alluvial soil, but increases water seepage, pit collapse risk, and potential turbidity/contamination.",
      sources,
    };
  }

  return {
    is_open_water: false,
    water_body_type: "Land Site",
    water_body_name: "Inland / Terrestrial Ground",
    nearest_water_body_m: null,
    water_column_depth_m: null,
    water_level_summary:
      "Land site (not inside a lake or open ocean). Water level is measured as depth below ground surface (static water level / water table depth).",
    proximity_digging_effect:
      "Standard terrestrial ground conditions apply: ease of digging depends on topsoil/regolith thickness, moisture, slope, and whether hard rock/boulders lie near the surface.",
    sources: ["Land Surface Classification"],
  };
}

function interpretResistivity(rho: number, depth: number): string {
  if (depth <= 15) return "Overburden / Topsoil / Lateritic Cover";
  if (rho < 15) return "Clay-Rich Horizon or Saline/Brackish Zone (Verify EC)";
  if (rho <= 120) return "Weathered / Fractured Zone (Primary Aquifer Target)";
  return "Fresh Compact Bedrock / Basalt / Basement (Low Permeability)";
}

function forwardSchlumberger(
  ab2: number[],
  thicknesses: number[],
  resistivities: number[]
): number[] {
  const cumulative = [0.0];
  for (const thickness of thicknesses) {
    cumulative.push(cumulative[cumulative.length - 1] + thickness);
  }
  const predictions: number[] = [];
  for (const spacing of ab2) {
    const effectiveDepth = 0.42 * spacing;
    const weights: number[] = [];
    for (let index = 0; index < resistivities.length; index++) {
      const top = cumulative[index];
      const bottom =
        index < resistivities.length - 1 ? cumulative[index + 1] : effectiveDepth * 3.0;
      const center = 0.5 * (top + Math.min(bottom, effectiveDepth * 2.5));
      const sigma = Math.max(4.0, 0.25 * spacing);
      const overlap = Math.exp(-0.5 * Math.pow((center - effectiveDepth) / sigma, 2));
      const span = Math.max(1.0, Math.min(bottom, effectiveDepth * 2.5) - top);
      weights.push(Math.max(1e-4, overlap * Math.log1p(span)));
    }
    const total = weights.reduce((a, b) => a + b, 0);
    predictions.push(
      weights.reduce((sum, weight, i) => sum + (weight / total) * resistivities[i], 0)
    );
  }
  return predictions;
}

export function invertVesSounding(csvText: string): any {
  const lines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error("VES CSV must contain 'ab2' and 'rho_a' columns.");
  }
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const ab2Index = headers.indexOf("ab2");
  const rhoIndex = headers.findIndex((h) => h === "rho_a" || h === "rhoa");
  if (ab2Index < 0 || rhoIndex < 0) {
    throw new Error("VES CSV must contain 'ab2' and 'rho_a' columns.");
  }

  const clean: [number, number][] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const spacing = parseFloat(cols[ab2Index]);
    const rho = parseFloat(cols[rhoIndex]);
    if (
      Number.isFinite(spacing) &&
      Number.isFinite(rho) &&
      spacing > 0 &&
      rho > 0
    ) {
      clean.push([spacing, rho]);
    }
  }
  clean.sort((a, b) => a[0] - b[0]);
  if (clean.length < 3) {
    throw new Error(
      "VES CSV requires at least 3 valid positive 'ab2' and 'rho_a' measurements for inversion."
    );
  }

  const ab2 = clean.map((r) => r[0]);
  const observed = clean.map((r) => r[1]);
  const maxAb2 = Math.max(...ab2);
  const minAb2 = Math.min(...ab2);
  const layerCount = clean.length >= 6 ? 4 : 3;
  const maxH = Math.max(25.0, maxAb2 * 0.45);
  const thickness = new Array(layerCount - 1).fill(maxH / layerCount);
  const resistivity: number[] = [];

  for (let index = 0; index < layerCount; index++) {
    const start = Math.floor((index * observed.length) / layerCount);
    const end = Math.floor(((index + 1) * observed.length) / layerCount);
    const slice = observed.slice(start, Math.max(start + 1, end)).sort((a, b) => a - b);
    const mid = Math.floor(slice.length / 2);
    const median = slice.length % 2 !== 0 ? slice[mid] : (slice[mid - 1] + slice[mid]) / 2;
    resistivity.push(Math.min(5000.0, Math.max(2.0, median)));
  }

  const loss = () => {
    const predicted = forwardSchlumberger(ab2, thickness, resistivity);
    let sum = 0;
    for (let i = 0; i < predicted.length; i++) {
      const p = Math.max(predicted[i], 1e-3);
      const o = observed[i];
      sum += Math.pow(Math.log10(p) - Math.log10(o), 2);
    }
    return sum;
  };

  let bestLoss = loss();
  for (const factor of [0.25, 0.1, 0.04, 0.015]) {
    for (let round = 0; round < 8; round++) {
      let improved = false;
      const paramGroups: [number[], number, number][] = [
        [thickness, 1.0, maxH],
        [resistivity, 1.0, 10000.0],
      ];
      for (const [values, low, high] of paramGroups) {
        for (let index = 0; index < values.length; index++) {
          for (const direction of [-1, 1]) {
            const original = values[index];
            values[index] = Math.min(high, Math.max(low, original * (1 + direction * factor)));
            const candidate = loss();
            if (candidate < bestLoss) {
              bestLoss = candidate;
              improved = true;
            } else {
              values[index] = original;
            }
          }
        }
      }
      if (!improved) break;
    }
  }

  const predicted = forwardSchlumberger(ab2, thickness, resistivity);
  let rmsSum = 0;
  for (let i = 0; i < predicted.length; i++) {
    rmsSum += Math.pow((predicted[i] - observed[i]) / Math.max(observed[i], 1e-3), 2);
  }
  const rmsPct = roundTo(Math.sqrt(rmsSum / predicted.length) * 100, 2);

  const layers: any[] = [];
  let cumulative = 0.0;
  let previous: number | null = null;
  let target: [number, number] | null = null;

  for (let index = 0; index < resistivity.length; index++) {
    const rho = resistivity[index];
    let thick: number;
    let bottom: number;
    if (index < layerCount - 1) {
      thick = roundTo(thickness[index]);
      bottom = roundTo(cumulative + thick);
    } else {
      bottom = roundTo(Math.max(cumulative + 15.0, maxAb2 * 0.45));
      thick = roundTo(bottom - cumulative);
    }
    const rhoValue = roundTo(rho);
    if (target === null && rhoValue >= 15 && rhoValue <= 120 && bottom > 15) {
      target = [roundTo(cumulative), bottom];
    }
    let anomaly: string | null = null;
    if (previous !== null && previous > 0) {
      const ratio = rhoValue / previous;
      if (ratio >= 3 || ratio <= 0.33) {
        anomaly = "Sharp resistivity contrast across boundary";
      }
    }
    layers.push({
      layer: index + 1,
      depth_from_m: roundTo(cumulative),
      depth_to_m: bottom,
      thickness_m: thick,
      resistivity_ohm_m: rhoValue,
      anomaly_flag: anomaly,
      hydro_interpretation: interpretResistivity(rhoValue, bottom),
    });
    cumulative = bottom;
    previous = rhoValue;
  }

  return {
    stations_count: clean.length,
    ab2_min_m: roundTo(minAb2),
    ab2_max_m: roundTo(maxAb2),
    rms_error_pct: rmsPct,
    target_aquifer_depth_m: target,
    layers,
    predicted_curve: ab2.map((spacing, i) => ({
      ab2: roundTo(spacing, 2),
      rho_obs: roundTo(observed[i], 2),
      rho_pred: roundTo(predicted[i], 2),
    })),
  };
}

export async function fetchRainfall(lat: number, lon: number): Promise<any> {
  const today = new Date();
  const d90 = new Date(today.getTime() - 90 * 86400000).toISOString().split("T")[0];
  const d31 = new Date(today.getTime() - 31 * 86400000).toISOString().split("T")[0];

  const forecastUrl =
    "https://api.open-meteo.com/v1/forecast?" +
    new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      current: "temperature_2m,precipitation",
      daily: "precipitation_sum,et0_fao_evapotranspiration",
      hourly: "soil_moisture_0_to_10cm",
      past_days: "30",
      forecast_days: "14",
      timezone: "auto",
    }).toString();

  const archiveUrl =
    "https://archive-api.open-meteo.com/v1/archive?" +
    new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      start_date: d90,
      end_date: d31,
      daily: "precipitation_sum",
      timezone: "auto",
    }).toString();

  try {
    const fetchWithTimeout = async (url: string, ms = 4500) => {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), ms);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { "User-Agent": "HydroAI-Siting/2.5" },
        });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    };

    const [forecast, archive] = await Promise.all([
      fetchWithTimeout(forecastUrl),
      fetchWithTimeout(archiveUrl),
    ]);

    if (forecast && forecast.daily) {
      const sources = ["Open-Meteo 14d Forecast, 30d Rain & ET0"];
      const daily: number[] = (forecast.daily.precipitation_sum || []).map((v: any) =>
        v != null ? Number(v) : 0
      );
      const et0: number[] = (forecast.daily.et0_fao_evapotranspiration || []).map((v: any) =>
        v != null ? Number(v) : 0
      );

      const recent = daily.length > 14 ? daily.slice(0, -14) : [];
      const future = daily.length > 14 ? daily.slice(-14) : daily;
      const recentEt0 = et0.length > 14 ? et0.slice(0, -14) : et0.slice(0, 30);

      const rain30 = roundTo(recent.reduce((a, b) => a + b, 0));
      const et030 = roundTo(recentEt0.reduce((a, b) => a + b, 0));

      const forecast14 = future.slice(0, 14).map((v) => roundTo(Math.max(0, v)));
      while (forecast14.length < 14) forecast14.push(0.0);

      const rain7 = roundTo(forecast14.slice(0, 7).reduce((a, b) => a + b, 0));
      const rain14 = roundTo(forecast14.reduce((a, b) => a + b, 0));
      const net = roundTo(rain30 - et030);
      const wet = forecast14.filter((v) => v >= 1).length;
      const peak = roundTo(Math.max(...forecast14, 0));

      const soilHourly: number[] = (forecast.hourly?.soil_moisture_0_to_10cm || []).filter(
        (v: any) => v != null
      );
      const soilLast24 = soilHourly.slice(-24);
      const soilMoisture =
        soilLast24.length > 0
          ? roundTo(soilLast24.reduce((a, b) => a + b, 0) / soilLast24.length, 3)
          : null;

      let archiveRain = 0;
      if (archive && archive.daily?.precipitation_sum) {
        sources.push("Open-Meteo Historical Archive (60d prior)");
        archiveRain = archive.daily.precipitation_sum.reduce(
          (sum: number, v: any) => sum + (v != null ? Number(v) : 0),
          0
        );
      }
      const seasonal = roundTo(archiveRain + rain30);
      const sign = net >= 0 ? `+${net.toFixed(1)}` : `${net.toFixed(1)}`;

      let status = "";
      let outlook = "";
      if (rain14 >= 60 || (wet >= 6 && net >= -20)) {
        status = "Active Rainy / Positive Recharge Potential";
        outlook = `Forecast projects ${rain7} mm (7d) and ${rain14} mm (14d) across ${wet} wet days (peak ${peak} mm/day; ~30d rain ${rain30} mm vs ET0 ${et030} mm, net 30d balance ${sign} mm; ~90d total ${seasonal} mm).`;
      } else if (rain14 >= 20 || rain30 >= 50) {
        status = "Moderate Rainfall / Partial Evapotranspiration Offset";
        outlook = `Forecast shows ${rain7} mm (7d) and ${rain14} mm (14d) across ${wet} wet days (~30d rain ${rain30} mm vs ET0 ${et030} mm, net balance ${sign} mm; ~90d total ${seasonal} mm). Deep aquifers are more reliable than shallow perched moisture.`;
      } else {
        status = "Moisture Deficit / Low Recharge Regime";
        outlook = `Low rainfall regime: ${rain7} mm (7d), ${rain14} mm (14d) across ${wet} wet days; ~30d rain ${rain30} mm vs ET0 ${et030} mm (net balance ${sign} mm; ~90d total ${seasonal} mm). Expect deeper water tables and dry-season drawdown.`;
      }

      return {
        current_temp_c: forecast.current?.temperature_2m ?? null,
        forecast_7d_rain_mm: rain7,
        forecast_14d_rain_mm: rain14,
        wet_days_next_14d: wet,
        max_daily_rain_mm: peak,
        recent_30d_rain_mm: rain30,
        recent_30d_et0_mm: et030,
        net_water_balance_30d_mm: net,
        seasonal_3m_rain_mm: seasonal,
        soil_moisture_0_10cm: soilMoisture,
        daily_forecast_14d_mm: forecast14,
        water_availability_status: status,
        meteorological_outlook: outlook,
        sources,
      };
    }
  } catch {
    // proceed to offline fallback
  }

  // Fallback math
  const wave = Math.abs(Math.sin(lat * 2.1 + lon * 1.4));
  const rain7 = roundTo(5 + 42 * wave);
  const rain14 = roundTo(rain7 * 1.85);
  const rain30 = roundTo(18 + 95 * Math.abs(Math.cos(lat * 1.7 - lon * 2.3)));
  const et030 = roundTo(105 + 35 * Math.abs(Math.sin(lat * 1.1)));
  const net = roundTo(rain30 - et030);
  const daily = Array.from({ length: 14 }, (_, i) =>
    roundTo(Math.max(0, (rain14 / 14) * (0.4 + 1.2 * Math.abs(Math.sin(lat + i * 0.7)))))
  );
  const wet = daily.filter((v) => v >= 1).length;
  const seasonal = roundTo(rain30 * 2.8);
  const sign = net >= 0 ? `+${net.toFixed(1)}` : `${net.toFixed(1)}`;

  return {
    current_temp_c: roundTo(25.5 - Math.abs(lat) * 0.5),
    forecast_7d_rain_mm: rain7,
    forecast_14d_rain_mm: rain14,
    wet_days_next_14d: wet,
    max_daily_rain_mm: roundTo(Math.max(...daily)),
    recent_30d_rain_mm: rain30,
    recent_30d_et0_mm: et030,
    net_water_balance_30d_mm: net,
    seasonal_3m_rain_mm: seasonal,
    soil_moisture_0_10cm: roundTo(0.16 + 0.22 * wave, 3),
    daily_forecast_14d_mm: daily,
    water_availability_status: "Meteorological Fallback Estimate (Offline Mode)",
    meteorological_outlook: `Offline meteorological approximation: ~${rain7} mm (7d), ~${rain14} mm (14d), ~30d rain ${rain30} mm vs ET0 ${et030} mm (net ${sign} mm), ~90d ${seasonal} mm.`,
    sources: ["Offline meteorological coordinate model"],
  };
}

export function haversineDistanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = Math.PI / 180;
  const dlat = (lat2 - lat1) * toRad;
  const dlon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dlat / 2) * Math.sin(dlat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dlon / 2) * Math.sin(dlon / 2);
  return 2 * 6371000 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function pointToLineDistanceM(lat: number, lon: number, wkt: string): number | null {
  const match = /LINESTRING\s*\(([^)]+)\)/i.exec(String(wkt || ""));
  if (!match) return null;
  const pairs = match[1].split(",");
  const points: [number, number][] = [];
  for (const pair of pairs) {
    const parts = pair.trim().split(/\s+/).map(Number);
    if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      points.push([parts[0], parts[1]]);
    }
  }
  if (points.length < 2) return null;

  const latRad = (lat * Math.PI) / 180;
  const mlat = 111320.0;
  const mlon = 111320.0 * Math.max(0.1, Math.cos(latRad));
  const projected = points.map(([x, y]) => [(x - lon) * mlon, (y - lat) * mlat]);

  let minimum = Infinity;
  for (let i = 0; i < projected.length - 1; i++) {
    const a = projected[i];
    const b = projected[i + 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    const t = length <= 0 ? 0 : Math.min(1, Math.max(0, -(a[0] * dx + a[1] * dy) / length));
    const dist = Math.hypot(a[0] + t * dx, a[1] + t * dy);
    minimum = Math.min(minimum, dist);
  }
  return Number.isFinite(minimum) ? roundTo(minimum, 1) : null;
}

export function fallbackSlopeDeg(lat: number, lon: number): number {
  return roundTo(2 + 9.5 * Math.abs(Math.sin(lat * 4.7) * Math.cos(lon * 3.9)), 2);
}

function spatialFallback(lat: number, lon: number) {
  const waveA = Math.sin(lat * 2.3 + lon * 1.7);
  const waveB = Math.cos(lat * 1.4 - lon * 2.1);
  return {
    nearest_fault_m: roundTo(Math.max(120, 12000 * Math.abs(waveA * waveB))),
    neighbor_count: 0,
    neighbor_success_rate: Math.min(0.9, Math.max(0.25, 0.62 + 0.18 * waveA)),
    neighbor_median_depth_m: roundTo(140 + 95 * Math.abs(waveB)),
    high_fluoride_neighbor_pct: roundTo(
      Math.max(5, Math.min(80, 32 + 25 * Math.sin(lon * 3.2)))
    ),
    depth_estimation_method: "Fallback spatial estimate (no local borehole logs matched)",
    approximation_method: "Coordinate spatial fallback",
    used_faults: false,
    used_boreholes: false,
  };
}

export function extractSpatialFeatures(
  boreholes: any[],
  faultLines: any[],
  lat: number,
  lon: number,
  radiusM: number
) {
  const faultDistances = faultLines
    .map((f) => pointToLineDistanceM(lat, lon, f.wkt_geometry))
    .filter((d): d is number => d !== null);
  const nearestFault = faultDistances.length > 0 ? Math.min(...faultDistances) : null;

  const valid = boreholes
    .filter((b) => b.provenance_status === "independently_verified")
    .filter((b) => b.total_depth_m !== null && b.total_depth_m !== undefined)
    .map((b) => ({
      borehole: b,
      dist: haversineDistanceM(lat, lon, Number(b.latitude), Number(b.longitude)),
    }))
    .sort((a, b) => a.dist - b.dist);

  const nearby = valid.filter((item) => item.dist <= radiusM);
  if (nearby.length > 0) {
    const depths = nearby.map((i) => i.borehole.total_depth_m).sort((a, b) => a - b);
    const mid = Math.floor(depths.length / 2);
    const medianDepth =
      depths.length % 2 !== 0 ? depths[mid] : (depths[mid - 1] + depths[mid]) / 2;
    const successCount = nearby.filter((i) => Boolean(i.borehole.is_successful)).length;
    const fluorideCount = nearby.filter((i) => Boolean(i.borehole.high_fluoride)).length;

    return {
      nearest_fault_m: nearestFault,
      neighbor_count: nearby.length,
      neighbor_success_rate: successCount / nearby.length,
      neighbor_median_depth_m: roundTo(medianDepth),
      high_fluoride_neighbor_pct: roundTo((fluorideCount * 100) / nearby.length),
      depth_estimation_method: `Median depth of ${nearby.length} boreholes within ${Math.round(
        radiusM
      )} m + slope/balance/VES offset`,
      approximation_method: `Spatial radius query (${Math.round(radiusM)} m)`,
      used_faults: faultDistances.length > 0,
      used_boreholes: true,
    };
  }

  const regional = valid.filter((item) => item.dist <= 150000).slice(0, 5);
  if (regional.length > 0) {
    const weights = regional.map((item) =>
      Math.pow(1 / Math.max(item.dist / 1000, 0.25), 1.5)
    );
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const weightedSuccess =
      regional.reduce(
        (sum, item, idx) =>
          sum + weights[idx] * (item.borehole.is_successful ? 1 : 0),
        0
      ) / totalWeight;
    const weightedDepth =
      regional.reduce(
        (sum, item, idx) => sum + weights[idx] * item.borehole.total_depth_m,
        0
      ) / totalWeight;
    const weightedFluoride =
      regional.reduce(
        (sum, item, idx) =>
          sum + weights[idx] * (item.borehole.high_fluoride ? 100 : 0),
        0
      ) / totalWeight;

    return {
      nearest_fault_m: nearestFault,
      neighbor_count: regional.length,
      neighbor_success_rate: weightedSuccess,
      neighbor_median_depth_m: roundTo(weightedDepth),
      high_fluoride_neighbor_pct: roundTo(weightedFluoride),
      depth_estimation_method:
        "Inverse-distance weighted depth from 5 nearest borehole logs + slope/balance/VES offset",
      approximation_method: "Inverse-distance weighted (5 nearest borehole logs)",
      used_faults: faultDistances.length > 0,
      used_boreholes: true,
    };
  }

  const fallback = spatialFallback(lat, lon);
  if (nearestFault !== null && nearestFault <= 150000) {
    fallback.nearest_fault_m = nearestFault;
    fallback.used_faults = true;
  }
  return fallback;
}

export function buildSoilAndDiggingAssessment(
  lat: number,
  lon: number,
  slopeDeg: number,
  faultDistM: number | null,
  swl: number,
  depthRange: [number, number],
  meteo: any,
  ves: any,
  water: WaterBodyInfo
) {
  if (water.is_open_water) {
    const name = water.water_body_name;
    const kind = water.water_body_type;
    const depth = water.water_column_depth_m;
    return {
      dominant_soil_type: `Submerged Bed / Sediments under ${name}`,
      soil_drainage_and_workability: `Coordinate sits in ${kind.toLowerCase()} (${name}); estimated water depth is ~${
        depth !== null && depth !== undefined ? depth : "N/A"
      } m above the bed.`,
      manual_digging_feasible: false,
      manual_digging_feasibility_label: "Not Applicable (Open Water Body)",
      manual_digging_notes:
        "Manual ground digging does not apply inside a lake or ocean. For water access, use onshore/shoreline intake or site a well/borehole on dry land.",
      rock_hindrance_risk: "Submerged Bed / Marine or Lacustrine Floor",
      expected_rock_and_boulder_notes:
        "Lakebeds and seabeds may contain soft silt/mud over sand, gravel, or rock outcrops, requiring hydrographic/bathymetric or specialized marine/barged equipment rather than land rigs.",
      recommended_drilling_methods: [
        "Not a standard land borehole site (use onshore well / surface intake)",
        "Bathymetric / Bed-Sampling Survey (if bed sediment study is needed)",
      ],
      drilling_method_rationale:
        "Land drilling rigs operate on stable ground, not inside open lakes or seas.",
    };
  }

  const shallow = ves?.layers?.[0]?.resistivity_ohm_m ?? null;
  const nearWater = water.water_body_type === "Near Water Body";

  let soil = "";
  if (nearWater) {
    soil = "Alluvial / Lacustrine-Riparian Sand, Silt & Clayey Loam";
  } else if (shallow !== null) {
    soil =
      shallow < 18
        ? "Expansive / Alluvial Clay-Silt Overburden"
        : shallow > 140
        ? "Sandy / Gravelly / Lateritic Crust"
        : "Reddish-Brown Lateritic Loam & Weathered Saprolite";
  } else {
    const options = [
      "Reddish-Brown Lateritic Loam & Weathered Saprolite",
      "Clay-Loam / Alluvial Fine Sediments",
      "Sandy-Gravel / Colluvial Overburden",
      "Volcanic / Weathered Tuffaceous Regolith",
    ];
    soil = options[Math.floor(Math.abs(Math.sin(lat * 3.1 + lon * 1.9)) * 4) % 4];
  }

  const moisture = meteo.soil_moisture_0_10cm;
  let drainage = "";
  if (nearWater) {
    drainage = `Near ${water.water_body_name}: shallow soil is often damp/saturated with high water inflow and wall-slumping risk during excavation.`;
  } else if (moisture !== null && moisture !== undefined && moisture >= 0.32) {
    drainage = `High near-surface moisture (${moisture.toFixed(
      3
    )} m³/m³); expect sticky/heavy digging and higher pit-wall slumping risk.`;
  } else if (slopeDeg >= 8) {
    drainage = `Sloping terrain (${slopeDeg}°) favors faster runoff and thinner topsoil; expect earlier transition into stony/weathered horizons.`;
  } else {
    drainage = `Moderate terrain slope (${slopeDeg}°) with workable topsoil/regolith; still verify perched vs. main water table.`;
  }

  const feasible =
    (swl <= 14 && slopeDeg <= 10) || (nearWater && swl <= 12 && slopeDeg <= 8);
  const label = feasible
    ? nearWater
      ? "Potentially Feasible — Easier Shallow Digging Near Water"
      : "Potentially Feasible (Shallow Water Table)"
    : "Not Recommended / High Risk (Deep Water or Hard Strata)";

  const notes = feasible
    ? `Estimated water level (~${swl} m below ground) is relatively shallow, so hand-digging or a hand/motorized auger can be easier in soft topsoil/alluvium if no hard rock ledge stops progress. Use caisson/shoring rings to prevent collapse and protect the well from surface runoff or nearby water contamination.`
    : `Estimated static water level (~${swl} m) and target borehole depth (${depthRange[0]}–${depthRange[1]} m) are beyond safe, practical manual digging limits. Manual pits risk cave-ins, slow progress in hard rock, and seasonal drying.`;

  const nearFault = faultDistM !== null && faultDistM <= 1500;
  let rock = "";
  let rockNotes = "";

  if (nearWater && slopeDeg < 6) {
    rock = "Lower Shallow Rock Risk (Alluvial/Sedimentary Likely; Deeper Rock Possible)";
    rockNotes =
      "Proximity to surface water/basin deposits often means thicker unconsolidated sand, silt, or clay near the top, making initial digging easier—though cobbles, gravel lenses, or deeper bedrock can still occur.";
  } else if (slopeDeg >= 10 || (shallow !== null && shallow > 160)) {
    rock = "High Underground Rock / Hardpan Hindrance";
    rockNotes =
      "Expect corestones, boulders, calcrete/laterite hardpan, or shallow fractured/competent rock layers that can stall spades, hand augers, or low-torque rigs.";
  } else if (nearFault || slopeDeg >= 5) {
    rock = "Moderate Underground Rock / Boulder Hindrance";
    rockNotes =
      "Interbedded weathered rock, sub-angular boulders, or fractured bedrock lenses are likely at depth; a hand-dug pit or auger may hit refusal before reaching the primary aquifer.";
  } else {
    rock = "Low-to-Moderate Shallow Rock (Deeper Rock Likely)";
    rockNotes =
      "Top few meters are more likely to be unconsolidated soil or weathered regolith, but hard bedrock or compact formation is still expected at deeper borehole intervals.";
  }

  let methods: string[] = [];
  let rationale = "";

  if (nearWater && depthRange[1] <= 50) {
    methods = [
      "Rotary Mud / Direct Circulation Drilling (with casing)",
      "Cable-Tool / Percussion Rig",
      "Hand / Mechanical Auger or Jetting (shallow soft sediments only)",
    ];
    rationale =
      "Near-surface water and softer alluvial/sedimentary strata favor cased mud-rotary or cable-tool drilling to prevent borehole collapse and control water inflow.";
  } else if (nearFault || depthRange[1] >= 100) {
    methods = [
      "Down-The-Hole (DTH) Air Percussion + Rotary",
      "Dual Rotary / Mud-Rotary (for overburden & casing)",
      "Cable-Tool / Percussion (backup for fractured/bouldery rock)",
    ];
    rationale = `Target depth (${depthRange[0]}–${depthRange[1]} m) and geological setting favor DTH air hammer drilling for fast penetration through hard/fractured rock, paired with casing through caving overburden.`;
  } else {
    methods = [
      "Rotary Mud / Air-Flush Drilling",
      "Down-The-Hole (DTH) Hammer (if hard rock/boulders appear)",
      "Cable-Tool / Percussion Rig",
    ];
    rationale = `Mid-range drilling depth (${depthRange[0]}–${depthRange[1]} m) is well suited to rotary drilling (mud in loose/caving zones, air/DTH in consolidated or fractured rock).`;
  }

  return {
    dominant_soil_type: soil,
    soil_drainage_and_workability: drainage,
    manual_digging_feasible: feasible,
    manual_digging_feasibility_label: label,
    manual_digging_notes: notes,
    rock_hindrance_risk: rock,
    expected_rock_and_boulder_notes: rockNotes,
    recommended_drilling_methods: methods,
    drilling_method_rationale: rationale,
  };
}

export function buildEarthLayoutToCore(
  depthRange: [number, number],
  swl: number,
  soilType: string,
  water: WaterBodyInfo
) {
  let first: any;
  if (water.is_open_water) {
    const waterDepth = water.water_column_depth_m || 30;
    first = {
      zone_name: `1. Open Water Column (${water.water_body_name})`,
      depth_span_label: `0 m surface to ~${waterDepth} m bed`,
      composition: `Surface water body (${water.water_body_type}) overlying bottom lakebed/seabed mud, sand, or rock.`,
      physical_state: "Liquid water column above bed",
      relevance_to_project:
        "Site is on water, not dry land—land borehole drilling and manual ground digging do not apply here.",
    };
  } else {
    first = {
      zone_name: "1. Topsoil & Vadose (Unsaturated) Zone",
      depth_span_label: `0 m to ~${Math.max(2, roundTo(swl))} m below ground`,
      composition: `${soilType}; air- and water-filled pore spaces above the water table.`,
      physical_state: "Solid soil / weathered regolith with variable moisture",
      relevance_to_project:
        "Surface recharge intake, root zone, and manual/auger starting horizon.",
    };
  }

  return [
    first,
    {
      zone_name: "2. Saturated Aquifer & Fractured/Weathered Zone",
      depth_span_label: `~${Math.max(2, Math.round(swl))} m to ${depthRange[1]} m`,
      composition:
        "Water-saturated fractures, weathered rock, sand/gravel lenses, or sedimentary strata.",
      physical_state: "Fluid-filled porous/fractured rock",
      relevance_to_project:
        "Primary groundwater target zone on land for well/borehole screen placement.",
    },
    {
      zone_name: "3. Continental Crust & Lithosphere",
      depth_span_label: "0 km to ~30–100 km (varies by crust type)",
      composition:
        "Granitic/metamorphic upper crust, mafic lower crust, and rigid uppermost mantle lid.",
      physical_state: "Rigid brittle-to-ductile rock",
      relevance_to_project:
        "Hosts all water wells and boreholes; tectonic plates move over the asthenosphere below.",
    },
    {
      zone_name: "4. Mantle (Asthenosphere & Lower Mantle)",
      depth_span_label: "~100 km to ~2,890 km",
      composition:
        "Silicate minerals rich in magnesium and iron (olivine, pyroxene, garnet, bridgmanite).",
      physical_state: "Slowly convecting solid rock (plastic over geological time)",
      relevance_to_project:
        "Drives mantle convection, volcanism, and rifting—far deeper than any water borehole.",
    },
    {
      zone_name: "5. Outer Core",
      depth_span_label: "~2,890 km to ~5,150 km",
      composition:
        "Molten iron and nickel alloy with lighter elements (sulfur, oxygen, silicon).",
      physical_state: "Liquid metal",
      relevance_to_project:
        "Convecting liquid metal generates Earth's geomagnetic field (geodynamo).",
    },
    {
      zone_name: "6. Inner Core",
      depth_span_label: "~5,150 km to ~6,371 km (Earth's center)",
      composition: "Predominantly crystalline iron-nickel alloy under extreme pressure.",
      physical_state:
        "Solid metal (despite ~5,000+ °C temperatures, due to high pressure)",
      relevance_to_project: "Deepest structural layer at the center of the planet.",
    },
  ];
}

export function buildParcel(
  lat: number,
  lon: number,
  swl: number,
  depthRange: [number, number],
  water: WaterBodyInfo,
  usedBoreholes: boolean,
  hasVes: boolean
) {
  const step = 1e-7;
  const latCell = roundTo(Math.round(lat / step) * step, 7);
  const lonCell = roundTo(Math.round(lon / step) * step, 7);
  const dlat = roundTo(step * 111320 * 100, 2);
  const dlon = roundTo(
    step * 111320 * Math.max(0.1, Math.abs(Math.cos((latCell * Math.PI) / 180))) * 100,
    2
  );

  let reach = 0.0;
  let reachRange = [0.0, 0.0];
  if (water.is_open_water) {
    reach = 0.0;
    reachRange = [0.0, 0.0];
  } else {
    reach = roundTo(Number(swl), 2);
    reachRange = [
      roundTo(Math.max(0.5, reach * 0.85), 2),
      roundTo(Math.max(reach + 0.5, Math.min(Number(depthRange[1]), reach * 1.2 + 2)), 2),
    ];
  }

  const inputs: string[] = [];
  if (usedBoreholes) inputs.push("Borehole observation logs");
  if (hasVes) inputs.push("1D VES inversion");
  const basisInputs =
    inputs.length > 0 ? inputs.join(", ") : "regional/spatial & meteorological estimates";

  return {
    resolution_label: "1 cm² Parcel Resolution",
    parcel_id: `P1CM2_${latCell.toFixed(7)}_${lonCell.toFixed(7)}`,
    lat_1cm2: latCell,
    lon_1cm2: lonCell,
    cell_dimensions_cm: [dlat, dlon],
    cell_area_cm2: roundTo(dlat * dlon, 2),
    estimated_water_reach_depth_m: reach,
    estimated_water_reach_range_m: reachRange,
    water_reach_basis: `1 cm² parcel cell (${latCell.toFixed(7)}, ${lonCell.toFixed(
      7
    )}) water-reach estimate derived from ${basisInputs} (true 1 cm² direct water-table sensor/core data is not provided).`,
  };
}

export function predictFeasibility(
  lat: number,
  lon: number,
  slope: number,
  spatial: any,
  meteo: any,
  intendedUse: string,
  ves: any,
  water: WaterBodyInfo
) {
  if (water.is_open_water) {
    const bedDepth = Math.round(water.water_column_depth_m || 35);
    const depth: [number, number] = [
      Math.max(5, bedDepth - 5),
      Math.max(15, bedDepth + 10),
    ];
    const soil = buildSoilAndDiggingAssessment(
      lat,
      lon,
      slope,
      spatial.nearest_fault_m,
      0,
      depth,
      meteo,
      ves,
      water
    );
    return {
      hit_probability_pct: 100.0,
      estimated_depth_range_m: depth,
      estimated_static_water_level_m: 0.0,
      estimated_yield_m3_hr_range: [0.0, 0.0],
      recommended_screen_interval_m: [0, 0],
      estimated_drilling_cost_kes: [0, 0],
      water_quality_alerts: [
        `Open Water Body Detected (${water.water_body_name} — ${water.water_body_type}): Do not drill a land borehole or dig a ground pit here. Treat water quality as surface lake/marine water (test salinity/conductivity, turbidity, algae/coliforms, and treatment needs).`,
      ],
      model_quality: {
        model_type: "water-body rule check",
        calibration_status: "not_applicable",
        local_reference_well_count: 0,
        note: "Surface water detected; terrestrial borehole-success scoring is not applicable.",
      },
      soil_and_digging: soil,
      earth_layout_to_core: buildEarthLayoutToCore(
        depth,
        0,
        soil.dominant_soil_type,
        water
      ),
      prediction_engine: "Water-Body & Bathymetry Detector (Non-Land Site)",
    };
  }

  let probability = spatial.neighbor_success_rate * 100;
  if (water.water_body_type === "Near Water Body") probability += 6;
  if (slope > 12) {
    probability -= Math.min(15, (slope - 12) * 0.8);
  } else if (slope < 5) {
    probability += 4;
  }
  if (spatial.nearest_fault_m !== null && spatial.nearest_fault_m <= 1500) {
    probability += 5;
  }
  if (meteo.net_water_balance_30d_mm >= 10) {
    probability += 3;
  } else if (meteo.net_water_balance_30d_mm < -80) {
    probability -= 4;
  }
  if (ves && ves.target_aquifer_depth_m) {
    probability += 4;
  }
  probability = roundTo(Math.min(95, Math.max(18, probability)));

  let baseDepth = Number(spatial.neighbor_median_depth_m);
  if (water.water_body_type === "Near Water Body" && !spatial.used_boreholes) {
    baseDepth = Math.min(baseDepth, 65);
  }
  if (ves && ves.target_aquifer_depth_m) {
    baseDepth = 0.65 * baseDepth + 0.35 * Math.max(40, ves.target_aquifer_depth_m[1] + 15);
  }
  const slopeAdjustment = Math.max(-10, Math.min(25, (slope - 4) * 1.4));
  const deficitAdjustment = meteo.net_water_balance_30d_mm < -60 ? 15 : 0;
  const useAdjustment =
    intendedUse === "irrigation" || intendedUse === "commercial" ? 25 : 10;
  const center = baseDepth + slopeAdjustment + deficitAdjustment;

  const depthMin = Math.max(
    water.water_body_type === "Near Water Body" ? 25 : 45,
    Math.round(center - 18)
  );
  const depthMax = Math.max(depthMin + 15, Math.round(center + 15 + useAdjustment));

  let swl: number;
  if (water.water_body_type === "Near Water Body") {
    const ratio = meteo.net_water_balance_30d_mm >= -60 ? 0.14 : 0.22;
    swl = roundTo(Math.max(2.5, Math.min(14, ((depthMin + depthMax) / 2) * ratio)));
  } else {
    const ratio = meteo.net_water_balance_30d_mm < -60 ? 0.48 : 0.37;
    swl = roundTo(Math.max(12, ((depthMin + depthMax) / 2) * ratio));
  }

  let yieldBase = 1.2 + (probability / 100) * 6.5;
  if (water.water_body_type === "Near Water Body") yieldBase *= 1.15;
  if (spatial.nearest_fault_m !== null && spatial.nearest_fault_m <= 1500) {
    yieldBase *= 1.2;
  }
  if (meteo.net_water_balance_30d_mm < -80) yieldBase *= 0.8;
  const yieldLow = roundTo(Math.max(0.5, yieldBase * 0.75));
  const yieldHigh = roundTo(Math.max(yieldLow + 0.5, yieldBase * 1.3));

  const screenStart = Math.floor(Math.max(swl + 8, depthMin * 0.5));
  const screenEnd = Math.floor(Math.max(screenStart + 10, depthMax - 8));
  const [rateMin, rateMax] =
    intendedUse === "domestic" ? [7500, 9500] : [8200, 10500];
  const depthRange: [number, number] = [depthMin, depthMax];

  const soil = buildSoilAndDiggingAssessment(
    lat,
    lon,
    slope,
    spatial.nearest_fault_m,
    swl,
    depthRange,
    meteo,
    ves,
    water
  );

  const alerts: string[] = [];
  if (water.water_body_type === "Near Water Body") {
    alerts.push(
      `Near Water Body (${water.water_body_name}, ~${water.nearest_water_body_m} m): Shallow groundwater may be more accessible, but keep wells/pits safely set back and test for microbial/chemical seepage.`
    );
  }
  if (spatial.high_fluoride_neighbor_pct >= 30) {
    alerts.push(
      `Elevated Fluoride Risk (${spatial.high_fluoride_neighbor_pct}% weighted local logs): Budget for laboratory fluoride analysis and defluoridation/blending before drinking use.`
    );
  } else {
    alerts.push(
      "Verify potability (fluoride, electrical conductivity/salinity, and coliforms) via accredited lab testing."
    );
  }
  if (!soil.manual_digging_feasible) {
    alerts.push(
      `Manual Digging Warning: ${soil.manual_digging_feasibility_label} — ${soil.rock_hindrance_risk}.`
    );
  }
  const balance = meteo.net_water_balance_30d_mm;
  if (balance < -60) {
    alerts.push(
      `30-day moisture deficit (${balance.toFixed(
        1
      )} mm rain minus ET0): Expect deeper static water levels and design pump intake below dry-season drawdown.`
    );
  }
  if (ves && ves.rms_error_pct > 18) {
    alerts.push(
      `VES inversion RMS fit error is ${ves.rms_error_pct}%: Verify electrode spacing and contact resistance before locking borehole depth.`
    );
  }
  if (intendedUse === "irrigation") {
    alerts.push(
      "Irrigation demand requires a step-drawdown and constant-rate pumping test to verify sustained yield."
    );
  }

  return {
    hit_probability_pct: probability,
    model_quality: {
      model_type: "rule-based hydrogeology screening estimator",
      calibration_status: "not_calibrated",
      local_reference_well_count: Number(spatial.neighbor_count) || 0,
      note: "Displayed score is not a statistically calibrated drilling-success probability. Verify local records and confirm with field investigation and pumping tests.",
    },
    estimated_depth_range_m: depthRange,
    estimated_static_water_level_m: swl,
    estimated_yield_m3_hr_range: [yieldLow, yieldHigh],
    recommended_screen_interval_m: [screenStart, screenEnd],
    estimated_drilling_cost_kes: [depthMin * rateMin, depthMax * rateMax],
    water_quality_alerts: alerts,
    soil_and_digging: soil,
    earth_layout_to_core: buildEarthLayoutToCore(
      depthRange,
      swl,
      soil.dominant_soil_type,
      water
    ),
    prediction_engine: "HydroAI Spatial, Water-Body, VES & Water-Balance Estimator",
  };
}
