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
  Pickaxe,
  Waves,
  Shield,
  Sparkles,
  Satellite,
} from "lucide-react";
import {
  AccountDialog,
  MarketplaceWorkspace,
  ProviderDirectory,
  submitQuoteRequestToApi,
} from "./Marketplace.jsx";
import EvidenceDashboard from "./EvidenceDashboard.jsx";
import SiteReportExport from "./SiteReportExport.jsx";
import GeologicalProfile from "./GeologicalProfile.jsx";
import VESProfile from "./VESProfile.jsx";
import BoreholeSchematic from "./BoreholeSchematic.jsx";
import AdminPortal from "./AdminPortal.jsx";
import { getAnalyzeApiUrl, getApiBaseUrl } from "./apiConfig.js";
import "./modern-ui.css";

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
    const refreshMap = () => {
      map.invalidateSize({ animate: false });
    };
    refreshMap();
    const t1 = setTimeout(refreshMap, 180);
    const t2 = setTimeout(refreshMap, 450);
    window.addEventListener("resize", refreshMap);
    window.addEventListener("orientationchange", refreshMap);
    map.flyTo([coords.lat, coords.lng], map.getZoom() < 12 ? 13 : map.getZoom(), {
      duration: 0.7,
    });
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", refreshMap);
      window.removeEventListener("orientationchange", refreshMap);
    };
  }, [coords.lat, coords.lng, isMobile, activeView, map]);
  return null;
}

