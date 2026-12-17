import { createHash, timingSafeEqual } from "node:crypto";
export function operator(req: Request) {
  const password = process.env.STUDIO_PASSWORD;
  if (!password || password.length < 16) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(
    digest(req.headers.get("authorization") || ""),
    digest("Basic " + Buffer.from("owner:" + password).toString("base64")),
  );
}
