'use client';

import { readNavState } from '@/lib/navState';
import { loadProject, ensureProjectId } from '@/lib/project';


/**
 * Editor.jsx
 * ----------------------------------------
 * Excalidraw-style Editor with Chat & Infinite Canvas.
 * - Left: Chat Interface
 * - Right: Pannable/Zoomable Canvas
 */

import React, { useState, useEffect, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useStore } from 'zustand';
import { createEditorStore, EditorStoreContext, useStoreState, selectElements, selectPages, selectPast, selectVariables } from './_store/editorStore';
import { CanvasNodes } from './_components/canvas/CanvasNodes';
import { useNodeGestures } from './_hooks/useNodeGestures';
import { LIBRARY_COMPONENTS } from './_lib/library';
import { LivePreview } from './_components/LivePreview';
import { ResponsiveCompare } from './_components/ResponsiveCompare';
import { PeerCursor } from './_components/PeerCursor';
import { motion, AnimatePresence } from 'framer-motion';
import { useElementOps } from './_hooks/useElementOps';
import { useExportCode } from './_hooks/useExportCode';
import { useEditorShortcuts } from './_hooks/useEditorShortcuts';
import { usePages } from './_hooks/usePages';
import { useCanvasGestures } from './_hooks/useCanvasGestures';
import { useAIChat } from './_hooks/useAIChat';
import { useCanvasPointer } from './_hooks/useCanvasPointer';
import { ContextMenu } from './_components/ContextMenu';
import { useCollaboration } from './_hooks/useCollaboration';
import { useProjectCanvas } from './_hooks/useProjectCanvas';
import { LoginToast, LOGIN_TOAST_MS } from './_components/LoginToast';
import { BackendWorkspace } from './_components/BackendWorkspace';
import { FullstackWorkspace } from './_components/FullstackWorkspace';
import { TeamPanel } from './_components/studio/TeamPanel';
import PlanSheet from '@/components/blueprint/PlanSheet';
import CodeHandoff from './_components/CodeHandoff';
import studioStyles from './_components/studio/studio.module.css';
import { EditorActionsContext } from './_components/studio/actions';
import { TopBar } from './_components/studio/TopBar';
import { Rail } from './_components/studio/Rail';
import { Flyout } from './_components/studio/Flyout';
import { ContextToolbar } from './_components/studio/ContextToolbar';
import { QuickActions } from './_components/studio/QuickActions';
import { PageOverlays, ShortcutsDialog } from './_components/studio/Footer';
import { UndoToast } from './_components/studio/UndoToast';
import { QuickBar } from './_components/studio/QuickBar';
import { Arix } from './_components/studio/arix/Arix';
import { DesignPanel } from './_components/studio/design/DesignPanel';
import { PrototypePlayer } from './_components/studio/PrototypePlayer';
import { PrototypeLinks } from './_components/canvas/PrototypeLinks';
import { variableStyle } from './_lib/variables';
import { useStudioActions } from './_hooks/useStudioActions';
import { DRAG_MIME } from './_lib/insert';

