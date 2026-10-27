import { useState, useEffect, useRef, useCallback } from "react";

const HERO_IMG = "/hero.jpeg";
const BOTTOM_IMG = "/hero.jpeg";
const FONTS_URL = "https://fonts.googleapis.com/css2?family=DM+Mono:wght@300;400;500&family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;1,300;1,400&display=swap";

// ── SMOOTH SCROLL ENGINE ──────────────────────────────────────────────────────
function useSmoothScroll(factor) {
  const lerpFactor = factor || 0.068;
  const currentY = useRef(0);
  const targetY = useRef(0);
  const rafId = useRef(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    
    const setHeight = () => { document.body.style.height = wrap.scrollHeight + "px"; };
    setHeight();
    const ro = new ResizeObserver(setHeight);
    ro.observe(wrap);

    const onWheel = (e) => {
      e.preventDefault();
      targetY.current += e.deltaY * 0.85;
      targetY.current = Math.max(0, Math.min(targetY.current, document.body.scrollHeight - window.innerHeight));
    };

    window.addEventListener("wheel", onWheel, { passive: false });

    const tick = () => {
      currentY.current += (targetY.current - currentY.current) * lerpFactor;
      if (Math.abs(targetY.current - currentY.current) < 0.05) currentY.current = targetY.current;
      wrap.style.transform = `translateY(${-currentY.current}px)`;
      window._smoothY = currentY.current;
      rafId.current = requestAnimationFrame(tick);
    };
    rafId.current = requestAnimationFrame(tick);

    const onKeyDown = (e) => {
      const d = { ArrowDown: 110, ArrowUp: -110, PageDown: window.innerHeight * 0.82, PageUp: -window.innerHeight * 0.82, End: 999999, Home: -999999 };
      if (d[e.key]) { 
        e.preventDefault(); 
        targetY.current = Math.max(0, Math.min(targetY.current + d[e.key], document.body.scrollHeight - window.innerHeight)); 
      }
    };
    window.addEventListener("keydown", onKeyDown);

    let touchStartY = 0;
    const onTouchStart = (e) => { touchStartY = e.touches[0].clientY; };
    const onTouchMove = (e) => {
      const dy = touchStartY - e.touches[0].clientY;
      touchStartY = e.touches[0].clientY;
      targetY.current = Math.max(0, Math.min(targetY.current + dy * 1.15, document.body.scrollHeight - window.innerHeight));
    };
    
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });

    return () => {
      ro.disconnect();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      cancelAnimationFrame(rafId.current);
      document.body.style.height = "";
    };
  }, [lerpFactor]);

  return { wrapRef, currentY, targetY };
}

function useScrollProgress(currentY) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let raf;
    const update = () => {
      const max = document.body.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? (currentY.current / max) * 100 : 0);
      raf = requestAnimationFrame(update);
    };
    raf = requestAnimationFrame(update);
    return () => cancelAnimationFrame(raf);
  }, [currentY]);
  return progress;
}

function useViewport() {
  const [vp, setVp] = useState({ w: 1200, h: 800 });
  useEffect(() => {
    const update = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return vp;
}

function useInView(threshold) {
  const t = threshold || 0.08;
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const obs = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setInView(true);
    }, { threshold: t });
    if (ref.current) obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);
  return [ref, inView];
}

function useWaitlistCounter() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let isMounted = true;

    const fetchCount = async () => {
      try {
        const response = await fetch('https://quiet-pup-summary.ngrok-free.app/api/emails');
        if (response.ok) {
          const data = await response.json();
          if (isMounted && data.emails) {
            setCount(data.emails.length);
          }
        }
      } catch (error) {
        console.error('Failed to fetch waitlist count:', error);
      }
    };

    fetchCount();
    const interval = setInterval(fetchCount, 15000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  return count;
}

function useParallax(speed, currentY) {
  const ref = useRef(null);
  const offset = useRef(0);
  useEffect(() => {
    let raf;
    const tick = () => {
      const y = currentY ? currentY.current : (window._smoothY || 0);
      const el = ref.current;
      if (el) {
        offset.current += (y * speed - offset.current) * 0.07;
        el.style.transform = `translateY(${offset.current}px)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speed, currentY]);
  return ref;
}

// ── COMPONENTS ────────────────────────────────────────────────────────────────
function PremiumCursor() {
  const outerRef = useRef(null);
  const innerRef = useRef(null);
  const pos = useRef({ x: -100, y: -100 });
  const target = useRef({ x: -100, y: -100 });
  const scale = useRef(1);
  const scaleT = useRef(1);
  const opacity = useRef(0);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => { setIsMobile(window.innerWidth < 768 || "ontouchstart" in window); }, []);

  useEffect(() => {
    if (isMobile) return;
    const move = (e) => { target.current = { x: e.clientX, y: e.clientY }; opacity.current = 1; };
    const over = (e) => { if (e.target.closest("button,a,[data-magnetic]")) scaleT.current = 1.8; };
    const out = () => { scaleT.current = 1; };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseover", over);
    window.addEventListener("mouseout", out);
    
    let raf;
    const tick = () => {
      pos.current.x += (target.current.x - pos.current.x) * 0.11;
      pos.current.y += (target.current.y - pos.current.y) * 0.11;
      scale.current += (scaleT.current - scale.current) * 0.12;
      
      if (outerRef.current) {
        outerRef.current.style.transform = `translate(${pos.current.x - 20}px, ${pos.current.y - 20}px) scale(${scale.current})`;
        outerRef.current.style.opacity = String(opacity.current);
      }
      if (innerRef.current) {
        innerRef.current.style.transform = `translate(${target.current.x - 3}px, ${target.current.y - 3}px)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseover", over);
      window.removeEventListener("mouseout", out);
      cancelAnimationFrame(raf);
    };
  }, [isMobile]);

  if (isMobile) return null;
  return (
    <>
      <div ref={outerRef} style={{ position: "fixed", width: 40, height: 40, borderRadius: "50%", border: "1px solid rgba(255,140,0,0.6)", pointerEvents: "none", zIndex: 99999999, willChange: "transform", top: 0, left: 0 }} />
      <div ref={innerRef} style={{ position: "fixed", width: 5, height: 5, borderRadius: "50%", background: "#FF8C00", pointerEvents: "none", zIndex: 99999999, willChange: "transform", top: 0, left: 0 }} />
    </>
  );
}

function Reveal({ children, delay, from, style }) {
  const d = delay || 0;
  const f = from || "bottom";
  const s = style || {};
  const [ref, inView] = useInView(0.06);
  const tx = f === "left" ? `translateX(${inView ? 0 : -50}px)`
    : f === "right" ? `translateX(${inView ? 0 : 50}px)`
    : f === "scale" ? `scale(${inView ? 1 : 0.9})`
    : `translateY(${inView ? 0 : 50}px)`;
    
  return (
    <div ref={ref} style={{
      ...s,
      opacity: inView ? 1 : 0,
      transform: tx,
      transition: `opacity 1.4s cubic-bezier(0.16,1,0.3,1) ${d}s, transform 1.4s cubic-bezier(0.16,1,0.3,1) ${d}s`,
    }}>
      {children}
    </div>
  );
}

function SplitReveal({ text, className, style, delay, tag }) {
  const s = style || {};
  const d = delay || 0;
  const Tag = tag || "h2";
  const [ref, inView] = useInView(0.1);
  const words = text.split(" ");
  
  return (
    <Tag ref={ref} style={{ ...s, overflow: "hidden", display: "flex", flexWrap: "wrap", gap: "0 0.26em" }}>
      {words.map((word, wi) => (
        <span key={wi} style={{ display: "inline-block", overflow: "hidden" }}>
          <span className={className} style={{
            display: "inline-block",
            opacity: inView ? 1 : 0,
            transform: inView ? "translateY(0)" : "translateY(115%)",
            transition: `opacity 1.2s cubic-bezier(0.16,1,0.3,1) ${d + wi * 0.065}s, transform 1.2s cubic-bezier(0.16,1,0.3,1) ${d + wi * 0.065}s`,
          }}>
            {word}
          </span>
        </span>
      ))}
    </Tag>
  );
}

function Counter({ target, suffix, duration }) {
  const sf = suffix || "";
  const dur = duration || 2400;
  const [val, setVal] = useState(0);
  const [ref, inView] = useInView(0.5);
  const started = useRef(false);
  
  useEffect(() => {
    if (!inView || started.current) return;
    started.current = true;
    const start = performance.now();
    const isFloat = String(target).includes(".");
    const numTarget = parseFloat(target);
    
    const tick = (now) => {
      const p = Math.min((now - start) / dur, 1);
      const ease = 1 - Math.pow(1 - p, 4);
      const cur = numTarget * ease;
      setVal(isFloat ? cur.toFixed(1) : Math.round(cur));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [inView, target, dur]);
  
  return <span ref={ref}>{val}{sf}</span>;
}

function TiltCard({ children, style, className, onMouseEnter, onMouseLeave }) {
  const s = style || {};
  const cn = className || "";
  const ref = useRef(null);
  
  const onMove = useCallback((e) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width - 0.5) * 16;
    const y = ((e.clientY - rect.top) / rect.height - 0.5) * -16;
    el.style.transform = `perspective(1000px) rotateX(${y}deg) rotateY(${x}deg) translateY(-6px)`;
    el.style.boxShadow = `${-x}px ${y}px 52px rgba(255,140,0,0.12)`;
  }, []);
  
  const onLeave = useCallback((e) => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = "perspective(1000px) rotateX(0) rotateY(0) translateY(0)";
    el.style.boxShadow = "";
    if (onMouseLeave) onMouseLeave(e);
  }, [onMouseLeave]);
  
  const onEnter = useCallback((e) => { if (onMouseEnter) onMouseEnter(e); }, [onMouseEnter]);
  
  return (
    <div ref={ref} className={cn}
      style={{ ...s, transition: "transform 0.7s cubic-bezier(0.22,1,0.36,1),box-shadow 0.7s cubic-bezier(0.22,1,0.36,1)", willChange: "transform" }}
      onMouseMove={onMove} onMouseLeave={onLeave} onMouseEnter={onEnter}>
      {children}
    </div>
  );
}

