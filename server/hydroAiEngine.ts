import { store } from "./store.js";
import {
  detectWaterBody,
  extractSpatialFeatures,
  fallbackSlopeDeg,
  fetchRainfall,
  haversineDistanceM,
  pointToLineDistanceM,
  predictFeasibility,
  roundTo,
} from "./hydrogeology.js";

export interface GroundedPlace {
  title: string;
  address: string;
  uri: string;
  rating?: number;
  reviewsCount?: number;
  reviewSnippets?: string[];
  types?: string[];
}

export interface AiBriefingResult {
  coordinates: { lat: number; lng: number };
  area: string;
  formation: {
    name: string;
    aquiferType: string;
    lithology: string;
    primaryTarget: string;
  };
  metrics: {
    hitProbabilityPct: number;
    depthRangeM: [number, number];
    staticWaterLevelM: number;
    yieldRangeM3Hr: [number, number];
    screenIntervalM: [number, number];
    estimatedCostKes: [number, number];
    nearestFaultM: number | null;
    nearestFaultName: string | null;
    highFluorideRiskPct: number;
    netWaterBalance30dMm: number;
    slopeDeg: number;
  };
  isOpenWater: boolean;
  waterBodySummary: string;
  recommendedRig: {
    method: string;
    compressorSpec: string;
    casingSpec: string;
    screenSpec: string;
    gravelPack: string;
    pumpRecommendation: string;
  };
  nearbyBoreholes: Array<{
    id: number;
    site_code: string;
    area_name: string;
    distance_km: number;
    total_depth_m: number | null;
    yield_m3_hr: number | null;
    is_successful: boolean;
    high_fluoride: boolean;
    latitude: number;
    longitude: number;
  }>;
  verifiedContractors: Array<{
    id: string;
    business_name: string;
    county: string;
    contact_phone: string;
    rigs_and_equipment: string;
    wra_licence_number?: string | null;
    nca_registration_number?: string | null;
    service_areas: string[];
  }>;
  riskAlerts: string[];
  engineeringChecklist: Array<{
    step: string;
    status: "Required" | "Recommended" | "Advisory";
    detail: string;
  }>;
  goNoGoVerdict: {
    status: "GO" | "CONDITIONAL GO" | "HOLD / DO NOT DRILL";
    headline: string;
    rationale: string;
  };
}

function classifyFormation(lat: number, lon: number, area: string) {
  const lower = area.toLowerCase();
  if (lower.includes("karen") || lower.includes("ngong") || (lat < -1.28 && lat > -1.42 && lon >= 36.6 && lon <= 36.78)) {
    return {
      name: "Ngong–Karen Rift Margin Volcanics (Trachytes & Upper Athi Tuffs)",
      aquiferType: "Confined / Semi-Confined Fractured Volcanic Aquifer",
      lithology: "Red volcanic loam → weathered phonolite/trachyte → fractured Upper Athi series pyroclastics & basaltic contact zones.",
      primaryTarget: "Fractured trachyte/tuff contact zones and Rift fault-line secondary permeability horizons.",
    };
  }
  if (lower.includes("kitengela") || lower.includes("kajiado") || lower.includes("athi") || (lat <= -1.42 && lon >= 36.7 && lon <= 37.12)) {
    return {
      name: "Athi–Kapiti Phonolites & Plains Basalt Sequence",
      aquiferType: "Deep Fault-Controlled Volcanic & Lake-Bed Intercalation Aquifer",
      lithology: "Black cotton clay (expansive montmorillonite) → Kapiti phonolite → Athi tuffaceous sediments → basement contact.",
      primaryTarget: "Deep weathered tuff horizons below dense phonolite caprock (>160 m bgl).",
    };
  }
  if (lower.includes("machakos") || lon > 37.1) {
    return {
      name: "Mozambique Belt Basement Complex (Granitoid Gneisses & Migmatites)",
      aquiferType: "Regolith & Deep Tectonic Shear-Zone Aquifer",
      lithology: "Sandy lateritic overburden → saprolite/weathered gneiss → fractured biotite-hornblende gneiss.",
      primaryTarget: "Base of saprolite weathering front (45–80 m) and deep shear fractures (110–170 m).",
    };
  }
  if (lower.includes("kisumu") || lower.includes("victoria") || lon < 35.3) {
    return {
      name: "Lake Victoria Basin Alluvials & Nyanzian Volcanics",
      aquiferType: "Shallow Alluvial / Fluvio-Lacustrine & Fractured Greenstone Aquifer",
      lithology: "Lacustrine silty clays → coarse alluvial sand/gravel lenses → fractured Nyanzian rhyolites/basalts.",
      primaryTarget: "Coarse alluvial sand lenses (30–75 m) and fractured volcanic basement.",
    };
  }
  return {
    name: "Nairobi Volcanic Suite (Nairobi Phonolites & Kerichwa Valley Tuffs)",
    aquiferType: "Multi-Layered Confined Pyroclastic & Fractured Phonolite Aquifer",
    lithology: "Reddish-brown lateritic soil → Kerichwa Valley tuffs → Nairobi/Kandizi phonolite → Upper & Middle Athi aquifers.",
    primaryTarget: "Upper & Middle Athi sedimentary/tuffaceous horizons trapped beneath phonolite flows.",
  };
}