export default function App() {
  const isMobile = useIsMobile();
  const [activeView, setActiveView] = useState(() =>
    typeof window !== "undefined" && window.location.pathname.startsWith("/admin")
      ? "admin"
      : "analysis"
  );
  const [publicSettings, setPublicSettings] = useState({});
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
  const [reportTab, setReportTab] = useState("overview");
  const [error, setError] = useState("");
  const reportSectionRef = React.useRef(null);

  const API_URL = getAnalyzeApiUrl();
  const API_BASE_URL = getApiBaseUrl();
  const area = placeLabel.split(",").slice(0, 2).join(",").trim() || "selected site";

  useEffect(() => {
    fetch(`${API_BASE_URL}/public-settings`)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => setPublicSettings(data || {}))
      .catch(() => {});
  }, [API_BASE_URL]);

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

  const handleAccountSuccess = async (user) => {
    setAccountUser(user);
    setActiveView(user.role);
    setAccountDialogMode(null);
    setAccountNotice("");

    const pending = pendingApplication;
    setPendingApplication(null);

    if (user.role === "customer" && pending?.apiPayload) {
      try {
        const savedQuote = await submitQuoteRequestToApi(
          pending.apiPayload,
          API_BASE_URL
        );

        setApplications((current) => [
          savedQuote,
          ...current.filter((item) => item.id !== savedQuote.id),
        ]);
        setActiveView("customer");
        setAccountNotice("Your drilling quote request has been submitted.");
      } catch (error) {
        setAccountNotice(
          error instanceof Error
            ? `Signed in, but your saved request could not be submitted: ${error.message}`
            : "Signed in, but your quote request could not be submitted."
        );
      }
    }
  };

  const handleProviderApply = (provider, savedQuote = null, apiPayload = null) => {
    if (savedQuote) {
      setApplications((current) => [
        savedQuote,
        ...current.filter((item) => item.id !== savedQuote.id),
      ]);
      setActiveView("customer");
      setAccountNotice("");
      return;
    }

    if (apiPayload) {
      setPendingApplication({ provider, apiPayload });

      if (accountUser) {
        setAccountUser(null);
        setApplications([]);
      }

      openAccountDialog("signin", "customer");
      return;
    }

    if (!accountUser) {
      openAccountDialog("signin", "customer");
      return;
    }

    if (accountUser.role !== "customer") {
      setAccountNotice("Sign in with a customer account to request a quote.");
    }
  };

  const updateApplicationStatus = (applicationId, status, updatedApplication = null) => {
    setApplications((current) => current.map((application) =>
      application.id === applicationId
        ? updatedApplication || { ...application, status }
        : application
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
      setReportTab("overview");
      setTimeout(() => {
        reportSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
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
          flex: isMobile ? "none" : 1,
          height: isMobile ? "46vh" : "100%",
          minHeight: isMobile ? "320px" : "auto",
          width: "100%",
          overflow: "hidden",
          order: isMobile ? 1 : 2,
        }}
      >
        <MapContainer
          center={[coords.lat, coords.lng]}
          zoom={13}
          style={{
            height: isMobile ? "46vh" : "100%",
            minHeight: isMobile ? "320px" : "100%",
            width: "100%",
          }}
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

        <div className="map-workspace-overlay">
          <div className="map-workspace-overlay__top">
            <div className="map-workspace-overlay__indicator">
              <span />
              SITE SELECTION ACTIVE
            </div>
            <div className="map-workspace-overlay__mode">
              <Layers size={14} />
              Satellite imagery
            </div>
          </div>

          <div className="map-workspace-overlay__coordinates">
            <div>
              <span className="map-workspace-overlay__label">LATITUDE</span>
              <strong>{Number(coords.lat).toFixed(6)}°</strong>
            </div>
            <div>
              <span className="map-workspace-overlay__label">LONGITUDE</span>
              <strong>{Number(coords.lng).toFixed(6)}°</strong>
            </div>
          </div>

          <p>Click anywhere on the map to select an assessment location.</p>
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
          <button
            type="button"
            className={activeView === "evidence" ? "portal-nav-active" : ""}
            onClick={() => setActiveView("evidence")}
          >
            Evidence registry
          </button>
          <button
            type="button"
            className={activeView === "showcase" ? "portal-nav-active" : ""}
            onClick={() => setActiveView("showcase")}
          >
            <Sparkles size={13} style={{ marginRight: 4, verticalAlign: "-2px" }} />
            AI Platform
          </button>
          <button
            type="button"
            className={activeView === "admin" ? "portal-nav-active" : ""}
            onClick={() => setActiveView("admin")}
          >
            <Shield size={13} style={{ marginRight: 4, verticalAlign: "-2px" }} />
            Admin
          </button>
        </nav>
        {publicSettings.platform_announcement && activeView !== "admin" && (
          <div className="hydro-announcement-bar">
            <span>
              <Satellite size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
              {publicSettings.platform_announcement}
            </span>
          </div>
        )}
        <div className="account-toolbar">
          {accountUser ? (
            <>
              <span className="account-greeting">
                <strong>{accountUser.name}</strong>
                <small>
                  {accountUser.role === "admin"
                    ? "Administrator"
                    : accountUser.role === "provider"
                    ? "Drilling company"
                    : "Customer"}
                </small>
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
        <div className="hydro-hero-banner">
          <img src="/images/hero-hydroai-satellite.svg" alt="HydroAI Satellite & Aquifer Intelligence" />
          <div className="hydro-hero-banner__overlay">
            <span className="hydro-hero-banner__tag">
              <Satellite size={12} /> Satellite + Subsurface AI
            </span>
            <h3>HydroAI Groundwater Intelligence</h3>
            <p>Tap anywhere on the satellite map to run AI feasibility, VES inversion, and water-body analysis.</p>
          </div>
        </div>
        {/* SITE ASSESSMENT WORKSPACE */}
        <section className="site-workspace">
          <div className="site-workspace__heading">
            <span className="site-workspace__eyebrow">GROUNDWATER INTELLIGENCE</span>
            <h2>New Site Assessment</h2>
            <p>Identify a location and configure your groundwater investigation.</p>
          </div>

          <form onSubmit={handlePlaceSearch} className="site-search">
            <label className="site-workspace__label">
              <Search size={14} />
              FIND AN AREA
            </label>
            <div className="site-search__row">
              <input
                type="text"
                placeholder="Search town, area, landmark or lake..."
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                className="site-workspace__input"
              />
              <button
                type="submit"
                disabled={searchingPlace}
                className="site-search__button"
              >
                {searchingPlace ? "Finding..." : "Find"}
              </button>
            </div>
            {placeLabel && (
              <div className="site-search__result">
                <MapPin size={13} />
                {placeLabel}
              </div>
            )}
          </form>

          <form onSubmit={handleAnalyze} className="site-assessment-form">
            <div className="site-form-section">
              <div className="site-form-section__heading">
                <div className="site-form-section__icon">
                  <MapPin size={17} />
                </div>
                <div>
                  <h3>Assessment location</h3>
                  <p>Set the exact point to investigate</p>
                </div>
              </div>

              <div className="site-coordinate-grid">
                <div>
                  <label className="site-workspace__label">LATITUDE</label>
                  <input
                    type="number"
                    step="any"
                    value={coords.lat}
                    onChange={(e) =>
                      setCoords({ ...coords, lat: parseFloat(e.target.value) || 0 })
                    }
                    className="site-workspace__input"
                    required
                  />
                </div>
                <div>
                  <label className="site-workspace__label">LONGITUDE</label>
                  <input
                    type="number"
                    step="any"
                    value={coords.lng}
                    onChange={(e) =>
                      setCoords({ ...coords, lng: parseFloat(e.target.value) || 0 })
                    }
                    className="site-workspace__input"
                    required
                  />
                </div>
              </div>

              <div className="site-coordinate-hint">
                <span className="site-coordinate-hint__dot" />
                Coordinates update with your selected map location.
              </div>
            </div>

            <div className="site-form-section">
              <div className="site-form-section__heading">
                <div className="site-form-section__icon">
                  <Droplets size={17} />
                </div>
                <div>
                  <h3>Water requirements</h3>
                  <p>What will the groundwater be used for?</p>
                </div>
              </div>

              <label className="site-workspace__label">INTENDED WATER USE</label>
              <select
                value={intendedUse}
                onChange={(e) => setIntendedUse(e.target.value)}
                className="site-workspace__input site-workspace__select"
              >
                <option value="domestic">Domestic / Household</option>
                <option value="irrigation">Agricultural Irrigation</option>
                <option value="commercial">Commercial / Institutional</option>
              </select>

              <p className="site-workspace__note">
                Site assessment is based on the selected coordinate. It is a
                point estimate, not a high-resolution parcel map.
              </p>
            </div>

            <div className="site-form-section">
              <div className="site-form-section__heading">
                <div className="site-form-section__icon">
                  <Layers size={17} />
                </div>
                <div>
                  <h3>Geophysical survey</h3>
                  <p>Include field resistivity data if available</p>
                </div>
              </div>

              <label className="site-workspace__label">
                VES SOUNDING DATA
                <span className="site-workspace__optional">OPTIONAL</span>
              </label>

              <label className="site-file-upload">
                <Upload size={19} />
                <span>
                  <strong>{vesFile ? vesFile.name : "Upload VES survey CSV"}</strong>
                  <small>CSV format · ab2, mn2, rho_a</small>
                </span>
                <span className="site-file-upload__action">
                  {vesFile ? "Selected" : "Browse"}
                </span>
                <input
                  type="file"
                  accept=".csv"
                  onChange={handleVesFileChange}
                  hidden
                />
              </label>

              {vesCurvePoints.length >= 2 && (
                <div className="site-ves-preview">
                  <VesCurveChart points={vesCurvePoints} />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="site-analysis-button"
            >
              <span className="site-analysis-button__left">
                <span className="site-analysis-button__pulse">
                  <Satellite size={18} />
                </span>
                <span>
                  {loading ? "ANALYZING BOREHOLE SITE..." : "ANALYZE BOREHOLE SITE"}
                  <small>
                    {loading
                      ? "Scanning aquifer, terrain, VES & rainfall data"
                      : "Run AI feasibility, depth, SWL & drilling report"}
                  </small>
                </span>
              </span>
              <span className="site-analysis-button__arrow">{loading ? "…" : "→"}</span>
            </button>
          </form>
        </section>

        {error && (
          <div style={styles.errorBox}>
            <AlertTriangle size={15} />
            <span>{error}</span>
          </div>
        )}

        {report && (
          <div style={styles.reportCard} ref={reportSectionRef}>
            {/* SITE ASSESSMENT HERO */}
            <section className="assessment-hero">
              <div className="assessment-hero__top">
                <div>
                  <span className="assessment-hero__eyebrow">
                    HYDROAI · BOREHOLE INTELLIGENCE REPORT
                  </span>
                  <h2>Borehole Site &amp; Water Analysis</h2>
                  <p>{report.core_purpose}</p>
                </div>

                <div className="assessment-hero__export">
                  <SiteReportExport report={report} />
                </div>
              </div>

              <div className="assessment-hero__details">
                <div className="assessment-hero__location">
                  <MapPin size={16} />
                  <span>
                    {Number(report.latitude).toFixed(6)},{" "}
                    {Number(report.longitude).toFixed(6)}
                  </span>
                </div>

                <span className={`assessment-hero__status ${
                  isOpenWater ? "is-water" : "is-land"
                }`}>
                  <span className="assessment-hero__status-dot" />
                  {isOpenWater ? "Open water location" : "Land borehole site"}
                </span>

                {report.water_body?.water_body_name && (
                  <span className="assessment-hero__waterbody">
                    <Waves size={14} />
                    {report.water_body.water_body_name}
                  </span>
                )}
              </div>
            </section>

            <div className="report-section-tabs" role="tablist" aria-label="Borehole report sections">
              {[
                { id: "overview", label: "Well & Summary" },
                { id: "subsurface", label: "Subsurface & VES" },
                { id: "engineering", label: "Soil & Drilling" },
                { id: "climate", label: "Rainfall & Evidence" },
                { id: "all", label: "Full Report" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={reportTab === t.id}
                  className={`report-section-tab ${reportTab === t.id ? "is-active" : ""}`}
                  onClick={() => setReportTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {!isOpenWater && (reportTab === "overview" || reportTab === "all") && (
              <BoreholeSchematic
                depthRange={report.estimated_depth_range_m}
                swl={report.estimated_static_water_level_m}
                screenInterval={
                  report.spatial_context?.recommended_screen_interval_m
                    ? `${report.spatial_context.recommended_screen_interval_m[0]}–${report.spatial_context.recommended_screen_interval_m[1]} m`
                    : null
                }
                yieldRange={report.spatial_context?.estimated_yield_m3_hr_range}
                hitPct={report.hit_probability_pct}
              />
            )}

            {/* CONSOLIDATED ASSESSMENT QUALITY PANEL */}
            {(reportTab === "climate" || reportTab === "all") && (() => {
              const context = report.spatial_context || {};

              const hasValue = (value) =>
                value !== null &&
                value !== undefined &&
                value !== "" &&
                !(typeof value === "number" && Number.isNaN(value));

              const checks = [
                {
                  label: "Site coordinates",
                  available: hasValue(report.latitude) && hasValue(report.longitude),
                },
                {
                  label: "Water-body assessment",
                  available: Boolean(report.water_body),
                },
                {
                  label: "Terrain and spatial context",
                  available: Boolean(report.spatial_context),
                },
                {
                  label: "Soil and drilling assessment",
                  available: Boolean(report.soil_and_digging),
                },
                {
                  label: "Geological interpretation",
                  available: Boolean(report.earth_layout_to_core?.length),
                },
                {
                  label: "VES survey interpretation",
                  available: Boolean(report.ves_inversion),
                },
                {
                  label: "Rainfall information",
                  available: Boolean(report.meteorology_rainfall),
                },
                {
                  label: "Water-quality alerts",
                  available: Boolean(report.water_quality_alerts?.length),
                },
              ];

              const available = checks.filter((item) => item.available).length;
              const sources = Array.isArray(context.data_sources_used)
                ? context.data_sources_used
                : [];
              const engine = context.prediction_engine || "Not specified";

              return (
                <section className="assessment-quality">
                  <div className="assessment-quality__header">
                    <div>
                      <span className="assessment-quality__eyebrow">
                        REPORT TRANSPARENCY
                      </span>
                      <h3>Assessment Quality &amp; Evidence</h3>
                      <p>
                        A summary of the information available to this assessment.
                      </p>
                    </div>

                    <div className="assessment-quality__coverage">
                      <strong>{available}/{checks.length}</strong>
                      <span>Data sections available</span>
                    </div>
                  </div>

                  <div className="assessment-quality__progress">
                    <div
                      className="assessment-quality__progress-fill"
                      style={{ width: `${(available / checks.length) * 100}%` }}
                    />
                  </div>

                  <div className="assessment-quality__checks">
                    {checks.map(({ label, available: present }) => (
                      <div
                        key={label}
                        className={`assessment-quality__check ${
                          present ? "is-available" : "is-missing"
                        }`}
                      >
                        <span className="assessment-quality__check-icon">
                          {present ? "✓" : "—"}
                        </span>
                        <span>{label}</span>
                        <span className="assessment-quality__check-status">
                          {present ? "Available" : "Unavailable"}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="assessment-quality__metadata">
                    <div>
                      <span>Prediction engine</span>
                      <strong>{engine}</strong>
                    </div>
                    <div>
                      <span>Reported data sources</span>
                      <strong>
                        {sources.length
                          ? sources.join(" · ")
                          : "Not specified in this report"}
                      </strong>
                    </div>
                  </div>

                  <div className="assessment-quality__notice">
                    <strong>Important scientific limitation</strong>
                    <p>
                      This is a preliminary, model-assisted site assessment,
                      not confirmation of groundwater or drilling success.
                      Water-potential percentages, depth, yield, water level
                      and cost figures are indicative estimates unless supported
                      by independently verified field measurements. The displayed
                      water-potential percentage is not a calibrated probability
                      of drilling success. VES interpretations are model-derived
                      and are not measured borehole lithology logs. Confirm
                      conditions through professional hydrogeological
                      investigation, field geophysics and appropriate pumping
                      tests before drilling.
                    </p>
                  </div>
                </section>
              );
            })()}

            {(reportTab === "overview" || reportTab === "all") && report.water_body && (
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

            {(reportTab === "overview" || reportTab === "all") && report.parcel_1cm2 && (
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

            
            {(reportTab === "overview" || reportTab === "all") && (isOpenWater ? (
              <section className="assessment-open-water">
                <div className="assessment-open-water__icon">
                  <Waves size={25} />
                </div>
                <div>
                  <span>OPEN WATER LOCATION</span>
                  <h3>Land drilling estimates are not applicable</h3>
                  <p>
                    This assessment point is located on{" "}
                    {report.water_body?.water_body_name || "a water body"},
                    not dry land. Borehole depth, casing screen and land-drilling
                    cost estimates should not be interpreted for this location.
                  </p>
                </div>
              </section>
            ) : (
              <section className="assessment-metrics">
                <div className="assessment-metrics__heading">
                  <div>
                    <span>GROUNDWATER INDICATORS</span>
                    <h3>Site Assessment Overview</h3>
                  </div>
                  <span className="assessment-metrics__tag">
                    Indicative estimates
                  </span>
                </div>

                <div className="assessment-metrics__grid">
                  <article className="assessment-metric assessment-metric--highlight">
                    <span className="assessment-metric__label">
                      Indicative water potential
                    </span>
                    <strong className="assessment-metric__value">
                      {report.hit_probability_pct ?? "—"}
                      {report.hit_probability_pct != null ? "%" : ""}
                    </strong>
                    <span className="assessment-metric__note">
                      Model-derived indicator, not a calibrated success probability
                    </span>
                  </article>

                  <article className="assessment-metric">
                    <span className="assessment-metric__label">
                      Estimated borehole depth
                    </span>
                    <strong className="assessment-metric__value">
                      {report.estimated_depth_range_m?.[0] ?? "—"}
                      {report.estimated_depth_range_m?.[1] != null
                        ? `–${report.estimated_depth_range_m[1]}`
                        : ""}
                      {report.estimated_depth_range_m ? " m" : ""}
                    </strong>
                    <span className="assessment-metric__note">
                      Indicative drilling depth range
                    </span>
                  </article>

                  <article className="assessment-metric">
                    <span className="assessment-metric__label">
                      Static water level
                    </span>
                    <strong className="assessment-metric__value">
                      {report.estimated_static_water_level_m ?? "—"}
                      {report.estimated_static_water_level_m != null ? " m" : ""}
                    </strong>
                    <span className="assessment-metric__note">
                      Estimated below ground level
                    </span>
                  </article>

                  <article className="assessment-metric">
                    <span className="assessment-metric__label">
                      Estimated yield
                    </span>
                    <strong className="assessment-metric__value">
                      {report.spatial_context?.estimated_yield_m3_hr_range?.[0] ?? "—"}
                      {report.spatial_context?.estimated_yield_m3_hr_range?.[1] != null
                        ? `–${report.spatial_context.estimated_yield_m3_hr_range[1]}`
                        : ""}
                    </strong>
                    <span className="assessment-metric__note">
                      Cubic metres per hour (m³/h)
                    </span>
                  </article>
                </div>

                <div className="assessment-cost">
                  <div className="assessment-cost__icon">
                    <Pickaxe size={21} />
                  </div>
                  <div className="assessment-cost__details">
                    <span>ESTIMATED DRILLING &amp; EQUIPPING COST</span>
                    <strong>
                      {report.estimated_drilling_cost_kes
                        ? `KSh ${report.estimated_drilling_cost_kes[0].toLocaleString()} – ${report.estimated_drilling_cost_kes[1].toLocaleString()}`
                        : "Not available"}
                    </strong>
                    <small>
                      Indicative cost range in Kenyan Shillings. Actual quotations
                      depend on site conditions, drilling depth, equipment and contractor.
                    </small>
                  </div>
                </div>
              </section>
            ))}

              
            
            {(reportTab === "engineering" || reportTab === "all") && report.soil_and_digging && (
              <section className="ground-engineering">
                <div className="ground-engineering__header">
                  <div className="ground-engineering__icon">
                    <Pickaxe size={22} />
                  </div>
                  <div>
                    <span>GROUND CONDITIONS &amp; DRILLING</span>
                    <h3>Soil &amp; Drilling Intelligence</h3>
                    <p>
                      Preliminary interpretation of ground material,
                      excavation feasibility and drilling requirements.
                    </p>
                  </div>
                </div>

                <div className="ground-engineering__grid">
                  <article className="ground-engineering__card">
                    <span className="ground-engineering__number">01</span>
                    <span className="ground-engineering__label">
                      DOMINANT GROUND MATERIAL
                    </span>
                    <h4>
                      {report.soil_and_digging.dominant_soil_type || "Not available"}
                    </h4>
                    <p>
                      {report.soil_and_digging.soil_drainage_and_workability ||
                        "No workability information available."}
                    </p>
                  </article>

                  <article className="ground-engineering__card">
                    <span className="ground-engineering__number">02</span>
                    <span className="ground-engineering__label">
                      MANUAL EXCAVATION
                    </span>
                    <h4>
                      {report.soil_and_digging.manual_digging_feasibility_label ||
                        "Not assessed"}
                    </h4>
                    <p>
                      {report.soil_and_digging.manual_digging_notes ||
                        "No excavation guidance available."}
                    </p>
                  </article>

                  <article className="ground-engineering__card">
                    <span className="ground-engineering__number">03</span>
                    <span className="ground-engineering__label">
                      ROCK &amp; BOULDER HINDRANCE
                    </span>
                    <h4>
                      {report.soil_and_digging.rock_hindrance_risk || "Not assessed"}
                    </h4>
                    <p>
                      {report.soil_and_digging.expected_rock_and_boulder_notes ||
                        "No rock-hindrance information available."}
                    </p>
                  </article>
                </div>

                <div className="ground-engineering__recommendation">
                  <div>
                    <span>DRILLING APPROACH</span>
                    <h4>Recommended Methods &amp; Equipment</h4>
                  </div>

                  <div className="ground-engineering__methods">
                    {report.soil_and_digging.recommended_drilling_methods?.length ? (
                      report.soil_and_digging.recommended_drilling_methods.map(
                        (method, index) => (
                          <span key={`${method}-${index}`}>{method}</span>
                        )
                      )
                    ) : (
                      <span>Drilling method not specified</span>
                    )}
                  </div>

                  <p>
                    {report.soil_and_digging.drilling_method_rationale ||
                      "No drilling rationale provided."}
                  </p>
                </div>

                <div className="ground-engineering__disclaimer">
                  Preliminary ground-condition guidance. Confirm actual
                  lithology, rock strength and excavation conditions through
                  site investigation before selecting equipment.
                </div>
              </section>
            )}


            {(reportTab === "climate" || reportTab === "all") && showDualCharts && (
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

            {(reportTab === "climate" || reportTab === "all") && report.meteorology_rainfall && (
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

            {(reportTab === "subsurface" || reportTab === "all") && report.spatial_context && (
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
                  <div>
                    Sources: {report.spatial_context.data_sources_used?.join(" • ")}
                  </div>
                </div>
              </div>
            )}

            {(reportTab === "subsurface" || reportTab === "all") && report.earth_layout_to_core?.length > 0 && (
              <GeologicalProfile
                layers={report.earth_layout_to_core}
                isOpenWater={isOpenWater}
              />
            )}

            {report.water_quality_alerts?.map((item, idx) => (
              <div key={idx} style={styles.alertBox}>
                {item}
              </div>
            ))}

            {(reportTab === "subsurface" || reportTab === "all") && report.ves_layers?.length > 0 && (
              <VESProfile
                layers={report.ves_layers}
                inversion={report.ves_inversion}
              />
            )}

            <section className="assessment-recommendation">
              <div className="assessment-recommendation__icon">
                <CheckCircle2 size={21} />
              </div>
              <div className="assessment-recommendation__content">
                <span className="assessment-recommendation__eyebrow">
                  SITE ASSESSMENT · NEXT ACTION
                </span>
                <h3>Recommended Next Step</h3>
                <p>{report.recommended_next_step}</p>
                <span className="assessment-recommendation__note">
                  Review the supporting geological and geophysical evidence
                  before committing to drilling.
                </span>
              </div>
            </section>
          </div>
        )}
        {report && !isOpenWater && (
          <ProviderDirectory
            area={area}
            onApply={handleProviderApply}
            coords={coords}
            siteReport={report}
            apiBaseUrl={API_BASE_URL}
          />
        )}
          </>
        ) : activeView === "admin" ? (
          <AdminPortal
            apiBaseUrl={API_BASE_URL}
            accountUser={accountUser}
            onAccountChange={setAccountUser}
            onBackToSite={() => setActiveView("analysis")}
          />
        ) : activeView === "showcase" ? (
          <div className="hydro-showcase">
            <section className="hydro-showcase-hero">
              <div>
                <span className="hydro-hero-banner__tag">
                  <Sparkles size={13} /> HydroAI Platform v2.5
                </span>
                <h2>Modern AI Groundwater &amp; Borehole Siting</h2>
                <p>
                  Combining orbital satellite imagery, PostGIS borehole &amp; fault-line intelligence,
                  1D Vertical Electrical Sounding (VES) inversion, Open-Meteo rainfall telemetry,
                  and a verified drilling marketplace in one unified application.
                </p>
                <div className="hydro-showcase-actions">
                  <button
                    type="button"
                    className="hydro-cta-primary"
                    onClick={() => setActiveView("analysis")}
                  >
                    <Satellite size={16} /> Open Satellite Siting
                  </button>
                  <button
                    type="button"
                    className="hydro-cta-secondary"
                    onClick={() => setActiveView("admin")}
                  >
                    <Shield size={16} /> Open Django-Style Admin
                  </button>
                </div>
              </div>
              <img
                src="/images/hero-hydroai-satellite.svg"
                alt="HydroAI Satellite Subsurface Scan"
              />
            </section>

            <section className="hydro-showcase-grid">
              <article className="hydro-showcase-card">
                <img src="/images/ai-subsurface-ves.svg" alt="AI Geophysical VES Inversion" />
                <div className="hydro-showcase-card__body">
                  <h3>1D VES &amp; XGBoost Subsurface AI</h3>
                  <p>
                    Upload field resistivity CSVs (AB/2, rho_a) for automated 4-layer geophysical
                    inversion fused with trained XGBoost feasibility modeling.
                  </p>
                  <button type="button" className="hydro-admin-btn" onClick={() => setActiveView("analysis")}>
                    Run Site Analysis
                  </button>
                </div>
              </article>

              <article className="hydro-showcase-card">
                <img src="/images/drilling-rig-ai.svg" alt="Drilling Rig & Marketplace" />
                <div className="hydro-showcase-card__body">
                  <h3>Verified Drilling Marketplace</h3>
                  <p>
                    Match target depth, rock hardness, and rig requirements with licensed Kenyan
                    drilling contractors and track live quote requests.
                  </p>
                  <button type="button" className="hydro-admin-btn" onClick={() => openPortal("customer")}>
                    Open Marketplace
                  </button>
                </div>
              </article>

              <article className="hydro-showcase-card">
                <img src="/images/ai-command-hub.svg" alt="HydroAI Command Hub & Admin" />
                <div className="hydro-showcase-card__body">
                  <h3>Django-Style Admin Command Plane</h3>
                  <p>
                    Full control over users, boreholes, fault lines, providers, quote requests,
                    evidence verification, AI settings, and audit logs.
                  </p>
                  <button type="button" className="hydro-admin-btn" onClick={() => setActiveView("admin")}>
                    Launch Admin Portal
                  </button>
                </div>
              </article>
            </section>
          </div>
        ) : activeView === "evidence" ? (
          <EvidenceDashboard apiBaseUrl={API_BASE_URL} />
        ) : (
          <MarketplaceWorkspace
            view={activeView}
            onViewChange={setActiveView}
            onSignOut={handleSignOut}
            applications={applications}
            onApplicationsLoaded={setApplications}
            onApplicationStatusChange={updateApplicationStatus}
            area={area}
            user={accountUser}
            apiBaseUrl={API_BASE_URL}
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