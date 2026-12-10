import React, { useState } from "react";
import { Download, Printer } from "lucide-react";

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

function buildReportHtml(report) {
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

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>HydroAI Site Assessment Report</title>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;700&family=JetBrains+Mono:wght@500;700&family=Plus+Jakarta+Sans:wght@700;800&display=swap" rel="stylesheet" />
      <style>
        * { box-sizing: border-box; }
        body {
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          color: #0f172a;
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
          font-family: 'Plus Jakarta Sans', sans-serif;
          color: #0e7490;
          font-size: 25px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }
        .subtitle { color: #64748b; margin-top: 3px; }
        .meta {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          margin-top: 14px;
          color: #475569;
          font-size: 10.5px;
          font-family: 'JetBrains Mono', monospace;
        }
        section {
          margin: 20px 0;
          page-break-inside: avoid;
        }
        h2 {
          font-family: 'Plus Jakarta Sans', sans-serif;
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
        .details td {
          font-variant-numeric: tabular-nums;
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
          font-size: 9.5px;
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
          <span>Document: Site Assessment Report</span>
          <span>Generated: ${escapeHtml(generatedAt)}</span>
        </div>
        <div class="meta">
          <span>Coordinates: ${escapeHtml(report.latitude ?? "N/A")}, ${escapeHtml(report.longitude ?? "N/A")}</span>
          <span>Status: Preliminary assessment</span>
        </div>
      </header>

      ${sections || "<p>No detailed assessment data was returned.</p>"}

      <div class="notice">
        <strong>Important scientific and operational notice</strong><br />
        This report contains estimates and informational outputs. Estimated
        water-potential percentages, drilling depths, yields and costs are not
        guarantees or confirmed field measurements. Confirm site conditions through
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
}

export default function SiteReportExport({ report }) {
  const [printing, setPrinting] = useState(false);

  const printViaIframe = () => {
    if (!report || printing) return;
    setPrinting(true);
    const html = buildReportHtml(report);
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";

    const cleanup = () => {
      setPrinting(false);
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 600);
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (win) {
          win.onafterprint = cleanup;
          win.focus();
          win.print();
        }
      } catch {
        // Fallback cleanup below
      } finally {
        setTimeout(cleanup, 1500);
      }
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  };

  const downloadHtml = () => {
    if (!report) return;
    const html = buildReportHtml(report);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const latStr = Number(report.latitude ?? 0).toFixed(3);
    const lngStr = Number(report.longitude ?? 0).toFixed(3);
    link.href = url;
    link.download = `HydroAI-Site-Report-${latStr}_${lngStr}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
      <button
        type="button"
        onClick={printViaIframe}
        disabled={!report || printing}
        title="Print this assessment or save it as a PDF"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          border: "1px solid #06b6d4",
          background: "#06b6d4",
          color: "#061826",
          borderRadius: "7px",
          padding: "8px 12px",
          fontSize: "11.5px",
          fontWeight: 700,
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        <Printer size={14} />
        {printing ? "Preparing…" : "Print / Save PDF"}
      </button>

      <button
        type="button"
        onClick={downloadHtml}
        disabled={!report}
        title="Download standalone HTML report"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          border: "1px solid rgba(148, 163, 184, 0.45)",
          background: "rgba(255, 255, 255, 0.08)",
          color: "#f8fafc",
          borderRadius: "7px",
          padding: "8px 11px",
          fontSize: "11.5px",
          fontWeight: 600,
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        <Download size={14} />
        HTML Report
      </button>
    </div>
  );
}