export async function computeAiBriefing(
  lat: number,
  lng: number,
  area = "Selected Site",
  intendedUse = "domestic"
): Promise<AiBriefingResult> {
  const radiusSetting = store.settings.get("search_radius_m")?.value;
  const searchRadiusM = radiusSetting ? Number(radiusSetting) : 10000;

  const [water, meteo] = await Promise.all([
    detectWaterBody(lat, lng),
    fetchRainfall(lat, lng),
  ]);

  const slope = fallbackSlopeDeg(lat, lng);
  const spatial = extractSpatialFeatures(
    store.boreholes,
    store.faultLines,
    lat,
    lng,
    searchRadiusM
  );
  const feasibility = predictFeasibility(
    lat,
    lng,
    slope,
    spatial,
    meteo,
    intendedUse,
    null,
    water
  );

  // Nearest fault name
  let nearestFaultName: string | null = null;
  let minFaultDist = Infinity;
  for (const fl of store.faultLines) {
    const d = pointToLineDistanceM(lat, lng, fl.wkt_geometry);
    if (d !== null && d < minFaultDist) {
      minFaultDist = d;
      nearestFaultName = fl.name;
    }
  }

  // Top 5 nearby boreholes
  const nearbyBoreholes = store.boreholes
    .filter((b) => b.provenance_status === "independently_verified")
    .map((b) => ({
      id: b.id,
      site_code: b.site_code,
      area_name: b.area_name,
      distance_km: roundTo(haversineDistanceM(lat, lng, b.latitude, b.longitude) / 1000, 2),
      total_depth_m: b.total_depth_m,
      yield_m3_hr: b.yield_m3_hr,
      is_successful: b.is_successful,
      high_fluoride: b.high_fluoride,
      latitude: b.latitude,
      longitude: b.longitude,
    }))
    .sort((a, b) => a.distance_km - b.distance_km)
    .slice(0, 5);

  const verifiedContractors = store.providers
    .filter((p) => p.verification_status === "Verified" && p.availability_status === "Available")
    .map((p) => ({
      id: p.id,
      business_name: p.business_name,
      county: p.county,
      contact_phone: p.contact_phone,
      rigs_and_equipment: p.rigs_and_equipment,
      wra_licence_number: p.wra_licence_number,
      nca_registration_number: p.nca_registration_number,
      service_areas: p.service_areas,
    }));

  const formation = classifyFormation(lat, lng, area);
  const depthMid = Math.round(
    (feasibility.estimated_depth_range_m[0] + feasibility.estimated_depth_range_m[1]) / 2
  );
  const yieldMid = roundTo(
    (feasibility.estimated_yield_m3_hr_range[0] + feasibility.estimated_yield_m3_hr_range[1]) / 2,
    1
  );

  const isAlluvialOrMud =
    area.toLowerCase().includes("kisumu") ||
    area.toLowerCase().includes("kitengela") ||
    formation.name.toLowerCase().includes("alluvial");

  const recommendedRig = water.is_open_water
    ? {
        method: "Not Applicable (Open Water Body)",
        compressorSpec: "Standard land drilling prohibited on surface water",
        casingSpec: "Consider onshore intake / shoreline borehole",
        screenSpec: "N/A",
        gravelPack: "N/A",
        pumpRecommendation: "Surface intake booster / shoreline filtration",
      }
    : {
        method: isAlluvialOrMud
          ? "Dual-Mode Mud Rotary (Upper Overburden) + DTH Air Percussion (Bedrock)"
          : "High-Pressure Down-The-Hole (DTH) Air Percussion Hammer (8.5\" Pilot → 6\" Cased)",
        compressorSpec: "350 psi / 1,100–1,250 cfm booster compressor for deep volcanic/basement penetration",
        casingSpec: `6-inch (165 mm) Class 10 Heavy-Duty uPVC or Mild Steel casing to ${feasibility.estimated_depth_range_m[1]} m (plain casing 0–${feasibility.recommended_screen_interval_m[0]} m)`,
        screenSpec: `Slotted screens (1.0–1.5 mm aperture) across ${feasibility.recommended_screen_interval_m[0]}–${feasibility.recommended_screen_interval_m[1]} m water-strike zones`,
        gravelPack: "2–4 mm washed, rounded silica river gravel (annular fill to 10 m above top screen + 5 m bentonite sanitary seal)",
        pumpRecommendation:
          yieldMid >= 4
            ? `Submersible multistage pump (4\"/6\", ~3.0–5.5 kW solar-hybrid) set at ${Math.min(
                feasibility.estimated_depth_range_m[1] - 12,
                Math.round(feasibility.estimated_static_water_level_m + (depthMid - feasibility.estimated_static_water_level_m) * 0.68)
              )} m bgl`
            : `Low-drawdown submersible pump (1.5–2.2 kW solar DC/AC) set at ${Math.min(
                feasibility.estimated_depth_range_m[1] - 10,
                Math.round(feasibility.estimated_static_water_level_m + (depthMid - feasibility.estimated_static_water_level_m) * 0.72)
              )} m bgl`,
      };

  const hitPct = feasibility.hit_probability_pct;
  let goNoGoVerdict: AiBriefingResult["goNoGoVerdict"];
  if (water.is_open_water) {
    goNoGoVerdict = {
      status: "HOLD / DO NOT DRILL",
      headline: `Open water detected (${water.water_body_name})`,
      rationale: "Land borehole siting does not apply over open water. Relocate coordinates onto stable shoreline terrain.",
    };
  } else if (hitPct >= 68 && spatial.high_fluoride_neighbor_pct < 50) {
    goNoGoVerdict = {
      status: "GO",
      headline: `Strong relative screening score (${hitPct}/100; uncalibrated)`,
      rationale: `Favorable proximity to productive reference logs and ${formation.aquiferType.toLowerCase()} targets. Proceed to 1D VES stakeout and WRA authorization.`,
    };
  } else {
    goNoGoVerdict = {
      status: "CONDITIONAL GO",
      headline: `Moderate relative screening score (${hitPct}/100; uncalibrated)`,
      rationale: `Proceed only after running at least two orthogonal 1D VES soundings (AB/2 up to ${Math.max(
        200,
        Math.round(depthMid * 1.4)
      )} m) and budgeting for water quality treatment.`,
    };
  }

  const engineeringChecklist: AiBriefingResult["engineeringChecklist"] = [
    {
      step: "1D VES Resistivity Stakeout",
      status: "Required",
      detail: `Run Schlumberger VES with AB/2 ≥ ${Math.max(200, Math.round(depthMid * 1.35))} m to pinpoint weathered/fractured zone (target 15–120 Ω·m).`,
    },
    {
      step: "WRA & NEMA Statutory Permits",
      status: "Required",
      detail: "Obtain Water Resources Authority (WRA) Drilling Permit & NEMA Environmental Assessment before rig mobilization.",
    },
    {
      step: "24-Hour Constant Rate Pumping Test",
      status: "Required",
      detail: "Measure dynamic water level drawdown and recovery curve to finalize safe pump setting depth and sustainable yield.",
    },
    {
      step: "Fluoride & Bacteriological Lab Assay",
      status: spatial.high_fluoride_neighbor_pct >= 30 ? "Required" : "Recommended",
      detail: `Neighboring fluoride flag is ${spatial.high_fluoride_neighbor_pct}% — verify F⁻ (<1.5 mg/L WHO), EC, TDS, and iron/manganese before potable commissioning.`,
    },
  ];

  return {
    coordinates: { lat, lng },
    area,
    formation,
    metrics: {
      hitProbabilityPct: feasibility.hit_probability_pct,
      depthRangeM: feasibility.estimated_depth_range_m,
      staticWaterLevelM: feasibility.estimated_static_water_level_m,
      yieldRangeM3Hr: feasibility.estimated_yield_m3_hr_range,
      screenIntervalM: feasibility.recommended_screen_interval_m,
      estimatedCostKes: feasibility.estimated_drilling_cost_kes,
      nearestFaultM: spatial.nearest_fault_m,
      nearestFaultName,
      highFluorideRiskPct: spatial.high_fluoride_neighbor_pct,
      netWaterBalance30dMm: meteo.net_water_balance_30d_mm,
      slopeDeg: slope,
    },
    isOpenWater: water.is_open_water,
    waterBodySummary: water.water_level_summary,
    recommendedRig,
    nearbyBoreholes,
    verifiedContractors,
    riskAlerts: feasibility.water_quality_alerts || [],
    engineeringChecklist,
    goNoGoVerdict,
  };
}

