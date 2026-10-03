'use client';

/**
 * ShareModal
 * ----------------------------------------
 * Invite people to a project — the familiar "email + role, or share a
 * link" pattern (Figma, Linear, Notion all use some version of it), but
 * built from scratch and skinned entirely in our own brand: dark glass,
 * the live accent colour (var(--c-main), the same token the landing page's
 * Brand Identity generator writes), Sora for the title, Plus Jakarta Sans
 * for the body. Nothing here is copied from another product's UI.
 *
 * Front-end prototype: there is no invitations backend yet, so invites are
 * kept in this browser (localStorage) and no email is actually sent. It's
 * built so wiring in a real endpoint later only means swapping the two
 * `persist over storage` — the component's own shape doesn't change.
 */

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronDown,
  Crown,
  Globe2,
  Link2,
  Mail,
  Share2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import styles from './ShareModal.module.css';

const STORAGE_KEY = 'aakaario:share:invites';
const LINK_ACCESS_KEY = 'aakaario:share:link-access';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLES = {
  edit: { label: 'Can edit', hint: 'Can change and comment on this project' },
  view: { label: 'Can view', hint: 'Can look, but not make changes' },
};

function loadInvites() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveInvites(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* storage blocked — the list still works for this visit */
  }
}

function initials(email) {
  const name = email.split('@')[0].replace(/[._-]+/g, ' ').trim();
  const parts = name.split(' ').filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return letters.toUpperCase();
}

