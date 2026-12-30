// The "A" of the AakaarIO wordmark: the mark and its dot, as two pictures laid
// over each other. It is as tall as the text around it. The classes are in
// app/globals.css.
//
// `idPrefix` is unused and stays so that the places calling it need not change.
export function LogoMark({ idPrefix = "ft" }) {
  return (
    <span className="ft-mark" style={{ position: "relative", display: "inline-block", height: "0.86em", aspectRatio: "1 / 1", flexShrink: 0, marginRight: "-0.02em" }} aria-hidden="true">
      <img loading="lazy" decoding="async" src="/assets/aakaar-mark-base.png" alt="" draggable={false} className="brand-tinted" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", userSelect: "none" }} />
      <img loading="lazy" decoding="async" src="/assets/aakaar-mark-dot.png" alt="" draggable={false} className="ft-dot brand-tinted" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", userSelect: "none" }} />
    </span>
  );
}
