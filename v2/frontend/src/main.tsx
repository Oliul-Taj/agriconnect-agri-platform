import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { KitProvider } from "./kit/ui";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <KitProvider>
      <App />
    </KitProvider>
  </React.StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