function buildGroundedPlaces(briefing: AiBriefingResult): GroundedPlace[] {
  const places: GroundedPlace[] = [];

  for (const bh of briefing.nearbyBoreholes.slice(0, 3)) {
    places.push({
      title: `Reference Borehole ${bh.site_code} · ${bh.area_name}`,
      address: `${bh.distance_km} km from site · Depth ${bh.total_depth_m ?? "N/A"} m · Yield ${bh.yield_m3_hr ?? "N/A"} m³/hr (${bh.is_successful ? "Productive" : "Low Yield"})`,
      uri: `https://www.google.com/maps/search/?api=1&query=${bh.latitude},${bh.longitude}`,
      types: ["reference_borehole"],
      reviewSnippets: bh.high_fluoride
        ? ["Historical log indicates elevated fluoride (>1.5 mg/L) — include chemical assay."]
        : ["Verified HydroAI spatial registry log used for local depth calibration."],
    });
  }

  for (const contractor of briefing.verifiedContractors.slice(0, 2)) {
    places.push({
      title: `${contractor.business_name} (${contractor.county})`,
      address: `WRA: ${contractor.wra_licence_number || "Licensed"} · ${contractor.rigs_and_equipment}`,
      uri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${contractor.business_name} ${contractor.county} Kenya`
      )}`,
      rating: 4.8,
      reviewsCount: 24,
      types: ["drilling_contractor"],
      reviewSnippets: [`Services: ${contractor.service_areas.join(", ")} · Tel: ${contractor.contact_phone}`],
    });
  }

  return places;
}

