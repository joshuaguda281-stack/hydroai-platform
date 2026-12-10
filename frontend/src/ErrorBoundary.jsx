import React from "react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    let displayMessage = "An unexpected application error occurred.";
    if (error instanceof Error) {
      try {
        const parsed = JSON.parse(error.message);
        if (parsed && parsed.error) {
          displayMessage = `Data access error (${parsed.operationType || "operation"}): ${parsed.error}`;
        } else {
          displayMessage = error.message;
        }
      } catch {
        displayMessage = error.message || displayMessage;
      }
    }
    return { hasError: true, message: displayMessage };
  }

  componentDidCatch(error, errorInfo) {
    console.error("HydroAI ErrorBoundary caught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            background: "#edf2f6",
            color: "#172b3d",
            fontFamily: "DM Sans, Inter, system-ui, sans-serif",
          }}
        >
          <div
            style={{
              maxWidth: "480px",
              width: "100%",
              background: "#ffffff",
              border: "1px solid #cbd5e1",
              borderRadius: "12px",
              padding: "24px",
              boxShadow: "0 10px 25px rgba(15, 23, 42, 0.08)",
            }}
          >
            <h2 style={{ margin: "0 0 8px", fontSize: "19px", color: "#0f172a" }}>
              Something went wrong
            </h2>
            <p style={{ margin: "0 0 16px", fontSize: "13.5px", color: "#475569", lineHeight: 1.5 }}>
              {this.state.message}
            </p>
            <div style={{ display: "flex", gap: "10px" }}>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: "" })}
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0284c7",
                  color: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Reload page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
