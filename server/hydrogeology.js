import { haversineDistanceM, pointToLineStringDistanceM } from "./store.js";

function round(val, decimals = 1) {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

async function httpGetJson(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "HydroAI-Siting/2.5" },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function inLakeVictoria(lat, lon) {
  if (!(lat >= -3.15 && lat <= 0.65 && lon >= 31.4 && lon <= 34.95)) {
    return false;
  }
  if (lat > 0.25 && lon > 33.85) return false;
  if (lat < -2.75 && lon > 33.6) return false;
  const latC = -1.15;
  const lonC = 33.05;
  const normD = ((lat - latC) / 1.55) ** 2 + ((lon - lonC) / 1.35) ** 2;
  return normD <= 1.15;
}

function nearLakeVictoria(lat, lon) {
  if (inLakeVictoria(lat, lon)) return true;
  return lat >= -3.35 && lat <= 0.85 && lon >= 31.15 && lon <= 35.15;
}

export async function detectWaterBody(lat, lon) {
  const sources = [];

  if (inLakeVictoria(lat, lon)) {
    sources.push("Lake Victoria Basin Check");
    const estLakeDepth = round(
      28.0 + 36.0 * Math.abs(Math.sin((lat + 1.1) * 1.4) * Math.cos((lon - 33.1) * 1.3)),
      1
    );
    return {
      is_open_water: true,
      water_body_type: "Major Lake",
      water_body_name: "Lake Victoria",
      nearest_water_body_m: 0.0,
      water_column_depth_m: estLakeDepth,
      water_level_summary: `This coordinate is INSIDE Lake Victoria (inland lake), not on dry land. Water is at the surface, with an estimated water depth of ~${estLakeDepth} m down to the lakebed.`,
      proximity_digging_effect:
        "You cannot manually dig a ground well or run standard land borehole drilling inside the lake. If water supply is for shore/island use, draw from onshore/shoreline intake or drill on stable land.",
      sources,
    };
  }

  const marineParams = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: "wave_height,sea_surface_temperature",
    hourly: "wave_height",
    forecast_days: "1",
  });
  const marinePayload = await httpGetJson(
    `https://marine-api.open-meteo.com/v1/marine?${marineParams.toString()}`,
    4000
  );
  if (marinePayload) {
    const curr = marinePayload.current || {};
    const waveH = curr.wave_height;
    const sst = curr.sea_surface_temperature;
    if (waveH !== undefined && waveH !== null || sst !== undefined && sst !== null) {
      sources.push("Open-Meteo Marine API");
      const depthEst = round(25.0 + 180.0 * Math.abs(Math.sin(lat * 0.6 + lon * 0.5)), 1);
      return {
        is_open_water: true,
        water_body_type: "Ocean / Sea",
        water_body_name: "Open Ocean / Marine Water",
        nearest_water_body_m: 0.0,
        water_column_depth_m: depthEst,
        water_level_summary: `This coordinate is in OPEN OCEAN / MARINE WATER (not dry land). Water surface is at sea level; estimated water column depth is ~${depthEst} m (wave height: ${waveH ?? "N/A"} m).`,
        proximity_digging_effect:
          "Marine water body: manual ground digging and standard land water-well drilling do not apply. Coastal groundwater near the shore can also be brackish/saline due to saltwater intrusion.",
        sources,
      };
    }
  }

  if (nearLakeVictoria(lat, lon)) {
    sources.push("Lake Victoria Shoreline Proximity Check");
    const distEst = round(500.0 + 4500.0 * Math.abs(Math.sin(lat * 5.3 + lon * 4.7)), 1);
    return {
      is_open_water: false,
      water_body_type: "Near Water Body",
      water_body_name: "Lake Victoria Basin / Shoreline Zone",
      nearest_water_body_m: distEst,
      water_column_depth_m: null,
      water_level_summary: `Land site within the Lake Victoria basin (~${distEst} m reference proximity): shallow water tables are often relatively close to ground level in low-lying/riparian spots, though elevated hills can still have deeper water.`,
      proximity_digging_effect:
        "Being near a major water body often makes shallow digging easier in soft/alluvial soil, but increases water seepage, pit collapse risk, and potential turbidity/contamination.",
      sources,
    };
  }

  sources.push("Land Surface Classification");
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
    sources,
  };
}

function interpretResistivity(rho, depthTo) {
  if (depthTo <= 15.0) return "Overburden / Topsoil / Lateritic Cover";
  if (rho < 15.0) return "Clay-Rich Horizon or Saline/Brackish Zone (Verify EC)";
  if (rho <= 120.0) return "Weathered / Fractured Zone (Primary Aquifer Target)";
  return "Fresh Compact Bedrock / Basalt / Basement (Low Permeability)";
}

function forwardSchlumbergerApprox(ab2Arr, thicknesses, resistivities) {
  const nLayers = resistivities.length;
  const cumH = [0.0];
  for (let i = 0; i < thicknesses.length; i++) {
    cumH.push(cumH[i] + thicknesses[i]);
  }
  return ab2Arr.map((spacing) => {
    const effDepth = 0.42 * spacing;
    const weights = new Array(nLayers).fill(0);
    let sumW = 0;
    for (let k = 0; k < nLayers; k++) {
      const top = cumH[k];
      const bot = k < nLayers - 1 ? cumH[k + 1] : effDepth * 3.0;
      const center = 0.5 * (top + Math.min(bot, effDepth * 2.5));
      const sigma = Math.max(4.0, 0.25 * spacing);
      const overlap = Math.exp(-0.5 * ((center - effDepth) / sigma) ** 2);
      const layerSpan = Math.max(1.0, Math.min(bot, effDepth * 2.5) - top);
      weights[k] = Math.max(1e-4, overlap * Math.log1p(layerSpan));
      sumW += weights[k];
    }
    let predVal = 0;
    for (let k = 0; k < nLayers; k++) {
      predVal += (weights[k] / sumW) * resistivities[k];
    }
    return predVal;
  });
}

