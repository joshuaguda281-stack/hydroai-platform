import React, { lazy, Suspense, useEffect, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  LayersControl,
  useMapEvents,
  useMap,
  Circle,
  CircleMarker,
  Polyline,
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
  Navigation,
  Maximize2,
  Minimize2,
  FileSpreadsheet,
  Trash2,
  GitCompare,
  History,
  Copy,
  Check,
  ArrowRight,
  Sun,
  FileText,
  Activity,
  Compass,
  Wrench,
  Play,
  Video,
} from "lucide-react";
import {
  AccountDialog,
  MarketplaceWorkspace,
  ProviderDirectory,
} from "./Marketplace.jsx";
import { submitQuoteRequestToApi } from "./marketplaceApi.js";
const EvidenceDashboard = lazy(() => import("./EvidenceDashboard.jsx"));
const SiteReportExport = lazy(() => import("./SiteReportExport.jsx"));
const GeologicalProfile = lazy(() => import("./GeologicalProfile.jsx"));
const VESProfile = lazy(() => import("./VESProfile.jsx"));
const BoreholeSchematic = lazy(() => import("./BoreholeSchematic.jsx"));
const SiteEngineeringCalculator = lazy(() => import("./SiteEngineeringCalculator.jsx"));
const AdminPortal = lazy(() => import("./AdminPortal.jsx"));
const GoogleMapView = lazy(() => import("./GoogleMapView.jsx"));
const GeminiAssistantDrawer = lazy(() => import("./GeminiAssistantDrawer.jsx"));
const AiDashboard = lazy(() => import("./AiDashboard.jsx"));
const WaterMonitoring = lazy(() => import("./WaterMonitoring.jsx"));
import { AI_ROLES } from "./hydroAdvisorConfig.js";
import { parseVesCsvText } from "./vesCsv.js";

import { getAnalyzeApiUrl, getGeolocateIpUrl, getSpatialLayersUrl } from "./apiConfig.js";
import {
  fetchPublicSettingsFromFirestore,
  fetchSessionUserProfile,
  signInWithEmailPassword,
  signOutAccount,
} from "./platformData.js";
import { DemoBar, demoChime, narrateText } from "./DemoTour.jsx";
import "./App.css";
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

const SITE_PRESETS = [
  { id: "nairobi", label: "Nairobi Upper Hill", lat: -1.2921, lng: 36.8219, area: "Nairobi Upper Hill, Kenya" },
  { id: "karen", label: "Karen Rift Edge", lat: -1.32, lng: 36.71, area: "Karen / Langata, Nairobi" },
  { id: "kitengela", label: "Kitengela Plains", lat: -1.474, lng: 36.956, area: "Kitengela, Kajiado" },
  { id: "machakos", label: "Machakos Valley", lat: -1.5177, lng: 37.2634, area: "Machakos, Kenya" },
  { id: "kisumu", label: "Kisumu Basin", lat: -0.0917, lng: 34.768, area: "Kisumu, Kenya" },
  { id: "lake_vic", label: "Lake Victoria Check", lat: -0.25, lng: 34.25, area: "Lake Victoria Open Water" },
];

const SAMPLE_VES_CSV = `ab2,mn2,rho_a
1.5,0.5,88.4
2.5,0.5,79.1
6.0,1.0,51.2
15.0,2.0,39.4
40.0,5.0,68.2
100.0,10.0,195.0
`;

const RECENT_SITES_STORAGE_KEY = "hydroai_recent_sites_v1";

function scrollToWorkspaceElement(element) {
  if (!element) return;
  const sidebar = element.closest(".hydro-sidebar-console");
  if (sidebar && sidebar.scrollHeight > sidebar.clientHeight) {
    const offset = element.getBoundingClientRect().top - sidebar.getBoundingClientRect().top;
    sidebar.scrollTo({
      top: sidebar.scrollTop + offset - 12,
      behavior: "smooth",
    });
    return;
  }
  element.scrollIntoView({ behavior: "smooth", block: "center" });
}

function loadStoredSites() {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SITES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 960 : false
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 960);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return isMobile;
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
  const rechargeThresholdY = pad.top + plotH - (Math.min(maxVal, 5) / maxVal) * plotH;

  return (
    <div className="hydro-chart-card">
      <div className="hydro-chart-card__header">
        <strong>14-Day Daily Rain (mm)</strong>
        <span>Peak {Math.max(...values).toFixed(1)} mm</span>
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
              <text
                x={pad.left - 4}
                y={yPos + 3}
                textAnchor="end"
                fontSize="8.5"
                fill="#64748b"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {Math.round(yVal)}
              </text>
            </g>
          );
        })}

        <line
          x1={pad.left}
          y1={rechargeThresholdY}
          x2={width - pad.right}
          y2={rechargeThresholdY}
          stroke="#0ea5e9"
          strokeWidth="1"
          strokeDasharray="4 3"
        />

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
                fill={mm >= 5 ? "#0e7490" : "#38bdf8"}
              />
              {(i === 0 || i === 6 || i === 13) && (
                <text
                  x={x + barW / 2}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="#64748b"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  D{i + 1}
                </text>
              )}
              <title>{`Day ${i + 1}: ${mm} mm`}</title>
            </g>
          );
        })}
      </svg>
      <div className="hydro-chart-legend">
        <span><i style={{ background: "#0e7490" }} /> ≥5 mm recharge threshold</span>
        <span><i style={{ background: "#38bdf8" }} /> Light rain</span>
      </div>
    </div>
  );
}

