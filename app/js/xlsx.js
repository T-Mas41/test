/* Excel（.xlsx）の読み込み。外部ライブラリを使わず、ブラウザ標準の機能だけで読む。
   .xlsx は ZIP の中に XML が入った形式。ZIP は DecompressionStream("deflate-raw") で展開する。 */
"use strict";

const XLSX = (() => {
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

  /** ZIP の目次を読む → Map(ファイル名 → {method, size, offset}) */
  function zipEntries(b) {
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (u32(b, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Excelファイル（.xlsx）ではないか、ファイルが壊れています。");
    const count = u16(b, eocd + 10);
    let p = u32(b, eocd + 16);
    const dec = new TextDecoder("utf-8"), out = new Map();
    for (let i = 0; i < count; i++) {
      if (u32(b, p) !== 0x02014b50) throw new Error("Excelファイルが壊れています。");
      const method = u16(b, p + 10), csize = u32(b, p + 20), nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32), off = u32(b, p + 42);
      out.set(dec.decode(b.subarray(p + 46, p + 46 + nlen)), {method, csize, off});
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }

  async function inflate(data) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function readEntry(b, e) {
    if (u32(b, e.off) !== 0x04034b50) throw new Error("Excelファイルが壊れています。");
    const start = e.off + 30 + u16(b, e.off + 26) + u16(b, e.off + 28);
    const raw = b.subarray(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method === 8) return inflate(raw);
    throw new Error("対応していない圧縮形式のExcelファイルです。");
  }

  const parseXml = text => {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("Excelファイルの中身を読めませんでした。");
    return doc;
  };
  const all = (node, name) => Array.from(node.getElementsByTagNameNS("*", name));
  const kids = (node, name) => Array.from(node.childNodes).filter(n => n.localName === name);

  /** "AB12" → 列番号 27（0始まり） */
  const colIndex = ref => {
    let n = 0;
    for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + (c - 64); }
    return n - 1;
  };

  /** 文字列セルの本文。ふりがな（rPh）は含めない */
  const richText = si => {
    const direct = kids(si, "t");
    if (direct.length) return direct.map(t => t.textContent).join("");
    return kids(si, "r").map(r => kids(r, "t").map(t => t.textContent).join("")).join("");
  };

  /**
   * .xlsx を読む。
   * @returns {Promise<{name:string, rows:any[][]}[]>} シートごとの行の配列（値は 文字列 / 数値 / 真偽 / null）
   */
  async function read(arrayBuffer) {
    const b = new Uint8Array(arrayBuffer);
    const entries = zipEntries(b), dec = new TextDecoder("utf-8");
    const text = async path => { const e = entries.get(path); return e ? dec.decode(await readEntry(b, e)) : null; };

    const wbXml = await text("xl/workbook.xml");
    if (!wbXml) throw new Error("Excelファイル（.xlsx）ではありません。古い形式（.xls）の場合は、Excelで .xlsx 形式で保存し直してください。");
    const wb = parseXml(wbXml);
    const rels = new Map();
    const relXml = await text("xl/_rels/workbook.xml.rels");
    if (relXml) all(parseXml(relXml), "Relationship").forEach(r => rels.set(r.getAttribute("Id"), r.getAttribute("Target")));

    const shared = [];
    const ssXml = await text("xl/sharedStrings.xml");
    if (ssXml) all(parseXml(ssXml), "si").forEach(si => shared.push(richText(si)));

    const sheets = [];
    for (const s of all(wb, "sheet")) {
      const rid = s.getAttribute("r:id") || s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      let target = rels.get(rid) || "";
      target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
      const xml = await text(target);
      if (!xml) continue;
      const rows = [];
      for (const row of all(parseXml(xml), "row")) {
        const r = Number(row.getAttribute("r")) - 1;
        const vals = [];
        let next = 0;
        for (const c of kids(row, "c")) {
          const ref = c.getAttribute("r");
          const ci = ref ? colIndex(ref) : next;
          next = ci + 1;
          const t = c.getAttribute("t"), v = kids(c, "v")[0]?.textContent;
          let val = null;
          if (t === "s") val = v === undefined ? null : shared[Number(v)] ?? null;
          else if (t === "inlineStr") { const is = kids(c, "is")[0]; val = is ? richText(is) : null; }
          else if (t === "str") val = v ?? null;
          else if (t === "b") val = v === "1";
          else if (t === "e") val = null;
          else if (v !== undefined && v !== "") val = Number(v);
          vals[ci] = val;
        }
        for (let i = 0; i < vals.length; i++) if (vals[i] === undefined) vals[i] = null;
        rows[Number.isFinite(r) && r >= 0 ? r : rows.length] = vals;
      }
      for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
      sheets.push({name: s.getAttribute("name"), rows});
    }
    return sheets;
  }

  return {read};
})();

if (typeof module !== "undefined") module.exports = XLSX;
