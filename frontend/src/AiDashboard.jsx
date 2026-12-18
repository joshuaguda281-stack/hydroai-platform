import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Crosshair,
  Droplets,
  Layers,
  Pickaxe,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { AI_ROLES, QUICK_PRESETS } from "./hydroAdvisorConfig.js";
import { AdvisorMessageList } from "./hydroAdvisorShared.jsx";
import "./ai-dashboard.css";

function HitProbabilityGauge({ pct }) {
  const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
  const r = 24;
  const circumference = 2 * Math.PI * r;
  const strokeDashoffset = circumference - (safePct / 100) * circumference;

  const strokeColor =
    safePct >= 70 ? "#34d399" : safePct >= 50 ? "#22d3ee" : "#fbbf24";

  return (
    <div className="ai-gauge-wrap" aria-label={`Uncalibrated aquifer screening score ${safePct} out of 100`}>
      <svg className="ai-gauge-svg" viewBox="0 0 60 60">
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke="rgba(56, 189, 248, 0.16)"
          strokeWidth="5.5"
        />
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          transform="rotate(-90 30 30)"
          style={{ transition: "stroke-dashoffset 450ms ease" }}
        />
      </svg>
      <span className="ai-gauge-label">{safePct}%</span>
    </div>
  );
}

export default function AiDashboard({
  roles = AI_ROLES,
  selectedRole = AI_ROLES[0],
  onSelectRole,
  messages = [],
  chatLoading = false,
  engineLabel = "Hydro-Core Spatial AI",
  onSendMessage,
  onClearChat,
  briefing,
  briefingLoading = false,
  briefingError = "",
  onRefreshBriefing,
  coords,
  area,
  onSelectSite,
  onOpenMapAnalysis,
  onOpenMarketplace,
}) {
  const [input, setInput] = useState("");
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, chatLoading]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || chatLoading || !onSendMessage) return;
    setInput("");
    onSendMessage(trimmed);
  };

  const m = briefing?.metrics;
  const verdict = briefing?.goNoGoVerdict;

  const verdictClass =
    verdict?.status === "GO"
      ? "is-go"
      : verdict?.status === "CONDITIONAL GO"
        ? "is-cond"
        : "is-hold";

  const maxDepth = Number(m?.depthRangeM?.[1] || 180);
  const screenStart = Number(m?.screenIntervalM?.[0] || Math.round(maxDepth * 0.55));
  const vadosePct = Math.max(20, Math.min(78, Math.round((screenStart / maxDepth) * 100)));
  const aquiferPct = 100 - vadosePct;

  return (
    <div className="ai-dash-shell">
      <div className="ai-dash-container">
        {/* Top Command Header */}
        <header className="ai-dash-header">
          <div>
            <div className="ai-dash-header__meta">
              <Bot size={15} color="#38bdf8" />
              <span>HydroAI Unified Intelligence Dashboard</span>
              <span className="ai-live-badge">
                <span className="ai-live-badge__dot" />
                <span>{engineLabel}</span>
              </span>
            </div>
            <h1 className="ai-dash-header__title">
              {area || "Selected Borehole Site"}
            </h1>
            <p className="ai-dash-header__sub">
              <span className="ai-dash-header__coords">
                {Number(coords.lat).toFixed(5)}°, {Number(coords.lng).toFixed(5)}°
              </span>
              {briefing?.formation?.name && (
                <>
                  <span>·</span>
                  <span>{briefing.formation.name}</span>
                </>
              )}
            </p>
          </div>

          <div className="ai-dash-header__controls">
            <select
              aria-label="Jump to preset Kenyan siting location"
              value=""
              onChange={(e) => {
                const chosen = QUICK_PRESETS.find((p) => p.label === e.target.value);
                if (chosen && onSelectSite) {
                  onSelectSite({ lat: chosen.lat, lng: chosen.lng }, chosen.area);
                }
              }}
              className="ai-dash-select"
            >
              <option value="" disabled>
                Jump to Kenya Preset...
              </option>
              {QUICK_PRESETS.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => onRefreshBriefing && onRefreshBriefing()}
              disabled={briefingLoading}
              className="ai-dash-btn"
            >
              <RefreshCw size={13} className={briefingLoading ? "ai-spin" : ""} />
              <span>{briefingLoading ? "Scanning..." : "Refresh AI Scan"}</span>
            </button>

            <button
              type="button"
              onClick={onOpenMapAnalysis}
              className="ai-dash-btn is-primary"
            >
              <Crosshair size={13} />
              <span>Open Siting Map</span>
            </button>
          </div>
        </header>

        {briefingError && (
          <div className="ai-error-banner" role="alert">
            <AlertTriangle size={16} color="#f87171" style={{ flexShrink: 0 }} />
            <span>{briefingError}</span>
          </div>
        )}

        {/* GO / NO-GO Verdict + 4 Graphical KPI Cards */}
        {briefing && (
          <>
            <section className={`ai-verdict-banner ${verdictClass}`}>
              <div>
                <div className="ai-verdict-banner__head">
                  {verdict?.status === "GO" ? (
                    <CheckCircle2 size={17} color="#34d399" />
                  ) : (
                    <AlertTriangle
                      size={17}
                      color={verdict?.status === "HOLD / DO NOT DRILL" ? "#f87171" : "#fbbf24"}
                    />
                  )}
                  <span className="ai-verdict-banner__status">{verdict?.status}</span>
                  <span>·</span>
                  <strong className="ai-verdict-banner__headline">{verdict?.headline}</strong>
                </div>
                <p className="ai-verdict-banner__rationale">{verdict?.rationale}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onSendMessage &&
                  onSendMessage(
                    "Generate an executive drilling & hydrogeological action plan for this site."
                  )
                }
                className="ai-dash-btn"
              >
                <Sparkles size={13} />
                <span>Ask {selectedRole.name} for Action Plan</span>
              </button>
            </section>

            {/* 4-Column Graphical Telemetry */}
            <section className="ai-kpi-grid" aria-label="Hydrogeological telemetry KPIs">
              <div className="ai-kpi-card">
                <div className="ai-kpi-card__body">
                  <div className="ai-kpi-card__label">Siting Screening Score</div>
                  <div className="ai-kpi-card__value is-cyan">{m.hitProbabilityPct}%</div>
                  <div className="ai-kpi-card__sub">Slope {m.slopeDeg}°</div>
                </div>
                <HitProbabilityGauge pct={m.hitProbabilityPct} />
              </div>

              <div className="ai-kpi-card">
                <div className="ai-kpi-card__body">
                  <div className="ai-kpi-card__label">Target Drilling Depth</div>
                  <div className="ai-kpi-card__value">
                    {m.depthRangeM[0]}–{m.depthRangeM[1]} m
                  </div>
                  <div className="ai-depth-bar" title={`Slotted screen ${m.screenIntervalM[0]}–${m.screenIntervalM[1]} m`}>
                    <div className="ai-depth-bar__vadose" style={{ width: `${vadosePct}%` }} />
                    <div className="ai-depth-bar__aquifer" style={{ width: `${aquiferPct}%` }} />
                  </div>
                  <div className="ai-depth-legend">
                    <span>Cased 0–{m.screenIntervalM[0]}m</span>
                    <span>Screen {m.screenIntervalM[0]}–{m.screenIntervalM[1]}m</span>
                  </div>
                </div>
              </div>

              <div className="ai-kpi-card">
                <div className="ai-kpi-card__body">
                  <div className="ai-kpi-card__label">SWL &amp; Expected Yield</div>
                  <div className="ai-kpi-card__value is-emerald">{m.staticWaterLevelM} m</div>
                  <div className="ai-kpi-card__sub">
                    Yield {m.yieldRangeM3Hr[0]}–{m.yieldRangeM3Hr[1]} m³/h · Bal{" "}
                    {m.netWaterBalance30dMm >= 0 ? "+" : ""}
                    {m.netWaterBalance30dMm} mm
                  </div>
                </div>
              </div>

              <div className="ai-kpi-card">
                <div className="ai-kpi-card__body">
                  <div className="ai-kpi-card__label">Fault &amp; Fluoride Risk</div>
                  <div className="ai-kpi-card__value is-amber">
                    {m.nearestFaultM !== null ? `${Math.round(m.nearestFaultM)} m` : "N/A"}
                  </div>
                  <div className="ai-kpi-card__sub">
                    F⁻ Risk {m.highFluorideRiskPct}% ·{" "}
                    {m.nearestFaultName || "Regional fracture belt"}
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {/* Main Split Cockpit */}
        <div className="ai-cockpit-grid">
          {/* LEFT: Unified AI Adviser Console */}
          <section className="ai-console-card" aria-label="Unified AI Hydrogeologist Console">
            <div className="ai-console-toolbar">
              <div className="ai-console-roles" role="tablist" aria-label="Advisor Personas">
                {roles.map((role) => {
                  const Icon = role.icon;
                  const active = selectedRole.id === role.id;
                  return (
                    <button
                      key={role.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onSelectRole && onSelectRole(role)}
                      className={`hydro-role-pill ${active ? "is-active" : ""}`}
                    >
                      <Icon size={13} />
                      <span>{role.name}</span>
                    </button>
                  );
                })}
              </div>

              {onClearChat && (
                <button
                  type="button"
                  onClick={onClearChat}
                  className="ai-console-clear"
                  title="Reset conversation"
                >
                  <Trash2 size={12} />
                  <span>Clear</span>
                </button>
              )}
            </div>

            <div className="ai-console-persona-bar">
              <span>
                <strong>{selectedRole.name}</strong> · {selectedRole.focus}
              </span>
              <span className="ai-bh-code">Synced Unified Advisor</span>
            </div>

            <div className="ai-console-thread">
              <AdvisorMessageList
                messages={messages}
                selectedRole={selectedRole}
                isLoading={chatLoading}
                bottomRef={chatEndRef}
                loadingText="Synthesizing borehole logs, fault lineaments & hydrogeology..."
              />
            </div>

            <div className="hydro-drawer-prompts">
              <div className="hydro-drawer-prompts__list">
                {selectedRole.prompts.map((promptText, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={chatLoading}
                    onClick={() => onSendMessage && onSendMessage(promptText)}
                    className="hydro-prompt-chip"
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="hydro-chat-form">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={chatLoading}
                placeholder={`Ask ${selectedRole.name} anything about ${area || "this site"}...`}
                className="hydro-chat-input"
              />
              <button
                type="submit"
                disabled={chatLoading || !input.trim()}
                className="hydro-chat-send"
              >
                <Send size={14} />
                <span>Send</span>
              </button>
            </form>
          </section>

          {/* RIGHT: Spatial Grounding & Engineering Schedule Rail */}
          <aside className="ai-rail-stack">
            {briefing?.recommendedRig && (
              <div className="ai-intel-card">
                <div className="ai-intel-card__head">
                  <div className="ai-intel-card__title">
                    <Wrench size={14} />
                    <span>AI Rig &amp; Casing Specification</span>
                  </div>
                  {m && (
                    <span className="ai-intel-card__budget">
                      KES {(m.estimatedCostKes[0] / 1e6).toFixed(2)}M–
                      {(m.estimatedCostKes[1] / 1e6).toFixed(2)}M
                    </span>
                  )}
                </div>

                <dl className="ai-spec-list">
                  <div>
                    <dt>Drilling Method</dt>
                    <dd>{briefing.recommendedRig.method}</dd>
                  </div>
                  <div>
                    <dt>Casing &amp; Slotted Screen</dt>
                    <dd>{briefing.recommendedRig.casingSpec}</dd>
                  </div>
                  <div>
                    <dt>Pump Sizing</dt>
                    <dd>{briefing.recommendedRig.pumpRecommendation}</dd>
                  </div>
                </dl>

                <button
                  type="button"
                  onClick={() =>
                    onSendMessage &&
                    onSendMessage(
                      `Compare DTH hammer vs mud rotary for this ${m?.depthRangeM?.[1] || 180}m target and detail the casing schedule.`
                    )
                  }
                  className="ai-full-btn"
                >
                  <Pickaxe size={13} />
                  <span>Ask Eng. Maina to Breakdown Rig Costs</span>
                </button>
              </div>
            )}

            {briefing?.nearbyBoreholes && (
              <div className="ai-intel-card">
                <div className="ai-intel-card__head">
                  <div className="ai-intel-card__title">
                    <Droplets size={14} />
                    <span>
                      Closest Reference Boreholes ({briefing.nearbyBoreholes.length})
                    </span>
                  </div>
                  <span style={{ fontSize: 11, color: "#94a3b8" }}>Click to pivot site</span>
                </div>

                <div className="ai-bh-list">
                  {briefing.nearbyBoreholes.map((bh) => (
                    <div key={bh.id} className="ai-bh-row">
                      <div style={{ minWidth: 0 }}>
                        <div className="ai-bh-row__name">
                          <span
                            className={`ai-bh-dot ${
                              bh.is_successful ? "is-ok" : "is-dry"
                            }`}
                          />
                          <span className="ai-bh-code">{bh.site_code}</span>
                          <span
                            style={{
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {bh.area_name}
                          </span>
                        </div>
                        <div className="ai-bh-row__stats">
                          {bh.distance_km} km away · {bh.total_depth_m ?? "—"} m ·{" "}
                          {bh.yield_m3_hr ?? "—"} m³/h
                          {bh.high_fluoride ? " · High F⁻" : ""}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onSelectSite &&
                          onSelectSite(
                            { lat: bh.latitude, lng: bh.longitude },
                            `${bh.site_code} (${bh.area_name})`
                          )
                        }
                        className="ai-pivot-btn"
                      >
                        Pivot
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {briefing && (
              <div className="ai-intel-card">
                <div className="ai-intel-card__head">
                  <div className="ai-intel-card__title">
                    <ShieldCheck size={14} />
                    <span>Compliance &amp; Verified Drillers</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenMarketplace && onOpenMarketplace("customer")}
                    className="ai-link-btn"
                  >
                    <span>Marketplace</span>
                    <ArrowUpRight size={12} />
                  </button>
                </div>

                {briefing.verifiedContractors.map((c) => (
                  <div key={c.id} className="ai-contractor-box">
                    <div className="ai-contractor-box__top">
                      <strong>{c.business_name}</strong>
                      <span className="ai-contractor-box__lic">
                        {c.wra_licence_number}
                      </span>
                    </div>
                    <div className="ai-contractor-box__equip">{c.rigs_and_equipment}</div>
                    <div className="ai-contractor-box__phone">
                      {c.county} · {c.contact_phone}
                    </div>
                  </div>
                ))}

                <div className="ai-checklist">
                  {briefing.engineeringChecklist.map((item, idx) => (
                    <div key={idx} className="ai-checklist__item">
                      <Layers
                        size={13}
                        color="#38bdf8"
                        style={{ flexShrink: 0, marginTop: 2 }}
                      />
                      <div>
                        <strong>{item.step}</strong>{" "}
                        <span className="ai-checklist__status">({item.status})</span>
                        <div>{item.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