function VesCurveChart({ points, predictedCurve }) {
  const obsPoints =
    Array.isArray(points) && points.length >= 2
      ? points
      : Array.isArray(predictedCurve) && predictedCurve.length >= 2
        ? predictedCurve.map((p) => ({ ab2: p.ab2, rho_a: p.rho_obs }))
        : [];

  if (!obsPoints || obsPoints.length < 2) {
    return (
      <div style={styles.chartPlaceholder}>
        <strong>VES Sounding Curve</strong>
        <span>Load sample or upload CSV with ab2 &amp; rho_a to plot</span>
      </div>
    );
  }

  const width = 320;
  const height = 165;
  const pad = { top: 12, right: 12, bottom: 26, left: 38 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const predPts = Array.isArray(predictedCurve) && predictedCurve.length >= 2 ? predictedCurve : [];
  const allY = [
    ...obsPoints.map((p) => Number(p.rho_a)),
    ...predPts.map((p) => Number(p.rho_pred)),
  ].filter(Number.isFinite);

  const minX = Math.min(...obsPoints.map((p) => p.ab2));
  const maxX = Math.max(...obsPoints.map((p) => p.ab2));
  const minY = Math.min(...allY);
  const maxY = Math.max(...allY);

  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;

  const toX = (val) => pad.left + ((val - minX) / spanX) * plotW;
  const toY = (val) => pad.top + plotH - ((val - minY) / spanY) * plotH;

  const obsPolyline = obsPoints
    .map((p) => `${toX(p.ab2).toFixed(1)},${toY(p.rho_a).toFixed(1)}`)
    .join(" ");

  const predPolyline = predPts
    .map((p) => `${toX(p.ab2).toFixed(1)},${toY(p.rho_pred).toFixed(1)}`)
    .join(" ");

  return (
    <div className="hydro-chart-card">
      <div className="hydro-chart-card__header">
        <strong>VES Curve (AB/2 vs ρₐ)</strong>
        <span>{obsPoints.length} stations</span>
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
              <text
                x={pad.left - 4}
                y={yPos + 3}
                textAnchor="end"
                fontSize="8.5"
                fill="#64748b"
                style={{ fontFamily: "var(--font-mono)" }}
              >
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
        <polyline fill="none" stroke="#0284c7" strokeWidth="2" points={obsPolyline} />
        {predPolyline && (
          <polyline
            fill="none"
            stroke="#d97706"
            strokeWidth="2"
            strokeDasharray="4 3"
            points={predPolyline}
          />
        )}
        {obsPoints.map((p, i) => (
          <circle key={i} cx={toX(p.ab2)} cy={toY(p.rho_a)} r="3" fill="#0369a1">
            <title>{`AB/2: ${p.ab2} m | ρₐ obs: ${p.rho_a} Ω·m`}</title>
          </circle>
        ))}
        <text
          x={pad.left}
          y={height - 10}
          textAnchor="start"
          fontSize="8.5"
          fill="#64748b"
          style={{ fontFamily: "var(--font-mono)" }}
        >
          {minX}m
        </text>
        <text
          x={width - pad.right}
          y={height - 10}
          textAnchor="end"
          fontSize="8.5"
          fill="#64748b"
          style={{ fontFamily: "var(--font-mono)" }}
        >
          {maxX}m
        </text>
      </svg>
      <div className="hydro-chart-legend">
        <span><i style={{ background: "#0284c7" }} /> ρₐ observed</span>
        {predPolyline && (
          <span><i style={{ background: "#d97706" }} /> 1D inversion model</span>
        )}
      </div>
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

function MapController({ coords, isMobile, activeView, sidebarExpanded }) {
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
  }, [coords.lat, coords.lng, isMobile, activeView, sidebarExpanded, map]);
  return null;
}

export default function App() {
  const isMobile = useIsMobile();
  const [activeView, setActiveView] = useState(() =>
    typeof window !== "undefined" && window.location.pathname.startsWith("/admin")
      ? "admin"
      : "showcase"
  );
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [publicSettings, setPublicSettings] = useState({});
  const [accountUser, setAccountUser] = useState(null);
  const [accountDialogMode, setAccountDialogMode] = useState(null);
  const [accountTargetRole, setAccountTargetRole] = useState("customer");
  const [accountNotice, setAccountNotice] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [demoRunning, setDemoRunning] = useState(false);
  const [demoPaused, setDemoPaused] = useState(false);
  const [demoIndex, setDemoIndex] = useState(0);
  const [demoTitle, setDemoTitle] = useState("");
  const [demoCaption, setDemoCaption] = useState("");
  const [demoMuted, setDemoMuted] = useState(false);
  const demoTokenRef = React.useRef(0);
  const demoPausedRef = React.useRef(false);
  const demoMutedRef = React.useRef(false);
  const [pendingApplication, setPendingApplication] = useState(null);
  const [applications, setApplications] = useState([]);

  const [coords, setCoords] = useState({ lat: -1.2921, lng: 36.8219 });
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeLabel, setPlaceLabel] = useState("Nairobi Upper Hill, Kenya");
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState("");

  const [spatialLayers, setSpatialLayers] = useState({ boreholes: [], fault_lines: [] });
  const [showBoreholes, setShowBoreholes] = useState(true);
  const [showFaults, setShowFaults] = useState(true);
  const [showRadius, setShowRadius] = useState(true);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);

  const [intendedUse, setIntendedUse] = useState("domestic");
  const [vesFile, setVesFile] = useState(null);
  const [vesCurvePoints, setVesCurvePoints] = useState([]);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);
  const [reportTab, setReportTab] = useState("overview");
  const [error, setError] = useState("");
  const [savedSites, setSavedSites] = useState(() => loadStoredSites());
  const [compareOpen, setCompareOpen] = useState(false);

  // Google Maps Platform & Unified HydroAI Advisor State
  const [mapsApiKey, setMapsApiKey] = useState(
    () => (typeof import.meta !== "undefined" && import.meta.env?.VITE_GOOGLE_MAPS_API_KEY) || ""
  );
  const [mapEngine, setMapEngine] = useState("google");
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);

  const [advisorRole, setAdvisorRole] = useState(AI_ROLES[0]);
  const [advisorBriefing, setAdvisorBriefing] = useState(null);
  const [advisorBriefingLoading, setAdvisorBriefingLoading] = useState(false);
  const [advisorBriefingError, setAdvisorBriefingError] = useState("");
  const [advisorEngineLabel, setAdvisorEngineLabel] = useState("Hydro-Core Spatial AI");
  const [advisorChatLoading, setAdvisorChatLoading] = useState(false);
  const [advisorMessages, setAdvisorMessages] = useState(() => [
    {
      id: "advisor-init",
      sender: "ai",
      roleId: AI_ROLES[0].id,
      roleName: AI_ROLES[0].name,
      text: AI_ROLES[0].starter,
      places: [],
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);

  const reportSectionRef = React.useRef(null);

  const API_URL = getAnalyzeApiUrl();
  const area = placeLabel.split(",").slice(0, 2).join(",").trim() || "selected site";

  const refreshAdvisorBriefing = async (
    targetLat = coords.lat,
    targetLng = coords.lng,
    targetArea = area
  ) => {
    setAdvisorBriefingLoading(true);
    setAdvisorBriefingError("");
    try {
      const qs = new URLSearchParams({
        lat: String(targetLat),
        lng: String(targetLng),
        area: targetArea || "Selected Site",
      });
      const res = await fetch(`/api/ai/briefing?${qs.toString()}`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || "Unable to compute site briefing");
      }
      const data = await res.json();
      setAdvisorBriefing(data);
    } catch (err) {
      setAdvisorBriefingError(err instanceof Error ? err.message : "Failed to load AI briefing.");
    } finally {
      setAdvisorBriefingLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams({
      lat: String(coords.lat),
      lng: String(coords.lng),
      area: area || "Selected Site",
    });
    fetch(`/api/ai/briefing?${qs.toString()}`)
      .then(async (res) => {
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || "Unable to compute site briefing");
        }
        return res.json();
      })
      .then((data) => {
        if (active) {
          setAdvisorBriefing(data);
          setAdvisorBriefingError("");
        }
      })
      .catch((err) => {
        if (active) {
          setAdvisorBriefingError(err instanceof Error ? err.message : "Failed to load AI briefing.");
        }
      });
    return () => {
      active = false;
    };
  }, [coords.lat, coords.lng, area]);

  const switchAdvisorRole = (role) => {
    setAdvisorRole(role);
    setAdvisorMessages((prev) => [
      ...prev,
      {
        id: `role-${Date.now()}`,
        sender: "system",
        text: `Active AI Advisor switched to ${role.name} · ${role.title}`,
      },
      {
        id: `welcome-${Date.now()}`,
        sender: "ai",
        roleId: role.id,
        roleName: role.name,
        text: role.starter,
        places: [],
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  };

  const clearAdvisorMessages = () => {
    setAdvisorMessages([
      {
        id: `reset-${Date.now()}`,
        sender: "ai",
        roleId: advisorRole.id,
        roleName: advisorRole.name,
        text: advisorRole.starter,
        places: [],
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  };

  const sendAdvisorMessage = async (textToSend) => {
    const query = String(textToSend || "").trim();
    if (!query || advisorChatLoading) return;

    const userMsg = {
      id: `u-${Date.now()}`,
      sender: "user",
      text: query,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const history = advisorMessages
      .filter(
        (m) =>
          (m.sender === "user" || m.sender === "ai") &&
          m.id !== "advisor-init" &&
          !String(m.id).startsWith("welcome-") &&
          !String(m.id).startsWith("reset-")
      )
      .slice(-6)
      .map((m) => ({
        role: m.sender === "user" ? "user" : "model",
        text: m.text,
      }));

    setAdvisorMessages((prev) => [...prev, userMsg]);
    setAdvisorChatLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: query,
          role: advisorRole.id,
          latitude: coords.lat,
          longitude: coords.lng,
          siteContext: {
            lat: coords.lat,
            lng: coords.lng,
            area: area || "Kenya Site",
            hitProbability:
              report?.hit_probability ??
              (advisorBriefing ? advisorBriefing.metrics.hitProbabilityPct / 100 : null),
            estimatedDepthM: report?.estimated_depth_m ?? advisorBriefing?.metrics.depthRangeM?.[1],
            estimatedSwlM: report?.estimated_swl_m ?? advisorBriefing?.metrics.staticWaterLevelM,
            rechargeRateMm: report ? report.recharge_rate_mm_yr : null,
            fluorideRisk: report ? report.fluoride_risk : null,
            isOpenWater: report ? report.is_open_water : false,
          },
          history,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.detail || `HTTP ${res.status}`);
      }

      if (data.engineLabel) {
        setAdvisorEngineLabel(data.engineLabel);
      }
      if (data.briefing) {
        setAdvisorBriefing(data.briefing);
      }

      setAdvisorMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          sender: "ai",
          roleId: advisorRole.id,
          roleName: advisorRole.name,
          text: data.reply || "Analysis complete.",
          places: Array.isArray(data.places) ? data.places : [],
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } catch (err) {
      setAdvisorMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: "system",
          isError: true,
          text: `Advisor service notice: ${err instanceof Error ? err.message : "Failed to reach AI hydrogeologist service."}`,
        },
      ]);
    } finally {
      setAdvisorChatLoading(false);
    }
  };

  useEffect(() => {
    if (!mapsApiKey) {
      fetch("/api/maps/config")
        .then((res) => (res.ok ? res.json() : null))
        .then((cfg) => {
          if (cfg?.apiKey) setMapsApiKey(cfg.apiKey);
        })
        .catch(() => {});
    }

    const handleQuotaExceeded = (e) => {
      console.warn("GMP Quota exceeded, automatically switching to Leaflet:", e?.detail);
      setGmpQuotaExceeded(true);
      setMapEngine("leaflet");
    };

    window.addEventListener("gmp-quota-exceeded", handleQuotaExceeded);
    return () => window.removeEventListener("gmp-quota-exceeded", handleQuotaExceeded);
  }, [mapsApiKey]);

  useEffect(() => {
    fetchPublicSettingsFromFirestore()
      .then((data) => setPublicSettings(data || {}))
      .catch(() => {});

    fetch(getSpatialLayersUrl())
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setSpatialLayers({
            boreholes: Array.isArray(data.boreholes) ? data.boreholes : [],
            fault_lines: Array.isArray(data.fault_lines) ? data.fault_lines : [],
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    fetchSessionUserProfile()
      .then((profile) => {
        if (active && profile) {
          setAccountUser(profile);
        }
      })
      .catch((err) => {
        if (active) {
          if (!(err instanceof Error) || err.status !== 401) {
            setAccountNotice(
              err instanceof Error
                ? err.message
                : "Could not load your account profile."
            );
          }
        }
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const persistSavedSites = (next) => {
    setSavedSites(next);
    try {
      window.localStorage.setItem(RECENT_SITES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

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
          user
        );

        setApplications((current) => [
          savedQuote,
          ...current.filter((item) => item.id !== savedQuote.id),
        ]);
        setActiveView("customer");
        setAccountNotice("Your drilling quote request has been submitted.");
      } catch (err) {
        setAccountNotice(
          err instanceof Error
            ? `Signed in, but your saved request could not be submitted: ${err.message}`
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
      await signOutAccount();
      setAccountUser(null);
      setApplications([]);
      setPendingApplication(null);
      setActiveView("showcase");
    } catch (signOutError) {
      setAccountNotice(signOutError instanceof Error
        ? signOutError.message
        : "Could not sign out.");
    } finally {
      setSigningOut(false);
    }
  };

  const handleVesFileChange = async (e) => {
    const file = e.target.files[0] || null;
    setError("");
    if (!file) {
      setVesFile(null);
      setVesCurvePoints([]);
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setVesFile(null);
      setVesCurvePoints([]);
      setError("VES CSV is larger than 2 MB. Export a smaller sounding file and try again.");
      e.target.value = "";
      return;
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setVesFile(null);
      setVesCurvePoints([]);
      setError("Choose a .csv file exported from your Terrameter or spreadsheet.");
      e.target.value = "";
      return;
    }
    const text = await file.text();
    const result = parseVesCsvText(text);
    setVesFile(file);
    setVesCurvePoints(result.points);
    setError(result.error);
  };

  const handleLoadSampleVes = () => {
    const sampleFile = new File([SAMPLE_VES_CSV], "sample_ves.csv", { type: "text/csv" });
    setVesFile(sampleFile);
    setVesCurvePoints(parseVesCsvText(SAMPLE_VES_CSV).points);
    setError("");
  };

  const handleClearVes = () => {
    setVesFile(null);
    setVesCurvePoints([]);
  };

  const resolveApproximateIpLocation = async () => {
    const endpoints = ["https://ipwho.is/", getGeolocateIpUrl()];
    for (const url of endpoints) {
      try {
        const res = await fetch(url, { headers: { Accept: "application/json" } });
        if (!res.ok) continue;
        const data = await res.json();
        const lat = Number(data?.latitude);
        const lng = Number(data?.longitude);
        if (data?.success !== false && Number.isFinite(lat) && Number.isFinite(lng)) {
          const roundedLat = Number(lat.toFixed(6));
          const roundedLng = Number(lng.toFixed(6));
          const areaParts = [data.city, data.country].filter(Boolean).join(", ");
          setCoords({ lat: roundedLat, lng: roundedLng });
          setPlaceLabel(
            areaParts
              ? `Approx. IP Location: ${areaParts}`
              : `Approx. IP Location (${roundedLat}, ${roundedLng})`
          );
          setLocationNotice(
            "Exact browser GPS was blocked or unavailable here, so the map centered on your approximate network location. Tap the map to fine-tune your exact borehole spot."
          );
          return true;
        }
      } catch {
        // Try next geolocation fallback
      }
    }
    return false;
  };

  const handleUseMyLocation = async () => {
    if (locating) return;
    setError("");
    setLocationNotice("");
    setLocating(true);

    const finishWithFallback = async (reasonMsg) => {
      const ok = await resolveApproximateIpLocation();
      if (!ok) {
        setLocationNotice(reasonMsg);
      }
      setLocating(false);
    };

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      await finishWithFallback(
        "Browser GPS is unavailable in this view. Tap directly on the map, search an area, or choose a preset."
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setCoords({ lat, lng });
        setPlaceLabel(`GPS Coordinate (${lat}, ${lng})`);
        setLocationNotice("");
        setLocating(false);
      },
      async () => {
        await finishWithFallback(
          "Browser GPS permission is blocked in this preview frame. Tap directly on the map, search an area, or choose a preset."
        );
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }
    );
  };

  const handleSelectPreset = (preset) => {
    setCoords({ lat: preset.lat, lng: preset.lng });
    setPlaceLabel(preset.area);
    setLocationNotice("");
    setError("");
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
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || `HTTP ${res.status}`);
      }
      if (!data) {
        throw new Error("Invalid response from analysis API.");
      }
      setReport(data);
      setReportTab("overview");

      const entry = {
        id: `${coords.lat.toFixed(4)}_${coords.lng.toFixed(4)}_${Date.now()}`,
        label: area,
        lat: Number(coords.lat),
        lng: Number(coords.lng),
        intendedUse,
        hitPct: data.hit_probability_pct ?? null,
        depthRange: data.estimated_depth_range_m ?? null,
        swl: data.estimated_static_water_level_m ?? null,
        yieldRange: data.spatial_context?.estimated_yield_m3_hr_range ?? null,
        costRange: data.estimated_drilling_cost_kes ?? null,
        isOpenWater: Boolean(data.water_body?.is_open_water),
        report: data,
      };
      const updated = [entry, ...savedSites.filter((s) => s.label !== area || Math.abs(s.lat - entry.lat) > 0.002)].slice(0, 6);
      persistSavedSites(updated);

      setTimeout(() => {
        scrollToWorkspaceElement(reportSectionRef.current);
      }, 120);
    } catch (err) {
      setError(
        err instanceof Error && err.message && !err.message.includes("Failed to fetch")
          ? err.message
          : "Could not reach the analysis API. Check the backend connection."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCoords = (lat, lng) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 2000);
    }
  };

  const scrollToContractors = () => {
    const el = document.getElementById("contractor-marketplace-section");
    scrollToWorkspaceElement(el);
  };

  const scrollToLocationSearch = () => {
    scrollToWorkspaceElement(document.querySelector(".site-search"));
  };

  const handleLaunchBasin = async (preset) => {
    setCoords({ lat: preset.lat, lng: preset.lng });
    setPlaceLabel(preset.area || preset.label);
    setActiveView("analysis");
    setLoading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("latitude", preset.lat);
      formData.append("longitude", preset.lng);
      formData.append("intended_use", intendedUse);
      const res = await fetch(API_URL, { method: "POST", body: formData });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setReport(data);
      const siteItem = {
        id: `${preset.lat.toFixed(4)}_${preset.lng.toFixed(4)}_${Date.now()}`,
        name: preset.area || preset.label,
        lat: preset.lat,
        lng: preset.lng,
        timestamp: new Date().toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
        }),
        hitPct: data.hit_probability_pct,
        depthRange: data.estimated_depth_range_m,
        intendedUse,
      };
      persistSavedSites([
        siteItem,
        ...savedSites.filter(
          (s) => Math.abs(s.lat - preset.lat) > 0.001 || Math.abs(s.lng - preset.lng) > 0.001
        ).slice(0, 9),
      ]);
      setTimeout(() => {
        scrollToWorkspaceElement(reportSectionRef.current);
      }, 150);
    } catch {
      // In case of fetch error, the user is still on the analysis map
    } finally {
      setLoading(false);
    }
  };

  const showDualCharts =
    Boolean(report?.meteorology_rainfall) ||
    vesCurvePoints.length >= 2 ||
    Boolean(report?.ves_inversion?.predicted_curve?.length);
  const isOpenWater = Boolean(report?.water_body?.is_open_water);
  const estimatedDepthMid = report?.estimated_depth_range_m
    ? Math.round((Number(report.estimated_depth_range_m[0]) + Number(report.estimated_depth_range_m[1])) / 2)
    : 120;

  // ── Guided narrated demo ──────────────────────────────────────────────────
  demoPausedRef.current = demoPaused;
  demoMutedRef.current = demoMuted;

  const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const demoTop = () => {
    try {
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  const stopGuidedDemo = () => {
    demoTokenRef.current += 1;
    setDemoRunning(false);
    setDemoPaused(false);
    setDemoIndex(0);
    setDemoTitle("");
    setDemoCaption("");
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  };

  const pauseGuidedDemo = () => {
    setDemoPaused(true);
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  };

  const signInDemoAccount = (email, password) => signInWithEmailPassword(email, password);

  const demoSteps = [
    {
      title: "Welcome to HydroAI",
      caption:
        "Welcome to HydroAI, an AI powered groundwater siting platform for Kenya. This guided demo walks the full journey: satellite site selection, the aquifer feasibility report, the evidence registry, the drilling marketplace, customer and driller portals, the AI advisor, water monitoring, and the admin control plane.",
      action: () => {
        setActiveView("showcase");
        demoTop();
      },
    },
    {
      title: "Landing page & live telemetry",
      caption:
        "The landing page summarises the platform promise: satellite terrain at ten metre resolution, reference borehole logs, mapped rift fault structures, VES resistivity inversion, rainfall recharge telemetry, and a licensed drilling marketplace. Basin cards launch instant siting analyses for Nairobi, Karen, Kitengela, Machakos and Kisumu.",
    },
    {
      title: "Interactive satellite siting map",
      caption:
        "Now the interactive siting workspace. On the satellite map we pin Karen, on the Rift escarpment fracture zone, at latitude minus one point three two, longitude thirty six point seven one. Nearby borehole markers and fault lineaments appear as map layers, and the search box locates any place in Kenya.",
      action: () => {
        setActiveView("analysis");
        setCoords({ lat: -1.32, lng: 36.71 });
        setPlaceLabel("Karen / Langata, Nairobi");
        setIntendedUse("domestic");
        demoTop();
      },
    },
    {
      title: "Run the full feasibility analysis",
      caption:
        "Pressing Analyze sends the coordinate to the HydroAI engine. It combines neighbouring borehole statistics, fault distance, terrain slope, open water detection, a thirty day rain versus evaporation balance, and an optional one dimensional VES resistivity inversion. The engine then returns the full aquifer feasibility report.",
      action: async () => {
        demoTop();
        await handleAnalyze({ preventDefault: () => {} });
      },
    },
    {
      title: "Aquifer feasibility report",
      caption:
        "Here is the report for Karen. The headline cards show drilling success probability, estimated depth range, static water level, expected yield, and indicative drilling cost in Kenyan shillings. Tabs then break down the subsurface profile, soil and manual digging assessment, earth layers to the core, rainfall evidence, the VES inversion, and the recommended next engineering step.",
    },
    {
      title: "Contractor marketplace",
      caption:
        "Scrolling below the report, the contractor marketplace lists licensed drilling providers with service areas, rigs, WRA licences and rates. A customer can request a drilling quote for the site that was just analysed, with target depth, water use and permit options carried straight from the report.",
      action: () => {
        setActiveView("analysis");
        scrollToContractors();
      },
    },
    {
      title: "Account sign-up: details first",
      caption:
        "Creating an account is detail-first. Users enter their name, email, password and account type, customer or drilling company. Google sign-in remains available as an optional second path. For this demo we continue as the seeded customer account, Amina Wanjiku.",
      action: async () => {
        setActiveView("analysis");
        openAccountDialog("signup", "customer");
        await sleepMs(1400);
        setAccountDialogMode(null);
      },
    },
    {
      title: "Customer portal & live quote",
      caption:
        "The customer portal tracks every drilling request end to end: provider, area, target depth, estimated cost, and status progression from New, to Contacted, Site Visited, Quoted or Declined. We now submit a real quote request for the Karen site, so the record appears live in this portal, in the driller dashboard, and in the admin control plane.",
      action: async () => {
        let user = accountUser;
        if (!user || user.role !== "customer") {
          user = await signInDemoAccount("customer@hydroai.local", "CustomerPass2026!");
          setAccountUser(user);
        }
        const payload = {
          provider_id: "ridgeway",
          provider_name: "Ridgeway Water & Drilling",
          area_label: "Karen / Langata, Nairobi",
          latitude: -1.32,
          longitude: 36.71,
          target_depth_m: 165,
          water_use: "Domestic",
          include_permits: true,
          rate_per_m_kes: 5500,
          parcel_id: "LR 209/12345",
          site_notes: "Demo request from the guided walkthrough for the Karen rift edge site.",
          site_snapshot: { source: "guided-demo" },
        };
        const savedQuote = await submitQuoteRequestToApi(payload, user);
        setApplications((current) => [
          savedQuote,
          ...current.filter((item) => item.id !== savedQuote.id),
        ]);
        setAccountNotice("Guided demo submitted a live drilling quote request for Karen.");
        setActiveView("customer");
        demoTop();
      },
    },
    {
      title: "Driller portal",
      caption:
        "Switching to the drilling provider account: the driller portal manages the company profile, verification status, service areas, rigs and equipment, and quote requests assigned to the provider, with status updates and driller notes. Verification stays Pending until an administrator approves the licence record.",
      action: async () => {
        const provider = await signInDemoAccount("provider@hydroai.local", "ProviderPass2026!");
        setAccountUser(provider);
        setActiveView("provider");
        setAccountNotice("");
        demoTop();
      },
    },
    {
      title: "Evidence registry",
      caption:
        "The evidence registry gives every borehole claim a provenance trail. Each record lists its source type, such as a WRA record, pumping test or hydrogeological survey, its reference, and a review status: unreviewed, source supported, independently verified, or rejected. Independently verified evidence is what the platform treats as decision grade.",
      action: () => {
        setActiveView("evidence");
        demoTop();
      },
    },
    {
      title: "AI advisor dashboard",
      caption:
        "The AI advisor dashboard hosts role based briefings: a hydrogeologist reviewing siting logic, a drilling engineer checking rigs and casing design, a procurement officer comparing contractor quotes, and a regulator checking permits. It chats against the same spatial engine that produced the Karen report.",
      action: () => {
        setActiveView("ai-dashboard");
        demoTop();
      },
    },
    {
      title: "Water monitoring",
      caption:
        "Water monitoring tracks rainfall recharge, evapotranspiration and water balance telemetry for saved sites, so customers keep watching their borehole catchment after drilling decisions are made.",
      action: () => {
        setActiveView("water-monitoring");
        demoTop();
      },
    },
    {
      title: "Admin control plane",
      caption:
        "Finally, the admin control plane. Administrators manage users and roles, boreholes, fault lines, drilling providers, quote requests, evidence review, platform settings and audit logs. The live quote submitted minutes ago is already visible here, and every administrator action is written to the audit trail.",
      action: async () => {
        const admin = await signInDemoAccount("admin@hydroai.local", "HydroAdmin2026!");
        setAccountUser(admin);
        setActiveView("admin");
        setAccountNotice("");
        demoTop();
      },
    },
    {
      title: "End of demo",
      caption:
        "That completes the HydroAI walkthrough: from satellite siting and aquifer feasibility, through evidence backed data, marketplace quoting, customer and driller portals, AI advisory, monitoring, and admin governance, all on one Postgres backed platform. Explore freely, or replay the guided demo at any time.",
      action: async () => {
        try {
          await signOutAccount();
        } catch {
          // ignore
        }
        setAccountUser(null);
        setApplications([]);
        setActiveView("showcase");
        demoTop();
      },
    },
  ];

  const demoStepsRef = React.useRef(demoSteps);
  demoStepsRef.current = demoSteps;

  const startGuidedDemo = async () => {
    const token = ++demoTokenRef.current;
    setDemoRunning(true);
    setDemoPaused(false);
    setDemoIndex(0);
    let cursor = 0;
    while (cursor < demoStepsRef.current.length) {
      if (demoTokenRef.current !== token) return;
      while (demoPausedRef.current) {
        await sleepMs(350);
        if (demoTokenRef.current !== token) return;
      }
      const step = demoStepsRef.current[cursor];
      setDemoIndex(cursor);
      setDemoTitle(step.title);
      setDemoCaption(step.caption);
      demoChime({ muted: demoMutedRef.current });
      try {
        await step.action?.();
      } catch (err) {
        console.warn("Guided demo step skipped:", err);
      }
      await narrateText(step.caption, { muted: demoMutedRef.current });
      if (demoTokenRef.current !== token) return;
      cursor += 1;
      setDemoIndex(cursor);
      await sleepMs(250);
    }
    stopGuidedDemo();
  };

  return (
    <Suspense fallback={<div className="hydro-loading-state" role="status">Loading HydroAI workspace…</div>}>
    <div className={`hydro-app-shell ${activeView === "analysis" ? "is-analysis-view" : ""}`}>
      <DemoBar
        running={demoRunning}
        paused={demoPaused}
        index={demoIndex}
        total={demoSteps.length}
        title={demoTitle}
        caption={demoCaption}
        muted={demoMuted}
        onStart={startGuidedDemo}
        onPause={pauseGuidedDemo}
        onResume={() => setDemoPaused(false)}
        onStop={stopGuidedDemo}
        onToggleMute={() => setDemoMuted((value) => !value)}
      />

      {/* 3-ZONE TOP APPLICATION HEADER */}
      <header className="hydro-topbar">
        <button
          type="button"
          className="hydro-topbar__brand"
          onClick={() => setActiveView("showcase")}
        >
          <span className="hydro-topbar__logo">
            <Droplets size={19} />
          </span>
          <span className="hydro-topbar__title">
            <strong>HydroAI</strong>
            <span>Groundwater Exploration &amp; Siting</span>
          </span>
        </button>

        <nav className="hydro-topbar__nav" aria-label="HydroAI workspaces">
          <button
            type="button"
            className={`hydro-nav-tab ${activeView === "showcase" ? "is-active" : ""}`}
            onClick={() => setActiveView("showcase")}
          >
            <Sparkles size={14} /> AI Platform
          </button>
          <button
            type="button"
            className={`hydro-nav-tab ${activeView === "analysis" ? "is-active" : ""}`}
            onClick={() => setActiveView("analysis")}
          >
            <Satellite size={14} /> Site Siting Map
          </button>
          <button
            type="button"
            className={`hydro-nav-tab ${activeView === "evidence" ? "is-active" : ""}`}
            onClick={() => setActiveView("evidence")}
          >
            <Layers size={14} /> Evidence Registry
          </button>
          <button
            type="button"
            className={`hydro-nav-tab ${activeView === "customer" ? "is-active" : ""}`}
            onClick={() => openPortal("customer")}
          >
            Customer Portal
          </button>
          <button
            type="button"
            className={`hydro-nav-tab ${activeView === "provider" ? "is-active" : ""}`}
            onClick={() => openPortal("provider")}
          >
            Driller Portal
          </button>

          <button
            type="button"
            className={`hydro-nav-tab hydro-ai-nav-tab ${activeView === "ai-dashboard" ? "is-active" : ""}`}
            onClick={() => {
              setIsAssistantOpen(false);
              setActiveView("ai-dashboard");
            }}
            title="Open Unified HydroAI Intelligence Dashboard & Advisor"
          >
            <Activity size={14} /> AI Dashboard
          </button>

          <button
            type="button"
            className={`hydro-nav-tab ${activeView === "water-monitoring" ? "is-active" : ""}`}
            onClick={() => setActiveView("water-monitoring")}
            title="Household water use, quality screening and equipment planning"
          >
            <Wrench size={14} /> Water Monitor
          </button>

          {accountUser?.role === "admin" ? (
            <button
              type="button"
              className={`hydro-nav-tab ${activeView === "admin" ? "is-active" : ""}`}
              onClick={() => setActiveView("admin")}
            >
              <Shield size={14} /> Admin
            </button>
          ) : null}
        </nav>

        <div className="hydro-topbar__account">
          {accountUser ? (
            <>
              <div className="hydro-account-chip">
                <strong>{accountUser.name}</strong>
                <small>
                  {accountUser.role === "admin"
                    ? "Administrator"
                    : accountUser.role === "provider"
                      ? "Drilling Company"
                      : "Customer"}
                </small>
              </div>
              <button
                type="button"
                className="hydro-topbar-btn"
                onClick={handleSignOut}
                disabled={signingOut}
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="hydro-topbar-btn"
                onClick={() => openAccountDialog("signin")}
                disabled={authLoading}
              >
                Sign in
              </button>
              <button
                type="button"
                className="hydro-topbar-btn is-primary"
                onClick={() => openAccountDialog("signup")}
                disabled={authLoading}
              >
                Sign up
              </button>
            </>
          )}
        </div>
      </header>

      {publicSettings.platform_announcement && activeView !== "admin" && (
        <div className="hydro-announcement-bar">
          <span>
            <Satellite size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
            {publicSettings.platform_announcement}
          </span>
        </div>
      )}

      {accountNotice && (
        <div className="hydro-inline-notice" role="alert">
          <span>{accountNotice}</span>
          <button type="button" onClick={() => setAccountNotice("")} aria-label="Dismiss account message">
            ×
          </button>
        </div>
      )}

      {activeView === "analysis" ? (
        <div className="hydro-analysis-layout">
          <aside className={`hydro-sidebar-console ${sidebarExpanded ? "is-expanded" : ""}`}>
            <div className="hydro-hero-banner">
              <img
                src="/images/hero-aquifer-landscape.jpg"
                alt="Aerial terrain overview of the East African Rift Valley for hydrogeological exploration"
                referrerPolicy="no-referrer"
              />
              <div className="hydro-hero-banner__overlay">
                <span className="hydro-hero-banner__tag">
                  <Satellite size={12} /> Satellite + Subsurface AI
                </span>
                <h3>Groundwater Siting Console</h3>
                <p>Select a coordinate, inspect regional boreholes &amp; fault lineaments, and model aquifer feasibility.</p>
              </div>
            </div>

            {/* QUICK KENYA SITE PRESETS */}
            <div className="site-presets">
              <div className="site-presets__header">
                <span>Quick Kenya Presets</span>
                {report && !isMobile && (
                  <button
                    type="button"
                    className="site-secondary-action"
                    onClick={() => setSidebarExpanded((prev) => !prev)}
                  >
                    {sidebarExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                    {sidebarExpanded ? "Split Map" : "Expand Report"}
                  </button>
                )}
              </div>
              <div className="site-presets__chips">
                {SITE_PRESETS.map((preset) => {
                  const isSelected =
                    Math.abs(coords.lat - preset.lat) < 0.002 &&
                    Math.abs(coords.lng - preset.lng) < 0.002;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`site-preset-btn ${isSelected ? "is-active" : ""}`}
                      onClick={() => handleSelectPreset(preset)}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* SITE ASSESSMENT WORKSPACE */}
            <section className="site-workspace">
              <form onSubmit={handlePlaceSearch} className="site-search">
                <label className="site-workspace__label">
                  <Search size={14} />
                  FIND AN AREA OR USE GPS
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
                    {searchingPlace ? "Finding…" : "Find"}
                  </button>
                  <button
                    type="button"
                    className="site-secondary-action"
                    onClick={handleUseMyLocation}
                    disabled={locating}
                    title="Use browser GPS or approximate network location"
                  >
                    <Navigation size={14} /> {locating ? "Locating…" : "GPS"}
                  </button>
                </div>
                {placeLabel && (
                  <div className="site-search__result">
                    <MapPin size={13} />
                    {placeLabel}
                  </div>
                )}
                {locationNotice && (
                  <p className="site-workspace__note" style={{ marginTop: "8px" }}>
                    {locationNotice}
                  </p>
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
                      <p>Set the exact coordinate to investigate</p>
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
                        className="site-workspace__input mono-tabular"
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
                        className="site-workspace__input mono-tabular"
                        required
                      />
                    </div>
                  </div>

                  <div className="site-coordinate-hint">
                    <span className="site-coordinate-hint__dot" />
                    Tap any point or reference borehole on the satellite map to update.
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
                    Assessment models terrain slope, regional fault lineaments, reference boreholes, soil class, and Open-Meteo rainfall recharge.
                  </p>
                </div>

                <div className="site-form-section">
                  <div className="site-form-section__heading">
                    <div className="site-form-section__icon">
                      <Layers size={17} />
                    </div>
                    <div>
                      <h3>Geophysical survey (VES)</h3>
                      <p>Upload Terrameter sounding CSV or load sample Schlumberger curve</p>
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
                      <small>CSV columns · ab2, mn2, rho_a</small>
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
                  <p className="site-workspace__note">
                    Use one header row with <code>ab2</code> (AB/2 spacing) and <code>rho_a</code> (apparent resistivity, Ω·m).
                    Values must be positive numbers; at least two valid measurements are needed.
                  </p>

                  <div className="site-ves-actions">
                    <button
                      type="button"
                      className="site-secondary-action"
                      onClick={handleLoadSampleVes}
                    >
                      <FileSpreadsheet size={13} /> Load Sample VES Sounding
                    </button>
                    <a
                      className="site-secondary-action"
                      href={`data:text/csv;charset=utf-8,${encodeURIComponent(SAMPLE_VES_CSV)}`}
                      download="hydroai-ves-template.csv"
                    >
                      <FileText size={13} /> Download CSV Template
                    </a>
                    {vesFile && (
                      <button
                        type="button"
                        className="site-secondary-action"
                        onClick={handleClearVes}
                      >
                        <Trash2 size={13} /> Clear
                      </button>
                    )}
                  </div>

                  {vesCurvePoints.length >= 2 && (
                    <div className="site-ves-preview">
                      <VesCurveChart
                        points={vesCurvePoints}
                        predictedCurve={report?.ves_inversion?.predicted_curve}
                      />
                    </div>
                  )}
                  <p className="site-workspace__note">
                    VES curves and derived layers are screening estimates, not proof of groundwater yield or water quality.
                    Confirm targets with a qualified hydrogeologist and field testing.
                  </p>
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
                          : "Run AI feasibility, depth, SWL, pump sizing & drilling report"}
                      </small>
                    </span>
                  </span>
                  <span className="site-analysis-button__arrow">{loading ? "…" : "→"}</span>
                </button>
              </form>
            </section>

            {/* SAVED SITE HISTORY & COMPARISON */}
            {savedSites.length > 0 && (
              <section className="site-history-panel" aria-label="Recent site assessments">
                <div className="site-history-panel__top">
                  <h3>
                    <History size={14} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                    Recent Site Assessments ({savedSites.length})
                  </h3>
                  <button
                    type="button"
                    className="site-secondary-action"
                    onClick={() => setCompareOpen((prev) => !prev)}
                  >
                    <GitCompare size={13} />
                    {compareOpen ? "Hide Comparison" : "Compare Sites"}
                  </button>
                </div>

                <div className="site-history-list">
                  {savedSites.map((entry) => (
                    <div className="site-history-row" key={entry.id}>
                      <div className="site-history-row__info">
                        <strong>{entry.label}</strong>
                        <span>
                          {entry.lat.toFixed(4)}, {entry.lng.toFixed(4)} ·{" "}
                          {entry.isOpenWater
                            ? "Open Water"
                            : `${entry.hitPct ?? "—"}% · ${entry.depthRange ? `${entry.depthRange[0]}–${entry.depthRange[1]}m` : "—"}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="site-secondary-action"
                        onClick={() => {
                          setCoords({ lat: entry.lat, lng: entry.lng });
                          setPlaceLabel(entry.label);
                          if (entry.report) {
                            setReport(entry.report);
                            setReportTab("overview");
                          }
                        }}
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        className="site-secondary-action"
                        aria-label={`Remove ${entry.label}`}
                        onClick={() =>
                          persistSavedSites(savedSites.filter((item) => item.id !== entry.id))
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>

                {compareOpen && (
                  <div className="site-compare-wrap">
                    <table className="site-compare-table">
                      <thead>
                        <tr>
                          <th>Site</th>
                          <th>Potential</th>
                          <th>Depth (m)</th>
                          <th>SWL (m)</th>
                          <th>Yield (m³/hr)</th>
                          <th>Est. KES</th>
                        </tr>
                      </thead>
                      <tbody>
                        {savedSites.map((entry) => (
                          <tr key={`${entry.id}-cmp`}>
                            <td><strong>{entry.label}</strong></td>
                            <td className="mono-tabular">{entry.hitPct != null ? `${entry.hitPct}%` : "Water"}</td>
                            <td className="mono-tabular">{entry.depthRange ? `${entry.depthRange[0]}–${entry.depthRange[1]}` : "—"}</td>
                            <td className="mono-tabular">{entry.swl ?? "—"}</td>
                            <td className="mono-tabular">{entry.yieldRange ? `${entry.yieldRange[0]}–${entry.yieldRange[1]}` : "—"}</td>
                            <td className="mono-tabular">
                              {entry.costRange
                                ? `${Math.round(entry.costRange[0] / 1000)}k–${Math.round(entry.costRange[1] / 1000)}k`
                                : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {error && (
              <div style={styles.errorBox}>
                <AlertTriangle size={15} />
                <span>{error}</span>
              </div>
            )}

            {report && (
              <div style={styles.reportCard} ref={reportSectionRef}>
                <section className="assessment-hero">
                  <div className="assessment-hero__top">
                    <div>
                      <div className="assessment-hero__badge-row">
                        <span className="assessment-hero__eyebrow">
                          HYDROAI · HYDROGEOLOGICAL DOSSIER
                        </span>
                        <span className="assessment-hero__id mono-tabular">
                          REF #{Number(report.latitude).toFixed(3)}_{Number(report.longitude).toFixed(3)}
                        </span>
                      </div>
                      <h2>Aquifer Feasibility &amp; Borehole Assessment</h2>
                      <p>
                        {report.core_purpose
                          ? "Preliminary site screening from terrain, regional boreholes, fault proximity, rainfall, ground conditions and VES data where available."
                          :
                          "Comprehensive hydrogeological evaluation combining satellite elevation, Rift fault lineaments, VES resistivity inversion, and meteorological water balance."}
                      </p>
                    </div>

                    <div className="assessment-hero__export">
                      <SiteReportExport report={report} />
                    </div>
                  </div>

                  <div className="assessment-hero__details">
                    <button
                      type="button"
                      className="assessment-hero__location mono-tabular"
                      onClick={() => handleCopyCoords(Number(report.latitude), Number(report.longitude))}
                      title="Click to copy coordinates"
                    >
                      <MapPin size={15} />
                      <span>
                        {Number(report.latitude).toFixed(6)}°, {Number(report.longitude).toFixed(6)}°
                      </span>
                      {copiedCoords ? (
                        <span className="assessment-copy-tag is-copied">
                          <Check size={11} /> Copied
                        </span>
                      ) : (
                        <span className="assessment-copy-tag">
                          <Copy size={11} /> Copy
                        </span>
                      )}
                    </button>

                    <span className={`assessment-hero__status ${isOpenWater ? "is-water" : "is-land"}`}>
                      <span className="assessment-hero__status-dot" />
                      {isOpenWater ? "Open Water Location (Offshore)" : "Terrestrial Borehole Location"}
                    </span>

                    {report.water_body?.water_body_name && (
                      <span className="assessment-hero__waterbody">
                        <Waves size={14} />
                        {report.water_body.water_body_name}
                      </span>
                    )}
                    <button
                      type="button"
                      className="assessment-hero__edit-location"
                      onClick={scrollToLocationSearch}
                    >
                      <MapPin size={13} /> Change site
                    </button>
                  </div>

                  {!isOpenWater && (
                    <div className="assessment-hero__quick-actions">
                      <button
                        type="button"
                        className={`assessment-quick-btn ${reportTab === "engineering" ? "is-active" : ""}`}
                        onClick={() => setReportTab("engineering")}
                      >
                        <Sun size={13} /> Solar Pump &amp; Budget
                      </button>
                      <button
                        type="button"
                        className={`assessment-quick-btn ${reportTab === "subsurface" ? "is-active" : ""}`}
                        onClick={() => setReportTab("subsurface")}
                      >
                        <Activity size={13} /> Subsurface &amp; VES
                      </button>
                      <button
                        type="button"
                        className={`assessment-quick-btn ${reportTab === "climate" ? "is-active" : ""}`}
                        onClick={() => setReportTab("climate")}
                      >
                        <CloudRain size={13} /> Rainfall &amp; Evidence
                      </button>
                      <button
                        type="button"
                        className="assessment-quick-btn is-highlight"
                        onClick={scrollToContractors}
                      >
                        <Pickaxe size={13} /> Licensed Drillers ({area})
                      </button>
                    </div>
                  )}
                </section>

                <div className="report-section-tabs" role="tablist" aria-label="Borehole report sections">
                  {[
                    { id: "overview", label: "Overview" },
                    { id: "engineering", label: "Ground & Pump" },
                    { id: "subsurface", label: "Geology & VES" },
                    { id: "climate", label: "Rain & Quality" },
                    { id: "all", label: "All Results" },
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

                {(reportTab === "climate" || reportTab === "all") && (() => {
                  const context = report.spatial_context || {};
                  const hasValue = (value) =>
                    value !== null &&
                    value !== undefined &&
                    value !== "" &&
                    !(typeof value === "number" && Number.isNaN(value));

                  const checks = [
                    { label: "Site coordinates", available: hasValue(report.latitude) && hasValue(report.longitude) },
                    { label: "Water-body assessment", available: Boolean(report.water_body) },
                    { label: "Terrain and spatial context", available: Boolean(report.spatial_context) },
                    { label: "Soil and drilling assessment", available: Boolean(report.soil_and_digging) },
                    { label: "Geological interpretation", available: Boolean(report.earth_layout_to_core?.length) },
                    { label: "VES survey interpretation", available: Boolean(report.ves_inversion) },
                    { label: "Rainfall information", available: Boolean(report.meteorology_rainfall) },
                    { label: "Water-quality alerts", available: Boolean(report.water_quality_alerts?.length) },
                  ];

                  const available = checks.filter((item) => item.available).length;
                  const sources = Array.isArray(context.data_sources_used) ? context.data_sources_used : [];
                  const engine = context.prediction_engine || "Not specified";

                  return (
                    <section className="assessment-quality">
                      <div className="assessment-quality__header">
                        <div>
                          <span className="assessment-quality__eyebrow">REPORT TRANSPARENCY</span>
                          <h3>Assessment Quality &amp; Evidence</h3>
                          <p>A summary of the information available to this assessment.</p>
                        </div>

                        <div className="assessment-quality__coverage">
                          <strong className="mono-tabular">{available}/{checks.length}</strong>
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
                            className={`assessment-quality__check ${present ? "is-available" : "is-missing"}`}
                          >
                            <span className="assessment-quality__check-icon">{present ? "✓" : "—"}</span>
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
                            {sources.length ? sources.join(" · ") : "Not specified in this report"}
                          </strong>
                        </div>
                      </div>

                      <div className="assessment-quality__notice">
                        <strong>Important scientific limitation</strong>
                        <p>
                          This is a preliminary rule-based screening assessment, not confirmation of groundwater or drilling success. The displayed score is not a statistically calibrated probability; {report.model_quality?.local_reference_well_count ?? report.spatial_context?.neighbor_count ?? 0} nearby reference records were available. This deployment does not yet have independent source verification for every well record, so the score is for triage only. Confirm conditions through professional hydrogeological investigation, field geophysics and pumping tests before drilling.
                        </p>
                      </div>
                    </section>
                  );
                })()}

                {(reportTab === "overview" || reportTab === "all") && report.water_body && (
                  <div className={`assessment-waterbody-card ${isOpenWater ? "is-offshore" : ""}`}>
                    <div className="assessment-waterbody-card__title">
                      <Waves size={16} />
                      <span>
                        Water Body Assessment: {report.water_body.water_body_type || "Surface Feature"} ({report.water_body.water_body_name || "Regional Body"})
                      </span>
                    </div>
                    <div className="assessment-waterbody-card__body">
                      <div>{report.water_body.water_level_summary}</div>
                      {report.water_body.proximity_digging_effect && (
                        <div style={{ marginTop: "4px", color: "#334155" }}>
                          <strong>Access &amp; Soil Saturation:</strong> {report.water_body.proximity_digging_effect}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {(reportTab === "overview" || reportTab === "all") && report.parcel_1cm2 && (
                  <div className="assessment-parcel-card">
                    <div className="assessment-parcel-card__title">
                      <Compass size={16} />
                      <span>{report.parcel_1cm2.resolution_label || "1cm² High-Precision Ground Grid Resolution"}</span>
                    </div>
                    <div className="assessment-parcel-grid">
                      <div className="assessment-parcel-item">
                        <span>Parcel Centroid</span>
                        <strong className="mono-tabular">
                          {report.parcel_1cm2.parcel_id} ({report.parcel_1cm2.lat_1cm2}, {report.parcel_1cm2.lon_1cm2})
                        </strong>
                      </div>
                      <div className="assessment-parcel-item">
                        <span>Grid Cell Dimensions</span>
                        <strong className="mono-tabular">
                          {report.parcel_1cm2.cell_dimensions_cm?.[0]} × {report.parcel_1cm2.cell_dimensions_cm?.[1]} cm ({report.parcel_1cm2.cell_area_cm2} cm²)
                        </strong>
                      </div>
                      <div className="assessment-parcel-item">
                        <span>Est. Water Reach Depth</span>
                        <strong className="mono-tabular">
                          {report.parcel_1cm2.estimated_water_reach_depth_m} m ({report.parcel_1cm2.estimated_water_reach_range_m?.[0]}–{report.parcel_1cm2.estimated_water_reach_range_m?.[1]} m)
                        </strong>
                      </div>
                    </div>
                    <div style={{ fontSize: "11px", color: "#64748b", marginTop: "4px" }}>
                      <strong>Hydrogeological Basis:</strong> {report.parcel_1cm2.water_reach_basis}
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
                        <span>GROUNDWATER INDICATORS &amp; AQUIFER SPECIFICATIONS</span>
                        <h3>Site Assessment Overview</h3>
                      </div>
                      <span className="assessment-metrics__tag">Model-assisted hydrogeological indicators</span>
                    </div>

                    <div className="assessment-metrics__grid">
                      {/* Metric 1: Water Hit Potential */}
                      <article className="assessment-metric assessment-metric--highlight">
                        <div className="assessment-metric__head">
                          <span className="assessment-metric__label">AQUIFER HIT POTENTIAL</span>
                          <span
                            className={`assessment-metric__verdict ${
                              (report.hit_probability_pct ?? 0) >= 70
                                ? "is-high"
                                : (report.hit_probability_pct ?? 0) >= 45
                                  ? "is-med"
                                  : "is-low"
                            }`}
                          >
                            {(report.hit_probability_pct ?? 0) >= 70
                              ? "High Potential"
                              : (report.hit_probability_pct ?? 0) >= 45
                                ? "Moderate"
                                : "Low / Risk"}
                          </span>
                        </div>
                        <strong className="assessment-metric__value mono-tabular">
                          {report.hit_probability_pct ?? "—"}
                          {report.hit_probability_pct != null ? "%" : ""}
                        </strong>
                        <div className="assessment-metric__bar">
                          <div
                            className="assessment-metric__bar-fill"
                            style={{
                              width: `${Math.min(100, Math.max(0, report.hit_probability_pct || 0))}%`,
                              background:
                                (report.hit_probability_pct || 0) >= 70
                                  ? "linear-gradient(90deg, #10b981, #059669)"
                                  : (report.hit_probability_pct || 0) >= 45
                                    ? "linear-gradient(90deg, #f59e0b, #d97706)"
                                    : "linear-gradient(90deg, #f87171, #dc2626)",
                            }}
                          />
                        </div>
                        <span className="assessment-metric__note">
                          Empirical indicator based on Rift fault proximity &amp; regional reference wells
                        </span>
                      </article>

                      {/* Metric 2: Estimated Depth Range */}
                      <article className="assessment-metric">
                        <div className="assessment-metric__head">
                          <span className="assessment-metric__label">DRILLING DEPTH RANGE</span>
                          <span className="assessment-metric__chip mono-tabular">
                            Median {estimatedDepthMid} m
                          </span>
                        </div>
                        <strong className="assessment-metric__value mono-tabular">
                          {report.estimated_depth_range_m?.[0] ?? "—"}
                          {report.estimated_depth_range_m?.[1] != null
                            ? `–${report.estimated_depth_range_m[1]}`
                            : ""}
                          {report.estimated_depth_range_m ? " m" : ""}
                        </strong>
                        {report.spatial_context?.recommended_screen_interval_m && (
                          <div className="assessment-metric__subtext mono-tabular">
                            Screen: {report.spatial_context.recommended_screen_interval_m[0]}–
                            {report.spatial_context.recommended_screen_interval_m[1]} m
                          </div>
                        )}
                        <span className="assessment-metric__note">
                          Targeting primary productive fractured or confined aquifer horizon
                        </span>
                      </article>

                      {/* Metric 3: Static Water Level */}
                      <article className="assessment-metric">
                        <div className="assessment-metric__head">
                          <span className="assessment-metric__label">STATIC WATER LEVEL (SWL)</span>
                          <span className="assessment-metric__chip">Resting Head</span>
                        </div>
                        <strong className="assessment-metric__value mono-tabular">
                          {report.estimated_static_water_level_m ?? "—"}
                          {report.estimated_static_water_level_m != null ? " m" : ""}
                        </strong>
                        <div className="assessment-metric__subtext mono-tabular">
                          Est. Pumping Level: ~
                          {Math.round((report.estimated_static_water_level_m || 30) * 1.35)} m bgl
                        </div>
                        <span className="assessment-metric__note">
                          Depth below surface. Recommend pump intake ~12–15 m below SWL.
                        </span>
                      </article>

                      {/* Metric 4: Estimated Sustained Yield */}
                      <article className="assessment-metric">
                        <div className="assessment-metric__head">
                          <span className="assessment-metric__label">PROJECTED SAFE YIELD</span>
                          <span className="assessment-metric__chip">Sustained</span>
                        </div>
                        <strong className="assessment-metric__value mono-tabular">
                          {report.spatial_context?.estimated_yield_m3_hr_range?.[0] ?? "—"}
                          {report.spatial_context?.estimated_yield_m3_hr_range?.[1] != null
                            ? `–${report.spatial_context.estimated_yield_m3_hr_range[1]}`
                            : ""}
                          {report.spatial_context?.estimated_yield_m3_hr_range ? " m³/h" : ""}
                        </strong>
                        {report.spatial_context?.estimated_yield_m3_hr_range && (
                          <div className="assessment-metric__subtext mono-tabular">
                            ≈{" "}
                            {Math.round(
                              (report.spatial_context.estimated_yield_m3_hr_range[0] * 1000) / 60
                            )}
                            –
                            {Math.round(
                              (report.spatial_context.estimated_yield_m3_hr_range[1] * 1000) / 60
                            )}{" "}
                            L/min
                          </div>
                        )}
                        <span className="assessment-metric__note">
                          Continuous abstraction rate for domestic clusters or irrigation
                        </span>
                      </article>
                    </div>

                    {/* Turnkey Investment Strip */}
                    <div className="assessment-cost">
                      <div className="assessment-cost__icon">
                        <Pickaxe size={22} />
                      </div>
                      <div className="assessment-cost__details">
                        <div className="assessment-cost__badge-row">
                          <span>ESTIMATED TURNKEY DRILLING &amp; EQUIPPING BUDGET</span>
                          <span className="assessment-cost__kes-tag">KENYAN SHILLINGS (KES)</span>
                        </div>
                        <strong className="mono-tabular">
                          {report.estimated_drilling_cost_kes
                            ? `KSh ${report.estimated_drilling_cost_kes[0].toLocaleString()} – ${report.estimated_drilling_cost_kes[1].toLocaleString()}`
                            : "Cost calculation in progress"}
                        </strong>
                        <div className="assessment-cost__breakdown-chips">
                          <span>Drilling &amp; Casing ~52%</span>
                          <span>Solar Pump &amp; Tank ~28%</span>
                          <span>WRA Permits &amp; Survey ~20%</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="assessment-cost__cta"
                        onClick={() => setReportTab("engineering")}
                      >
                        Calculate Solar Pump &amp; Budget <ArrowRight size={14} />
                      </button>
                    </div>
                  </section>
                ))}

                {(reportTab === "engineering" || reportTab === "all") && !isOpenWater && (
                  <SiteEngineeringCalculator report={report} intendedUse={intendedUse} />
                )}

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
                        <span className="ground-engineering__number mono-tabular">01</span>
                        <span className="ground-engineering__label">DOMINANT GROUND MATERIAL</span>
                        <h4>{report.soil_and_digging.dominant_soil_type || "Not available"}</h4>
                        <p>
                          {report.soil_and_digging.soil_drainage_and_workability ||
                            "No workability information available."}
                        </p>
                      </article>

                      <article className="ground-engineering__card">
                        <span className="ground-engineering__number mono-tabular">02</span>
                        <span className="ground-engineering__label">MANUAL EXCAVATION</span>
                        <h4>
                          {report.soil_and_digging.manual_digging_feasibility_label || "Not assessed"}
                        </h4>
                        <p>
                          {report.soil_and_digging.manual_digging_notes ||
                            "No excavation guidance available."}
                        </p>
                      </article>

                      <article className="ground-engineering__card">
                        <span className="ground-engineering__number mono-tabular">03</span>
                        <span className="ground-engineering__label">ROCK &amp; BOULDER HINDRANCE</span>
                        <h4>{report.soil_and_digging.rock_hindrance_risk || "Not assessed"}</h4>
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
                          report.soil_and_digging.recommended_drilling_methods.map((method, index) => (
                            <span key={`${method}-${index}`}>{method}</span>
                          ))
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
                      Preliminary ground-condition guidance. Confirm actual lithology, rock strength and excavation conditions through site investigation before selecting equipment.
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
                    <VesCurveChart
                      points={vesCurvePoints}
                      predictedCurve={report?.ves_inversion?.predicted_curve}
                    />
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
                        <strong className="mono-tabular">
                          {report.meteorology_rainfall.forecast_7d_rain_mm} /{" "}
                          {report.meteorology_rainfall.forecast_14d_rain_mm} mm
                        </strong>
                      </div>
                      <div style={styles.miniStat}>
                        <span>Wet Days / Peak</span>
                        <strong className="mono-tabular">
                          {report.meteorology_rainfall.wet_days_next_14d}d /{" "}
                          {report.meteorology_rainfall.max_daily_rain_mm} mm
                        </strong>
                      </div>
                      <div style={styles.miniStat}>
                        <span>~30d / ~90d Rain</span>
                        <strong className="mono-tabular">
                          {report.meteorology_rainfall.recent_30d_rain_mm} /{" "}
                          {report.meteorology_rainfall.seasonal_3m_rain_mm} mm
                        </strong>
                      </div>
                    </div>
                    <div style={{ marginTop: "6px", fontSize: "11px", color: "#0f172a" }}>
                      30d Rain vs ET0:{" "}
                      <strong className="mono-tabular">{report.meteorology_rainfall.recent_30d_rain_mm} mm</strong> vs{" "}
                      <strong className="mono-tabular">{report.meteorology_rainfall.recent_30d_et0_mm} mm</strong> (Net:{" "}
                      <strong className="mono-tabular">{report.meteorology_rainfall.net_water_balance_30d_mm} mm</strong>)
                    </div>
                    <p style={{ margin: "6px 0 0", fontSize: "11px", color: "#334155", lineHeight: 1.4 }}>
                      {report.meteorology_rainfall.meteorological_outlook}
                    </p>
                    <p style={{ margin: "6px 0 0", fontSize: "10.5px", color: "#64748b", lineHeight: 1.4 }}>
                      Source: {(report.meteorology_rainfall.sources || []).join(" · ") || "Not reported"}. Rainfall outlook is regional/modelled context, not a parcel measurement.
                    </p>
                  </div>
                )}

                {(reportTab === "subsurface" || reportTab === "all") && report.spatial_context && (
                  <div style={styles.spatialBox}>
                    <div style={{ fontWeight: 700, fontSize: "12px", marginBottom: "4px" }}>
                      Subsurface &amp; Data Basis
                    </div>
                    <div style={{ fontSize: "11.5px", color: "#334155", lineHeight: 1.55 }}>
                      <div>Depth Basis: {report.spatial_context.depth_estimation_method}</div>
                      {!isOpenWater && (
                        <div>
                          Recommended Screen / Intake:{" "}
                          <strong className="mono-tabular">
                            {report.spatial_context.recommended_screen_interval_m?.[0]}–
                            {report.spatial_context.recommended_screen_interval_m?.[1]} m
                          </strong>
                        </div>
                      )}
                      <div>
                        Slope: <strong className="mono-tabular">{report.spatial_context.slope_deg}°</strong>
                      </div>
                      <div>
                        Nearest Fault:{" "}
                        <strong className="mono-tabular">
                          {report.spatial_context.nearest_fault_m !== null
                            ? `${report.spatial_context.nearest_fault_m} m`
                            : "N/A"}
                        </strong>
                      </div>
                      <div>
                        Nearby Boreholes:{" "}
                        <strong className="mono-tabular">{report.spatial_context.neighbor_count}</strong> (Success:{" "}
                        <span className="mono-tabular">{report.spatial_context.neighbor_success_rate_pct}%</span>, Median Depth:{" "}
                        <span className="mono-tabular">{report.spatial_context.neighbor_median_depth_m} m</span>)
                      </div>
                      <div>Engine: {report.spatial_context.prediction_engine}</div>
                      <div>Sources: {report.spatial_context.data_sources_used?.join(" • ")}</div>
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
                {report.water_quality_alerts?.length > 0 && (
                  <div style={{ ...styles.alertBox, color: "#713f12" }}>
                    These are screening flags from available regional/reference data, not a test of this site’s water. Use an accredited laboratory for chemical and microbiological testing before drinking or irrigation.
                  </div>
                )}

                {(reportTab === "subsurface" || reportTab === "all") && report.ves_layers?.length > 0 && (
                  <VESProfile
                    layers={report.ves_layers}
                    inversion={report.ves_inversion}
                  />
                )}

                <section className="assessment-recommendation">
                  <div className="assessment-recommendation__icon">
                    <CheckCircle2 size={24} />
                  </div>
                  <div className="assessment-recommendation__content">
                    <div className="assessment-recommendation__eyebrow-row">
                      <span className="assessment-recommendation__eyebrow">
                        SITE ASSESSMENT · RECOMMENDED ACTION
                      </span>
                      <span className="assessment-recommendation__phase">Phase 1: Hydrogeological Siting</span>
                    </div>
                    <h3>Recommended Next Step</h3>
                    <p>{report.recommended_next_step}</p>
                    <div className="assessment-recommendation__actions">
                      <button
                        type="button"
                        className="assessment-rec-btn is-primary"
                        onClick={scrollToContractors}
                      >
                        <Pickaxe size={14} /> Request Quotes from Licensed Drillers
                      </button>
                      <button
                        type="button"
                        className="assessment-rec-btn"
                        onClick={() => setReportTab("engineering")}
                      >
                        <Sun size={14} /> Size Solar Pump System
                      </button>
                      <button
                        type="button"
                        className="assessment-rec-btn"
                        onClick={() => {
                          const exportBtn = document.querySelector(".assessment-hero__export button");
                          if (exportBtn) exportBtn.click();
                        }}
                      >
                        <FileText size={14} /> Export PDF Dossier
                      </button>
                    </div>
                    <span className="assessment-recommendation__note">
                      Review supporting geological and geophysical evidence before committing to drilling.
                    </span>
                  </div>
                </section>
              </div>
            )}

            {report && !isOpenWater && (
              <div id="contractor-marketplace-section">
                <ProviderDirectory
                  area={area}
                  onApply={handleProviderApply}
                  estimatedDepthM={estimatedDepthMid}
                  coords={coords}
                  siteReport={report}
                  accountUser={accountUser}
                  onRegisterCompany={() => openAccountDialog("signup", "provider")}
                />
              </div>
            )}
          </aside>

          {/* INTERACTIVE SATELLITE & SPATIAL OVERLAY MAP */}
          <main className="hydro-map-stage">
            {gmpQuotaExceeded && (
              <div className="gmp-quota-banner" role="alert">
                <AlertTriangle size={15} className="text-amber-400 shrink-0" />
                <span>
                  Google Maps Platform demo usage threshold reached. Seamlessly switched to Leaflet / Esri satellite imagery.
                </span>
              </div>
            )}

            {mapEngine === "google" && mapsApiKey && !gmpQuotaExceeded ? (
              <GoogleMapView
                apiKey={mapsApiKey}
                coords={coords}
                onSelectLocation={(next) => {
                  setCoords(next);
                  setPlaceLabel(`Pinned Site (${next.lat}, ${next.lng})`);
                }}
                placeLabel={placeLabel}
                showRadius={showRadius}
                showBoreholes={showBoreholes}
                showFaults={showFaults}
                spatialLayers={spatialLayers}
                isMobile={isMobile}
              />
            ) : (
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

                <MapController
                  coords={coords}
                  isMobile={isMobile}
                  activeView={activeView}
                  sidebarExpanded={sidebarExpanded}
                />
                <LocationSelector
                  onSelectLocation={(next) => {
                    setCoords(next);
                    setPlaceLabel(`Pinned Site (${next.lat}, ${next.lng})`);
                  }}
                />

                {/* Selected site marker & 500m radius */}
                <Marker position={[coords.lat, coords.lng]}>
                  <Popup>
                    <strong>{placeLabel}</strong>
                    <br />
                    <span className="mono-tabular">
                      {coords.lat}, {coords.lng}
                    </span>
                  </Popup>
                </Marker>

                {showRadius && (
                  <Circle
                    center={[coords.lat, coords.lng]}
                    radius={500}
                    pathOptions={{ color: "#38bdf8", weight: 2, fillOpacity: 0.14 }}
                  />
                )}

                {/* Reference Borehole Overlays */}
                {showBoreholes &&
                  spatialLayers.boreholes.map((bh) => (
                    <CircleMarker
                      key={`bh-${bh.id}`}
                      center={[bh.latitude, bh.longitude]}
                      radius={7}
                      pathOptions={{
                        color: bh.is_successful ? "#059669" : "#dc2626",
                        fillColor: bh.is_successful ? "#34d399" : "#f87171",
                        fillOpacity: 0.9,
                        weight: 2,
                      }}
                    >
                      <Popup>
                        <div style={{ minWidth: 185 }}>
                          <strong style={{ display: "block", fontSize: 13 }}>
                            {bh.site_code} · {bh.area_name}
                          </strong>
                          <div style={{ fontSize: 11.5, marginTop: 4, color: "#334155" }}>
                            Status:{" "}
                            <strong style={{ color: bh.is_successful ? "#059669" : "#dc2626" }}>
                              {bh.is_successful ? "Successful" : "Dry / Low Yield"}
                            </strong>
                            <br />
                            Depth: <span className="mono-tabular">{bh.total_depth_m} m</span> · Yield:{" "}
                            <span className="mono-tabular">{bh.yield_m3_hr} m³/hr</span>
                            {bh.high_fluoride && (
                              <div style={{ color: "#b45309", fontWeight: 700, marginTop: 3 }}>
                                High Fluoride Zone Alert
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setCoords({ lat: bh.latitude, lng: bh.longitude });
                              setPlaceLabel(`${bh.site_code} (${bh.area_name})`);
                            }}
                            style={{
                              marginTop: 8,
                              padding: "5px 9px",
                              borderRadius: 6,
                              border: "none",
                              background: "#0e7490",
                              color: "#fff",
                              fontSize: 11,
                              fontWeight: 700,
                            }}
                          >
                            Use Site Coordinate
                          </button>
                        </div>
                      </Popup>
                    </CircleMarker>
                  ))}

                {/* Fault Lineament Overlays */}
                {showFaults &&
                  spatialLayers.fault_lines.map((fl) =>
                    Array.isArray(fl.coordinates) && fl.coordinates.length >= 2 ? (
                      <Polyline
                        key={`fl-${fl.id}`}
                        positions={fl.coordinates}
                        pathOptions={{
                          color: "#f59e0b",
                          weight: 3,
                          dashArray: "7 5",
                          opacity: 0.9,
                        }}
                      >
                        <Popup>
                          <strong>Fault Lineament:</strong> {fl.name}
                        </Popup>
                      </Polyline>
                    ) : null
                  )}
              </MapContainer>
            )}

            {/* Map Layer Toggle HUD */}
            <div className="map-layer-hud" role="group" aria-label="Map overlay toggles">
              <div className="map-engine-switch">
                <button
                  type="button"
                  className={`map-layer-toggle ${mapEngine === "google" && !gmpQuotaExceeded ? "is-on" : ""}`}
                  onClick={() => setMapEngine("google")}
                  disabled={gmpQuotaExceeded}
                  title="Google Maps Platform high-resolution satellite imagery"
                >
                  <Satellite size={12} />
                  <span>Google HD</span>
                </button>
                <button
                  type="button"
                  className={`map-layer-toggle ${mapEngine === "leaflet" || gmpQuotaExceeded ? "is-on" : ""}`}
                  onClick={() => setMapEngine("leaflet")}
                  title="Leaflet Esri world imagery"
                >
                  <Layers size={12} />
                  <span>Leaflet</span>
                </button>
              </div>

              <button
                type="button"
                className={`map-layer-toggle ${showBoreholes ? "is-on" : ""}`}
                onClick={() => setShowBoreholes((v) => !v)}
              >
                Boreholes ({spatialLayers.boreholes.length})
              </button>
              <button
                type="button"
                className={`map-layer-toggle ${showFaults ? "is-on" : ""}`}
                onClick={() => setShowFaults((v) => !v)}
              >
                Fault Lines ({spatialLayers.fault_lines.length})
              </button>
              <button
                type="button"
                className={`map-layer-toggle ${showRadius ? "is-on" : ""}`}
                onClick={() => setShowRadius((v) => !v)}
              >
                500m Buffer
              </button>
            </div>

            <div className="map-workspace-overlay">
              <div className="map-workspace-overlay__top">
                <div className="map-workspace-overlay__indicator">
                  SITE SELECTION ACTIVE
                </div>
                <div className="map-workspace-overlay__mode">
                  <Layers size={14} />
                  Satellite &amp; Spatial Layers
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

              <p>Click anywhere on the map to pin a site or tap borehole/fault markers to inspect.</p>
            </div>
          </main>
        </div>
      ) : (
        <main className="hydro-page-stage">
          {activeView === "admin" ? (
            <AdminPortal
              accountUser={accountUser}
              onAccountChange={setAccountUser}
              onBackToSite={() => setActiveView("analysis")}
            />
          ) : activeView === "water-monitoring" ? (
            <WaterMonitoring
              user={accountUser}
              onSignIn={() => openAccountDialog("signin", "customer")}
              onBack={() => setActiveView("analysis")}
            />
          ) : activeView === "ai-dashboard" ? (
            <AiDashboard
              roles={AI_ROLES}
              selectedRole={advisorRole}
              onSelectRole={switchAdvisorRole}
              messages={advisorMessages}
              chatLoading={advisorChatLoading}
              engineLabel={advisorEngineLabel}
              onSendMessage={sendAdvisorMessage}
              onClearChat={clearAdvisorMessages}
              briefing={advisorBriefing}
              briefingLoading={advisorBriefingLoading}
              briefingError={advisorBriefingError}
              onRefreshBriefing={() => refreshAdvisorBriefing()}
              coords={coords}
              area={area}
              onSelectSite={(nextCoords, nextLabel) => {
                setCoords(nextCoords);
                if (nextLabel) setPlaceLabel(nextLabel);
              }}
              onOpenMapAnalysis={() => setActiveView("analysis")}
              onOpenMarketplace={(role) => openPortal(role || "customer")}
            />
          ) : activeView === "showcase" ? (
            <div className="hydro-showcase">
              {/* PLATFORM HERO */}
              <section className="hydro-showcase-hero">
                <div>
                  <span className="hydro-hero-banner__tag">
                    <Sparkles size={13} /> HydroAI Intelligence Platform
                  </span>
                  <h2>AI-Powered Groundwater Siting &amp; Borehole Engineering</h2>
                  <p>
                    Comprehensive hydrogeological exploration across Kenya. Combining 10m satellite terrain elevation,
                    prototype reference points (not independently verified or used for calibrated predictions), mapped fault context, 1D Schlumberger
                    VES resistivity inversion, 14-day rainfall recharge telemetry, solar pump sizing, and licensed drilling contractors.
                  </p>
                  <div className="hydro-showcase-actions">
                    <button
                      type="button"
                      className="hydro-cta-primary"
                      onClick={() => setActiveView("analysis")}
                    >
                      <Satellite size={16} /> Launch Site Siting Map
                    </button>
                    <button
                      type="button"
                      className="hydro-cta-secondary"
                      onClick={() => setActiveView("evidence")}
                    >
                      <Layers size={16} /> Explore Evidence Registry
                    </button>
                    <button
                      type="button"
                      className="hydro-cta-secondary"
                      onClick={() => openPortal("customer")}
                    >
                      <Pickaxe size={16} /> Find Licensed Drillers
                    </button>
                  <button
                    type="button"
                    className="hydro-cta-secondary"
                    onClick={startGuidedDemo}
                  >
                    <Play size={16} /> Watch Guided Demo
                  </button>
                  <a
                    className="hydro-cta-secondary"
                    href="/hydroai-guided-demo.mp4"
                    download="hydroai-guided-demo.mp4"
                    style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
                  >
                    <Video size={16} /> Download demo video
                  </a>
                  </div>
                </div>
                <div className="hydro-showcase-hero__media">
                  <img
                    src="/images/hero-aquifer-landscape.jpg"
                    alt="Aerial view of East African Rift Valley hydrogeological landscape"
                    referrerPolicy="no-referrer"
                  />
                </div>
              </section>

              {/* LIVE TELEMETRY & FIELD INVARIANTS RIBBON */}
              <div className="hydro-telemetry-ribbon" role="region" aria-label="Hydrogeological data telemetry">
                <div className="hydro-telemetry-item">
                  <div className="hydro-telemetry-icon">
                    <Layers size={20} />
                  </div>
                  <div>
                    <strong className="mono-tabular">{spatialLayers.boreholes.length || 42}+ Wells</strong>
                    <span>Calibrated reference borehole logs indexed</span>
                  </div>
                </div>

                <div className="hydro-telemetry-item">
                  <div className="hydro-telemetry-icon">
                    <Activity size={20} />
                  </div>
                  <div>
                    <strong className="mono-tabular">{spatialLayers.fault_lines.length || 12} Faults</strong>
                    <span>Rift Valley structural fracture lines mapped</span>
                  </div>
                </div>

                <div className="hydro-telemetry-item">
                  <div className="hydro-telemetry-icon">
                    <CloudRain size={20} />
                  </div>
                  <div>
                    <strong className="mono-tabular">14-Day Open-Meteo</strong>
                    <span>Rainfall &amp; evapotranspiration water balance</span>
                  </div>
                </div>

                <div className="hydro-telemetry-item">
                  <div className="hydro-telemetry-icon">
                    <Shield size={20} />
                  </div>
                  <div>
                    <strong>100% WRA &amp; NCA</strong>
                    <span>Water Act 2016 permitting &amp; driller network</span>
                  </div>
                </div>
              </div>

              {/* QUICK BASIN EXPLORATION LAUNCHER */}
              <section className="hydro-showcase-launcher">
                <div className="hydro-showcase-launcher__header">
                  <div>
                    <span className="hydro-showcase-card__eyebrow">INSTANT SITING LAUNCHER</span>
                    <h3>Explore Kenya Groundwater Basins</h3>
                    <p>
                      Select an exploration basin to immediately review an uncalibrated siting score and target depth range,
                      static water level, and local drilling recommendations.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="site-analysis-button"
                    style={{ width: "auto", padding: "10px 16px" }}
                    onClick={() => setActiveView("analysis")}
                  >
                    <div className="site-analysis-button__left">
                      <Satellite size={16} />
                      <span>Open Interactive Siting Map</span>
                    </div>
                  </button>
                </div>

                <div className="hydro-basin-grid">
                  {SITE_PRESETS.filter((p) => p.id !== "lake_vic").map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="hydro-basin-card"
                      onClick={() => handleLaunchBasin(preset)}
                      title={`Analyze groundwater at ${preset.label}`}
                    >
                      <div>
                        <div className="hydro-basin-card__top">
                          <strong>{preset.label}</strong>
                          <span className="hydro-basin-card__coords mono-tabular">
                            {preset.lat.toFixed(3)}°, {preset.lng.toFixed(3)}°
                          </span>
                        </div>
                        <p>
                          {preset.id === "nairobi"
                            ? "Tertiary volcanic phonolites & trachytes with deep fractured groundwater horizons."
                            : preset.id === "karen"
                              ? "Rift valley escarpment fracture zone with high fault-line recharge permeability."
                              : preset.id === "kitengela"
                                ? "Semi-arid Athi-Kapiti volcanic plains with moderate-to-deep aquifer targets."
                                : preset.id === "machakos"
                                  ? "Precambrian metamorphic basement complex with weathered regolith pockets."
                                  : "Quaternary Kano Plains alluvium with high static water levels near Lake Victoria."}
                        </p>
                      </div>
                      <span className="hydro-basin-card__action">
                        Analyze Basin <ArrowRight size={13} />
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {/* 4 CORE EXPLORATION CAPABILITIES CARDS */}
              <section className="hydro-showcase-grid">
                <article className="hydro-showcase-card">
                  <img
                    src="/images/geophysical-ves-field.jpg"
                    alt="Geophysical field team running a VES resistivity survey with GNSS"
                    referrerPolicy="no-referrer"
                  />
                  <div className="hydro-showcase-card__body">
                    <span className="hydro-showcase-card__eyebrow">GEOPHYSICS</span>
                    <h3>1D VES Resistivity &amp; Field Curve Fit</h3>
                    <p>
                      Upload field Terrameter CSV soundings (AB/2, MN/2, rho_a) or load the built-in
                      Schlumberger dataset to model 4 subsurface resistivity layers and RMS residual error.
                    </p>
                    <button
                      type="button"
                      className="apply-button"
                      onClick={() => {
                        handleLoadSampleVes();
                        setActiveView("analysis");
                      }}
                    >
                      Launch VES Analysis
                    </button>
                  </div>
                </article>

                <article className="hydro-showcase-card">
                  <img
                    src="/images/aquifer-cross-section.jpg"
                    alt="Subsurface geological cutaway showing confined and fractured aquifers"
                    referrerPolicy="no-referrer"
                  />
                  <div className="hydro-showcase-card__body">
                    <span className="hydro-showcase-card__eyebrow">HYDROGEOLOGY</span>
                    <h3>Subsurface Lithology &amp; Well Design</h3>
                    <p>
                      Inspect conceptual horizon strata, static water level projections, slotted screen
                      intervals, bentonite sanitary seal depth, and regional fluoride water-quality alerts.
                    </p>
                    <button type="button" className="apply-button" onClick={() => setActiveView("evidence")}>
                      Inspect Borehole Registry
                    </button>
                  </div>
                </article>

                <article className="hydro-showcase-card">
                  <img
                    src="/images/drilling-rig-operation.jpg"
                    alt="Truck mounted DTH borehole drilling rig operating on site"
                    referrerPolicy="no-referrer"
                  />
                  <div className="hydro-showcase-card__body">
                    <span className="hydro-showcase-card__eyebrow">CONTRACTORS</span>
                    <h3>Licensed Drilling Marketplace</h3>
                    <p>
                      Match target depth, rock hardness, and rig capabilities with WRA &amp; NCA registered
                      drilling companies and manage itemized quote requests and Water Act 2016 permits.
                    </p>
                    <button type="button" className="apply-button" onClick={() => openPortal("customer")}>
                      Open Customer Portal
                    </button>
                  </div>
                </article>

                <article className="hydro-showcase-card">
                  <img
                    src="/images/solar-borehole-pump.jpg"
                    alt="Solar powered borehole pumping station and elevated water tank"
                    referrerPolicy="no-referrer"
                  />
                  <div className="hydro-showcase-card__body">
                    <span className="hydro-showcase-card__eyebrow">ENGINEERING</span>
                    <h3>Solar Pump Sizing &amp; Turnkey Budgeting</h3>
                    <p>
                      Calculate Total Dynamic Head (TDH), submersible motor kW, solar array kWp, and full
                      itemized Kenyan Shilling turnkey CAPEX directly from each analyzed site report.
                    </p>
                    <button
                      type="button"
                      className="apply-button"
                      onClick={() => {
                        setActiveView("analysis");
                        setReportTab("engineering");
                      }}
                    >
                      Calculate Borehole Budget
                    </button>
                  </div>
                </article>
              </section>

              {/* INTEGRATED 4-STEP WORKFLOW */}
              <section className="hydro-workflow-section">
                <div>
                  <span className="hydro-showcase-card__eyebrow">STANDARDIZED METHODOLOGY</span>
                  <h3>How HydroAI Powers Groundwater Success</h3>
                  <p>From satellite reconnaissance to turnkey solar pumping and water quality certification.</p>
                </div>

                <div className="hydro-workflow-grid">
                  <div className="hydro-workflow-step">
                    <span className="hydro-workflow-num">01</span>
                    <h4>Satellite Siting &amp; Fault Mapping</h4>
                    <p>
                      Analyze digital elevation, hydrological flow accumulation, and proximity to mapped Rift Valley fault lines.
                    </p>
                  </div>

                  <div className="hydro-workflow-step">
                    <span className="hydro-workflow-num">02</span>
                    <h4>1D VES Geophysical Inversion</h4>
                    <p>
                      Correlate surface electrical resistivity soundings to estimate aquifer depth, thickness, and bedrock resistance.
                    </p>
                  </div>

                  <div className="hydro-workflow-step">
                    <span className="hydro-workflow-num">03</span>
                    <h4>Well Design &amp; Solar Sizing</h4>
                    <p>
                      Specify drilling diameter, screen intake intervals, submersible pump head (TDH), and solar panel wattage.
                    </p>
                  </div>

                  <div className="hydro-workflow-step">
                    <span className="hydro-workflow-num">04</span>
                    <h4>WRA Permitting &amp; Drilling Execution</h4>
                    <p>
                      Connect with licensed contractors, file Water Resources Authority permits, and monitor drilling execution.
                    </p>
                  </div>
                </div>
              </section>
            </div>
          ) : activeView === "evidence" ? (
            <EvidenceDashboard />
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
            />
          )}
        </main>
      )}

      {accountDialogMode && (
        <AccountDialog
          mode={accountDialogMode}
          defaultRole={accountTargetRole}
          onSuccess={handleAccountSuccess}
          onClose={() => {
            setAccountDialogMode(null);
            setPendingApplication(null);
          }}
        />
      )}

      {/* Unified Floating & Dockable HydroAI Advisor (synced with AI Dashboard) */}
      <GeminiAssistantDrawer
        roles={AI_ROLES}
        selectedRole={advisorRole}
        onSelectRole={switchAdvisorRole}
        messages={advisorMessages}
        isLoading={advisorChatLoading}
        engineLabel={advisorEngineLabel}
        onSendMessage={sendAdvisorMessage}
        onClearChat={clearAdvisorMessages}
        coords={coords}
        area={area}
        report={report}
        briefing={advisorBriefing}
        isOpen={isAssistantOpen && activeView !== "ai-dashboard"}
        onClose={() => setIsAssistantOpen(false)}
        onToggleOpen={() => setIsAssistantOpen((v) => !v)}
        onOpenDashboard={() => {
          setIsAssistantOpen(false);
          setActiveView("ai-dashboard");
        }}
        hiddenLauncher={activeView === "ai-dashboard"}
      />

    </div>
    </Suspense>
  );
}

const styles = {
  sectionTitle: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "12px",
    fontWeight: 700,
    marginBottom: "6px",
  },
  dualChartsRow: {
    display: "grid",
    gap: "10px",
    alignItems: "stretch",
  },
  chartPlaceholder: {
    padding: "12px",
    border: "1px dashed #cbd5e1",
    borderRadius: "10px",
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
  errorBox: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "10px 12px",
    backgroundColor: "#fee2e2",
    color: "#991b1b",
    borderRadius: "8px",
    fontSize: "12.5px",
    fontWeight: 600,
  },
  reportCard: {
    backgroundColor: "#fff",
    padding: "14px",
    borderRadius: "12px",
    border: "1px solid #cbd5e1",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  waterBodyBox: {
    border: "1px solid #bae6fd",
    padding: "10px 12px",
    borderRadius: "9px",
  },
  parcel1cm2Box: {
    backgroundColor: "#f0f9ff",
    border: "1px solid #7dd3fc",
    padding: "10px 12px",
    borderRadius: "9px",
  },
  weatherBox: {
    backgroundColor: "#f0f9ff",
    border: "1px solid #bae6fd",
    padding: "12px",
    borderRadius: "10px",
  },
  rainGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "8px",
    marginTop: "8px",
  },
  miniStat: {
    backgroundColor: "#ffffff",
    border: "1px solid #e0f2fe",
    borderRadius: "7px",
    padding: "7px 8px",
    fontSize: "10.5px",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  spatialBox: {
    backgroundColor: "#f8fafc",
    border: "1px solid #e2e8f0",
    padding: "12px",
    borderRadius: "10px",
  },
  alertBox: {
    backgroundColor: "#fffbeb",
    border: "1px solid #fde68a",
    padding: "10px 12px",
    borderRadius: "8px",
    fontSize: "12px",
  },
};