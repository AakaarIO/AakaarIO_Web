// The CSS zoom an element is drawn at (the IDE is drawn at 80% by default).
// Pointer coordinates are in screen pixels while sizes and `left`/`top` are
// in the element's own, zoomed pixels, so anything that turns a pointer
// position into a size or position divides by this.
export function zoomOf(el) {
  if (!el) return 1;
  const w = el.offsetWidth;
  const r = el.getBoundingClientRect().width;
  return w && r ? r / w : 1;
}