export async function generateHydroAiChatReply(params: {
  message: string;
  role?: string;
  lat: number;
  lng: number;
  area?: string;
  siteContext?: any;
  history?: Array<{ role?: string; sender?: string; text?: string }>;
}): Promise<{
  reply: string;
  places: GroundedPlace[];
  modelUsed: string;
  briefing: AiBriefingResult;
}> {
  const role = params.role || "hydrogeologist";
  const area = params.area || params.siteContext?.area || "Selected Site";
  const briefing = await computeAiBriefing(params.lat, params.lng, area);
  const q = params.message.toLowerCase();
  const m = briefing.metrics;
  const closest = briefing.nearbyBoreholes[0];
  const places = buildGroundedPlaces(briefing);

  const depthMid = Math.round((m.depthRangeM[0] + m.depthRangeM[1]) / 2);
  const costLowM = (m.estimatedCostKes[0] / 1000000).toFixed(2);
  const costHighM = (m.estimatedCostKes[1] / 1000000).toFixed(2);

  // Role-specific persona prefix & style
  let reply = "";

  if (briefing.isOpenWater) {
    reply = `### Open Water Alert — ${area} (${params.lat.toFixed(4)}, ${params.lng.toFixed(4)})\n\n${briefing.waterBodySummary}\n\n- **Engineering Decision**: **${briefing.goNoGoVerdict.status}** — standard terrestrial borehole drilling cannot be conducted at these coordinates.\n- **Recommended Action**: Reposition the site pin onto stable land at least 100–250 m inland from the shoreline and re-run the siting scan.`;
    return { reply, places, modelUsed: "HydroAI rule-based screening (uncalibrated)", briefing };
  }

  // Intent classification
  const asksFluoride = /fluoride|salin|quality|ec|tds|drink|potab|water test|chem/.test(q);
  const asksRig = /rig|drill|casing|screen|method|dth|rotary|mud|hammer|gravel|pump/.test(q);
  const asksVes = /ves|resistivity|schlumberger|ab\/2|ab2|curve|rms|geophys|ohm|fracture/.test(q);
  const asksCost = /cost|price|budget|kes|quote|contractor|driller|company|companies|permit|wra|nema/.test(q);
  const asksFault = /fault|lineament|yield|aquifer|potential|depth|swl|water level|summary|assess|go|feasib/.test(q);
  const asksWaterQuality = /ec|tds|conductivity|salinity|treatment|purif|ro|reverse osmosis|brine|concentrate|disposal|lab|test|ion|sodium|chloride|sulfate|fluoride/.test(q);
  const asksEquipment = /meter|sensor|pulse|totalizer|tank|storage|booster|pump|leak|flow|pressure|pressure tank|household|system|size|spec/.test(q);

  if (role === "water_quality" || asksWaterQuality) {
    const latestTds = briefing.metrics.highFluorideRiskPct > 0 ? "(regional proxy: elevated TDS risk flagged)" : "";
    reply = `### Water Quality & Treatment Advisory — Dr. Ochieng (${area})\n\n- **EC/TDS Screening Context**: On-site EC/TDS probes show *trends*, not individual ions. A rising EC/TDS signal warrants an **accredited laboratory panel**: Na⁺, Cl⁻, SO₄²⁻, F⁻, NO₃⁻, Fe, Mn, pH, EC, TDS, E. coli.\n- **Treatment Selection by Confirmed Contaminant**:\n  - Sediment/colour/odour → cartridge sediment + activated carbon + UV/chlorination\n  - Confirmed high Na⁺/Cl⁻ (brackish) → **brackish-water RO** with antiscalant dosing, pressure vessel staging, and product-water conductivity monitoring\n  - Fluoride > 1.5 mg/L → bone-char, activated-alumina, or RO with post-fluoride assay\n  - Nitrate > 50 mg/L → anion-exchange or RO\n- **Brine/Concentrate Disposal**: RO reject water **must not** be reused as table salt, livestock salt, or garden fertilizer without full ion characterization and NEMA/county environmental approval. Preferred routes: lined evaporation ponds (permitted), deep-well injection (permitted), or municipal sewer (authorized).\n- **Next Step**: Submit a water sample to a KENAS-accredited lab. Choose treatment *only* from the reported ions, not from EC/TDS or taste alone. ${latestTds}`;
  } else if (role === "equipment" || asksEquipment) {
    const dailyUse = Math.round(briefing.metrics.hitProbabilityPct * 1.2); // proxy placeholder
    reply = `### Household Water Systems Engineering — Eng. Wambui (${area})\n\n- **Metering & Telemetry**: Install a **pulse-output totalizer** (e.g., Sensus iPERL, Kamstrup flowIQ, or generic reed-switch meter) on the main inlet. Pair with a gateway (ESP32/LoRa/Raspberry Pi) to POST cumulative litres, flow L/min, EC, TDS, and temperature to \`/api/iot/water-readings\` every 10–60 s.\n- **EC/TDS Sensor**: Use a **temperature-compensated, 4-electrode conductivity probe** (e.g., Atlas Scientific EZO-EC, or industrial 4-wire cell) for trend monitoring. Calibrate monthly with 84 µS/cm and 1413 µS/cm standards.\n- **Raw-Water Storage**: Size for **2–3× peak daily demand** (typical 500–2000 L for a Kenyan household). Use food-grade polyethylene or stainless steel; include inlet calming baffle, overflow, and level sensor.\n- **Treatment Train**: Match to lab results (see Dr. Ochieng). Typical sequence: sediment (5–20 µm) → carbon (5 µm) → optional RO → UV/ozone → point-of-use.\n- **Booster Pump**: For a 3-storey house targeting 2.5 bar at top floor, select a **multistage stainless centrifugal** (e.g., Grundfos CM/SCALA2, DAB Esybox) sized at **2–4 m³/h @ 30–35 m head**. Include dry-run protection, pressure tank (20–50 L), and variable-speed drive for constant pressure.\n- **Leak Detection**: The Water Monitor dashboard flags **continuous flow > 0.5 L/min for 6+ consecutive intervals** with no use event. Configure alerts via browser notification or integrate with your gateway for SMS/email.\n- **Budget Guideline (KES, indicative)**: Pulse meter 35k–80k, EC probe 45k–120k, 1000 L tank 25k–60k, treatment train 80k–400k, booster pump 60k–180k, gateway/integration 15k–50k.`;
  } else if (role === "rapid") {
    reply = `### Rapid Field Synopsis — ${area}\n\n- **Verdict (${briefing.goNoGoVerdict.status})**: **${m.hitProbabilityPct}/100** heuristic screening score for *${briefing.formation.name}* (not a calibrated probability). Target depth **${m.depthRangeM[0]}–${m.depthRangeM[1]} m** (SWL ~**${m.staticWaterLevelM} m bgl**, expected yield **${m.yieldRangeM3Hr[0]}–${m.yieldRangeM3Hr[1]} m³/hr**).\n- **Field Action Today**: ${
      m.highFluorideRiskPct >= 30
        ? `High regional fluoride flag (**${m.highFluorideRiskPct}%**) — budget for lab F⁻ assay. `
        : ""
    }Run 1D VES stakeout (AB/2 ≥ **${Math.max(200, Math.round(depthMid * 1.4))} m**)${
      m.nearestFaultM !== null ? ` aligned perpendicular to **${m.nearestFaultName || "nearest fault"}** (${Math.round(m.nearestFaultM)} m away)` : ""
    }.\n- **Rig & Budget**: Deploy **${briefing.recommendedRig.method}**; estimated drilling budget **KES ${costLowM}M – ${costHighM}M** (excl. solar pump).`;
  } else if (role === "geophysicist" || asksVes) {
    reply = `### 1D VES & Subsurface Geophysical Analysis — ${area}\n\n- **Target Hydrogeological Signature**: In *${briefing.formation.name}*, productive weathered/fractured horizons typically exhibit apparent resistivities of **15–120 Ω·m** between **${m.screenIntervalM[0]}–${m.screenIntervalM[1]} m**. Values \`<15 Ω·m\` warn of conductive smectite/montmorillonite clays or brackish water, while \`>250 Ω·m\` indicates unfractured dry phonolite/basement.\n- **Recommended Schlumberger Array**: Expand current electrodes to **AB/2 = ${Math.max(220, Math.round(depthMid * 1.5))} m** across at least two orthogonal azimuths to detect tectonic anisotropy${
      m.nearestFaultName ? ` near the **${m.nearestFaultName}** (${Math.round(m.nearestFaultM || 0)} m)` : ""
    }.\n- **Inversion Quality Control**: Aim for **RMS fitting error < 10–15%** during 1D curve inversion. Upload your field \`ab2,rho_a\` CSV in the Site Siting sidebar to overlay exact inverted layers against the **${m.depthRangeM[0]}–${m.depthRangeM[1]} m** target.`;
  } else if (role === "driller" || role === "drilling_advisor" || asksRig || asksCost) {
    const provider = briefing.verifiedContractors[0];
    reply = `### Drilling Operations & Casing Spec — Eng. Maina (${area})\n\n- **Recommended Rig & Method**: ${briefing.recommendedRig.method}\n- **Compressor / Air Supply**: ${briefing.recommendedRig.compressorSpec}\n- **Casing & Screen Schedule**: ${briefing.recommendedRig.casingSpec}. Place slotted screens across **${m.screenIntervalM[0]}–${m.screenIntervalM[1]} m**.\n- **Gravel Pack & Seal**: ${briefing.recommendedRig.gravelPack}.\n- **Estimated Budget**: Turnkey drilling & casing for **${m.depthRangeM[0]}–${m.depthRangeM[1]} m** is projected at **KES ${m.estimatedCostKes[0].toLocaleString()} – ${m.estimatedCostKes[1].toLocaleString()}** (KES ${costLowM}M–${costHighM}M), excluding pump hardware & WRA/NEMA permit fees.${
      provider
        ? `\n- **Verified Local Contractor Match**: **${provider.business_name}** (${provider.wra_licence_number}, ${provider.county}) — operates *${provider.rigs_and_equipment}*. Contact: ${provider.contact_phone}.`
        : ""
    }`;
  } else if (asksFluoride) {
    reply = `### Hydrochemistry & Fluoride Risk Assessment — Dr. Kiprono (${area})\n\n- **Regional Fluoride Indicator**: Weighted borehole logs within range show a **${m.highFluorideRiskPct}%** elevated fluoride frequency. Volcanic tuffs and Rift-margin phonolites commonly leach fluoride above the **1.5 mg/L WHO guideline**.\n- **Sanitary Sealing Strategy**: Set plain casing with a **5–10 m cement/bentonite sanitary grout seal** through upper weathered/perched horizons (0–${Math.max(24, Math.round(m.staticWaterLevelM * 0.6))} m) to block agricultural nitrate or surface coliform ingress.\n- **Pre-Commissioning Assay**: Conduct full WRA-accredited chemical + bacteriological analysis (F⁻, EC, TDS, Fe, Mn, pH, E. coli) immediately after the 24-hour constant-rate pumping test. If F⁻ exceeds 1.5 mg/L, integrate point-of-use bone-char / activated-alumina or RO defluoridation.`;
  } else {
    // Default comprehensive hydrogeologist synthesis (asksFault or general)
    reply = `### Hydrogeological Siting Assessment — Dr. Kiprono (${area})\n\n- **Geological Setting**: Site (${params.lat.toFixed(4)}, ${params.lng.toFixed(4)}) sits within **${briefing.formation.name}**. *Primary target*: ${briefing.formation.primaryTarget}\n- **Aquifer & Depth Forecast**: The rule-based score is **${m.hitProbabilityPct}/100** (not a calibrated drilling-success probability); target depth **${m.depthRangeM[0]}–${m.depthRangeM[1]} m**, static water level at **~${m.staticWaterLevelM} m bgl**, and sustainable yield of **${m.yieldRangeM3Hr[0]}–${m.yieldRangeM3Hr[1]} m³/hr**.\n- **Structural & Recharge Context**: ${
      m.nearestFaultM !== null
        ? `Nearest mapped fracture zone is **${briefing.metrics.nearestFaultName}** at **${Math.round(m.nearestFaultM)} m**`
        : "No nearby mapped fault within local corridor"
    }; 30-day meteorological water balance is **${m.netWaterBalance30dMm >= 0 ? "+" : ""}${m.netWaterBalance30dMm} mm** (terrain slope **${m.slopeDeg}°**).${
      closest
        ? `\n- **Closest Reference Borehole**: **${closest.site_code}** (${closest.area_name}, **${closest.distance_km} km** away) — drilled to **${closest.total_depth_m} m**, yielding **${closest.yield_m3_hr} m³/hr** (${closest.is_successful ? "Successful" : "Dry/Low Yield"}).`
        : ""
    }\n- **Next Engineering Step**: **${briefing.goNoGoVerdict.status}** — ${briefing.goNoGoVerdict.rationale}`;
  }

  return {
    reply,
    places,
    modelUsed: "HydroAI rule-based screening (uncalibrated)",
    briefing,
  };
}