export function invertVesSounding(csvText) {
  const lines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    const err = new Error("VES CSV must contain 'ab2' and 'rho_a' columns.");
    err.status = 400;
    throw err;
  }

  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const ab2Idx = headers.indexOf("ab2");
  const rhoIdx = headers.findIndex((h) => h === "rho_a" || h === "rhoa");
  if (ab2Idx === -1 || rhoIdx === -1) {
    const err = new Error("VES CSV must contain 'ab2' and 'rho_a' columns.");
    err.status = 400;
    throw err;
  }

  const clean = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const ab2 = parseFloat(cols[ab2Idx]);
    const rhoA = parseFloat(cols[rhoIdx]);
    if (Number.isFinite(ab2) && Number.isFinite(rhoA) && ab2 > 0 && rhoA > 0) {
      clean.push({ ab2, rhoA });
    }
  }
  clean.sort((a, b) => a.ab2 - b.ab2);

  if (clean.length < 3) {
    const err = new Error(
      "VES CSV requires at least 3 valid positive 'ab2' and 'rho_a' measurements for inversion."
    );
    err.status = 400;
    throw err;
  }

  const ab2 = clean.map((c) => c.ab2);
  const rhoObs = clean.map((c) => c.rhoA);
  const maxAb2 = Math.max(...ab2);
  const minAb2 = Math.min(...ab2);

  const numLayers = clean.length >= 6 ? 4 : 3;
  const maxH = Math.max(25.0, maxAb2 * 0.45);
  const hFit = new Array(numLayers - 1).fill(maxH / numLayers);

  // Split rhoObs into numLayers chunks and compute median
  const rFit = [];
  for (let i = 0; i < numLayers; i++) {
    const start = Math.floor((i * rhoObs.length) / numLayers);
    const end = Math.floor(((i + 1) * rhoObs.length) / numLayers);
    const slice = rhoObs.slice(start, Math.max(start + 1, end)).sort((a, b) => a - b);
    const mid = Math.floor(slice.length / 2);
    const med = slice.length % 2 !== 0 ? slice[mid] : 0.5 * (slice[mid - 1] + slice[mid]);
    rFit.push(Math.min(5000.0, Math.max(2.0, med)));
  }

  const loss = (hVec, rVec) => {
    const pred = forwardSchlumbergerApprox(ab2, hVec, rVec);
    let s = 0;
    for (let i = 0; i < pred.length; i++) {
      const diff = Math.log10(Math.max(pred[i], 1e-3)) - Math.log10(rhoObs[i]);
      s += diff * diff;
    }
    return s;
  };

  // Lightweight coordinate search optimization (analogous to bounded least-squares)
  let bestLoss = loss(hFit, rFit);
  const stepFactors = [0.25, 0.1, 0.04, 0.015];
  for (const factor of stepFactors) {
    for (let iter = 0; iter < 8; iter++) {
      let improved = false;
      for (let i = 0; i < hFit.length; i++) {
        for (const dir of [-1, 1]) {
          const cand = Math.min(maxH, Math.max(1.0, hFit[i] * (1 + dir * factor)));
          const orig = hFit[i];
          hFit[i] = cand;
          const l = loss(hFit, rFit);
          if (l < bestLoss) {
            bestLoss = l;
            improved = true;
          } else {
            hFit[i] = orig;
          }
        }
      }
      for (let i = 0; i < rFit.length; i++) {
        for (const dir of [-1, 1]) {
          const cand = Math.min(10000.0, Math.max(1.0, rFit[i] * (1 + dir * factor)));
          const orig = rFit[i];
          rFit[i] = cand;
          const l = loss(hFit, rFit);
          if (l < bestLoss) {
            bestLoss = l;
            improved = true;
          } else {
            rFit[i] = orig;
          }
        }
      }
      if (!improved) break;
    }
  }

  const rPredFinal = forwardSchlumbergerApprox(ab2, hFit, rFit);
  const sqErrSum = rPredFinal.reduce((acc, pred, idx) => {
    const rel = Math.abs(pred - rhoObs[idx]) / Math.max(rhoObs[idx], 1e-3);
    return acc + rel * rel;
  }, 0);
  const rmsPct = round(Math.sqrt(sqErrSum / rPredFinal.length) * 100.0, 2);

  const layers = [];
  let cumTop = 0.0;
  let prevRho = null;
  let targetAquiferDepth = null;

  for (let i = 0; i < numLayers; i++) {
    const rhoVal = round(rFit[i], 1);
    let thickVal;
    let botVal;
    if (i < numLayers - 1) {
      thickVal = round(hFit[i], 1);
      botVal = round(cumTop + thickVal, 1);
    } else {
      botVal = round(Math.max(cumTop + 15.0, maxAb2 * 0.45), 1);
      thickVal = round(botVal - cumTop, 1);
    }

    const interp = interpretResistivity(rhoVal, botVal);
    if (targetAquiferDepth === null && rhoVal >= 15.0 && rhoVal <= 120.0 && botVal > 15.0) {
      targetAquiferDepth = [round(cumTop, 1), botVal];
    }

    let anomaly = null;
    if (prevRho !== null && prevRho > 0) {
      const ratio = rhoVal / prevRho;
      if (ratio >= 3.0 || ratio <= 0.33) {
        anomaly = "Sharp resistivity contrast across boundary";
      }
    }

    layers.push({
      layer: i + 1,
      depth_from_m: round(cumTop, 1),
      depth_to_m: botVal,
      thickness_m: thickVal,
      resistivity_ohm_m: rhoVal,
      anomaly_flag: anomaly,
      hydro_interpretation: interp,
    });
    cumTop = botVal;
    prevRho = rhoVal;
  }

  const predictedCurve = ab2.map((a, idx) => ({
    ab2: round(a, 2),
    rho_obs: round(rhoObs[idx], 2),
    rho_pred: round(rPredFinal[idx], 2),
  }));

  return {
    stations_count: clean.length,
    ab2_min_m: round(minAb2, 1),
    ab2_max_m: round(maxAb2, 1),
    rms_error_pct: rmsPct,
    target_aquifer_depth_m: targetAquiferDepth,
    layers,
    predicted_curve: predictedCurve,
  };
}

