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
 *
 * Joining needs the owner's room id and its share key (API-Server
 * app/api/canvas_sync.py): the signed-in owner gets both from
 * POST /canvas/{projectId}/share, and a share link carries them in the URL
 * fragment (#room=…&key=…), which never reaches a server log.
 */

import { useEffect, useRef, useState } from 'react';
import { API_BASE, authHeaders } from '@/lib/api';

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

function wsUrl({ room, key }, name) {
  const base = API_BASE.replace(/^http/, 'ws');
  return `${base}/api/v1/app/canvas/ws/${encodeURIComponent(room)}?name=${encodeURIComponent(name)}&key=${encodeURIComponent(key)}`;
}

// {room, key} from a share link for this project, or — for the signed-in
// owner — their room from the API. null: no live collaboration for this tab.
async function resolveShare(projectId) {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  if (params.get('pid') === projectId && hash.get('room') && hash.get('key')) return { room: hash.get('room'), key: hash.get('key') };
  if (!window.localStorage.getItem('authToken')) return null;
  try {
    const res = await fetch(`${API_BASE}/api/v1/app/canvas/${encodeURIComponent(projectId)}/share`, { method: 'POST', headers: authHeaders() });
    if (!res.ok) return null;
    const body = await res.json();
    return body.roomId && body.key ? { room: body.roomId, key: body.key } : null;
  } catch {
    return null;
  }
}

export function usePresence(projectId, { onRemoteCanvas } = {}) {
  const [self, setSelf] = useState(null);
  const [peers, setPeers] = useState([]);
  const [connected, setConnected] = useState(false);
  const [share, setShare] = useState(null);
  const wsRef = useRef(null);
  const onRemoteCanvasRef = useRef(onRemoteCanvas);
  onRemoteCanvasRef.current = onRemoteCanvas;
  const nameRef = useRef(null);
  if (nameRef.current === null) nameRef.current = guestName();

  useEffect(() => {
    if (!projectId || typeof window === 'undefined') return undefined;
    let cancelled = false;
    let socket;
    const connect = (found) => {
      try {
        socket = new WebSocket(wsUrl(found, nameRef.current));
      } catch {
        return;
      }
      wsRef.current = socket;

      socket.onopen = () => !cancelled && setConnected(true);
      socket.onclose = () => !cancelled && setConnected(false);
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
    };

    resolveShare(projectId).then((found) => {
      if (cancelled || !found) return;
      setShare(found);
      connect(found);
    });

    return () => {
      cancelled = true;
      socket?.close();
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
    // The share link's fragment for this room, or '' until it's known.
    shareFragment: share ? `#room=${encodeURIComponent(share.room)}&key=${encodeURIComponent(share.key)}` : '',
    name: nameRef.current,
    sendCursor: (x, y) => send({ type: 'cursor', x, y }),
    sendSelection: (ids) => send({ type: 'selection', ids }),
    sendCanvas: (canvas, name) => send({ type: 'canvas', canvas, name }),
  };
}
