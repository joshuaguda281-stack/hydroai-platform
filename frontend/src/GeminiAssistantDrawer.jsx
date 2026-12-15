import React, { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  Send,
  X,
  Minimize2,
  Maximize2,
  MapPin,
  ExternalLink,
  Trash2,
  Zap,
} from "lucide-react";
import { AI_ROLES } from "./hydroAdvisorConfig.js";
import { AdvisorMessageList } from "./hydroAdvisorShared.jsx";
import "./ai-dashboard.css";

export default function GeminiAssistantDrawer({
  roles = AI_ROLES,
  selectedRole = AI_ROLES[0],
  onSelectRole,
  messages = [],
  isLoading = false,
  engineLabel = "Hydro-Core Spatial AI",
  onSendMessage,
  onClearChat,
  coords,
  area,
  report,
  briefing,
  isOpen,
  onClose,
  onToggleOpen,
  onOpenDashboard,
  hiddenLauncher = false,
}) {
  const [input, setInput] = useState("");
  const [isExpanded, setIsExpanded] = useState(false);
  const chatBottomRef = useRef(null);

  useEffect(() => {
    if (isOpen && chatBottomRef.current) {
      chatBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isLoading, isOpen]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading || !onSendMessage) return;
    setInput("");
    onSendMessage(trimmed);
  };

  const hitPct =
    report?.hit_probability_pct ??
    (report?.hit_probability != null
      ? Math.round(report.hit_probability * 100)
      : briefing?.metrics?.hitProbabilityPct ?? null);

  const RoleIcon = selectedRole.icon;

  return (
    <>
      {/* Floating Launcher Button (hidden when already viewing the AI Dashboard) */}
      {!isOpen && !hiddenLauncher && (
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label="Open Unified HydroAI Advisor"
          className="hydro-drawer-launcher"
        >
          <span className="hydro-drawer-launcher__pulse">
            <Sparkles size={17} />
            <span className="hydro-drawer-launcher__dot" />
          </span>
          <span>{selectedRole.name} · AI Advisor</span>
          <span className="hydro-drawer-launcher__tag">Live</span>
        </button>
      )}

      {/* Dockable Slide-Over Unified Advisor Drawer */}
      {isOpen && (
        <>
          <div className="hydro-drawer-backdrop" onClick={onClose} aria-hidden="true" />
          <aside
            className={`hydro-drawer-panel ${isExpanded ? "is-expanded" : ""}`}
            aria-label="Unified HydroAI Advisor Drawer"
          >
            {/* Header */}
            <header className="hydro-drawer-header">
              <div className="hydro-drawer-header__identity">
                <div className="hydro-drawer-header__avatar">
                  <RoleIcon size={18} />
                </div>
                <div className="hydro-drawer-header__title">
                  <h3>
                    <span>{selectedRole.name}</span>
                    <span className="hydro-drawer-header__badge">{selectedRole.badge}</span>
                  </h3>
                  <p>
                    {selectedRole.title} · {engineLabel}
                  </p>
                </div>
              </div>

              <div className="hydro-drawer-header__actions">
                {onOpenDashboard && (
                  <button
                    type="button"
                    onClick={onOpenDashboard}
                    className="hydro-drawer-dash-btn"
                    title="Open the full AI Dashboard with this exact conversation"
                  >
                    <span>AI Dashboard</span>
                    <ExternalLink size={11} />
                  </button>
                )}
                {onClearChat && (
                  <button
                    type="button"
                    onClick={onClearChat}
                    className="hydro-icon-btn"
                    title="Reset conversation"
                    aria-label="Reset conversation"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsExpanded((v) => !v)}
                  className="hydro-icon-btn"
                  title={isExpanded ? "Collapse width" : "Expand width"}
                  aria-label={isExpanded ? "Collapse width" : "Expand width"}
                >
                  {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="hydro-icon-btn"
                  title="Close drawer"
                  aria-label="Close drawer"
                >
                  <X size={16} />
                </button>
              </div>
            </header>

            {/* Shared Role Switcher */}
            <div className="hydro-drawer-roles" role="tablist" aria-label="Advisor Specialists">
              {roles.map((role) => {
                const active = selectedRole.id === role.id;
                const Icon = role.icon;
                return (
                  <button
                    key={role.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectRole && onSelectRole(role)}
                    className={`hydro-role-pill ${active ? "is-active" : ""}`}
                  >
                    <Icon size={13} />
                    <span>{role.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Site Context Strip */}
            <div className="hydro-drawer-context">
              <div className="hydro-drawer-context__site">
                <MapPin size={12} color="#38bdf8" style={{ flexShrink: 0 }} />
                <span>{area || "Active Site"}</span>
                <span className="hydro-drawer-context__coords">
                  ({Number(coords.lat).toFixed(4)}, {Number(coords.lng).toFixed(4)})
                </span>
              </div>
              {hitPct !== null && (
                <span className="hydro-drawer-context__coords">Hit {hitPct}%</span>
              )}
            </div>

            {/* Unified Conversation Thread */}
            <div className="hydro-drawer-messages">
              <AdvisorMessageList
                messages={messages}
                selectedRole={selectedRole}
                isLoading={isLoading}
                bottomRef={chatBottomRef}
                loadingText="Analyzing rift geological models..."
              />
            </div>

            {/* Quick Prompt Chips */}
            <div className="hydro-drawer-prompts">
              <div className="hydro-drawer-prompts__label">
                <Zap size={11} color="#38bdf8" />
                <span>Recommended Prompts:</span>
              </div>
              <div className="hydro-drawer-prompts__list">
                {selectedRole.prompts.map((promptText, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={isLoading}
                    onClick={() => onSendMessage && onSendMessage(promptText)}
                    className="hydro-prompt-chip"
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>

            {/* Input Form */}
            <form onSubmit={handleSubmit} className="hydro-chat-form">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Ask ${selectedRole.name} about geology, VES, or drilling...`}
                disabled={isLoading}
                className="hydro-chat-input"
              />
              <button
                type="submit"
                disabled={isLoading || !input.trim()}
                aria-label="Send message"
                className="hydro-chat-send"
              >
                <Send size={15} />
              </button>
            </form>
          </aside>
        </>
      )}
    </>
  );
}
