import type { WaterMeter, WaterMeterReading } from "./store.js";

export function parseWaterReading(body: any): { value?: Omit<WaterMeterReading, "id" | "meter_id" | "owner_user_id" | "recorded_at" | "source">; error?: string } {
  const numeric = (value: unknown, max: number) => {
    if (value === undefined || value === null || value === "") return null;
    const n = Number(value); return Number.isFinite(n) && n >= 0 && n <= max ? n : Number.NaN;
  };
  const total_liters = numeric(body?.total_liters, 1e12);
  const flow_lpm = numeric(body?.flow_lpm, 100000);
  const ec_us_cm = numeric(body?.ec_us_cm, 1000000);
  const tds_mg_l = numeric(body?.tds_mg_l, 1000000);
  const temperature_c = body?.temperature_c === undefined || body?.temperature_c === null || body?.temperature_c === "" ? null : Number(body.temperature_c);
  if (total_liters === null || [total_liters, flow_lpm, ec_us_cm, tds_mg_l].some((x) => x !== null && !Number.isFinite(x)) || (temperature_c !== null && (!Number.isFinite(temperature_c) || temperature_c < -5 || temperature_c > 100))) {
    return { error: "Provide a valid cumulative totalizer reading; optional flow, EC, TDS and temperature values must be in range." };
  }
  return { value: { total_liters, flow_lpm, ec_us_cm, tds_mg_l, temperature_c } };
}

export function summarizeWaterMeter(meter: WaterMeter, readings: WaterMeterReading[], now = new Date()) {
  const ordered = [...readings].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
  const latest = ordered.at(-1) || null;
  const today = now.toISOString().slice(0, 10);
  const todayReadings = ordered.filter((r) => r.recorded_at.slice(0, 10) === today);
  const dailyConsumptionLiters = todayReadings.length > 1
    ? Math.max(0, todayReadings.at(-1)!.total_liters - todayReadings[0].total_liters)
    : null;
  const alerts: Array<{ level: "info" | "warning"; code: string; message: string }> = [];
  if (!latest) alerts.push({ level: "info", code: "no_data", message: "No meter readings received yet. Connect a meter or add a manual reading." });
  else {
    const ageMs = now.getTime() - new Date(latest.recorded_at).getTime();
    if (ageMs > 5 * 60 * 1000) alerts.push({ level: "warning", code: "stale", message: "Meter telemetry is over 5 minutes old; check connectivity and sensor power." });
    if (dailyConsumptionLiters !== null && dailyConsumptionLiters > meter.daily_limit_liters) alerts.push({ level: "warning", code: "daily_limit", message: "Today's measured use (" + Math.round(dailyConsumptionLiters) + " L) exceeded your " + meter.daily_limit_liters + " L limit." });
    if (latest.tds_mg_l !== null && meter.tds_warning_threshold_mg_l !== null && latest.tds_mg_l >= meter.tds_warning_threshold_mg_l) alerts.push({ level: "warning", code: "tds_threshold", message: "TDS (" + latest.tds_mg_l + " mg/L) reached your configured screening threshold. TDS does not identify salt ions or establish potability." });
    if (latest.ec_us_cm !== null && meter.ec_warning_threshold_us_cm !== null && latest.ec_us_cm >= meter.ec_warning_threshold_us_cm) alerts.push({ level: "warning", code: "ec_threshold", message: "Electrical conductivity (" + latest.ec_us_cm + " µS/cm) reached your configured screening threshold; confirm with a calibrated meter and laboratory ion analysis." });
  }
  return { meter: { id: meter.id, name: meter.name, location: meter.location, daily_limit_liters: meter.daily_limit_liters, tds_warning_threshold_mg_l: meter.tds_warning_threshold_mg_l, ec_warning_threshold_us_cm: meter.ec_warning_threshold_us_cm, last_seen_at: meter.last_seen_at }, latest, daily_consumption_liters: dailyConsumptionLiters, alerts };
}
