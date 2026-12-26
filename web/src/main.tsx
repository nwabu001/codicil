import "@fontsource-variable/besley";
import "@fontsource-variable/public-sans";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { SessionProvider } from "./session";
import { isLocal } from "./chain";

if (import.meta.env.DEV && isLocal) (await import("./devWallet")).installDevWallet();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SessionProvider>
      <App />
    </SessionProvider>
  </StrictMode>,
);