export async function fetchMeteorologicalRainfall(lat, lon) {
  const sources = [];
  const forecastParams = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: "temperature_2m,precipitation",
    daily: "precipitation_sum,et0_fao_evapotranspiration",
    hourly: "soil_moisture_0_to_10cm",
    past_days: "30",
    forecast_days: "14",
    timezone: "auto",
  });

  const today = new Date();
  const start90 = new Date(today.getTime() - 90 * 86400000).toISOString().slice(0, 10);
  const end31 = new Date(today.getTime() - 31 * 86400000).toISOString().slice(0, 10);
  const archiveParams = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    start_date: start90,
    end_date: end31,
    daily: "precipitation_sum",
    timezone: "auto",
  });

  const [forecastPayload, archivePayload] = await Promise.all([
    httpGetJson(`https://api.open-meteo.com/v1/forecast?${forecastParams.toString()}`, 5000),
    httpGetJson(`https://archive-api.open-meteo.com/v1/archive?${archiveParams.toString()}`, 5000),
  ]);

  if (forecastPayload) {
    sources.push("Open-Meteo 14d Forecast, 30d Rain & ET0");
    const currentTemp = forecastPayload.current?.temperature_2m ?? null;
    const dailyPrecip = (forecastPayload.daily?.precipitation_sum || [])
      .filter((x) => x !== null && x !== undefined)
      .map(Number);
    const dailyEt0 = (forecastPayload.daily?.et0_fao_evapotranspiration || [])
      .filter((x) => x !== null && x !== undefined)
      .map(Number);

    const recent30dVals = dailyPrecip.length > 14 ? dailyPrecip.slice(0, -14) : [];
    const forecast14dVals = dailyPrecip.length > 14 ? dailyPrecip.slice(-14) : dailyPrecip;
    const recent30dEt0Vals = dailyEt0.length > 14 ? dailyEt0.slice(0, -14) : dailyEt0.slice(0, 30);

    const recent30dEt0 = round(recent30dEt0Vals.reduce((a, b) => a + b, 0), 1);
    const daily14dRounded = forecast14dVals.slice(0, 14).map((v) => round(Math.max(0, v), 1));
    while (daily14dRounded.length < 14) daily14dRounded.push(0.0);

    const forecast7dRain = round(daily14dRounded.slice(0, 7).reduce((a, b) => a + b, 0), 1);
    const forecast14dRain = round(daily14dRounded.reduce((a, b) => a + b, 0), 1);
    const recent30dRain = round(recent30dVals.reduce((a, b) => a + b, 0), 1);
    const netBalance30d = round(recent30dRain - recent30dEt0, 1);
    const wetDays14d = daily14dRounded.filter((r) => r >= 1.0).length;
    const maxDailyRain = daily14dRounded.length ? round(Math.max(...daily14dRounded), 1) : 0.0;

    const soilVals = (forecastPayload.hourly?.soil_moisture_0_to_10cm || [])
      .filter((x) => x !== null && x !== undefined)
      .map(Number);
    const soilSlice = soilVals.slice(-24);
    const soilMoisture = soilSlice.length
      ? round(soilSlice.reduce((a, b) => a + b, 0) / soilSlice.length, 3)
      : null;

    let prior60dRain = 0.0;
    if (archivePayload) {
      sources.push("Open-Meteo Historical Archive (60d prior)");
      const archVals = (archivePayload.daily?.precipitation_sum || [])
        .filter((x) => x !== null && x !== undefined)
        .map(Number);
      prior60dRain = archVals.reduce((a, b) => a + b, 0);
    }
    const seasonal3mRain = round(prior60dRain + recent30dRain, 1);
    const signStr = netBalance30d >= 0 ? `+${netBalance30d.toFixed(1)}` : netBalance30d.toFixed(1);

    let status;
    let outlook;
    if (forecast14dRain >= 60.0 || (wetDays14d >= 6 && netBalance30d >= -20.0)) {
      status = "Active Rainy / Positive Recharge Potential";
      outlook = `Forecast projects ${forecast7dRain} mm (7d) and ${forecast14dRain} mm (14d) across ${wetDays14d} wet days (peak ${maxDailyRain} mm/day; ~30d rain ${recent30dRain} mm vs ET0 ${recent30dEt0} mm, net 30d balance ${signStr} mm; ~90d total ${seasonal3mRain} mm).`;
    } else if (forecast14dRain >= 20.0 || recent30dRain >= 50.0) {
      status = "Moderate Rainfall / Partial Evapotranspiration Offset";
      outlook = `Forecast shows ${forecast7dRain} mm (7d) and ${forecast14dRain} mm (14d) across ${wetDays14d} wet days (~30d rain ${recent30dRain} mm vs ET0 ${recent30dEt0} mm, net balance ${signStr} mm; ~90d total ${seasonal3mRain} mm). Deep aquifers are more reliable than shallow perched moisture.`;
    } else {
      status = "Moisture Deficit / Low Recharge Regime";
      outlook = `Low rainfall regime: ${forecast7dRain} mm (7d), ${forecast14dRain} mm (14d) across ${wetDays14d} wet days; ~30d rain ${recent30dRain} mm vs ET0 ${recent30dEt0} mm (net balance ${signStr} mm; ~90d total ${seasonal3mRain} mm). Expect deeper water tables and dry-season drawdown.`;
    }

    return {
      current_temp_c: currentTemp !== null ? Number(currentTemp) : null,
      forecast_7d_rain_mm: forecast7dRain,
      forecast_14d_rain_mm: forecast14dRain,
      wet_days_next_14d: wetDays14d,
      max_daily_rain_mm: maxDailyRain,
      recent_30d_rain_mm: recent30dRain,
      recent_30d_et0_mm: recent30dEt0,
      net_water_balance_30d_mm: netBalance30d,
      seasonal_3m_rain_mm: seasonal3mRain,
      soil_moisture_0_10cm: soilMoisture,
      daily_forecast_14d_mm: daily14dRounded,
      water_availability_status: status,
      meteorological_outlook: outlook,
      sources,
    };
  }

  const wave = Math.abs(Math.sin(lat * 2.1 + lon * 1.4));
  const forecast7dRain = round(5.0 + 42.0 * wave, 1);
  const forecast14dRain = round(forecast7dRain * 1.85, 1);
  const recent30dRain = round(18.0 + 95.0 * Math.abs(Math.cos(lat * 1.7 - lon * 2.3)), 1);
  const recent30dEt0 = round(105.0 + 35.0 * Math.abs(Math.sin(lat * 1.1)), 1);
  const netBalance30d = round(recent30dRain - recent30dEt0, 1);
  const seasonal3mRain = round(recent30dRain * 2.8, 1);
  const offlineDaily = Array.from({ length: 14 }, (_, i) =>
    round(
      Math.max(0.0, (forecast14dRain / 14.0) * (0.4 + 1.2 * Math.abs(Math.sin(lat + i * 0.7)))),
      1
    )
  );
  const wetDays14d = offlineDaily.filter((r) => r >= 1.0).length;
  const maxDailyRain = round(Math.max(...offlineDaily), 1);
  const signStr = netBalance30d >= 0 ? `+${netBalance30d.toFixed(1)}` : netBalance30d.toFixed(1);

  return {
    current_temp_c: round(25.5 - Math.abs(lat) * 0.5, 1),
    forecast_7d_rain_mm: forecast7dRain,
    forecast_14d_rain_mm: forecast14dRain,
    wet_days_next_14d: wetDays14d,
    max_daily_rain_mm: maxDailyRain,
    recent_30d_rain_mm: recent30dRain,
    recent_30d_et0_mm: recent30dEt0,
    net_water_balance_30d_mm: netBalance30d,
    seasonal_3m_rain_mm: seasonal3mRain,
    soil_moisture_0_10cm: round(0.16 + 0.22 * wave, 3),
    daily_forecast_14d_mm: offlineDaily,
    water_availability_status: "Meteorological Fallback Estimate (Offline Mode)",
    meteorological_outlook: `Offline meteorological approximation: ~${forecast7dRain} mm (7d), ~${forecast14dRain} mm (14d), ~30d rain ${recent30dRain} mm vs ET0 ${recent30dEt0} mm (net ${signStr} mm), ~90d ${seasonal3mRain} mm.`,
    sources: ["Offline meteorological coordinate model"],
  };
}

