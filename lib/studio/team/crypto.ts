import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** 256-bit random value, URL-safe. Used for session, invitation and API key secrets (never guessable). */
export const newToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
/** Random secrets are high entropy, so a fast hash is the right way to store them (lookup by hash). */
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const safeEqual = (a: string, b: string) => {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
};

// scrypt (memory-hard, standard in node:crypto). Parameters are stored with each hash so they can be raised later.
const N = 2 ** 15, R = 8, P = 1, KEYLEN = 32;
const MAXMEM = 128 * N * R * 2;
export const MIN_PASSWORD = 12;
export function hashPassword(password: string) {
  if (password.length < MIN_PASSWORD) throw Error(`Password must be at least ${MIN_PASSWORD} characters`);
  if (password.length > 200) throw Error("Password is too long");
  const salt = randomBytes(16);
  const h = scryptSync(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${h.toString("base64url")}`;
}
export function verifyPassword(password: string, stored: string) {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !hash) return false;
  try {
    const want = Buffer.from(hash, "base64url");
    const got = scryptSync(password.slice(0, 200), Buffer.from(salt, "base64url"), want.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM * 2 });
    return got.length === want.length && timingSafeEqual(got, want);
  } catch {
    return false;
  }
}
/** A real hash of a random value: verifying against it costs the same as a real user, so unknown emails are not detectable by timing. */
let dummy: string | undefined;
export const dummyHash = () => (dummy ??= hashPassword(newToken(18)));
