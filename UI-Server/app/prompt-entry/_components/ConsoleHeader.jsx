'use client';

/**
 * ConsoleHeader
 * ----------------------------------------
 * No bar — three floating glass capsules over the page:
 *  - Left:   the Aakaar.io logo.
 *  - Centre: a pill switcher between the main pages — Build (this page),
 *            Templates and Gallery. The highlight sits on the current page,
 *            glides to whichever item is hovered or focused (CSS transition), and
 *            returns on leave.
 *  - Right:  Sign In, or the account menu (Open Canvas, Settings, Sign Out) when
 *            signed in. (Get Started lives on the landing page.)
 * On small screens the logo and Sign In shrink to icons so all three fit.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useHomeHref } from '@/lib/homeHref';
import { usePathname, useRouter as useNextRouter } from 'next/navigation';
import { useRouter } from '@/lib/navigate';
import { Cloud, Code2, FileText, Image as ImageIcon, LogIn, LogOut, Settings, Sparkles, User, Wrench } from 'lucide-react';
import BrandWordmark from './BrandWordmark';
import { CRM_PATH, WARP_KEY } from '@/lib/orion';
import OrionWarp, { WARP_MS } from './OrionWarp';
import styles from '../prompt-entry.module.css';
import CreditsPill from '@/components/credits/CreditsPill';
// motionBase, not motion: this header is on every page, so it stays GSAP-free
// and the indicator / entrance / menu animate with CSS.
import { prefersReducedMotion, trackGlass, useIsoLayoutEffect } from './motionBase';

const PAGES = [
  { href: '/prompt-entry', label: 'Build', Icon: Code2, match: (p) => p === '/prompt-entry' },
  { href: '/templates', label: 'Templates', Icon: FileText, match: (p) => p === '/templates' || p.startsWith('/templates/') },
  { href: '/gallery', label: 'Gallery', Icon: ImageIcon, match: (p) => p === '/gallery' || p.startsWith('/gallery/') },
  { href: '/deployer', label: 'Deploy', Icon: Cloud, match: (p) => p === '/deployer' || p.startsWith('/deployer/') },
  { href: '/maintenance', label: 'Maintain', Icon: Wrench, match: (p) => p === '/maintenance' || p.startsWith('/maintenance/') },
];

function PillNav({ pathname }) {
  const navRef = useRef(null);
  const indRef = useRef(null);
  const itemRefs = useRef([]);
  const placed = useRef(false);
  const activeIndex = PAGES.findIndex((p) => p.match(pathname || ''));

  const moveTo = useCallback((i, animate = true) => {
    const el = itemRefs.current[i];
    const ind = indRef.current;
    if (!el || !ind) return;
    const glide = animate && placed.current && !prefersReducedMotion();
    ind.style.transition = glide ? '' : 'none';
    ind.style.transform = `translateX(${el.offsetLeft}px)`;
    ind.style.width = `${el.offsetWidth}px`;
    ind.style.opacity = '1';
    placed.current = true;
  }, []);

  const rest = useCallback(() => {
    if (activeIndex >= 0) moveTo(activeIndex);
    else if (indRef.current) indRef.current.style.opacity = '0';
  }, [activeIndex, moveTo]);

  // Sit on the current page; re-measure when fonts load or the size changes.
  useIsoLayoutEffect(() => {
    if (activeIndex >= 0) moveTo(activeIndex, false);
    else if (indRef.current) indRef.current.style.opacity = '0';
  }, [activeIndex, moveTo]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      if (activeIndex >= 0) moveTo(activeIndex, false);
    });
    ro.observe(nav);
    return () => ro.disconnect();
  }, [activeIndex, moveTo]);

  return (
    <nav
      ref={navRef}
      aria-label="Pages"
      className={`${styles.pillNav} ${styles.glass}`}
      onMouseLeave={rest}
      onPointerMove={trackGlass}
    >
      <span ref={indRef} className={styles.pillInd} aria-hidden="true" />
      {PAGES.map((page, i) => {
        const current = i === activeIndex;
        return (
          <Link
            key={page.href}
            ref={(el) => (itemRefs.current[i] = el)}
            href={page.href}
            className={styles.pillLink}
            aria-label={page.label}
            aria-current={current ? 'page' : undefined}
            onMouseEnter={() => moveTo(i)}
            onFocus={() => moveTo(i)}
            onBlur={rest}
          >
            <page.Icon className={styles.pillIcon} size={18} strokeWidth={1.8} aria-hidden="true" />
            <span className={styles.pillLabel}>{page.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

// showNav={false} hides the Build · Templates · Gallery pill (e.g. on
// /settings, which has its own navigation) — the slot stays, so the logo and
// account button keep their places.
export default function ConsoleHeader({ showNav = true }) {
  const router = useRouter();
  const home = useHomeHref();
  const pathname = usePathname();
  const headerRef = useRef(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  useEffect(() => {
    try {
      setIsLoggedIn(!!localStorage.getItem('authToken'));
    } catch {
      setIsLoggedIn(false);
    }
  }, []);

  // Close the account menu on navigation and on outside click.
  useEffect(() => {
    setUserMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onDown = (e) => {
      if (headerRef.current && !headerRef.current.contains(e.target)) setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // Entrance: the three capsules drop in one after another (CSS, see
  // .header [data-capsule]). data-calm turns the header's motion off when the
  // system or the app's own "Reduce motion" setting asks for it.
  useIsoLayoutEffect(() => {
    if (headerRef.current && prefersReducedMotion()) headerRef.current.dataset.calm = 'true';
  }, []);

  const closeUserMenu = useCallback(() => setUserMenuOpen(false), []);

  const handleLogout = () => {
    try {
      localStorage.removeItem('authToken');
    } catch {
      /* storage unavailable */
    }
    setIsLoggedIn(false);
    router.push('/');
  };

  return (
    <header ref={headerRef} className={styles.header}>
      <Link
        href={home}
        className={`${styles.brand} ${styles.brandCapsule} ${styles.glass}`}
        aria-label="Aakaar.io home"
        onPointerMove={trackGlass}
        data-capsule
      >
        <BrandWordmark />
      </Link>

      <div data-capsule className={styles.pillSlot}>
        {showNav && (
          <div className={styles.navCluster}>
            <PillNav pathname={pathname} />
            <OrionButton pathname={pathname} />
          </div>
        )}
      </div>

      <div className={styles.actions} data-capsule>
        {isLoggedIn && <CreditsPill />}
        {isLoggedIn ? (
          <div className={styles.dropdownWrap}>
            <button
              type="button"
              className={`${styles.avatar} ${styles.glass}`}
              aria-label="Account menu"
              aria-expanded={userMenuOpen}
              aria-controls="menu-user"
              onClick={() => setUserMenuOpen((v) => !v)}
              onPointerMove={trackGlass}
            >
              <User size={18} aria-hidden="true" />
            </button>
            {userMenuOpen && (
              <UserMenu onOpenCanvas={() => router.push('/editor')} onSettings={() => router.push('/settings')} onLogout={handleLogout} onClose={closeUserMenu} />
            )}
          </div>
        ) : (
          <Link
            href="/login"
            className={`${styles.signIn} ${styles.glass}`}
            aria-label="Sign in"
            onPointerMove={trackGlass}
          >
            <LogIn size={16} aria-hidden="true" />
            <span className={styles.signInText}>Sign In</span>
          </Link>
        )}
      </div>
    </header>
  );
}

