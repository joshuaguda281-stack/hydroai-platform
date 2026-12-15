import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import ErrorBoundary from "./ErrorBoundary.jsx";
import "./index.css";
import "leaflet/dist/leaflet.css";

// Google Maps Platform Quota Defense — Tier 1 Global Listener
if (typeof window !== "undefined") {
  const origConsoleError = console.error;
  console.error = function (...args) {
    const msg = args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ");
    if (
      msg.includes("OverQuotaMapError") ||
      msg.includes("QuotaExceededError") ||
      msg.includes("BillingNotEnabledMapError")
    ) {
      window.dispatchEvent(new CustomEvent("gmp-quota-exceeded", { detail: { message: msg } }));
    }
    origConsoleError.apply(console, args);
  };
  window.gm_authFailure = function () {
    window.dispatchEvent(
      new CustomEvent("gmp-quota-exceeded", {
        detail: { message: "Google Maps Authentication or Quota Error" }
      })
    );
  };
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);