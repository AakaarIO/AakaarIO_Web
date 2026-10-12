'use client';

/**
 * usePresence
 * ----------------------------------------
 * Real-time collaboration for Canvas.io: one WebSocket per project id,
 * broadcasting cursor position, selection, and (debounced, by the caller)
 * canvas edits to everyone else looking at the same project. Last-write-wins
 * on the canvas payload — no CRDT/operational-transform — which is fine for
 * a few people nudging elements, not a general concurrent editor.
 *
 * Cursor coordinates are exchanged in CANVAS WORLD SPACE (pre pan/zoom), so
 * rendering a peer's cursor as a child of the same pan/zoom-transformed
 * container the elements live in places it correctly for every viewer
 * without each client needing to know anyone else's pan/zoom.
 */

import { useEffect, useRef, useState } from 'react';
import { API_BASE } from '@/lib/api';
import { authProtocols, getToken } from '@/lib/auth';

const GUEST_ADJ = ['Swift', 'Amber', 'Quiet', 'Bold', 'Calm', 'Bright', 'Lucky', 'Clever', 'Gentle', 'Sharp'];
const GUEST_ANIMAL = ['Fox', 'Otter', 'Hawk', 'Wren', 'Lynx', 'Finch', 'Heron', 'Mole', 'Owl', 'Stag'];

function guestName() {
  if (typeof window === 'undefined') return 'Guest';
  try {
    const saved = sessionStorage.getItem('aakaario:guest-name');
    if (saved) return saved;
    const name = `${GUEST_ADJ[Math.floor(Math.random() * GUEST_ADJ.length)]} ${GUEST_ANIMAL[Math.floor(Math.random() * GUEST_ANIMAL.length)]}`;
    sessionStorage.setItem('aakaario:guest-name', name);
    return name;
  } catch {
    return 'Guest';
  }
}

// Collaborators join with the room's share token (from the owner's share
// link, ?share=...). The session token is NOT in the URL: it travels as a
// WebSocket subprotocol (see authProtocols) so it never lands in access logs.
function shareFromUrl() {
  if (typeof window === 'undefined') return null;
  try {
    return new URLSearchParams(window.location.search).get('share');
  } catch {
    return null;
  }
}

function wsUrl(projectId, name, share) {
  const base = API_BASE.replace(/^http/, 'ws');
  const q = new URLSearchParams({ name });
  if (share) q.set('share', share);
  return `${base}/api/v1/app/canvas/ws/${encodeURIComponent(projectId)}?${q.toString()}`;
}

export function usePresence(projectId, { onRemoteCanvas } = {}) {
  const [self, setSelf] = useState(null);
  const [peers, setPeers] = useState([]);
  const [connected, setConnected] = useState(false);
  const [shareToken, setShareToken] = useState(null);
  // 4401: not signed in; 4404: no access to this room without its share link.
  const [denied, setDenied] = useState(null);
  const wsRef = useRef(null);
  const onRemoteCanvasRef = useRef(onRemoteCanvas);
  onRemoteCanvasRef.current = onRemoteCanvas;
  const nameRef = useRef(null);
  if (nameRef.current === null) nameRef.current = guestName();

  useEffect(() => {
    if (!projectId || typeof window === 'undefined') return undefined;
    let cancelled = false;
    let socket;
    // Live collaboration needs an account; the editor itself works without one.
    if (!getToken()) return undefined;
    try {
      socket = new WebSocket(wsUrl(projectId, nameRef.current, shareFromUrl()), authProtocols());
    } catch {
      return undefined;
    }
    wsRef.current = socket;

    socket.onopen = () => !cancelled && setConnected(true);
    socket.onclose = (ev) => {
      if (cancelled) return;
      setConnected(false);
      if (ev.code === 4401) setDenied('signin');
      else if (ev.code === 4404) setDenied('forbidden');
    };
    socket.onerror = () => {};
    socket.onmessage = (ev) => {
      if (cancelled) return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      switch (msg.type) {
        case 'init':
          setSelf(msg.self);
          setDenied(null);
          if (msg.shareToken) setShareToken(msg.shareToken);
          setPeers((msg.roster || []).filter((p) => p.id !== msg.self?.id).map((p) => ({ ...p, cursor: null })));
          if (msg.canvas) onRemoteCanvasRef.current?.(msg.canvas);
          break;
        case 'join':
          setPeers((prev) => [...prev.filter((p) => p.id !== msg.peer.id), { ...msg.peer, cursor: null, selection: [] }]);
          break;
        case 'leave':
          setPeers((prev) => prev.filter((p) => p.id !== msg.id));
          break;
        case 'cursor':
          setPeers((prev) => prev.map((p) => (p.id === msg.id ? { ...p, cursor: { x: msg.x, y: msg.y }, name: msg.name, color: msg.color } : p)));
          break;
        case 'selection':
          setPeers((prev) => prev.map((p) => (p.id === msg.id ? { ...p, selection: msg.ids, name: msg.name, color: msg.color } : p)));
          break;
        case 'peer':
          setPeers((prev) => prev.map((p) => (p.id === msg.id ? { ...p, name: msg.name, color: msg.color } : p)));
          break;
        case 'canvas':
          onRemoteCanvasRef.current?.(msg.canvas);
          break;
        default:
          break;
      }
    };

    return () => {
      cancelled = true;
      socket.close();
      if (wsRef.current === socket) wsRef.current = null;
    };
  }, [projectId]);

  const send = (payload) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  };

  return {
    self,
    peers,
    connected,
    denied,
    shareToken,
    name: nameRef.current,
    sendCursor: (x, y) => send({ type: 'cursor', x, y }),
    sendSelection: (ids) => send({ type: 'selection', ids }),
    sendCanvas: (canvas, name) => send({ type: 'canvas', canvas, name }),
  };
}