export default function Editor() {
  const pathname = usePathname();
  const router = useRouter();
  const scrollRef = useRef(null);
  const canvasRef = useRef(null);

  // --- 1. Data & Chat State ---
// Router state replacement: react-router's location.state has no Next.js

// equivalent, so PromptEntry stashes the payload and we read it here.

const [editorNavState] = React.useState(() => readNavState('editor'));

// Canvas.io in the workflow: a Blueprint.io plan (lib/project.js) is the
// starting point unless a generation for this same prompt was handed over.
// Read after mount, so the server and first client render agree.
const [project, setProject] = useState(null);
const [projectChecked, setProjectChecked] = useState(false);
// A share link opens as /editor?pid=<id>. If that id isn't this tab's own
// project, we're a collaborator joining someone else's canvas — skip
// synthesizing any local/demo content and let the presence WebSocket's
// "init" message populate it instead.
const [projectId, setProjectId] = useState(null);
const [joiningShared, setJoiningShared] = useState(false);
useEffect(() => {
  const loaded = loadProject();
  setProject(loaded);
  setProjectChecked(true);
  const urlPid = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('pid') : null;
  if (urlPid && urlPid !== loaded?.id) {
    setProjectId(urlPid);
    setJoiningShared(true);
  } else {
    setProjectId(ensureProjectId());
  }
}, []);
const fromPlan = !joiningShared && !!project?.plan && (!editorNavState || editorNavState.prompt !== project.prompt);
const [planOpen, setPlanOpen] = useState(false);

const { 
  prompt: initialPrompt, 
  generatedElements, 
  mode: editorMode, 
  files: backendFiles = [],
  elements: fullstackElements,
  metadata: fullstackMetadata
} = editorNavState || { prompt: '', generatedElements: null, mode: 'frontend', files: [], elements: null, metadata: null };
  const [selectedFile, setSelectedFile] = useState(backendFiles[0] || null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  // The design itself — every page, plus undo history — lives in the editor
  // store (v2 document). `elements` is the active page in the legacy shape
  // the rest of the editor still speaks; setElements() records an undo step.
  const [store] = useState(() =>
    createEditorStore({
      // Start with the canvas origin in the middle of the canvas area.
      pan: typeof window !== 'undefined' ? { x: (window.innerWidth - 384) / 2, y: window.innerHeight / 2 } : { x: 0, y: 0 },
    }),
  );
  const elements = useStore(store, selectElements);
  const history = useStore(store, selectPast);
  const pages = useStore(store, selectPages);
  const activePageId = useStore(store, (s) => s.activePageId);
  const flyoutOpen = useStore(store, (s) => s.ui.flyoutOpen);
  const designOpen = useStore(store, (s) => s.ui.mode === 'pro' && !s.ui.designCollapsed);
  const designWidth = useStore(store, (s) => s.ui.designWidth) || 280;
  const variables = useStore(store, selectVariables);
  const variableMode = useStore(store, (s) => s.ui.variableMode);
  const { setElements, loadElements, loadCanvas, getPageElements, undo: undoDocument, redo } = store.getState();
  const [libraryItems, setLibraryItems] = useState(LIBRARY_COMPONENTS);
  const [showUndoToast, setShowUndoToast] = useState(false);
  const [showLoginToast, setShowLoginToast] = useState(false);

  // --- 2. Canvas State (Pan & Zoom) ---
  // Initialize pan to center the canvas on load
  const [pan, setPan] = useStoreState(store, 'pan');
  const [zoom, setZoom] = useStoreState(store, 'zoom');
  const [isDragging, setIsDragging] = useState(false);
  const [dragThresholdMet, setDragThresholdMet] = useState(false);
  const [lastMousePos, setLastMousePos] = useState({ x: 0, y: 0 });
  
  // --- 3. Selection State ---
  const [selectedElementId, setSelectedElementId] = useStoreState(store, 'selectedElementId');
  const [selectedElementIds, setSelectedElementIds] = useStoreState(store, 'selectedElementIds');
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [marqueeStart, setMarqueeStart] = useState(null);
  const [marqueeEnd, setMarqueeEnd] = useState(null);
  const [mouseDownOnElement, setMouseDownOnElement] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const [activeTool, setActiveTool] = useState('move'); // 'move', 'hand', 'scale'
  const [dragSelectEnabled, setDragSelectEnabled] = useState(true); // Canva/Figma: drag on empty canvas selects
  const [copied, setCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [showResponsive, setShowResponsive] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
  const [collaboratorCount, setCollaboratorCount] = useState(0);

  // --- Pages (Figma-style switchable canvases) ---------------------
  // Every page's content is in the store; `elements` is the active page's.

  // Canvas edit operations and page management: plain functions (no React
  // hooks inside), declared up front so every effect and handler below can use them.
  const {
    saveToHistory,
    undo,
    centerDesign,
    updateElement,
    updateElements,
    deleteElement,
    deleteElements,
    bringToFront,
    bringToFrontMultiple,
    sendToBack,
    sendToBackMultiple,
    snapToGrid,
    groupElements,
    ungroupElements,
    selectWithGroup,
    handleContextMenu,
    addElement,
    addLibraryComponent,
    alignElements,
  } = useElementOps({
    elements,
    setShowUndoToast,
    undoDocument,
    setElements,
    setLibraryItems,
    setSelectedElementId,
    setSelectedElementIds,
    selectedElementId,
    canvasRef,
    pan,
    zoom,
    setContextMenu,
    selectedElementIds,
  });
  const { switchPage, addPage, renamePage, deletePage } = usePages({
    store,
    pages,
    activePageId,
    setSelectedElementId,
    setSelectedElementIds,
  });

  // Restore saved pages once the project has loaded (client-only, like the
  // rest of the project state, to avoid an SSR/first-paint mismatch).
  useEffect(() => {
    if (!projectChecked) return;
    const savedPages = project?.canvas?.pages;
    if (Array.isArray(savedPages) && savedPages.length) {
      loadCanvas({
        pages: savedPages,
        activePageId: project.canvas.activePageId || savedPages[0].id,
        pageElements: project.canvas.pageElements || {},
        variables: project.canvas.variables,
        variableMode: project.canvas.variableMode,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectChecked]);

  const {
    lastSyncedCanvasJson,
    canvasSyncJson,
    presence,
    lastCursorSend,
    peerSelections,
  } = useCollaboration({
    store,
    setZoom,
    projectId,
    selectedElementId,
    selectedElementIds,
    setCollaboratorCount,
    showShareModal,
  });


  // --- 5. Derived State ---
  const [showOnlyDisplay, setShowOnlyDisplay] = useState(false);

  const selectedElement = elements.find(el => el.id === selectedElementId);
  const selectedElements = elements.filter(el => selectedElementIds.includes(el.id));

  // --- Show Welcome Toast on Login ---
  useEffect(() => {
    const token = localStorage.getItem('authToken');
    const hasSeenWelcome = sessionStorage.getItem('welcomeShown');
    
    if (token && !hasSeenWelcome) {
      setShowLoginToast(true);
      sessionStorage.setItem('welcomeShown', 'true');
      // Hide after 2 seconds (the toast shows a matching countdown line)
      const timer = setTimeout(() => setShowLoginToast(false), LOGIN_TOAST_MS);
      return () => clearTimeout(timer);
    }
  }, []);


  const { continueToCode } = useProjectCanvas({
    fromPlan,
    project,
    loadElements,
    getPageElements,
    variables,
    variableMode,
    setZoom,
    setMessages,
    projectChecked,
    joiningShared,
    initialPrompt,
    editorMode,
    fullstackElements,
    centerDesign,
    generatedElements,
    elements,
    zoom,
    pages,
    activePageId,
    projectId,
    canvasSyncJson,
    lastSyncedCanvasJson,
    presence,
    setHandingOff,
  });


  // Auto-scroll chat
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping]);

  // Log when Editor is successfully displayed
  useEffect(() => {
    console.log('✅ Editor element is displayed successfully');
  }, []);

  useCanvasGestures({ zoom, canvasRef, setZoom, setPan, activeTool });




  // Arix, the frontend agent (OpenRouter, called via the API server). He
  // drives the editor through its real actions; actionsRef always holds the
  // latest ones (studio actions are created further down this component),
  // plus the undo-history length so his replies can offer an exact Undo.
  const actionsRef = useRef(null);
  const { handleSendMessage } = useAIChat({
    input,
    messages,
    setMessages,
    setInput,
    setIsTyping,
    elements,
    router,
    saveToHistory,
    setElements,
    actionsRef,
  });




  const { handleExportCode, prepareDeployment } = useExportCode({ store, setIsSubmitting, elements, setCopied });

  // The Canva-style chrome's state and actions (studio/actions.js).
  const studio = useStudioActions({
    store, router, project, setProject, projectChecked, canvasRef,
    elements, setElements, selectedElementId, selectedElementIds, setSelectedElementId, setSelectedElementIds, selectWithGroup,
    updateElement, updateElements, deleteElement, deleteElements, bringToFrontMultiple, sendToBackMultiple, alignElements, groupElements, ungroupElements,
    pan, setPan, zoom, setZoom, history, undo, redo,
    activeTool, setActiveTool, dragSelectEnabled, setDragSelectEnabled,
    pages, activePageId, switchPage, addPage, renamePage, deletePage,
    messages, input, setInput, handleSendMessage, isTyping, scrollRef,
    presence, setPlanOpen, setShowLivePreview, setShowResponsive, showOnlyDisplay, setShowOnlyDisplay, setShowShareModal,
    handleExportCode, prepareDeployment, continueToCode,
  });
  // Keep Arix's handle on the editor current (see actionsRef above).
  useEffect(() => {
    actionsRef.current = { ...studio.actions, historyLength: history.length };
  });
  // Keep Arix's handle on the editor current (see actionsRef above).
  useEffect(() => {
    actionsRef.current = { ...studio.actions, historyLength: history.length };
  });

  useEditorShortcuts({
    setIsSpacePressed,
    selectedElementId,
    deleteElement,
    selectedElementIds,
    deleteElements,
    elements,
    setElements,
    setSelectedElementId,
    setSelectedElementIds,
    updateElement,
    undo,
    redo,
    setActiveTool,
    setDragSelectEnabled,
    groupElements,
    ungroupElements,
    snapToGrid,
    duplicateSelection: studio.duplicateSelection,
    openShortcuts: () => studio.setShortcutsOpen(true),
    addAutoLayout: studio.addAutoLayout,
    createComponent: studio.createComponent,
    toggleHidden: studio.toggleHidden,
  });

  const { handleMouseDown, handleMouseMove, handleMouseUp } = useCanvasPointer({
    contextMenu,
    setContextMenu,
    setMouseDownOnElement,
    setLastMousePos,
    setDragThresholdMet,
    isSpacePressed,
    activeTool,
    dragSelectEnabled,
    setIsDragging,
    setSelectedElementId,
    setSelectedElementIds,
    canvasRef,
    pan,
    zoom,
    setMarqueeStart,
    setMarqueeEnd,
    lastCursorSend,
    presence,
    lastMousePos,
    dragThresholdMet,
    isDragging,
    setPan,
    marqueeStart,
    marqueeEnd,
    elements,
    mouseDownOnElement,
    onDraw: studio.onDraw,
  });

  const { onNodePointerDown, onResizeStart, onEditDone } = useNodeGestures({
    store,
    elements,
    zoom,
    activeTool,
    isSpacePressed,
    selectedElementIds,
    selectWithGroup,
    setSelectedElementId,
    setSelectedElementIds,
    updateElement,
  });


  const isBackendView = editorMode === 'backend' && backendFiles.length > 0;
  const isFullstackView = editorMode === 'fullstack' && backendFiles.length > 0;

  const cursor = activeTool === 'hand' ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : activeTool === 'move' ? 'cursor-default' : 'cursor-crosshair';

  return (
    <EditorStoreContext.Provider value={store}>
    <EditorActionsContext.Provider value={studio.actions}>
    <div
      className={`${studioStyles.root} flex flex-col h-screen overflow-hidden select-none`}
      data-theme={studio.theme}
      // Colour variables for the current mode (Light / Dark), used as var(--cv-…).
      style={variableStyle(variables, variableMode)}
    >
      <LoginToast showLoginToast={showLoginToast} onClose={() => setShowLoginToast(false)} />

      <div className="flex flex-1 min-h-0">
        <main
          className={`${studioStyles.stage} relative flex flex-col flex-1 min-w-0`}
          data-flyout={flyoutOpen ? 'open' : 'closed'}
          data-design={designOpen ? 'open' : 'closed'}
          style={{ '--chrome-design-w': `${designWidth}px` }}
        >
          {/* The stage: the canvas fills it edge to edge, and the top nav,
              left rail, flyout, context bar and quick-tools bar float above
              it (geometry tokens in .stage, studio.module.css). The code
              workspaces aren't a pannable canvas, so they get padding equal
              to the floating chrome instead of running underneath it. */}
          <div className="relative flex flex-1 min-h-0">
          {/* Chrome first in the DOM so keyboard Tab order reaches the
              navigation before the canvas; z-index handles the stacking. */}
          <TopBar />
          <Rail />
          <Flyout />
          {/* Pro mode: the Design panel floats on the right, collapsible and
              drag-resizable (it used to be a fixed 280px column). */}
          {studio.mode === 'pro' && <DesignPanel />}
          {isBackendView ? (
            <div className="flex flex-col flex-1 min-w-0 min-h-0" style={{ paddingTop: 'var(--chrome-top)', paddingLeft: 'var(--chrome-left)' }}>
              <BackendWorkspace backendFiles={backendFiles} />
            </div>
          ) : (
            <>
              {isFullstackView ? (
                <div className="flex flex-col flex-1 min-w-0 min-h-0" style={{ paddingTop: 'calc(var(--chrome-top) + 56px)', paddingLeft: 'var(--chrome-left)', paddingBottom: 70 }}>
                <FullstackWorkspace
                  canvasRef={canvasRef}
                  activeTool={activeTool}
                  isDragging={isDragging}
                  handleMouseDown={handleMouseDown}
                  handleMouseMove={handleMouseMove}
                  handleMouseUp={handleMouseUp}
                  handleContextMenu={handleContextMenu}
                  pan={pan}
                  zoom={zoom}
                  elements={elements}
                  showOnlyDisplay={showOnlyDisplay}
                  selectedElementIds={selectedElementIds}
                  peerSelections={peerSelections}
                  onNodePointerDown={onNodePointerDown}
                  onResizeStart={onResizeStart}
                  onEditDone={onEditDone}
                  backendFiles={backendFiles}
                />
                </div>
              ) : (
                <div
                  ref={canvasRef}
                  className={`relative flex-1 min-w-0 overflow-hidden ${studioStyles.canvas} ${cursor}`}
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={handleMouseUp}
                  onContextMenu={handleContextMenu}
                  onDragOver={(e) => {
                    const t = e.dataTransfer.types;
                    if (t.includes(DRAG_MIME) || t.includes('Files')) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                    }
                  }}
                  onDrop={(e) => {
                    const item = e.dataTransfer.getData(DRAG_MIME);
                    if (item || e.dataTransfer.files.length) {
                      e.preventDefault();
                      studio.onCanvasDrop(e, item || null);
                    }
                  }}
                >
                  <motion.div animate={{ x: pan.x, y: pan.y, scale: zoom }} transition={{ type: 'just' }} className="relative w-0 h-0">
                    <CanvasNodes
                      elements={elements}
                      showOnlyDisplay={showOnlyDisplay}
                      selectedElementIds={selectedElementIds}
                      zoom={zoom}
                      activeTool={activeTool}
                      peerSelections={peerSelections}
                      onNodePointerDown={onNodePointerDown}
                      onResizeStart={onResizeStart}
                      onEditDone={onEditDone}
                    />

                    {/* The connector being drawn */}
                    {marqueeStart && marqueeEnd && activeTool === 'connector' && (
                      <svg className="absolute left-0 top-0 overflow-visible pointer-events-none" width="1" height="1" style={{ zIndex: 1000 }}>
                        <line x1={marqueeStart.x} y1={marqueeStart.y} x2={marqueeEnd.x} y2={marqueeEnd.y} stroke="var(--s-accent)" strokeWidth={2 / zoom} strokeDasharray={`${6 / zoom} ${4 / zoom}`} />
                      </svg>
                    )}

                    {/* Selection marquee, or the box being drawn with a drawing tool */}
                    {marqueeStart && marqueeEnd && activeTool !== 'connector' && (
                      <div
                        className="absolute border pointer-events-none z-[1000] border-[var(--s-accent)] bg-[var(--s-active)]"
                        style={{
                          left: Math.min(marqueeStart.x, marqueeEnd.x),
                          top: Math.min(marqueeStart.y, marqueeEnd.y),
                          width: Math.abs(marqueeEnd.x - marqueeStart.x),
                          height: Math.abs(marqueeEnd.y - marqueeStart.y),
                          borderWidth: 1 / zoom,
                        }}
                      />
                    )}

                    {/* Collaborators' live cursors */}
                    {presence.peers.map((p) => (
                      <PeerCursor key={p.id} peer={p} zoom={zoom} />
                    ))}

                    <PrototypeLinks
                      elements={elements}
                      selectedIds={selectedElementIds}
                      showAll={studio.mode === 'pro' && studio.actions.designTab === 'prototype'}
                      zoom={zoom}
                    />
                    <QuickActions zoom={zoom} />
                  </motion.div>

                  <UndoToast show={showUndoToast && history.length > 0} onUndo={undo} />
                </div>
              )}
              <ContextToolbar />
              <QuickBar />
              {/* Arix, the frontend-agent fox: wanders the canvas, guides
                  each step, and opens a chat when clicked. */}
              <Arix />
            </>
          )}
          </div>
          {!isBackendView && <PageOverlays />}
        </main>

      </div>

      <ContextMenu
        contextMenu={contextMenu}
        elements={elements}
        setElements={setElements}
        setSelectedElementId={setSelectedElementId}
        setContextMenu={setContextMenu}
        selectedElementIds={selectedElementIds}
        groupElements={groupElements}
        ungroupElements={ungroupElements}
        deleteElement={deleteElement}
      />


      <AnimatePresence>
        {showLivePreview && <LivePreview onClose={() => setShowLivePreview(false)} elements={elements} />}
      </AnimatePresence>
      <AnimatePresence>
        {showResponsive && <ResponsiveCompare elements={elements} onClose={() => setShowResponsive(false)} />}
      </AnimatePresence>

      {/* Team replaces the old Share dialog. It reuses the same open state
          (showShareModal) so useCollaboration's invite-count refresh, which
          keys off it, keeps working unchanged. */}
      <TeamPanel
        open={showShareModal}
        onClose={() => setShowShareModal(false)}
        shareUrl={
          typeof window !== 'undefined' && projectId
            ? `${window.location.origin}${pathname}?pid=${projectId}${presence.shareToken ? `&share=${encodeURIComponent(presence.shareToken)}` : ''}`
            : undefined
        }
      />
      <PlanSheet plan={project?.plan} open={planOpen} onClose={() => setPlanOpen(false)} action={{ label: 'Continue to Code', onClick: continueToCode }} />
      <AnimatePresence>{handingOff && <CodeHandoff onDone={() => router.push('/code')} />}</AnimatePresence>
      {studio.shortcutsOpen && <ShortcutsDialog onClose={() => studio.setShortcutsOpen(false)} />}
      {studio.actions.presenting && (
        <PrototypePlayer elements={elements} startFrameId={studio.actions.presenting.frameId} onClose={() => studio.actions.setUI({ presenting: null })} />
      )}
    </div>
    </EditorActionsContext.Provider>
    </EditorStoreContext.Provider>
  );
}
