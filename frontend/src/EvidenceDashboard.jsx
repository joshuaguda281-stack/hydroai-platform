import { useCallback, useEffect, useState } from "react";
import {
  Activity, AlertCircle, Clock3, FileSearch, RefreshCw, ShieldCheck,
} from "lucide-react";

const statuses = {
  unreviewed: ["Unreviewed", "#92400e", "#fef3c7"],
  source_supported: ["Source supported", "#1d4ed8", "#dbeafe"],
  independently_verified: ["Independently verified", "#166534", "#dcfce7"],
  rejected: ["Rejected", "#991b1b", "#fee2e2"],
};

const button = {
  display: "inline-flex", alignItems: "center", gap: 7,
  padding: "10px 14px", border: "1px solid #cbd5e1",
  borderRadius: 8, background: "#fff", color: "#0f172a",
  fontWeight: 650, cursor: "pointer",
};

const card = {
  background: "#fff", border: "1px solid #e2e8f0",
  borderRadius: 12, padding: 15,
};

function Metric({ label, value, icon: Icon }) {
  return (
    <div style={card}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", color: "#64748b", fontSize: 12 }}>
        <Icon size={16} /> {label}
      </div>
      <div style={{ fontSize: 27, fontWeight: 750, marginTop: 8 }}>
        {value ?? "—"}
      </div>
    </div>
  );
}

function Status({ value }) {
  const [label, color, background] = statuses[value] || ["Unknown", "#334155", "#e2e8f0"];
  return (
    <span style={{ color, background, borderRadius: 20, padding: "5px 9px", fontSize: 11, fontWeight: 700 }}>
      {label}
    </span>
  );
}

export default function EvidenceDashboard({ apiBaseUrl = "http://localhost:8000" }) {
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [boreholeId, setBoreholeId] = useState("1");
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

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${apiBaseUrl}/api/evidence/summary`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      setSummary(data.evidence_registry || data.summary || data);
    } catch (err) {
      setError(`Could not load evidence summary: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

  const searchEvidence = async (event) => {
    event.preventDefault();
    const id = Number(boreholeId);
    if (!Number.isInteger(id) || id <= 0) {
      setSearchError("Enter a valid positive borehole ID.");
      return;
    }

    setSearching(true);
    setSearchError("");
    setRecords([]);
    setSearched(false);

    try {
      const response = await fetch(`${apiBaseUrl}/api/boreholes/${id}/evidence`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || `HTTP ${response.status}`);
      const items = Array.isArray(data) ? data : (
        data.evidence || data.records || data.items || []
      );
      setRecords(items);
      setSearched(true);
    } catch (err) {
      setSearchError(`Evidence lookup failed: ${err.message}`);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  return (
    <section style={{ width: "100%", maxWidth: 1150, margin: "0 auto", color: "#0f172a" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 23 }}>Borehole Evidence Registry</h2>
          <p style={{ color: "#64748b", fontSize: 13, margin: "6px 0 0" }}>
            Evidence provenance, source records and independent review.
          </p>
        </div>
        <button type="button" style={button} onClick={loadSummary} disabled={loading}>
          <RefreshCw size={15} /> {loading ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {error && (
        <p role="alert" style={{ color: "#991b1b", background: "#fee2e2", padding: 12, borderRadius: 8 }}>
          <AlertCircle size={15} /> {error}
        </p>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12, marginBottom: 22 }}>
        <Metric label="Total evidence records" value={loading ? "…" : getNumber("total_evidence", "total_records", "evidence_count", "total")} icon={FileSearch} />
        <Metric label="Boreholes with evidence" value={loading ? "…" : getNumber("boreholes_with_evidence", "unique_boreholes")} icon={Activity} />
        <Metric label="Awaiting review" value={loading ? "…" : getNumber("unreviewed", "unreviewed_count")} icon={Clock3} />
        <Metric label="Independently verified" value={loading ? "…" : getNumber("independently_verified", "verified_count")} icon={ShieldCheck} />
      </div>

      <div style={{ ...card, marginBottom: 18 }}>
        <h3 style={{ margin: "0 0 12px", fontSize: 17 }}>Find evidence by borehole</h3>
        <form onSubmit={searchEvidence} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <label style={{ flex: "1 1 180px", fontSize: 12, color: "#475569" }}>
            Borehole database ID
            <input
              type="number" min="1" step="1" required
              value={boreholeId}
              onChange={(event) => setBoreholeId(event.target.value)}
              style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 5, padding: 10, border: "1px solid #cbd5e1", borderRadius: 8 }}
            />
          </label>
          <button type="submit" style={{ ...button, alignSelf: "end" }} disabled={searching}>
            <FileSearch size={15} /> {searching ? "Searching…" : "Find evidence"}
          </button>
        </form>

        {searchError && <p role="alert" style={{ color: "#991b1b", marginTop: 12 }}>{searchError}</p>}

        {searched && (
          <div style={{ marginTop: 18 }}>
            <h3 style={{ fontSize: 15 }}>Borehole #{boreholeId} — {records.length} record(s)</h3>
            {records.length === 0 ? (
              <p style={{ background: "#f8fafc", padding: 14, borderRadius: 8, color: "#64748b" }}>
                No evidence records are currently attached to this borehole.
              </p>
            ) : records.map((item) => (
              <article key={item.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 14, marginTop: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <strong>{item.source_name || "Unnamed source"}</strong>
                  <Status value={item.review_status} />
                </div>
                <p style={{ color: "#64748b", fontSize: 12, margin: "6px 0" }}>
                  {(item.source_type || "other").replaceAll("_", " ")}
                  {item.source_document_title ? ` · ${item.source_document_title}` : ""}
                </p>
                <p style={{ fontSize: 13, overflowWrap: "anywhere" }}>
                  <strong>Reference:</strong> {item.source_reference || "Not supplied"}
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 10, fontSize: 12 }}>
                  <div><span style={{ color: "#64748b" }}>Reported outcome</span><br />{item.reported_outcome == null ? "Not supplied" : item.reported_outcome ? "Successful" : "Unsuccessful"}</div>
                  <div><span style={{ color: "#64748b" }}>Depth</span><br />{item.reported_total_depth_m ?? "Not supplied"}{item.reported_total_depth_m != null ? " m" : ""}</div>
                  <div><span style={{ color: "#64748b" }}>Yield</span><br />{item.reported_yield_m3_hr ?? "Not supplied"}{item.reported_yield_m3_hr != null ? " m³/hr" : ""}</div>
                  <div><span style={{ color: "#64748b" }}>Source date</span><br />{item.source_date || "Not supplied"}</div>
                  <div><span style={{ color: "#64748b" }}>Reviewer</span><br />{item.reviewer || "Not reviewed"}</div>
                </div>
                {item.review_notes && <p style={{ fontSize: 13 }}><strong>Review notes:</strong> {item.review_notes}</p>}
              </article>
            ))}
          </div>
        )}
      </div>

      <p style={{ color: "#64748b", fontSize: 12, lineHeight: 1.6 }}>
        Read-only registry. Evidence review status does not automatically certify a borehole outcome, its measurements or site suitability. Evidence entry and review remain protected backend operations.
      </p>
    </section>
  );
}
