import React, { useRef, useEffect } from 'react';
import { usePresence } from '../_components/usePresence';
import { selectElements, selectPages } from '../_store/editorStore';

export function useCollaboration({
  store,
  setZoom,
  projectId,
  selectedElementId,
  selectedElementIds,
  setCollaboratorCount,
  showShareModal,
}) {
  // --- Real-time collaboration --------------------------------------
  // One WebSocket per project id: live cursors, selections, and a
  // last-write-wins sync of the canvas itself, so a share link actually
  // opens the same design (see app/editor/_components/usePresence.js and
  // API-Server's app/api/canvas_sync.py).
  // Content hash of the last canvas state we sent or received — compared
  // (not a timing-based flag) so the broadcast effect below can tell "this
  // is what we just got from the network" from "this is a new local edit"
  // regardless of how React/rAF happen to schedule around it.
  const lastSyncedCanvasJson = useRef('');

  const canvasSyncJson = (c) => JSON.stringify({ elements: c.elements, pages: c.pages, activePageId: c.activePageId, zoom: c.zoom, variables: c.variables || {} });

  const applyRemoteCanvas = (canvas) => {
    if (!canvas) return;
    // Not an undo step, and local history stays (undo copes if a remote
    // change made an entry inapplicable — see _engine/history.js).
    store.getState().loadCanvas(
      { pages: canvas.pages, activePageId: canvas.activePageId, pageElements: canvas.pageElements, elements: canvas.elements, variables: canvas.variables },
      { resetHistory: false },
    );
    if (canvas.zoom) setZoom(canvas.zoom);
    // Hash what we now hold, not what arrived, so the broadcast effect
    // doesn't echo it back.
    const s = store.getState();
    lastSyncedCanvasJson.current = canvasSyncJson({ elements: selectElements(s), pages: selectPages(s), activePageId: s.activePageId, zoom: canvas.zoom, variables: s.doc.variables });
  };

  const presence = usePresence(projectId, { onRemoteCanvas: applyRemoteCanvas });

  const lastCursorSend = useRef(0);

  const peerSelections = React.useMemo(() => {
    const map = {};
    presence.peers.forEach((p) => (p.selection || []).forEach((id) => { map[id] = p.color; }));
    return map;
  }, [presence.peers]);

  useEffect(() => {
    const ids = selectedElementId ? [selectedElementId] : selectedElementIds;
    presence.sendSelection(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedElementId, selectedElementIds]);

  // Keeps the "N people" presence pill in sync with who's been invited,
  // without the Share modal needing to be open.
  useEffect(() => {
    const readCount = () => {
      try {
        const list = JSON.parse(localStorage.getItem('aakaario:share:invites') || '[]');
        setCollaboratorCount(Array.isArray(list) ? list.length : 0);
      } catch {
        setCollaboratorCount(0);
      }
    };
    readCount();
    window.addEventListener('storage', readCount);
    return () => window.removeEventListener('storage', readCount);
  }, [showShareModal]);

  return {
    lastSyncedCanvasJson,
    canvasSyncJson,
    presence,
    lastCursorSend,
    peerSelections,
  };
}
