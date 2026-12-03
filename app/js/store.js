/* 共有のデータフォルダへの保存。
   複数のWindowsユーザーで同じデータを使うため、データはPCの共有フォルダ（例: C:\Users\Public\Documents\納品個数表データ）に
   JSONファイルとして置く。Edge の「ファイル システム アクセス」機能を使い、外部には通信しない。

   ファイル:
     masters.json            マスタ・設定（商品・店舗・センター・部門・自社情報・最終バックアップ日時）
     sales_yyyymmdd.json     売上データ（納品日ごと）
     orders_yyyymmdd.json    客注（納品日ごと）

   同時に使ったとき：読み込んだあとに、ほかの人がファイルを書き換えていたら（更新日時が変わっていたら）
   上書きせずに ConflictError を出す。呼び出し側は最新のデータを読み込み直す。 */
"use strict";

const Store = (() => {
  class ConflictError extends Error { constructor() { super("ほかの人がデータを変更しました。"); this.name = "ConflictError"; } }
  const OURS = /^(masters\.json|sales_\d{8}\.json|orders_\d{8}\.json)$/;
  const MODE = {mode: "readwrite"};
  let dir = null;
  const seen = new Map();                 // ファイル名 → 読み込んだ／書いたときの更新日時
  let queue = Promise.resolve();          // 書き込みは1つずつ順番に行う

  const supported = () => typeof window.showDirectoryPicker === "function";

  /** 前回のデータフォルダを思い出す → "ready" | "needperm"（許可のクリックが必要） | "nofolder" */
  async function restore() {
    dir = await DB.getHandle() || null;
    if (!dir) return "nofolder";
    return (await dir.queryPermission(MODE)) === "granted" ? "ready" : "needperm";
  }
  /** フォルダを選ぶ画面を出す（ボタンのクリックから呼ぶ） */
  async function choose() {
    const h = await window.showDirectoryPicker({id: "nohin-data", mode: "readwrite", startIn: "documents"});
    if ((await h.queryPermission(MODE)) !== "granted" && (await h.requestPermission(MODE)) !== "granted")
      throw new Error("フォルダへの書き込みが許可されませんでした。");
    return h;
  }
  /** 選んだフォルダの中身を調べる */
  async function inspect(h) {
    const r = {ours: 0, other: 0, hasMasters: false};
    for await (const [n] of h.entries()) {
      if (OURS.test(n)) { r.ours++; if (n === "masters.json") r.hasMasters = true; } else r.other++;
    }
    return r;
  }
  async function use(h) { dir = h; seen.clear(); await DB.setHandle(h); }
  /** 許可を求める（ボタンのクリックから呼ぶ） */
  const grant = async () => (await dir.requestPermission(MODE)) === "granted";
  const name = () => dir?.name || "";

  async function readAll() {
    const out = {masters: null, sales: {}, orders: {}};
    const lm = new Map();
    for await (const [n, e] of dir.entries()) {
      if (e.kind !== "file" || !OURS.test(n)) continue;
      const f = await e.getFile();
      let j;
      try { j = JSON.parse(await f.text()); } catch { throw new Error(`データフォルダのファイル「${n}」が壊れています。バックアップから元に戻してください。`); }
      lm.set(n, f.lastModified);
      if (n === "masters.json") out.masters = j;
      else if (n.startsWith("sales_")) out.sales[n.slice(6, 14)] = j;
      else out.orders[n.slice(7, 15)] = j;
    }
    seen.clear();
    lm.forEach((v, k) => seen.set(k, v));
    return out;
  }

  async function stat(n) {
    try { return (await (await dir.getFileHandle(n)).getFile()).lastModified; }
    catch (e) { if (e.name === "NotFoundError") return null; throw e; }
  }
  const serial = fn => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

  /** JSONを書く。読み込んだあとに、ほかの人が書き換えていたら ConflictError */
  const write = (n, obj) => serial(async () => {
    if (await stat(n) !== (seen.get(n) ?? null)) throw new ConflictError();
    const fh = await dir.getFileHandle(n, {create: true});
    const w = await fh.createWritable();           // 書き終わってから置き換わるので、途中で止まっても壊れない
    await w.write(JSON.stringify(obj));
    await w.close();
    seen.set(n, (await fh.getFile()).lastModified);
  });
  const remove = n => serial(async () => {
    try { await dir.removeEntry(n); } catch (e) { if (e.name !== "NotFoundError") throw e; }
    seen.delete(n);
  });

  /** ほかの人がファイルを変えたか */
  async function changed() {
    const now = new Map();
    for await (const [n, e] of dir.entries()) if (e.kind === "file" && OURS.test(n)) now.set(n, (await e.getFile()).lastModified);
    if (now.size !== seen.size) return true;
    for (const [n, lm] of now) if (seen.get(n) !== lm) return true;
    return false;
  }

  return {ConflictError, supported, restore, choose, inspect, use, grant, name, readAll, write, remove, changed};
})();
