/* ブラウザ内の保存領域（IndexedDB）。
   v1.1 から、データ本体は共有のデータフォルダ（store.js）に保存する。
   ここには「どのフォルダをデータフォルダにしたか」だけを、Windowsユーザーごとに覚えておく。
   v1.0 でブラウザ内に保存していたデータは、データフォルダへ移すときに読み出す。 */
"use strict";

const DB = (() => {
  const NAME = "nohin-kosuhyo", VERSION = 2;
  const LEGACY = {products: "code", stores: "id", centers: "code", settings: "name", sales: "date", orders: "id"};
  let db = null;

  function open() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("このブラウザではデータを保存できません。")); return; }
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("handles")) d.createObjectStore("handles");
      };
      req.onsuccess = () => { db = req.result; db.onversionchange = () => db.close(); resolve(); };
      req.onerror = () => reject(req.error || new Error("保存領域を開けませんでした。"));
      req.onblocked = () => reject(new Error("別のタブでこの画面が開いています。ほかのタブを閉じてから開き直してください。"));
    });
  }

  const request = (store, mode, fn) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("保存を中止しました。"));
  });

  const getHandle = () => request("handles", "readonly", s => s.get("dataDir"));
  const setHandle = h => request("handles", "readwrite", s => s.put(h, "dataDir"));

  /** v1.0 でブラウザ内に保存したデータ。なければ null */
  async function loadLegacy() {
    if (!db.objectStoreNames.contains("products")) return null;
    const out = {};
    for (const name of Object.keys(LEGACY)) out[name] = db.objectStoreNames.contains(name) ? await request(name, "readonly", s => s.getAll()) : [];
    return out.products.length || out.stores.length || out.centers.length || out.sales.length ? out : null;
  }

  return {open, getHandle, setHandle, loadLegacy};
})();