function UserMenu({ onOpenCanvas, onSettings, onLogout, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div ref={ref} id="menu-user" className={`${styles.menu} ${styles.menuRight} ${styles.glass} ${styles.menuPop}`}>
      <button type="button" className={styles.menuItem} onClick={onOpenCanvas}>
        <Sparkles size={16} aria-hidden="true" /> Open Canvas
      </button>
      <button type="button" className={styles.menuItem} onClick={onSettings}>
        <Settings size={16} aria-hidden="true" /> Settings
      </button>
      <div className={styles.menuDivider} />
      <button type="button" className={`${styles.menuItem} ${styles.menuItemDanger}`} onClick={onLogout}>
        <LogOut size={16} aria-hidden="true" /> Sign Out
      </button>
    </div>
  );
}

// Orion — the planet pill next to the page switcher opens ORION, the CRM
// (/workspace/crm signs the user in with the same account; lib/orion.js).
// A light sweeps its border and a moon circles the planet; a click plays
// OrionWarp (fly into the planet) before navigating. Modified clicks and
// reduced motion keep the plain link.
function OrionButton({ pathname }) {
  const active = (pathname || '').startsWith(CRM_PATH);
  const router = useNextRouter();
  const iconRef = useRef(null);
  const [warp, setWarp] = useState(null);

  const prefetch = () => router.prefetch?.(CRM_PATH);

  const onClick = (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (prefersReducedMotion() || !iconRef.current || active) return;
    e.preventDefault();
    prefetch();
    try {
      sessionStorage.setItem(WARP_KEY, '1'); // the launcher shortens its splash
    } catch {
      /* storage blocked */
    }
    setWarp(iconRef.current.getBoundingClientRect());
  };

  // Navigate when the warp ends; the overlay stays on its last (ORION-black)
  // frame until this header unmounts with the old page.
  const onDone = useCallback(() => router.push(CRM_PATH), [router]);

  // Safety net: if the navigation never lands, give the page back.
  useEffect(() => {
    if (!warp) return undefined;
    const t = setTimeout(() => setWarp(null), WARP_MS + 6000);
    return () => clearTimeout(t);
  }, [warp]);

  return (
    <>
      <Link
        href={CRM_PATH}
        className={styles.navOrb}
        data-active={active ? 'true' : undefined}
        aria-current={active ? 'page' : undefined}
        aria-label="Open ORION CRM"
        title="ORION CRM"
        onClick={onClick}
        onPointerEnter={prefetch}
        onFocus={prefetch}
      >
        <span className={styles.navOrbIcon} ref={iconRef}>
          <PlanetMark />
        </span>
        <span className={styles.navOrbLabel}>ORION</span>
      </Link>
      {warp && <OrionWarp from={warp} iconRatio={25 / 48} onDone={onDone} />}
    </>
  );
}

