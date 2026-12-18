import { beat, clamp } from "./timeline";
// Layout owns perspective, clipping and transform origin. These functions only sample a pose.
export function pathAt(path: SVGGeometryElement, t: number) {
  const length = path.getTotalLength(),
    distance = clamp(t) * length;
  const p = path.getPointAtLength(distance),
    a = path.getPointAtLength(Math.max(0, distance - 1)),
    b = path.getPointAtLength(Math.min(length, distance + 1));
  return {
    x: p.x,
    y: p.y,
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}
export function gallery(rail: HTMLElement, viewport: HTMLElement, t: number) {
  rail.style.transform =
    "translate3d(" +
    -Math.max(0, rail.scrollWidth - viewport.clientWidth) * clamp(t) +
    "px,0,0)";
}
export function reveal(node: HTMLElement, t: number) {
  node.style.clipPath = "inset(0 " + (1 - beat(t, 0, 1)) * 100 + "% 0 0)";
}
export function typeWave(words: HTMLElement[], t: number) {
  words.forEach((word, i) => {
    const start = (i / words.length) * 0.6;
    const k = beat(t, start, start + 0.4);
    word.style.transform = "translateY(" + (1 - k) * 80 + "%)";
    word.style.opacity = String(k);
  });
}
export function orbit(t: number, radius: number, turns = 1) {
  const angle = clamp(t) * turns * 2 * Math.PI;
  return {
    x: radius * Math.sin(angle),
    z: radius * Math.cos(angle),
    yaw: angle,
  };
}
export function explode(t: number, vector: readonly [number, number, number]) {
  const k = beat(t, 0, 1);
  return "translate3d(" + vector.map((x) => x * k + "px").join(",") + ")";
}
export function tilt(node: HTMLElement) {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  function reset() {
    node.style.removeProperty("rotate");
  }
  function move(e: PointerEvent) {
    if (media.matches || e.pointerType === "touch") return;
    const r = node.getBoundingClientRect();
    node.style.rotate = [
      0.5 - (e.clientY - r.top) / r.height,
      (e.clientX - r.left) / r.width - 0.5,
      0,
      "8deg",
    ].join(" ");
  }
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerleave", reset);
  media.addEventListener("change", reset);
  return () => {
    node.removeEventListener("pointermove", move);
    node.removeEventListener("pointerleave", reset);
    media.removeEventListener("change", reset);
    reset();
  };
}
