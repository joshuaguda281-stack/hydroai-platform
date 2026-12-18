import React, { useCallback, useEffect, useState } from "react";
import {
  ShieldCheck,
  Database,
  Plus,
  Search,
  Trash2,
  Edit3,
  RefreshCw,
  CheckSquare,
  Sliders,
  Activity,
  Lock,
  ArrowLeft,
} from "lucide-react";
import "./admin.css";
import {
  createAdminRecordInFirestore,
  deleteAdminRecordInFirestore,
  fetchAdminModelFromFirestore,
  fetchAdminOverviewFromFirestore,
  runAdminBulkActionInFirestore,
  seedSampleHydrogeologyInFirestore,
  signInWithEmailPassword,
  signInWithGoogleRole,
  updateAdminRecordInFirestore,
} from "./platformData.js";

function renderCellBadge(key, val) {
  if (typeof val === "boolean") {
    return (
      <span className={`hydro-admin-badge ${val ? "ok" : "bad"}`}>
        {val ? "Yes" : "No"}
      </span>
    );
  }
  if (key === "role") {
    const cls = val === "admin" ? "bad" : val === "provider" ? "warn" : "ok";
    return <span className={`hydro-admin-badge ${cls}`}>{val}</span>;
  }
  if (key === "verification_status" || key === "review_status" || key === "status") {
    const s = String(val || "").toLowerCase();
    const cls =
      s.includes("verif") || s === "quoted" || s === "available"
        ? "ok"
        : s.includes("reject") || s === "declined"
        ? "bad"
        : "warn";
    return <span className={`hydro-admin-badge ${cls}`}>{String(val)}</span>;
  }
  if (val === null || val === undefined || val === "") {
    return <span style={{ color: "#94a3b8" }}>—</span>;
  }
  return String(val);
}

