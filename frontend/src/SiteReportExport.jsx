import React from "react";

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);

const label = (key) =>
  key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());

function renderValue(value, depth = 0) {
  if (value === null || value === undefined || value === "") {
    return '<span class="muted">Not available</span>';
  }

  if (Array.isArray(value)) {
    if (!value.length) return '<span class="muted">No records</span>';

    if (value.every((item) => item === null || typeof item !== "object")) {
      return `<ul>${value.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
    }

    return `<div class="nested-list">${value
      .map((item, index) => `
        <div class="nested-item">
          <strong>Record ${index + 1}</strong>
          ${renderValue(item, depth + 1)}
        </div>
      `).join("")}</div>`;
  }

  if (typeof value === "object") {
    if (depth >= 4) {
      return `<code>${escapeHtml(JSON.stringify(value))}</code>`;
    }

    return `
      <table class="details">
        <tbody>
          ${Object.entries(value).map(([key, item]) => `
            <tr>
              <th>${escapeHtml(label(key))}</th>
              <td>${renderValue(item, depth + 1)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    `;
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  return escapeHtml(value);
}

function buildSection(title, data) {
  if (
    data === null ||
    data === undefined ||
    data === "" ||
    (Array.isArray(data) && data.length === 0)
  ) {
    return "";
  }

  return `
    <section>
      <h2>${escapeHtml(title)}</h2>
      ${renderValue(data)}
    </section>
  `;
}

export default function SiteReportExport({ report }) {
  const exportReport = () => {
    if (!report) return;

    const sections = [
      buildSection("Site Information", {
        purpose: report.core_purpose,
        latitude: report.latitude,
        longitude: report.longitude,
      }),
      buildSection("Groundwater Assessment", {
        water_hit_percentage_estimate: report.hit_probability_pct,
        estimated_borehole_depth_range_m: report.estimated_depth_range_m,
        estimated_static_water_level_m: report.estimated_static_water_level_m,
        estimated_drilling_and_equipping_cost_kes: report.estimated_drilling_cost_kes,
        estimated_yield_range_m3_hr:
          report.spatial_context?.estimated_yield_m3_hr_range,
      }),
      buildSection("Water Body Assessment", report.water_body),
      buildSection("Parcel Assessment", report.parcel_1cm2),
      buildSection("Soil, Digging and Drilling Guidance", report.soil_and_digging),
      buildSection("Spatial and Hydrogeological Context", report.spatial_context),
      buildSection("Rainfall and Meteorological Assessment", report.meteorology_rainfall),
      buildSection("Geological Layer Information", report.earth_layout_to_core),
      buildSection("Vertical Electrical Sounding (VES)", report.ves_inversion),
      buildSection("Water Quality Alerts", report.water_quality_alerts),
    ].filter(Boolean).join("");

    const generatedAt = new Date().toLocaleString();

    const html = `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>HydroAI Site Assessment Report</title>
        <style>
          * { box-sizing: border-box; }
          body {
            font-family: Arial, Helvetica, sans-serif;
            color: #172033;
            margin: 0;
            padding: 34px;
            font-size: 12px;
            line-height: 1.55;
          }
          header {
            border-bottom: 3px solid #0e7490;
            padding-bottom: 17px;
            margin-bottom: 22px;
          }
          .brand {
            color: #0e7490;
            font-size: 25px;
            font-weight: 800;
            letter-spacing: 1px;
          }
          .subtitle { color: #64748b; margin-top: 3px; }
          .meta {
            display: flex;
            justify-content: space-between;
            gap: 12px;
            margin-top: 18px;
            color: #475569;
            font-size: 10px;
          }
          section {
            margin: 20px 0;
            page-break-inside: avoid;
          }
          h2 {
            font-size: 14px;
            color: #0e7490;
            border-bottom: 1px solid #cbd5e1;
            padding-bottom: 6px;
            margin-bottom: 9px;
          }
          .details {
            width: 100%;
            border-collapse: collapse;
            margin: 5px 0;
          }
          .details th, .details td {
            text-align: left;
            vertical-align: top;
            padding: 6px 8px;
            border-bottom: 1px solid #e2e8f0;
            overflow-wrap: anywhere;
          }
          .details th {
            width: 34%;
            color: #475569;
            font-weight: 600;
            background: #f8fafc;
          }
          ul { margin: 4px 0; padding-left: 20px; }
          .nested-item {
            border-left: 2px solid #cbd5e1;
            padding: 6px 10px;
            margin: 7px 0;
          }
          .muted { color: #94a3b8; }
          .notice {
            background: #fff7ed;
            border: 1px solid #fed7aa;
            color: #7c2d12;
            padding: 12px;
            border-radius: 6px;
            margin-top: 22px;
          }
          footer {
            border-top: 1px solid #cbd5e1;
            margin-top: 28px;
            padding-top: 10px;
            color: #64748b;
            font-size: 9px;
          }
          @page { size: A4; margin: 15mm; }
          @media print {
            body { padding: 0; }
            section { page-break-inside: avoid; }
          }
        </style>
      </head>
      <body>
        <header>
          <div class="brand">HYDROAI</div>
          <div class="subtitle">Groundwater Exploration &amp; Site Assessment</div>
          <div class="meta">
            <span><strong>Document:</strong> Site Assessment Report</span>
            <span><strong>Generated:</strong> ${escapeHtml(generatedAt)}</span>
          </div>
          <div class="meta">
            <span><strong>Coordinates:</strong>
              ${escapeHtml(report.latitude ?? "N/A")},
              ${escapeHtml(report.longitude ?? "N/A")}
            </span>
            <span><strong>Report status:</strong> Preliminary assessment</span>
          </div>
        </header>

        ${sections || "<p>No detailed assessment data was returned.</p>"}

        <div class="notice">
          <strong>Important scientific and operational notice</strong><br />
          This report contains estimates and informational outputs. Estimated
          water-hit percentages, drilling depths, yields and costs are not
          guarantees or confirmed field measurements. The current borehole
          database audit recorded 11 borehole records and no independently
          verified outcomes. The displayed hit percentage is not a calibrated
          probability of drilling success. Confirm site conditions through
          appropriate field investigation, geophysical surveys, water-quality
          testing and professional hydrogeological assessment before drilling.
          This report does not replace statutory permits or regulatory approvals.
        </div>

        <footer>
          HydroAI | Preliminary hydrogeological decision-support report.
          Verify source data, site conditions, permits and contractor quotations
          before making operational decisions.
        </footer>
      </body>
      </html>
    `;

    const printWindow = window.open("", "_blank", "width=1000,height=800");

    if (!printWindow) {
      window.alert("The report window was blocked. Allow pop-ups for this site and try again.");
      return;
    }

    printWindow.onload = () => {
      printWindow.focus();
      printWindow.print();
    };

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  };

  return (
    <button
      type="button"
      onClick={exportReport}
      disabled={!report}
      title="Print this assessment or save it as a PDF"
      style={{
        border: "1px solid #0e7490",
        background: "#0e7490",
        color: "#ffffff",
        borderRadius: "7px",
        padding: "9px 12px",
        fontSize: "11px",
        fontWeight: 700,
        cursor: "pointer",
        whiteSpace: "nowrap",
      }}
    >
      Print / Save PDF
    </button>
  );
}
