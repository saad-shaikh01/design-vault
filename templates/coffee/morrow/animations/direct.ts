import { art } from "../data";
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const parts = [
  "mill",
  "left",
  "right",
  "bean",
  "cone",
  "spout",
  "cup",
  "noon",
  "dawn",
  "dusk",
] as const;
type Part = (typeof parts)[number];
export function direct(root: HTMLElement) {
  const stage = root.firstElementChild as HTMLElement,
    canvas = stage.querySelector("canvas")!,
    ctx = canvas.getContext("2d");
  if (!ctx) {
    root.dataset.failed = "true";
    return;
  }
  const c = ctx,
    scenes = stage.querySelectorAll<HTMLElement>("[data-chapter]");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let last = "",
    frame = 0,
    disposed = false;
  const images = new Map<Part, HTMLImageElement>();
  function schedule() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw);
  }
  for (const part of parts) {
    const image = new Image();
    image.onload = () => {
      images.set(part, image);
      schedule();
    };
    image.onerror = () => {
      root.dataset.failed = "true";
      schedule();
    };
    image.src = art(part);
  }
  function draw() {
    frame = 0;
    const w = stage.clientWidth,
      h = stage.clientHeight,
      phone = w < 760 || w / h <= 1;
    const p =
      reduce.matches || root.dataset.failed
        ? 0
        : clamp(
            -root.getBoundingClientRect().top /
              Math.max(1, root.offsetHeight - h),
          );
    const key = [w, h, p, images.size, devicePixelRatio].join("-");
    if (last === key) return;
    last = key;
    function ramp(a: number, b: number) {
      const v = clamp((p - a) / (b - a));
      return v * v * (3 - 2 * v);
    }
    const stops = [0, 0.135, 0.338, 0.609, 0.818, 1.2];
    scenes.forEach((el, i) => {
      const enter = i ? ramp(stops[i], stops[i] + 0.05) : 1,
        leave = ramp(stops[i + 1], stops[i + 1] + 0.05);
      const opacity = clamp(2 * (enter - leave) - 1);
      el.style.opacity = String(opacity);
      el.style.transform = "translateY(" + (1 - enter - leave) * 22 + "%)";
      el.inert = enter - leave <= 0.5;
      el.setAttribute("aria-hidden", String(el.inert));
    });
    stage.style.setProperty("--travel", String(p));
    stage.style.setProperty(
      "--warm",
      String(ramp(0.25, 0.48) - ramp(0.74, 0.96)),
    );
    if (images.size !== parts.length) return;
    root.dataset.ready = "true";
    const ratio = Math.min(
      devicePixelRatio,
      phone ? 1.5 : 2,
      2048 / w,
      1440 / h,
    );
    if (
      canvas.width !== Math.round(w * ratio) ||
      canvas.height !== Math.round(h * ratio)
    ) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, h);
    const x = w / 2,
      side = Math.min(phone ? w * 1.23 : w * 0.76, h * (phone ? 0.57 : 1.04));
    function plate(key: Part, cx: number, cy: number, size: number, angle = 0) {
      if (cy + size / 2 < 0 || cy - size / 2 > h) return;
      c.save();
      c.translate(cx, cy);
      c.rotate(angle);
      c.drawImage(images.get(key)!, -size / 2, -size / 2, size, size);
      c.restore();
    }
    function shadow(y: number, width: number, opacity: number, cx = x) {
      c.save();
      c.translate(cx, y);
      c.scale(width, width * 0.105);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, "rgba(56,22,8," + opacity + ")");
      g.addColorStop(1, "transparent");
      c.fillStyle = g;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    }
    const center = h * (phone ? 0.475 : 0.54);
    const mill =
      center +
      side * (0.092 - 0.24 * ramp(0, 0.235)) -
      h * 1.04 * ramp(phone ? 0.27 : 0.24, 0.426);
    const split = side * (phone ? 0.112 : 0.145) * ramp(0.112, 0.26);
    // Keep the receiving vessel in view while the camera follows the pour.
    const descent = ramp(0.55, 0.735);
    const reveal = ramp(0.815, 0.942);
    const cone =
      center +
      h * (1 - ramp(phone ? 0.205 : 0.222, phone ? 0.394 : 0.438)) -
      side * 0.39 * descent -
      h * ramp(0.711, 0.814);
    const cup =
      center +
      side *
        (0.27 - 0.22 * ramp(0.71, 0.814) + (phone ? 0.13 : 0.04) * reveal) +
      h * 0.86 * (1 - ramp(0.55, 0.704));
    shadow(cone + side * 0.239, side * 0.37, 0.34 * (1 - descent));
    shadow(mill + side * 0.43, side * 0.39, 0.45 * (1 - ramp(0.07, 0.22)));
    plate("mill", x, mill, side);
    plate("left", x - split, mill, side);
    plate("right", x + split, mill, side);
    if (p < 0.235) {
      for (let i = 0; i < 65; i++) {
        const time = (i * 0.618034 + p * 6) % 1;
        const dx = Math.sin(i * 272.3) * (0.167 - 0.053 * time);
        const y =
          mill - side * (0.85 - 0.47 * time * time) - side * ramp(0.13, 0.235);
        const size = side * (0.045 + (0.023 * (i % 5)) / 4);
        const floor = phone ? h * 0.224 : Math.max(0, 91 - p * h * 4.3);
        c.globalAlpha = clamp((y - floor) / (size * 0.75));
        plate("bean", x + dx * side, y, size, i + time * 4);
        c.globalAlpha = 1;
      }
    }
    if (p > 0.2 && p < 0.48) {
      const top = mill + 0.305 * side,
        end = cone - 0.15 * side;
      c.fillStyle = "#502715";
      for (let i = 0; i < (phone ? 1600 : 3000); i++) {
        const t = (i * 0.618 + p * 5) % 1;
        const y = top + (end - top) * t * t;
        if (
          y > top + side * 2 * ramp(0.2, 0.35) ||
          y < top + side * 2 * ramp(0.36, 0.47)
        )
          continue;
        const dx =
          (Math.sin(i * i * 9.17) * 0.52 + Math.cos(i * 71.14) * 0.48) *
            (0.032 + 0.055 * t) +
          0.021 * Math.sin(14 * t + p * 54);
        c.fillRect(
          x + side * dx,
          y,
          side * (0.0025 + (i % 5) * 0.0011),
          side * 0.004,
        );
      }
    }
    plate("cone", x, cone, side);
    if (p > 0.39 && p < 0.69) {
      const sx =
          x +
          side * (0.126 + 1.4 * (1 - ramp(0.39, 0.475) + ramp(0.575, 0.69))),
        sy = cone - side * 0.39;
      plate("spout", sx, sy, side * 2.56);
      const flow = ramp(0.469, 0.503) - ramp(0.562, 0.588);
      if (flow > 0) {
        c.beginPath();
        c.moveTo(sx, sy);
        c.quadraticCurveTo(x, sy + 0.061 * side, x, cone - 0.154 * side);
        c.strokeStyle = "#ac794f";
        c.lineWidth = side * 0.013 * flow;
        c.stroke();
        c.strokeStyle = "#fff6dd";
        c.lineWidth *= 0.55;
        c.stroke();
      }
    }
    // Fan the bags out from behind the cup, away from the shop link.
    const scale = phone ? 0.74 : 0.84;
    if (reveal > 0) {
      c.globalAlpha = reveal;
      for (const sign of [0, -1, 1]) {
        const bx = x + sign * Math.min(w * 0.31, side * 0.303) * reveal;
        const by = cup - side * (sign ? 0.155 : 0.243) * reveal;
        shadow(by + side * 0.21, side * 0.19, 0.3, bx);
        plate(
          sign === 0 ? "noon" : sign < 0 ? "dawn" : "dusk",
          bx,
          by,
          side * (phone ? 0.43 : 0.5),
          sign * reveal * 0.13,
        );
      }
      c.globalAlpha = 1;
    }
    shadow(cup + scale * 0.244 * side, side * 0.48, 0.48);
    plate("cup", x, cup, side * scale);
    if (p > 0.575 && p < 0.808) {
      const start = cone + side * 0.222;
      const surface = cup - side * scale * 0.156;
      const reach = ramp(0.575, 0.663);
      const end = start + (surface - start) * reach;
      const phase = p * 208;
      const width = side * 0.012 * (1 - ramp(0.731, 0.776));
      if (width > 0) {
        const coffee = c.createLinearGradient(x - width, 0, x + width, 0);
        ["#411708", "#a54713", "#e69b4a", "#73300d", "#351207"].forEach(
          (color, i) => coffee.addColorStop(i / 4, color),
        );
        c.fillStyle = coffee;
        c.beginPath();
        for (const sign of [-1, 1]) {
          for (let i = 0; i <= 64; i++) {
            const t = sign < 0 ? i / 64 : 1 - i / 64;
            const r =
              width * (1.1 - 0.66 * t + 0.12 * Math.cos(phase - t * 19));
            c.lineTo(
              x + sign * r + width * 0.24 * Math.sin(phase - t * 8),
              start + (end - start) * t,
            );
          }
        }
        c.fill();
      }
      for (let i = 0; i < 3; i++) {
        const t = (i / 3 + p * 19) % 1;
        c.strokeStyle =
          "rgba(255,212,143," +
          0.82 * (1 - t) * ramp(0.65, 0.68) * (1 - ramp(0.765, 0.808)) +
          ")";
        c.lineWidth = side * 0.0018;
        c.beginPath();
        c.ellipse(
          x,
          surface,
          side * t * 0.091,
          side * t * 0.013,
          0,
          0,
          Math.PI * 2,
        );
        c.stroke();
      }
    }
  }
  const observer = new ResizeObserver(schedule);
  observer.observe(root);
  observer.observe(stage);
  window.addEventListener("scroll", schedule, { passive: true });
  reduce.addEventListener("change", schedule);
  schedule();
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener("scroll", schedule);
    reduce.removeEventListener("change", schedule);
    images.clear();
  };
}