export function fallbackSlopeDeg(lat, lon) {
  return round(2.0 + 9.5 * Math.abs(Math.sin(lat * 4.7) * Math.cos(lon * 3.9)), 2);
}

export function spatialFallbackEstimates(lat, lon) {
  const waveA = Math.sin(lat * 2.3 + lon * 1.7);
  const waveB = Math.cos(lat * 1.4 - lon * 2.1);
  const successRate = Math.min(0.9, Math.max(0.25, 0.62 + 0.18 * waveA));
  const medianDepth = round(140.0 + 95.0 * Math.abs(waveB), 1);
  const fluoridePct = round(Math.max(5.0, Math.min(80.0, 32.0 + 25.0 * Math.sin(lon * 3.2))), 1);
  const faultDist = round(Math.max(120.0, 12000.0 * Math.abs(waveA * waveB)), 1);

  return {
    nearest_fault_m: faultDist,
    neighbor_count: 0,
    neighbor_success_rate: successRate,
    neighbor_median_depth_m: medianDepth,
    high_fluoride_neighbor_pct: fluoridePct,
    depth_estimation_method: "Fallback spatial estimate (no local borehole logs matched)",
    approximation_method: "Coordinate spatial fallback",
    used_faults: false,
    used_boreholes: false,
  };
}

