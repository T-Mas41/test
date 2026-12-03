/* データの保存（このPC・このWindowsユーザーの Edge の中。外部には送らない）。
   名前つきのデータとして保存する:
     masters.json            マスタ・設定（商品・店舗・センター・部門・自社情報・最終バックアップ日時）
     sales_yyyymmdd.json     売上データ（納品日ごと）
     orders_yyyymmdd.json    客注（納品日ごと）

   同じ画面を2つのタブ（ウィンドウ）で開いて同時に変更したとき：読み込んだあとに
   ほかのタブが書き換えていたら（版数が変わっていたら）上書きせずに ConflictError を出す。
   呼び出し側は最新のデータを読み込み直す。 */
"use strict";

const Store = (() => {
  class ConflictError extends Error { constructor() { super("別のタブでデータが変更されました。"); this.name = "ConflictError"; } }
  const seen = new Map();                 // 名前 → 読み込んだ／書いたときの版数

  const tx = mode => {
    const t = DB.get().transaction("files", mode);
    const done = new Promise((resolve, reject) => {
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new ConflictError());
    });
    return {t, s: t.objectStore("files"), done};
  };
  const all = async () => { const {s, done} = tx("readonly"); const r = s.getAll(); await done; return r.result; };

  async function readAll() {
    const out = {masters: null, sales: {}, orders: {}};
    seen.clear();
    for (const f of await all()) {
      seen.set(f.name, f.rev);
      if (f.name === "masters.json") out.masters = f.data;
      else if (f.name.startsWith("sales_")) out.sales[f.name.slice(6, 14)] = f.data;
      else if (f.name.startsWith("orders_")) out.orders[f.name.slice(7, 15)] = f.data;
    }
    return out;
  }

  /** 保存する。読み込んだあとに、ほかのタブが書き換えていたら ConflictError */
  async function write(name, data) {
    const {t, s, done} = tx("readwrite");
    let conflict = false, rev = 0;
    const g = s.get(name);
    g.onsuccess = () => {
      const cur = g.result?.rev ?? 0;
      if (cur !== (seen.get(name) ?? 0)) { conflict = true; t.abort(); return; }
      rev = cur + 1;
      s.put({name, rev, data});
    };
    try { await done; } catch (e) { if (conflict) throw new ConflictError(); throw e; }
    seen.set(name, rev);
  }
  async function remove(name) {
    const {s, done} = tx("readwrite");
    s.delete(name);
    await done;
    seen.delete(name);
  }
  /** ほかのタブがデータを変えたか */
  async function changed() {
    const now = await all();
    if (now.length !== seen.size) return true;
    return now.some(f => seen.get(f.name) !== f.rev);
  }
  const isEmpty = async () => (await all()).length === 0;

  return {ConflictError, readAll, write, remove, changed, isEmpty};
})();
