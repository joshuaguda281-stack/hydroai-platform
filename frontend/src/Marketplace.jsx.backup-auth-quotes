import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Droplets,
  FileCheck2,
  MapPin,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Wrench,
} from "lucide-react";
import "./marketplace.css";

const API_BASE_URL =
  import.meta.env.VITE_AUTH_API_URL ||
  (import.meta.env.VITE_API_URL
    ? new URL(import.meta.env.VITE_API_URL).origin
    : "http://localhost:8000");

const demoProviders = [
  {
    id: "ridgeway",
    name: "Ridgeway Water & Drilling",
    initials: "RW",
    areas: "Nairobi · Kiambu · Machakos · Kajiado",
    services: [
      "Borehole drilling",
      "Hydrogeological survey",
      "Pump installation",
      "Test pumping",
    ],
    rigs: "DTH Air Hammer & Mud Rotary (up to 350 m)",
    licenses: ["WRA Licensed Contractor", "NCA Registered"],
    price: 5900,
    rating: "4.9",
    reviews: 38,
    open: true,
    response: "Usually replies within 2 hours",
    color: "mint",
  },
  {
    id: "savanna",
    name: "Savanna Borehole Services",
    initials: "SB",
    areas: "Nairobi · Kajiado · Nakuru · Naivasha",
    services: [
      "Borehole drilling",
      "Hydrogeological survey",
      "WRA & NEMA permitting",
    ],
    rigs: "Truck-Mounted DTH & Percussion Rig (up to 300 m)",
    licenses: ["WRA Licensed Contractor", "NEMA Lead Expert Partner"],
    price: 5200,
    rating: "4.7",
    reviews: 26,
    open: false,
    response: "Next availability: Monday",
    color: "sand",
  },
  {
    id: "deepwell",
    name: "Deepwell Drillers Co.",
    initials: "DW",
    areas: "Kiambu · Nairobi · Murang'a · Nyeri",
    services: [
      "Borehole drilling",
      "Casing & development",
      "Pump installation",
      "Test pumping",
    ],
    rigs: "Dual-Rotary & High-Pressure DTH (up to 400 m)",
    licenses: ["WRA Licensed Contractor", "NCA Registered"],
    price: 6500,
    rating: "4.8",
    reviews: 51,
    open: true,
    response: "Usually replies within 1 hour",
    color: "blue",
  },
];

const initialProviderServices = [
  {
    name: "Borehole drilling",
    detail: "DTH & mud-rotary drilling with steel/uPVC casing",
    price: "From KSh 5,900 / m",
  },
  {
    name: "Hydrogeological survey",
    detail: "1D VES resistivity survey & WRA-compliant report",
    price: "KSh 50,000 – 65,000",
  },
  {
    name: "Pump installation",
    detail: "Solar and electric submersible pumps with control panel",
    price: "Request a quote",
  },
  {
    name: "Test pumping",
    detail: "24–72 hr step & constant-rate yield test + water lab analysis",
    price: "From KSh 22,000",
  },
];

const defaultPermitChecklist = [
  {
    id: "hydro_survey",
    label: "1. Hydrogeological & Geophysical Survey Report (Licensed Geologist)",
    status: "Pending",
  },
  {
    id: "wra_auth",
    label: "2. WRA Authorization to Construct Works (Water Act 2016)",
    status: "Pending",
  },
  {
    id: "nema_eia",
    label: "3. NEMA Environmental Impact Assessment / Project Report License",
    status: "Pending",
  },
  {
    id: "county_noc",
    label: "4. County Water Office & Local WSP No-Objection",
    status: "Pending",
  },
];

function priceLabel(amount) {
  return `KSh ${Number(amount || 0).toLocaleString("en-KE")} / m`;
}

