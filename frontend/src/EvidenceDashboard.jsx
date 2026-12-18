import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  Clock3,
  Database,
  FileSearch,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  fetchBoreholeEvidenceFromFirestore,
  fetchEvidenceRegistryCatalogFromFirestore,
  fetchEvidenceSummaryFromFirestore,
} from "./platformData.js";
import { getSpatialLayersUrl } from "./apiConfig.js";

const statuses = {
  unreviewed: ["Unreviewed", "#92400e", "#fef3c7"],
  source_supported: ["Source supported", "#1d4ed8", "#dbeafe"],
  independently_verified: ["Independently verified", "#166534", "#dcfce7"],
  rejected: ["Rejected", "#991b1b", "#fee2e2"],
};

const FILTER_TABS = [
  { id: "all", label: "All Records" },
  { id: "independently_verified", label: "Independently Verified" },
  { id: "source_supported", label: "Source Supported" },
  { id: "unreviewed", label: "Unreviewed" },
  { id: "rejected", label: "Rejected" },
];

const buttonStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 7,
  padding: "9px 14px",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  background: "#ffffff",
  color: "#0f172a",
  fontWeight: 650,
  fontSize: 12.5,
  cursor: "pointer",
};

const cardStyle = {
  background: "#ffffff",
  border: "1px solid #dbe4ee",
  borderRadius: 12,
  padding: 16,
};

function Metric({ label, value, icon: Icon }) {
  return (
    <div style={cardStyle}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", color: "#64748b", fontSize: 12, fontWeight: 600 }}>
        <Icon size={15} /> {label}
      </div>
      <div
        className="mono-tabular"
        style={{ fontSize: 27, fontWeight: 800, marginTop: 8, color: "#0f172a" }}
      >
        {value ?? "—"}
      </div>
    </div>
  );
}

