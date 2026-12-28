import React from "react";
import ReactDOM from "react-dom/client";
import SplitScreenSandboxDashboard from "./components/SplitScreenSandboxDashboard.jsx";

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || "";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <SplitScreenSandboxDashboard apiBaseUrl={apiBaseUrl} />
  </React.StrictMode>
);
