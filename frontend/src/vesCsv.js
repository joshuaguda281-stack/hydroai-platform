export function parseVesCsvText(csvText) {
  const lines = String(csvText || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return { points: [], error: "The CSV is empty. Add a header row and at least two sounding measurements." };
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const ab2Idx = headers.indexOf("ab2");
  const rhoIdx = headers.findIndex((h) => h === "rho_a" || h === "rhoa");
  if (ab2Idx === -1 || rhoIdx === -1) {
    return { points: [], error: "Missing required columns. Include ab2 and rho_a (or rhoa); mn2 is optional for the curve preview." };
  }
  const points = [];
  const invalidRows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const ab2 = Number(cols[ab2Idx]);
    const rho = Number(cols[rhoIdx]);
    if (Number.isFinite(ab2) && Number.isFinite(rho) && ab2 > 0 && rho > 0) points.push({ ab2, rho_a: rho });
    else invalidRows.push(i + 1);
  }
  if (points.length < 2) {
    return { points, error: `Found ${points.length} valid measurement${points.length === 1 ? "" : "s"}; at least two are required. Check that AB/2 and apparent resistivity values are positive numbers.` };
  }
  return {
    points: points.sort((a, b) => a.ab2 - b.ab2),
    error: invalidRows.length
      ? `Loaded ${points.length} valid measurements; skipped invalid or non-positive values on row${invalidRows.length === 1 ? "" : "s"} ${invalidRows.slice(0, 5).join(", ")}${invalidRows.length > 5 ? "…" : ""}.`
      : "",
  };
}
