/**
 * A small, read-only .xlsx reader for previews: sheet names and cell text, no
 * formulas, styles or charts. Uses the browser's own DecompressionStream, so it
 * needs no library. Values are shown as Excel stored them (numbers unformatted).
 */

export interface Sheet {
  name: string;
  rows: string[][];
  /** True when the sheet had more rows or columns than were read. */
  cut: boolean;
}

const MAX_ROWS = 2_000;
const MAX_COLS = 100;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Entries of a zip, by name, read lazily from the central directory. */
function zipEntries(buf: Uint8Array): Map<string, () => Promise<Uint8Array>> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a valid Excel file");
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const out = new Map<string, () => Promise<Uint8Array>>();
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(buf.subarray(at + 46, at + 46 + nameLen));
    out.set(name, async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = buf.subarray(start, start + size);
      if (method === 0) return raw;
      if (method === 8) return inflate(raw);
      throw new Error("This Excel file uses an unsupported compression");
    });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const xml = (bytes: Uint8Array) => new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
const byTag = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS("*", tag));

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

export async function readXlsx(data: ArrayBuffer): Promise<Sheet[]> {
  const files = zipEntries(new Uint8Array(data));
  const get = async (path: string) => {
    const f = files.get(path);
    return f ? xml(await f()) : null;
  };

  const shared: string[] = [];
  const sst = await get("xl/sharedStrings.xml");
  if (sst) for (const si of byTag(sst, "si")) shared.push(byTag(si, "t").map((t) => t.textContent ?? "").join(""));

  const workbook = await get("xl/workbook.xml");
  const rels = await get("xl/_rels/workbook.xml.rels");
  if (!workbook) throw new Error("Not a valid Excel file");
  const target = new Map(rels ? byTag(rels, "Relationship").map((r) => [r.getAttribute("Id") ?? "", r.getAttribute("Target") ?? ""]) : []);

  const sheets: Sheet[] = [];
  for (const [i, s] of byTag(workbook, "sheet").entries()) {
    const rid = s.getAttribute("r:id") ?? s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? "";
    let path = target.get(rid) ?? `worksheets/sheet${i + 1}.xml`;
    path = path.startsWith("/") ? path.slice(1) : `xl/${path}`;
    const doc = await get(path);
    if (!doc) continue;
    const rows: string[][] = [];
    let cut = false;
    for (const row of byTag(doc, "row")) {
      const r = Number(row.getAttribute("r") ?? rows.length + 1) - 1;
      if (r >= MAX_ROWS) { cut = true; break; }
      const cells: string[] = [];
      for (const c of byTag(row, "c")) {
        const col = colIndex(c.getAttribute("r") ?? "");
        if (col < 0) continue;
        if (col >= MAX_COLS) { cut = true; continue; }
        const type = c.getAttribute("t");
        const v = byTag(c, "v")[0]?.textContent ?? "";
        cells[col] =
          type === "s" ? shared[Number(v)] ?? ""
          : type === "inlineStr" ? byTag(c, "t").map((t) => t.textContent ?? "").join("")
          : type === "b" ? (v === "1" ? "TRUE" : "FALSE")
          : v;
      }
      rows[r] = Array.from(cells, (x) => x ?? "");
    }
    const dense = Array.from(rows, (x) => x ?? []);
    const width = Math.max(0, ...dense.map((x) => x.length));
    sheets.push({ name: s.getAttribute("name") ?? `Sheet ${i + 1}`, rows: dense.map((x) => [...x, ...Array(width - x.length).fill("")]), cut });
  }
  return sheets;
}