function StatusTag({ value }) {
  const [label, color, background] = statuses[value] || ["Unknown", "#334155", "#e2e8f0"];
  return (
    <span
      style={{
        color,
        background,
        borderRadius: 6,
        padding: "4px 9px",
        fontSize: 11,
        fontWeight: 700,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}

export default function EvidenceDashboard() {
  const [summary, setSummary] = useState({});
  const [catalogEvidence, setCatalogEvidence] = useState([]);
  const [referenceBoreholes, setReferenceBoreholes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [boreholeId, setBoreholeId] = useState("1");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [records, setRecords] = useState([]);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const getNumber = (...keys) => {
    for (const key of keys) {
      const value = summary?.[key];
      if (value !== undefined && value !== null) return value;
    }
    return 0;
  };

  const loadRegistry = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [summaryData, catalogData, spatialRes] = await Promise.all([
        fetchEvidenceSummaryFromFirestore().catch(() => ({})),
        fetchEvidenceRegistryCatalogFromFirestore().catch(() => ({ evidence: [], boreholes: [] })),
        fetch(getSpatialLayersUrl())
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      setSummary(summaryData || {});
      setCatalogEvidence(Array.isArray(catalogData?.evidence) ? catalogData.evidence : []);

      const fsBoreholes = Array.isArray(catalogData?.boreholes) ? catalogData.boreholes : [];
      const apiBoreholes = Array.isArray(spatialRes?.boreholes) ? spatialRes.boreholes : [];
      const mergedMap = new Map();
      apiBoreholes.forEach((b) => mergedMap.set(String(b.id), b));
      fsBoreholes.forEach((b) => mergedMap.set(String(b.id), b));
      setReferenceBoreholes(Array.from(mergedMap.values()));
    } catch (err) {
      setError(`Could not load evidence summary: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const inspectBorehole = async (targetId) => {
    const cleaned = String(targetId || "").trim();
    if (!cleaned || !/^[a-zA-Z0-9_-]+$/.test(cleaned)) {
      setSearchError("Enter a valid borehole ID.");
      return;
    }

    setBoreholeId(cleaned);
    setSearching(true);
    setSearchError("");
    setRecords([]);
    setSearched(false);

    try {
      const items = await fetchBoreholeEvidenceFromFirestore(cleaned);
      setRecords(items);
      setSearched(true);
    } catch (err) {
      setSearchError(`Evidence lookup failed: ${err.message}`);
    } finally {
      setSearching(false);
    }
  };

  const handleLookupSubmit = (event) => {
    event.preventDefault();
    inspectBorehole(boreholeId);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => loadRegistry(), 0);
    return () => window.clearTimeout(timer);
  }, [loadRegistry]);

  const filteredCatalog = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return catalogEvidence.filter((item) => {
      const matchesStatus = statusFilter === "all" || item.review_status === statusFilter;
      const matchesText =
        !q ||
        String(item.borehole_id || "").toLowerCase().includes(q) ||
        String(item.source_name || "").toLowerCase().includes(q) ||
        String(item.source_reference || "").toLowerCase().includes(q) ||
        String(item.source_document_title || "").toLowerCase().includes(q);
      return matchesStatus && matchesText;
    });
  }, [catalogEvidence, statusFilter, searchText]);

  return (
    <section style={{ width: "100%", maxWidth: 1180, margin: "0 auto", color: "#0f172a" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 18,
        }}
      >
        <div>
          <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: "#0e7490" }}>
            HYDROGEOLOGICAL PROVENANCE
          </span>
          <h2 style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 800 }}>Borehole Evidence Registry</h2>
          <p style={{ color: "#64748b", fontSize: 13, margin: "5px 0 0" }}>
            Source logs, pumping tests, reference boreholes, and independent review status.
          </p>
        </div>
        <button type="button" style={buttonStyle} onClick={loadRegistry} disabled={loading}>
          <RefreshCw size={14} /> {loading ? "Refreshing…" : "Refresh Registry"}
        </button>
      </header>

      {error && (
        <p
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            color: "#991b1b",
            background: "#fee2e2",
            padding: 12,
            borderRadius: 8,
            fontSize: 13,
          }}
        >
          <AlertCircle size={15} /> {error}
        </p>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, marginBottom: 18 }}>
        <Metric label="Total evidence records" value={loading ? "…" : getNumber("total_evidence", "total_records", "evidence_count", "total")} icon={FileSearch} />
        <Metric label="Boreholes with evidence" value={loading ? "…" : getNumber("boreholes_with_evidence", "unique_boreholes")} icon={Activity} />
        <Metric label="Awaiting review" value={loading ? "…" : getNumber("unreviewed", "unreviewed_count")} icon={Clock3} />
        <Metric label="Independently verified" value={loading ? "…" : getNumber("independently_verified", "verified_count")} icon={ShieldCheck} />
      </div>

      {/* Borehole Reference Catalog */}
      <div style={{ ...cardStyle, marginBottom: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          <div>
            <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: "#0e7490" }}>
              REGIONAL SPATIAL NETWORK
            </span>
            <h3 style={{ margin: "2px 0 0", fontSize: 16 }}>Reference Borehole Directory</h3>
          </div>
          <span className="mono-tabular" style={{ fontSize: 11.5, color: "#475569", fontWeight: 600 }}>
            <Database size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
            {referenceBoreholes.length} sites indexed
          </span>
        </div>

        <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
          <table className="site-compare-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Site Code</th>
                <th>Area</th>
                <th>Depth (m)</th>
                <th>Yield (m³/hr)</th>
                <th>Outcome</th>
                <th>Fluoride</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {referenceBoreholes.map((bh) => (
                <tr key={bh.id}>
                  <td className="mono-tabular">#{bh.id}</td>
                  <td className="mono-tabular" style={{ fontWeight: 700 }}>{bh.site_code || "—"}</td>
                  <td>{bh.area_name || "Kenya"}</td>
                  <td className="mono-tabular">{bh.total_depth_m ?? "—"}</td>
                  <td className="mono-tabular">{bh.yield_m3_hr ?? "—"}</td>
                  <td>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "3px 7px",
                        borderRadius: 5,
                        fontSize: 11,
                        fontWeight: 700,
                        background: bh.is_successful ? "#dcfce7" : "#fee2e2",
                        color: bh.is_successful ? "#166534" : "#991b1b",
                      }}
                    >
                      {bh.is_successful ? "Successful" : "Dry / Low Yield"}
                    </span>
                  </td>
                  <td>
                    {bh.high_fluoride ? (
                      <span style={{ color: "#b45309", fontWeight: 700, fontSize: 11.5 }}>Elevated</span>
                    ) : (
                      <span style={{ color: "#64748b", fontSize: 11.5 }}>Normal</span>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="site-secondary-action"
                      onClick={() => inspectBorehole(bh.id)}
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
              {referenceBoreholes.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: "center", color: "#64748b", padding: 16 }}>
                    No borehole reference records available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Direct Borehole Evidence Lookup */}
      <div style={{ ...cardStyle, marginBottom: 18 }}>
        <h3 style={{ margin: "0 0 12px", fontSize: 16 }}>Inspect evidence by borehole ID</h3>
        <form onSubmit={handleLookupSubmit} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <label style={{ flex: "1 1 200px", fontSize: 12, color: "#475569", fontWeight: 600 }}>
            Borehole database ID
            <input
              type="text"
              required
              value={boreholeId}
              onChange={(event) => setBoreholeId(event.target.value)}
              style={{
                display: "block",
                width: "100%",
                boxSizing: "border-box",
                marginTop: 5,
                padding: 10,
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                fontFamily: "var(--font-mono)",
              }}
            />
          </label>
          <button type="submit" style={{ ...buttonStyle, alignSelf: "end", background: "#0e7490", borderColor: "#0e7490", color: "#fff" }} disabled={searching}>
            <FileSearch size={15} /> {searching ? "Searching…" : "Find evidence"}
          </button>
        </form>

        {searchError && <p role="alert" style={{ color: "#991b1b", marginTop: 12 }}>{searchError}</p>}

        {searched && (
          <div style={{ marginTop: 16 }}>
            <h4 className="mono-tabular" style={{ fontSize: 14.5, margin: "0 0 8px" }}>
              Borehole #{boreholeId} — {records.length} record(s)
            </h4>
            {records.length === 0 ? (
              <p style={{ background: "#f8fafc", padding: 14, borderRadius: 8, color: "#64748b", fontSize: 13 }}>
                No evidence records are currently attached to borehole #{boreholeId}.
              </p>
            ) : records.map((item) => (
              <article key={item.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 14, marginTop: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <strong>{item.source_name || "Unnamed source"}</strong>
                  <StatusTag value={item.review_status} />
                </div>
                <p style={{ color: "#64748b", fontSize: 12, margin: "6px 0" }}>
                  {(item.source_type || "other").replaceAll("_", " ")}
                  {item.source_document_title ? ` · ${item.source_document_title}` : ""}
                </p>
                <p style={{ fontSize: 13, overflowWrap: "anywhere" }}>
                  <strong>Reference:</strong> <span className="mono-tabular">{item.source_reference || "Not supplied"}</span>
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 10, fontSize: 12 }}>
                  <div><span style={{ color: "#64748b" }}>Reported outcome</span><br />{item.reported_outcome == null ? "Not supplied" : item.reported_outcome ? "Successful" : "Unsuccessful"}</div>
                  <div><span style={{ color: "#64748b" }}>Depth</span><br /><span className="mono-tabular">{item.reported_total_depth_m ?? "Not supplied"}{item.reported_total_depth_m != null ? " m" : ""}</span></div>
                  <div><span style={{ color: "#64748b" }}>Yield</span><br /><span className="mono-tabular">{item.reported_yield_m3_hr ?? "Not supplied"}{item.reported_yield_m3_hr != null ? " m³/hr" : ""}</span></div>
                  <div><span style={{ color: "#64748b" }}>Source date</span><br /><span className="mono-tabular">{item.source_date || "Not supplied"}</span></div>
                  <div><span style={{ color: "#64748b" }}>Reviewer</span><br />{item.reviewer || "Not reviewed"}</div>
                </div>
                {item.review_notes && <p style={{ fontSize: 12.5, marginTop: 8, marginBottom: 0 }}><strong>Review notes:</strong> {item.review_notes}</p>}
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Filterable Evidence Registry Catalog */}
      <div style={{ ...cardStyle, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Registered Evidence Catalog</h3>
          <div style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid #cbd5e1", borderRadius: 8, padding: "6px 10px", background: "#f8fafc" }}>
            <Search size={14} color="#64748b" />
            <input
              type="search"
              placeholder="Filter source, document, or borehole ID…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ border: "none", background: "transparent", outline: "none", fontSize: 12.5, width: 220 }}
            />
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`site-preset-btn ${statusFilter === tab.id ? "is-active" : ""}`}
              onClick={() => setStatusFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {filteredCatalog.length === 0 ? (
          <p style={{ color: "#64748b", fontSize: 13, margin: 0, padding: 12, background: "#f8fafc", borderRadius: 8 }}>
            {catalogEvidence.length === 0
              ? "No Firestore evidence documents seeded yet. Sign in as Admin and click Initialize Sample Data, or inspect a borehole ID above."
              : "No evidence records match this filter."}
          </p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {filteredCatalog.map((item) => (
              <article key={item.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 13, background: "#fbfdfe" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <span className="mono-tabular" style={{ fontSize: 11, fontWeight: 700, color: "#0e7490", marginRight: 8 }}>
                      BH #{item.borehole_id}
                    </span>
                    <strong style={{ fontSize: 13.5 }}>{item.source_name || "Unnamed source"}</strong>
                  </div>
                  <StatusTag value={item.review_status} />
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 12, color: "#475569", marginTop: 6 }}>
                  <span>Ref: <strong className="mono-tabular">{item.source_reference || "—"}</strong></span>
                  <span>Depth: <strong className="mono-tabular">{item.reported_total_depth_m ?? "—"} m</strong></span>
                  <span>Yield: <strong className="mono-tabular">{item.reported_yield_m3_hr ?? "—"} m³/hr</strong></span>
                  {item.source_document_title && <span>Doc: {item.source_document_title}</span>}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <p style={{ color: "#64748b", fontSize: 12, lineHeight: 1.6 }}>
        Read-only registry. Evidence review status does not automatically certify a borehole outcome, its measurements or site suitability.
      </p>
    </section>
  );
}
