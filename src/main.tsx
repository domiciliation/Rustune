import "@fontsource-variable/inter/opsz.css";
import "@fontsource/figtree/latin-400.css";
import "@fontsource/figtree/latin-500.css";
import "@fontsource/figtree/latin-600.css";
import "@fontsource/figtree/latin-700.css";
import "@fontsource/figtree/latin-900.css";
import "@fontsource/figtree/latin-800.css";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { qc } from "./api";
import App from "./App";
import "./styles.css";

async function start() {
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) (await import("./mock")).installMock();
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={qc}>
      <App />
    </QueryClientProvider>,
  );
}
start();
