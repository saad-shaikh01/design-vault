import { clamp } from "./timeline";
export function sequence(
  canvas: HTMLCanvasElement,
  urls: string[],
  radius = 3,
) {
  const ctx = canvas.getContext("2d");
  if (
    !ctx ||
    !urls.length ||
    !Number.isInteger(radius) ||
    radius < 0 ||
    radius > 10
  )
    throw Error("Invalid sequence");
  const cache = new Map<number, HTMLImageElement>();
  let current = -1,
    closed = false;
  function draw() {
    const image = cache.get(current);
    if (!image?.naturalWidth || closed) return;
    const scale = Math.min(
      canvas.width / image.naturalWidth,
      canvas.height / image.naturalHeight,
    );
    const w = image.naturalWidth * scale,
      h = image.naturalHeight * scale;
    ctx!.clearRect(0, 0, canvas.width, canvas.height);
    ctx!.drawImage(
      image,
      (canvas.width - w) / 2,
      (canvas.height - h) / 2,
      w,
      h,
    );
  }
  function discard(i: number) {
    const image = cache.get(i);
    if (image) {
      image.onload = null;
      image.onerror = null;
      image.removeAttribute("src");
      cache.delete(i);
    }
  }
  return {
    seek(t: number) {
      if (closed) return;
      current = Math.round(clamp(t) * (urls.length - 1));
      for (const i of cache.keys())
        if (Math.abs(i - current) > radius) discard(i);
      for (let n = 0; n <= radius; n++)
        for (const i of [current + n, current - n]) {
          if (!urls[i] || cache.has(i)) continue;
          const image = new Image();
          cache.set(i, image);
          image.onload = () => {
            if (current === i) draw();
          };
          image.onerror = () => discard(i);
          image.src = urls[i];
        }
      draw();
    },
    close() {
      closed = true;
      for (const i of cache.keys()) discard(i);
    },
  };
}