function RolePicker({ value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className={styles.roleWrap}>
      <button
        type="button"
        className={styles.roleBtn}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
      >
        {ROLES[value].label}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <ul className={styles.roleMenu} role="listbox">
          {Object.entries(ROLES).map(([key, r]) => (
            <li key={key}>
              <button
                type="button"
                role="option"
                aria-selected={key === value}
                className={styles.roleOption}
                onClick={() => {
                  onChange(key);
                  setOpen(false);
                }}
              >
                <span className={styles.roleOptionText}>
                  <span>{r.label}</span>
                  <small>{r.hint}</small>
                </span>
                {key === value && <Check size={14} aria-hidden="true" className={styles.roleCheck} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ShareModal({ isOpen, onClose, projectName = 'this project', shareUrl }) {
  const [invites, setInvites] = useState([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('edit');
  const [touched, setTouched] = useState(false);
  const [linkAccess, setLinkAccess] = useState('restricted'); // 'restricted' | 'view' | 'edit'
  const [copied, setCopied] = useState(false);
  const emailRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setInvites(loadInvites());
    try {
      setLinkAccess(localStorage.getItem(LINK_ACCESS_KEY) || 'restricted');
    } catch {
      setLinkAccess('restricted');
    }
    const t = setTimeout(() => emailRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  const emailValid = EMAIL_RE.test(email.trim());
  const alreadyInvited = invites.some((i) => i.email.toLowerCase() === email.trim().toLowerCase());

  const sendInvite = (e) => {
    e.preventDefault();
    setTouched(true);
    if (!emailValid || alreadyInvited) return;
    const next = [
      { email: email.trim(), role, invitedAt: Date.now() },
      ...invites,
    ];
    setInvites(next);
    saveInvites(next);
    setEmail('');
    setTouched(false);
    emailRef.current?.focus();
  };

  const updateRole = (targetEmail, nextRole) => {
    const next = invites.map((i) => (i.email === targetEmail ? { ...i, role: nextRole } : i));
    setInvites(next);
    saveInvites(next);
  };

  const removeInvite = (targetEmail) => {
    const next = invites.filter((i) => i.email !== targetEmail);
    setInvites(next);
    saveInvites(next);
  };

  const setLink = (next) => {
    setLinkAccess(next);
    try {
      localStorage.setItem(LINK_ACCESS_KEY, next);
    } catch {
      /* storage blocked — the choice still applies for this visit */
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl || window.location.href);
    } catch {
      /* clipboard blocked — the button still shows the link is ready to copy manually */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className={styles.backdrop}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={panelRef}
            className={styles.panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-title"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ type: 'spring', damping: 26, stiffness: 320 }}
          >
            <header className={styles.head}>
              <span className={styles.headIcon} aria-hidden="true">
                <Share2 size={16} />
              </span>
              <h2 id="share-title" className={styles.title}>
                Share {projectName}
              </h2>
              <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <form className={styles.inviteRow} onSubmit={sendInvite}>
              <div className={styles.inviteField} data-invalid={touched && email && !emailValid ? 'true' : 'false'}>
                <Mail size={15} aria-hidden="true" className={styles.inviteIcon} />
                <label htmlFor="share-email" className={styles.srOnly}>
                  Email address to invite
                </label>
                <input
                  id="share-email"
                  ref={emailRef}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => setTouched(true)}
                  placeholder="Invite by email"
                  autoComplete="email"
                />
              </div>
              <RolePicker value={role} onChange={setRole} />
              <button type="submit" className={styles.inviteBtn} disabled={!emailValid || alreadyInvited}>
                <UserPlus size={15} aria-hidden="true" />
                Invite
              </button>
            </form>
            {touched && email && !emailValid && (
              <p className={styles.fieldError} role="alert">
                That doesn’t look like an email address yet.
              </p>
            )}
            {alreadyInvited && emailValid && (
              <p className={styles.fieldError} role="alert">
                {email.trim()} is already invited.
              </p>
            )}

            <div className={styles.people}>
              <div className={styles.personRow}>
                <span className={styles.avatar} aria-hidden="true">
                  <Crown size={13} />
                </span>
                <span className={styles.personText}>
                  <span className={styles.personName}>You</span>
                  <span className={styles.personSub}>Owns this project</span>
                </span>
                <span className={styles.ownerBadge}>Owner</span>
              </div>

              {invites.length === 0 ? (
                <p className={styles.empty}>
                  <Users size={14} aria-hidden="true" />
                  Nobody else has been invited yet.
                </p>
              ) : (
                <ul className={styles.personList}>
                  {invites.map((inv) => (
                    <li key={inv.email} className={styles.personRow}>
                      <span className={styles.avatar} aria-hidden="true">{initials(inv.email)}</span>
                      <span className={styles.personText}>
                        <span className={styles.personName}>{inv.email}</span>
                        <span className={styles.personSub}>Invited, not yet joined</span>
                      </span>
                      <RolePicker value={inv.role} onChange={(r) => updateRole(inv.email, r)} />
                      <button
                        type="button"
                        className={styles.removeBtn}
                        onClick={() => removeInvite(inv.email)}
                        aria-label={`Remove ${inv.email}`}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={styles.linkSection}>
              <span className={styles.linkIcon} aria-hidden="true">
                {linkAccess === 'restricted' ? <Link2 size={15} /> : <Globe2 size={15} />}
              </span>
              <span className={styles.linkText}>
                <span className={styles.linkTitle}>
                  {linkAccess === 'restricted' ? 'Only invited people' : 'Anyone with the link'}
                </span>
                <span className={styles.linkSub}>
                  {linkAccess === 'restricted'
                    ? 'People must be invited by email to open this'
                    : `Anyone who has the link can ${linkAccess === 'edit' ? 'edit' : 'view'}`}
                </span>
              </span>
              <select
                className={styles.linkSelect}
                value={linkAccess}
                onChange={(e) => setLink(e.target.value)}
                aria-label="Who can access with the link"
              >
                <option value="restricted">Restricted</option>
                <option value="view">Anyone — can view</option>
                <option value="edit">Anyone — can edit</option>
              </select>
            </div>

            <footer className={styles.foot}>
              <button type="button" className={styles.copyBtn} onClick={copyLink}>
                {copied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
                {copied ? 'Link copied' : 'Copy link'}
              </button>
              <button type="button" className={styles.doneBtn} onClick={onClose}>
                Done
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
