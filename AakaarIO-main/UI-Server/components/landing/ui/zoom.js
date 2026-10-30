// The landing page is CSS-zoomed on desktop (.landing-zoom in globals.css).
// Pointer and getBoundingClientRect() positions are in screen pixels; divide
// by this to get the element's own (pre-zoom) pixels before using them in
// styles, or they come out scaled twice.
export const zoomOf = (el) => (el && el.currentCSSZoom) || 1;