function normalizeQuoteRecord(item) {
  return {
    id: item.id,
    area: item.area_label || item.area || "Selected site",
    status: item.status || "New",
    createdAt: item.created_at || null,
    provider: {
      id: item.provider_id,
      name: item.provider_name,
      price: item.rate_per_m_kes,
      requestDetails: {
        targetDepthM: item.target_depth_m,
        waterUse: item.water_use,
        includePermits: item.include_permits,
        estimatedDrillingKes: item.estimated_drilling_kes,
        quotedTotalKes: item.quoted_total_kes,
        notes: item.site_notes || "",
        drillerNotes: item.driller_notes || "",
        latitude: item.latitude,
        longitude: item.longitude,
        parcelId: item.parcel_id || null,
      },
    },
  };
}

export async function fetchQuoteRequests(baseUrl = API_BASE_URL) {
  const response = await fetch(`${baseUrl}/quotes`, {
    method: "GET",
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.detail || `Failed to load quotes (HTTP ${response.status}).`);
  }
  return Array.isArray(data) ? data.map(normalizeQuoteRecord) : [];
}

export async function submitQuoteRequestToApi(payload, baseUrl = API_BASE_URL) {
  const response = await fetch(`${baseUrl}/quotes`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.detail || `Failed to submit quote (HTTP ${response.status}).`);
  }
  return normalizeQuoteRecord(data);
}

export async function updateQuoteStatusOnApi(
  quoteId,
  statusValue,
  extra = {},
  baseUrl = API_BASE_URL
) {
  const response = await fetch(`${baseUrl}/quotes/${quoteId}/status`, {
    method: "PATCH",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      status: statusValue,
      ...extra,
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.detail || `Failed to update quote status (HTTP ${response.status}).`);
  }
  return normalizeQuoteRecord(data);
}

