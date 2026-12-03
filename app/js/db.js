/* ブラウザ内の保存領域（IndexedDB）を開く。
   データは「files」に、名前つきのデータ（masters.json など）として保存する（store.js）。
   v1.0 で使っていた保存形式（商品・店舗…ごとの保存先）のデータは、初回に読み出して移す。 */
"use strict";

const DB = (() => {
  const NAME = "nohin-kosuhyo", VERSION = 3;
  const LEGACY = {products: "code", stores: "id", centers: "code", settings: "name", sales: "date", orders: "id"};
  let db = null;

  function open() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("このブラウザではデータを保存できません。")); return; }
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("files")) d.createObjectStore("files", {keyPath: "name"});
      };
      req.onsuccess = () => { db = req.result; db.onversionchange = () => db.close(); resolve(); };
      req.onerror = () => reject(req.error || new Error("保存領域を開けませんでした。"));
      req.onblocked = () => reject(new Error("別のタブでこの画面が開いています。ほかのタブを閉じてから開き直してください。"));
    });
  }

  const get = () => db;

  const request = (store, mode, fn) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("保存を中止しました。"));
  });

  /** v1.0 の形式で保存したデータ。なければ null */
  async function loadLegacy() {
    if (!db.objectStoreNames.contains("products")) return null;
    const out = {};
    for (const name of Object.keys(LEGACY)) out[name] = db.objectStoreNames.contains(name) ? await request(name, "readonly", s => s.getAll()) : [];
    return out.products.length || out.stores.length || out.centers.length || out.sales.length ? out : null;
  }

  return {open, get, request, loadLegacy};
})();
