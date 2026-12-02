import { useMemo, useState } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Clock3,
  Droplets,
  MapPin,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import "./marketplace.css";

const demoProviders = [
  {
    id: "ridgeway",
    name: "Ridgeway Water & Drilling",
    initials: "RW",
    areas: "Nairobi · Kiambu · Machakos",
    services: ["Borehole drilling", "Pump installation", "Test pumping"],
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
    areas: "Nairobi · Kajiado · Nakuru",
    services: ["Borehole drilling", "Hydrogeological survey"],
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
    areas: "Kiambu · Nairobi · Murang'a",
    services: ["Borehole drilling", "Casing & development", "Pump installation"],
    price: 6500,
    rating: "4.8",
    reviews: 51,
    open: true,
    response: "Usually replies within 1 hour",
    color: "blue",
  },
];

const providerServices = [
  { name: "Borehole drilling", detail: "Rotary and down-the-hole drilling", price: "From KSh 5,900 / m" },
  { name: "Pump installation", detail: "Solar and electric submersible pumps", price: "Request a quote" },
  { name: "Test pumping", detail: "Yield testing and completion report", price: "From KSh 18,000" },
];

function priceLabel(amount) {
  return `KSh ${amount.toLocaleString("en-KE")} / m`;
}

export function ProviderDirectory({ area, onApply }) {
  const [availability, setAvailability] = useState("all");
  const [sortBy, setSortBy] = useState("recommended");

  const providers = useMemo(() => {
    const matches = demoProviders.filter((provider) => {
      return availability === "all" || (availability === "open" && provider.open);
    });
    return [...matches].sort((a, b) => {
      if (sortBy === "price") return a.price - b.price;
      if (sortBy === "rating") return Number(b.rating) - Number(a.rating);
      return Number(b.open) - Number(a.open) || Number(b.rating) - Number(a.rating);
    });
  }, [availability, sortBy]);

  return (
    <section className="marketplace-section" aria-labelledby="driller-list-title">
      <div className="marketplace-heading">
        <div>
          <span className="eyebrow">DRILLING COMPANIES</span>
          <h2 id="driller-list-title">Find a driller for your site</h2>
          <p className="marketplace-subtitle">
            Illustrative directory for {area}. Service areas shown are examples, not geo-verified matches.
          </p>
        </div>
        <span className="demo-pill">DEMO LISTINGS</span>
      </div>

      <div className="listing-controls">
        <label className="listing-select">
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span className="sr-only">Availability</span>
          <select value={availability} onChange={(event) => setAvailability(event.target.value)}>
            <option value="all">All providers</option>
            <option value="open">Available now</option>
          </select>
        </label>
        <label className="listing-select">
          <span className="sr-only">Sort providers</span>
          <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
            <option value="recommended">Recommended</option>
            <option value="price">Lowest price</option>
            <option value="rating">Top rated</option>
          </select>
        </label>
      </div>

      <div className="provider-list">
        {providers.map((provider) => (
          <article className="provider-card" key={provider.id}>
            <div className={`provider-avatar ${provider.color}`}>{provider.initials}</div>
            <div className="provider-main">
              <div className="provider-title-row">
                <h3>{provider.name}</h3>
                <BadgeCheck size={17} className="verified-icon" aria-label="Demo verified listing" />
              </div>
              <div className="provider-location">
                <MapPin size={13} aria-hidden="true" />
                <span>{provider.areas}</span>
              </div>
              <div className="provider-tags">
                {provider.services.map((service) => <span key={service}>{service}</span>)}
              </div>
              <div className="provider-meta">
                <span className={provider.open ? "availability open" : "availability closed"}>
                  <span className="availability-dot" />
                  {provider.open ? "Taking bookings" : "Currently closed"}
                </span>
                <span className="provider-response"><Clock3 size={13} /> {provider.response}</span>
              </div>
            </div>
            <div className="provider-action">
              <span className="provider-price">{priceLabel(provider.price)}</span>
              <span className="provider-rating">★ {provider.rating} <small>({provider.reviews})</small></span>
              <button type="button" className="apply-button" onClick={() => onApply(provider)}>
                Request a quote
              </button>
            </div>
          </article>
        ))}
        {providers.length === 0 && <p className="empty-list">No available demo providers match this filter.</p>}
      </div>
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
  onApplicationStatusChange,
  area,
  user,
}) {
  const isProvider = view === "provider";

  return (
    <section className="workspace">
      <div className="workspace-topline">
        <button type="button" className="back-link" onClick={() => onViewChange("analysis")}>
          <ArrowLeft size={16} /> Back to site analysis
        </button>
        <span className="demo-pill">SIGNED-IN ACCOUNT</span>
      </div>

      <div className="workspace-heading">
        <div>
          <span className="eyebrow">{isProvider ? "DRILLER PORTAL" : "CUSTOMER PORTAL"}</span>
          <h2>{isProvider ? "Your drilling business" : "Your drilling requests"}</h2>
          <p className="marketplace-subtitle">
            {isProvider
              ? "Manage the services and availability shown to customers."
              : "Compare local providers and keep track of your quote requests."}
          </p>
        </div>
        <button type="button" className="text-button" onClick={onSignOut}>Sign out</button>
      </div>

      <div className="demo-notice">
        <ShieldAlert size={17} />
        <span>
          Signed in as {user.name}. The provider directory and quote requests are still sample data and are not saved.
        </span>
      </div>

      {isProvider ? (
        <ProviderDashboard applications={applications} onApplicationStatusChange={onApplicationStatusChange} user={user} />
      ) : (
        <CustomerDashboard applications={applications} onViewChange={onViewChange} area={area} />
      )}
    </section>
  );
}

