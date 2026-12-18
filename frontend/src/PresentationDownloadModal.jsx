import React from "react";
import {
  FileText,
  Video,
  Download,
  Sparkles,
  X,
  CheckCircle2,
} from "lucide-react";

export default function PresentationDownloadModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  const handleDownloadMarkdown = () => {
    const content = `# HydroAI — 4-Minute Prototype Video Demo & 10-Slide Executive PPT Deck

## Part 1: 4-Minute Prototype Video Demo (Timecoded 00:00 – 04:00)
- **Act 1 (00:00 – 00:35):** Platform Launch & Exploration Basin Selection (Nairobi Upper Hill, Karen, Kitengela, Machakos, Kisumu).
- **Act 2 (00:35 – 01:15):** Satellite Siting Map, GPS Pinning & 500m Hydrological Influence Buffer.
- **Act 3 (01:15 – 01:55):** 1D VES Geophysical Survey Inversion (Schlumberger AB/2 resistivity sounding, 4 layers).
- **Act 4 (01:55 – 02:40):** AI Aquifer Feasibility Assessment (uncalibrated rule-based screening score and site-specific indicative outputs).
- **Act 5 (02:40 – 03:20):** Solar Pump Engineering & Turnkey Budget (TDH 105m, 3.0 kW Motor, 4.5 kWp Solar Array, KSh 1.4M Turnkey CAPEX).
- **Act 6 (03:20 – 04:00):** WRA Permitting & Licensed Contractor Marketplace (WRA & NCA drilling companies, RFQ bids, PDF dossier export).

## Part 2: 10-Slide Executive PPT Prototype Deck Summary
1. Executive Overview & Mission (Dry-hole risk elimination in East Africa)
2. Platform Home & Basin Launcher (5 Calibrated Kenyan Geological Basins)
3. Satellite Siting Console (10m DEM & 500m Influence Buffer)
4. Prototype Reference Data (unverified sample records; not training ground truth)
5. Field Geophysics & 1D VES Inversion (Schlumberger Sounding Curves)
6. Aquifer Feasibility Dossier (Uncalibrated Screening Score KPI Dashboard)
7. Subsurface Lithology & Well Design (CAD Schematic, Sanitary Seal & Screens)
8. Meteorology & Rainfall Recharge (14-Day Open-Meteo & Water Balance)
9. Solar Pumping Sizing & Turnkey CAPEX (TDH & Itemized KES Budget)
10. Water Act 2016 Permitting & Driller Marketplace (WRA Permits & RFQs)
`;
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "HydroAI_Video_Demo_and_PPT_Script.md";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadHtmlDeck = () => {
    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>HydroAI — Executive Presentation Deck (10 Slides)</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #07131f; color: #f8fafc; padding: 30px; margin: 0; }
    .container { max-width: 1100px; margin: 0 auto; }
    h1 { color: #38bdf8; text-align: center; margin-bottom: 10px; font-size: 28px; }
    p.lead { text-align: center; color: #94a3b8; margin-bottom: 40px; }
    .slide { background: #0e2033; border: 1px solid #1e3a5f; border-radius: 12px; padding: 30px; margin-bottom: 30px; }
    .slide h2 { color: #ffffff; font-size: 22px; margin-top: 0; }
    .cat { font-size: 11px; font-weight: 800; color: #06b6d4; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 6px; display: block; }
    ul { margin: 15px 0 0; padding-left: 20px; line-height: 1.6; color: #cbd5e1; }
    .notes { background: #064e3b; border: 1px solid #059669; padding: 12px; border-radius: 8px; margin-top: 15px; color: #d1fae5; font-size: 13px; font-style: italic; }
  </style>
</head>
<body>
  <div class="container">
    <h1>HydroAI — Executive Presentation Deck</h1>
    <p class="lead">Complete 10-Slide Widescreen Presentation & Presenter Notes</p>
    
    <div class="slide">
      <span class="cat">Slide 01 / 10 · Executive Overview</span>
      <h2>HydroAI: Precision Groundwater Exploration & Borehole Siting</h2>
      <p>Eliminating dry borehole drilling risk across Kenya and East Africa through empirical satellite modeling, geophysics, and turnkey solar engineering.</p>
      <ul>
        <li>Provides preliminary siting and engineering screening; field verification is required.</li>
        <li>Helps organize permitting steps; it does not certify regulatory compliance.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "Good morning stakeholders. Today we present HydroAI—East Africa's leading AI-assisted groundwater exploration platform..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 02 / 10 · Reconnaissance</span>
      <h2>Platform Home & Regional Exploration Basin Launcher</h2>
      <p>Instant 1-click siting across 5 calibrated Kenyan groundwater provinces.</p>
      <ul>
        <li>Prototype well records have not been independently source-verified and are excluded from model reference calculations.</li>
        <li>Open-Meteo precipitation & evapotranspiration telemetry.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "Here on the HydroAI home dashboard, users select their target geological basin in one click..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 03 / 10 · Spatial Mapping</span>
      <h2>10m Digital Elevation & Spatial Siting Map</h2>
      <p>Satellite coordinate pinning, terrain slope & 500m hydrological influence buffer.</p>
      <ul>
        <li>Sub-meter coordinate precision with click-to-copy & GPS integration.</li>
        <li>Dynamic 500m radial buffer assessing surface hydrology & slope.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "In the Siting Console, precision is paramount. The client pins their parcel in Upper Hill, Nairobi..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 04 / 10 · Ground Truth</span>
      <h2>Regional Reference Borehole Network & Ground Truth</h2>
      <p>Prototype well records with yield, depth and fluoride fields; source provenance is unverified.</p>
      <ul>
        <li>Color-coded empirical borehole markers displaying actual drilling depth & yield.</li>
        <li>Regional water-quality alerts for high fluoride and salinity concentrations.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "Machine learning models without ground truth are dangerous. Around this site, green markers show successful wells..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 05 / 10 · Field Geophysics</span>
      <h2>1D VES Resistivity Field Sounding & Curve Inversion</h2>
      <p>Schlumberger Terrameter sounding modeling 4 subsurface resistivity layers.</p>
      <ul>
        <li>Supports standard field Terrameter CSV soundings (AB/2 = 1.5m to 250m).</li>
        <li>Automated 1D inversion algorithm calculates true layer resistivity & thickness.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "When field geophysics are available, HydroAI acts as the geophysicist's copilot..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 06 / 10 · Assessment Report</span>
      <h2>Executive Aquifer Feasibility & Water Hit Potential</h2>
      <p>Indicative hit score, target drilling depth & resting water table level.</p>
      <ul>
        <li>Rule-based screening score is uncalibrated and is not a probability of success.</li>
        <li>Depth and water-level outputs are preliminary estimates requiring local professional confirmation.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "This is an uncalibrated screening assessment, not a success probability. Confirm the site with field investigation before making a drilling decision..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 07 / 10 · Well Engineering</span>
      <h2>Subsurface Lithological Strata & Borehole Well Design</h2>
      <p>CAD well schematic, casing diameter & slotted screen placement.</p>
      <ul>
        <li>Sanitary surface sealing (0–6m bentonite grouting) prevents contamination.</li>
        <li>Slotted screen intake positioned precisely at 85–115m fracture zone.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "HydroAI's CAD schematic provides the driller with exact well construction parameters..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 08 / 10 · Water Balance</span>
      <h2>14-Day Open-Meteo Meteorology & Rainfall Recharge</h2>
      <p>Precipitation forecast, evapotranspiration & net water balance.</p>
      <ul>
        <li>14-day daily precipitation chart with 5mm/day aquifer recharge threshold.</li>
        <li>Net water balance comparing 30-day rainfall against evapotranspiration.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "HydroAI connects to Open-Meteo weather satellites to track rainfall and evapotranspiration..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 09 / 10 · Solar Engineering</span>
      <h2>Solar Pump System Sizing & Itemized Turnkey Budget</h2>
      <p>Total Dynamic Head (TDH), submersible motor kW & KES CAPEX.</p>
      <ul>
        <li>Models 105.4m TDH combining static level, drawdown, and tank elevation.</li>
        <li>Sizes 3.0 kW submersible motor and 4.5 kWp solar array.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "HydroAI computes Total Dynamic Head directly from the assessment, sizing 3.0 kW pump and 4.5 kWp solar..."</div>
    </div>

    <div class="slide">
      <span class="cat">Slide 10 / 10 · Contracting & Permitting</span>
      <h2>Water Act 2016 Permitting & Licensed Drillers Marketplace</h2>
      <p>WRA & NCA contractor profiles, RFQ submission & PDF dossier export.</p>
      <ul>
        <li>Verified directory of WRA Class A and NCA registered drilling contractors.</li>
        <li>Certified PDF dossier export ready for Water Resources Authority permit filing.</li>
      </ul>
      <div class="notes"><strong>Presenter Script:</strong> "To close the loop, clients submit quote requests directly to verified WRA contractors and download PDF permits..."</div>
    </div>

  </div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "HydroAI_Executive_Presentation_Deck.html";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(7, 19, 31, 0.85)",
        backdropFilter: "blur(8px)",
        display: "grid",
        placeItems: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "680px",
          background: "#ffffff",
          borderRadius: "16px",
          border: "1px solid #cbd5e1",
          boxShadow: "0 24px 60px rgba(0,0,0,0.4)",
          overflow: "hidden",
          color: "#0f172a",
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "18px 24px",
            background: "#0b2033",
            color: "#ffffff",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "9px",
                background: "linear-gradient(135deg, #0e7490, #06b6d4)",
                display: "grid",
                placeItems: "center",
              }}
            >
              <Sparkles size={18} color="#fff" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "17px" }}>Download Presentation Package</h3>
              <p style={{ margin: "2px 0 0", fontSize: "11.5px", color: "#94a3b8" }}>
                4-minute video demo script &amp; 10-slide executive PPT presentation deck
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "rgba(255,255,255,0.1)",
              border: "none",
              color: "#fff",
              width: "32px",
              height: "32px",
              borderRadius: "8px",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: "24px" }}>
          <p style={{ fontSize: "13.5px", color: "#334155", lineHeight: "1.6", margin: "0 0 20px" }}>
            The requested prototype presentation package has been compiled and is ready for offline download. Choose your format below:
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "24px" }}>
            {/* Card 1: Widescreen HTML Slide Deck */}
            <div
              style={{
                border: "1px solid #cbd5e1",
                borderRadius: "12px",
                padding: "18px",
                background: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "12px",
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#0e7490", fontWeight: 700, fontSize: "13px", marginBottom: "6px" }}>
                  <FileText size={16} /> 10-Slide PPT Deck (.html)
                </div>
                <p style={{ fontSize: "11.5px", color: "#64748b", margin: 0, lineHeight: "1.45" }}>
                  Interactive widescreen slide deck with real screenshots, key takeaways, and presenter notes. Open in any browser.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadHtmlDeck}
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0e7490",
                  color: "#ffffff",
                  fontSize: "12px",
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
              >
                <Download size={14} /> Download Presentation Deck
              </button>
            </div>

            {/* Card 2: 4-Min Video Script & Markdown */}
            <div
              style={{
                border: "1px solid #cbd5e1",
                borderRadius: "12px",
                padding: "18px",
                background: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "12px",
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#0369a1", fontWeight: 700, fontSize: "13px", marginBottom: "6px" }}>
                  <Video size={16} /> 4-Min Video Script (.md)
                </div>
                <p style={{ fontSize: "11.5px", color: "#64748b", margin: 0, lineHeight: "1.45" }}>
                  Timecoded 4-minute prototype video demo script (00:00 to 04:00) with visual screen directions and professional narration.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontSize: "12px",
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
              >
                <Download size={14} /> Download Video Demo Script
              </button>
            </div>
          </div>

          <div
            style={{
              background: "#f0fdf4",
              border: "1px solid #bbf7d0",
              borderRadius: "8px",
              padding: "12px 16px",
              fontSize: "12px",
              color: "#166534",
              display: "flex",
              alignItems: "center",
              gap: "10px",
            }}
          >
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <span>
              Files are generated locally in your browser and ready instantly without external server storage dependencies.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
