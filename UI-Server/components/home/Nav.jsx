'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import Logo from './Logo';
import s from './home.module.css';

// On the home page "Product" and the logo are places on the page; on any other
// page they lead back to the home page.
const links = (home) => [
  { label: 'Product', href: home ? '#story' : '/#story' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Templates', href: '/templates' },
];

const noSubscribe = () => () => {};
const isApple = () => /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

// The palette (components/kit/KitHost) is opened by its keyboard shortcut only,
// so the hint presses that shortcut.
const openPalette = () =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true }));

export default function Nav({ home = true }) {
  const LINKS = links(home);
  const topRef = useRef(null);
  const toggleRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const apple = useSyncExternalStore(noSubscribe, isApple, () => false);

  // "scrolled" = the marker at the top of the page is out of view
  useEffect(() => {
    const io = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting));
    io.observe(topRef.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <span ref={topRef} className={s.navMarker} aria-hidden="true" />
      <header className={s.nav} data-solid={scrolled || open ? 'true' : undefined}>
        <div className={`${s.container} ${s.navRow}`}>
          <NavLogo home={home} />

          <nav className={s.navLinks} aria-label="Main">
            {LINKS.map(({ label, href }) => (
              <NavLink key={href} href={href} className={s.navLink}>
                {label}
              </NavLink>
            ))}
          </nav>

          <div className={s.navActions}>
            <button
              type="button"
              className={s.navKeys}
              onClick={openPalette}
              aria-label="Open the command palette"
              aria-keyshortcuts="Control+K Meta+K"
            >
              {apple ? '⌘ K' : 'Ctrl K'}
            </button>
            <Link href="/login" className={`${s.navLink} ${s.navSignIn}`}>
              <span className={s.underline}>Sign in</span>
            </Link>
            <Link href="/prompt-entry" className={s.button}>
              Start building
            </Link>
            <button
              ref={toggleRef}
              type="button"
              className={s.navToggle}
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-controls="home-menu"
              aria-label={open ? 'Close menu' : 'Open menu'}
            >
              {open ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <nav id="home-menu" className={s.navMenu} aria-label="Menu" hidden={!open}>
          {[...LINKS, { label: 'Sign in', href: '/login' }].map(({ label, href }) => (
            <NavLink key={href} href={href} className={s.navMenuLink} onClick={() => setOpen(false)}>
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
    </>
  );
}

function NavLogo({ home }) {
  const img = <Logo />;
  return home ? (
    <a href="#top" className={s.navLogo} aria-label="AakaarIO, back to top">
      {img}
    </a>
  ) : (
    <Link href="/" className={s.navLogo} aria-label="AakaarIO home">
      {img}
    </Link>
  );
}

// On-page links stay plain anchors: Lenis eases those (SmoothScroll.jsx).
function NavLink({ href, children, ...props }) {
  const Tag = href.startsWith('#') ? 'a' : Link;
  return (
    <Tag href={href} {...props}>
      <span className={s.underline}>{children}</span>
    </Tag>
  );
}
