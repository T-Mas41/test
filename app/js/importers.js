/* 売上CSV と マスタExcel の読み取り（画面や保存には触れない純粋な処理） */
"use strict";

const Importers = (() => {
  /** 使う項目。列の位置ではなく、1行目の項目名で探す */
  const SALES_COLS = {
    c: "EDI直接納品先コード", cn: "EDI直接納品先名称",
    s: "EDI最終納品先コード", sn: "EDI最終納品先名称",
    b: "EDI商品分類（大）", d: "EDI最終納品先納品日", bin: "EDI便No",
    p: "EDI商品コード（発注用）", pn: "EDI商品名", q: "EDI店舗出荷数量（バラ）",
  };
  const EXP_MSG = "商品コードが「4.90E+12」のような指数表記になっています。CSVがExcelで保存された可能性があります。基幹システムから出力したCSVを、Excelで開かずにそのまま取り込んでください。";

  function splitCsv(line) {
    const out = [];
    let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }

  /**
   * 売上CSV（文字列にしたもの）を読む。エラーのときは Error を投げる（取り込まない）。
   * @returns {{date, rows, lines:[center, store, bumon, csvBin, code, qty][], centerNames, storeNames, productNames, bad:number[]}}
   */
  function parseSales(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const lines = text.split(/\r\n|\n|\r/);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (lines.length < 2) throw new Error("CSVにデータの行がありません。");
    const h = splitCsv(lines[0]).map(x => x.trim());
    const ix = {};
    const missing = Object.entries(SALES_COLS).filter(([k, name]) => (ix[k] = h.indexOf(name)) < 0).map(([, n]) => `「${n}」`);
    if (missing.length) throw new Error(`売上CSVに必要な項目が見つかりません：${missing.join("、")}。基幹システムから出力した売上データのCSVか確認してください。`);

    const ds = {date: "", rows: 0, lines: [], centerNames: {}, storeNames: {}, productNames: {}, bad: []};
    const dates = new Set();
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const r = splitCsv(lines[i]).map(x => x.trim());
      const code = r[ix.p] ?? "";
      if (/^\d(\.\d+)?E\+?\d+$/i.test(code)) throw new Error(EXP_MSG);
      const d = r[ix.d] ?? "";
      dates.add(d);
      const c = r[ix.c] ?? "", s = r[ix.s] ?? "";
      if (!(c in ds.centerNames)) ds.centerNames[c] = r[ix.cn] ?? "";
      if (!(`${c}|${s}` in ds.storeNames)) ds.storeNames[`${c}|${s}`] = r[ix.sn] ?? "";
      if (!(code in ds.productNames)) ds.productNames[code] = r[ix.pn] ?? "";
      ds.rows++;
      const qs = r[ix.q] ?? "", q = Number(qs);
      if (qs === "" || !Number.isFinite(q) || q < 0) { ds.bad.push(i + 1); continue; }
      ds.lines.push([c, s, r[ix.b] ?? "", r[ix.bin] ?? "", code, q]);
    }
    if (dates.size > 1) throw new Error(`1つのファイルに複数の納品日（${[...dates].join("、")}）が入っています。1ファイルにつき1納品日で出力してください。`);
    ds.date = [...dates][0] || "";
    if (!/^\d{8}$/.test(ds.date) || isNaN(dObj(ds.date))) throw new Error(`納品日「${ds.date}」を読み取れませんでした（yyyymmdd 形式が必要です）。`);
    return ds;
  }

  /** 見出し行を探す（先頭10行から、必須の見出しをすべて含む行） */
  function findHeader(rows, need) {
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const h = (rows[i] || []).map(v => (v ?? "").toString().replace(/\s/g, ""));
      if (need.every(n => h.includes(n))) return {at: i, col: name => h.indexOf(name)};
    }
    return null;
  }
  const headerError = (need, what) => new Error(`${what}の見出しが見つかりません。見出しの行に ${need.map(n => `「${n}」`).join("、")} が必要です。`);
  const pick = (sheets, need) => {
    for (const sh of sheets) { const hd = findHeader(sh.rows, need); if (hd) return {sh, hd}; }
    return null;
  };

  /** 商品マスタExcel（1行目が凡例、2行目が見出し、3行目からデータ） */
  function parseProducts(sheets) {
    const need = ["相手・商品コード", "相手・商品名", "受注単位", "荷姿"];
    const f = pick(sheets, need);
    if (!f) throw headerError(need, "商品マスタ");
    const {sh, hd} = f, col = {code: hd.col("相手・商品コード"), name: hd.col("相手・商品名"), kana: hd.col("相手・商品名（カナ）"), unit: hd.col("受注単位"), ni: hd.col("荷姿"), bin: hd.col("便")};
    const items = new Map(), res = {items, skipped7: [], dup: [], invalid: [], mainte: 0};
    sh.rows.slice(hd.at + 1).forEach((r, i) => {
      const line = hd.at + i + 2;
      const code = cellCode(r[col.code]);
      if (!code && !r.some(v => v !== null && v !== "")) return;
      if (/^\d{7}$/.test(code)) { res.skipped7.push(code); return; }
      if (!/^\d{8,13}$/.test(code)) { res.invalid.push(`${line}行目（${code || "空欄"}）`); return; }
      if (items.has(code)) { res.dup.push(code); return; }
      const unit = cleanNum(r[col.unit]), ni = cleanNum(r[col.ni]), bin = col.bin >= 0 ? cleanNum(r[col.bin]) : null;
      const p = {
        code, name: (r[col.name] ?? "").toString().trim(), kana: col.kana >= 0 ? (r[col.kana] ?? "").toString().trim() : "",
        unit: unit > 0 ? unit : null, ni: [1, 2, 3, 4].includes(ni) ? ni : null, bin: [1, 2].includes(bin) ? bin : null,
      };
      p.mainte = !(p.unit && p.ni);
      if (p.mainte) res.mainte++;
      items.set(code, p);
    });
    return res;
  }

  const flag = v => !(v === 0 || v === "0" || v === false || v === "無効");

  /** 店舗マスタExcel（店舗マスタ_案.xlsx と同じ形式） */
  /** 店舗マスタExcel。センター別のシート・ファイル（店舗マスタ_取込用_xxxx.xlsx）でも、全センターを1枚にまとめたシートでもよい。
      見出しのあるシートをすべて読む。センターコードが空欄の行は、そのシートのセンター（シートの中のセンターコードが1つだけのとき）とみなす */
  function parseStores(sheets) {
    const need = ["センターコード", "店舗コード"];
    const found = sheets.map(sh => ({sh, hd: findHeader(sh.rows, need)})).filter(x => x.hd);
    if (!found.length) throw headerError(need, "店舗マスタ");
    const items = new Map(), res = {items, dup: [], invalid: [], centers: new Map()};
    for (const {sh, hd} of found) {
      const find = (...names) => names.map(n => hd.col(n)).find(i => i >= 0) ?? -1;
      const col = {c: hd.col("センターコード"), s: hd.col("店舗コード"), no: find("店番(印字)", "店番（印字）", "店番"), name: find("店舗名(印字)", "店舗名（印字）", "店舗名"), on: find("有効区分", "有効")};
      if (col.no < 0 || col.name < 0) throw headerError(["センターコード", "店舗コード", "店番(印字)", "店舗名(印字)"], "店舗マスタ");
      const body = sh.rows.slice(hd.at + 1);
      const own = [...new Set(body.map(r => cellCode(r[col.c])).filter(Boolean))];
      const where = found.length > 1 ? `「${sh.name}」シートの` : "";
      body.forEach((r, i) => {
        const line = `${where}${hd.at + i + 2}行目`;
        let c = cellCode(r[col.c]);
        const s = cellCode(r[col.s]), name = (r[col.name] ?? "").toString().trim();
        let no = cellCode(r[col.no]);
        if (!s && !name && !no) return;                       // 空の行（センターコードだけ入っている行も含む）
        if (!c && own.length === 1) c = own[0];
        if (/^\d{1,2}$/.test(no)) no = no.padStart(3, "0");
        if (!/^\d{4}$/.test(c) || !/^\d{4}$/.test(s) || !/^\d{3}$/.test(no) || !name) { res.invalid.push(line); return; }
        const k = `${c}|${s}`;
        if (items.has(k)) { res.dup.push(k); return; }
        items.set(k, {c, s, no, name, active: col.on < 0 ? true : flag(r[col.on])});
        res.centers.set(c, (res.centers.get(c) || 0) + 1);
      });
    }
    return res;
  }

  /** センターマスタExcel（センターマスタ_案.xlsx と同じ形式。略称の列はなくてもよい） */
  function parseCenters(sheets) {
    const need = ["センターコード", "センター名"];
    const f = pick(sheets, need);
    if (!f) throw headerError(need, "センターマスタ");
    const {sh, hd} = f;
    const find = (...names) => names.map(n => hd.col(n)).find(i => i >= 0) ?? -1;
    const col = {code: hd.col("センターコード"), name: hd.col("センター名"), short: find("センター略称", "略称"), tel: hd.col("TEL"), fax: hd.col("FAX"), on: find("有効区分", "有効")};
    const items = new Map(), res = {items, dup: [], invalid: []};
    sh.rows.slice(hd.at + 1).forEach((r, i) => {
      const code = cellCode(r[col.code]), name = (r[col.name] ?? "").toString().trim();
      if (!code && !name) return;
      if (!/^\d{4}$/.test(code) || !name) { res.invalid.push(`${hd.at + i + 2}行目`); return; }
      if (items.has(code)) { res.dup.push(code); return; }
      const t = i2 => i2 >= 0 ? (r[i2] ?? "").toString().trim() : "";
      items.set(code, {code, name, short: t(col.short) || defaultShort(name), tel: t(col.tel), fax: t(col.fax), active: col.on < 0 ? true : flag(r[col.on])});
    });
    return res;
  }

  const defaultShort = name => name.replace(/チルドセンター$|センター$/, "").trim() || name;

  return {SALES_COLS, EXP_MSG, splitCsv, parseSales, parseProducts, parseStores, parseCenters, defaultShort};
})();

if (typeof module !== "undefined") module.exports = Importers;
