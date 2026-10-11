"use client";

import { useEffect } from "react";

export default function DeploymentsPage() {
  useEffect(() => {
    window.location.replace("/code?view=deploy");
  }, []);

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        background: "#000",
        color: "#ededed",
        fontFamily: "Arial, sans-serif",
      }}
    >
      Opening the Deployer workspace…
    </main>
  );
}