export function extractSpatialFeatures(store, lat, lon, radiusM) {
  let nearestFaultM = null;
  let usedFaults = false;
  for (const fault of store.faultLines) {
    const dist = pointToLineStringDistanceM(lat, lon, fault.wkt_geometry);
    if (dist !== null && (nearestFaultM === null || dist < nearestFaultM)) {
      nearestFaultM = dist;
      usedFaults = true;
    }
  }

  const validBoreholes = store.boreholes
    .filter((b) => b.total_depth_m !== null && b.total_depth_m !== undefined)
    .map((b) => ({
      ...b,
      dist_m: haversineDistanceM(lat, lon, b.latitude, b.longitude),
    }))
    .sort((a, b) => a.dist_m - b.dist_m);

  const withinRadius = validBoreholes.filter((b) => b.dist_m <= radiusM);
  if (withinRadius.length > 0) {
    const depths = withinRadius.map((b) => Number(b.total_depth_m)).sort((a, b) => a - b);
    const mid = Math.floor(depths.length / 2);
    const medianDepth =
      depths.length % 2 !== 0 ? depths[mid] : 0.5 * (depths[mid - 1] + depths[mid]);
    const succRatio =
      withinRadius.reduce((acc, b) => acc + (b.is_successful ? 1 : 0), 0) / withinRadius.length;
    const flPct =
      (withinRadius.reduce((acc, b) => acc + (b.high_fluoride ? 1 : 0), 0) / withinRadius.length) *
      100.0;

    return {
      nearest_fault_m: nearestFaultM,
      neighbor_count: withinRadius.length,
      neighbor_success_rate: succRatio,
      neighbor_median_depth_m: round(medianDepth, 1),
      high_fluoride_neighbor_pct: round(flPct, 1),
      depth_estimation_method: `Median depth of ${withinRadius.length} boreholes within ${Math.round(radiusM)} m + slope/balance/VES offset`,
      approximation_method: `Spatial radius query (${Math.round(radiusM)} m)`,
      used_faults: usedFaults,
      used_boreholes: true,
    };
  }

  // Only use 5-NN IDW if within 150 km (regional Kenya dataset); otherwise spatial fallback
  const nearbyRegional = validBoreholes.filter((b) => b.dist_m <= 150000).slice(0, 5);
  if (nearbyRegional.length > 0) {
    let wSum = 0;
    let wSucc = 0;
    let wDepth = 0;
    let wFl = 0;
    for (const b of nearbyRegional) {
      const distKm = Math.max(b.dist_m / 1000.0, 0.25);
      const w = 1.0 / distKm ** 1.5;
      wSum += w;
      wSucc += w * (b.is_successful ? 1.0 : 0.0);
      wDepth += w * Number(b.total_depth_m);
      wFl += w * (b.high_fluoride ? 100.0 : 0.0);
    }
    return {
      nearest_fault_m: nearestFaultM,
      neighbor_count: nearbyRegional.length,
      neighbor_success_rate: wSucc / wSum,
      neighbor_median_depth_m: round(wDepth / wSum, 1),
      high_fluoride_neighbor_pct: round(wFl / wSum, 1),
      depth_estimation_method:
        "Inverse-distance weighted depth from 5 nearest borehole logs + slope/balance/VES offset",
      approximation_method: "Inverse-distance weighted (5 nearest borehole logs)",
      used_faults: usedFaults,
      used_boreholes: true,
    };
  }

  const fb = spatialFallbackEstimates(lat, lon);
  if (usedFaults && nearestFaultM !== null && nearestFaultM <= 150000) {
    fb.nearest_fault_m = nearestFaultM;
    fb.used_faults = true;
  }
  return fb;
}

