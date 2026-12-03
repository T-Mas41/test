/* データの保存（ブラウザ内の IndexedDB）。サーバには送らない。 */
"use strict";

const DB = (() => {
  const NAME = "nohin-kosuhyo", VERSION = 1;
  /* 保存先：商品・店舗・センター・設定・売上データ（納品日ごと）・客注 */
  const STORES = {products: "code", stores: "id", centers: "code", settings: "name", sales: "date", orders: "id"};
  let db = null;

  function open() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("このブラウザではデータを保存できません。")); return; }
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const [name, keyPath] of Object.entries(STORES)) if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, {keyPath});
      };
      req.onsuccess = () => { db = req.result; db.onversionchange = () => db.close(); resolve(); };
      req.onerror = () => reject(req.error || new Error("保存領域を開けませんでした。"));
      req.onblocked = () => reject(new Error("別のタブでこの画面が開いています。ほかのタブを閉じてから開き直してください。"));
    });
  }

  const done = tx => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("保存を中止しました。"));
  });

  function getAll(store) {
    return new Promise((resolve, reject) => {
      const req = db.transaction(store).objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * まとめて書く（1つのトランザクション）。
   * ops: [{store, put: 値} | {store, del: キー} | {store, clear: true}]
   */
  function write(ops) {
    if (!ops.length) return Promise.resolve();
    const names = [...new Set(ops.map(o => o.store))];
    const tx = db.transaction(names, "readwrite");
    for (const o of ops) {
      const st = tx.objectStore(o.store);
      if (o.clear) st.clear();
      else if ("del" in o) st.delete(o.del);
      else st.put(o.put);
    }
    return done(tx);
  }

  async function loadAll() {
    const out = {};
    for (const name of Object.keys(STORES)) out[name] = await getAll(name);
    return out;
  }

  return {open, loadAll, write};
})();
