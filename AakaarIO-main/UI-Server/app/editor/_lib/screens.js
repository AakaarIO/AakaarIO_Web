// The screens on the canvas: every frame that came from the plan, plus
// any top-level container added since. Passed on to Code.
export const canvasScreens = (elements) =>
  elements
    .filter((el) => el.type === 'container' && !el.parentId)
    .map((el, i) => ({
      id: el.id,
      name: el.screen || `Screen ${i + 1}`,
      width: Math.round(el.width),
      height: Math.round(el.height),
      parts: elements.filter((c) => c.parentId === el.id).length,
      texts: elements.filter((c) => c.parentId === el.id && (c.type === 'text' || c.type === 'button')).map((c) => c.content).slice(0, 24),
    }));
