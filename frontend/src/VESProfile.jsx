import React from "react";

function resistivityColor(value) {
  if (value < 10) return "#0f766e";
  if (value < 30) return "#0891b2";
  if (value < 100) return "#2563eb";
  if (value < 300) return "#7c3aed";
  return "#b45309";
}

export default function VESProfile({ layers = [], inversion = null }) {
  if (!Array.isArray(layers) || layers.length === 0) return null;

  const maxDepth = Math.max(
    1,
    ...layers.map((layer) => Number(layer.depth_to_m) || 0)
  );

  const height = Math.max(300, Math.min(480, maxDepth * 5 + 80));
  const top = 30;
  const bottom = height - 35;
  const plotHeight = bottom - top;
  const profileX = 175;
  const profileWidth = 155;

  const y = (depth) =>
    top + (Math.max(0, Number(depth) || 0) / maxDepth) * plotHeight;

  const ticks = Array.from({ length: 5 }, (_, i) => (maxDepth * i) / 4);

  const target = inversion?.target_aquifer_depth_m;
  const hasTarget =
    Array.isArray(target) &&
    target.length >= 2 &&
    target.every((value) => Number.isFinite(Number(value)));

  const indicators = [
    {
      label: "VALID SOUNDINGS",
      value: inversion?.stations_count ?? "—",
      unit: "measurement stations",
    },
    {
      label: "AB/2 INVESTIGATION RANGE",
      value:
        inversion?.ab2_min_m != null && inversion?.ab2_max_m != null
          ? `${inversion.ab2_min_m}–${inversion.ab2_max_m}`
          : "—",
      unit: "metres",
    },
    {
      label: "RMS FIT ERROR",
      value: inversion?.rms_error_pct != null
        ? `${inversion.rms_error_pct}%`
        : "—",
      unit: "inversion residual",
    },
    {
      label: "MODEL-INDICATED TARGET",
      value: hasTarget ? `${target[0]}–${target[1]}` : "—",
      unit: hasTarget ? "metres depth" : "No target interval returned",
    },
  ];

  return (
    <section className="ves-intelligence">
      <header className="ves-intelligence__header">
        <div className="ves-intelligence__heading">
          <div className="ves-intelligence__icon">VES</div>
          <div>
            <span className="ves-intelligence__eyebrow">
              GEOPHYSICAL INVESTIGATION
            </span>
            <h3>Electrical Resistivity Interpretation</h3>
            <p>
              One-dimensional subsurface model derived from Vertical
              Electrical Sounding data.
            </p>
          </div>
        </div>
        <span className="ves-intelligence__badge">1D INVERSION</span>
      </header>

      {inversion && (
        <div className="ves-intelligence__indicators">
          {indicators.map((item) => (
            <article className="ves-indicator" key={item.label}>
              <span>{item.label}</span>
              <strong className="mono-tabular">{item.value}</strong>
              <small>{item.unit}</small>
            </article>
          ))}
        </div>
      )}

      <section className="ves-plot-section">
        <div className="ves-section-heading">
          <div>
            <span>SUBSURFACE MODEL</span>
            <h4>Resistivity by Depth</h4>
          </div>
          <span className="ves-section-heading__unit mono-tabular">Ω·m</span>
        </div>

        <div className="ves-profile-layout">
          <div className="ves-profile-visual">
            <svg
              viewBox={`0 0 560 ${height}`}
              role="img"
              aria-label="One-dimensional electrical resistivity model showing interpreted subsurface layers by depth"
              className="ves-profile-svg"
            >
              {ticks.map((depth, index) => {
                const position = y(depth);
                return (
                  <g key={index}>
                    <line
                      x1="65"
                      y1={position}
                      x2="545"
                      y2={position}
                      stroke="#dce5ed"
                      strokeDasharray="4 5"
                    />
                    <text
                      x="56"
                      y={position + 4}
                      fontSize="10"
                      fill="#64748b"
                      textAnchor="end"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {depth.toFixed(1)} m
                    </text>
                  </g>
                );
              })}

              <text x="65" y="15" fontSize="10" fill="#64748b">
                DEPTH
              </text>

              {layers.map((layer, index) => {
                const y1 = y(layer.depth_from_m);
                const y2 = y(layer.depth_to_m);
                const segmentHeight = Math.max(2, y2 - y1);
                const resistivity = Number(layer.resistivity_ohm_m);
                const color = resistivityColor(
                  Number.isFinite(resistivity) ? resistivity : 0
                );

                return (
                  <g key={layer.layer ?? index}>
                    <rect
                      x={profileX}
                      y={y1}
                      width={profileWidth}
                      height={segmentHeight}
                      fill={color}
                      fillOpacity="0.92"
                      stroke="#ffffff"
                      strokeWidth="2"
                      rx="2"
                    />

                    {segmentHeight >= 22 && (
                      <text
                        x={profileX + profileWidth / 2}
                        y={y1 + segmentHeight / 2 + 4}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill="#ffffff"
                      >
                        Layer {layer.layer ?? index + 1}
                      </text>
                    )}

                    <line
                      x1={profileX + profileWidth}
                      y1={y1 + segmentHeight / 2}
                      x2="350"
                      y2={y1 + segmentHeight / 2}
                      stroke={color}
                      strokeWidth="1.5"
                    />

                    <text
                      x="360"
                      y={y1 + segmentHeight / 2 - 3}
                      fontSize="11"
                      fill="#17364d"
                      fontWeight="700"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {Number.isFinite(resistivity)
                        ? `${resistivity.toLocaleString()} Ω·m`
                        : "Not available"}
                    </text>

                    <text
                      x="360"
                      y={y1 + segmentHeight / 2 + 12}
                      fontSize="9"
                      fill="#64748b"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {layer.thickness_m != null
                        ? `${Number(layer.thickness_m).toFixed(1)} m thick`
                        : `${Number(layer.depth_from_m).toFixed(1)}–${Number(layer.depth_to_m).toFixed(1)} m`}
                    </text>
                  </g>
                );
              })}

              <text
                x={profileX + profileWidth / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
              >
                MODELLED LAYERS
              </text>
            </svg>
          </div>

          <div className="ves-resistivity-legend">
            <strong>Resistivity classification</strong>
            {[
              ["#0f766e", "< 10 Ω·m", "Very low"],
              ["#0891b2", "10–30 Ω·m", "Low"],
              ["#2563eb", "30–100 Ω·m", "Moderate"],
              ["#7c3aed", "100–300 Ω·m", "High"],
              ["#b45309", "> 300 Ω·m", "Very high"],
            ].map(([color, range, label]) => (
              <div className="ves-legend-item" key={range}>
                <span
                  className="ves-legend-swatch"
                  style={{ background: color }}
                />
                <span className="mono-tabular">{range}</span>
                <small>{label}</small>
              </div>
            ))}
            <p>
              Resistivity alone does not identify lithology or prove
              groundwater presence.
            </p>
          </div>
        </div>
      </section>

      <section className="ves-layer-section">
        <div className="ves-section-heading">
          <div>
            <span>INTERPRETED FORMATIONS</span>
            <h4>Layer-by-Layer Analysis</h4>
          </div>
          <span className="ves-layer-count mono-tabular">
            {layers.length} layers
          </span>
        </div>

        <div className="ves-table-wrapper">
          <table className="ves-layer-table">
            <thead>
              <tr>
                <th>Layer</th>
                <th>Depth interval</th>
                <th>Resistivity</th>
                <th>Hydrogeological interpretation</th>
              </tr>
            </thead>
            <tbody>
              {layers.map((layer, index) => (
                <tr key={layer.layer ?? index}>
                  <td>
                    <span className="ves-layer-number mono-tabular">
                      {layer.layer ?? index + 1}
                    </span>
                  </td>
                  <td className="mono-tabular">
                    {layer.depth_from_m}–{layer.depth_to_m} m
                  </td>
                  <td className="ves-resistivity-value mono-tabular">
                    {layer.resistivity_ohm_m} Ω·m
                  </td>
                  <td>
                    <strong>{layer.hydro_interpretation || "Not specified"}</strong>
                    {layer.anomaly_flag && (
                      <span className="ves-anomaly">
                        {layer.anomaly_flag}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {inversion && (
        <section className="ves-inversion-summary">
          <div className="ves-inversion-summary__icon">i</div>
          <div>
            <strong>Inversion interpretation</strong>
            <p>
              {hasTarget
                ? `The inversion identifies a model-indicated target interval between ${target[0]} m and ${target[1]} m depth.`
                : "No model-indicated target interval was returned by this inversion."}
              {" "}The RMS fit error describes the difference between observed
              apparent resistivity and the model response; it does not establish
              geological accuracy or aquifer productivity.
            </p>
          </div>
        </section>
      )}

      <footer className="ves-scientific-notice">
        <strong>Scientific limitations &amp; field verification</strong>
        <p>
          This is a one-dimensional, model-derived resistivity profile, not a
          measured borehole lithology log. Resistivity is non-unique and can be
          influenced by clay content, salinity, saturation, porosity and
          geological conditions. A possible aquifer interval is interpretative,
          not confirmation of groundwater. Correlate the results with local
          geology, field observations and appropriate pumping tests before
          making drilling decisions.
        </p>
      </footer>
    </section>
  );
}
