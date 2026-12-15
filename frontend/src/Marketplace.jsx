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
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import "./marketplace.css";
import {
  createMyProviderProfile,
  createQuoteRequestInFirestore,
  fetchMyProviderProfile,
  fetchUserQuotesFromFirestore,
  signInWithEmailPassword,
  signInWithGoogleRole,
  signUpWithEmailAccount,
  updateQuoteStatusInFirestore,
} from "./platformData.js";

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

export async function fetchQuoteRequests(user) {
  if (!user?.uid) return [];
  const data = await fetchUserQuotesFromFirestore(user);
  return Array.isArray(data) ? data.map(normalizeQuoteRecord) : [];
}

export async function submitQuoteRequestToApi(payload, user) {
  const created = await createQuoteRequestInFirestore(user, payload);
  return normalizeQuoteRecord(created);
}

export async function updateQuoteStatusOnApi(quoteId, statusValue, extra = {}) {
  const updated = await updateQuoteStatusInFirestore(quoteId, statusValue, extra);
  return normalizeQuoteRecord(updated);
}

export function ProviderDirectory({
  area,
  onApply,
  estimatedDepthM = 120,
  coords = { lat: -1.2921, lng: 36.8219 },
  siteReport = null,
  accountUser = null,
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

    if (!accountUser?.uid || accountUser.role !== "customer") {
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
      setSubmittingQuote(false);
      return;
    }

    try {
      const savedQuote = await submitQuoteRequestToApi(apiPayload, accountUser);
      onApply(savedQuote.provider, savedQuote);
      setQuoteTarget(null);
    } catch (err) {
      setQuoteError(
        err instanceof Error ? err.message : "Could not submit quote request."
      );
    } finally {
      setSubmittingQuote(false);
    }
  };

  return (
    <section className="marketplace-section" aria-labelledby="driller-list-title">
      <div className="provider-hero-banner">
        <img
          src="/images/drilling-rig-operation.jpg"
          alt="Rotary and DTH borehole drilling rig operating in Kenya"
          referrerPolicy="no-referrer"
        />
        <div className="provider-hero-banner__overlay">
          <span>WRA &amp; NCA LICENSED NETWORK</span>
          <strong>Find a Qualified Drilling Contractor</strong>
          <small>
            Est. site target depth: <span className="mono-tabular">{estimatedDepthM} m</span> · Compare per-metre drilling, casing, and survey quotes.
          </small>
        </div>
      </div>

      <div className="marketplace-heading">
        <div>
          <span className="eyebrow">DRILLING COMPANIES</span>
          <h2 id="driller-list-title">Contractors near {area}</h2>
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
              <span className="provider-price mono-tabular">{priceLabel(provider.price)}</span>
              <span className="provider-rating mono-tabular">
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
}) {
  const isProvider = view === "provider";
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [quotesError, setQuotesError] = useState("");

  const loadQuotes = useCallback(async () => {
    if (!user?.uid) return;
    setLoadingQuotes(true);
    setQuotesError("");
    try {
      const items = await fetchQuoteRequests(user);
      if (typeof onApplicationsLoaded === "function") {
        onApplicationsLoaded(items);
      }
    } catch (err) {
      setQuotesError(
        err instanceof Error ? err.message : "Could not load quote requests."
      );
    } finally {
      setLoadingQuotes(false);
    }
  }, [onApplicationsLoaded, user]);

  useEffect(() => {
    loadQuotes();
  }, [loadQuotes, view]);

  const handleStatusUpdate = async (applicationId, nextStatus) => {
    setQuotesError("");
    try {
      const updated = await updateQuoteStatusOnApi(applicationId, nextStatus, {});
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
          onProfileCreated={loadQuotes}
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

function ProviderDashboard({
  applications,
  onApplicationStatusChange,
  user,
  onProfileCreated,
}) {
  const [profile, setProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileMessage, setProfileMessage] = useState("");

  const [form, setForm] = useState({
    business_name: "",
    contact_phone: "",
    county: "",
    service_areas: "",
    services: "",
    rigs_and_equipment: "",
    wra_licence_number: "",
    nca_registration_number: "",
  });

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      if (!user?.uid) {
        if (active) setLoadingProfile(false);
        return;
      }
      setLoadingProfile(true);
      setProfileError("");

      try {
        const loaded = await fetchMyProviderProfile(user.uid);
        if (active) {
          setProfile(loaded || null);
        }
      } catch (error) {
        if (active) {
          setProfileError(
            error.message || "Could not load your provider profile."
          );
        }
      } finally {
        if (active) setLoadingProfile(false);
      }
    }

    loadProfile();

    return () => {
      active = false;
    };
  }, [user?.uid]);

  const updateField = (event) => {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  };

  const parseList = (value) =>
    [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];

  const handleCreateProfile = async (event) => {
    event.preventDefault();
    setSavingProfile(true);
    setProfileError("");
    setProfileMessage("");

    const payload = {
      ...form,
      service_areas: parseList(form.service_areas),
      services: parseList(form.services),
    };

    if (!payload.service_areas.length || !payload.services.length) {
      setProfileError("Enter at least one service area and one service.");
      setSavingProfile(false);
      return;
    }

    try {
      const created = await createMyProviderProfile(user.uid, payload);
      setProfile(created);
      setProfileMessage("Provider profile created. It is pending verification.");

      if (typeof onProfileCreated === "function") {
        await onProfileCreated();
      }
    } catch (error) {
      setProfileError(error.message || "Profile registration failed.");
    } finally {
      setSavingProfile(false);
    }
  };

  const verificationClass =
    profile?.verification_status === "Verified"
      ? "verified"
      : profile?.verification_status === "Rejected"
        ? "rejected"
        : "pending";

  return (
    <>
      {loadingProfile ? (
        <div className="dashboard-panel">
          <p>Loading your drilling business profile...</p>
        </div>
      ) : profile ? (
        <>
          <div className="provider-profile-card">
            <div className="provider-profile-avatar">
              {(profile.business_name || user.name || "HP")
                .slice(0, 2)
                .toUpperCase()}
            </div>

            <div className="profile-copy">
              <span className="eyebrow">DRILLING BUSINESS PROFILE</span>
              <h3>{profile.business_name}</h3>
              <span>
                <MapPin size={13} /> {profile.county} County
                {profile.service_areas?.length
                  ? ` · ${profile.service_areas.join(" · ")}`
                  : ""}
              </span>
              <span>{profile.contact_phone}</span>
            </div>

            <span className={`demo-pill ${verificationClass}`}>
              {profile.verification_status} verification
            </span>
          </div>

          {profile.verification_status === "Pending" && (
            <div className="demo-notice" role="status">
              <Clock3 size={17} />
              <span>
                Your business profile has been submitted and is awaiting
                administrative verification. Registration does not mean your
                licences have been independently verified.
              </span>
            </div>
          )}

          {profile.verification_status === "Rejected" && (
            <div className="demo-notice" role="alert">
              <ShieldAlert size={17} />
              <span>
                Your profile was not approved. Contact HydroAI support for
                clarification before resubmitting.
              </span>
            </div>
          )}

          <div className="dashboard-stats">
            <div>
              <span>Services listed</span>
              <strong>{profile.services?.length || 0}</strong>
            </div>
            <div>
              <span>Customer requests</span>
              <strong>{applications.length}</strong>
            </div>
            <div>
              <span>Availability</span>
              <strong>{profile.availability_status || "Available"}</strong>
            </div>
          </div>

          <div className="dashboard-panel">
            <div className="panel-title-row">
              <div>
                <span className="eyebrow">BUSINESS INFORMATION</span>
                <h3>Registered capabilities</h3>
              </div>
              <Building2 size={20} />
            </div>

            <div className="service-list">
              <div className="service-row">
                <div className="service-check">
                  <CheckCircle2 size={16} />
                </div>
                <div className="service-copy">
                  <strong>Services offered</strong>
                  <span>{profile.services?.join(" · ") || "Not provided"}</span>
                </div>
              </div>

              <div className="service-row">
                <div className="service-check">
                  <Wrench size={16} />
                </div>
                <div className="service-copy">
                  <strong>Rigs and equipment</strong>
                  <span>
                    {profile.rigs_and_equipment || "Not provided"}
                  </span>
                </div>
              </div>

              <div className="service-row">
                <div className="service-check">
                  <FileCheck2 size={16} />
                </div>
                <div className="service-copy">
                  <strong>WRA licence number</strong>
                  <span>
                    {profile.wra_licence_number || "Not provided"}
                  </span>
                </div>
              </div>

              <div className="service-row">
                <div className="service-check">
                  <BadgeCheck size={16} />
                </div>
                <div className="service-copy">
                  <strong>NCA registration number</strong>
                  <span>
                    {profile.nca_registration_number || "Not provided"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="dashboard-panel">
          <div className="panel-title-row">
            <div>
              <span className="eyebrow">PROVIDER REGISTRATION</span>
              <h3>Register your drilling business</h3>
            </div>
            <Building2 size={22} />
          </div>

          <p className="marketplace-subtitle">
            Submit your business details, operating areas, services and
            equipment. Your profile will remain pending until reviewed.
          </p>

          <form
            onSubmit={handleCreateProfile}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "12px",
              marginTop: "18px",
            }}
          >
            {[
              ["business_name", "Business / company name", "text"],
              ["contact_phone", "Business phone number", "tel"],
              ["county", "Primary county", "text"],
              ["service_areas", "Service areas (comma-separated)", "text"],
              ["services", "Services offered (comma-separated)", "text"],
              ["wra_licence_number", "WRA licence number", "text"],
              ["nca_registration_number", "NCA registration number", "text"],
            ].map(([name, label, type]) => (
              <label
                key={name}
                style={{
                  display: "grid",
                  gap: "6px",
                  fontSize: "12px",
                  fontWeight: 600,
                }}
              >
                {label}
                <input
                  name={name}
                  type={type}
                  value={form[name]}
                  onChange={updateField}
                  required={
                    name === "business_name" ||
                    name === "contact_phone" ||
                    name === "county" ||
                    name === "service_areas" ||
                    name === "services"
                  }
                  placeholder={label}
                  maxLength={name === "service_areas" || name === "services" ? 1000 : undefined}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "10px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    fontSize: "13px",
                  }}
                />
              </label>
            ))}

            <label
              style={{
                display: "grid",
                gap: "6px",
                fontSize: "12px",
                fontWeight: 600,
                gridColumn: "1 / -1",
              }}
            >
              Rigs and equipment
              <textarea
                name="rigs_and_equipment"
                value={form.rigs_and_equipment}
                onChange={updateField}
                maxLength={1000}
                rows={3}
                placeholder="Describe your drilling rigs, depth capacity and other equipment."
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "10px",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  fontSize: "13px",
                  resize: "vertical",
                }}
              />
            </label>

            {profileError && (
              <p
                role="alert"
                style={{
                  color: "#b91c1c",
                  gridColumn: "1 / -1",
                  fontSize: "13px",
                }}
              >
                {profileError}
              </p>
            )}

            <button
              type="submit"
              className="outline-button"
              disabled={savingProfile}
              style={{
                gridColumn: "1 / -1",
                justifySelf: "start",
                padding: "11px 18px",
                opacity: savingProfile ? 0.6 : 1,
              }}
            >
              {savingProfile ? "Submitting..." : "Submit business profile"}
            </button>
          </form>
        </div>
      )}

      {profileError && profile && (
        <div className="demo-notice" role="alert">
          <ShieldAlert size={17} />
          <span>{profileError}</span>
        </div>
      )}

      {profileMessage && (
        <div className="demo-notice" role="status">
          <CheckCircle2 size={17} />
          <span>{profileMessage}</span>
        </div>
      )}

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
              New requests will appear here when customers request a quote
              from the site analysis directory.
            </p>
          </div>
        ) : (
          <div className="application-list">
            {applications.map((application) => {
              const details = application.provider?.requestDetails;

              return (
                <div className="application-row" key={application.id}>
                  <div className="application-icon">
                    <Droplets size={17} />
                  </div>

                  <div className="application-copy">
                    <strong>Borehole quote request</strong>
                    <span>
                      {application.area} · {application.provider?.name}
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
                    aria-label={`Update status for request from ${application.provider?.name || "customer"}`}
                    value={application.status}
                    onChange={(event) =>
                      onApplicationStatusChange(
                        application.id,
                        event.target.value
                      )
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
  onSuccess,
  onClose,
}) {
  const [formMode, setFormMode] = useState(mode);
  const [role, setRole] = useState(defaultRole || "customer");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const handleEmailSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const user =
        formMode === "signup"
          ? await signUpWithEmailAccount({ name, email, password, role })
          : await signInWithEmailPassword(email, password);
      onSuccess(user);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Your details could not be submitted."
      );
    } finally {
      setSubmitting(false);
    }
  };
  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    setError("");
    try {
      const user = await signInWithGoogleRole(role);
      onSuccess(user);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Google sign-in could not be completed."
      );
    } finally {
      setSubmitting(false);
    }
  };
  const changeMode = (nextMode) => {
    setFormMode(nextMode);
    setError("");
  };
  const isSignup = formMode === "signup";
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
          {isSignup ? "Create your account" : "Welcome back"}
        </h2>
        <p>
          {isSignup
            ? "Enter your details to request drilling quotes or manage your drilling services."
            : "Sign in with your email and password to access your customer or driller portal."}
        </p>
        {!isSignup && (
          <button
            type="button"
            className="text-button"
            onClick={handleGoogleSignIn}
            disabled={submitting}
            style={{
              width: "100%",
              marginBottom: "14px",
              border: "1px solid #cbd5e1",
              borderRadius: "10px",
              padding: "10px 16px",
              cursor: "pointer",
              background: "#fff",
            }}
          >
            {submitting ? "Signing in with Google..." : "Continue with Google"}
          </button>
        )}
        <form className="account-form" onSubmit={handleEmailSubmit}>
          {isSignup && (
            <>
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
              <label>
                Full name
                <input
                  type="text"
                  value={name}
                  autoComplete="name"
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Amina Wanjiku"
                  required
                  minLength={2}
                />
              </label>
            </>
          )}
          <label>
            Email address
            <input
              type="email"
              value={email}
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
              autoFocus
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              autoComplete={isSignup ? "new-password" : "current-password"}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isSignup ? "At least 12 characters" : "Your password"}
              required
              minLength={isSignup ? 12 : 1}
            />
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
              ? isSignup
                ? "Creating account..."
                : "Signing in..."
              : isSignup
                ? "Create account"
                : "Sign in with email"}
          </button>
        </form>
        {isSignup && (
          <>
            <div
              className="account-divider"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                margin: "18px 0 2px",
                fontSize: "12px",
                color: "#64748b",
              }}
            >
              <span style={{ flex: 1, height: "1px", background: "#e2e8f0" }} />
              or continue with Google
              <span style={{ flex: 1, height: "1px", background: "#e2e8f0" }} />
            </div>
            <button
              type="button"
              className="text-button"
              onClick={handleGoogleSignIn}
              disabled={submitting}
              style={{
                width: "100%",
                marginTop: "10px",
                border: "1px solid #cbd5e1",
                borderRadius: "10px",
                padding: "10px 16px",
                cursor: "pointer",
              }}
            >
              {submitting ? "Signing in with Google..." : "Continue with Google"}
            </button>
          </>
        )}
        <p className="account-switch">
          {isSignup ? "Already have an account?" : "New to HydroAI?"}
          <button
            type="button"
            onClick={() => changeMode(isSignup ? "signin" : "signup")}
          >
            {isSignup ? "Sign in" : "Sign up"}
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
