import { createHash, randomBytes } from "node:crypto";

/** What may be uploaded. The extension must agree with the file's own first bytes; the client-supplied type is ignored. */
type Kind = { mime: string; magic: (b: Uint8Array) => boolean };
const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.slice(from, to));
const zip = (b: Uint8Array) => starts(b, [0x50, 0x4b, 0x03, 0x04]);
const text = (b: Uint8Array) => {
  if (b.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(b);
    return true;
  } catch {
    return false;
  }
};
const OOXML = "application/vnd.openxmlformats-officedocument.";
export const FILE_KINDS: Record<string, Kind> = {
  png: { mime: "image/png", magic: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpg: { mime: "image/jpeg", magic: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  jpeg: { mime: "image/jpeg", magic: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  gif: { mime: "image/gif", magic: (b) => ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a" },
  webp: { mime: "image/webp", magic: (b) => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP" },
  pdf: { mime: "application/pdf", magic: (b) => ascii(b, 0, Math.min(b.length, 1024)).includes("%PDF-") },
  txt: { mime: "text/plain; charset=utf-8", magic: text },
  md: { mime: "text/plain; charset=utf-8", magic: text },
  csv: { mime: "text/plain; charset=utf-8", magic: text },
  docx: { mime: OOXML + "wordprocessingml.document", magic: zip },
  xlsx: { mime: OOXML + "spreadsheetml.sheet", magic: zip },
  pptx: { mime: OOXML + "presentationml.presentation", magic: zip },
  zip: { mime: "application/zip", magic: zip },
};
export const ALLOWED_EXTENSIONS = Object.keys(FILE_KINDS);

export class UploadError extends Error {
  constructor(
    public code: "empty" | "too_large" | "bad_type" | "mismatch" | "project_full" | "too_many",
    message: string,
  ) {
    super(message);
  }
}

/** A name that is safe to show, store and put in a header: no path, no control characters, no leading dots. */
export function safeFileName(raw: string, fallback = "file") {
  const base = String(raw ?? "")
    .normalize("NFKC")
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[^\p{L}\p{N}._ ()-]/gu, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s_-]+/, "")
    .trim();
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).replace(/\.+/g, "_").replace(/[. ]+$/, "").slice(0, 80);
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase().slice(0, 8) : "";
  return (stem || fallback) + (ext ? "." + ext : "");
}
export const extensionOf = (name: string) => {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
};

export type Checked = { name: string; mime: string; size: number; sha256: string; key: string };
/** Validates one upload. Throws UploadError; never trusts the browser's file type. */
export function checkUpload(rawName: string, data: Uint8Array, maxBytes: number): Checked {
  if (!data.length) throw new UploadError("empty", "That file is empty.");
  if (data.length > maxBytes) throw new UploadError("too_large", `That file is larger than the ${Math.round(maxBytes / 1_048_576)} MB limit.`);
  const name = safeFileName(rawName);
  const ext = extensionOf(name);
  const kind = FILE_KINDS[ext];
  if (!kind) throw new UploadError("bad_type", `This file type is not accepted. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}.`);
  if (!kind.magic(data)) throw new UploadError("mismatch", "The file contents do not match its type.");
  return {
    name,
    mime: kind.mime,
    size: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
    key: randomBytes(16).toString("hex"),
  };
}

/** Content-Disposition value: always an attachment, ASCII fallback plus RFC 5987 name. */
export function disposition(name: string) {
  const safe = safeFileName(name);
  const ascii = safe.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`;
}
