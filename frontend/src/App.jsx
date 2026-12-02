import React, { useEffect, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  LayersControl,
  useMapEvents,
  useMap,
  Circle,
} from "react-leaflet";
import L from "leaflet";
import {
  Droplets,
  CloudRain,
  Upload,
  AlertTriangle,
  Layers,
  MapPin,
  Search,
  CheckCircle2,
  FileSpreadsheet,
  Pickaxe,
  Globe,
  Waves,
} from "lucide-react";
import {
  AccountDialog,
  MarketplaceWorkspace,
  ProviderDirectory,
} from "./Marketplace.jsx";

import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return isMobile;
}

function parseVesCsvText(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const ab2Idx = headers.indexOf("ab2");
  const rhoIdx = headers.findIndex((h) => h === "rho_a" || h === "rhoa");
  if (ab2Idx === -1 || rhoIdx === -1) return [];

  const parsed = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const ab2 = parseFloat(cols[ab2Idx]);
    const rho = parseFloat(cols[rhoIdx]);
    if (!Number.isNaN(ab2) && !Number.isNaN(rho) && ab2 > 0 && rho > 0) {
      parsed.push({ ab2, rho_a: rho });
    }
  }
  return parsed.sort((a, b) => a.ab2 - b.ab2);
}

function Rainfall14DayChart({ dailyRain }) {
  const values =
    Array.isArray(dailyRain) && dailyRain.length > 0
      ? dailyRain.slice(0, 14).map((v) => Number(v) || 0)
      : [];

  if (!values.length) return null;

  const width = 320;
  const height = 165;
  const pad = { top: 12, right: 10, bottom: 26, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(10, ...values);
  const slotW = plotW / values.length;
  const barW = Math.max(4, slotW * 0.62);

  return (
    <div style={styles.chartBox}>
      <div style={styles.chartHeader}>
        <strong>14-Day Daily Rain (mm)</strong>
        <span>Max {Math.max(...values).toFixed(1)} mm</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto" }}>
        {[0, 0.5, 1].map((t, idx) => {
          const yVal = maxVal * t;
          const yPos = pad.top + plotH - t * plotH;
          return (
            <g key={idx}>
              <line
                x1={pad.left}
                y1={yPos}
                x2={width - pad.right}
                y2={yPos}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text x={pad.left - 4} y={yPos + 3} textAnchor="end" fontSize="8.5" fill="#64748b">
                {Math.round(yVal)}
              </text>
            </g>
          );
        })}

        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={height - pad.bottom} stroke="#94a3b8" />
        <line
          x1={pad.left}
          y1={height - pad.bottom}
          x2={width - pad.right}
          y2={height - pad.bottom}
          stroke="#94a3b8"
        />

        {values.map((mm, i) => {
          const barH = (mm / maxVal) * plotH;
          const x = pad.left + i * slotW + (slotW - barW) / 2;
          const y = pad.top + plotH - barH;
          return (
            <g key={i}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(1, barH)}
                rx="1.5"
                fill={mm >= 5 ? "#0284c7" : "#38bdf8"}
              />
              {(i === 0 || i === 6 || i === 13) && (
                <text
                  x={x + barW / 2}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="#64748b"
                >
                  D{i + 1}
                </text>
              )}
              <title>{`Day ${i + 1}: ${mm} mm`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function VesCurveChart({ points }) {
  if (!points || points.length < 2) {
    return (
      <div style={styles.chartPlaceholder}>
        <strong>VES Sounding Curve</strong>
        <span>Upload a CSV with ab2 &amp; rho_a to plot</span>
      </div>
    );
  }

  const width = 320;
  const height = 165;
  const pad = { top: 12, right: 12, bottom: 26, left: 38 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const minX = Math.min(...points.map((p) => p.ab2));
  const maxX = Math.max(...points.map((p) => p.ab2));
  const minY = Math.min(...points.map((p) => p.rho_a));
  const maxY = Math.max(...points.map((p) => p.rho_a));

  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;

  const toX = (val) => pad.left + ((val - minX) / spanX) * plotW;
  const toY = (val) => pad.top + plotH - ((val - minY) / spanY) * plotH;

  const polylinePoints = points
    .map((p) => `${toX(p.ab2).toFixed(1)},${toY(p.rho_a).toFixed(1)}`)
    .join(" ");

  return (
    <div style={styles.chartBox}>
      <div style={styles.chartHeader}>
        <strong>VES Curve (AB/2 vs ρₐ)</strong>
        <span>{points.length} pts</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto" }}>
        {[0, 0.5, 1].map((t, idx) => {
          const yVal = minY + t * spanY;
          const yPos = pad.top + plotH - t * plotH;
          return (
            <g key={idx}>
              <line
                x1={pad.left}
                y1={yPos}
                x2={width - pad.right}
                y2={yPos}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text x={pad.left - 4} y={yPos + 3} textAnchor="end" fontSize="8.5" fill="#64748b">
                {Math.round(yVal)}
              </text>
            </g>
          );
        })}
        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={height - pad.bottom} stroke="#94a3b8" />
        <line
          x1={pad.left}
          y1={height - pad.bottom}
          x2={width - pad.right}
          y2={height - pad.bottom}
          stroke="#94a3b8"
        />
        <polyline fill="none" stroke="#0284c7" strokeWidth="2" points={polylinePoints} />
        {points.map((p, i) => (
          <circle key={i} cx={toX(p.ab2)} cy={toY(p.rho_a)} r="3" fill="#0369a1">
            <title>{`AB/2: ${p.ab2} m | ρₐ: ${p.rho_a} Ω·m`}</title>
          </circle>
        ))}
        <text x={pad.left} y={height - 10} textAnchor="start" fontSize="8.5" fill="#64748b">
          {minX}m
        </text>
        <text x={width - pad.right} y={height - 10} textAnchor="end" fontSize="8.5" fill="#64748b">
          {maxX}m
        </text>
      </svg>
    </div>
  );
}

function LocationSelector({ onSelectLocation }) {
  useMapEvents({
    click(e) {
      onSelectLocation({
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      });
    },
  });
  return null;
}

function MapController({ coords, isMobile, activeView }) {
  const map = useMap();
  useEffect(() => {
    if (activeView !== "analysis") return;
    map.invalidateSize();
    map.flyTo([coords.lat, coords.lng], map.getZoom() < 12 ? 13 : map.getZoom(), {
      duration: 0.7,
    });
  }, [coords.lat, coords.lng, isMobile, activeView, map]);
  return null;
}

export default function App() {
  const isMobile = useIsMobile();
  const [activeView, setActiveView] = useState("analysis");
  const [accountUser, setAccountUser] = useState(null);
  const [accountDialogMode, setAccountDialogMode] = useState(null);
  const [accountTargetRole, setAccountTargetRole] = useState("customer");
  const [accountNotice, setAccountNotice] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [pendingApplication, setPendingApplication] = useState(null);
  const [applications, setApplications] = useState([]);
  const [coords, setCoords] = useState({ lat: -1.2921, lng: 36.8219 });
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeLabel, setPlaceLabel] = useState("Nairobi, Kenya");
  const [searchingPlace, setSearchingPlace] = useState(false);

  const [intendedUse, setIntendedUse] = useState("domestic");
  const [vesFile, setVesFile] = useState(null);
  const [vesCurvePoints, setVesCurvePoints] = useState([]);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");

  const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000/analyze-site";
  const API_BASE_URL = import.meta.env.VITE_AUTH_API_URL
    || (import.meta.env.VITE_API_URL ? new URL(import.meta.env.VITE_API_URL).origin : "http://localhost:8000");
  const area = placeLabel.split(",").slice(0, 2).join(",").trim() || "selected site";

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/auth/session`, { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Account service returned HTTP ${response.status}.`);
        return response.json();
      })
      .then(({ user }) => {
        if (active && user) {
          setAccountUser(user);
          setActiveView(user.role);
        }
      })
      .catch(() => {
        if (active) setAccountNotice("Could not check your account session. Check the backend connection.");
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [API_BASE_URL]);

  const openAccountDialog = (mode, role = "customer") => {
    setAccountTargetRole(role);
    setAccountDialogMode(mode);
    setAccountNotice("");
  };

  const openPortal = (role) => {
    if (accountUser?.role === role) {
      setActiveView(role);
      return;
    }
    if (accountUser) {
      setAccountNotice(`You are signed in as a ${accountUser.role}. Sign out to switch account types.`);
      return;
    }
    openAccountDialog("signin", role);
  };

  const handleAccountSuccess = (user) => {
    setAccountUser(user);
    setActiveView(user.role);
    setAccountDialogMode(null);
    setAccountNotice("");
    if (user.role === "customer" && pendingApplication) {
      setApplications((current) => [...current, pendingApplication]);
    }
    setPendingApplication(null);
  };

  const handleProviderApply = (provider) => {
    const application = {
      id: `${provider.id}-${Date.now()}`,
      provider,
      area,
      status: "New",
    };
    if (!accountUser) {
      setPendingApplication(application);
      openAccountDialog("signin", "customer");
      return;
    }
    if (accountUser.role !== "customer") {
      setAccountNotice("Sign in with a customer account to request a quote.");
      return;
    }
    setApplications((current) => [...current, application]);
    setActiveView("customer");
  };

  const updateApplicationStatus = (applicationId, status) => {
    setApplications((current) => current.map((application) =>
      application.id === applicationId ? { ...application, status } : application
    ));
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    setAccountNotice("");
    try {
      const response = await fetch(`${API_BASE_URL}/auth/signout`, {
        method: "POST",
        credentials: "include",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Could not sign out.");
      setAccountUser(null);
      setApplications([]);
      setPendingApplication(null);
      setActiveView("analysis");
    } catch (signOutError) {
      setAccountNotice(signOutError instanceof Error
        ? signOutError.message
        : "Could not connect to the account service.");
    } finally {
      setSigningOut(false);
    }
  };

  const handleVesFileChange = async (e) => {
    const file = e.target.files[0] || null;
    setVesFile(file);
    setError("");
    if (!file) {
      setVesCurvePoints([]);
      return;
    }
    const text = await file.text();
    const pts = parseVesCsvText(text);
    setVesCurvePoints(pts);
    if (pts.length < 2) {
      setError("VES CSV needs at least 2 valid 'ab2' and 'rho_a' rows to plot.");
    }
  };

  const handlePlaceSearch = async (e) => {
    e.preventDefault();
    if (!placeQuery.trim()) return;
    setSearchingPlace(true);
    setError("");
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
        placeQuery.trim()
      )}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`Geocoder HTTP ${res.status}`);
      const results = await res.json();
      if (!results.length) {
        setError(`No location found for "${placeQuery}".`);
        return;
      }
      const top = results[0];
      setCoords({
        lat: Number(parseFloat(top.lat).toFixed(6)),
        lng: Number(parseFloat(top.lon).toFixed(6)),
      });
      setPlaceLabel(top.display_name);
    } catch {
      setError("Area search failed. Tap directly on the satellite map instead.");
    } finally {
      setSearchingPlace(false);
    }
  };

  const handleAnalyze = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("latitude", coords.lat);
      formData.append("longitude", coords.lng);
      formData.append("intended_use", intendedUse);
      if (vesFile) {
        formData.append("ves_csv", vesFile);
      }
      const res = await fetch(API_URL, { method: "POST", body: formData });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setReport(data);
    } catch {
      setError("Could not reach the analysis API. Check the backend connection.");
    } finally {
      setLoading(false);
    }
  };

  const showDualCharts = Boolean(report?.meteorology_rainfall) || vesCurvePoints.length >= 2;
  const isOpenWater = Boolean(report?.water_body?.is_open_water);

  return (
    <div
      style={{
        ...styles.container,
        flexDirection: activeView !== "analysis" || isMobile ? "column" : "row",
        height: activeView !== "analysis" || isMobile ? "auto" : "100vh",
        minHeight: "100vh",
      }}
    >
      <main
        style={{
          ...styles.mapPanel,
          display: activeView === "analysis" ? "block" : "none",
          height: isMobile ? "44vh" : "100%",
          minHeight: isMobile ? "290px" : "auto",
          order: isMobile ? 1 : 2,
        }}
      >
        <MapContainer
          center={[coords.lat, coords.lng]}
          zoom={13}
          style={{ height: "100%", width: "100%" }}
        >
          <LayersControl position="topright">
            <LayersControl.BaseLayer checked name="Satellite (Esri)">
              <TileLayer
                attribution="Tiles &copy; Esri"
                url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              />
            </LayersControl.BaseLayer>
            <LayersControl.BaseLayer name="Street Map (OSM)">
              <TileLayer
                attribution="&copy; OpenStreetMap contributors"
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
            </LayersControl.BaseLayer>
          </LayersControl>

          <MapController coords={coords} isMobile={isMobile} activeView={activeView} />
          <LocationSelector
            onSelectLocation={(next) => {
              setCoords(next);
              setPlaceLabel(`Pinned Site (${next.lat}, ${next.lng})`);
            }}
          />
          <Marker position={[coords.lat, coords.lng]}>
            <Popup>
              {placeLabel}
              <br />
              Lat: {coords.lat}, Lng: {coords.lng}
            </Popup>
          </Marker>
          <Circle
            center={[coords.lat, coords.lng]}
            radius={500}
            pathOptions={{ color: "#38bdf8", fillOpacity: 0.16 }}
          />
        </MapContainer>

        <div style={styles.mapHint}>
          <Layers size={14} color="#0284c7" />
          <span>
            Satellite • {coords.lat}, {coords.lng}
          </span>
        </div>
      </main>

      <aside
        style={{
          ...styles.sidebar,
          width: activeView !== "analysis" || isMobile ? "100%" : "475px",
          maxWidth: "100%",
          flex: activeView !== "analysis" ? "1" : undefined,
          overflowY: activeView !== "analysis" || isMobile ? "visible" : "auto",
          order: isMobile || activeView !== "analysis" ? 2 : 1,
          borderRight: activeView !== "analysis" ? "none" : undefined,
        }}
      >
        <header style={styles.header}>
          <div style={styles.brandRow}>
            <Droplets size={22} color="#0284c7" />
            <h1 style={styles.title}>HydroAI Borehole Siting</h1>
          </div>
          <p style={styles.subtitle}>
            Detects lakes, oceans &amp; water-body proximity, water levels, soil, rock/digging risks, drilling rigs, rainfall &amp; earth layout.
          </p>
        </header>

        <nav className="portal-nav" aria-label="HydroAI sections">
          <button
            type="button"
            className={activeView === "analysis" ? "portal-nav-active" : ""}
            onClick={() => setActiveView("analysis")}
          >
            Site analysis
          </button>
          <button
            type="button"
            className={activeView === "customer" ? "portal-nav-active" : ""}
            onClick={() => openPortal("customer")}
          >
            Customer
          </button>
          <button
            type="button"
            className={activeView === "provider" ? "portal-nav-active" : ""}
            onClick={() => openPortal("provider")}
          >
            Driller portal
          </button>
        </nav>
        <div className="account-toolbar">
          {accountUser ? (
            <>
              <span className="account-greeting">
                <strong>{accountUser.name}</strong>
                <small>{accountUser.role === "provider" ? "Drilling company" : "Customer"}</small>
              </span>
              <button type="button" className="account-action" onClick={handleSignOut} disabled={signingOut}>
                {signingOut ? "Signing out..." : "Sign out"}
              </button>
            </>
          ) : (
            <>
              <span className="account-greeting">
                <strong>Welcome to HydroAI</strong>
                <small>Sign in to apply or manage services</small>
              </span>
              <button
                type="button"
                className="account-action"
                onClick={() => openAccountDialog("signin")}
                disabled={authLoading}
              >
                Sign in
              </button>
              <button
                type="button"
                className="account-action account-action-primary"
                onClick={() => openAccountDialog("signup")}
                disabled={authLoading}
              >
                Sign up
              </button>
            </>
          )}
        </div>
        {accountNotice && (
          <div className="account-notice" role="alert">
            <span>{accountNotice}</span>
            <button type="button" onClick={() => setAccountNotice("")} aria-label="Dismiss account message">×</button>
          </div>
        )}

        {activeView === "analysis" ? (
          <>
        <form onSubmit={handlePlaceSearch} style={styles.card}>
          <div style={styles.sectionTitle}>
            <Search size={15} /> Search Place / Area Name
          </div>
          <div style={styles.searchRow}>
            <input
              type="text"
              placeholder="Type area, town, lake, or location..."
              value={placeQuery}
              onChange={(e) => setPlaceQuery(e.target.value)}
              style={styles.input}
            />
            <button type="submit" disabled={searchingPlace} style={styles.secondaryBtn}>
              {searchingPlace ? "..." : "Find"}
            </button>
          </div>
          {placeLabel && <div style={styles.placeCaption}>{placeLabel}</div>}
        </form>

        <form onSubmit={handleAnalyze} style={styles.card}>
          <div style={styles.sectionTitle}>
            <MapPin size={15} /> Site &amp; Survey Inputs
          </div>

          <div style={styles.coordGrid}>
            <div>
              <label style={styles.label}>Latitude</label>
              <input
                type="number"
                step="any"
                value={coords.lat}
                onChange={(e) =>
                  setCoords({ ...coords, lat: parseFloat(e.target.value) || 0 })
                }
                style={styles.input}
                required
              />
            </div>
            <div>
              <label style={styles.label}>Longitude</label>
              <input
                type="number"
                step="any"
                value={coords.lng}
                onChange={(e) =>
                  setCoords({ ...coords, lng: parseFloat(e.target.value) || 0 })
                }
                style={styles.input}
                required
              />
            </div>
          </div>

          <div style={{ marginTop: "10px" }}>
            <label style={styles.label}>Intended Water Use</label>
            <select
              value={intendedUse}
              onChange={(e) => setIntendedUse(e.target.value)}
              style={styles.input}
            >
              <option value="domestic">Domestic / Household</option>
              <option value="irrigation">Agricultural Irrigation</option>
              <option value="commercial">Commercial / Institutional</option>
            </select>
          </div>
          <p className="site-area-note">
            Small plots are supported by analyzing the selected coordinate. This is a point estimate, not a 1 m × 1 m resolution map.
          </p>

          <div style={{ marginTop: "10px" }}>
            <label style={styles.label}>Optional VES Sounding CSV (ab2, mn2, rho_a)</label>
            <label style={styles.fileDrop}>
              <Upload size={15} color="#0284c7" />
              <span style={{ fontSize: "12px" }}>
                {vesFile ? vesFile.name : "Attach VES CSV (optional)"}
              </span>
              <input
                type="file"
                accept=".csv"
                onChange={handleVesFileChange}
                style={{ display: "none" }}
              />
            </label>
          </div>

          {vesCurvePoints.length >= 2 && <VesCurveChart points={vesCurvePoints} />}

          <button type="submit" disabled={loading} style={styles.primaryBtn}>
            {loading ? "Checking Water Body, Soil & Subsurface..." : "Run Full Site Analysis"}
          </button>
        </form>

        {error && (
          <div style={styles.errorBox}>
            <AlertTriangle size={15} />
            <span>{error}</span>
          </div>
        )}

        {report && (
          <div style={styles.reportCard}>
            <div style={styles.purposeNote}>{report.core_purpose}</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={styles.reportTitle}>Site &amp; Water Assessment</h2>
              <span style={{ fontSize: "11px", color: "#64748b" }}>
                {report.latitude}, {report.longitude}
              </span>
            </div>

            {report.water_body && (
              <div
                style={{
                  ...styles.waterBodyBox,
                  backgroundColor: isOpenWater ? "#e0f2fe" : "#ecfeff",
                  borderColor: isOpenWater ? "#0284c7" : "#67e8f9",
                }}
              >
                <div style={styles.sectionTitle}>
                  <Waves size={15} color="#0369a1" />
                  <span>
                    Water Body Status: {report.water_body.water_body_type} ({report.water_body.water_body_name})
                  </span>
                </div>
                <div style={{ fontSize: "11px", color: "#0f172a", lineHeight: 1.45 }}>
                  <div>{report.water_body.water_level_summary}</div>
                  <div style={{ marginTop: "4px", color: "#334155" }}>
                    <strong>Digging &amp; Access Impact:</strong> {report.water_body.proximity_digging_effect}
                  </div>
                </div>
              </div>
            )}

            {report.parcel_1cm2 && (
              <div style={styles.parcel1cm2Box}>
                <div style={styles.sectionTitle}>
                  <MapPin size={15} color="#0369a1" />
                  <span>{report.parcel_1cm2.resolution_label}</span>
                </div>
                <div style={{ fontSize: "11px", color: "#0f172a", lineHeight: 1.45 }}>
                  <div>
                    <strong>Parcel:</strong> {report.parcel_1cm2.parcel_id} (
                    {report.parcel_1cm2.lat_1cm2}, {report.parcel_1cm2.lon_1cm2})
                  </div>
                  <div>
                    <strong>Cell Size:</strong>{" "}
                    {report.parcel_1cm2.cell_dimensions_cm?.[0]} cm ×{" "}
                    {report.parcel_1cm2.cell_dimensions_cm?.[1]} cm (
                    {report.parcel_1cm2.cell_area_cm2} cm²)
                  </div>
                  <div>
                    <strong>Est. Water Reach Depth:</strong>{" "}
                    {report.parcel_1cm2.estimated_water_reach_depth_m} m (range:{" "}
                    {report.parcel_1cm2.estimated_water_reach_range_m?.[0]}–
                    {report.parcel_1cm2.estimated_water_reach_range_m?.[1]} m)
                  </div>
                  <div style={{ marginTop: "4px", color: "#334155" }}>
                    <strong>Basis:</strong> {report.parcel_1cm2.water_reach_basis}
                  </div>
                </div>
              </div>
            )}

            {isOpenWater ? (
              <div style={styles.openWaterNotice}>
                <strong>Submerged Water Body:</strong> This point is on water (
                {report.water_body?.water_body_name}), not dry land. Land borehole depth, casing screen,
                and KSh land-drilling cost estimates are not applicable here.
              </div>
            ) : (
              <>
                <div style={styles.metricsGrid}>
                  <div style={styles.metricBox}>
                    <span style={styles.metricLabel}>Water Hit Probability</span>
                    <strong style={styles.metricValue}>{report.hit_probability_pct}%</strong>
                  </div>
                  <div style={styles.metricBox}>
                    <span style={styles.metricLabel}>Est. Borehole Depth</span>
                    <strong style={styles.metricValue}>
                      {report.estimated_depth_range_m[0]}–{report.estimated_depth_range_m[1]} m
                    </strong>
                    <span style={{ fontSize: "10px", color: "#475569", display: "block", marginTop: "2px" }}>
                      Water Level Below Ground (SWL): ~{report.estimated_static_water_level_m} m • Yield:{" "}
                      {report.spatial_context?.estimated_yield_m3_hr_range?.[0]}–
                      {report.spatial_context?.estimated_yield_m3_hr_range?.[1]} m³/h
                    </span>
                  </div>
                </div>

                <div style={styles.costBox}>
                  <span style={styles.metricLabel}>Est. Land Drilling &amp; Equipping Range</span>
                  <strong style={styles.costValue}>
                    KSh {report.estimated_drilling_cost_kes[0].toLocaleString()} –{" "}
                    {report.estimated_drilling_cost_kes[1].toLocaleString()}
                  </strong>
                </div>
              </>
            )}

            {report.soil_and_digging && (
              <div style={styles.soilBox}>
                <div style={styles.sectionTitle}>
                  <Pickaxe size={15} color="#7c2d12" /> Soil, Manual Digging, Rocks &amp; Drilling Rigs
                </div>
                <div style={{ fontSize: "11px", color: "#1e293b", lineHeight: 1.5 }}>
                  <div><strong>Soil / Bed Material:</strong> {report.soil_and_digging.dominant_soil_type}</div>
                  <div><strong>Workability / Moisture:</strong> {report.soil_and_digging.soil_drainage_and_workability}</div>
                  <div>
                    <strong>Manual Digging:</strong> {report.soil_and_digging.manual_digging_feasibility_label}
                  </div>
                  <p style={{ margin: "3px 0", color: "#334155" }}>
                    {report.soil_and_digging.manual_digging_notes}
                  </p>
                  <div>
                    <strong>Rock Hindrance:</strong> {report.soil_and_digging.rock_hindrance_risk}
                  </div>
                  <p style={{ margin: "3px 0", color: "#334155" }}>
                    {report.soil_and_digging.expected_rock_and_boulder_notes}
                  </p>
                  <div style={{ marginTop: "4px" }}>
                    <strong>Drilling / Access Guidance:</strong>{" "}
                    {report.soil_and_digging.recommended_drilling_methods?.join(" • ")}
                  </div>
                  <p style={{ margin: "2px 0 0", color: "#334155" }}>
                    {report.soil_and_digging.drilling_method_rationale}
                  </p>
                </div>
              </div>
            )}

            {showDualCharts && (
              <div
                style={{
                  ...styles.dualChartsRow,
                  gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
                }}
              >
                <Rainfall14DayChart
                  dailyRain={report?.meteorology_rainfall?.daily_forecast_14d_mm}
                />
                <VesCurveChart points={vesCurvePoints} />
              </div>
            )}

            {report.meteorology_rainfall && (
              <div style={styles.weatherBox}>
                <div style={styles.sectionTitle}>
                  <CloudRain size={15} color="#0369a1" /> Meteorological Rainfall &amp; Water Balance
                </div>
                <div style={{ fontSize: "12px", fontWeight: 600, color: "#0c4a6e" }}>
                  {report.meteorology_rainfall.water_availability_status}
                </div>
                <div style={styles.rainGrid}>
                  <div style={styles.miniStat}>
                    <span>7d / 14d Forecast</span>
                    <strong>
                      {report.meteorology_rainfall.forecast_7d_rain_mm} /{" "}
                      {report.meteorology_rainfall.forecast_14d_rain_mm} mm
                    </strong>
                  </div>
                  <div style={styles.miniStat}>
                    <span>Wet Days / Peak</span>
                    <strong>
                      {report.meteorology_rainfall.wet_days_next_14d}d /{" "}
                      {report.meteorology_rainfall.max_daily_rain_mm} mm
                    </strong>
                  </div>
                  <div style={styles.miniStat}>
                    <span>~30d / ~90d Rain</span>
                    <strong>
                      {report.meteorology_rainfall.recent_30d_rain_mm} /{" "}
                      {report.meteorology_rainfall.seasonal_3m_rain_mm} mm
                    </strong>
                  </div>
                </div>
                <div style={{ marginTop: "6px", fontSize: "11px", color: "#0f172a" }}>
                  30d Rain vs ET0: <strong>{report.meteorology_rainfall.recent_30d_rain_mm} mm</strong> vs{" "}
                  <strong>{report.meteorology_rainfall.recent_30d_et0_mm} mm</strong> (Net:{" "}
                  <strong>{report.meteorology_rainfall.net_water_balance_30d_mm} mm</strong>)
                </div>
                <p style={{ margin: "6px 0 0", fontSize: "11px", color: "#334155", lineHeight: 1.4 }}>
                  {report.meteorology_rainfall.meteorological_outlook}
                </p>
              </div>
            )}

            {report.spatial_context && (
              <div style={styles.spatialBox}>
                <div style={{ fontWeight: 700, fontSize: "12px", marginBottom: "4px" }}>
                  Subsurface &amp; Data Basis
                </div>
                <div style={{ fontSize: "11px", color: "#334155", lineHeight: 1.5 }}>
                  <div>Depth Basis: {report.spatial_context.depth_estimation_method}</div>
                  {!isOpenWater && (
                    <div>
                      Recommended Screen / Intake:{" "}
                      <strong>
                        {report.spatial_context.recommended_screen_interval_m?.[0]}–
                        {report.spatial_context.recommended_screen_interval_m?.[1]} m
                      </strong>
                    </div>
                  )}
                  <div>Slope: <strong>{report.spatial_context.slope_deg}°</strong></div>
                  <div>
                    Nearest Fault:{" "}
                    <strong>
                      {report.spatial_context.nearest_fault_m !== null
                        ? `${report.spatial_context.nearest_fault_m} m`
                        : "N/A"}
                    </strong>
                  </div>
                  <div>
                    Nearby Boreholes: <strong>{report.spatial_context.neighbor_count}</strong>{" "}
                    (Success: {report.spatial_context.neighbor_success_rate_pct}%, Median Depth:{" "}
                    {report.spatial_context.neighbor_median_depth_m} m)
                  </div>
                  <div>Engine: {report.spatial_context.prediction_engine}</div>
                  <div>Sources: {report.spatial_context.data_sources_used?.join(" • ")}</div>
                </div>
              </div>
            )}

            {report.earth_layout_to_core && report.earth_layout_to_core.length > 0 && (
              <div style={styles.earthBox}>
                <div style={styles.sectionTitle}>
                  <Globe size={15} color="#1e3a8a" /> Earth Layout: Surface to Core
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {report.earth_layout_to_core.map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        backgroundColor: "#ffffff",
                        border: "1px solid #dbeafe",
                        borderRadius: "5px",
                        padding: "6px",
                        fontSize: "10.5px",
                        lineHeight: 1.4,
                      }}
                    >
                      <div style={{ fontWeight: 700, color: "#0f172a" }}>
                        {item.zone_name}{" "}
                        <span style={{ fontWeight: 500, color: "#475569" }}>
                          ({item.depth_span_label})
                        </span>
                      </div>
                      <div style={{ color: "#334155" }}>{item.composition}</div>
                      <div style={{ color: "#475569" }}>
                        State: {item.physical_state} • {item.relevance_to_project}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {report.water_quality_alerts?.map((item, idx) => (
              <div key={idx} style={styles.alertBox}>
                {item}
              </div>
            ))}

            {report.ves_inversion && (
              <div
                style={{
                  fontSize: "11px",
                  color: "#0f172a",
                  backgroundColor: "#f8fafc",
                  padding: "6px 8px",
                  borderRadius: "6px",
                  border: "1px solid #e2e8f0",
                }}
              >
                <strong>1D VES Inversion:</strong> {report.ves_inversion.stations_count} stations (
                {report.ves_inversion.ab2_min_m}–{report.ves_inversion.ab2_max_m} m AB/2) • RMS Error:{" "}
                <strong>{report.ves_inversion.rms_error_pct}%</strong>
                {report.ves_inversion.target_aquifer_depth_m && (
                  <>
                    {" "}
- Target Aquifer:{" "}
                    <strong>
                      {report.ves_inversion.target_aquifer_depth_m[0]}–
                      {report.ves_inversion.target_aquifer_depth_m[1]} m
                    </strong>
                  </>
                )}
              </div>
            )}

            {report.ves_layers && (
              <div>
                <div style={styles.sectionTitle}>
                  <FileSpreadsheet size={15} /> VES Sounding Layers
                </div>
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>#</th>
                      <th style={styles.th}>Depth (m)</th>
                      <th style={styles.th}>ρ (Ω·m)</th>
                      <th style={styles.th}>Zone</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.ves_layers.map((l) => (
                      <tr key={l.layer}>
                        <td style={styles.td}>{l.layer}</td>
                        <td style={styles.td}>
                          {l.depth_from_m}–{l.depth_to_m}
                        </td>
                        <td style={styles.td}>{l.resistivity_ohm_m}</td>
                        <td style={styles.td}>{l.hydro_interpretation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div style={styles.nextStep}>
              <CheckCircle2 size={15} color="#0284c7" />
              <span style={{ fontSize: "12px" }}>{report.recommended_next_step}</span>
            </div>
          </div>
        )}
        {report && !isOpenWater && (
          <ProviderDirectory area={area} onApply={handleProviderApply} />
        )}
          </>
        ) : (
          <MarketplaceWorkspace
            view={activeView}
            onViewChange={setActiveView}
            onSignOut={handleSignOut}
            applications={applications}
            onApplicationStatusChange={updateApplicationStatus}
            area={area}
            user={accountUser}
          />
        )}
      </aside>
      {accountDialogMode && (
        <AccountDialog
          mode={accountDialogMode}
          defaultRole={accountTargetRole}
          apiBaseUrl={API_BASE_URL}
          onSuccess={handleAccountSuccess}
          onClose={() => {
            setAccountDialogMode(null);
            setPendingApplication(null);
          }}
        />
      )}
    </div>
  );
}

const styles = {
  container: { display: "flex", width: "100%", fontFamily: "sans-serif", boxSizing: "border-box" },
  sidebar: {
    padding: "14px",
    backgroundColor: "#f8fafc",
    borderRight: "1px solid #e2e8f0",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    boxSizing: "border-box",
  },
  header: { borderBottom: "1px solid #e2e8f0", paddingBottom: "10px" },
  brandRow: { display: "flex", alignItems: "center", gap: "8px" },
  title: { margin: 0, fontSize: "18px" },
  subtitle: { margin: "4px 0 0", fontSize: "12px", color: "#475569" },
  purposeNote: {
    fontSize: "11px",
    color: "#0369a1",
    backgroundColor: "#e0f2fe",
    padding: "6px 8px",
    borderRadius: "6px",
    lineHeight: 1.35,
  },
  card: {
    backgroundColor: "#fff",
    padding: "12px",
    borderRadius: "8px",
    border: "1px solid #e2e8f0",
    boxSizing: "border-box",
  },
  searchRow: { display: "flex", gap: "6px" },
  secondaryBtn: {
    padding: "7px 12px",
    backgroundColor: "#0f172a",
    color: "#fff",
    border: "none",
    borderRadius: "5px",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  placeCaption: { marginTop: "6px", fontSize: "11px", color: "#475569", lineHeight: 1.35 },
  sectionTitle: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "12px",
    fontWeight: 700,
    marginBottom: "6px",
  },
  coordGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" },
  label: { display: "block", fontSize: "11px", color: "#475569", marginBottom: "3px" },
  input: {
    width: "100%",
    padding: "7px",
    borderRadius: "5px",
    border: "1px solid #cbd5e1",
    boxSizing: "border-box",
    fontSize: "12px",
  },
  fileDrop: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px",
    border: "1px dashed #94a3b8",
    borderRadius: "5px",
    backgroundColor: "#f1f5f9",
    cursor: "pointer",
  },
  dualChartsRow: {
    display: "grid",
    gap: "8px",
    alignItems: "stretch",
  },
  chartBox: {
    padding: "8px",
    border: "1px solid #e2e8f0",
    borderRadius: "6px",
    backgroundColor: "#f8fafc",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
  },
  chartPlaceholder: {
    padding: "10px",
    border: "1px dashed #cbd5e1",
    borderRadius: "6px",
    backgroundColor: "#f8fafc",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    alignItems: "center",
    textAlign: "center",
    gap: "4px",
    fontSize: "11px",
    color: "#64748b",
  },
  chartHeader: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "10.5px",
    color: "#334155",
    marginBottom: "4px",
    gap: "4px",
  },
  primaryBtn: {
    marginTop: "12px",
    width: "100%",
    padding: "10px",
    backgroundColor: "#0284c7",
    color: "#fff",
    border: "none",
    borderRadius: "5px",
    fontWeight: 600,
    cursor: "pointer",
  },
  errorBox: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "8px",
    backgroundColor: "#fee2e2",
    color: "#991b1b",
    borderRadius: "6px",
    fontSize: "12px",
  },
  reportCard: {
    backgroundColor: "#fff",
    padding: "12px",
    borderRadius: "8px",
    border: "1px solid #cbd5e1",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  reportTitle: { margin: 0, fontSize: "15px" },
  waterBodyBox: {
    border: "1px solid #bae6fd",
    padding: "8px",
    borderRadius: "6px",
  },
  parcel1cm2Box: {
    backgroundColor: "#f0f9ff",
    border: "1px solid #7dd3fc",
    padding: "8px",
    borderRadius: "6px",
  },
  openWaterNotice: {
    backgroundColor: "#fef3c7",
    border: "1px solid #f59e0b",
    color: "#78350f",
    padding: "8px",
    borderRadius: "6px",
    fontSize: "11.5px",
    lineHeight: 1.4,
  },
  metricsGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" },
  metricBox: {
    backgroundColor: "#f8fafc",
    padding: "8px",
    borderRadius: "6px",
    border: "1px solid #e2e8f0",
  },
  metricLabel: { display: "block", fontSize: "11px", color: "#64748b" },
  metricValue: { fontSize: "15px" },
  costBox: {
    backgroundColor: "#f0f9ff",
    padding: "8px",
    borderRadius: "6px",
    border: "1px solid #bae6fd",
  },
  costValue: { fontSize: "14px", color: "#0369a1" },
  soilBox: {
    backgroundColor: "#fff7ed",
    border: "1px solid #fed7aa",
    padding: "8px",
    borderRadius: "6px",
  },
  weatherBox: {
    backgroundColor: "#f0f9ff",
    border: "1px solid #bae6fd",
    padding: "8px",
    borderRadius: "6px",
  },
  rainGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "6px",
    marginTop: "6px",
  },
  miniStat: {
    backgroundColor: "#ffffff",
    border: "1px solid #e0f2fe",
    borderRadius: "5px",
    padding: "5px",
    fontSize: "10px",
    display: "flex",
    flexDirection: "column",
    gap: "2px",
  },
  spatialBox: {
    backgroundColor: "#f8fafc",
    border: "1px solid #e2e8f0",
    padding: "8px",
    borderRadius: "6px",
  },
  earthBox: {
    backgroundColor: "#eff6ff",
    border: "1px solid #bfdbfe",
    padding: "8px",
    borderRadius: "6px",
  },
  alertBox: {
    backgroundColor: "#fffbeb",
    border: "1px solid #fde68a",
    padding: "8px",
    borderRadius: "6px",
    fontSize: "12px",
  },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "11px" },
  th: { borderBottom: "1px solid #cbd5e1", textAlign: "left", padding: "4px" },
  td: { borderBottom: "1px solid #f1f5f9", padding: "4px" },
  nextStep: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    backgroundColor: "#f1f5f9",
    padding: "8px",
    borderRadius: "6px",
  },
  mapPanel: { flex: 1, position: "relative", width: "100%" },
  mapHint: {
    position: "absolute",
    bottom: "12px",
    left: "12px",
    zIndex: 1000,
    backgroundColor: "rgba(255,255,255,0.95)",
    padding: "6px 10px",
    borderRadius: "6px",
    boxShadow: "0 2px 6px rgba(0,0,0,0.18)",
    display: "flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "11px",
  },
};