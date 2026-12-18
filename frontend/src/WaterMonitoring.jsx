import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Bell, Download, FlaskConical, Gauge, RotateCw, ShieldAlert, Wrench, Lock, Unlock } from "lucide-react";
import { getApiBaseUrl } from "./apiConfig.js";
import "./water-monitoring.css";

async function request(path, options = {}) {
  const response = await fetch(getApiBaseUrl() + path, { credentials: "include", ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || "Request failed (" + response.status + ")");
  return data;
}

function SystemDiagram() {
  return <div className="water-diagram-wrap"><svg className="water-diagram" viewBox="0 0 900 340" role="img" aria-label="Conceptual isometric water flow schematic">
    <defs><linearGradient id="tankSide" x2="1"><stop stopColor="#38bdf8"/><stop offset="1" stopColor="#0369a1"/></linearGradient><marker id="waterArrow" markerWidth="9" markerHeight="9" refX="7" refY="3" orient="auto"><path d="M0 0L0 6L8 3z" fill="#0284c7"/></marker></defs>
    <g stroke="#0f3552" strokeWidth="2" strokeLinejoin="round">
      <path d="M20 170h70" stroke="#0284c7" strokeWidth="6" markerEnd="url(#waterArrow)"/><path d="M25 160l27-16 28 16-28 16z" fill="#bae6fd"/><path d="M25 160v25l27 16v-25z" fill="#38bdf8"/><path d="M52 176l28-16v25l-28 16z" fill="#0284c7"/><text x="15" y="238" className="diagram-label">SOURCE</text>
      <path d="M100 170h95" stroke="#0284c7" strokeWidth="6" markerEnd="url(#waterArrow)"/><rect x="201" y="142" width="78" height="58" rx="9" fill="#ecfeff"/><circle cx="240" cy="171" r="20" fill="white"/><path d="M240 171l11-12" stroke="#f97316" strokeWidth="4"/><text x="188" y="232" className="diagram-label">FLOW + TOTALIZER</text><text x="204" y="124" className="diagram-small">EC/TDS sensor</text>
      <path d="M283 170h54" stroke="#0284c7" strokeWidth="6" markerEnd="url(#waterArrow)"/><path d="M348 111h100l24 14v105l-24 14H348l-24-14V125z" fill="#bae6fd"/><path d="M324 125l24 14v105l-24-14z" fill="#38bdf8"/><path d="M448 139l24-14v105l-24 14z" fill="#0369a1"/><path d="M348 111l24-14h100l-24 14z" fill="#e0f2fe"/><text x="342" y="267" className="diagram-label">RAW WATER TANK</text>
      <path d="M479 170h70" stroke="#0284c7" strokeWidth="6" markerEnd="url(#waterArrow)"/><rect x="557" y="128" width="88" height="85" rx="8" fill="#f0fdf4"/><rect x="569" y="140" width="64" height="61" rx="4" fill="#86efac"/><path d="M579 151h44M579 163h44M579 175h44M579 187h44" stroke="#15803d" strokeWidth="4"/><text x="554" y="238" className="diagram-label">TEST-SELECTED TREATMENT</text>
      <path d="M649 170h71" stroke="#0284c7" strokeWidth="6" markerEnd="url(#waterArrow)"/><path d="M740 146l48-30 48 30v66h-96z" fill="#fef3c7"/><path d="M729 147l59-39 59 39" fill="none" stroke="#92400e" strokeWidth="7"/><rect x="779" y="173" width="20" height="39" fill="white"/><text x="750" y="239" className="diagram-label">HOME</text>
      <path d="M600 267v38h160" fill="none" stroke="#64748b" strokeDasharray="6 5" strokeWidth="4"/><text x="340" y="326" className="diagram-small">Reject-water / concentrate route requires local environmental review.</text>
    </g></svg><p className="water-diagram-note">Conceptual isometric illustration only—not fabrication CAD, plumbing instructions, or a certified engineering design.</p></div>;
}

function leakDetected(readings) {
  const ordered = [...readings].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
  let consecutive = 0;
  for (const r of ordered) {
    if (r.flow_lpm != null && r.flow_lpm > 0.5) consecutive++;
    else consecutive = 0;
    if (consecutive >= 6) return true;
  }
  return false;
}

function dailySummary(readings, limitL) {
  const byDay = {};
  for (const r of readings) {
    const day = r.recorded_at.slice(0, 10);
    if (!byDay[day]) byDay[day] = { first: r.total_liters, last: r.total_liters, count: 0 };
    byDay[day].last = r.total_liters;
    byDay[day].count++;
  }
  return Object.entries(byDay).map(([day, v]) => ({ day, used: Math.max(0, v.last - v.first), count: v.count, overLimit: v.last - v.first > limitL })).sort((a, b) => b.day.localeCompare(a.day));
}

function weeklySummary(readings, limitL) {
  const daily = dailySummary(readings, limitL);
  const weeks = {};
  for (const d of daily) {
    const dt = new Date(d.day);
    const weekStart = new Date(dt);
    weekStart.setDate(dt.getDate() - dt.getDay());
    const key = weekStart.toISOString().slice(0, 10);
    if (!weeks[key]) weeks[key] = { used: 0, days: 0, overDays: 0 };
    weeks[key].used += d.used;
    weeks[key].days++;
    if (d.overLimit) weeks[key].overDays++;
  }
  return Object.entries(weeks).map(([week, v]) => ({ week, used: v.used, days: v.days, overDays: v.overDays })).sort((a, b) => b.week.localeCompare(a.week));
}

function exportReadingsCSV(readings, meterName) {
  const header = "meter_name,recorded_at,total_liters,flow_lpm,ec_us_cm,tds_mg_l,temperature_c,source\n";
  const rows = readings.map(r => [meterName, r.recorded_at, r.total_liters, r.flow_lpm ?? "", r.ec_us_cm ?? "", r.tds_mg_l ?? "", r.temperature_c ?? "", r.source].join(",")).join("\n");
  const blob = new Blob([header + rows], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${meterName.replace(/\s+/g, "_")}_readings_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function WaterMonitoring({ user, onSignIn, onBack }) {
  const [data, setData] = useState({ meters: [] }); 
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(""); 
  const [notice, setNotice] = useState(""); 
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState(""); 
  const [selectedId, setSelectedId] = useState(""); 
  const seen = useRef(new Set());
  const [form, setForm] = useState({ name: "Home main meter", location: "", daily_limit_liters: "1000", tds_warning_threshold_mg_l: "", ec_warning_threshold_us_cm: "" });
  const [reading, setReading] = useState({ total_liters: "", flow_lpm: "", ec_us_cm: "", tds_mg_l: "" });

  const refresh = useCallback(async (quiet = false) => {
    try {
      const result = await request("/api/water/monitor");
      if (user) {
        for (const summary of result.meters || []) { 
          const latest = summary.latest; 
          if (latest && seen.current.size && !seen.current.has(latest.id) && latest.source === "device" && typeof Notification !== "undefined" && Notification.permission === "granted") { 
            const warning = summary.alerts.find((x) => x.level === "warning"); 
            if (warning) new Notification(summary.meter.name + ": water alert", { body: warning.message }); 
          } 
          if (latest) seen.current.add(latest.id); 
        }
      }
      setData(result); 
      if (!selectedId && result.meters?.length) setSelectedId(result.meters[0].meter.id); 
      if (!quiet) setError("");
    } catch (err) { if (!quiet) setError(err.message); } 
    finally { setLoading(false); }
  }, [user, selectedId]);

  useEffect(() => { 
    refresh(); 
    const timer = window.setInterval(() => refresh(true), 10000); 
    return () => window.clearInterval(timer); 
  }, [refresh]);

  const selected = useMemo(() => data.meters.find((item) => item.meter.id === selectedId) || data.meters[0] || null, [data.meters, selectedId]);

  const createMeter = async (event) => { 
    event.preventDefault(); 
    if (!user) { setError("Please sign in to register a meter."); return; }
    setBusy(true); 
    setError(""); 
    try { 
      const result = await request("/api/water/meters", { method: "POST", body: JSON.stringify({ ...form, daily_limit_liters: Number(form.daily_limit_liters), tds_warning_threshold_mg_l: form.tds_warning_threshold_mg_l ? Number(form.tds_warning_threshold_mg_l) : null, ec_warning_threshold_us_cm: form.ec_warning_threshold_us_cm ? Number(form.ec_warning_threshold_us_cm) : null }) }); 
      setToken(result.device_token); 
      setSelectedId(result.meter.id); 
      setNotice("Meter added. Save its one-time device token now."); 
      await refresh(true); 
    } catch (err) { setError(err.message); } 
    finally { setBusy(false); } 
  };

  const saveReading = async (event) => { 
    event.preventDefault(); 
    if (!user) { setError("Please sign in to save readings."); return; }
    if (!selected) return; 
    setBusy(true); 
    setError(""); 
    try { 
      await request("/api/water/readings", { method: "POST", body: JSON.stringify({ meter_id: selected.meter.id, ...Object.fromEntries(Object.entries(reading).map(([key, value]) => [key, value === "" ? null : Number(value)])) }) }); 
      setReading({ total_liters: "", flow_lpm: "", ec_us_cm: "", tds_mg_l: "" }); 
      setNotice("Reading saved."); 
      await refresh(true); 
    } catch (err) { setError(err.message); } 
    finally { setBusy(false); } 
  };

  return <main className="water-page">
    <header className="water-heading"><div><span className="water-eyebrow"><Activity size={14}/> HOME WATER INTELLIGENCE</span><h1>Track use, understand quality, choose equipment carefully</h1><p>Live updates require a connected meter gateway; this page polls every 10 seconds. Manual readings work without hardware.</p></div><div className="water-head-actions"><button className="water-button secondary" onClick={onBack}>Back to HydroAI</button>{user ? <button className="water-button secondary" onClick={() => refresh()}><RotateCw size={15}/>Refresh</button> : <button className="water-button primary" onClick={onSignIn}><Unlock size={15}/>Sign in to view your data</button>}</div></header>
    {error && <div className="water-alert error" role="alert"><ShieldAlert size={16}/>{error}</div>}{notice && <div className="water-alert info" role="status">{notice}</div>}
    
    {/* Public educational content - always visible */}
    <section className="water-panel"><div className="water-panel-title"><div><span className="water-eyebrow"><FlaskConical size={14}/> WATER-QUALITY ADVISOR</span><h2>Investigating salty taste?</h2></div><span className="water-pill">screening guidance</span></div><p>Taste, EC and TDS cannot identify which salts are present or prove water is safe.</p><ul className="water-advice">{"Keep trending flow and EC/TDS; stable or low TDS does not prove drinking-water safety. Use accredited laboratory testing for microbes and relevant chemical contaminants.|Select sediment filtration, carbon, disinfection or RO only for contaminants documented by testing. Avoid one-size-fits-all purifiers.|Never drink based on a sensor alone. Do not harvest RO brine or evaporated residue as table salt, livestock salt or garden fertilizer: contaminants can concentrate. Reuse only after lab characterization and environmental approval; otherwise follow lawful manufacturer-approved disposal.".split("|").map((item) => <li key={item}>{item}</li>)}</ul></section>

    <section className="water-panel"><div className="water-panel-title"><div><span className="water-eyebrow"><Wrench size={14}/> EQUIPMENT PLANNER</span><h2>Understand the household water system</h2></div><span className="water-pill">test-led concept</span></div><div className="water-equipment-grid"><article><h3>1 · Meter + leak monitoring</h3><p>Use a pulse-output totalizer for volume and optional flow sensing. Calibrated temperature-compensated EC/TDS probes show trends, not individual ions.</p></article><article><h3>2 · Purification</h3><p>Buy treatment only after lab results. Sediment, carbon, disinfection or RO solve different problems; confirm treatment performance with post-treatment tests.</p></article><article><h3>3 · Borehole / driller</h3><p>Get professional siting, geophysics, permits and a reviewed local contractor. Rig, casing and pump selection depend on geology, target depth, tested yield and total dynamic head.</p></article></div><SystemDiagram/><p className="water-footnote">This advisor is rule-based, not a trained diagnostic AI. The drawing is conceptual—not fabrication CAD or a certified engineering plan. Physical telemetry starts only after meter hardware is installed and configured.</p></section>

    {/* Authenticated user content - only visible when signed in */}
    {user && <>
      {token && <section className="water-panel token-panel"><strong>Copy this device token now—it is shown only once.</strong><code>{token}</code><p>POST JSON to <code>{getApiBaseUrl()}/api/iot/water-readings</code> with header <code>X-Meter-Key: [token]</code> and the meter ID. Use HTTPS over any network; keep the token private.</p><button className="water-button secondary" onClick={() => { navigator.clipboard?.writeText(token); setNotice("Copied device token."); }}>Copy token</button></section>}

      <section className="water-panel"><div className="water-panel-title"><div><span className="water-eyebrow">CONNECTED METERS</span><h2>{data.meters.length} household meter{data.meters.length === 1 ? "" : "s"}</h2></div><span className="water-live"><i/>10-sec polling</span></div>
        {loading ? <p>Loading readings…</p> : !data.meters.length ? (
          <div className="water-empty-state">
            <Lock size={32} style={{color: "#64748b", marginBottom: 12}}/>
            <h3>No meters connected yet</h3>
            <p>Register a meter below to start tracking your household water usage.</p>
          </div>
        ) : (
          <>
            <div className="water-meter-tabs">{data.meters.map((item) => <button key={item.meter.id} className={selected?.meter.id === item.meter.id ? "selected" : ""} onClick={() => setSelectedId(item.meter.id)}><Gauge size={15}/>{item.meter.name}</button>)}</div>
            {selected && <>
              <div className="water-stats"><article><span>Today's use (UTC)</span><strong>{selected.daily_consumption_liters == null ? "Waiting for baseline" : Math.round(selected.daily_consumption_liters).toLocaleString() + " L"}</strong><small>Alert limit {selected.meter.daily_limit_liters.toLocaleString()} L/day</small></article><article><span>Flow</span><strong>{selected.latest?.flow_lpm == null ? "—" : selected.latest.flow_lpm + " L/min"}</strong><small>{selected.latest ? new Date(selected.latest.recorded_at).toLocaleString() : "No telemetry"}</small></article><article><span>EC</span><strong>{selected.latest?.ec_us_cm == null ? "—" : selected.latest.ec_us_cm + " µS/cm"}</strong><small>Screening signal, not lab assay</small></article><article><span>TDS</span><strong>{selected.latest?.tds_mg_l == null ? "—" : selected.latest.tds_mg_l + " mg/L"}</strong><small>Does not identify sodium/chloride</small></article></div>
              <div className="water-alert-list">{selected.alerts.map((item) => <div className={"water-alert " + item.level} key={item.code}><ShieldAlert size={15}/>{item.message}</div>)}</div>
              {leakDetected(selected.readings) && <div className="water-alert warning" role="alert"><ShieldAlert size={15}/>Possible leak detected: flow &gt; 0.5 L/min for 6+ consecutive readings. Inspect pipes and fixtures.</div>}
              {typeof Notification !== "undefined" && <button className="water-button secondary" onClick={async () => { const permission = await Notification.requestPermission(); setNotice(permission === "granted" ? "Browser alerts enabled while this app is open." : "Browser notifications not enabled; on-screen alerts remain active."); }}><Bell size={15}/>Enable browser alerts</button>}
              <div className="water-summary-cards">
                <article className="water-summary-card"><span>Today (UTC)</span><strong>{selected.daily_consumption_liters == null ? "—" : Math.round(selected.daily_consumption_liters).toLocaleString() + " L"}</strong><small>{selected.daily_consumption_liters != null && selected.daily_consumption_liters > selected.meter.daily_limit_liters ? "Over limit" : "Within limit"}</small></article>
                <article className="water-summary-card"><span>This week</span><strong>{weeklySummary(selected.readings, selected.meter.daily_limit_liters)[0] ? Math.round(weeklySummary(selected.readings, selected.meter.daily_limit_liters)[0].used).toLocaleString() + " L" : "—"}</strong><small>{weeklySummary(selected.readings, selected.meter.daily_limit_liters)[0] ? weeklySummary(selected.readings, selected.meter.daily_limit_liters)[0].overDays + " day(s) over limit" : "No data"}</small></article>
                <article className="water-summary-card"><span>Leak check</span><strong>{leakDetected(selected.readings) ? "⚠ Possible leak" : "✓ No leak pattern"}</strong><small>Flow &gt; 0.5 L/min for 6+ intervals</small></article>
              </div>
              <div className="water-table-actions"><button className="water-button secondary" onClick={() => exportReadingsCSV(selected.readings, selected.meter.name)}><Download size={14}/>Export readings CSV</button></div>
              <h3>Recent readings</h3><div className="water-table-wrap"><table><thead><tr><th>Time</th><th>Total L</th><th>Flow L/min</th><th>EC µS/cm</th><th>TDS mg/L</th><th>Source</th></tr></thead><tbody>{selected.readings.map((item) => <tr key={item.id}><td>{new Date(item.recorded_at).toLocaleString()}</td><td>{item.total_liters}</td><td>{item.flow_lpm ?? "—"}</td><td>{item.ec_us_cm ?? "—"}</td><td>{item.tds_mg_l ?? "—"}</td><td>{item.source}</td></tr>)}</tbody></table></div>
            </>}
          </>
        )}
      </section>

      <section className="water-grid"><div className="water-panel"><span className="water-eyebrow">PAIR A DEVICE</span><h2>Register a water meter</h2><p>Sensor fields: cumulative litres, flow, EC, TDS and temperature. Use a pulse-output/digital meter and calibrated EC/TDS probes.</p><form className="water-form" onSubmit={createMeter}><label>Meter name<input required maxLength="80" value={form.name} onChange={(e) => setForm({...form,name:e.target.value})}/></label><label>Location<input maxLength="120" value={form.location} onChange={(e) => setForm({...form,location:e.target.value})}/></label><label>Daily use alert (L)<input type="number" min="1" value={form.daily_limit_liters} onChange={(e) => setForm({...form,daily_limit_liters:e.target.value})}/></label><label>Optional TDS alert threshold<input type="number" min="1" value={form.tds_warning_threshold_mg_l} onChange={(e) => setForm({...form,tds_warning_threshold_mg_l:e.target.value})}/></label><label>Optional EC alert threshold<input type="number" min="1" value={form.ec_warning_threshold_us_cm} onChange={(e) => setForm({...form,ec_warning_threshold_us_cm:e.target.value})}/></label><button className="water-button" disabled={busy}>Create meter + device key</button></form></div>
      <div className="water-panel"><span className="water-eyebrow">MANUAL BACKUP</span><h2>Record a reading</h2>{selected ? <form className="water-form" onSubmit={saveReading}><label>Totalizer reading (L)<input required type="number" min="0" step="0.1" value={reading.total_liters} onChange={(e) => setReading({...reading,total_liters:e.target.value})}/></label><label>Flow (L/min)<input type="number" min="0" step="0.1" value={reading.flow_lpm} onChange={(e) => setReading({...reading,flow_lpm:e.target.value})}/></label><label>EC (µS/cm)<input type="number" min="0" value={reading.ec_us_cm} onChange={(e) => setReading({...reading,ec_us_cm:e.target.value})}/></label><label>TDS (mg/L)<input type="number" min="0" value={reading.tds_mg_l} onChange={(e) => setReading({...reading,tds_mg_l:e.target.value})}/></label><button className="water-button" disabled={busy}>Save reading</button></form> : <p>Register a meter profile to save manual readings.</p>}</div></section>
    </>}

    {!user && (
      <section className="water-panel water-login-cta">
        <Lock size={32} style={{color: "#0ea5e9", marginBottom: 12}}/>
        <h3>Sign in to unlock your personal dashboard</h3>
        <p>Create meters, track daily usage, set leak alerts, export CSV, and get real-time notifications.</p>
        <button className="water-button primary" onClick={onSignIn}><Unlock size={15}/>Sign in / Register</button>
      </section>
    )}
  </main>;
}