export default function AdminPortal({
  accountUser,
  onAccountChange,
  onBackToSite,
}) {
  const [overview, setOverview] = useState(null);
  const [selectedModel, setSelectedModel] = useState(null);
  const [modelData, setModelData] = useState(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({});
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkAction, setBulkAction] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modalState, setModalState] = useState(null); // { mode: 'create'|'edit', values: {}, pkValue }
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");

  const isAdmin = accountUser?.role === "admin";

  const loadOverview = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError("");
    try {
      const data = await fetchAdminOverviewFromFirestore();
      setOverview(data);
    } catch (err) {
      setError(err.message || "Could not load admin overview.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  const loadModel = useCallback(
    async (modelName, searchTerm = search, activeFilters = filters) => {
      if (!isAdmin || !modelName) return;
      setLoading(true);
      setError("");
      setConfirmDeleteId(null);
      try {
        const data = await fetchAdminModelFromFirestore(modelName, searchTerm, activeFilters);
        setModelData(data);
        setSelectedIds([]);
      } catch (err) {
        setError(err.message || "Could not load records.");
      } finally {
        setLoading(false);
      }
    },
    [isAdmin, search, filters]
  );

  useEffect(() => {
    if (!isAdmin) return undefined;
    const timer = window.setTimeout(() => loadOverview(), 0);
    return () => window.clearTimeout(timer);
  }, [isAdmin, loadOverview]);

  const handleSelectModel = (modelName) => {
    setSelectedModel(modelName);
    setSearch("");
    setFilters({});
    setBulkAction("");
    setNotice("");
    setConfirmDeleteId(null);
    loadModel(modelName, "", {});
  };

  const handleAdminEmailSignIn = async (e) => {
    e.preventDefault();
    setLoginBusy(true);
    setError("");
    try {
      const user = await signInWithEmailPassword(adminEmail, adminPassword);
      if (user?.role !== "admin") {
        throw new Error("Signed in, but this account does not have admin privileges.");
      }
      onAccountChange?.(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Admin sign-in failed.");
    } finally {
      setLoginBusy(false);
    }
  };
  const handleAdminSignIn = async (e) => {
    e.preventDefault();
    setLoginBusy(true);
    setError("");
    try {
      const user = await signInWithGoogleRole("admin");
      if (user?.role !== "admin") {
        throw new Error("Signed in, but this Google account does not have admin privileges.");
      }
      onAccountChange?.(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Admin sign-in failed.");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleSaveModal = async (e) => {
    e.preventDefault();
    if (!modalState || !selectedModel) return;
    setLoading(true);
    setError("");
    try {
      if (modalState.mode === "create") {
        await createAdminRecordInFirestore(selectedModel, modalState.values, accountUser);
      } else {
        await updateAdminRecordInFirestore(selectedModel, modalState.pkValue, modalState.values, accountUser);
      }
      setModalState(null);
      setNotice(
        modalState.mode === "create"
          ? "Record created and logged to audit trail."
          : "Record updated and logged to audit trail."
      );
      await Promise.all([loadOverview(), loadModel(selectedModel)]);
    } catch (err) {
      setError(err.message || "Could not save record.");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRecord = async (pkVal) => {
    if (confirmDeleteId !== pkVal) {
      setConfirmDeleteId(pkVal);
      return;
    }
    setLoading(true);
    setError("");
    try {
      await deleteAdminRecordInFirestore(selectedModel, pkVal, accountUser);
      setConfirmDeleteId(null);
      setNotice(`Deleted record ${pkVal}.`);
      await Promise.all([loadOverview(), loadModel(selectedModel)]);
    } catch (err) {
      setError(err.message || "Could not delete record.");
    } finally {
      setLoading(false);
    }
  };

  const handleBulkRun = async () => {
    if (!bulkAction || selectedIds.length === 0) return;
    setLoading(true);
    setError("");
    try {
      const updated = await runAdminBulkActionInFirestore(
        selectedModel,
        bulkAction,
        selectedIds,
        accountUser
      );
      setNotice(`Bulk action '${bulkAction}' applied to ${updated} record(s).`);
      setBulkAction("");
      await Promise.all([loadOverview(), loadModel(selectedModel)]);
    } catch (err) {
      setError(err.message || "Bulk action failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleSeedSampleData = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await seedSampleHydrogeologyInFirestore(accountUser);
      setNotice(res.message);
      await loadOverview();
    } catch (err) {
      setError(err.message || "Could not initialize sample data.");
    } finally {
      setLoading(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="hydro-admin-shell">
        <div className="hydro-admin-topbar">
          <div className="hydro-admin-brand">
            <ShieldCheck size={22} color="#38bdf8" />
            <h2>HydroAI Administration</h2>
            <span>Control Plane</span>
          </div>
          {onBackToSite && (
            <button type="button" className="hydro-admin-btn" onClick={onBackToSite}>
              <ArrowLeft size={14} /> View Live Site
            </button>
          )}
        </div>
        <div className="hydro-admin-login-box">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
            <Lock size={22} color="#0e8799" />
            <h3 style={{ margin: 0 }}>Administrator Sign In</h3>
          </div>
          <p style={{ fontSize: 13, color: "#475569", marginBottom: 16 }}>
            Sign in with your administrator email and password to manage users,
            boreholes, fault lines, drilling providers, quote requests, platform settings, and audit logs.
            Google sign-in is also available for the bootstrap administrator account.
          </p>
          {error && (
            <div className="hydro-admin-badge bad" style={{ display: "block", padding: 10, marginBottom: 12, borderRadius: 8 }}>
              {error}
            </div>
          )}
          <form onSubmit={handleAdminEmailSignIn}>
            <label style={{ display: "block", fontSize: 12, color: "#334155", marginBottom: 10 }}>
              Administrator email
              <input
                type="email"
                value={adminEmail}
                autoComplete="email"
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@hydroai.local"
                required
                style={{ display: "block", width: "100%", marginTop: 4, padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1" }}
              />
            </label>
            <label style={{ display: "block", fontSize: 12, color: "#334155", marginBottom: 10 }}>
              Password
              <input
                type="password"
                value={adminPassword}
                autoComplete="current-password"
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Your password"
                required
                minLength={12}
                style={{ display: "block", width: "100%", marginTop: 4, padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1" }}
              />
            </label>
            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
              <button type="submit" className="hydro-admin-btn primary" disabled={loginBusy}>
                {loginBusy ? "Signing in..." : "Sign in with email"}
              </button>
            </div>
          </form>
          <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "16px 0 2px", fontSize: 12, color: "#64748b" }}>
            <span style={{ flex: 1, height: 1, background: "#e2e8f0" }} />
            or continue with Google (optional)
            <span style={{ flex: 1, height: 1, background: "#e2e8f0" }} />
          </div>
          <form onSubmit={handleAdminSignIn}>
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <button type="submit" className="hydro-admin-btn" disabled={loginBusy}>
                {loginBusy ? "Signing in..." : "Sign In with Google"}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const groupedModels = (overview?.models || []).reduce((acc, m) => {
    if (!acc[m.group]) acc[m.group] = [];
    acc[m.group].push(m);
    return acc;
  }, {});

  const meta = modelData?.meta;
  const pk = meta?.pk || "id";
  const items = modelData?.items || [];

  return (
    <div className="hydro-admin-shell">
      <div className="hydro-admin-topbar">
        <div className="hydro-admin-brand">
          <ShieldCheck size={22} color="#38bdf8" />
          <h2>HydroAI Site Administration</h2>
          <span>Firestore Database</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12.5, color: "#bae6fd" }}>
            Welcome, <strong>{accountUser.name}</strong> ({accountUser.email})
          </span>
          {onBackToSite && (
            <button type="button" className="hydro-admin-btn" onClick={onBackToSite}>
              <ArrowLeft size={14} /> View Site
            </button>
          )}
        </div>
      </div>

      <div className="hydro-admin-breadcrumbs">
        <button type="button" onClick={() => setSelectedModel(null)}>
          Home
        </button>
        {selectedModel && meta && (
          <>
            <span>›</span>
            <span>{meta.group}</span>
            <span>›</span>
            <strong>{meta.label}</strong>
          </>
        )}
      </div>

      <div className="hydro-admin-layout">
        <aside className="hydro-admin-sidebar">
          <button
            type="button"
            className={`hydro-admin-nav-btn ${!selectedModel ? "active" : ""}`}
            style={{ marginBottom: 12 }}
            onClick={() => setSelectedModel(null)}
          >
            <span>Dashboard Overview</span>
            <Activity size={14} />
          </button>

          {Object.entries(groupedModels).map(([groupName, models]) => (
            <div key={groupName} className="hydro-admin-group">
              <div className="hydro-admin-group-title">{groupName}</div>
              {models.map((m) => (
                <button
                  key={m.name}
                  type="button"
                  className={`hydro-admin-nav-btn ${selectedModel === m.name ? "active" : ""}`}
                  onClick={() => handleSelectModel(m.name)}
                >
                  <span>{m.label}</span>
                  <span className="hydro-admin-count">{m.count}</span>
                </button>
              ))}
            </div>
          ))}
        </aside>

        <main className="hydro-admin-main">
          {error && (
            <div className="hydro-admin-card" style={{ borderColor: "#fecaca", background: "#fef2f2", color: "#991b1b" }}>
              {error}
            </div>
          )}
          {notice && (
            <div className="hydro-admin-card" style={{ borderColor: "#bbf7d0", background: "#f0fdf4", color: "#166534" }}>
              {notice}
            </div>
          )}

          {!selectedModel ? (
            <>
              <div className="hydro-admin-kpis">
                <div className="hydro-admin-kpi">
                  <span>Registered Users</span>
                  <strong>{overview?.counts?.users ?? 0}</strong>
                </div>
                <div className="hydro-admin-kpi">
                  <span>Borehole Records</span>
                  <strong>{overview?.counts?.boreholes ?? 0}</strong>
                </div>
                <div className="hydro-admin-kpi">
                  <span>Drilling Providers</span>
                  <strong>{overview?.counts?.providers ?? 0}</strong>
                </div>
                <div className="hydro-admin-kpi">
                  <span>Quote Requests</span>
                  <strong>{overview?.counts?.quotes ?? 0}</strong>
                </div>
                <div className="hydro-admin-kpi">
                  <span>Evidence Logs</span>
                  <strong>{overview?.counts?.evidence ?? 0}</strong>
                </div>
              </div>

              <div className="hydro-admin-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8, flexWrap: "wrap" }}>
                  <h3 style={{ margin: 0, fontSize: 16 }}>Model Administration Registry</h3>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {!overview?.is_seeded && (
                      <button type="button" className="hydro-admin-btn primary" onClick={handleSeedSampleData} disabled={loading}>
                        <Database size={14} /> Seed Sample Data
                      </button>
                    )}
                    <button type="button" className="hydro-admin-btn" onClick={loadOverview} disabled={loading}>
                      <RefreshCw size={14} /> Refresh
                    </button>
                  </div>
                </div>
                <div className="hydro-admin-table-wrap">
                  <table className="hydro-admin-table">
                    <thead>
                      <tr>
                        <th>Group</th>
                        <th>Model</th>
                        <th>Records</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(overview?.models || []).map((m) => (
                        <tr key={m.name}>
                          <td>{m.group}</td>
                          <td>
                            <strong>{m.label}</strong>
                          </td>
                          <td>{m.count}</td>
                          <td>
                            <button
                              type="button"
                              className="hydro-admin-btn"
                              onClick={() => handleSelectModel(m.name)}
                            >
                              <Database size={13} /> Manage
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="hydro-admin-card">
                <h3 style={{ margin: "0 0 12px", fontSize: 16 }}>Recent Admin Actions</h3>
                {(overview?.recent_actions || []).length === 0 ? (
                  <p style={{ fontSize: 13, color: "#64748b", margin: 0 }}>
                    No admin actions recorded yet. Create, edit, or verify a record to see live audit logs.
                  </p>
                ) : (
                  <div className="hydro-admin-table-wrap">
                    <table className="hydro-admin-table">
                      <thead>
                        <tr>
                          <th>Actor</th>
                          <th>Action</th>
                          <th>Model</th>
                          <th>ID</th>
                          <th>Timestamp</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.recent_actions.map((log) => (
                          <tr key={log.id}>
                            <td>{log.actor_email}</td>
                            <td>
                              <span className="hydro-admin-badge warn">{log.action}</span>
                            </td>
                            <td>{log.entity_type}</td>
                            <td>{log.entity_id || "—"}</td>
                            <td>{log.created_at}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="hydro-admin-card">
              <div className="hydro-admin-toolbar">
                <div>
                  <h3 style={{ margin: 0, fontSize: 18 }}>
                    Select {meta?.singular || selectedModel} to change
                  </h3>
                  <span style={{ fontSize: 12, color: "#64748b" }}>
                    {modelData?.total ?? 0} total record(s)
                  </span>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="hydro-admin-btn"
                    onClick={() => loadModel(selectedModel)}
                    disabled={loading}
                  >
                    <RefreshCw size={14} /> Refresh
                  </button>
                  {meta?.creatable && (
                    <button
                      type="button"
                      className="hydro-admin-btn primary"
                      onClick={() => {
                        const initial = {};
                        (meta.fields || []).forEach((f) => {
                          if (!f.readOnly && f.default !== undefined) {
                            initial[f.name] = f.default;
                          }
                        });
                        setModalState({ mode: "create", values: initial, pkValue: null });
                      }}
                    >
                      <Plus size={14} /> Add {meta?.singular}
                    </button>
                  )}
                </div>
              </div>

              <div className="hydro-admin-toolbar" style={{ background: "#f8fafc", padding: 10, borderRadius: 10 }}>
                <div className="hydro-admin-search">
                  <input
                    type="text"
                    placeholder={`Search ${meta?.label}...`}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") loadModel(selectedModel, search, filters);
                    }}
                  />
                  <button
                    type="button"
                    className="hydro-admin-btn"
                    onClick={() => loadModel(selectedModel, search, filters)}
                  >
                    <Search size={14} /> Search
                  </button>
                </div>

                {Object.entries(meta?.filters || {}).map(([fKey, fOptions]) => (
                  <select
                    key={fKey}
                    className="hydro-admin-select"
                    style={{ width: "auto", minWidth: 140 }}
                    value={filters[fKey] || ""}
                    onChange={(e) => {
                      const next = { [fKey]: e.target.value };
                      setFilters(next);
                      loadModel(selectedModel, search, next);
                    }}
                  >
                    <option value="">All {fKey}</option>
                    {fOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ))}
              </div>

              {(meta?.bulk_actions || []).length > 0 && (
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
                  <CheckSquare size={15} color="#475569" />
                  <select
                    className="hydro-admin-select"
                    style={{ width: "auto", minWidth: 180 }}
                    value={bulkAction}
                    onChange={(e) => setBulkAction(e.target.value)}
                  >
                    <option value="">--------- Bulk Action ---------</option>
                    {meta.bulk_actions.map((act) => (
                      <option key={act} value={act}>
                        {act}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="hydro-admin-btn"
                    disabled={!bulkAction || selectedIds.length === 0}
                    onClick={handleBulkRun}
                  >
                    Go ({selectedIds.length} selected)
                  </button>
                </div>
              )}

              <div className="hydro-admin-table-wrap">
                <table className="hydro-admin-table">
                  <thead>
                    <tr>
                      {(meta?.bulk_actions || []).length > 0 && (
                        <th style={{ width: 34 }}>
                          <input
                            type="checkbox"
                            checked={items.length > 0 && selectedIds.length === items.length}
                            onChange={(e) =>
                              setSelectedIds(e.target.checked ? items.map((r) => r[pk]) : [])
                            }
                          />
                        </th>
                      )}
                      {(meta?.fields || [])
                        .filter((f) => !f.writeOnly)
                        .map((f) => (
                          <th key={f.name}>{f.label}</th>
                        ))}
                      {meta?.editable && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row) => {
                      const rowId = row[pk];
                      return (
                        <tr key={String(rowId)}>
                          {(meta?.bulk_actions || []).length > 0 && (
                            <td>
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(rowId)}
                                onChange={(e) =>
                                  setSelectedIds((prev) =>
                                    e.target.checked
                                      ? [...prev, rowId]
                                      : prev.filter((x) => x !== rowId)
                                  )
                                }
                              />
                            </td>
                          )}
                          {(meta?.fields || [])
                            .filter((f) => !f.writeOnly)
                            .map((f) => (
                              <td key={f.name} title={String(row[f.name] ?? "")}>
                                {renderCellBadge(f.name, row[f.name])}
                              </td>
                            ))}
                          {meta?.editable && (
                            <td>
                              <div style={{ display: "flex", gap: 6 }}>
                                <button
                                  type="button"
                                  className="hydro-admin-btn"
                                  style={{ padding: "4px 8px", fontSize: 12 }}
                                  onClick={() =>
                                    setModalState({
                                      mode: "edit",
                                      values: { ...row },
                                      pkValue: rowId,
                                    })
                                  }
                                >
                                  <Edit3 size={12} /> Edit
                                </button>
                                {selectedModel !== "settings" && (
                                  <button
                                    type="button"
                                    className="hydro-admin-btn danger"
                                    style={{ padding: "4px 8px", fontSize: 12 }}
                                    onClick={() => handleDeleteRecord(rowId)}
                                  >
                                    <Trash2 size={12} />
                                    {confirmDeleteId === rowId ? " Confirm?" : ""}
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {items.length === 0 && (
                      <tr>
                        <td colSpan={12} style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                          No records match the current search/filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {modalState && meta && (
        <div className="hydro-admin-modal-backdrop" onClick={() => setModalState(null)}>
          <div className="hydro-admin-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>
                {modalState.mode === "create" ? `Add ${meta.singular}` : `Edit ${meta.singular} #${modalState.pkValue}`}
              </h3>
              <Sliders size={18} color="#0e8799" />
            </div>

            <form onSubmit={handleSaveModal}>
              {meta.fields
                .filter((f) => !(f.readOnly && modalState.mode === "create"))
                .map((f) => {
                  const val = modalState.values[f.name];
                  if (f.readOnly) {
                    return (
                      <div key={f.name} className="hydro-admin-field">
                        <label>{f.label}</label>
                        <input type="text" value={val ?? ""} disabled />
                      </div>
                    );
                  }
                  if (f.type === "boolean") {
                    return (
                      <div key={f.name} className="hydro-admin-field" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <input
                          type="checkbox"
                          style={{ width: "auto" }}
                          checked={Boolean(val)}
                          onChange={(e) =>
                            setModalState((prev) => ({
                              ...prev,
                              values: { ...prev.values, [f.name]: e.target.checked },
                            }))
                          }
                        />
                        <label style={{ margin: 0 }}>{f.label}</label>
                      </div>
                    );
                  }
                  if (f.type === "select") {
                    return (
                      <div key={f.name} className="hydro-admin-field">
                        <label>{f.label}</label>
                        <select
                          value={val ?? f.options?.[0] ?? ""}
                          onChange={(e) =>
                            setModalState((prev) => ({
                              ...prev,
                              values: { ...prev.values, [f.name]: e.target.value },
                            }))
                          }
                        >
                          {(f.options || []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  }
                  if (f.type === "textarea") {
                    return (
                      <div key={f.name} className="hydro-admin-field">
                        <label>{f.label}</label>
                        <textarea
                          rows={3}
                          value={val ?? ""}
                          onChange={(e) =>
                            setModalState((prev) => ({
                              ...prev,
                              values: { ...prev.values, [f.name]: e.target.value },
                            }))
                          }
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={f.name} className="hydro-admin-field">
                      <label>{f.label}</label>
                      <input
                        type={f.type || "text"}
                        step={f.step}
                        required={f.required && !(f.type === "password" && modalState.mode === "edit")}
                        value={val ?? ""}
                        onChange={(e) =>
                          setModalState((prev) => ({
                            ...prev,
                            values: { ...prev.values, [f.name]: e.target.value },
                          }))
                        }
                      />
                    </div>
                  );
                })}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
                <button type="button" className="hydro-admin-btn" onClick={() => setModalState(null)}>
                  Cancel
                </button>
                <button type="submit" className="hydro-admin-btn primary" disabled={loading}>
                  {loading ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
