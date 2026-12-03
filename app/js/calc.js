/* 個口数の集計（要件定義書 3.5 F-04） */
"use strict";

const Calc = (() => {
  /** 受注単位・荷姿が使える状態か */
  const usable = p => !!p && !p.mainte && Number(p.unit) > 0 && [1, 2, 3, 4].includes(Number(p.ni));

  const binCmp = (a, b) => (Number(a) - Number(b)) || String(a).localeCompare(String(b));

  /**
   * 1納品日分の売上データから、個数表（センター × 部門 × 便）を作る。
   * @param ds 売上データ（Importers.parseSales の結果）
   * @param M  マスタ {products: Map, stores: Map("c|s"), centers: Map}
   * @returns Map(key "c|b|n" → {key, c, b, n, cells: Map(店舗 → [分数×3]), block: Map(理由キー → 文言), no, of})
   *   no / of は通し枚数（同じセンターの中で 部門 → 便 の順）
   */
  function compute(ds, M) {
    const forms = new Map();
    if (!ds) return forms;
    for (const [c, s, b, csvBin, code, q] of ds.lines) {
      if (!(q > 0)) continue;                                       // 出荷数量0（欠品）は除外
      const p = M.products.get(code);
      const ok = usable(p);
      if (ok && Number(p.ni) === 4) continue;                       // 荷姿4は個数表に載せない
      const n = String((p && p.bin) || csvBin || "1");              // 便：商品マスタ優先、空欄ならCSV
      const key = `${c}|${b}|${n}`;
      let f = forms.get(key);
      if (!f) forms.set(key, f = {key, c, b, n, cells: new Map(), block: new Map()});
      const cen = M.centers.get(c);
      if (!cen) f.block.set("c", "未登録のセンター");
      else if (!cen.active) f.block.set("c", "無効のセンター");
      if (!ok) { f.block.set("p:" + code, `要メンテ商品 ${code}`); continue; }
      const st = M.stores.get(`${c}|${s}`);
      if (!st) { f.block.set("s:" + s, `未登録の店舗 ${s}`); continue; }
      if (!st.active) continue;                                     // 無効の店舗は印字しない
      let cell = f.cells.get(s);
      if (!cell) f.cells.set(s, cell = [[0, 1], [0, 1], [0, 1]]);
      const k = Number(p.ni) - 1;
      cell[k] = fadd(cell[k], fdiv(decFrac(q), decFrac(p.unit)));  // 数量 ÷ 受注単位（分数のまま合計）
    }
    // 店舗マスタに未登録の店舗があると、印字位置が決まらないため、そのセンターの個数表はすべて印刷できない
    //（荷姿4や数量0の行しかない店舗も、店舗としては存在するので対象にする）
    const unreg = new Map();
    for (const [c, s] of ds.lines) if (M.centers.has(c) && !M.stores.has(`${c}|${s}`)) {
      if (!unreg.has(c)) unreg.set(c, new Set());
      unreg.get(c).add(s);
    }
    for (const f of forms.values()) for (const s of unreg.get(f.c) || []) f.block.set("s:" + s, `未登録の店舗 ${s}`);
    const list = [...forms.values()].sort((x, y) => codeCmp(x.c, y.c) || codeCmp(x.b, y.b) || binCmp(x.n, y.n));
    const per = new Map();
    list.forEach(f => { if (!per.has(f.c)) per.set(f.c, []); per.get(f.c).push(f.key); });
    list.forEach(f => { const a = per.get(f.c); f.no = a.indexOf(f.key) + 1; f.of = a.length; });
    return new Map(list.map(f => [f.key, f]));
  }

  /** 個数表に並べる店舗（有効な店舗を店舗コード順）と、各店舗の個口数 */
  function rows(f, M, orderOf = () => 0) {
    return [...M.stores.values()].filter(s => s.c === f.c && s.active).sort((a, b) => codeCmp(a.s, b.s)).map(s => {
      const cell = f.cells.get(s.s);
      const q = cell ? cell.map(fceil) : [0, 0, 0];                 // 合計してから切り上げ
      const k = Number(orderOf(s.s)) || 0;
      return {...s, q, k, tot: q[0] + q[1] + q[2] + k};
    });
  }

  /** 合計行 [個口数計, 荷姿1, 荷姿2, 荷姿3, 客注] */
  const sum = rs => rs.reduce((t, r) => [t[0] + r.tot, t[1] + r.q[0], t[2] + r.q[1], t[3] + r.q[2], t[4] + r.k], [0, 0, 0, 0, 0]);

  /** 列数（1列15店舗。最低3列） */
  const columns = n => Math.max(3, Math.ceil(n / 15));

  return {usable, compute, rows, sum, columns};
})();

if (typeof module !== "undefined") module.exports = Calc;
