import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@react-spectrum/s2/page.css";
import "./global.css";
import { App } from "./App";
import { ColorSchemeProvider } from "./contexts/ColorSchemeContext";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ColorSchemeProvider>
      <App />
    </ColorSchemeProvider>
  </StrictMode>,
);
