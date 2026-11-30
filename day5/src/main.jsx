import React from "react";
import { createRoot } from "react-dom/client";
import ApplicationDashboard from "./components/ApplicationDashboard.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ApplicationDashboard />
  </React.StrictMode>,
);
