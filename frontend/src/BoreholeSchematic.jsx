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

  const topY = 32;
  const botY = 232;
  const span = botY - topY;
  const swlY = topY + Math.min(0.76, Math.max(0.14, swlVal / Math.max(1, targetD))) * span;
  const pumpY = Math.min(botY - 58, Math.max(swlY + 18, topY + span * 0.62));
  const sealBotY = topY + 24;

  return (
    <div className="borehole-schematic-card">
      <div className="borehole-schematic-card__header">
        <div>
          <span className="borehole-schematic-eyebrow">PRELIMINARY WELL DESIGN</span>
          <h4>Borehole Cross-Section Schematic</h4>
        </div>
        {hitPct != null && (
          <span className={`borehole-verdict-tag ${hitPct >= 65 ? "high" : hitPct >= 40 ? "med" : "low"}`}>
            {hitPct >= 65 ? "High Potential" : hitPct >= 40 ? "Moderate Potential" : "Low Potential"} · {hitPct}%
          </span>
        )}
      </div>

      <div className="borehole-schematic-grid">
        <svg viewBox="0 0 260 260" className="borehole-schematic-svg" aria-label="Borehole schematic">
          <defs>
            <linearGradient id="bhWater" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#0284c7" stopOpacity="0.96" />
            </linearGradient>
          </defs>

          {/* Ground strata background */}
          <rect x="0" y="0" width="260" height="32" fill="#e2f3e8" />
          <rect x="0" y="32" width="260" height="58" fill="#d8c3a5" />
          <rect x="0" y="90" width="260" height="72" fill="#94a3b8" />
          <rect x="0" y="162" width="260" height="98" fill="#475569" />

          {/* Bentonite sanitary seal collar (0-15m) */}
          <rect x="108" y={topY} width="44" height={sealBotY - topY} fill="#64748b" />
          {/* Gravel pack annulus around lower aquifer zone */}
          <rect x="110" y={sealBotY} width="40" height={botY - sealBotY} fill="#cbd5e1" fillOpacity="0.45" />

          {/* Surface sanitary pad & wellhead */}
          <rect x="96" y="24" width="68" height="8" rx="1.5" fill="#475569" />
          <rect x="112" y="12" width="36" height="12" rx="2" fill="#0b2033" />
          <rect x="121" y="5" width="18" height="7" rx="1.5" fill="#0e7490" />

          {/* Borehole casing */}
          <rect x="116" y="32" width="28" height="200" fill="#0f172a" />
          {/* Water column below SWL */}
          <rect x="119" y={swlY} width="22" height={botY - swlY} fill="url(#bhWater)" />

          {/* Riser pipe & Submersible pump unit */}
          <rect x="128.5" y="12" width="3" height={pumpY - 12} fill="#e2e8f0" />
          <rect x="124" y={pumpY} width="12" height="22" rx="2" fill="#0f172a" stroke="#67e8f9" strokeWidth="1" />

          {/* Slotted screen zone */}
          <g stroke="#bae6fd" strokeWidth="1.5">
            {[0, 8, 16, 24, 32, 40].map((offset) => (
              <line key={offset} x1="119" y1={botY - 52 + offset} x2="141" y2={botY - 52 + offset} />
            ))}
          </g>

          {/* Sanitary seal label */}
          <text x="155" y={topY + 14} fontSize="8.5" fontWeight="700" fill="#334155">
            Sanitary Seal
          </text>

          {/* SWL dashed marker */}
          <line x1="14" y1={swlY} x2="246" y2={swlY} stroke="#0284c7" strokeWidth="1.5" strokeDasharray="4 3" />
          <text
            x="12"
            y={swlY - 5}
            fontSize="10"
            fontWeight="700"
            fill="#0b2033"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            SWL ~{swlVal}m
          </text>

          {/* Total depth marker */}
          <line x1="14" y1={botY} x2="246" y2={botY} stroke="#f8fafc" strokeWidth="1.5" strokeDasharray="4 3" />
          <text
            x="152"
            y={botY - 7}
            fontSize="9.5"
            fontWeight="700"
            fill="#f8fafc"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            TD {minD}–{maxD}m
          </text>
          <text x="152" y={botY - 29} fontSize="9" fontWeight="600" fill="#bae6fd">
            Screen + Gravel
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
