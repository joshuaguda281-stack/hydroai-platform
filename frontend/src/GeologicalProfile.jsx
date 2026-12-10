import React from "react";
import { Layers } from "lucide-react";

const layerClasses = [
  "geology-layer--surface",
  "geology-layer--aquifer",
  "geology-layer--rock",
  "geology-layer--deep",
  "geology-layer--reference",
  "geology-layer--reference-dark",
];

function getDepthNumbers(label = "") {
  return (String(label).match(/\d+(?:\.\d+)?/g) || []).map(Number);
}

function getLayerThickness(item) {
  const numbers = getDepthNumbers(item.depth_span_label);

  if (numbers.length >= 2) {
    return Math.max(0.1, Math.abs(numbers[1] - numbers[0]));
  }

  return 1;
}

export default function GeologicalProfile({
  layers = [],
  isOpenWater = false,
}) {
  if (!Array.isArray(layers) || layers.length === 0) return null;

  const siteLayers = isOpenWater ? layers.slice(0, 1) : layers.slice(0, 2);
  const referenceLayers = layers.slice(isOpenWater ? 1 : 2);

  const thicknesses = siteLayers.map(getLayerThickness);
  const totalThickness =
    thicknesses.reduce((sum, value) => sum + value, 0) || 1;

  return (
    <section className="geology-panel">
      <header className="geology-panel__header">
        <div className="geology-panel__heading">
          <div className="geology-panel__icon" style={{ color: "#0e7490" }}>
            <Layers size={22} />
          </div>
          <div>
            <span className="geology-panel__eyebrow">
              SUBSURFACE INTELLIGENCE
            </span>
            <h3>
              {isOpenWater
                ? "Water Column Interpretation"
                : "Geological Subsurface Profile"}
            </h3>
            <p>
              {isOpenWater
                ? "Conceptual water-column and lakebed or seabed interpretation."
                : "A conceptual interpretation of the subsurface conditions at the selected location."}
            </p>
          </div>
        </div>

        <span className="geology-panel__badge">
          Conceptual profile
        </span>
      </header>

      {!isOpenWater && (
        <figure className="geology-cutaway-figure" style={{ margin: "0 0 16px" }}>
          <img
            src="/images/aquifer-cross-section.jpg"
            alt="Conceptual East African volcanic and fractured aquifer cross-section"
            referrerPolicy="no-referrer"
          />
          <figcaption>
            Conceptual hydrogeological cutaway: weathered overburden, perched clay lens, fractured volcanic aquifer horizon, and deeper basement bedrock.
          </figcaption>
        </figure>
      )}

      <div className="geology-panel__body">
        <div className="geology-panel__visual">
          <div className="geology-panel__visual-label">
            INTERPRETED LAYERS
          </div>

          <div className="geology-column">
            {siteLayers.map((item, index) => {
              const proportionalHeight = Math.max(
                65,
                (thicknesses[index] / totalThickness) * 260
              );

              return (
                <div
                  key={`${item.zone_name}-${index}`}
                  className={`geology-column__layer ${
                    layerClasses[index] || layerClasses[0]
                  }`}
                  style={{
                    flex: `${thicknesses[index]} 1 0`,
                    minHeight: `${proportionalHeight}px`,
                  }}
                >
                  <span className="geology-column__index mono-tabular">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <strong>
                    {index === 0 ? "SURFACE ZONE" : "DEEPER ZONE"}
                  </strong>
                  <span className="mono-tabular">{item.depth_span_label}</span>
                </div>
              );
            })}
          </div>

          <div className="geology-panel__scale-note mono-tabular">
            <span>0 m</span>
            <span>Conceptual depth sequence</span>
          </div>
        </div>

        <div className="geology-layer-list">
          <div className="geology-layer-list__heading">
            Layer interpretation
          </div>

          {siteLayers.map((item, index) => (
            <article
              key={`${item.zone_name}-description`}
              className={`geology-layer-card ${
                layerClasses[index] || layerClasses[0]
              }`}
            >
              <div className="geology-layer-card__top">
                <div>
                  <span className="geology-layer-card__number mono-tabular">
                    LAYER {String(index + 1).padStart(2, "0")}
                  </span>
                  <h4>{item.zone_name}</h4>
                </div>

                <span className="geology-layer-card__depth mono-tabular">
                  {item.depth_span_label}
                </span>
              </div>

              <div className="geology-layer-card__field">
                <span>COMPOSITION</span>
                <p>{item.composition || "Not specified"}</p>
              </div>

              <div className="geology-layer-card__field">
                <span>PHYSICAL STATE</span>
                <p>{item.physical_state || "Not specified"}</p>
              </div>

              <div className="geology-layer-card__relevance">
                <strong>Hydrogeological relevance</strong>
                <p>{item.relevance_to_project || "Not specified"}</p>
              </div>
            </article>
          ))}
        </div>
      </div>

      {!isOpenWater && referenceLayers.length > 0 && (
        <details className="geology-reference">
          <summary>
            Earth crust reference architecture
            <span className="mono-tabular">{referenceLayers.length} reference zones</span>
          </summary>

          <div className="geology-reference__grid">
            {referenceLayers.map((item, index) => (
              <article
                key={`${item.zone_name}-reference-${index}`}
                className="geology-reference__item"
              >
                <h4>{item.zone_name}</h4>
                <span className="mono-tabular">{item.depth_span_label}</span>
                <p>{item.composition}</p>
                <p>{item.physical_state}</p>
              </article>
            ))}
          </div>

          <p className="geology-reference__notice">
            These are general geological reference descriptions. They are
            not measurements of the selected site or confirmed drilling targets.
          </p>
        </details>
      )}

      <footer className="geology-panel__disclaimer">
        <strong>Scientific interpretation notice</strong>
        <p>
          This profile is conceptual and model-assisted. It is not a measured
          borehole lithology log or confirmation of aquifer presence.
          Confirm subsurface conditions through professional field
          investigation and appropriate geophysical surveys.
        </p>
      </footer>
    </section>
  );
}
