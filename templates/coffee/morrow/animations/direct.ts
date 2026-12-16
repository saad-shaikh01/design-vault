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
      phone = w < 760 || w / h < 1;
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
      const enter = i ? ramp(stops[i], stops[i] + 0.071) : 1,
        leave = ramp(stops[i + 1], stops[i + 1] + 0.071);
      const opacity = enter - leave;
      el.style.opacity = String(opacity);
      el.style.transform = "translateY(" + (1 - enter - leave) * 22 + "%)";
      el.inert = opacity < 0.5;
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
      side = Math.min(phone ? w * 1.03 : w * 0.74, h * (phone ? 0.56 : 0.94));
    function plate(key: Part, cx: number, cy: number, size: number, angle = 0) {
      if (cy + size / 2 < 0 || cy - size / 2 > h) return;
      c.save();
      c.translate(cx, cy);
      c.rotate(angle);
      c.drawImage(images.get(key)!, -size / 2, -size / 2, size, size);
      c.restore();
    }
    function shadow(y: number, width: number, opacity: number) {
      c.save();
      c.translate(x, y);
      c.scale(width, width * 0.105);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, "rgba(56,22,8," + opacity + ")");
      g.addColorStop(1, "transparent");
      c.fillStyle = g;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    }
    const center = h * (phone ? 0.467 : 0.54);
    const mill =
      center +
      side * (0.092 - 0.24 * ramp(0, 0.235)) -
      h * 1.04 * ramp(0.24, 0.426);
    const split = side * (phone ? 0.132 : 0.165) * ramp(0.112, 0.26);
    const cone =
      center + h * (0.99 * (1 - ramp(0.248, 0.456)) - 0.98 * ramp(0.55, 0.76));
    const cup =
      center + h * (0.93 * (1 - ramp(0.56, 0.79)) + 0.08 * ramp(0.79, 1));
    shadow(mill + side * 0.43, side * 0.39, 0.45 * (1 - ramp(0.07, 0.22)));
    plate("mill", x, mill, side);
    plate("left", x - split, mill, side);
    plate("right", x + split, mill, side);
    if (p < 0.235) {
      for (let i = 0; i < 34; i++) {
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
      for (let i = 0; i < (phone ? 420 : 940); i++) {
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
          0.013 * Math.sin(20 * t + p * 54);
        c.fillRect(
          x + side * dx,
          y,
          side * (0.002 + (i % 4) * 0.001),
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
    if (p > 0.575 && p < 0.84) {
      const top = cone + side * 0.225,
        bot = cup - side * 0.138;
      c.fillStyle = "#73300d";
      c.fillRect(
        x - side * 0.008,
        top + (bot - top) * ramp(0.765, 0.84),
        side * 0.016,
        (bot - top) * (ramp(0.575, 0.68) - ramp(0.765, 0.84)),
      );
    }
    if (p > 0.68 && p < 0.926) {
      const level = h * (1.1 - 0.64 * Math.sin((Math.PI * (p - 0.68)) / 0.246));
      for (let j = 0; j < 3; j++) {
        c.beginPath();
        c.moveTo(0, h);
        for (let i = 0; i <= w + 5; i += 5)
          c.lineTo(
            i,
            level +
              h *
                (j * 0.034 +
                  0.046 * Math.sin((i / w) * 7 + p * 39 + j * 0.6) +
                  0.016 * Math.sin((i / w) * 14 - p * 23)),
          );
        c.lineTo(w, h);
        c.fillStyle = ["#cd8247", "#8d3d18", "#40190d"][j];
        c.fill();
      }
    }
    const reveal = ramp(0.818, 1);
    shadow(cup + 0.21 * side, side * 0.53, 0.42);
    for (const sign of [-1, 1])
      plate(
        sign < 0 ? "dawn" : "dusk",
        x + sign * (w * (1 - reveal) + side * (phone ? 0.309 : 0.353)),
        cup - side * 0.075,
        side * (phone ? 0.49 : 0.568),
        sign * 0.13,
      );
    plate("cup", x, cup, side * (phone ? 0.74 : 0.84));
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
