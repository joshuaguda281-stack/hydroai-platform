import React from "react";

export default function BoreholeSchematic({
  depthRange,
  swl,
  screenInterval,
  yieldRange,
  hitPct,
}) {
  const minD = depthRange?.[0] ?? 120;
  const maxD = depthRange?.[1] ?? 180;
  const targetD = Math.round((minD + maxD) / 2);
  const swlVal = swl != null ? Number(swl) : Math.round(targetD * 0.35);

  const svgH = 260;
  const topY = 32;
  const botY = 232;
  const span = botY - topY;
  const swlY = topY + Math.min(0.85, Math.max(0.1, swlVal / Math.max(1, targetD))) * span;

  return (
    <div className="borehole-schematic-card">
      <div className="borehole-schematic-card__header">
        <div>
          <span className="borehole-schematic-eyebrow">PRELIMINARY WELL DESIGN</span>
          <h4>Borehole Cross-Section Schematic</h4>
        </div>
        {hitPct != null && (
          <span className={`borehole-verdict-pill ${hitPct >= 65 ? "high" : hitPct >= 40 ? "med" : "low"}`}>
            {hitPct >= 65 ? "High Potential" : hitPct >= 40 ? "Moderate Potential" : "Low Potential"} · {hitPct}%
          </span>
        )}
      </div>

      <div className="borehole-schematic-grid">
        <svg viewBox="0 0 260 260" className="borehole-schematic-svg" aria-label="Borehole schematic">
          <defs>
            <linearGradient id="bhSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f2942" />
              <stop offset="100%" stopColor="#1e3a5f" />
            </linearGradient>
            <linearGradient id="bhWater" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#0284c7" stopOpacity="0.95" />
            </linearGradient>
          </defs>

          {/* Ground strata background */}
          <rect x="0" y="0" width="260" height="32" fill="#dcfce7" />
          <rect x="0" y="32" width="260" height="58" fill="#d6c4b0" />
          <rect x="0" y="90" width="260" height="72" fill="#94a3b8" />
          <rect x="0" y="162" width="260" height="98" fill="#475569" />

          {/* Surface wellhead */}
          <rect x="108" y="14" width="44" height="18" rx="3" fill="#0f172a" />
          <rect x="118" y="6" width="24" height="10" rx="2" fill="#0284c7" />

          {/* Borehole shaft */}
          <rect x="116" y="32" width="28" height="200" fill="#0f172a" />
          {/* Water column below SWL */}
          <rect x="119" y={swlY} width="22" height={botY - swlY} fill="url(#bhWater)" />

          {/* Slotted screen zone */}
          <g stroke="#bae6fd" strokeWidth="1.5">
            {[0, 8, 16, 24, 32, 40].map((offset) => (
              <line key={offset} x1="119" y1={botY - 52 + offset} x2="141" y2={botY - 52 + offset} />
            ))}
          </g>

          {/* SWL dashed marker */}
          <line x1="20" y1={swlY} x2="245" y2={swlY} stroke="#0284c7" strokeWidth="1.5" strokeDasharray="4 3" />
          <text x="12" y={swlY - 5} fontSize="10" fontWeight="700" fill="#0f172a">
            SWL ~{swlVal}m
          </text>

          {/* Total depth marker */}
          <line x1="20" y1={botY} x2="245" y2={botY} stroke="#f8fafc" strokeWidth="1.5" strokeDasharray="4 3" />
          <text x="150" y={botY - 6} fontSize="10" fontWeight="700" fill="#f8fafc">
            TD {minD}–{maxD}m
          </text>
          <text x="150" y={botY - 28} fontSize="9.5" fontWeight="600" fill="#bae6fd">
            Screen Zone
          </text>
        </svg>

        <div className="borehole-schematic-specs">
          <div className="borehole-spec-item">
            <span>TARGET DRILLING DEPTH</span>
            <strong>{minD} – {maxD} m</strong>
          </div>
          <div className="borehole-spec-item">
            <span>STATIC WATER LEVEL (SWL)</span>
            <strong>{swl != null ? `${swl} m bgl` : "Estimated"}</strong>
          </div>
          <div className="borehole-spec-item">
            <span>SCREEN INTERVAL</span>
            <strong>{screenInterval || `${Math.max(40, targetD - 45)}–${targetD} m`}</strong>
          </div>
          <div className="borehole-spec-item">
            <span>ESTIMATED YIELD</span>
            <strong>
              {yieldRange ? `${yieldRange[0]}–${yieldRange[1]} m³/hr` : "Pending"}
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
}