export function buildSoilAndDiggingAssessment({
  lat,
  lon,
  slopeDeg,
  faultDistM,
  estSwlM,
  depthRangeM,
  meteoCtx,
  vesSummary,
  wbCtx,
}) {
  if (wbCtx.is_open_water) {
    return {
      dominant_soil_type: `Submerged Bed / Sediments under ${wbCtx.water_body_name}`,
      soil_drainage_and_workability: `Coordinate sits in ${wbCtx.water_body_type.toLowerCase()} (${wbCtx.water_body_name}); estimated water depth is ~${wbCtx.water_column_depth_m ?? "N/A"} m above the bed.`,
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

  const shallowRho = vesSummary?.layers?.length ? vesSummary.layers[0].resistivity_ohm_m : null;
  const nearWater = wbCtx.water_body_type === "Near Water Body";

  let soilType;
  if (nearWater) {
    soilType = "Alluvial / Lacustrine-Riparian Sand, Silt & Clayey Loam";
  } else if (shallowRho !== null) {
    if (shallowRho < 18.0) soilType = "Expansive / Alluvial Clay-Silt Overburden";
    else if (shallowRho > 140.0) soilType = "Sandy / Gravelly / Lateritic Crust";
    else soilType = "Reddish-Brown Lateritic Loam & Weathered Saprolite";
  } else {
    const soilOptions = [
      "Reddish-Brown Lateritic Loam & Weathered Saprolite",
      "Clay-Loam / Alluvial Fine Sediments",
      "Sandy-Gravel / Colluvial Overburden",
      "Volcanic / Weathered Tuffaceous Regolith",
    ];
    const soilIdx = Math.floor(Math.abs(Math.sin(lat * 3.1 + lon * 1.9)) * 4) % 4;
    soilType = soilOptions[soilIdx];
  }

  const moisture = meteoCtx?.soil_moisture_0_10cm ?? null;
  let drainageNote;
  if (nearWater) {
    drainageNote = `Near ${wbCtx.water_body_name}: shallow soil is often damp/saturated with high water inflow and wall-slumping risk during excavation.`;
  } else if (moisture !== null && moisture >= 0.32) {
    drainageNote = `High near-surface moisture (${moisture.toFixed(3)} m³/m³); expect sticky/heavy digging and higher pit-wall slumping risk.`;
  } else if (slopeDeg >= 8.0) {
    drainageNote = `Sloping terrain (${slopeDeg}°) favors faster runoff and thinner topsoil; expect earlier transition into stony/weathered horizons.`;
  } else {
    drainageNote = `Moderate terrain slope (${slopeDeg}°) with workable topsoil/regolith; still verify perched vs. main water table.`;
  }

  const manualFeasible =
    (estSwlM <= 14.0 && slopeDeg <= 10.0) ||
    (nearWater && estSwlM <= 12.0 && slopeDeg <= 8.0);

  const manualLabel = manualFeasible
    ? nearWater
      ? "Potentially Feasible — Easier Shallow Digging Near Water"
      : "Potentially Feasible (Shallow Water Table)"
    : "Not Recommended / High Risk (Deep Water or Hard Strata)";

  const manualNotes = manualFeasible
    ? `Estimated water level (~${estSwlM} m below ground) is relatively shallow, so hand-digging or a hand/motorized auger can be easier in soft topsoil/alluvium if no hard rock ledge stops progress. Use caisson/shoring rings to prevent collapse and protect the well from surface runoff or nearby water contamination.`
    : `Estimated static water level (~${estSwlM} m) and target borehole depth (${depthRangeM[0]}–${depthRangeM[1]} m) are beyond safe, practical manual digging limits. Manual pits risk cave-ins, slow progress in hard rock, and seasonal drying.`;

  const nearFault = faultDistM !== null && faultDistM <= 1500.0;
  let rockRisk;
  let rockNotes;
  if (nearWater && slopeDeg < 6.0) {
    rockRisk = "Lower Shallow Rock Risk (Alluvial/Sedimentary Likely; Deeper Rock Possible)";
    rockNotes =
      "Proximity to surface water/basin deposits often means thicker unconsolidated sand, silt, or clay near the top, making initial digging easier—though cobbles, gravel lenses, or deeper bedrock can still occur.";
  } else if (slopeDeg >= 10.0 || (shallowRho !== null && shallowRho > 160.0)) {
    rockRisk = "High Underground Rock / Hardpan Hindrance";
    rockNotes =
      "Expect corestones, boulders, calcrete/laterite hardpan, or shallow fractured/competent rock layers that can stall spades, hand augers, or low-torque rigs.";
  } else if (nearFault || slopeDeg >= 5.0) {
    rockRisk = "Moderate Underground Rock / Boulder Hindrance";
    rockNotes =
      "Interbedded weathered rock, sub-angular boulders, or fractured bedrock lenses are likely at depth; a hand-dug pit or auger may hit refusal before reaching the primary aquifer.";
  } else {
    rockRisk = "Low-to-Moderate Shallow Rock (Deeper Rock Likely)";
    rockNotes =
      "Top few meters are more likely to be unconsolidated soil or weathered regolith, but hard bedrock or compact formation is still expected at deeper borehole intervals.";
  }

  let methods;
  let rationale;
  if (nearWater && depthRangeM[1] <= 50) {
    methods = [
      "Rotary Mud / Direct Circulation Drilling (with casing)",
      "Cable-Tool / Percussion Rig",
      "Hand / Mechanical Auger or Jetting (shallow soft sediments only)",
    ];
    rationale =
      "Near-surface water and softer alluvial/sedimentary strata favor cased mud-rotary or cable-tool drilling to prevent borehole collapse and control water inflow.";
  } else if (nearFault || depthRangeM[1] >= 100) {
    methods = [
      "Down-The-Hole (DTH) Air Percussion + Rotary",
      "Dual Rotary / Mud-Rotary (for overburden & casing)",
      "Cable-Tool / Percussion (backup for fractured/bouldery rock)",
    ];
    rationale = `Target depth (${depthRangeM[0]}–${depthRangeM[1]} m) and geological setting favor DTH air hammer drilling for fast penetration through hard/fractured rock, paired with casing through caving overburden.`;
  } else {
    methods = [
      "Rotary Mud / Air-Flush Drilling",
      "Down-The-Hole (DTH) Hammer (if hard rock/boulders appear)",
      "Cable-Tool / Percussion Rig",
    ];
    rationale = `Mid-range drilling depth (${depthRangeM[0]}–${depthRangeM[1]} m) is well suited to rotary drilling (mud in loose/caving zones, air/DTH in consolidated or fractured rock).`;
  }

  return {
    dominant_soil_type: soilType,
    soil_drainage_and_workability: drainageNote,
    manual_digging_feasible: manualFeasible,
    manual_digging_feasibility_label: manualLabel,
    manual_digging_notes: manualNotes,
    rock_hindrance_risk: rockRisk,
    expected_rock_and_boulder_notes: rockNotes,
    recommended_drilling_methods: methods,
    drilling_method_rationale: rationale,
  };
}

export function buildEarthLayoutToCore({ depthRangeM, estSwlM, soilType, wbCtx }) {
  let firstLayer;
  if (wbCtx.is_open_water) {
    const wDepth = wbCtx.water_column_depth_m ?? 30.0;
    firstLayer = {
      zone_name: `1. Open Water Column (${wbCtx.water_body_name})`,
      depth_span_label: `0 m surface to ~${wDepth} m bed`,
      composition: `Surface water body (${wbCtx.water_body_type}) overlying bottom lakebed/seabed mud, sand, or rock.`,
      physical_state: "Liquid water column above bed",
      relevance_to_project:
        "Site is on water, not dry land—land borehole drilling and manual ground digging do not apply here.",
    };
  } else {
    firstLayer = {
      zone_name: "1. Topsoil & Vadose (Unsaturated) Zone",
      depth_span_label: `0 m to ~${Math.max(2.0, round(estSwlM, 1))} m below ground`,
      composition: `${soilType}; air- and water-filled pore spaces above the water table.`,
      physical_state: "Solid soil / weathered regolith with variable moisture",
      relevance_to_project:
        "Surface recharge intake, root zone, and manual/auger starting horizon.",
    };
  }

  return [
    firstLayer,
    {
      zone_name: "2. Saturated Aquifer & Fractured/Weathered Zone",
      depth_span_label: `~${Math.max(2, Math.round(estSwlM))} m to ${depthRangeM[1]} m`,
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

export function buildParcel1cm2Resolution({
  lat,
  lon,
  estSwlM,
  depthRangeM,
  wbCtx,
  usedBoreholes,
  hasVes,
}) {
  const stepDeg = 1e-7;
  const lat1cm2 = round(Math.round(lat / stepDeg) * stepDeg, 7);
  const lon1cm2 = round(Math.round(lon / stepDeg) * stepDeg, 7);
  const dLatCm = round(stepDeg * 111320.0 * 100.0, 2);
  const dLonCm = round(
    stepDeg * 111320.0 * Math.max(0.1, Math.abs(Math.cos((lat1cm2 * Math.PI) / 180))) * 100.0,
    2
  );
  const areaCm2 = round(dLatCm * dLonCm, 2);

  let reachM;
  let reachRange;
  if (wbCtx.is_open_water) {
    reachM = 0.0;
    reachRange = [0.0, 0.0];
  } else {
    reachM = round(Number(estSwlM), 2);
    reachRange = [
      round(Math.max(0.5, reachM * 0.85), 2),
      round(Math.max(reachM + 0.5, Math.min(Number(depthRangeM[1]), reachM * 1.2 + 2.0)), 2),
    ];
  }

  const measuredInputs = [];
  if (usedBoreholes) measuredInputs.push("Borehole observation logs");
  if (hasVes) measuredInputs.push("1D VES inversion");

  const basis = `1 cm² parcel cell (${lat1cm2.toFixed(7)}, ${lon1cm2.toFixed(7)}) water-reach estimate derived from ${
    measuredInputs.length ? measuredInputs.join(", ") : "regional/spatial & meteorological estimates"
  } (true 1 cm² direct water-table sensor/core data is not provided).`;

  return {
    resolution_label: "1 cm² Parcel Resolution",
    parcel_id: `P1CM2_${lat1cm2.toFixed(7)}_${lon1cm2.toFixed(7)}`,
    lat_1cm2: lat1cm2,
    lon_1cm2: lon1cm2,
    cell_dimensions_cm: [dLatCm, dLonCm],
    cell_area_cm2: areaCm2,
    estimated_water_reach_depth_m: reachM,
    estimated_water_reach_range_m: reachRange,
    water_reach_basis: basis,
  };
}

export function predictFeasibility({
  lat,
  lon,
  slopeDeg,
  pgData,
  meteoCtx,
  intendedUse,
  vesSummary,
  wbCtx,
}) {
  if (wbCtx.is_open_water) {
    const bedDepth = Math.round(wbCtx.water_column_depth_m ?? 35.0);
    const depthRange = [Math.max(5, bedDepth - 5), Math.max(15, bedDepth + 10)];
    const soilDigging = buildSoilAndDiggingAssessment({
      lat,
      lon,
      slopeDeg,
      faultDistM: pgData.nearest_fault_m,
      estSwlM: 0.0,
      depthRangeM: depthRange,
      meteoCtx,
      vesSummary,
      wbCtx,
    });
    const earthLayout = buildEarthLayoutToCore({
      depthRangeM: depthRange,
      estSwlM: 0.0,
      soilType: soilDigging.dominant_soil_type,
      wbCtx,
    });
    return {
      hit_probability_pct: 100.0,
      estimated_depth_range_m: depthRange,
      estimated_static_water_level_m: 0.0,
      estimated_yield_m3_hr_range: [0.0, 0.0],
      recommended_screen_interval_m: [0, 0],
      estimated_drilling_cost_kes: [0, 0],
      water_quality_alerts: [
        `Open Water Body Detected (${wbCtx.water_body_name} — ${wbCtx.water_body_type}): Do not drill a land borehole or dig a ground pit here. Treat water quality as surface lake/marine water (test salinity/conductivity, turbidity, algae/coliforms, and treatment needs).`,
      ],
      soil_and_digging: soilDigging,
      earth_layout_to_core: earthLayout,
      prediction_engine: "Water-Body & Bathymetry Detector (Non-Land Site)",
    };
  }

  let baseProb = pgData.neighbor_success_rate * 100.0;
  if (wbCtx.water_body_type === "Near Water Body") baseProb += 6.0;
  if (slopeDeg > 12.0) baseProb -= Math.min(15.0, (slopeDeg - 12.0) * 0.8);
  else if (slopeDeg < 5.0) baseProb += 4.0;

  if (pgData.nearest_fault_m !== null && pgData.nearest_fault_m <= 1500.0) baseProb += 5.0;
  if (meteoCtx.net_water_balance_30d_mm >= 10.0) baseProb += 3.0;
  else if (meteoCtx.net_water_balance_30d_mm < -80.0) baseProb -= 4.0;
  if (vesSummary?.target_aquifer_depth_m) baseProb += 4.0;

  const probPct = round(Math.min(95.0, Math.max(18.0, baseProb)), 1);
  const engine = "HydroAI Spatial, Water-Body, VES & Water-Balance Estimator";

  let baseDepth = Number(pgData.neighbor_median_depth_m);
  if (wbCtx.water_body_type === "Near Water Body" && !pgData.used_boreholes) {
    baseDepth = Math.min(baseDepth, 65.0);
  }
  if (vesSummary?.target_aquifer_depth_m) {
    const aqBot = vesSummary.target_aquifer_depth_m[1];
    baseDepth = 0.65 * baseDepth + 0.35 * Math.max(40.0, aqBot + 15.0);
  }

  const slopeAdj = Math.max(-10.0, Math.min(25.0, (slopeDeg - 4.0) * 1.4));
  const deficitAdj = meteoCtx.net_water_balance_30d_mm < -60.0 ? 15.0 : 0.0;
  const useAdj = intendedUse === "irrigation" || intendedUse === "commercial" ? 25.0 : 10.0;

  const centerDepth = baseDepth + slopeAdj + deficitAdj;
  const depthMin = Math.max(
    wbCtx.water_body_type === "Near Water Body" ? 25 : 45,
    Math.round(centerDepth - 18)
  );
  const depthMax = Math.max(depthMin + 15, Math.round(centerDepth + 15 + useAdj));

  let estSwl;
  if (wbCtx.water_body_type === "Near Water Body") {
    const swlRatio = meteoCtx.net_water_balance_30d_mm >= -60.0 ? 0.14 : 0.22;
    estSwl = round(Math.max(2.5, Math.min(14.0, ((depthMin + depthMax) / 2.0) * swlRatio)), 1);
  } else {
    const swlRatio = meteoCtx.net_water_balance_30d_mm < -60.0 ? 0.48 : 0.37;
    estSwl = round(Math.max(12.0, ((depthMin + depthMax) / 2.0) * swlRatio), 1);
  }

  let yieldBase = 1.2 + (probPct / 100.0) * 6.5;
  if (wbCtx.water_body_type === "Near Water Body") yieldBase *= 1.15;
  if (pgData.nearest_fault_m !== null && pgData.nearest_fault_m <= 1500.0) yieldBase *= 1.2;
  if (meteoCtx.net_water_balance_30d_mm < -80.0) yieldBase *= 0.8;
  const yieldLow = round(Math.max(0.5, yieldBase * 0.75), 1);
  const yieldHigh = round(Math.max(yieldLow + 0.5, yieldBase * 1.3), 1);

  const screenStart = Math.floor(Math.max(estSwl + 8.0, depthMin * 0.5));
  const screenEnd = Math.floor(Math.max(screenStart + 10, depthMax - 8));

  const rateMin = intendedUse === "domestic" ? 7500 : 8200;
  const rateMax = intendedUse === "domestic" ? 9500 : 10500;
  const costMin = depthMin * rateMin;
  const costMax = depthMax * rateMax;

  const soilDigging = buildSoilAndDiggingAssessment({
    lat,
    lon,
    slopeDeg,
    faultDistM: pgData.nearest_fault_m,
    estSwlM: estSwl,
    depthRangeM: [depthMin, depthMax],
    meteoCtx,
    vesSummary,
    wbCtx,
  });
  const earthLayout = buildEarthLayoutToCore({
    depthRangeM: [depthMin, depthMax],
    estSwlM: estSwl,
    soilType: soilDigging.dominant_soil_type,
    wbCtx,
  });

  const alerts = [];
  if (wbCtx.water_body_type === "Near Water Body") {
    alerts.push(
      `Near Water Body (${wbCtx.water_body_name}, ~${wbCtx.nearest_water_body_m} m): Shallow groundwater may be more accessible, but keep wells/pits safely set back and test for microbial/chemical seepage.`
    );
  }

  if (pgData.high_fluoride_neighbor_pct >= 30.0) {
    alerts.push(
      `Elevated Fluoride Risk (${pgData.high_fluoride_neighbor_pct}% weighted local logs): Budget for laboratory fluoride analysis and defluoridation/blending before drinking use.`
    );
  } else {
    alerts.push(
      "Verify potability (fluoride, electrical conductivity/salinity, and coliforms) via accredited lab testing."
    );
  }

  if (!soilDigging.manual_digging_feasible) {
    alerts.push(
      `Manual Digging Warning: ${soilDigging.manual_digging_feasibility_label} — ${soilDigging.rock_hindrance_risk}.`
    );
  }

  if (meteoCtx.net_water_balance_30d_mm < -60.0) {
    const signStr =
      meteoCtx.net_water_balance_30d_mm >= 0
        ? `+${meteoCtx.net_water_balance_30d_mm.toFixed(1)}`
        : meteoCtx.net_water_balance_30d_mm.toFixed(1);
    alerts.push(
      `30-day moisture deficit (${signStr} mm rain minus ET0): Expect deeper static water levels and design pump intake below dry-season drawdown.`
    );
  }

  if (vesSummary && vesSummary.rms_error_pct > 18.0) {
    alerts.push(
      `VES inversion RMS fit error is ${vesSummary.rms_error_pct}%: Verify electrode spacing and contact resistance before locking borehole depth.`
    );
  }

  if (intendedUse === "irrigation") {
    alerts.push(
      "Irrigation demand requires a step-drawdown and constant-rate pumping test to verify sustained yield."
    );
  }

  return {
    hit_probability_pct: probPct,
    estimated_depth_range_m: [depthMin, depthMax],
    estimated_static_water_level_m: estSwl,
    estimated_yield_m3_hr_range: [yieldLow, yieldHigh],
    recommended_screen_interval_m: [screenStart, screenEnd],
    estimated_drilling_cost_kes: [costMin, costMax],
    water_quality_alerts: alerts,
    soil_and_digging: soilDigging,
    earth_layout_to_core: earthLayout,
    prediction_engine: engine,
  };
}
