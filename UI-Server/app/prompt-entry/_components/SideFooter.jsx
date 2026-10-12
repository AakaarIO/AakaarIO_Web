'use client';

/**
 * SideFooter
 * ----------------------------------------
 * Pinned to the bottom of the left panel:
 *  - Settings (icon): a small panel with this page's display preferences —
 *    the cursor effect and the moving background glyphs. Saved per browser.
 *  - Profile: signed out → goes to Sign in. Signed in → a menu with Open
 *    Canvas, Change password and Sign out.
 * In the collapsed rail both shrink to icons.
 *
 * The menus are FloatingMenus (their own layer), so the panel's clipped
 * edges can't cut them off; they open above the button, or beside it when
 * the panel is collapsed.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BriefcaseBusiness, ChevronUp, KeyRound, LogOut, Settings, Sparkles, User } from 'lucide-react';
import { clearSession, isPremium } from '@/lib/auth';
import styles from '../prompt-entry.module.css';
import FloatingMenu, { usePopover } from './FloatingMenu';

function Switch({ id, label, hint, checked, onChange }) {
  return (
    <div className={styles.prefRow}>
      <span className={styles.prefText}>
        <span id={`${id}-label`} className={styles.prefLabel}>
          {label}
        </span>
        <span className={styles.prefHint}>{hint}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        className={styles.switch}
        onClick={() => onChange(!checked)}
      >
        <span className={styles.switchKnob} aria-hidden="true" />
      </button>
    </div>
  );
}

export default function SideFooter({ compact, prefs, onPrefsChange }) {
  const router = useRouter();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const {
    open: settingsOpen,
    setOpen: setSettingsOpen,
    wrapRef: settingsWrap,
    btnRef: settingsBtn,
    menuRef: settingsMenu,
  } = usePopover();
  const {
    open: profileOpen,
    setOpen: setProfileOpen,
    wrapRef: profileWrap,
    btnRef: profileBtn,
    menuRef: profileMenu,
  } = usePopover();

  useEffect(() => {
    try {
      setIsLoggedIn(!!localStorage.getItem('authToken'));
    } catch {
      setIsLoggedIn(false);
    }
  }, []);

  const signOut = () => {
    clearSession();
    setIsLoggedIn(false);
    router.push('/');
  };

  const profileInner = (
    <>
      <span className={styles.profileAvatar} aria-hidden="true">
        <User size={16} />
      </span>
      {!compact && (
        <span className={styles.profileText}>
          <span className={styles.profileName}>Profile</span>
          <span className={styles.profileSub}>{isLoggedIn ? 'Signed in' : 'Sign in to save your work'}</span>
        </span>
      )}
    </>
  );

  return (
    <div className={`${styles.sideFoot} ${compact ? styles.sideFootCompact : ''}`}>
      <div ref={settingsWrap} className={styles.dropdownWrap}>
        <button
          ref={settingsBtn}
          type="button"
          className={styles.iconBtn}
          aria-label="Settings"
          aria-expanded={settingsOpen}
          aria-controls="side-settings"
          onClick={() => setSettingsOpen((v) => !v)}
          data-cursor={compact ? 'Settings' : undefined}
        >
          <Settings size={18} aria-hidden="true" />
        </button>
        {settingsOpen && (
          <FloatingMenu
            anchorRef={settingsBtn}
            menuRef={settingsMenu}
            placement={compact ? 'right' : 'up'}
            onClose={() => setSettingsOpen(false)}
            id="side-settings"
            role="dialog"
            aria-label="Settings"
            className={`${styles.glass} ${styles.glassDeep} ${styles.menuWide}`}
          >
            <p className={styles.menuTitle}>Display</p>
            <Switch
              id="pref-cursor"
              label="Cursor effect"
              hint="Brackets that follow your pointer"
              checked={prefs.cursor}
              onChange={(v) => onPrefsChange({ ...prefs, cursor: v })}
            />
            <Switch
              id="pref-glyphs"
              label="Background animation"
              hint="The glowing characters behind the page"
              checked={prefs.glyphs}
              onChange={(v) => onPrefsChange({ ...prefs, glyphs: v })}
            />
            <div className={styles.menuDivider} />
            {/* everything else: assistants, editor theme, motion, data */}
            <Link href="/settings" className={styles.menuItem} onClick={() => setSettingsOpen(false)}>
              <Settings size={16} aria-hidden="true" /> All settings
            </Link>
          </FloatingMenu>
        )}
      </div>

      {isLoggedIn ? (
        <div ref={profileWrap} className={styles.dropdownWrap}>
          <button
            ref={profileBtn}
            type="button"
            className={styles.profileBtn}
            aria-label={compact ? 'Profile' : undefined}
            aria-expanded={profileOpen}
            aria-controls="side-profile"
            onClick={() => setProfileOpen((v) => !v)}
          >
            {profileInner}
            {!compact && <ChevronUp size={16} aria-hidden="true" className={styles.profileChevron} />}
          </button>
          {profileOpen && (
            <FloatingMenu
              anchorRef={profileBtn}
              menuRef={profileMenu}
              placement={compact ? 'right' : 'up'}
              onClose={() => setProfileOpen(false)}
              id="side-profile"
              className={`${styles.glass} ${styles.glassDeep} ${styles.menuWide}`}
            >
              <Link href="/editor" className={styles.menuItem}>
                <Sparkles size={16} aria-hidden="true" /> Open Canvas
              </Link>
              <Link href="/workspace/crm" className={styles.menuItem}>
                <BriefcaseBusiness size={16} aria-hidden="true" /> CRM &amp; Maintenance
                {!isPremium() && <span className={styles.menuBadge}>ORION</span>}
              </Link>
              <Link href="/change-password" className={styles.menuItem}>
                <KeyRound size={16} aria-hidden="true" /> Change password
              </Link>
              <div className={styles.menuDivider} />
              <button type="button" className={`${styles.menuItem} ${styles.menuItemDanger}`} onClick={signOut}>
                <LogOut size={16} aria-hidden="true" /> Sign out
              </button>
            </FloatingMenu>
          )}
        </div>
      ) : (
        <Link href="/login" className={styles.profileBtn} aria-label={compact ? 'Profile — sign in' : undefined}>
          {profileInner}
        </Link>
      )}
    </div>
  );
}
