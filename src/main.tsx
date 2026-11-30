import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
// Preserve the established cascade: base, shared refinements, then feature overrides.
import "./styles.css";
import "./refinements.css";
import "./features/overview/overview.css";
import "./features/health/health.css";
import "./features/health/health-details.css";
import "./features/auth/login.css";
import "./features/trips/trips.css";
import "./features/location/location.css";
import "./app/header.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