function RippleBtn({ children, className, style, onClick }) {
  const s = style || {};
  const [ripples, setRipples] = useState([]);
  
  const handleClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const id = Date.now();
    setRipples((r) => r.concat([{ id, x: e.clientX - rect.left, y: e.clientY - rect.top }]));
    setTimeout(() => setRipples((r) => r.filter((rp) => rp.id !== id)), 800);
    if (onClick) onClick(e);
  };
  
  return (
    <button className={className} style={{ ...s, position: "relative", overflow: "hidden" }} onClick={handleClick}>
      {children}
      {ripples.map((rp) => (
        <span key={rp.id} style={{ position: "absolute", left: rp.x, top: rp.y, width: 0, height: 0, borderRadius: "50%", background: "rgba(255,255,255,0.22)", transform: "translate(-50%,-50%)", animation: "rippleAnim 0.8s ease-out forwards", pointerEvents: "none" }} />
      ))}
    </button>
  );
}

function GlitchText({ text, style }) {
  return <span className="glitch-text" data-text={text} style={style || {}}>{text}</span>;
}

function NoiseOverlay({ opacity }) {
  return (
    <div style={{
      position: "absolute", inset: 0, pointerEvents: "none", zIndex: 1, opacity: opacity || 0.025,
      backgroundImage: "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
      backgroundRepeat: "repeat", backgroundSize: "180px 180px",
    }} />
  );
}

