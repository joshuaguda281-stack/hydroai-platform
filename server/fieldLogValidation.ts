export type FieldLogInput = {
  log_date: string; shift: string; activity: string; drilled_depth_m: number | null;
  water_strike_depth_m: number | null; yield_m3_hr: number | null;
  materials_used: string; safety_notes: string; issues: string;
};

export function validateFieldLogInput(body: any, latestDepth = 0): { value?: FieldLogInput; error?: string } {
  const text = (value: unknown, max: number) => String(value || "").trim().slice(0, max);
  const log_date = text(body?.log_date, 10);
  const date = new Date(`${log_date}T00:00:00Z`);
  const activity = text(body?.activity, 2000);
  const numeric = (value: unknown) => value === "" || value === undefined || value === null ? null : Number(value);
  const drilled_depth_m = numeric(body?.drilled_depth_m);
  const water_strike_depth_m = numeric(body?.water_strike_depth_m);
  const yield_m3_hr = numeric(body?.yield_m3_hr);
  const measurements = [drilled_depth_m, water_strike_depth_m, yield_m3_hr];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(log_date) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== log_date || !activity || measurements.some((v) => v !== null && (!Number.isFinite(v) || v < 0 || v > 10000))) {
    return { error: "Enter a real calendar date, activity, and non-negative numeric measurements." };
  }
  if (drilled_depth_m !== null && drilled_depth_m < latestDepth) {
    return { error: `Drilled depth cannot be less than the latest recorded depth (${latestDepth} m).` };
  }
  return { value: {
    log_date, shift: text(body?.shift, 40) || "Day", activity, drilled_depth_m, water_strike_depth_m, yield_m3_hr,
    materials_used: text(body?.materials_used, 1000), safety_notes: text(body?.safety_notes, 1500), issues: text(body?.issues, 1500),
  } };
}
