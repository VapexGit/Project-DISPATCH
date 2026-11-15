import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/global.css";
import { startupTarget } from "./startup";
import { windowProject } from "./window-project";

const startup = startupTarget(location.search, windowProject());

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App startup={startup} />
  </StrictMode>,
);