function Marquee({ items, reverse }) {
  return (
    <div style={{ overflow: "hidden", whiteSpace: "nowrap", padding: "16px 0", borderTop: "1px solid rgba(255,140,0,0.08)", borderBottom: "1px solid rgba(255,140,0,0.08)", background: "rgba(255,140,0,0.015)" }}>
      <div style={{ display: "inline-flex", animation: (reverse ? "marqueeScrollR" : "marqueeScroll") + " 28s linear infinite" }}>
        {items.concat(items).map((item, i) => (
          <span key={i} style={{ fontSize: 10, fontFamily: "'DM Mono',monospace", color: "rgba(255,140,0,0.38)", letterSpacing: "0.22em", textTransform: "uppercase", padding: "0 48px", fontWeight: 400 }}>
            {item} <span style={{ color: "rgba(255,140,0,0.18)" }}>◆</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// Social icons as simple components
function IconDiscord() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.057c.001.025.015.048.035.063a19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128 10.2 10.2 0 00.372-.292.074.074 0 01.077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.299 12.299 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.839 19.839 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03z" /></svg>;
}
function IconLinkedIn() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" /></svg>;
}
function IconX() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>;
}
function IconInstagram() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" /></svg>;
}

// ── MODAL ─────────────────────────────────────────────────────────────────────
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const API_URL = "https://quiet-pup-summary.ngrok-free.app/api/save-email";

function EarlyAccessModal({ isOpen, onClose }) {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const overlayRef = useRef(null);

  useEffect(() => { if (isOpen) { setEmail(""); setSubmitted(false); setLoading(false); setError(""); } }, [isOpen]);
  useEffect(() => {
    const handleKey = (e) => { if (e.key === "Escape") onClose(); };
    if (isOpen) window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email) return;

    // Client-side regex validation
    if (!EMAIL_REGEX.test(email)) {
      setError("Please enter a valid email address");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (response.ok) {
        setSubmitted(true);
      } else if (response.status === 409) {
        setError(data.error || "This email is already registered.");
      } else {
        setError(data.error || "Failed to register. Please try again.");
      }
    } catch (err) {
      console.error("Failed to connect to the server:", err);
      setError("Failed to connect to the server. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div ref={overlayRef} onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 999999, background: "rgba(0,0,0,0.82)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px", animation: "modalOverlayIn 0.35s cubic-bezier(0.16,1,0.3,1)" }}>
      <div style={{ position: "relative", width: "100%", maxWidth: 460, background: "linear-gradient(150deg,#121212 0%,#0c0c0c 100%)", border: "1px solid rgba(255,140,0,0.2)", borderRadius: 28, padding: "44px 40px", boxShadow: "0 50px 140px rgba(0,0,0,0.9),inset 0 1px 0 rgba(255,255,255,0.06)", animation: "modalBoxIn 0.5s cubic-bezier(0.16,1,0.3,1)", fontFamily: "'DM Mono',monospace" }}>
        <NoiseOverlay opacity={0.03} />
        <div style={{ position: "absolute", top: -80, right: -60, width: 260, height: 260, borderRadius: "50%", background: "radial-gradient(circle,rgba(255,140,0,0.1) 0%,transparent 70%)", pointerEvents: "none", zIndex: 0 }} />
        <button onClick={onClose} 
          style={{ position: "absolute", top: 18, right: 18, width: 32, height: 32, borderRadius: "50%", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.4)", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", cursor: "none", transition: "all 0.3s", zIndex: 2 }}
          onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,140,0,0.12)"; e.currentTarget.style.color = "#FF8C00"; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.05)"; e.currentTarget.style.color = "rgba(255,255,255,0.4)"; }}>
          ✕
        </button>
        <div style={{ position: "relative", zIndex: 2 }}>
          {!submitted ? (
            <>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "rgba(255,140,0,0.08)", border: "1px solid rgba(255,140,0,0.2)", borderRadius: 999, padding: "5px 14px", fontSize: 10, color: "#FF8C00", marginBottom: 28, letterSpacing: "0.14em", textTransform: "uppercase", fontWeight: 400 }}>
                <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#FF8C00", display: "inline-block", animation: "pulseGlow 2s ease infinite" }} />
                Early Access
              </div>
              <h2 style={{ fontSize: 26, fontWeight: 300, color: "#fff", marginBottom: 10, letterSpacing: "-0.4px", lineHeight: 1.2, fontFamily: "'Cormorant Garamond',serif" }}>
                Get <span style={{ background: "linear-gradient(130deg,#FF8C00,#FF5500)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text", fontWeight: 600 }}>early access</span>
              </h2>
              <p style={{ color: "rgba(255,255,255,0.35)", fontSize: 12, marginBottom: 32, lineHeight: 1.9, fontWeight: 400 }}>
                Join thousands building the future with Aakaar.io. Be first in line — no spam, ever.
              </p>
              <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <input type="email" placeholder="your@email.com" value={email} onChange={(e) => { setEmail(e.target.value); if (error) setError(""); }} required
                  style={{ width: "100%", padding: "13px 17px", background: "rgba(255,255,255,0.04)", border: `1px solid ${error ? "rgba(255,95,86,0.5)" : "rgba(255,140,0,0.18)"}`, borderRadius: 12, fontSize: 12, color: "#fff", outline: "none", fontFamily: "'DM Mono',monospace", boxSizing: "border-box", transition: "border-color 0.3s,box-shadow 0.3s" }}
                  onFocus={(e) => { e.target.style.borderColor = error ? "rgba(255,95,86,0.8)" : "rgba(255,140,0,0.5)"; e.target.style.boxShadow = `0 0 0 3px ${error ? "rgba(255,95,86,0.08)" : "rgba(255,140,0,0.08)"}`; }}
                  onBlur={(e) => { e.target.style.borderColor = error ? "rgba(255,95,86,0.5)" : "rgba(255,140,0,0.18)"; e.target.style.boxShadow = "none"; }} />

                {error && (
                  <div style={{ color: '#FF5F56', fontSize: 12, textAlign: 'center', background: 'rgba(255,95,86,0.05)', padding: '10px', borderRadius: 8, border: '1px solid rgba(255,95,86,0.2)', fontFamily: "'DM Mono',monospace" }}>
                    {error}
                  </div>
                )}

                <button type="submit" disabled={loading}
                  style={{ width: "100%", padding: "13px", background: loading ? "rgba(255,140,0,0.35)" : "linear-gradient(90deg,#FF8C00,#FF5500)", border: "none", borderRadius: 12, color: "#fff", fontSize: 12, fontWeight: 500, letterSpacing: "0.06em", fontFamily: "'DM Mono',monospace", cursor: loading ? "not-allowed" : "none", transition: "transform 0.3s,box-shadow 0.3s", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                  onMouseEnter={(e) => { if (!loading) { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 14px 40px rgba(255,140,0,0.38)"; } }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = ""; }}>
                  {loading ? (<><span style={{ width: 13, height: 13, border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff", borderRadius: "50%", display: "inline-block", animation: "rotate360 0.7s linear infinite" }} />Joining...</>) : "Request Early Access →"}
                </button>
              </form>
              <p style={{ color: "rgba(255,255,255,0.18)", fontSize: 11, textAlign: "center", marginTop: 18, fontWeight: 400 }}>🔒 No spam. Unsubscribe anytime.</p>
            </>
          ) : (
            <div style={{ textAlign: "center", padding: "16px 0" }}>
              <div style={{ width: 68, height: 68, borderRadius: "50%", background: "rgba(255,140,0,0.12)", border: "1px solid rgba(255,140,0,0.3)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 26px", fontSize: 26, animation: "scaleIn 0.5s cubic-bezier(0.34,1.56,0.64,1)" }}>✓</div>
              <h2 style={{ fontSize: 22, fontWeight: 300, color: "#fff", marginBottom: 10, fontFamily: "'Cormorant Garamond',serif" }}>
                {"You're on the "}<span style={{ background: "linear-gradient(130deg,#FF8C00,#FF5500)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text", fontWeight: 600 }}>list!</span>
              </h2>
              <p style={{ color: "rgba(255,255,255,0.4)", fontSize: 12, lineHeight: 1.8, marginBottom: 28 }}>{"We'll reach out to "}<span style={{ color: "#FF8C00" }}>{email}</span>{" when your spot is ready."}</p>
              <button onClick={onClose} style={{ padding: "10px 30px", borderRadius: 50, background: "rgba(255,140,0,0.08)", border: "1px solid rgba(255,140,0,0.25)", color: "#FF8C00", fontSize: 11, fontFamily: "'DM Mono',monospace", cursor: "none", transition: "all 0.3s" }}
                onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,140,0,0.16)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(255,140,0,0.08)"; }}>Close</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── FAQ ───────────────────────────────────────────────────────────────────────
function FAQItem({ q, a, index }) {
  const [open, setOpen] = useState(false);
  return (
    <Reveal delay={0.06 * index}>
      <div onClick={() => setOpen((o) => !o)} style={{ borderRadius: 20, border: "1px solid " + (open ? "rgba(255,140,0,0.3)" : "rgba(0,0,0,0.07)"), background: open ? "rgba(255,140,0,0.03)" : "#fff", padding: "24px 28px", cursor: "none", transition: "all 0.45s cubic-bezier(.22,1,.36,1)", marginBottom: 12, boxShadow: open ? "0 12px 48px rgba(255,140,0,0.08)" : "0 2px 16px rgba(0,0,0,0.04)" }}
        onMouseEnter={(e) => { if (!open) e.currentTarget.style.borderColor = "rgba(255,140,0,0.18)"; }}
        onMouseLeave={(e) => { if (!open) e.currentTarget.style.borderColor = "rgba(0,0,0,0.07)"; }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <span style={{ fontSize: 14, fontWeight: 400, color: "#111", letterSpacing: "-0.01em", lineHeight: 1.4, fontFamily: "'Cormorant Garamond',serif", fontSize: 18 }}>{q}</span>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: open ? "linear-gradient(135deg,#FF8C00,#FF5500)" : "rgba(255,140,0,0.08)", border: "1px solid " + (open ? "transparent" : "rgba(255,140,0,0.2)"), display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "all 0.4s cubic-bezier(.22,1,.36,1)", transform: open ? "rotate(45deg)" : "rotate(0deg)" }}>
            <span style={{ color: open ? "#fff" : "#FF8C00", fontSize: 18, lineHeight: 1, display: "block", marginTop: -1 }}>+</span>
          </div>
        </div>
        <div style={{ overflow: "hidden", maxHeight: open ? "400px" : "0px", transition: "max-height 0.5s cubic-bezier(.22,1,.36,1)", opacity: open ? 1 : 0 }}>
          <p style={{ color: "rgba(0,0,0,0.5)", fontSize: 13, lineHeight: 2, fontWeight: 300, marginTop: 16, paddingRight: 52 }}>{a}</p>
        </div>
      </div>
    </Reveal>
  );
}

// ── MAIN ──────────────────────────────────────────────────────────────────────
export default function LandingPage() {
  const [typed, setTyped] = useState("");
  const [promptIdx, setPromptIdx] = useState(0);
  const [activeFeature, setActiveFeature] = useState(0);
  const [showTop, setShowTop] = useState(false);
  const [hoveredCap, setHoveredCap] = useState(null);
  const [navScrolled, setNavScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const { wrapRef, currentY, targetY } = useSmoothScroll(0.068);
  const scrollProgress = useScrollProgress(currentY);
  const { w } = useViewport();
  const isMobile = w < 640;
  const waitlistCount = useWaitlistCounter();
  const isTablet = w < 1024;

  const heroImgRef = useParallax(0.16, currentY);
  const orb1Ref = useParallax(0.07, currentY);
  const orb2Ref = useParallax(-0.05, currentY);

  const prompts = [
    "Design a bold streetwear e-commerce site.",
    "Build a SaaS dashboard for analytics startups.",
    "Create a luxury travel agency website.",
    "Generate a minimal portfolio for a photographer.",
  ];

  useEffect(() => {
    let raf;
    const tick = () => {
      const y = currentY.current;
      setShowTop(y > 500);
      setNavScrolled(y > 60);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [currentY]);

  useEffect(() => {
    let i = 0;
    setTyped("");
    const full = prompts[promptIdx];
    const iv = setInterval(() => {
      if (i <= full.length) { setTyped(full.slice(0, i)); i++; }
      else { clearInterval(iv); setTimeout(() => setPromptIdx((p) => (p + 1) % prompts.length), 2600); }
    }, 48);
    return () => clearInterval(iv);
  }, [promptIdx]);

  const features = [
    {
      tag: "Prompt to Site", title: "Generate", icon: "✦",
      desc: "Start with a single sentence. Aakaar builds a complete, professional website — pages, sections, copy — tailored to your idea in seconds.",
      preview: (
        <div style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,140,0,0.14)", borderRadius: 24, padding: 28, backdropFilter: "blur(10px)" }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 20 }}>
            {["#f87171","#fbbf24","#4ade80"].map((c) => <div key={c} style={{ width: 9, height: 9, borderRadius: "50%", background: c }} />)}
          </div>
          <div style={{ background: "rgba(255,140,0,0.07)", borderRadius: 12, padding: "11px 15px", marginBottom: 16, fontSize: 12, color: "#FF8C00", border: "1px solid rgba(255,140,0,0.2)" }}>
            "Build me a modern SaaS landing page..."
          </div>
          {["Hero Section","Features Grid","Pricing Table","FAQ"].map((s, i) => (
            <div key={s} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "rgba(255,255,255,0.4)", padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.04)", opacity: 0, animation: "fadeSlide 0.55s cubic-bezier(0.22,1,0.36,1) " + (0.1 + i * 0.13) + "s forwards" }}>
              <div style={{ width: 4, height: 4, borderRadius: "50%", background: "#FF8C00", flexShrink: 0 }} />
              {s}
              <div style={{ marginLeft: "auto", width: 52, height: 2, borderRadius: 2, background: "rgba(255,140,0,0.15)" }} />
            </div>
          ))}
          <div style={{ marginTop: 18, background: "rgba(255,140,0,0.08)", border: "1px solid rgba(255,140,0,0.22)", borderRadius: 12, padding: "10px 14px", fontSize: 11, color: "#FF8C00", textAlign: "center", letterSpacing: "0.05em" }}>
            ✓ Site generated in 4.2s
          </div>
        </div>
      ),
    },
    {
      tag: "Full Customization", title: "Customize", icon: "◈",
      desc: "Click anything to edit it. Swap images, adjust colors, move sections — every element on your site responds to a single interaction.",
      preview: (
        <div style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,140,0,0.14)", borderRadius: 24, padding: 28, backdropFilter: "blur(10px)" }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 18, flexWrap: "wrap" }}>
            {["T  Text","⊞  Layout","⊙  Colors"].map((t) => (
              <div key={t} style={{ background: "rgba(255,140,0,0.07)", border: "1px solid rgba(255,140,0,0.2)", borderRadius: 8, padding: "5px 12px", fontSize: 11, color: "#FF8C00" }}>{t}</div>
            ))}
          </div>
          <div style={{ background: "rgba(255,140,0,0.05)", border: "1.5px solid rgba(255,140,0,0.45)", borderRadius: 14, padding: 20, marginBottom: 16, animation: "borderPulse 2.5s ease-in-out infinite" }}>
            <div style={{ fontSize: 15, color: "#fff", fontFamily: "'Cormorant Garamond',serif" }}>Customize Anything</div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.32)", marginTop: 5 }}>Click to select and edit</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6,1fr)", gap: 7 }}>
            {["#000","#1a1a1a","#FF5500","#FF8C00","#FFB347","#fff"].map((c, i) => (
              <div key={c} style={{ height: 28, borderRadius: 8, background: c, border: c === "#fff" ? "1px solid rgba(255,140,0,0.15)" : "none", opacity: 0, animation: "scaleIn 0.45s cubic-bezier(0.34,1.56,0.64,1) " + (i * 0.06) + "s forwards" }} />
            ))}
          </div>
        </div>
      ),
    },
    {
      tag: "One-Click Deploy", title: "Deploy", icon: "⬡",
      desc: "Launch your site in seconds. Buy a domain, connect hosting, and go live — all without ever leaving Aakaar.",
      preview: (
        <div style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,140,0,0.14)", borderRadius: 24, padding: 28, backdropFilter: "blur(10px)" }}>
          {[["Domain","mysite.com"],["Hosting","Included Free"],["SSL","Auto-configured"],["Database","Connected"]].map((pair, i) => (
            <div key={pair[0]} style={{ opacity: 0, animation: "fadeSlide 0.55s cubic-bezier(0.22,1,0.36,1) " + (i * 0.1) + "s forwards" }}>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", alignItems: "center" }}>
                <span style={{ fontSize: 12, color: "rgba(255,255,255,0.38)" }}>{pair[0]}</span>
                <span style={{ fontSize: 12, color: "#FF8C00" }}>✓ {pair[1]}</span>
              </div>
              <div style={{ height: 1, background: "rgba(255,255,255,0.05)" }} />
            </div>
          ))}
          <button onClick={() => setModalOpen(true)} style={{ marginTop: 18, width: "100%", background: "linear-gradient(135deg,#FF8C00,#FF5500)", borderRadius: 14, padding: "12px 0", fontSize: 12, color: "#fff", border: "none", cursor: "none", fontFamily: "'DM Mono',monospace", letterSpacing: "0.05em" }}>
            Deploy Now →
          </button>
        </div>
      ),
    },
  ];

  const capabilities = [
    { icon: "⚡", title: "Instant Generation", desc: "Full websites from a single prompt — pages, layouts, content, and structure in seconds." },
    { icon: "🗄️", title: "Backend + Database", desc: "Auto-provisioned backend APIs and database schemas. Your site has real data, not just pretty UI." },
    { icon: "🎨", title: "Brand Intelligence", desc: "AI picks fonts, colors, and imagery that match your brand voice and industry automatically." },
    { icon: "📊", title: "Built-in Analytics", desc: "Track visitors, page views, bounce rate, and conversions without installing anything extra." },
    { icon: "🔍", title: "SEO Optimized", desc: "Every page ships with perfect meta tags, structured data, and sitemap — ready to rank." },
    { icon: "🚀", title: "Deploy in Seconds", desc: "One-click deploy with your own domain, free hosting, SSL, and CDN. No DevOps required." },
  ];

  const stats = [
    { value: "4.2", suffix: "s", label: "Avg. generation time" },
    { value: "99", suffix: "", label: "Google Lighthouse SEO" },
    { value: "100", suffix: "", label: "Performance score" },
    { value: "98", suffix: "", label: "Accessibility score" },
  ];

  const marqueeItems = ["Instant Generation","AI-Powered Design","One-Click Deploy","Real Backend","SEO Ready","Brand Intelligence","Analytics Built-In","Zero Code Required"];
  const marqueeItems2 = ["React","Next.js","Tailwind","Node.js","PostgreSQL","Redis","Vercel","Cloudflare","Stripe","TypeScript"];

  const capCols = isMobile ? "1fr" : isTablet ? "1fr 1fr" : "repeat(3,1fr)";
  const statCols = isMobile ? "1fr 1fr" : "repeat(4,1fr)";
  const brandCols = isMobile ? "1fr" : "1fr 1fr";
  const scaleCols = isMobile ? "1fr" : "1fr 1fr";
  const featureCols = isMobile || isTablet ? "1fr" : "1fr 1fr";

  const socialBtnStyle = { width: 32, height: 32, borderRadius: 50, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "rgba(255,255,255,0.55)", transition: "all 0.3s cubic-bezier(.22,1,.36,1)", cursor: "none" };
  const socialHoverOn = (e) => { e.currentTarget.style.background = "rgba(255,140,0,0.15)"; e.currentTarget.style.borderColor = "rgba(255,140,0,0.4)"; e.currentTarget.style.color = "#FF8C00"; e.currentTarget.style.transform = "translateY(-1px)"; };
  const socialHoverOff = (e) => { e.currentTarget.style.background = "rgba(255,255,255,0.07)"; e.currentTarget.style.borderColor = "rgba(255,255,255,0.1)"; e.currentTarget.style.color = "rgba(255,255,255,0.55)"; e.currentTarget.style.transform = ""; };

  return (
    <div style={{ fontFamily: "'DM Mono',monospace", cursor: isMobile ? "auto" : "none" }}>
      <style>{`
        @import url('${FONTS_URL}');
        *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
        html{overflow:hidden}
        body{overflow:hidden;font-family:'DM Mono',monospace;-webkit-font-smoothing:antialiased;cursor:none}
        *:not(style):not(script){cursor:none !important}
        @media(max-width:768px){*{cursor:auto !important}}
        @keyframes shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}
        @keyframes gradShift{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}
        @keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}
        @keyframes floatUp{0%,100%{transform:translateY(0)}50%{transform:translateY(-14px)}}
        @keyframes pulseGlow{0%,100%{box-shadow:0 0 0 0 rgba(255,140,0,0.4)}50%{box-shadow:0 0 0 12px rgba(255,140,0,0)}}
        @keyframes rotate360{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
        @keyframes fadeSlide{from{opacity:0;transform:translateX(-10px)}to{opacity:1;transform:translateX(0)}}
        @keyframes scaleIn{from{opacity:0;transform:scale(0.5)}to{opacity:1;transform:scale(1)}}
        @keyframes borderPulse{0%,100%{border-color:rgba(255,140,0,0.35)}50%{border-color:rgba(255,140,0,0.85)}}
        @keyframes progressBar{from{background-position:0% 50%}to{background-position:100% 50%}}
        @keyframes orbFloat{0%,100%{transform:scale(1) translateY(0)}50%{transform:scale(1.06) translateY(-18px)}}
        @keyframes navSlideDown{from{opacity:0;transform:translateY(-14px)}to{opacity:1;transform:translateY(0)}}
        @keyframes dotPing{0%{transform:scale(1);opacity:1}100%{transform:scale(2.2);opacity:0}}
        @keyframes lineGrow{from{transform:scaleY(0);opacity:0}to{transform:scaleY(1);opacity:1}}
        @keyframes marqueeScroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        @keyframes marqueeScrollR{from{transform:translateX(-50%)}to{transform:translateX(0)}}
        @keyframes rippleAnim{0%{width:0;height:0;opacity:0.5}100%{width:320px;height:320px;opacity:0}}
        @keyframes slideUpFade{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}
        @keyframes iconBob{0%,100%{transform:translateY(0) rotate(0deg)}50%{transform:translateY(-5px) rotate(4deg)}}
        @keyframes heroEntrance{0%{opacity:0;transform:scale(1.06) translateY(18px)}100%{opacity:1;transform:scale(1) translateY(0)}}
        @keyframes tagEntrance{0%{opacity:0;transform:translateY(18px) scale(0.92)}100%{opacity:1;transform:translateY(0) scale(1)}}
        @keyframes mobileMenuIn{from{opacity:0;transform:translateY(-16px) scale(0.97)}to{opacity:1;transform:translateY(0) scale(1)}}
        @keyframes statsFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
        @keyframes dash{from{stroke-dashoffset:176}to{stroke-dashoffset:0}}
        @keyframes modalOverlayIn{from{opacity:0}to{opacity:1}}
        @keyframes modalBoxIn{from{opacity:0;transform:scale(0.9) translateY(28px)}to{opacity:1;transform:scale(1) translateY(0)}}
        @keyframes glitchMove1{0%,100%{clip-path:inset(0 0 90% 0);transform:translate(-3px,0)}20%{clip-path:inset(30% 0 50% 0);transform:translate(3px,0)}40%{clip-path:inset(70% 0 10% 0);transform:translate(-2px,0)}60%{clip-path:inset(10% 0 80% 0);transform:translate(2px,0)}80%{clip-path:inset(50% 0 30% 0);transform:translate(-1px,0)}}
        @keyframes glitchMove2{0%,100%{clip-path:inset(80% 0 5% 0);transform:translate(3px,0)}25%{clip-path:inset(20% 0 60% 0);transform:translate(-3px,0)}50%{clip-path:inset(60% 0 20% 0);transform:translate(2px,0)}75%{clip-path:inset(5% 0 85% 0);transform:translate(-2px,0)}}
        .glitch-text{position:relative}
        .glitch-text::before,.glitch-text::after{content:attr(data-text);position:absolute;top:0;left:0;background:inherit;-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
        .glitch-text:hover::before{animation:glitchMove1 0.45s steps(1) infinite;-webkit-text-fill-color:#ff4400}
        .glitch-text:hover::after{animation:glitchMove2 0.45s steps(1) infinite;-webkit-text-fill-color:#FFB347}
        .orange-text{background:linear-gradient(130deg,#FF8C00 0%,#FFB347 50%,#FF5500 100%);background-size:200% 200%;animation:gradShift 4.5s ease infinite;-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
        .cta-btn{font-family:'DM Mono',monospace;background:linear-gradient(90deg,#FF8C00 0%,#FF5500 50%,#FF8C00 100%);background-size:200% 100%;animation:shimmer 3.5s linear infinite;border:none;cursor:none;color:#fff;font-weight:500;letter-spacing:0.06em;transition:transform 0.5s cubic-bezier(.22,1,.36,1),box-shadow 0.5s}
        .cta-btn:hover{transform:translateY(-4px) scale(1.02);box-shadow:0 22px 55px rgba(255,140,0,0.42)}
        .outline-btn{font-family:'DM Mono',monospace;background:transparent;border:1px solid rgba(255,255,255,0.18);color:rgba(255,255,255,0.6);cursor:none;font-weight:300;letter-spacing:0.05em;transition:border-color 0.35s,color 0.35s,transform 0.4s,background 0.35s}
        .outline-btn:hover{border-color:#FF8C00;color:#FF8C00;transform:translateY(-2px);background:rgba(255,140,0,0.05)}
        .dark-card{background:rgba(255,255,255,0.02);border:1px solid rgba(255,140,0,0.08);border-radius:20px;transition:border-color 0.6s,transform 0.6s cubic-bezier(0.22,1,0.36,1),box-shadow 0.6s;position:relative;overflow:hidden}
        .dark-card::before{content:'';position:absolute;inset:0;background:radial-gradient(ellipse at top right,rgba(255,140,0,0.06) 0%,transparent 60%);opacity:0;transition:opacity 0.6s}
        .dark-card:hover{border-color:rgba(255,140,0,0.28);transform:translateY(-6px);box-shadow:0 28px 70px rgba(255,140,0,0.09)}
        .dark-card:hover::before{opacity:1}
        .light-card{background:#ffffff;border:1px solid rgba(0,0,0,0.05);border-radius:20px;transition:box-shadow 0.6s,transform 0.6s cubic-bezier(0.22,1,0.36,1)}
        .light-card:hover{box-shadow:0 32px 72px rgba(255,140,0,0.1),0 0 0 1px rgba(255,140,0,0.1);transform:translateY(-5px)}
        .tab-btn{font-family:'DM Mono',monospace;font-weight:400;letter-spacing:0.05em;cursor:none;transition:all 0.45s cubic-bezier(.22,1,.36,1)}
        .nav-link{color:rgba(255,255,255,0.65);text-decoration:none;font-family:'DM Mono',monospace;font-weight:300;font-size:12px;letter-spacing:0.05em;transition:color 0.3s;cursor:none;position:relative}
        .nav-link::after{content:'';position:absolute;bottom:-3px;left:0;right:0;height:1px;background:#FF8C00;transform:scaleX(0);transform-origin:right;transition:transform 0.4s cubic-bezier(.22,1,.36,1)}
        .nav-link:hover{color:#FF8C00}
        .nav-link:hover::after{transform:scaleX(1);transform-origin:left}
        a{font-family:'DM Mono',monospace;cursor:none}
        a:hover{color:#FF8C00 !important}
        button{cursor:none}
        .fade-top{position:absolute;top:0;left:0;right:0;height:160px;pointer-events:none;z-index:2}
        .fade-bottom{position:absolute;bottom:0;left:0;right:0;height:200px;pointer-events:none;z-index:2}
        .float-anim{animation:floatUp 8s ease-in-out infinite}
        .orb-float{animation:orbFloat 10s ease-in-out infinite}
        .cap-card-icon{animation:iconBob 3.5s ease-in-out infinite;display:inline-block}
        .hero-entrance{animation:heroEntrance 1.4s cubic-bezier(0.16,1,0.3,1) both}
        .stat-card{animation:statsFloat 4.5s ease-in-out infinite}
        .stat-card:nth-child(2){animation-delay:0.55s}
        .stat-card:nth-child(3){animation-delay:1.1s}
        .stat-card:nth-child(4){animation-delay:1.65s}
        .prompt-tag{animation:tagEntrance 0.65s cubic-bezier(0.34,1.56,0.64,1) both}
        .prompt-tag:nth-child(1){animation-delay:0.65s}
        .prompt-tag:nth-child(2){animation-delay:0.78s}
        .prompt-tag:nth-child(3){animation-delay:0.91s}
        .prompt-tag:nth-child(4){animation-delay:1.04s}
        .mobile-menu-item{animation:slideUpFade 0.4s cubic-bezier(0.16,1,0.3,1) both}
        .mobile-menu-item:nth-child(1){animation-delay:0.05s}
        .mobile-menu-item:nth-child(2){animation-delay:0.1s}
        ::-webkit-scrollbar{display:none}
        @media(max-width:768px){.nav-link::after{display:none}}
      `}</style>

      <PremiumCursor />
      <EarlyAccessModal isOpen={modalOpen} onClose={() => setModalOpen(false)} />

      {/* Progress */}
      <div style={{ position: "fixed", top: 0, left: 0, right: 0, height: 2, zIndex: 9999, background: "rgba(255,140,0,0.08)" }}>
        <div style={{ height: "100%", width: scrollProgress + "%", background: "linear-gradient(90deg,#FF5500,#FF8C00,#FFB347)", backgroundSize: "200% 100%", animation: "progressBar 2s linear infinite", transition: "width 0.12s linear", boxShadow: "0 0 10px rgba(255,140,0,0.6)" }} />
      </div>

      {/* Navbar */}
      <div style={{ position: "fixed", top: 16, left: 0, right: 0, zIndex: 10000, display: "flex", justifyContent: "center", padding: "0 20px", animation: "navSlideDown 0.8s cubic-bezier(0.16,1,0.3,1) 0.2s both" }}>
        <nav style={{ borderRadius: 50, display: "flex", alignItems: "center", justifyContent: "space-between", padding: isMobile ? "10px 18px" : "10px 12px 10px 20px", width: "100%", maxWidth: 900, background: navScrolled ? "rgba(17,24,39,0.92)" : "rgba(17,24,39,0.82)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", border: navScrolled ? "1px solid rgba(255,140,0,0.3)" : "1px solid rgba(107,114,128,0.3)", boxShadow: navScrolled ? "0 20px 60px rgba(0,0,0,0.5)" : "0 8px 32px rgba(0,0,0,0.4)", transition: "all 0.5s cubic-bezier(.22,1,.36,1)" }}>

          {/* Logo */}
          <a href="#" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", flexShrink: 0 }} 
            onMouseEnter={(e) => { e.currentTarget.querySelector(".logo-icon").style.transform = "scale(1.1)"; }}
            onMouseLeave={(e) => { e.currentTarget.querySelector(".logo-icon").style.transform = ""; }}>
            <div className="logo-icon" style={{ width: 40, height: 40, borderRadius: 14, background: "linear-gradient(135deg,#FF8C00,#FF4500)", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontWeight: 700, fontSize: 16, boxShadow: "0 4px 16px rgba(255,120,0,0.45)", transition: "transform 0.4s cubic-bezier(0.34,1.56,0.64,1)", flexShrink: 0 }}>A</div>
            <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1 }}>
              <span style={{ color: "#FF5500" }}>Aakaar</span>
              <span style={{ color: "rgba(255,255,255,0.85)", fontWeight: 500, fontSize: 16 }}>.io</span>
            </span>
          </a>

          {/* Center nav links */}
          {!isMobile && (
            <div style={{ display: "flex", alignItems: "center", gap: 4, position: "absolute", left: "50%", transform: "translateX(-50%)" }}>
              {["Features", "Capabilities", "FAQ"].map((item) => (
                <a key={item} href="#" style={{ color: "rgba(255,255,255,0.75)", fontSize: 14, fontWeight: 400, padding: "8px 16px", borderRadius: 999, textDecoration: "none", transition: "all 0.3s", background: "transparent" }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = "#fff"; e.currentTarget.style.background = "rgba(255,255,255,0.1)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = "rgba(255,255,255,0.75)"; e.currentTarget.style.background = "transparent"; }}>
                  {item}
                </a>
              ))}
            </div>
          )}

          {/* Right: social icons + CTA */}
          {!isMobile ? (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconDiscord /></button>
              <button style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconLinkedIn /></button>
              <button style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconX /></button>
              <button style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconInstagram /></button>
              <div style={{ width: 1, height: 20, background: "rgba(255,255,255,0.12)", margin: "0 4px" }} />
              <RippleBtn className="cta-btn" style={{ fontSize: 12, padding: "10px 22px", borderRadius: 999, letterSpacing: "0.04em" }} onClick={() => setModalOpen(true)}>Get Early Access</RippleBtn>
            </div>
          ) : (
            <button onClick={() => setMenuOpen((o) => !o)} style={{ padding: 8, background: "rgba(255,255,255,0.05)", border: "none", borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", transition: "background 0.3s" }}
              onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.1)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.05)"; }}>
              {menuOpen 
                ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                : <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
              }
            </button>
          )}
        </nav>

        {isMobile && menuOpen && (
          <div style={{ position: "absolute", top: "calc(100% + 10px)", left: 16, right: 16, background: "rgba(17,24,39,0.97)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", borderRadius: 20, border: "1px solid rgba(107,114,128,0.3)", padding: "8px", boxShadow: "0 20px 60px rgba(0,0,0,0.6)", animation: "mobileMenuIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both" }}>
            {["Features","Capabilities","FAQ"].map((item) => (
              <div key={item} className="mobile-menu-item" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderRadius: 12, color: "rgba(255,255,255,0.88)", fontSize: 14, fontWeight: 500, transition: "background 0.2s", cursor: "none" }}
                onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.08)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                <span>{item}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="2"><polyline points="9,18 15,12 9,6"/></svg>
              </div>
            ))}
            <div className="mobile-menu-item" style={{ padding: "8px 8px 4px" }}>
              <RippleBtn className="cta-btn" style={{ width: "100%", fontSize: 13, padding: "13px 0", borderRadius: 12, fontWeight: 700 }} onClick={() => setModalOpen(true)}>Get Early Access</RippleBtn>
            </div>
          </div>
        )}
      </div>

      {/* Scroll wrapper */}
      <div ref={wrapRef} style={{ position: "fixed", top: 0, left: 0, right: 0, willChange: "transform" }}>
        <div style={{ minHeight: "100vh", overflowX: "hidden", background: "#080808", color: "#fff", fontFamily: "'DM Mono',monospace" }}>

          {/* HERO */}
          <section style={{ position: "relative", minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
            <div ref={heroImgRef} style={{ position: "absolute", inset: "-10%", backgroundImage: "url(" + HERO_IMG + ")", backgroundSize: "cover", backgroundPosition: "center", willChange: "transform" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,rgba(0,0,0,0.86) 0%,rgba(0,0,0,0.38) 44%,rgba(0,0,0,0.62) 70%,#080808 100%)" }} />
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 60% 40% at 50% 60%,rgba(255,140,0,0.15) 0%,transparent 70%)" }} />
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 90% 90% at 50% 50%,transparent 40%,rgba(0,0,0,0.6) 100%)" }} />
            <NoiseOverlay opacity={0.018} />
            <div ref={orb1Ref} className="orb-float" style={{ position: "absolute", top: "18%", left: isMobile ? "2%" : "7%", width: isMobile ? 150 : 260, height: isMobile ? 150 : 260, borderRadius: "50%", background: "radial-gradient(circle,rgba(255,140,0,0.1) 0%,transparent 70%)", pointerEvents: "none" }} />
            <div ref={orb2Ref} className="orb-float" style={{ position: "absolute", bottom: "22%", right: isMobile ? "2%" : "6%", width: isMobile ? 110 : 200, height: isMobile ? 110 : 200, borderRadius: "50%", background: "radial-gradient(circle,rgba(255,80,0,0.08) 0%,transparent 68%)", pointerEvents: "none", animationDelay: "-3.5s" }} />

            <div className="hero-entrance" style={{ position: "relative", zIndex: 10, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: isMobile ? "0 16px" : "0 20px", maxWidth: 820, margin: "0 auto", paddingTop: isMobile ? 90 : 100 }}>
              <Reveal delay={0}>
                <div data-magnetic style={{ display: "inline-flex", alignItems: "center", gap: 9, borderRadius: 999, padding: isMobile ? "6px 16px" : "7px 22px", fontSize: isMobile ? 10 : 11, color: "rgba(255,255,255,0.65)", marginBottom: isMobile ? 24 : 36, background: "rgba(255,140,0,0.06)", border: "1px solid rgba(255,140,0,0.2)", backdropFilter: "blur(16px)", letterSpacing: "0.06em", fontWeight: 400 }}>
                  <span style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 10, height: 10 }}>
                    <span style={{ position: "absolute", width: "100%", height: "100%", borderRadius: "50%", background: "rgba(255,140,0,0.4)", animation: "dotPing 2s ease-in-out infinite" }} />
                    <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#FF8C00" }} />
                  </span>
                  <span style={{ color: "#fff", fontWeight: 800 }}>{waitlistCount.toLocaleString()}</span> founders on the waitlist
                </div>
              </Reveal>

              <Reveal delay={0.1}>
                <h1 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: isMobile ? "clamp(48px,13vw,72px)" : "clamp(60px,9vw,108px)", fontWeight: 300, lineHeight: 0.96, marginBottom: isMobile ? 20 : 28, color: "white", letterSpacing: "-2px" }}>
                  Idea to <GlitchText text="website" style={{ fontWeight: 400, fontStyle: "italic" }} />
                </h1>
              </Reveal>

              <Reveal delay={0.22} style={{ width: "100%", maxWidth: 640 }}>
                <div style={{ borderRadius: 22, padding: isMobile ? "14px 16px" : "18px 22px", marginBottom: 12, background: "rgba(255,255,255,0.04)", backdropFilter: "blur(32px)", border: "1px solid rgba(255,140,0,0.2)", boxShadow: "0 12px 56px rgba(0,0,0,0.55),inset 0 1px 0 rgba(255,255,255,0.05)" }}>
                  <div style={{ color: "rgba(255,255,255,0.82)", textAlign: "left", minHeight: 26, fontSize: isMobile ? 12 : 13, fontWeight: 300 }}>
                    {typed}
                    <span style={{ display: "inline-block", width: 1.5, height: 14, background: "#FF8C00", marginLeft: 2, verticalAlign: "middle", animation: "blink 1.1s step-end infinite" }} />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 14 }}>
                    <div style={{ display: "flex", gap: 7 }}>
                      {(isMobile ? ["✦ Plan"] : ["⌘ Clone","✦ Plan"]).map((label) => (
                        <button key={label} style={{ fontSize: 10, color: "rgba(255,255,255,0.35)", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)", padding: "6px 14px", borderRadius: 50, fontWeight: 300, transition: "all 0.35s", fontFamily: "inherit" }}
                          onMouseEnter={(e) => { e.currentTarget.style.borderColor = "rgba(255,140,0,0.35)"; e.currentTarget.style.color = "#FF8C00"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.07)"; e.currentTarget.style.color = "rgba(255,255,255,0.35)"; }}
                          onClick={() => setModalOpen(true)}>{label}</button>
                      ))}
                    </div>
                    <RippleBtn className="cta-btn" style={{ width: 38, height: 38, borderRadius: 50, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }} onClick={() => setModalOpen(true)}>→</RippleBtn>
                  </div>
                </div>
              </Reveal>

              <Reveal delay={0.44} style={{ width: "100%", maxWidth: 640 }}>
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4,1fr)", gap: isMobile ? 7 : 9 }}>
                  {[{ l: "Food & Dining", e: "🍜" },{ l: "Travel", e: "✈️" },{ l: "Education", e: "📚" },{ l: "SaaS", e: "⚡" }].map((t, i) => (
                    <div key={i} className="prompt-tag" style={{ height: isMobile ? 46 : 54, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", gap: 7, background: "rgba(255,255,255,0.03)", backdropFilter: "blur(14px)", border: "1px solid rgba(255,255,255,0.07)", fontSize: isMobile ? 10 : 11, color: "rgba(255,255,255,0.45)", fontWeight: 300, transition: "all 0.5s cubic-bezier(.22,1,.36,1)", cursor: "none" }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,140,0,0.1)"; e.currentTarget.style.borderColor = "rgba(255,140,0,0.3)"; e.currentTarget.style.color = "#FF8C00"; e.currentTarget.style.transform = "translateY(-4px) scale(1.03)"; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.03)"; e.currentTarget.style.borderColor = "rgba(255,255,255,0.07)"; e.currentTarget.style.color = "rgba(255,255,255,0.45)"; e.currentTarget.style.transform = ""; }}>
                      <span style={{ fontSize: isMobile ? 14 : 15 }}>{t.e}</span>
                      {isMobile ? t.l.split(" ")[0] : t.l}
                    </div>
                  ))}
                </div>
              </Reveal>
            </div>

            <div style={{ position: "absolute", bottom: 42, left: "50%", transform: "translateX(-50%)", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, color: "rgba(255,255,255,0.15)", fontSize: 9, letterSpacing: "0.25em", textTransform: "uppercase" }}>
              <div style={{ width: 1, height: 50, background: "linear-gradient(to bottom,transparent,rgba(255,140,0,0.55))", animation: "lineGrow 1.6s cubic-bezier(0.22,1,0.36,1) 1s both", transformOrigin: "top" }} />
              scroll
            </div>
            <div className="fade-bottom" style={{ background: "linear-gradient(to bottom,transparent,#080808)" }} />
          </section>

          {/* Marquee */}
          <div style={{ background: "#080808" }}>
            <Marquee items={marqueeItems} />
            <Marquee items={marqueeItems2} reverse={true} />
          </div>

          {/* HOW IT WORKS */}
          <section style={{ background: "linear-gradient(180deg,#080808 0%,#0c0c0c 100%)", padding: isMobile ? "60px 16px 80px" : "90px 20px 100px", position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", top: "10%", right: "-8%", width: 500, height: 500, borderRadius: "50%", background: "radial-gradient(circle,rgba(255,140,0,0.055) 0%,transparent 65%)", pointerEvents: "none" }} />
            <NoiseOverlay opacity={0.02} />
            <div className="fade-top" style={{ background: "linear-gradient(to bottom,#080808,transparent)" }} />
            <div className="fade-bottom" style={{ background: "linear-gradient(to top,#0c0c0c,transparent)" }} />
            <div style={{ maxWidth: 1060, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 36 : 56 }}>
                <p style={{ color: "#FF8C00", fontSize: 10, fontWeight: 400, letterSpacing: "0.26em", textTransform: "uppercase", marginBottom: 20 }}>How It Works</p>
                <SplitReveal text="Build and launch in minutes" style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: isMobile ? "clamp(30px,8vw,46px)" : "clamp(36px,5.5vw,64px)", fontWeight: 300, color: "#fff", letterSpacing: "-1px", justifyContent: "center" }} delay={0.08} />
              </Reveal>
              <Reveal delay={0.1} style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: isMobile ? 36 : 56, overflowX: "auto", padding: "4px 0" }}>
                <div style={{ display: "flex", gap: isMobile ? 3 : 6, padding: "5px", background: "rgba(255,140,0,0.03)", border: "1px solid rgba(255,140,0,0.1)", borderRadius: 56, flexShrink: 0 }}>
                  {features.map((f, i) => (
                    <button key={i} onClick={() => setActiveFeature(i)} className="tab-btn" style={{ padding: isMobile ? "8px 16px" : "9px 26px", borderRadius: 50, fontSize: 11, border: "1px solid " + (activeFeature === i ? "#FF8C00" : "transparent"), color: activeFeature === i ? "#fff" : "rgba(255,255,255,0.38)", background: activeFeature === i ? "#FF8C00" : "transparent", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>
                      {f.title}
                    </button>
                  ))}
                </div>
              </Reveal>
              <div style={{ display: "grid", gridTemplateColumns: featureCols, gap: isMobile ? 36 : 100, alignItems: "center" }}>
                <Reveal delay={0.08} from={isMobile ? "bottom" : "left"}>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "#FF8C00", fontSize: 10, fontWeight: 400, marginBottom: 22, letterSpacing: "0.18em", textTransform: "uppercase" }}>
                    <span>{features[activeFeature].icon}</span>
                    <span>{features[activeFeature].tag}</span>
                  </div>
                  <h3 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: isMobile ? "clamp(26px,7vw,42px)" : "clamp(30px,4vw,52px)", fontWeight: 300, color: "#fff", marginBottom: 22, letterSpacing: "-0.5px", lineHeight: 1.1 }}>
                    {features[activeFeature].title}{" anything"}
                  </h3>
                  <p style={{ color: "rgba(255,255,255,0.42)", fontSize: 13, lineHeight: 2, marginBottom: 36, fontWeight: 300 }}>{features[activeFeature].desc}</p>
                  <RippleBtn className="cta-btn" style={{ padding: "13px 32px", borderRadius: 50, fontSize: 11 }} onClick={() => setModalOpen(true)}>Get Started →</RippleBtn>
                </Reveal>
                <Reveal delay={0.2} from={isMobile ? "bottom" : "right"}>
                  <div className="float-anim">{features[activeFeature].preview}</div>
                </Reveal>
              </div>
            </div>
          </section>

          {/* CAPABILITIES */}
          <section style={{ background: "linear-gradient(180deg,#0c0c0c 0%,#111 100%)", padding: isMobile ? "60px 16px 80px" : "80px 20px 100px", position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 50% 36% at 50% 50%,rgba(255,140,0,0.045) 0%,transparent 68%)", pointerEvents: "none" }} />
            <NoiseOverlay opacity={0.022} />
            <div className="fade-top" style={{ background: "linear-gradient(to bottom,#0c0c0c,transparent)" }} />
            <div style={{ maxWidth: 1060, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 36 : 56 }}>
                <p style={{ color: "#FF8C00", fontSize: 10, fontWeight: 400, letterSpacing: "0.26em", textTransform: "uppercase", marginBottom: 20 }}>Everything You Need</p>
                <SplitReveal text="Power your business" style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: isMobile ? "clamp(30px,8vw,46px)" : "clamp(36px,5.5vw,64px)", fontWeight: 300, color: "#fff", letterSpacing: "-1px", justifyContent: "center", marginBottom: 18 }} delay={0.07} />
                <p style={{ color: "rgba(255,255,255,0.32)", maxWidth: 420, margin: "0 auto", fontSize: 13, lineHeight: 2, fontWeight: 300 }}>
                  Every feature you need to go from idea to live product — without stitching together a dozen tools.
                </p>
              </Reveal>
              <div style={{ display: "grid", gridTemplateColumns: capCols, gap: 12 }}>
                {capabilities.map((cap, i) => (
                  <Reveal key={i} delay={0.055 * i} from={isMobile ? "bottom" : (i % 2 === 0 ? "left" : "right")}>
                    <TiltCard className="dark-card" style={{ padding: isMobile ? "22px 20px" : "32px 28px", height: "100%", borderRadius: 20 }}
                      onMouseEnter={() => setHoveredCap(i)} onMouseLeave={() => setHoveredCap(null)}>
                      <div className="cap-card-icon" style={{ fontSize: 24, marginBottom: 20, animationDelay: (i * 0.3) + "s" }}>{cap.icon}</div>
                      <h3 style={{ fontSize: 14, fontWeight: 500, color: hoveredCap === i ? "#FF8C00" : "#fff", marginBottom: 10, transition: "color 0.4s" }}>{cap.title}</h3>
                      <p style={{ color: "rgba(255,255,255,0.36)", fontSize: 12, lineHeight: 1.95, fontWeight: 300 }}>{cap.desc}</p>
                    </TiltCard>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          {/* Dark→White atmospheric transition */}
          <div style={{ height: isMobile ? 220 : 320, background: "linear-gradient(180deg, #111111 0%, #1a0a00 14%, #3d1400 27%, #7a2e00 40%, #c45000 53%, #e87020 63%, #f0a060 72%, #f8d0a0 81%, #fdeede 89%, #fafafa 100%)", position: "relative", overflow: "hidden", marginTop: -1, marginBottom: -1 }}>
            <div style={{ position: "absolute", bottom: 0, left: "50%", transform: "translateX(-50%)", width: "180%", height: "60%", borderRadius: "50% 50% 0 0", background: "radial-gradient(ellipse 100% 100% at 50% 100%, #fafafa 0%, rgba(250,250,250,0.95) 40%, transparent 72%)", pointerEvents: "none" }} />
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 85% 38% at 50% 52%, rgba(255,110,10,0.45) 0%, rgba(200,60,0,0.12) 52%, transparent 72%)", pointerEvents: "none" }} />
          </div>

          {/* SCALE */}
          <section style={{ background: "linear-gradient(180deg,#fafafa 0%,#ffffff 20%,#fafafa 100%)", padding: isMobile ? "60px 16px 80px" : "80px 20px 90px", position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 46% 50% at 78% 46%,rgba(255,140,0,0.055) 0%,transparent 60%)", pointerEvents: "none" }} />
            <div className="fade-bottom" style={{ background: "linear-gradient(to top,#ffffff,transparent)" }} />
            <div style={{ maxWidth: 1060, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: isMobile ? 36 : 56, flexWrap: "wrap", gap: 24 }}>
                <Reveal from="left">
                  <p style={{ color: "#FF5500", fontSize: 10, fontWeight: 400, letterSpacing: "0.26em", textTransform: "uppercase", marginBottom: 18 }}>Built-In Intelligence</p>
                  <SplitReveal text="Scale without changing platforms" style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: isMobile ? "clamp(24px,6vw,38px)" : "clamp(30px,4.5vw,56px)", fontWeight: 300, color: "#000", letterSpacing: "-1px", lineHeight: 1.05 }} delay={0.09} />
                </Reveal>
                <Reveal delay={0.2} from="right">
                  <RippleBtn className="cta-btn" style={{ padding: "14px 32px", borderRadius: 50, fontSize: 11 }} onClick={() => setModalOpen(true)}>Get Started →</RippleBtn>
                </Reveal>
              </div>
              <Reveal delay={0.1} style={{ display: "grid", gridTemplateColumns: statCols, gap: 12, marginBottom: 28 }}>
                {stats.map((s, i) => (
                  <div key={i} className="stat-card" style={{ textAlign: "center", background: "#fff", borderRadius: 20, padding: isMobile ? "20px 12px" : "30px 16px", border: "1px solid rgba(0,0,0,0.05)", boxShadow: "0 4px 32px rgba(0,0,0,0.05)", transition: "transform 0.6s cubic-bezier(.22,1,.36,1),box-shadow 0.6s", animationDelay: (i * 0.5) + "s" }}
                    onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-8px) scale(1.02)"; e.currentTarget.style.boxShadow = "0 28px 68px rgba(255,140,0,0.13)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = "0 4px 32px rgba(0,0,0,0.05)"; }}>
                    <div style={{ fontSize: isMobile ? 38 : 48, fontWeight: 400, marginBottom: 8, background: "linear-gradient(135deg,#FF5500,#FF8C00)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text", lineHeight: 1, fontFamily: "'Cormorant Garamond',serif" }}>
                      <Counter target={s.value} suffix={s.suffix} />
                    </div>
                    <div style={{ color: "#aaa", fontSize: 10, fontWeight: 400, letterSpacing: "0.04em" }}>{s.label}</div>
                  </div>
                ))}
              </Reveal>
              <div style={{ display: "grid", gridTemplateColumns: scaleCols, gap: 16 }}>
                <Reveal delay={0.12} from={isMobile ? "bottom" : "left"}>
                  <TiltCard className="light-card" style={{ padding: isMobile ? 20 : 32, borderRadius: 20 }}>
                    <div style={{ display: "flex", gap: isMobile ? 14 : 28, marginBottom: 26, flexWrap: "wrap" }}>
                      {[["Visitors","85,458"],["Page Views","258,256"],["Bounce","26%"]].map((pair) => (
                        <div key={pair[0]}>
                          <div style={{ fontSize: 9, color: "#bbb", marginBottom: 5, letterSpacing: "0.1em", textTransform: "uppercase" }}>{pair[0]}</div>
                          <div style={{ fontSize: isMobile ? 20 : 24, fontWeight: 400, color: "#000", lineHeight: 1, fontFamily: "'Cormorant Garamond',serif" }}>{pair[1]}</div>
                        </div>
                      ))}
                    </div>
                    <div style={{ height: 96, display: "flex", alignItems: "flex-end", gap: 4 }}>
                      {[35,55,40,70,45,85,60,90,75,95,80,100].map((h, i) => (
                        <div key={i} style={{ flex: 1, borderRadius: "4px 4px 0 0", background: "linear-gradient(180deg,rgba(255," + (100 + i * 8) + ",0," + (0.5 + i * 0.04) + ") 0%,rgba(255,140,0,0.06) 100%)", height: h + "%", transform: "scaleY(0)", transformOrigin: "bottom", animation: "scaleIn 0.65s cubic-bezier(0.34,1.56,0.64,1) " + (i * 0.05) + "s forwards" }}
                          onMouseEnter={(e) => { e.currentTarget.style.filter = "brightness(1.35)"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.filter = ""; }} />
                      ))}
                    </div>
                    <p style={{ color: "#bbb", fontSize: 11, marginTop: 16, fontWeight: 300, lineHeight: 1.8 }}>Track real-time visitors and performance for every live website.</p>
                  </TiltCard>
                </Reveal>
                <Reveal delay={0.26} from={isMobile ? "bottom" : "right"}>
                  <TiltCard className="light-card" style={{ padding: isMobile ? 20 : 32, borderRadius: 20 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 30 }}>
                      <div style={{ width: 18, height: 18, background: "#FF8C00", borderRadius: 5, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, color: "white", fontWeight: 600 }}>G</div>
                      <span style={{ color: "#aaa", fontSize: 12, fontWeight: 300 }}>Google Lighthouse</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: isMobile ? 8 : 18 }}>
                      {[{ score: 99, label: "SEO", color: "#FF8C00" },{ score: 100, label: "Performance", color: "#FF5500" },{ score: 98, label: "Accessibility", color: "#FFB347" }].map((item) => (
                        <div key={item.label} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                          <div style={{ position: "relative", width: isMobile ? 56 : 72, height: isMobile ? 56 : 72 }}>
                            <svg style={{ width: isMobile ? 56 : 72, height: isMobile ? 56 : 72, transform: "rotate(-90deg)" }} viewBox="0 0 72 72">
                              <circle cx="36" cy="36" r="28" fill="none" stroke="#f0f0f0" strokeWidth="4" />
                              <circle cx="36" cy="36" r="28" fill="none" stroke={item.color} strokeWidth="4" strokeLinecap="round"
                                strokeDasharray={((item.score / 100) * 176) + " 176"}
                                style={{ filter: "drop-shadow(0 0 4px " + item.color + "88)", strokeDashoffset: 176, animation: "dash 2s cubic-bezier(0.22,1,0.36,1) 0.5s forwards" }} />
                            </svg>
                            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: isMobile ? 14 : 18, fontWeight: 400, color: "#000", fontFamily: "'Cormorant Garamond',serif" }}>{item.score}</div>
                          </div>
                          <span style={{ color: "#bbb", fontSize: 10, fontWeight: 300 }}>{item.label}</span>
                        </div>
                      ))}
                    </div>
                    <p style={{ color: "#bbb", fontSize: 11, marginTop: 26, fontWeight: 300, lineHeight: 1.8 }}>SEO optimization that boosts your site's traffic and reach.</p>
                  </TiltCard>
                </Reveal>
              </div>
            </div>
          </section>

          {/* BRAND */}
          <section style={{ background: "linear-gradient(180deg,#ffffff 0%,#fafafa 60%,#f5f5f5 100%)", padding: isMobile ? "60px 16px 80px" : "80px 20px 90px", position: "relative", overflow: "hidden" }}>
            <div className="fade-top" style={{ background: "linear-gradient(to bottom,#ffffff,transparent)" }} />
            <div style={{ maxWidth: 1060, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 36 : 56 }}>
                <p style={{ color: "#FF5500", fontSize: 10, fontWeight: 400, letterSpacing: "0.26em", textTransform: "uppercase", marginBottom: 20 }}>Make it uniquely yours</p>
                <SplitReveal text="Bring your brand to life" style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: isMobile ? "clamp(30px,8vw,46px)" : "clamp(36px,5.5vw,64px)", fontWeight: 300, color: "#000", letterSpacing: "-1px", justifyContent: "center" }} delay={0.07} />
              </Reveal>
              <div style={{ display: "grid", gridTemplateColumns: brandCols, gap: 16 }}>
                <Reveal delay={0.1} from={isMobile ? "bottom" : "left"}>
                  <TiltCard className="light-card" style={{ padding: isMobile ? 20 : 32, borderRadius: 20 }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 26 }}>
                      {["#000000","#111111","#FF3300","#FF5500","#FF8C00","#FFB347","#FFD280","#FFE8B5","#ffffff"].map((bg, i) => (
                        <div key={i} style={{ height: 54, borderRadius: 12, background: bg, border: bg === "#ffffff" ? "1px solid #eee" : "none", transform: "scale(0.82)", opacity: 0, animation: "scaleIn 0.55s cubic-bezier(0.34,1.56,0.64,1) " + (0.05 * i) + "s forwards", transition: "transform 0.45s cubic-bezier(.22,1,.36,1)" }}
                          onMouseEnter={(e) => { e.currentTarget.style.transform = "scale(1.1)"; e.currentTarget.style.boxShadow = "0 8px 24px " + bg + "44"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.transform = "scale(1)"; e.currentTarget.style.boxShadow = ""; }} />
                      ))}
                    </div>
                    <button onClick={() => setModalOpen(true)} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "#FFF5E0", border: "1px solid rgba(255,140,0,0.2)", borderRadius: 50, padding: "12px 0", fontSize: 11, color: "#FF5500", fontWeight: 400, letterSpacing: "0.06em", transition: "all 0.45s cubic-bezier(.22,1,.36,1)", fontFamily: "'DM Mono',monospace" }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = "#FF8C00"; e.currentTarget.style.color = "#fff"; e.currentTarget.style.transform = "translateY(-3px)"; e.currentTarget.style.boxShadow = "0 14px 40px rgba(255,140,0,0.32)"; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = "#FFF5E0"; e.currentTarget.style.color = "#FF5500"; e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = ""; }}>
                      ✦ Generate Brand Palette
                    </button>
                    <p style={{ color: "#bbb", fontSize: 11, marginTop: 16, fontWeight: 300, lineHeight: 1.85 }}>
                      <span style={{ color: "#333", fontWeight: 400 }}>Create on-brand imagery</span> for your website and marketing, instantly.
                    </p>
                  </TiltCard>
                </Reveal>
                <Reveal delay={0.24} from={isMobile ? "bottom" : "right"}>
                  <TiltCard className="light-card" style={{ padding: isMobile ? 20 : 32, borderRadius: 20 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 26, flexWrap: isMobile ? "wrap" : "nowrap", gap: 12 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                        {[{ bg: "#FF8C00", s: "✦" },{ bg: "#FF5500", s: "◈" },{ bg: "#000", s: "A" },{ bg: "#FFB347", s: "M" }].map((l, i) => (
                          <div key={i} style={{ width: 58, height: 58, borderRadius: 16, background: l.bg, display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 17, fontWeight: 500, transition: "transform 0.45s cubic-bezier(.22,1,.36,1),box-shadow 0.45s" }}
                            onMouseEnter={(e) => { e.currentTarget.style.transform = "scale(1.1) rotate(-4deg)"; e.currentTarget.style.boxShadow = "0 12px 30px " + l.bg + "66"; }}
                            onMouseLeave={(e) => { e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = ""; }}>
                            {l.s}
                          </div>
                        ))}
                      </div>
                      <div style={{ background: "#FFF5E0", border: "1px solid rgba(255,140,0,0.2)", borderRadius: 50, padding: "8px 16px", fontSize: 10, color: "#FF5500", display: "flex", alignItems: "center", gap: 7, fontWeight: 300, flexShrink: 0, letterSpacing: "0.05em" }}>
                        <div style={{ width: 5, height: 5, borderRadius: "50%", background: "#FF8C00", animation: "pulseGlow 1.6s ease infinite" }} />
                        Generating...
                      </div>
                    </div>
                    <p style={{ color: "#bbb", fontSize: 11, fontWeight: 300, lineHeight: 1.85 }}>
                      <span style={{ color: "#333", fontWeight: 400 }}>AI-crafted logos</span> that fit your brand's style, color, and tone perfectly.
                    </p>
                  </TiltCard>
                </Reveal>
              </div>
            </div>
          </section>

          {/* FAQ */}
          <section style={{ background: "linear-gradient(180deg,#ffffff 0%,#f5f5f5 100%)", padding: isMobile ? "70px 16px 80px" : "100px 20px 110px", position: "relative", overflow: "hidden", marginBottom: 0 }}>
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 60% 50% at 50% 0%, rgba(255,140,0,0.04) 0%, transparent 60%)", pointerEvents: "none" }} />
            <div style={{ maxWidth: 760, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 48 : 72 }}>
                <p style={{ color: "#FF8C00", fontSize: 10, fontWeight: 400, letterSpacing: "0.26em", textTransform: "uppercase", marginBottom: 18 }}>Got Questions?</p>
                <SplitReveal text="Still have questions?" style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: isMobile ? "clamp(32px,9vw,50px)" : "clamp(40px,5.5vw,68px)", fontWeight: 300, color: "#000", letterSpacing: "-1.5px", justifyContent: "center", lineHeight: 1 }} delay={0.06} />
                <p style={{ color: "rgba(0,0,0,0.38)", fontSize: 13, marginTop: 18, lineHeight: 1.9, fontWeight: 300 }}>
                  We tried to answer them all. But if we missed yours — we're just an email away.
                </p>
              </Reveal>

              {[
                {
                  q: "What exactly is Aakaar.io?",
                  a: "Aakaar is an AI-powered website builder that generates complete, full-stack websites from a single text prompt. Not just a landing page — we're talking real pages, real backend logic, a database, and a live deployment. You describe your idea, we build the site.",
                },
                {
                  q: "Do I need to know how to code?",
                  a: "Not even a little bit. Aakaar is designed so anyone — a founder, a freelancer, a baker, a band — can go from idea to live website without touching a single line of code. If you can describe your business in a sentence, you can build with Aakaar.",
                },
                {
                  q: "How is this different from Webflow, Wix, or Squarespace?",
                  a: "Those tools give you templates and a drag-and-drop editor. Aakaar generates your site from scratch based on what you actually need — including backend logic and a connected database. It's the difference between assembling furniture and having it built for you.",
                },
                {
                  q: "What do you mean by 'real backend and database'?",
                  a: "Most website builders only handle the frontend — what visitors see. Aakaar provisions real backend APIs and a connected database for your site, so you can accept form submissions, store user data, handle authentication, and more — all without writing any server code.",
                },
                {
                  q: "How fast does it actually generate a site?",
                  a: "Most sites are ready in under 5 seconds. We're not streaming a template — we're generating a unique site tailored to your prompt. The average generation time right now is 4.2 seconds.",
                },
                {
                  q: "Can I customise the site after it's generated?",
                  a: "Yes — completely. Every element on the page is editable. Click to change text, swap images, adjust colors, rearrange sections, or ask Aakaar to regenerate any part. Think of the first generation as a very good starting point, not a locked-in result.",
                },
                {
                  q: "What does early access mean?",
                  a: "We're onboarding users in waves to keep quality high and collect real feedback. Early access means you get in before the public launch, help shape the product, and lock in founder-tier pricing. Spots are limited per wave.",
                },
              ].map((item, i) => (
                <FAQItem key={i} q={item.q} a={item.a} index={i} />
              ))}

              <Reveal delay={0.3} style={{ textAlign: "center", marginTop: 52 }}>
                <p style={{ color: "rgba(0,0,0,0.35)", fontSize: 12, fontWeight: 300, marginBottom: 18 }}>
                  Still not answered? We read every email.
                </p>
                <button onClick={() => setModalOpen(true)} style={{ display: "inline-flex", alignItems: "center", gap: 10, background: "rgba(255,140,0,0.06)", border: "1px solid rgba(255,140,0,0.22)", borderRadius: 50, padding: "12px 28px", fontSize: 12, color: "#FF5500", fontWeight: 400, letterSpacing: "0.05em", transition: "all 0.4s cubic-bezier(.22,1,.36,1)", fontFamily: "'DM Mono',monospace", cursor: "none" }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = "#FF8C00"; e.currentTarget.style.color = "#fff"; e.currentTarget.style.borderColor = "#FF8C00"; e.currentTarget.style.transform = "translateY(-3px)"; e.currentTarget.style.boxShadow = "0 14px 40px rgba(255,140,0,0.28)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(255,140,0,0.06)"; e.currentTarget.style.color = "#FF5500"; e.currentTarget.style.borderColor = "rgba(255,140,0,0.22)"; e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = ""; }}>
                  ✉ Contact us
                </button>
              </Reveal>
            </div>
          </section>

          {/* White→Dark straight fade */}
          <div style={{ height: isMobile ? 200 : 280, background: "linear-gradient(180deg, #f5f5f5 0%, #d8d8d8 8%, #a0a0a0 18%, #686868 30%, #383838 44%, #1c1c1c 58%, #0e0e0e 72%, #080808 100%)", position: "relative", overflow: "hidden", marginTop: 0, marginBottom: -1 }}>
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 100% 55% at 50% 0%, rgba(255,255,255,0.12) 0%, transparent 65%)" }} />
            <NoiseOverlay opacity={0.018} />
          </div>

          {/* CTA */}
          <section style={{ position: "relative", minHeight: "86vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: isMobile ? "80px 16px" : "100px 20px", background: "#080808", marginTop: -1 }}>
            <div style={{ position: "absolute", inset: 0, backgroundImage: "url(" + BOTTOM_IMG + ")", backgroundSize: "cover", backgroundPosition: "center 60%" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,rgba(8,8,8,0) 0%,rgba(0,0,0,0.45) 35%,rgba(0,0,0,0.72) 100%)" }} />
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 56% 46% at 50% 55%,rgba(255,140,0,0.16) 0%,transparent 68%)" }} />
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 88% 88% at 50% 50%,transparent 42%,rgba(0,0,0,0.55) 100%)" }} />
            <NoiseOverlay opacity={0.016} />
            <div style={{ position: "relative", zIndex: 10, maxWidth: 580, margin: "0 auto", textAlign: "center" }}>
              <Reveal>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 9, background: "rgba(255,140,0,0.08)", border: "1px solid rgba(255,140,0,0.25)", borderRadius: 999, padding: "7px 22px", fontSize: 10, color: "#FF8C00", marginBottom: 38, fontWeight: 400, letterSpacing: "0.12em", textTransform: "uppercase" }}>
                  <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#FF8C00", display: "inline-block", animation: "pulseGlow 2s ease infinite" }} />
                  Early access now open
                </div>
              </Reveal>
              <Reveal delay={0.14}>
                <h2 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: isMobile ? "clamp(42px,11vw,68px)" : "clamp(48px,8.5vw,96px)", fontWeight: 300, marginBottom: 24, color: "white", letterSpacing: "-2px", lineHeight: 0.95 }}>
                  <span className="orange-text" style={{ fontWeight: 400, fontStyle: "italic" }}>Start building</span>
                  <br />
                  for free today
                </h2>
              </Reveal>
              <Reveal delay={0.28}>
                <p style={{ color: "rgba(255,255,255,0.45)", fontSize: isMobile ? 12 : 13, marginBottom: 50, maxWidth: 400, margin: "0 auto 50px", lineHeight: 2, fontWeight: 300 }}>
                  Join thousands building their dream websites with Aakaar.io — no code, no DevOps, no limits.
                </p>
              </Reveal>
              <Reveal delay={0.4}>
                <div style={{ display: "flex", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
                  <RippleBtn className="cta-btn" style={{ padding: isMobile ? "13px 28px" : "15px 38px", borderRadius: 50, fontSize: 11, boxShadow: "0 10px 40px rgba(255,140,0,0.38)" }} onClick={() => setModalOpen(true)}>
                    Get Early Access →
                  </RippleBtn>
                  <button className="outline-btn" style={{ padding: isMobile ? "13px 28px" : "15px 38px", borderRadius: 50, fontSize: 11 }} onClick={() => setModalOpen(true)}>
                    View Templates
                  </button>
                </div>
              </Reveal>
            </div>
          </section>

          {/* Scroll to top */}
          <button onClick={() => { targetY.current = 0; }}
            style={{ position: "fixed", bottom: 28, right: 28, zIndex: 10001, width: 44, height: 44, borderRadius: "50%", background: "linear-gradient(135deg,#FF8C00,#FF4500)", border: "none", color: "white", fontSize: 17, display: "flex", alignItems: "center", justifyContent: "center", opacity: showTop ? 1 : 0, pointerEvents: showTop ? "auto" : "none", transition: "opacity 0.6s cubic-bezier(.22,1,.36,1),transform 0.6s cubic-bezier(.22,1,.36,1)", transform: showTop ? "scale(1)" : "scale(0.5)", boxShadow: "0 6px 28px rgba(255,140,0,0.48)", cursor: "none" }}>
            ↑
          </button>

        </div>
      </div>
    </div>
  );
}