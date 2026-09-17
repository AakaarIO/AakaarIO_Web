// components/sections/GenerationWorkflow.js

"use client";

import React, { useEffect, useState } from "react";


const phases = [
  { title: 'User AI\nDialogue', phase: 'Phase-01', top: '18%', left: '50%' },
  { title: 'Blueprint\nAgent', phase: 'Phase-02', top: '30%', left: '78%' },
  { title: 'Frontend\nAgent', phase: 'Phase-03', top: '58%', left: '78%' },
  { title: 'Backend\nAgent', phase: 'Phase-04', top: '78%', left: '50%' },
  { title: 'Connect\nAgent', phase: 'Phase-05', top: '58%', left: '22%' },
  { title: 'Deploy\nAgent', phase: 'Phase-06', top: '30%', left: '22%' },
];

const orbitDots = [
  { top: '5%', left: '50%' },
  { top: '18%', left: '83%' },
  { top: '50%', left: '100%' },
  { top: '77%', left: '92%' },
  { top: '98%', left: '50%' },
  { top: '86%', left: '17%' },
  { top: '50%', left: '1%' },
  { top: '18%', left: '17%' },
];
export default function GenerationWorkflow() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkScreen = () => {
      setIsMobile(window.innerWidth < 768);
    };

    checkScreen();

    window.addEventListener("resize", checkScreen);

    return () => window.removeEventListener("resize", checkScreen);
  }, []);

  return (
    <div
      style={{
        minHeight: isMobile ? "30vh" : "82vh",
        overflow: "hidden",
        // background: "#050505",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: isMobile ? "60px 12px" : "0px 20px",
      }}
    >
      {/* Background Glow */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          // background:
          //   "radial-gradient(circle at center, rgba(255,115,0,0.28), transparent 42%)",
        }}
      />

      {/* Side Glow */}
      <div
        style={{
          position: "absolute",
          left: "-120px",
          top: 0,
          width: isMobile ? "160px" : "280px",
          height: "100%",
          background:
            "radial-gradient(circle, rgba(255,115,0,0.22), transparent 70%)",
          filter: "blur(90px)",
        }}
      />

      <div
        style={{
          position: "absolute",
          right: "-120px",
          bottom: 0,
          width: isMobile ? "160px" : "280px",
          height: "100%",
          background:
            "radial-gradient(circle, rgba(255,115,0,0.18), transparent 70%)",
          filter: "blur(90px)",
        }}
      />

      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: isMobile ? "360px" : "760px",
          height: isMobile ? "360px" : "760px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          marginTop: isMobile ? "60px" : "140px",
        }}
      >
        {/* Title */}
        <h1
          style={{
            position: "absolute",
            top: isMobile ? "-50px" : "-40px",
            left: "50%",
            transform: "translateX(-50%)",
            color: "#fff",
            fontSize: isMobile ? "28px" : "38px",
            fontWeight: 300,
            letterSpacing: "-1px",
            zIndex: 30,
            whiteSpace: "nowrap",
          }}
        >
          Generation{" "}
          <span style={{ color: "#ff7300" }}>
            Workflow.
          </span>
        </h1>

        {/* Outer Circle */}
        <div
          style={{
            top: isMobile ? "18px" : "36px",
            position: "absolute",
            width: "100%",
            height: "94%",
            borderRadius: "50%",
            border: isMobile
              ? "3px solid rgba(255,255,255,0.75)"
              : "5px solid rgba(255,255,255,0.75)",
          }}
        />

        {/* Inner Circle */}
        <div
          style={{
            position: "absolute",
            width: "56%",
            height: "56%",
            borderRadius: "50%",
            border: "1px solid rgba(255,255,255,0.55)",
          }}
        />

        {/* Orbit Dots */}
        {orbitDots.map((dot, index) => (
          <div
            key={index}
            style={{
              position: "absolute",
              width: isMobile ? "28px" : "48px",
              height: isMobile ? "28px" : "48px",
              borderRadius: "50%",
              background:
                "linear-gradient(135deg, rgba(255,255,255,0.65), #444, #000)",
              boxShadow: "0 0 18px rgba(255,255,255,0.12)",
              transform: "translate(-50%, -50%)",
              top: dot.top,
              left: dot.left,
            }}
          />
        ))}

        {/* Center Logo */}
        <div>
          <div>
            <img src="/assets/logoA.png" alt="" style={{
              width: isMobile ? "80px" : "130px",
              height: isMobile ? "80px" : "130px",
              borderRadius: "50%",

            }} />
          </div>
        </div>

        {/* Cards */}
        {phases.map((item, index) => (
          <div
            key={index}
            style={{
              position: "absolute",
              zIndex: 10,
              width: isMobile ? "70px" : "160px",
              padding: isMobile ? "10px" : "16px",
              borderRadius: isMobile ? "16px" : "22px",
              border: "1px solid rgba(255,255,255,0.16)",
              background: "rgba(255,255,255,0.10)",
              backdropFilter: "blur(18px)",
              boxShadow: "0 8px 24px rgba(255,255,255,0.04)",
              transform: "translate(-50%, -50%)",
              top: item.top,
              left: item.left,
            }}
          >
            <p
              style={{
                color: "#ff7300",
                fontSize: isMobile ? "7px" : "10px",
                marginBottom: "8px",
                fontWeight: 600,
              }}
            >
              {item.phase}
            </p>

            <h3
              style={{
                color: "#fff",
                fontSize: isMobile ? "11px" : "17px",
                lineHeight: "1.35",
                whiteSpace: "pre-line",
                fontWeight: 300,
              }}
            >
              {item.title}
            </h3>

          </div>

        ))}

      </div>

    </div>

  );
}