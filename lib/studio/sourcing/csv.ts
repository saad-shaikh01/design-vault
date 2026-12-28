/** Forgiving CSV reader for owner imports: BOM, CRLF, quoted fields, comma / semicolon / tab, 10,000 rows. */
export const maxImportRows = 10_000;
export const maxImportBytes = 5_000_000;

export type Table = { headers: string[]; rows: string[][]; delimiter: string };

function detect(head: string) {
  const first = head.split(/\r?\n/, 1)[0] ?? "";
  let best = ",",
    top = -1;
  for (const d of [",", ";", "\t"]) {
    let n = 0,
      quoted = false;
    for (const c of first) {
      if (c === '"') quoted = !quoted;
      else if (c === d && !quoted) n++;
    }
    if (n > top) {
      top = n;
      best = d;
    }
  }
  return best;
}

export function parseCsv(source: string, max = maxImportRows): Table {
  if (source.length > maxImportBytes) throw Error("Use a file up to 5 MB");
  const text = source.replace(/^\uFEFF/, "");
  const delimiter = detect(text);
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    started = false;
  const endField = () => {
    row.push(field.trim());
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
    started = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        }
        else quoted = false;
      } else field += c;
    } else if (c === '"' && !started) {
      quoted = true;
      started = true;
    } else if (c === delimiter) {
      endField();
      started = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
      if (rows.length > max + 1) throw Error(`Use up to ${max.toLocaleString("en")} rows per import`);
    } else {
      field += c;
      started = true;
    }
  }
  if (quoted) throw Error("Unclosed quote in the CSV. Check the file for a stray \" character.");
  if (field || row.length) endRow();
  const headers = rows.shift()?.map((h) => h.replace(/\s+/g, " ")) ?? [];
  if (!headers.some(Boolean)) throw Error("The file has no header row");
  if (!rows.length) throw Error("The file has no data rows");
  if (rows.length > max) throw Error(`Use up to ${max.toLocaleString("en")} rows per import`);
  return { headers, rows, delimiter };
}