export function ProviderDirectory({
  area,
  onApply,
  estimatedDepthM = 120,
  coords = { lat: -1.2921, lng: 36.8219 },
  siteReport = null,
  apiBaseUrl = API_BASE_URL,
}) {
  const [availability, setAvailability] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [sortBy, setSortBy] = useState("recommended");
  const [query, setQuery] = useState("");
  const [quoteTarget, setQuoteTarget] = useState(null);
  const [targetDepth, setTargetDepth] = useState(estimatedDepthM || 120);
  const [waterUse, setWaterUse] = useState("Domestic");
  const [includePermits, setIncludePermits] = useState(true);
  const [siteNotes, setSiteNotes] = useState("");
  const [submittingQuote, setSubmittingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState("");

  const providers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = demoProviders.filter((provider) => {
      const matchesOpen =
        availability === "all" || (availability === "open" && provider.open);
      const matchesService =
        serviceFilter === "all" ||
        provider.services.some((s) =>
          s.toLowerCase().includes(serviceFilter.toLowerCase())
        );
      const matchesQuery =
        !q ||
        provider.name.toLowerCase().includes(q) ||
        provider.areas.toLowerCase().includes(q) ||
        provider.services.some((s) => s.toLowerCase().includes(q));
      return matchesOpen && matchesService && matchesQuery;
    });

    return [...matches].sort((a, b) => {
      if (sortBy === "price") return a.price - b.price;
      if (sortBy === "rating") return Number(b.rating) - Number(a.rating);
      return Number(b.open) - Number(a.open) || Number(b.rating) - Number(a.rating);
    });
  }, [availability, serviceFilter, sortBy, query]);

  const openQuoteModal = (provider) => {
    setQuoteTarget(provider);
    setTargetDepth(estimatedDepthM || 120);
    setSiteNotes("");
    setQuoteError("");
  };

  const submitQuoteModal = async (event) => {
    event.preventDefault();
    if (!quoteTarget) return;
    setSubmittingQuote(true);
    setQuoteError("");

    const depthInt = Math.max(15, Number(targetDepth) || 120);
    const estCost = depthInt * quoteTarget.price;
    const apiPayload = {
      provider_id: quoteTarget.id,
      provider_name: quoteTarget.name,
      area_label: area,
      latitude: Number(coords?.lat ?? -1.2921),
      longitude: Number(coords?.lng ?? 36.8219),
      parcel_id: siteReport?.parcel_1cm2?.parcel_id || null,
      target_depth_m: depthInt,
      water_use: waterUse,
      include_permits: includePermits,
      rate_per_m_kes: quoteTarget.price,
      site_notes: siteNotes.trim() || null,
      site_snapshot: siteReport
        ? {
            water_body: siteReport.water_body || null,
            parcel_1cm2: siteReport.parcel_1cm2 || null,
            soil_and_digging: siteReport.soil_and_digging || null,
            meteorology_rainfall: siteReport.meteorology_rainfall || null,
          }
        : {},
    };

    try {
      const savedQuote = await submitQuoteRequestToApi(apiPayload, apiBaseUrl);
      onApply(savedQuote.provider, savedQuote);
      setQuoteTarget(null);
    } catch (err) {
      if (err instanceof Error && err.message.includes("401")) {
        onApply(
          {
            ...quoteTarget,
            requestDetails: {
              targetDepthM: depthInt,
              waterUse,
              includePermits,
              estimatedDrillingKes: estCost,
              notes: siteNotes.trim(),
            },
          },
          null,
          apiPayload
        );
        setQuoteTarget(null);
      } else {
        setQuoteError(
          err instanceof Error ? err.message : "Could not submit quote request."
        );
      }
    } finally {
      setSubmittingQuote(false);
    }
  };

  return (
    <section className="marketplace-section" aria-labelledby="driller-list-title">
      <div className="marketplace-heading">
        <div>
          <span className="eyebrow">DRILLING COMPANIES</span>
          <h2 id="driller-list-title">Find a driller for your site</h2>
          <p className="marketplace-subtitle">
            Compare WRA-licensed drillers near {area}. Request itemized drilling, casing, and survey quotes.
          </p>
        </div>
        <span className="demo-pill">DEMO LISTINGS</span>
      </div>

      <div className="listing-controls" style={{ flexWrap: "wrap", gap: "8px" }}>
        <label className="listing-select" style={{ flex: "1 1 180px" }}>
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search driller, county, or rig..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            style={{
              border: "none",
              background: "transparent",
              outline: "none",
              width: "100%",
              fontSize: "12px",
            }}
          />
        </label>

        <label className="listing-select">
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span className="sr-only">Availability</span>
          <select
            value={availability}
            onChange={(event) => setAvailability(event.target.value)}
          >
            <option value="all">All providers</option>
            <option value="open">Available now</option>
          </select>
        </label>

        <label className="listing-select">
          <span className="sr-only">Service type</span>
          <select
            value={serviceFilter}
            onChange={(event) => setServiceFilter(event.target.value)}
          >
            <option value="all">All services</option>
            <option value="drilling">Borehole drilling</option>
            <option value="survey">Hydrogeological survey</option>
            <option value="pump">Pump installation</option>
            <option value="test">Test pumping</option>
          </select>
        </label>

        <label className="listing-select">
          <span className="sr-only">Sort providers</span>
          <select
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value)}
          >
            <option value="recommended">Recommended</option>
            <option value="price">Lowest rate / m</option>
            <option value="rating">Top rated</option>
          </select>
        </label>
      </div>

      <div className="provider-list">
        {providers.map((provider) => (
          <article className="provider-card" key={provider.id}>
            <div className={`provider-avatar ${provider.color}`}>
              {provider.initials}
            </div>
            <div className="provider-main">
              <div className="provider-title-row">
                <h3>{provider.name}</h3>
                <BadgeCheck
                  size={17}
                  className="verified-icon"
                  aria-label="Demo verified listing"
                />
              </div>
              <div className="provider-location">
                <MapPin size={13} aria-hidden="true" />
                <span>{provider.areas}</span>
              </div>
              <div
                style={{
                  fontSize: "11px",
                  color: "#475569",
                  marginTop: "3px",
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <Wrench size={12} />
                <span>{provider.rigs}</span>
              </div>
              <div className="provider-tags">
                {provider.services.map((service) => (
                  <span key={service}>{service}</span>
                ))}
                {provider.licenses.map((lic) => (
                  <span
                    key={lic}
                    style={{
                      backgroundColor: "#ecfdf5",
                      color: "#065f46",
                      border: "1px solid #a7f3d0",
                    }}
                  >
                    {lic}
                  </span>
                ))}
              </div>
              <div className="provider-meta">
                <span
                  className={
                    provider.open ? "availability open" : "availability closed"
                  }
                >
                  <span className="availability-dot" />
                  {provider.open ? "Taking bookings" : "Currently closed"}
                </span>
                <span className="provider-response">
                  <Clock3 size={13} /> {provider.response}
                </span>
              </div>
            </div>
            <div className="provider-action">
              <span className="provider-price">{priceLabel(provider.price)}</span>
              <span className="provider-rating">
                ★ {provider.rating} <small>({provider.reviews})</small>
              </span>
              <button
                type="button"
                className="apply-button"
                onClick={() => openQuoteModal(provider)}
              >
                Request a quote
              </button>
            </div>
          </article>
        ))}
        {providers.length === 0 && (
          <p className="empty-list">
            No available demo providers match this filter.
          </p>
        )}
      </div>

      {quoteTarget && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submittingQuote) {
              setQuoteTarget(null);
            }
          }}
        >
          <section
            className="demo-dialog account-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quote-dialog-title"
          >
            <div className="dialog-mark">
              <FileCheck2 size={22} />
            </div>
            <span className="eyebrow">ITEMIZED QUOTE REQUEST</span>
            <h2 id="quote-dialog-title">{quoteTarget.name}</h2>
            <p>
              Site area: <strong>{area}</strong> • Base rate:{" "}
              <strong>{priceLabel(quoteTarget.price)}</strong>
            </p>
            <form className="account-form" onSubmit={submitQuoteModal}>
              <label>
                Target borehole depth (meters)
                <input
                  type="number"
                  min={15}
                  max={500}
                  value={targetDepth}
                  onChange={(e) => setTargetDepth(e.target.value)}
                  required
                />
              </label>
              <label>
                Intended water use
                <select
                  value={waterUse}
                  onChange={(e) => setWaterUse(e.target.value)}
                >
                  <option value="Domestic">Domestic / Household</option>
                  <option value="Irrigation">Agricultural Irrigation</option>
                  <option value="Commercial">Commercial / Institutional</option>
                </select>
              </label>
              <label
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: "8px",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={includePermits}
                  onChange={(e) => setIncludePermits(e.target.checked)}
                />
                <span>Include Hydrogeological Survey &amp; WRA/NEMA permit support</span>
              </label>
              <label>
                Site access / terrain notes (optional)
                <input
                  type="text"
                  placeholder="e.g., Steep access road, 3-phase power nearby..."
                  value={siteNotes}
                  onChange={(e) => setSiteNotes(e.target.value)}
                />
              </label>
              <div
                style={{
                  backgroundColor: "#f0f9ff",
                  border: "1px solid #bae6fd",
                  borderRadius: "6px",
                  padding: "8px",
                  fontSize: "12px",
                  color: "#0c4a6e",
                }}
              >
                Indicative drilling estimate ({targetDepth || 0} m):{" "}
                <strong>
                  KSh{" "}
                  {(
                    (Number(targetDepth) || 0) * quoteTarget.price
                  ).toLocaleString("en-KE")}
                </strong>{" "}
                (excludes pump &amp; statutory fees)
              </div>
              {quoteError && (
                <p className="account-error" role="alert">
                  {quoteError}
                </p>
              )}
              <button
                type="submit"
                className="apply-button dialog-action"
                disabled={submittingQuote}
              >
                {submittingQuote ? "Sending request..." : "Send quote request"}
              </button>
            </form>
            <button
              type="button"
              className="text-button dialog-cancel"
              onClick={() => setQuoteTarget(null)}
              disabled={submittingQuote}
            >
              Cancel
            </button>
          </section>
        </div>
      )}

      <p className="demo-disclaimer">
        <ShieldAlert size={14} />
        Demo directory only. These fictional sample listings are not real drilling companies.
      </p>
    </section>
  );
}