function CustomerDashboard({ applications, onViewChange, area }) {
  return (
    <>
      <div className="dashboard-stats">
        <div><span>Requests sent</span><strong>{applications.length}</strong></div>
        <div><span>Area</span><strong className="stat-area">{area}</strong></div>
        <div><span>Next step</span><strong className="stat-area">Compare quotes</strong></div>
      </div>
      <div className="dashboard-panel">
        <div className="panel-title-row">
          <div>
            <span className="eyebrow">YOUR ACTIVITY</span>
            <h3>Quote requests</h3>
          </div>
          <button type="button" className="outline-button" onClick={() => onViewChange("analysis")}>Find a driller</button>
        </div>
        {applications.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><Droplets size={21} /></div>
            <h4>No requests yet</h4>
            <p>Run a site analysis, compare available drillers, then request a quote from a company that fits your project.</p>
            <button type="button" className="apply-button" onClick={() => onViewChange("analysis")}>Explore drillers</button>
          </div>
        ) : (
          <div className="application-list">
            {applications.map((application) => (
              <div className="application-row" key={application.id}>
                <div className="application-icon"><Building2 size={17} /></div>
                <div className="application-copy">
                  <strong>{application.provider.name}</strong>
                  <span>Quote requested · {application.area}</span>
                </div>
                <span className="request-status">Request sent</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function ProviderDashboard({ applications, onApplicationStatusChange, user }) {
  return (
    <>
      <div className="provider-profile-card">
        <div className="provider-profile-avatar">RW</div>
        <div className="profile-copy">
          <span className="eyebrow">DEMO PROFILE PREVIEW</span>
          <h3>{user.name}</h3>
          <span><MapPin size={13} /> Example areas: Nairobi · Kiambu · Machakos</span>
        </div>
        <span className="availability open"><span className="availability-dot" /> Taking bookings</span>
      </div>
      <div className="dashboard-stats">
        <div><span>Services listed</span><strong>{providerServices.length}</strong></div>
        <div><span>New requests</span><strong>{applications.length}</strong></div>
        <div><span>Profile rating</span><strong>4.9 ★</strong></div>
      </div>
      <div className="dashboard-panel">
        <div className="panel-title-row">
          <div>
            <span className="eyebrow">YOUR OFFERINGS</span>
            <h3>Services & pricing</h3>
          </div>
          <span className="demo-pill">SAMPLE</span>
        </div>
        <div className="service-list">
          {providerServices.map((service) => (
            <div className="service-row" key={service.name}>
              <div className="service-check"><CheckCircle2 size={16} /></div>
              <div className="service-copy"><strong>{service.name}</strong><span>{service.detail}</span></div>
              <span className="service-price">{service.price}</span>
            </div>
          ))}
        </div>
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
            <p>New requests will appear here when customers choose your service in this demo.</p>
          </div>
        ) : (
          <div className="application-list">
            {applications.map((application) => (
              <div className="application-row" key={application.id}>
                <div className="application-icon"><Droplets size={17} /></div>
                <div className="application-copy">
                  <strong>New borehole quote request</strong>
                  <span>{application.area} · {application.provider.name}</span>
                </div>
                <select
                  aria-label={`Update status for request from ${application.provider.name}`}
                  value={application.status}
                  onChange={(event) => onApplicationStatusChange(application.id, event.target.value)}
                >
                  <option value="New">New</option>
                  <option value="Contacted">Contacted</option>
                  <option value="Quoted">Quoted</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export function AccountDialog({ mode, defaultRole, apiBaseUrl, onSuccess, onClose }) {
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
    const body = formMode === "signup"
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
      setError(requestError instanceof Error
        ? requestError.message
        : "Could not connect to the account service.");
    } finally {
      setSubmitting(false);
    }
  };

  const changeMode = (nextMode) => {
    setFormMode(nextMode);
    setError("");
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !submitting) onClose();
    }}>
      <section className="demo-dialog account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-dialog-title">
        <div className="dialog-mark"><Droplets size={22} /></div>
        <span className="eyebrow">HYDROAI ACCOUNT</span>
        <h2 id="account-dialog-title">{formMode === "signup" ? "Create your account" : "Welcome back"}</h2>
        <p>{formMode === "signup" ? "Sign up to request drilling quotes or manage your drilling services." : "Sign in to continue to your customer or driller dashboard."}</p>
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
                <select value={role} onChange={(event) => setRole(event.target.value)}>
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
              autoComplete={formMode === "signup" ? "new-password" : "current-password"}
              minLength={formMode === "signup" ? 12 : 1}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
            {formMode === "signup" && <span className="password-help">Use at least 12 characters.</span>}
          </label>
          {error && <p className="account-error" role="alert">{error}</p>}
          <button type="submit" className="apply-button dialog-action" disabled={submitting}>
            {submitting ? "Please wait..." : formMode === "signup" ? "Create account" : "Sign in"}
          </button>
        </form>
        <p className="account-switch">
          {formMode === "signup" ? "Already have an account?" : "New to HydroAI?"}
          <button type="button" onClick={() => changeMode(formMode === "signup" ? "signin" : "signup")}>
            {formMode === "signup" ? "Sign in" : "Sign up"}
          </button>
        </p>
        <button type="button" className="text-button dialog-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
      </section>
    </div>
  );
}