// The Orion logo: an orange planet with a white ring, and a moon on orbit.
function PlanetMark() {
  return (
    <svg viewBox="0 0 48 48" width="30" height="30" aria-hidden="true">
      <defs>
        <linearGradient id="orbPlanet" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffb347" />
          <stop offset="1" stopColor="#ff6b00" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="12.5" fill="none" stroke="url(#orbPlanet)" strokeWidth="3.4" />
      <g className={styles.navOrbRing}>
        <path d="M6.5 33.5c-2.6-3.4 6.4-10.9 17.6-15.7 10.6-4.6 19-5.6 17.6-1.9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M41.7 15.9c1.5 3.6-7.4 10.9-18.2 15.3C13 35.4 6 35.7 6.5 33.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" opacity="0.9" />
      </g>
      {/* the moon: in front of the planet on the lower half of its orbit, dim behind it */}
      <g transform="rotate(-24 24 24)">
        <circle r="2.1" fill="#ffd9a0">
          <animateMotion dur="5s" repeatCount="indefinite" path="M4 24a20 8 0 1 0 40 0a20 8 0 1 0-40 0" />
          <animate attributeName="opacity" dur="5s" repeatCount="indefinite" keyTimes="0;0.48;0.54;0.96;1" values="1;1;0.15;0.15;1" />
        </circle>
      </g>
    </svg>
  );
}