export function MarketplaceWorkspace({
  view,
  onViewChange,
  onSignOut,
  applications,
  onApplicationsLoaded,
  onApplicationStatusChange,
  area,
  user,
  apiBaseUrl = API_BASE_URL,
}) {
  const isProvider = view === "provider";
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [quotesError, setQuotesError] = useState("");

  const loadQuotes = useCallback(async () => {
    if (!user) return;
    setLoadingQuotes(true);
    setQuotesError("");
    try {
      const items = await fetchQuoteRequests(apiBaseUrl);
      if (typeof onApplicationsLoaded === "function") {
        onApplicationsLoaded(items);
      }
    } catch (err) {
      setQuotesError(
        err instanceof Error ? err.message : "Could not load quote requests from /quotes."
      );
    } finally {
      setLoadingQuotes(false);
    }
  }, [apiBaseUrl, onApplicationsLoaded, user]);

  useEffect(() => {
    loadQuotes();
  }, [loadQuotes, view]);

  const handleStatusUpdate = async (applicationId, nextStatus) => {
    setQuotesError("");
    try {
      const updated = await updateQuoteStatusOnApi(
        applicationId,
        nextStatus,
        {},
        apiBaseUrl
      );
      if (typeof onApplicationStatusChange === "function") {
        onApplicationStatusChange(applicationId, updated.status, updated);
      }
    } catch (err) {
      setQuotesError(
        err instanceof Error ? err.message : "Failed to update quote status."
      );
    }
  };

  return (
    <section className="workspace">
      <div className="workspace-topline">
        <button
          type="button"
          className="back-link"
          onClick={() => onViewChange("analysis")}
        >
          <ArrowLeft size={16} /> Back to site analysis
        </button>
        <span className="demo-pill">SIGNED-IN ACCOUNT</span>
      </div>

      <div className="workspace-heading">
        <div>
          <span className="eyebrow">
            {isProvider ? "DRILLER PORTAL" : "CUSTOMER PORTAL"}
          </span>
          <h2>
            {isProvider ? "Your drilling business" : "Your drilling requests"}
          </h2>
          <p className="marketplace-subtitle">
            {isProvider
              ? "Manage your rig availability, per-meter rates, and incoming borehole leads."
              : "Compare local drillers, track quotes, and manage your WRA/NEMA permit checklist."}
          </p>
        </div>
        <button type="button" className="text-button" onClick={onSignOut}>
          Sign out
        </button>
      </div>

      {quotesError && (
        <div className="demo-notice" role="alert">
          <ShieldAlert size={17} />
          <span>{quotesError}</span>
        </div>
      )}

      {loadingQuotes && (
        <p className="marketplace-subtitle">Loading saved quote requests...</p>
      )}

      {isProvider ? (
        <ProviderDashboard
          applications={applications}
          onApplicationStatusChange={handleStatusUpdate}
          user={user}
        />
      ) : (
        <CustomerDashboard
          applications={applications}
          onViewChange={onViewChange}
          area={area}
        />
      )}
    </section>
  );
}

