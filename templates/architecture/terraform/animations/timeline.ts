export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export function beat(progress: number, start: number, end: number) {
  if (end <= start) throw Error("Invalid interval");
  const t = clamp((progress - start) / (end - start));
  return t * t * (3 - 2 * t);
}
export function assemble(t: number, steps: number, index: number) {
  const land = beat(t, index / steps, (index + 0.83) / steps);
  const settle = beat(t, (index + 0.83) / steps, (index + 1) / steps);
  return { land, pressure: Math.sin(Math.PI * settle) };
}
export function track(
  node: HTMLElement,
  paint: (progress: number) => void,
  mode: "pin" | "pass" = "pin",
) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0,
    last = -1;
  function render() {
    frame = 0;
    const rect = node.getBoundingClientRect();
    const t = reduce.matches
      ? 1
      : clamp(
          mode === "pin"
            ? -rect.top / Math.max(1, rect.height - innerHeight)
            : (innerHeight - rect.top) / (rect.height + innerHeight),
        );
    if (t !== last) {
      paint(t);
      last = t;
    }
  }
  function queue() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  const size = new ResizeObserver(queue);
  size.observe(node);
  size.observe(document.body);
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  reduce.addEventListener("change", queue);
  render();
  return () => {
    size.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", queue);
    window.removeEventListener("resize", queue);
    reduce.removeEventListener("change", queue);
  };
}
