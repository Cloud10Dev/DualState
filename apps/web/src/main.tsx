import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("DualState could not find its app root.");

createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