function CustomerDashboard({ applications, onViewChange, area }) {
  const [permits, setPermits] = useState(defaultPermitChecklist);

  const togglePermitStatus = (permitId) => {
    setPermits((prev) =>
      prev.map((item) =>
        item.id === permitId
          ? {
              ...item,
              status: item.status === "Completed" ? "Pending" : "Completed",
            }
          : item
      )
    );
  };

  const completedPermits = permits.filter((p) => p.status === "Completed").length;

  return (
    <>
      <div className="dashboard-stats">
        <div>
          <span>Requests sent</span>
          <strong>{applications.length}</strong>
        </div>
        <div>
          <span>Area</span>
          <strong className="stat-area">{area}</strong>
        </div>
        <div>
          <span>Permits ready</span>
          <strong className="stat-area">
            {completedPermits} / {permits.length}
          </strong>
        </div>
      </div>

      <div className="dashboard-panel">
        <div className="panel-title-row">
          <div>
            <span className="eyebrow">YOUR ACTIVITY</span>
            <h3>Quote requests</h3>
          </div>
          <button
            type="button"
            className="outline-button"
            onClick={() => onViewChange("analysis")}
          >
            Find a driller
          </button>
        </div>
        {applications.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <Droplets size={21} />
            </div>
            <h4>No requests yet</h4>
            <p>
              Run a site analysis, compare available drillers, then request an itemized quote for your coordinate.
            </p>
            <button
              type="button"
              className="apply-button"
              onClick={() => onViewChange("analysis")}
            >
              Explore drillers
            </button>
          </div>
        ) : (
          <div className="application-list">
            {applications.map((application) => {
              const details = application.provider.requestDetails;
              return (
                <div className="application-row" key={application.id}>
                  <div className="application-icon">
                    <Building2 size={17} />
                  </div>
                  <div className="application-copy">
                    <strong>{application.provider.name}</strong>
                    <span>
                      {application.area} • Rate: {priceLabel(application.provider.price)}
                      {details
                        ? ` • ${details.targetDepthM} m (${details.waterUse}) • Est. KSh ${Number(
                            details.estimatedDrillingKes || 0
                          ).toLocaleString("en-KE")}`
                        : ""}
                    </span>
                    {details?.notes && (
                      <small style={{ display: "block", color: "#64748b" }}>
                        Note: {details.notes}
                      </small>
                    )}
                  </div>
                  <span className="request-status">
                    {application.status || "New"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="dashboard-panel">
        <div className="panel-title-row">
          <div>
            <span className="eyebrow">KENYA STATUTORY COMPLIANCE</span>
            <h3>Borehole permitting checklist</h3>
          </div>
          <span className="demo-pill">WATER ACT 2016</span>
        </div>
        <div className="service-list">
          {permits.map((item) => {
            const done = item.status === "Completed";
            return (
              <div
                className="service-row"
                key={item.id}
                onClick={() => togglePermitStatus(item.id)}
                style={{ cursor: "pointer" }}
              >
                <div className="service-check">
                  {done ? (
                    <ShieldCheck size={16} color="#059669" />
                  ) : (
                    <ClipboardCheck size={16} color="#64748b" />
                  )}
                </div>
                <div className="service-copy">
                  <strong
                    style={{
                      textDecoration: done ? "line-through" : "none",
                      color: done ? "#64748b" : undefined,
                    }}
                  >
                    {item.label}
                  </strong>
                  <span>Click to toggle status before mobilizing a rig</span>
                </div>
                <span className="service-price">{item.status}</span>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function ProviderDashboard({ applications, onApplicationStatusChange, user }) {
  const [takingBookings, setTakingBookings] = useState(true);
  const [services, setServices] = useState(initialProviderServices);
  const [newServiceName, setNewServiceName] = useState("");
  const [newServiceDetail, setNewServiceDetail] = useState("");
  const [newServicePrice, setNewServicePrice] = useState("");

  const handleAddService = (event) => {
    event.preventDefault();
    if (!newServiceName.trim()) return;
    setServices((prev) => [
      ...prev,
      {
        name: newServiceName.trim(),
        detail: newServiceDetail.trim() || "Custom borehole & water service",
        price: newServicePrice.trim() || "Request a quote",
      },
    ]);
    setNewServiceName("");
    setNewServiceDetail("");
    setNewServicePrice("");
  };

  const removeService = (name) => {
    setServices((prev) => prev.filter((s) => s.name !== name));
  };

  return (
    <>
      <div className="provider-profile-card">
        <div className="provider-profile-avatar">
          {(user.name || "RW").slice(0, 2).toUpperCase()}
        </div>
        <div className="profile-copy">
          <span className="eyebrow">WRA / NCA DRILLER PROFILE</span>
          <h3>{user.name}</h3>
          <span>
            <MapPin size={13} /> Service zones: Nairobi · Kiambu · Machakos · Kajiado
          </span>
        </div>
        <button
          type="button"
          onClick={() => setTakingBookings((v) => !v)}
          className={takingBookings ? "availability open" : "availability closed"}
          style={{ border: "none", cursor: "pointer" }}
        >
          <span className="availability-dot" />
          {takingBookings ? "Taking bookings" : "Paused"}
        </button>
      </div>

      <div className="dashboard-stats">
        <div>
          <span>Services listed</span>
          <strong>{services.length}</strong>
        </div>
        <div>
          <span>New requests</span>
          <strong>{applications.length}</strong>
        </div>
        <div>
          <span>Profile rating</span>
          <strong>4.9 ★</strong>
        </div>
      </div>

      <div className="dashboard-panel">
        <div className="panel-title-row">
          <div>
            <span className="eyebrow">YOUR OFFERINGS</span>
            <h3>Services &amp; pricing</h3>
          </div>
          <span className="demo-pill">EDITABLE</span>
        </div>
        <div className="service-list">
          {services.map((service) => (
            <div className="service-row" key={service.name}>
              <div className="service-check">
                <CheckCircle2 size={16} />
              </div>
              <div className="service-copy">
                <strong>{service.name}</strong>
                <span>{service.detail}</span>
              </div>
              <span className="service-price">{service.price}</span>
              <button
                type="button"
                className="text-button"
                aria-label={`Remove ${service.name}`}
                onClick={() => removeService(service.name)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleAddService}
          style={{
            display: "grid",
            gridTemplateColumns: "1.2fr 1.5fr 1fr auto",
            gap: "6px",
            marginTop: "10px",
          }}
        >
          <input
            type="text"
            placeholder="Service name"
            value={newServiceName}
            onChange={(e) => setNewServiceName(e.target.value)}
            style={{
              padding: "6px 8px",
              borderRadius: "5px",
              border: "1px solid #cbd5e1",
              fontSize: "12px",
            }}
          />
          <input
            type="text"
            placeholder="Description / rig spec"
            value={newServiceDetail}
            onChange={(e) => setNewServiceDetail(e.target.value)}
            style={{
              padding: "6px 8px",
              borderRadius: "5px",
              border: "1px solid #cbd5e1",
              fontSize: "12px",
            }}
          />
          <input
            type="text"
            placeholder="Rate (e.g. KSh 6,200 / m)"
            value={newServicePrice}
            onChange={(e) => setNewServicePrice(e.target.value)}
            style={{
              padding: "6px 8px",
              borderRadius: "5px",
              border: "1px solid #cbd5e1",
              fontSize: "12px",
            }}
          />
          <button
            type="submit"
            className="outline-button"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
            }}
          >
            <Plus size={14} /> Add
          </button>
        </form>
      </div>

      <div className="dashboard-panel">
        <div className="panel-title-row">
          <div>
            <span className="eyebrow">CUSTOMER LEADS</span>
            <h3>Incoming quote requests</h3>
          </div>
          <span className="request-count">{applications.length}</span>
        </div>
        {applications.length === 0 ? (
          <div className="empty-state compact">
            <h4>No customer requests yet</h4>
            <p>
              New requests will appear here when customers request a quote from the site analysis directory.
            </p>
          </div>
        ) : (
          <div className="application-list">
            {applications.map((application) => {
              const details = application.provider.requestDetails;
              return (
                <div className="application-row" key={application.id}>
                  <div className="application-icon">
                    <Droplets size={17} />
                  </div>
                  <div className="application-copy">
                    <strong>New borehole quote request</strong>
                    <span>
                      {application.area} · {application.provider.name}
                      {details
                        ? ` · ${details.targetDepthM} m (${details.waterUse}) · Est. KSh ${Number(
                            details.estimatedDrillingKes || 0
                          ).toLocaleString("en-KE")}`
                        : ""}
                    </span>
                    {details?.notes && (
                      <small style={{ display: "block", color: "#64748b" }}>
                        Site note: {details.notes}
                      </small>
                    )}
                  </div>
                  <select
                    aria-label={`Update status for request from ${application.provider.name}`}
                    value={application.status}
                    onChange={(event) =>
                      onApplicationStatusChange(application.id, event.target.value)
                    }
                  >
                    <option value="New">New</option>
                    <option value="Contacted">Contacted</option>
                    <option value="Site Visited">Site Visited</option>
                    <option value="Quoted">Quoted</option>
                    <option value="Declined">Declined</option>
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

export function AccountDialog({
  mode,
  defaultRole,
  apiBaseUrl,
  onSuccess,
  onClose,
}) {
  const [formMode, setFormMode] = useState(mode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState(defaultRole);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    const body =
      formMode === "signup"
        ? { name, email, password, role }
        : { email, password };

    try {
      const response = await fetch(`${apiBaseUrl}/auth/${formMode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.detail || "Account request failed.");
      }
      setPassword("");
      onSuccess(result.user);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not connect to the account service."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const changeMode = (nextMode) => {
    setFormMode(nextMode);
    setError("");
  };

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <section
        className="demo-dialog account-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-dialog-title"
      >
        <div className="dialog-mark">
          <Droplets size={22} />
        </div>
        <span className="eyebrow">HYDROAI ACCOUNT</span>
        <h2 id="account-dialog-title">
          {formMode === "signup" ? "Create your account" : "Welcome back"}
        </h2>
        <p>
          {formMode === "signup"
            ? "Sign up to request drilling quotes or manage your drilling services."
            : "Sign in to continue to your customer or driller dashboard."}
        </p>
        <form className="account-form" onSubmit={handleSubmit}>
          {formMode === "signup" && (
            <>
              <label>
                {role === "provider" ? "Company or contact name" : "Full name"}
                <input
                  autoComplete="name"
                  maxLength={100}
                  onChange={(event) => setName(event.target.value)}
                  required
                  value={name}
                />
              </label>
              <label>
                Account type
                <select
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                >
                  <option value="customer">Customer</option>
                  <option value="provider">Drilling company</option>
                </select>
              </label>
            </>
          )}
          <label>
            Email address
            <input
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label>
            Password
            <input
              autoComplete={
                formMode === "signup" ? "new-password" : "current-password"
              }
              minLength={formMode === "signup" ? 12 : 1}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
            {formMode === "signup" && (
              <span className="password-help">Use at least 12 characters.</span>
            )}
          </label>
          {error && (
            <p className="account-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="apply-button dialog-action"
            disabled={submitting}
          >
            {submitting
              ? "Please wait..."
              : formMode === "signup"
              ? "Create account"
              : "Sign in"}
          </button>
        </form>
        <p className="account-switch">
          {formMode === "signup"
            ? "Already have an account?"
            : "New to HydroAI?"}
          <button
            type="button"
            onClick={() =>
              changeMode(formMode === "signup" ? "signin" : "signup")
            }
          >
            {formMode === "signup" ? "Sign in" : "Sign up"}
          </button>
        </p>
        <button
          type="button"
          className="text-button dialog-cancel"
          onClick={onClose}
          disabled={submitting}
        >
          Cancel
        </button>
      </section>
    </div>
  );
}