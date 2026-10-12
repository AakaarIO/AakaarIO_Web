import { useEffect, useRef } from 'react';
import { elementsFromPlan } from '@/lib/canvasFromPlan';
import { saveProject, loadProject } from '@/lib/project';
import { canvasScreens } from '../_lib/screens';

export function useProjectCanvas({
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
}) {
  // --- 6. Initialization ---
  // From the Blueprint.io plan: the saved canvas if coming back from Code,
  // otherwise one frame per planned screen.
  useEffect(() => {
    if (!fromPlan) return;
    const plan = project.plan;
    const saved = project.canvas?.elements;
    if (saved?.length) {
      loadElements(saved);
      if (project.canvas.zoom) setZoom(project.canvas.zoom);
    } else {
      const layout = elementsFromPlan(plan);
      loadElements(layout.elements);
      setZoom(layout.zoom);
    }
    setMessages([
      { role: 'user', content: project.prompt },
      {
        role: 'ai',
        content: `Here is a first layout of ${plan.name} from the Blueprint.io plan — ${Math.min(plan.pages.length, 9)} screens. Move, resize or restyle anything, add sections from the library, then press "Continue to Code" when the design is ready.`,
      },
    ]);
  }, [fromPlan]);

  useEffect(() => {
    if (!projectChecked || fromPlan || joiningShared) return;
    if (initialPrompt) {
      // Show only the user's initial prompt in chat
      setMessages([{ role: 'user', content: initialPrompt }]);

if (editorMode === 'fullstack' && fullstackElements && Array.isArray(fullstackElements)) {
  loadElements(centerDesign(fullstackElements));
} else if (generatedElements && Array.isArray(generatedElements)) {
  loadElements(centerDesign(generatedElements));
      } else {
        // Fallback to individual elements if no generatedElements provided
        const initialElements = [
          {
            id: 'container-1',
            type: 'container',
            x: 0,
            y: 0,
            width: 900,
            height: 600,
            content: '',
            style: 'bg-slate-900 overflow-hidden',
            locked: true
          },
          {
            id: 'logo-1',
            type: 'logo',
            parentId: 'container-1',
            x: 40,
            y: 30,
            width: 120,
            height: 40,
            content: 'AI.Design',
            style: 'text-white',
            locked: false
          },
          {
            id: 'headline-1',
            type: 'text',
            parentId: 'container-1',
            x: 50,
            y: 150,
            width: 800,
            height: 300,
            content: initialPrompt.substring(0, 100),
            style: 'text-4xl md:text-6xl font-extrabold text-white bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-cyan-400 text-center leading-tight',
            locked: false
          },
          {
            id: 'subtext-1',
            type: 'text',
            parentId: 'container-1',
            x: 150,
            y: 430,
            width: 600,
            height: 80,
            content: 'A modern, responsive design generated instantly using the power of AI. Fully customizable and ready to ship.',
            style: 'text-slate-400 text-lg text-center leading-relaxed',
            locked: false
          },
          {
            id: 'btn-1',
            type: 'button',
            parentId: 'container-1',
            x: 350,
            y: 530,
            width: 200,
            height: 60,
            content: 'Get Started',
            style: 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white rounded-xl shadow-xl shadow-blue-500/20',
            locked: false
          }
        ];
        loadElements(centerDesign(initialElements));
      }
    }
  }, [initialPrompt, generatedElements, projectChecked, fromPlan]);

  // Keep the project's canvas in step with the design, so Code (and a
  // return trip from Code) sees exactly this state.
  const savedCanvas = useRef('');

  useEffect(() => {
    if (!fromPlan || !elements.length) return undefined;
    const t = setTimeout(() => {
      // Only a real change to the design (elements or colour variables)
      // counts as a new version.
      const json = JSON.stringify({ elements, variables });
      if (json === savedCanvas.current) return;
      const first =
        !savedCanvas.current && project?.canvas?.elements?.length && JSON.stringify({ elements: project.canvas.elements, variables: project.canvas.variables || {} }) === json;
      savedCanvas.current = json;
      if (first) return;
      saveProject({
        canvas: {
          elements,
          zoom,
          screens: canvasScreens(elements),
          pages,
          activePageId,
          pageElements: getPageElements(),
          variables,
          variableMode,
          updatedAt: Date.now(),
        },
        stage: 'canvas',
      });
    }, 600);
    return () => clearTimeout(t);
  }, [elements, zoom, pages, activePageId, variables, variableMode]);

  // Broadcast canvas edits to collaborators. Separate from the sessionStorage
  // save above (which only runs on the Blueprint → Canvas handoff path) —
  // a joining collaborator has no local plan but still needs to broadcast.
  useEffect(() => {
    if (!projectId) return undefined;
    const t = setTimeout(() => {
      const payload = { elements, zoom, pages, activePageId, pageElements: getPageElements(), variables };
      const json = canvasSyncJson(payload);
      if (json === lastSyncedCanvasJson.current) return; // this is exactly what we just received — not a new local edit
      lastSyncedCanvasJson.current = json;
      presence.sendCanvas(payload, project?.plan?.name);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elements, zoom, pages, activePageId, projectId, variables]);

  const continueToCode = () => {
    // A 600 ms autosave may still be pending; mark this design as already
    // saved so it hits its "unchanged" early return instead of overwriting
    // stage: 'code' with 'canvas' (review bug #7).
    savedCanvas.current = JSON.stringify({ elements, variables });
    const unchanged = project?.canvas?.elements && JSON.stringify(project.canvas.elements) === JSON.stringify(elements);
    saveProject({
      canvas: unchanged
        ? { ...loadProject()?.canvas, zoom }
        : {
            elements,
            zoom,
            screens: canvasScreens(elements),
            pages,
            activePageId,
            pageElements: getPageElements(),
            variables,
            variableMode,
            updatedAt: Date.now(),
          },
      stage: 'code',
    });
    setHandingOff(true);
  };

  return { continueToCode };
}
