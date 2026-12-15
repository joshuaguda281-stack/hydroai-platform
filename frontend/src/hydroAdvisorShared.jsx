import React from "react";
import { Activity, ExternalLink, MapPin, Star } from "lucide-react";

function formatInlineMarkdown(text) {
  const parts = String(text || "").split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="hydro-md-strong">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={idx} className="hydro-md-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

export function AdvisorMarkdown({ content }) {
  if (!content) return null;
  const lines = String(content).split("\n");

  return (
    <div className="hydro-md">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} style={{ height: 4 }} />;

        if (trimmed.startsWith("### ")) {
          return <h4 key={i}>{trimmed.replace(/^###\s+/, "")}</h4>;
        }
        if (trimmed.startsWith("## ")) {
          return <h3 key={i}>{trimmed.replace(/^##\s+/, "")}</h3>;
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={i} className="hydro-md-bullet">
              <span className="hydro-md-bullet__dot">•</span>
              <div>{formatInlineMarkdown(trimmed.replace(/^[-*]\s+/, ""))}</div>
            </div>
          );
        }
        const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={i} className="hydro-md-bullet">
              <span className="hydro-md-num">{numMatch[1]}.</span>
              <div>{formatInlineMarkdown(numMatch[2])}</div>
            </div>
          );
        }
        return <p key={i}>{formatInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export function GroundedPlaceCard({ place }) {
  if (!place) return null;

  return (
    <a
      href={place.uri || "#"}
      target={place.uri ? "_blank" : undefined}
      rel={place.uri ? "noopener noreferrer" : undefined}
      className="hydro-grounded-card"
    >
      <div className="hydro-grounded-card__head">
        <span>{place.title || "Geospatial Reference"}</span>
        {place.uri && <ExternalLink size={12} color="#38bdf8" style={{ flexShrink: 0 }} />}
      </div>
      {place.address && <p className="hydro-grounded-card__sub">{place.address}</p>}
      {(place.rating || place.reviewsCount) && (
        <div className="hydro-grounded-card__rating">
          {place.rating && (
            <span className="hydro-grounded-card__stars">
              <Star size={11} fill="currentColor" />
              {Number(place.rating).toFixed(1)}
            </span>
          )}
          {place.reviewsCount && <span>({place.reviewsCount} reviews)</span>}
        </div>
      )}
      {Array.isArray(place.reviewSnippets) && place.reviewSnippets.length > 0 && (
        <span className="hydro-grounded-card__note">"{place.reviewSnippets[0]}"</span>
      )}
    </a>
  );
}

export function AdvisorMessageList({
  messages,
  selectedRole,
  isLoading,
  bottomRef,
  loadingText = "Synthesizing borehole logs, fault lineaments & hydrogeology...",
}) {
  return (
    <>
      {messages.map((msg) => {
        if (msg.sender === "system") {
          return (
            <div
              key={msg.id}
              className={`hydro-msg-system ${msg.isError ? "is-error" : ""}`}
            >
              {msg.text}
            </div>
          );
        }

        const isUser = msg.sender === "user";
        return (
          <div
            key={msg.id}
            className={`hydro-msg-group ${isUser ? "is-user" : "is-ai"}`}
          >
            <div className="hydro-msg-meta">
              <span>{isUser ? "You" : msg.roleName || selectedRole.name}</span>
              <span>{msg.timestamp}</span>
            </div>

            <div className={`hydro-msg-bubble ${isUser ? "is-user" : "is-ai"}`}>
              {isUser ? (
                <p>{msg.text}</p>
              ) : (
                <AdvisorMarkdown content={msg.text} />
              )}

              {!isUser && Array.isArray(msg.places) && msg.places.length > 0 && (
                <div className="hydro-grounded-section">
                  <div className="hydro-grounded-title">
                    <MapPin size={11} />
                    <span>Grounded Boreholes &amp; Contractors ({msg.places.length})</span>
                  </div>
                  <div className="hydro-grounded-grid">
                    {msg.places.map((p, idx) => (
                      <GroundedPlaceCard key={idx} place={p} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}

      {isLoading && (
        <div className="hydro-msg-group is-ai">
          <div className="hydro-msg-meta">
            <span>{selectedRole.name} is calculating...</span>
          </div>
          <div className="hydro-typing-indicator">
            <Activity size={14} className="ai-pulse" />
            <span>{loadingText}</span>
          </div>
        </div>
      )}

      <div ref={bottomRef} />
    </>
  );
}
