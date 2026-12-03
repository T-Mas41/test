/* 画面と操作 */
"use strict";

/* ================= 状態 ================= */
const DEFAULT_BUMON = {"0": "", "1": "", "2": "精肉"};
const DEFAULT_COMPANY = {code: "011517", name: "マルイチ産商　長野広域販売部", tel: "", fax: "", person: "", urgent: ""};
const DEFAULT_CUSTOMER = "○株式会社Y";
const KEEP_DAYS = 3;
const NI = [["", "選択してください"], [1, "1: ダンボール"], [2, "2: 自社コンテナ"], [3, "3: トート"], [4, "4: 個数表に載せない"]];

/** マスタ・設定 */
const M = {products: new Map(), stores: new Map(), centers: new Map(), bumon: {...DEFAULT_BUMON}, company: {...DEFAULT_COMPANY}, customer: DEFAULT_CUSTOMER};
/** 業務データと画面の状態 */
const S = {
  page: "home", date: null, data: {}, orders: {}, meta: {backedAt: null, dirty: false},
  sel: new Set(), filter: "", preview: [], msg: "", msgKind: "", lastImport: null, pending: null, error: null,
  c: "", b: "", n: "",                       // 確認画面の選択
  pq: "", pm: false, plimit: 200, pickP: null, // 商品マスタ
  sc: "", pickS: null, pickC: null,          // 店舗・センターマスタ
  xl: null, busy: false,
  gate: "loading", gateMsg: "", banner: "", bannerKind: "",   // gate: データフォルダの準備（null = 使える）
};

const $ = s => document.querySelector(s);
const main = $("main"), nav = $("#nav");

/* ================= 部品 ================= */
const btn = (label, act, primary = false, attrs = "", cls = "") => `<button type="button" class="btn ${primary ? "primary" : ""} ${cls}" data-act="${esc(act)}" ${attrs}>${label}</button>`;
const tag = (s, kind = "") => `<span class="badge ${kind}">${s}</span>`;
const head = (en, ja, desc = "") => `<header class="head"><div><div class="cap muted">${en}</div><h1 tabindex="-1">${ja}</h1>${desc ? `<p class="muted">${desc}</p>` : ""}</div></header>`;
const notice = (t, d, a = "", cl = "") => `<aside class="notice ${cl}" role="${cl === "danger" ? "alert" : "status"}"><div><b>${t}</b><p>${d}</p></div>${a ? `<div class="row">${a}</div>` : ""}</aside>`;
const select = (label, id, items, val, req = false) => `<label class="field"><span>${label}${req ? ' <span class="req">*</span>' : ""}</span><select id="${id}">${items.map(([a, b]) => `<option value="${esc(a)}" ${String(a) === String(val ?? "") ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>`;
const textField = (label, id, val = "", attr = "", req = false) => `<label class="field"><span>${label}${req ? ' <span class="req">*</span>' : ""}</span><input id="${id}" value="${esc(val)}" ${attr}></label>`;
const stats = (cells, four = false) => `<div class="statgrid ${four ? "four" : ""}">${cells.map(([k, v, s, w]) => `<div class="card"><small>${k}</small><strong class="value ${w ? "warn" : ""}">${v}</strong><small>${s}</small></div>`).join("")}</div>`;
const msgLine = () => `<p class="snack ${S.msgKind}" aria-live="polite">${esc(S.msg)}</p>`;
const fileBtn = (label, id, accept, primary = false) => `<label class="btn ${primary ? "primary" : ""}" tabindex="0" role="button">${label}<input type="file" id="${id}" accept="${accept}" hidden></label>`;

/* ================= 保存（共有のデータフォルダ） ================= */
const BANNER_CONFLICT = "ほかの人が同時にデータを変更していたため、最新の内容を読み込み直しました。お手数ですが、もう一度操作してください。";
function mastersDoc() {
  return {app: "nohin-kosuhyo", version: 2, savedAt: new Date().toISOString(),
    products: [...M.products.values()], stores: [...M.stores.values()], centers: [...M.centers.values()],
    bumon: M.bumon, company: M.company, customer: M.customer, meta: S.meta};
}
function setMasters(j) {
  M.products = new Map((j?.products || []).map(p => [p.code, p]));
  M.stores = new Map((j?.stores || []).map(({id, ...s}) => [`${s.c}|${s.s}`, {c: s.c, s: s.s, no: s.no, name: s.name, active: s.active !== false}]));
  M.centers = new Map((j?.centers || []).map(c => [c.code, c]));
  M.bumon = j?.bumon || {...DEFAULT_BUMON};
  M.company = j?.company || {...DEFAULT_COMPANY};
  M.customer = j?.customer ?? DEFAULT_CUSTOMER;
}
/** マスタ・設定を保存する。changed = マスタを変えた（バックアップを促す） */
async function saveMasters(changed = true) {
  if (changed) S.meta.dirty = true;
  await Store.write("masters.json", mastersDoc());
}
const saveSales = date => Store.write(`sales_${date}.json`, S.data[date]);
function saveOrders(date) {
  const o = {};
  for (const [k, v] of Object.entries(S.orders)) if (k.startsWith(date + "|")) o[k] = v;
  return Store.write(`orders_${date}.json`, o);
}
async function dropDate(date) { await Store.remove(`sales_${date}.json`); await Store.remove(`orders_${date}.json`); }
async function saveEverything() {
  await saveMasters(false);
  for (const d of Object.keys(S.data)) { await saveSales(d); await saveOrders(d); }
}
/** データフォルダから全部読み込む */
async function loadAll() {
  const all = await Store.readAll();
  setMasters(all.masters);
  S.meta = all.masters?.meta || {backedAt: null, dirty: false};
  S.data = all.sales;
  S.orders = {};
  for (const o of Object.values(all.orders)) Object.assign(S.orders, o);
  if (!S.data[S.date]) S.date = datesDesc()[0] || null;
  touch();
  return all;
}
/** 操作を実行する。ほかの人と同時に変更したときは、最新を読み込み直して知らせる */
async function run(fn) {
  try { await fn(); }
  catch (e) {
    if (e?.name === "ConflictError") { await loadAll(); S.banner = BANNER_CONFLICT; S.bannerKind = ""; S.msg = ""; S.xl = null; S.pending = null; }
    else if (e?.name === "NotAllowedError") { S.gate = "needperm"; S.gateMsg = "データフォルダへのアクセスが許可されていません。"; }
    else { console.error(e); S.banner = `保存できませんでした（${e?.message || e}）。データフォルダを確認してください。`; S.bannerKind = "danger"; }
  }
}

/* ================= 集計の呼び出し ================= */
let cache = {key: null, forms: null};
let version = 0;                          // マスタ・データが変わるたびに増やす
const touch = () => { version++; };
function forms(date = S.date) {
  const key = `${date}#${version}`;
  if (cache.key !== key) cache = {key, forms: Calc.compute(S.data[date], M)};
  return cache.forms;
}
const orderId = (date, f, s) => `${date}|${f.key}|${s}`;
const rowsOf = (f, date = S.date) => Calc.rows(f, M, s => S.orders[orderId(date, f, s)] || 0);
const cName = c => (M.centers.get(c) || {}).name || (S.data[S.date]?.centerNames[c] ?? c);
const bName = b => M.bumon[b] ? `${b} ${M.bumon[b]}` : `${b}（部門名未設定）`;
const datesDesc = () => Object.keys(S.data).sort().reverse();

/* ================= 要対応（印刷を止めているもの） ================= */
function issues() {
  const ds = S.data[S.date], out = [];
  const used = new Set();
  if (ds) for (const l of ds.lines) if (l[5] > 0) used.add(l[4]);
  for (const p of M.products.values()) if (p.mainte || (used.has(p.code) && !Calc.usable(p)))
    out.push({k: "p", id: p.code, title: "受注単位・荷姿が未入力", detail: `${p.code}　${p.name}`});
  for (const code of used) if (!M.products.has(code))
    out.push({k: "pn", id: code, title: "商品マスタに未登録", detail: `${code}　${ds.productNames[code] || ""}`});
  if (ds) {
    const cs = new Map(), ss = new Set();
    for (const [c, s] of ds.lines) {
      if (!M.centers.has(c)) cs.set(c, (cs.get(c) || new Set()).add(s));
      else if (!M.stores.has(`${c}|${s}`)) ss.add(`${c}|${s}`);
    }
    cs.forEach((set, c) => out.push({k: "c", id: c, title: "未登録のセンター", detail: `${c}　${ds.centerNames[c]}（店舗 ${set.size}件も未登録）`}));
    ss.forEach(k => { const [c, s] = k.split("|"); out.push({k: "s", id: k, title: "未登録の店舗", detail: `${cName(c)}　${s}　${ds.storeNames[k]}`}); });
  }
  return out;
}
const issuesList = list => list.length
  ? list.slice(0, 30).map(i => `<div class="listrow"><div><b>${i.title}</b><br><small>${esc(i.detail)}</small></div>${btn("登録へ", `fix:${i.k}:${i.id}`, false, "", "sm")}</div>`).join("")
    + (list.length > 30 ? `<p class="fine">ほか ${list.length - 30}件。商品マスタの「要メンテのみ」で一覧を確認できます。</p>` : "")
  : '<p class="muted">印刷を止める警告はありません。</p>';

/* ================= 画面：メニュー ================= */
function home() {
  const fs = [...forms().values()], ok = fs.filter(f => !f.block.size).length, iss = issues(), dates = datesDesc();
  const setup = [
    ["商品マスタ", M.products.size ? `${fmt(M.products.size)}件` : "", "products", "商品マスタのExcelを一括取込"],
    ["センターマスタ", M.centers.size ? `${M.centers.size}件` : "", "centers", "センターを登録（Excelからも取込可）"],
    ["店舗マスタ", M.stores.size ? `${fmt(M.stores.size)}件` : "", "stores", "店舗マスタのExcelを一括取込"],
    ["部門名", Object.values(M.bumon).some(Boolean) ? "設定済み" : "", "settings", "部門名を設定"],
  ];
  const needSetup = setup.slice(0, 3).some(x => !x[1]);
  const setupCard = needSetup ? `<section class="card"><div class="row spread"><h2>はじめに：初期設定</h2>${tag("最初に1回だけ", "warn")}</div>
      <p class="muted" style="margin-bottom:6px">マスタを登録してから売上CSVを取り込みます。手順は README をご覧ください。</p>
      <div class="setup">${setup.map(([t, v, p, d]) => `<div class="listrow"><div><b><span class="${v ? "done" : "todo"}">${v ? "✓" : "●"}</span>${t}</b><small>${v ? `登録済み：${v}` : d}</small></div>${btn(v ? "開く" : "登録へ", "go:" + p, !v, "", "sm")}</div>`).join("")}</div></section>` : "";
  const steps = `<div class="steps">${[["import", "売上CSV取込", "基幹システムの出力をそのまま"], ["check", "確認・客注入力", "客注だけを入力"], ["print", "印刷", "選んでA4横でプレビュー"]].map(([p, t, d], i) =>
    `<button class="step" type="button" data-act="go:${p}"><strong>0${i + 1}</strong><span><b>${t}</b><small>${d}</small></span><span class="arrow" aria-hidden="true">↗</span></button>`).join("")}</div>`;
  const heroText = !S.date ? "基幹システムの売上CSVを取り込むと、センター・部門・便ごとの納品個数表を作ります。"
    : iss.length ? `印刷を止めている要対応が <b>${iss.length}件</b> あります。マスタを登録すると、その個数表を印刷できるようになります。`
    : "要対応はありません。確認・客注入力のあと、印刷に進めます。";
  return `<section class="hero"><div class="wrap"><div class="cap">OPERATIONS DESK / ${S.date ? dLabel(S.date) : "データなし"}</div>
      <h1 tabindex="-1">今日の止まりを、<br>一目で見つける。</h1><p>${heroText}</p>
      ${btn(S.date ? "売上CSV取込へ →" : "最初の売上CSVを取り込む →", "go:import", true)}</div></section>
    ${steps}${setupCard}
    ${stats([["印刷可能", ok, `枚 / 全${fs.length}枚`], ["要対応", iss.length, "件 / 登録待ち", iss.length > 0], ["保存中", dates.length, `納品日 / 最大${KEEP_DAYS}日分`]])}
    <div class="cols"><section class="card"><div class="row spread"><h2>要対応リスト</h2>${tag(iss.length + " 件", iss.length ? "warn" : "ok")}</div>${issuesList(iss)}</section>
    <section class="card"><h2>保存中の納品日</h2>${dates.length ? dates.map(d => `<div class="listrow"><div><b class="num">${dLabel(d)}</b><br><small>${esc(S.data[d].file)}・${fmt(S.data[d].rows)}行</small></div>${d === S.date ? tag("表示中", "ok") : btn("切り替える", "date:" + d, false, "", "sm")}</div>`).join("") : '<p class="muted">まだ取り込んでいません。</p>'}
      <h2 style="margin-top:16px">バックアップ</h2>
      <p>最終バックアップ：${S.meta.backedAt ? esc(S.meta.backedAt) : "まだ書き出していません"}</p>
      ${S.meta.dirty ? `<div class="row" style="margin-top:8px">${tag("マスタ変更後は未実施", "warn")}${btn("バックアップへ", "go:backup", false, "", "sm")}</div>` : ""}</section></div>`;
}

/* ================= 画面：売上CSV取込 ================= */
function importPage() {
  const li = S.lastImport, ds = li && S.data[li.date], iss = issues();
  let result = "";
  if (li && ds) {
    const cs = new Set(ds.lines.map(l => l[0])).size, ss = new Set(ds.lines.map(l => l[0] + "|" + l[1])).size;
    result = notice("取込が完了しました", `${dLabel(li.date)} のデータを取り込みました（${esc(li.file)}）。` +
        (li.replaced ? " 同じ納品日のデータを置き換えました（入力済みの客注は残しています）。" : "") +
        (li.added.length ? ` 商品マスタに ${li.added.length}件を自動追記しました（要メンテ）。` : "") +
        (li.removed.length ? ` 保持期間（${KEEP_DAYS}日分）を超えた ${li.removed.map(dLabel).join("、")} のデータを削除しました。` : "") +
        (ds.bad.length ? ` 数量が数値でない ${ds.bad.length}行（${ds.bad.slice(0, 10).join("、")}行目${ds.bad.length > 10 ? "…" : ""}）を集計から除外しました。` : ""), "", "ok")
      + stats([["納品日", `${+li.date.slice(4, 6)}/${+li.date.slice(6)}`, "取込対象"], ["明細行", fmt(ds.rows), "行"], ["センター / 店舗", `${cs} / ${ss}`, "件"], ["警告", iss.length, "件", iss.length > 0]], true)
      + `<section class="card"><h2>取込結果の確認</h2>${issuesList(iss)}</section>`
      + `<div class="row">${btn("確認・客注入力へ", "go:check", true)}${btn("印刷へ", "go:print")}</div>`;
  }
  return head("01 / INTAKE", "売上CSV取込", "1ファイルにつき1納品日。基幹システムから出力したCSVを、Excelで開かずにそのまま取り込みます。")
    + (S.pending ? notice("同じ納品日のデータがあります", `${dLabel(S.pending.ds.date)} のデータを「${esc(S.pending.file)}」で置き換えます。入力済みの客注は残ります。`, btn("置き換える", "apply", true) + btn("キャンセル", "cancel")) : "")
    + (S.error ? notice("取り込めませんでした", esc(S.error), "", "danger") : "")
    + `<section class="drop" id="drop"><div class="cap">⇩　LOCAL CSV / SHIFT-JIS</div><strong>CSVをここへドラッグ＆ドロップ</strong>
       <p class="muted">ファイルはこのPCの中だけで読み込みます。外部には送信しません。</p>
       ${fileBtn("ファイルを選ぶ", "csv", ".csv,text/csv", true)}</section>`
    + result;
}

async function readSalesFile(file) {
  S.error = null; S.pending = null; S.lastImport = null;
  try {
    if (!/\.csv$/i.test(file.name)) throw new Error(`「${file.name}」はCSVファイルではありません。基幹システムから出力した売上CSVを選んでください。`);
    const text = new TextDecoder("shift_jis").decode(await file.arrayBuffer());
    const ds = Importers.parseSales(text);
    const have = datesDesc();
    if (!S.data[ds.date] && have.length >= KEEP_DAYS && ds.date < have[KEEP_DAYS - 1])
      throw new Error(`納品日 ${dLabel(ds.date)} は、保存中の${KEEP_DAYS}日分（${have.map(dLabel).join("、")}）より古いため取り込めません。`);
    if (S.data[ds.date]) S.pending = {ds, file: file.name};
    else await applySales(ds, file.name);
  } catch (e) {
    if (e?.name === "ConflictError" || e?.name === "NotAllowedError") throw e;
    S.error = e.message || String(e);
  }
}

async function applySales(ds, fileName) {
  const replaced = !!S.data[ds.date];
  const added = [];
  for (const l of ds.lines) {
    const code = l[4];
    if (!M.products.has(code) && !added.includes(code)) {
      M.products.set(code, {code, name: ds.productNames[code] || "", kana: "", unit: null, ni: null, bin: null, mainte: true});
      added.push(code);
    }
  }
  S.data[ds.date] = {...ds, file: fileName, importedAt: stamp(new Date())};
  const keep = Object.keys(S.data).sort().reverse().slice(0, KEEP_DAYS);
  const removed = Object.keys(S.data).filter(k => !keep.includes(k));
  for (const k of removed) {
    delete S.data[k];
    for (const o of Object.keys(S.orders)) if (o.startsWith(k + "|")) delete S.orders[o];
  }
  touch();
  if (added.length) await saveMasters();
  await saveSales(ds.date);
  for (const k of removed) await dropDate(k);
  S.date = ds.date; S.sel.clear(); S.c = S.b = S.n = "";
  S.lastImport = {date: ds.date, file: fileName, added, removed, replaced};
}

/* ================= 画面：確認・客注入力 ================= */
function matrix(f) {
  const rows = rowsOf(f), groups = Calc.columns(rows.length), t = Calc.sum(rows);
  let html = "";
  for (let g = 0; g < groups; g++) {
    let body = "";
    for (let j = 0; j < 15; j++) {
      const r = rows[g * 15 + j];
      if (!r) { body += "<tr>" + "<td>&nbsp;</td>".repeat(7) + "</tr>"; continue; }
      body += `<tr><td>${esc(r.no)}</td><td title="${esc(r.name)}">${esc(r.name)}</td><td data-sum="${esc(r.s)}">${r.tot || ""}</td><td>${r.q[0] || ""}</td><td>${r.q[1] || ""}</td><td>${r.q[2] || ""}</td>
        <td><input type="text" inputmode="numeric" maxlength="5" aria-label="${esc(r.no)} ${esc(r.name)} の客注" data-order="${esc(r.s)}" value="${r.k || ""}"></td></tr>`;
    }
    html += `<table aria-label="店舗一覧 第${g + 1}列"><thead><tr>${["店番", "店舗名", "個口数計", "ダンボール", "自社ｺﾝﾃﾅ", "トート", "客注"].map(x => `<th scope="col">${x}</th>`).join("")}</tr></thead><tbody>${body}</tbody>
      ${g === groups - 1 ? `<tfoot><tr><td colspan="2">合計</td>${t.map((n, j) => `<td data-total="${j}">${n}</td>`).join("")}</tr></tfoot>` : ""}</table>`;
  }
  return `<div class="docgroups" style="--groups:${groups}">${html}</div>`;
}
function pickForm(fm) {
  const list = [...fm.values()];
  if (!list.length) return null;
  const cs = [...new Set(list.map(f => f.c))];
  if (!cs.includes(S.c)) S.c = cs[0];
  const bs = [...new Set(list.filter(f => f.c === S.c).map(f => f.b))];
  if (!bs.includes(S.b)) S.b = bs[0];
  const ns = list.filter(f => f.c === S.c && f.b === S.b).map(f => f.n);
  if (!ns.includes(S.n)) S.n = ns[0];
  return {cs, bs, ns, f: fm.get(`${S.c}|${S.b}|${S.n}`)};
}
const totalsHtml = t => `<span>個口数計<b>${t[0]}</b></span><span>ダンボール<b>${t[1]}</b></span><span>自社コンテナ<b>${t[2]}</b></span><span>トート<b>${t[3]}</b></span><span>客注<b>${t[4]}</b></span>`;
const dateSelect = () => select("納品日", "date", datesDesc().map(d => [d, dLabel(d)]), S.date);
function checkPage() {
  const h = head("02 / REVIEW", "確認・客注入力", "個数表と同じ並び（1列15店舗・店舗コード順）で確認できます。入力できるのは客注欄だけです。");
  if (!S.date) return h + notice("データがありません", "先に売上CSVを取り込んでください。", btn("取込へ", "go:import", true));
  const pk = pickForm(forms());
  if (!pk) return h + `<section class="card filters">${dateSelect()}</section>` + notice("個数表がありません", "この納品日には、個数表に載せる数量がありません。");
  const {cs, bs, ns, f} = pk, rows = rowsOf(f), t = Calc.sum(rows), blk = [...f.block.values()];
  return h + `<section class="card filters">${dateSelect()}
      ${select("センター", "c", cs.map(c => [c, `${c} ${cName(c)}${M.centers.has(c) ? "" : "（未登録）"}`]), S.c)}
      ${select("部門", "b", bs.map(b => [b, bName(b)]), S.b)}${select("便", "n", ns.map(n => [n, n + "便"]), S.n)}
      <span style="flex:1"></span>${btn("この個数表をプレビュー", "one:" + f.key, false, blk.length ? "disabled" : "")}${btn("印刷一覧へ", "go:print", true)}</section>`
    + (blk.length ? notice("この個数表は印刷できません", esc(blk.slice(0, 8).join(" ／ ") + (blk.length > 8 ? ` ほか${blk.length - 8}件` : "")), btn("原因を修正", "fixform:" + f.key)) : "")
    + (!M.bumon[f.b] ? notice("部門名が未設定です", `部門コード ${esc(f.b)} の部門名が空欄のため、個数表の「部門」欄が空白になります。`, btn("部門名を設定", "go:settings")) : "")
    + `<section class="card"><div class="row spread"><h2>${esc(cName(f.c))}・部門${esc(bName(f.b))}・${esc(f.n)}便</h2>
        <div class="row">${tag(`通し枚数 ${f.no} / ${f.of}`)}${tag(rows.length + "店舗 / " + Calc.columns(rows.length) + "列")}</div></div>
      <div class="scroll">${rows.length ? matrix(f) : '<p class="muted">このセンターの店舗が店舗マスタに登録されていません。</p>'}</div>
      <div class="totals" id="tot">${totalsHtml(t)}</div>
      <p class="snack" id="autosave" aria-live="polite">客注は0以上の整数で入力します。入力すると個口数計と合計がすぐ変わり、自動で保存されます。</p></section>`;
}

/* ================= 画面：印刷一覧 ================= */
function printPage() {
  const h = head("03 / OUTPUT", "納品個数表の印刷", "印刷する個数表を選び、A4横のプレビューを確認してから印刷します。");
  if (!S.date) return h + notice("データがありません", "先に売上CSVを取り込んでください。", btn("取込へ", "go:import", true));
  const fs = [...forms().values()], cs = [...new Set(fs.map(f => f.c))];
  if (S.filter && !cs.includes(S.filter)) S.filter = "";
  const data = fs.filter(f => !S.filter || f.c === S.filter);
  for (const k of [...S.sel]) { const f = forms().get(k); if (!f || f.block.size) S.sel.delete(k); }
  const ng = fs.filter(f => f.block.size).length;
  const list = `<div class="scroll tall"><table><thead><tr><th>選択</th><th>センター</th><th>部門</th><th>便</th><th class="r">通し枚数</th><th class="r">ダンボール</th><th class="r">自社コンテナ</th><th class="r">トート</th><th class="r">客注</th><th class="r">個口数計</th><th>印刷状態</th><th></th></tr></thead><tbody>
    ${data.map(f => { const b = [...f.block.values()], t = Calc.sum(rowsOf(f)), v = x => b.length ? "" : x;
      return `<tr class="${b.length ? "need" : ""}"><td><input type="checkbox" data-select="${esc(f.key)}" ${b.length ? "disabled" : ""} ${S.sel.has(f.key) ? "checked" : ""} aria-label="${esc(cName(f.c))} 部門${esc(f.b)} ${esc(f.n)}便を選択"></td>
        <td>${esc(f.c)} ${esc(cName(f.c))}</td><td>${esc(bName(f.b))}</td><td>${esc(f.n)}便</td><td class="r num">${f.no} / ${f.of}</td>
        <td class="r num">${v(t[1])}</td><td class="r num">${v(t[2])}</td><td class="r num">${v(t[3])}</td><td class="r num">${v(t[4] || "")}</td><td class="r num"><b>${v(t[0])}</b></td>
        <td>${b.length ? tag("印刷不可：" + esc(b[0]) + (b.length > 1 ? ` ほか${b.length - 1}件` : ""), "warn") : tag("印刷可", "ok")}</td>
        <td>${b.length ? btn("対応へ", "fixform:" + f.key, false, "", "sm") : btn("プレビュー", "one:" + f.key, false, "", "sm")}</td></tr>`; }).join("")}</tbody></table></div>`;
  return h + `<section class="card filters">${dateSelect()}
      ${select("センター", "filter", [["", "すべて"], ...cs.map(c => [c, `${c} ${cName(c)}`])], S.filter)}</section>
    ${stats([["選択中", S.sel.size, "枚"], ["印刷可", fs.length - ng, `枚 / 全${fs.length}枚`], ["印刷不可", ng, "枚（マスタ登録待ち）", ng > 0]])}
    <section class="card"><div class="row spread" style="margin-bottom:10px"><h2>個数表一覧</h2><div class="row">${btn("表示中の印刷可能分を選択", "all")}${btn("すべて解除", "none")}${btn(`選択した ${S.sel.size}枚をプレビュー`, "batch", true, S.sel.size ? "" : "disabled")}</div></div>
    ${fs.length ? list : '<p class="muted">この納品日には、個数表に載せる数量がありません。</p>'}
    <p class="fine">通し枚数は、同じ納品日・同じセンターの中での「何枚目／全何枚」です（部門 → 便 の順）。印刷しない個数表も枚数に含めます。</p></section>`;
}

/* ================= 画面：印刷プレビュー ================= */
function sheetFor(f) {
  const cen = M.centers.get(f.c);
  return Sheet.html(f, rowsOf(f), {date: S.date, center: cen, bumonName: M.bumon[f.b] || "", company: M.company, customer: M.customer});
}
function preview() {
  const fm = forms(), list = S.preview.map(k => fm.get(k)).filter(f => f && !f.block.size);
  return `<section class="noprint">${head("PRINT PROOF", "印刷プレビュー", `${list.length}枚。印刷画面では「用紙サイズ: A4」「レイアウト: 横」「余白: なし」を選んでください（「ヘッダーとフッター」はオフ）。`)}
      <div class="row" style="margin-bottom:16px">${btn("印刷一覧へ戻る", "go:print")}${btn(`${list.length}枚を印刷`, "printNow", true, list.length ? "" : "disabled")}</div></section>
    <div class="pages">${list.map(sheetFor).join("")}</div>`;
}

/* ================= マスタのExcel一括取込（共通） ================= */
async function readMasterExcel(kind, file) {
  S.xl = null; S.msg = ""; S.msgKind = "";
  try {
    if (!/\.xlsx$/i.test(file.name)) throw new Error(`「${file.name}」は .xlsx 形式のExcelファイルではありません。`);
    const sheets = await XLSX.read(await file.arrayBuffer());
    const res = {products: Importers.parseProducts, stores: Importers.parseStores, centers: Importers.parseCenters}[kind](sheets);
    if (!res.items.size) throw new Error("取り込めるデータの行がありませんでした。");
    const cur = {products: M.products, stores: M.stores, centers: M.centers}[kind];
    let add = 0, upd = 0;
    for (const k of res.items.keys()) cur.has(k) ? upd++ : add++;
    S.xl = {kind, file: file.name, res, add, upd};
  } catch (e) { S.msg = e.message || String(e); S.msgKind = "todo"; }
}
function xlNotice(kind) {
  if (!S.xl || S.xl.kind !== kind) return "";
  const {res, add, upd, file} = S.xl, notes = [];
  if (res.skipped7?.length) notes.push(`7桁のコード ${res.skipped7.length}件を読み飛ばします（先頭の0が消えた重複のため）`);
  if (res.dup.length) notes.push(`同じコードが ${res.dup.length}件 重複しているため、先に出てくる行を使います`);
  if (res.invalid.length) notes.push(`コードなどが正しくない ${res.invalid.length}行を読み飛ばします（${res.invalid.slice(0, 5).join("、")}${res.invalid.length > 5 ? "…" : ""}）`);
  if (res.mainte) notes.push(`受注単位・荷姿が空欄の ${res.mainte}件は「要メンテ」になります`);
  if (kind === "stores") { const nc = new Set([...res.items.values()].map(s => s.c).filter(c => !M.centers.has(c))); if (nc.size) notes.push(`センターマスタに未登録のセンター（${[...nc].join("、")}）の店舗が含まれます`); }
  return notice(`「${esc(file)}」を取り込みますか？`, `新規 ${fmt(add)}件・更新 ${fmt(upd)}件。ファイルにない既存のデータはそのまま残します。${notes.length ? "<br>・" + notes.map(esc).join("<br>・") : ""}`,
    btn("取り込む", "xlApply", true) + btn("キャンセル", "xlCancel"));
}
async function applyMasterExcel() {
  const {kind, res, add, upd} = S.xl;
  for (const v of res.items.values()) {
    if (kind === "products") M.products.set(v.code, v);
    else if (kind === "stores") M.stores.set(`${v.c}|${v.s}`, v);
    else M.centers.set(v.code, v);
  }
  touch();
  await saveMasters();
  S.xl = null; S.msg = `取り込みました（新規 ${fmt(add)}件・更新 ${fmt(upd)}件）。`; S.msgKind = "done";
  S.pickP = S.pickS = S.pickC = null;
}

/* ================= 画面：商品マスタ ================= */
function productsPage() {
  const q = S.pq.trim().toLowerCase(), all = [...M.products.values()];
  const mainte = p => !Calc.usable(p);
  const hit = all.filter(p => (!S.pm || mainte(p)) && (!q || (p.code + " " + p.name + " " + p.kana).toLowerCase().includes(q)))
                 .sort((a, b) => (mainte(b) - mainte(a)) || codeCmp(a.code, b.code));
  const nm = all.filter(mainte).length;
  const isNew = S.pickP === "__new__";
  if (!isNew && !M.products.has(S.pickP)) S.pickP = hit[0]?.code ?? null;
  const p = isNew ? {code: S.newCode || "", name: S.newName || "", kana: "", unit: null, ni: null, bin: null, mainte: false} : M.products.get(S.pickP);
  const shown = hit.slice(0, S.plimit);
  return head("MASTER / PRODUCTS", "商品マスタ", "受注単位と荷姿が入っていない商品（要メンテ）があると、その商品を含む個数表は印刷できません。")
    + xlNotice("products")
    + `<section class="card filters"><label class="field wide">検索<input class="search" id="pq" value="${esc(S.pq)}" placeholder="コード・商品名・カナ" autocomplete="off"></label>
       <label class="check"><input type="checkbox" id="pm" ${S.pm ? "checked" : ""}> 要メンテのみ（${nm}件）</label><span style="flex:1"></span>
       ${btn("新規登録", "newP")}${fileBtn("Excelから一括取込", "xl_products", ".xlsx")}</section>
    <div class="split"><section class="card"><div class="row spread"><h2>商品一覧</h2><small>${fmt(hit.length)}件 / 全${fmt(all.length)}件</small></div>
      <div class="scroll tall"><table><thead><tr><th>相手・商品コード</th><th>相手・商品名</th><th class="r">受注単位</th><th>荷姿</th><th>便</th><th>状態</th></tr></thead><tbody>
      ${shown.map(x => `<tr class="pick ${mainte(x) ? "need" : ""} ${x.code === S.pickP ? "sel" : ""}" data-act="pickP:${esc(x.code)}" tabindex="0"><td class="num">${esc(x.code)}</td><td>${esc(x.name)}</td><td class="r num">${x.unit ?? ""}</td><td>${x.ni ? NI[x.ni][1] : ""}</td><td>${x.bin ? x.bin + "便" : ""}</td><td>${mainte(x) ? tag("要メンテ", "warn") : ""}</td></tr>`).join("")}
      </tbody></table></div>${hit.length > shown.length ? `<div class="more">${btn(`さらに表示（残り ${fmt(hit.length - shown.length)}件）`, "moreP", false, "", "sm")}</div>` : ""}
      <p class="fine">一括取込では、現在の商品マスタExcel（1行目が凡例、2行目が見出し）をそのまま読み込みます。7桁のコード（先頭の0が消えた重複）は読み飛ばします。</p></section>
    <section class="card">${p ? `<h2>${isNew ? "商品の新規登録" : mainte(p) ? "要メンテ商品の登録" : "商品の修正"}</h2><form id="fp" class="vstack" novalidate>
      ${textField("相手・商品コード（8〜13桁）", "f_code", p.code, isNew ? 'inputmode="numeric" maxlength="13"' : "readonly", isNew)}${textField("相手・商品名", "f_name", p.name, "", true)}${textField("相手・商品名（カナ）", "f_kana", p.kana)}
      ${textField("受注単位", "f_unit", p.unit ?? "", 'inputmode="decimal" placeholder="例: 1、10、0.5"', true)}
      ${select("荷姿", "f_ni", NI, p.ni ?? "", true)}${select("便", "f_bin", [["", "空欄（CSVの便Noを使う）"], [1, "1便"], [2, "2便"]], p.bin ?? "")}
      <div class="row"><button class="btn primary" type="submit">${isNew ? "登録する" : "保存する"}</button>${isNew ? btn("キャンセル", "pickP:") : btn("削除", "delP", false, "", "danger-btn")}</div>
      ${msgLine()}</form>` : `<p class="muted">商品がありません。「Excelから一括取込」で商品マスタを読み込んでください。</p>${msgLine()}`}</section></div>`;
}

/* ================= 画面：店舗マスタ ================= */
function storesPage() {
  const ds = S.data[S.date];
  const cs = [...new Set([...M.centers.keys(), ...[...M.stores.values()].map(s => s.c), ...(ds ? ds.lines.map(l => l[0]) : [])])].sort(codeCmp);
  if (!cs.includes(S.sc)) S.sc = cs[0] || "";
  const reg = [...M.stores.values()].filter(s => s.c === S.sc);
  const unreg = ds ? [...new Set(ds.lines.filter(l => l[0] === S.sc && !M.stores.has(`${l[0]}|${l[1]}`)).map(l => l[1]))] : [];
  const list = [...reg.map(s => ({...s, reg: true})), ...unreg.map(s => ({c: S.sc, s, no: s.slice(-3), name: ds.storeNames[`${S.sc}|${s}`] || "", active: true, reg: false}))].sort((a, b) => codeCmp(a.s, b.s));
  const isNew = S.pickS === "__new__";
  if (!isNew && !list.find(x => x.s === S.pickS)) S.pickS = (list.find(x => !x.reg) || list[0] || {}).s ?? null;
  const sel = isNew ? {c: S.sc, s: "", no: "", name: "", active: true, reg: false, isNew: true} : list.find(x => x.s === S.pickS);
  let pos = 0;
  return head("MASTER / STORES", "店舗マスタ", "個数表には店舗コードの昇順で印字します。CSVの店舗名は2文字に切り詰められているため、正式な店舗名で登録してください。")
    + xlNotice("stores")
    + `<section class="card filters">${cs.length ? select("センター", "sc", cs.map(c => [c, `${c} ${cName(c)}${M.centers.has(c) ? "" : "（未登録）"}`]), S.sc) : '<p class="muted">センターがありません。</p>'}<span style="flex:1"></span>${cs.length ? btn("新規登録", "newS") : ""}${fileBtn("Excelから一括取込", "xl_stores", ".xlsx")}</section>
    ${cs.length ? `<div class="split"><section class="card"><div class="row spread"><h2>${esc(cName(S.sc))} の店舗</h2><small>登録 ${reg.length}件${unreg.length ? ` / 未登録 ${unreg.length}件` : ""}</small></div>
      <div class="scroll tall"><table><thead><tr><th>店舗コード</th><th>店番</th><th>店舗名（印字用）</th><th>有効</th><th>印字位置</th><th>状態</th></tr></thead><tbody>
      ${list.map(x => { const where = x.reg && x.active ? `${Math.floor(pos / 15) + 1}列目 ${pos % 15 + 1}行目` : ""; if (x.reg && x.active) pos++;
        return `<tr class="pick ${x.reg ? "" : "need"} ${x.s === S.pickS ? "sel" : ""}" data-act="pickS:${esc(x.s)}" tabindex="0"><td class="num">${esc(x.s)}</td><td class="num">${esc(x.no)}</td><td>${esc(x.name)}</td><td>${x.active ? "有効" : "無効"}</td><td>${where}</td><td>${x.reg ? "" : tag("未登録（CSVから検出）", "warn")}</td></tr>`; }).join("")}
      </tbody></table></div>${pos > 45 ? `<p class="fine">有効な店舗が ${pos}件あるため、個数表は ${Calc.columns(pos)}列になります（文字を縮小して1枚に収めます）。</p>` : ""}</section>
    <section class="card">${sel ? `<h2>${sel.isNew ? "店舗の新規登録" : sel.reg ? "店舗の修正" : "店舗の登録"}</h2><form id="fs" class="vstack" novalidate>
      ${textField("センター", "s_c", `${S.sc} ${cName(S.sc)}`, "readonly")}${textField("店舗コード（4桁）", "s_code", sel.s, sel.isNew ? 'inputmode="numeric" maxlength="4"' : "readonly", sel.isNew)}
      ${textField("店番（印字用・3桁）", "s_no", sel.no, 'inputmode="numeric" maxlength="3"', true)}${textField("店舗名（印字用）", "s_name", sel.name, "", true)}
      ${select("有効区分", "s_on", [[1, "有効（印字する）"], [0, "無効（印字しない）"]], sel.active ? 1 : 0)}
      <div class="row"><button class="btn primary" type="submit">${sel.reg ? "保存する" : "登録する"}</button>${sel.isNew ? btn("キャンセル", "pickS:") : sel.reg ? btn("削除", "delS", false, "", "danger-btn") : ""}</div>
      ${msgLine()}</form>` : `<p class="muted">このセンターの店舗はまだありません。「新規登録」か「Excelから一括取込」で登録してください。</p>${msgLine()}`}</section></div>` : msgLine()}`;
}

/* ================= 画面：センターマスタ ================= */
function centersPage() {
  const ds = S.data[S.date];
  const unreg = ds ? [...new Set(ds.lines.map(l => l[0]).filter(c => !M.centers.has(c)))] : [];
  const list = [...[...M.centers.values()].map(c => ({...c, reg: true})), ...unreg.map(c => { const nm = ds.centerNames[c] || "";
    return {code: c, name: nm, short: Importers.defaultShort(nm), tel: "", fax: "", active: true, reg: false}; })].sort((a, b) => codeCmp(a.code, b.code));
  const isNew = S.pickC === "__new__";
  if (!isNew && !list.find(x => x.code === S.pickC)) S.pickC = (list.find(x => !x.reg) || list[0] || {}).code ?? null;
  const sel = isNew ? {code: "", name: "", short: "", tel: "", fax: "", active: true, reg: false, isNew: true} : list.find(x => x.code === S.pickC);
  const cnt = c => { let n = 0; for (const s of M.stores.values()) if (s.c === c) n++; return n; };
  return head("MASTER / CENTERS", "センターマスタ", "新しいセンターは、ここと店舗マスタに登録するだけで個数表を作れます。")
    + xlNotice("centers")
    + `<section class="card filters"><span style="flex:1"></span>${btn("新規登録", "newC")}${fileBtn("Excelから一括取込", "xl_centers", ".xlsx")}</section>
    <div class="split"><section class="card"><h2>センター一覧</h2><div class="scroll"><table><thead><tr><th>コード</th><th>センター名（右下に印字）</th><th>略称（右上）</th><th>TEL</th><th>FAX</th><th class="r">店舗数</th><th>状態</th></tr></thead><tbody>
      ${list.map(x => `<tr class="pick ${x.reg ? "" : "need"} ${x.code === S.pickC ? "sel" : ""}" data-act="pickC:${esc(x.code)}" tabindex="0"><td class="num">${esc(x.code)}</td><td>${esc(x.name)}</td><td>${esc(x.short)}</td><td>${esc(x.tel)}</td><td>${esc(x.fax)}</td><td class="r num">${cnt(x.code)}</td><td>${x.reg ? tag(x.active ? "有効" : "無効", x.active ? "ok" : "") : tag("未登録（CSVから検出）", "warn")}</td></tr>`).join("") || '<tr><td colspan="7" class="muted">センターがありません。</td></tr>'}
      </tbody></table></div></section>
    <section class="card">${sel ? `<h2>${sel.isNew ? "センターの新規登録" : sel.reg ? "センターの修正" : "センターの登録"}</h2><form id="fc" class="vstack" novalidate>
      ${textField("センターコード（4桁）", "c_code", sel.code, sel.isNew ? 'inputmode="numeric" maxlength="4"' : "readonly", sel.isNew)}${textField("センター名", "c_name", sel.name, "", true)}${textField("センター略称", "c_short", sel.short, 'placeholder="空欄ならセンター名から作ります"', true)}
      <div class="row" style="flex-wrap:nowrap">${textField("TEL", "c_tel", sel.tel)}${textField("FAX", "c_fax", sel.fax)}</div>
      ${select("有効区分", "c_on", [[1, "有効"], [0, "無効（印刷しない）"]], sel.active ? 1 : 0)}
      <div class="row"><button class="btn primary" type="submit">${sel.reg ? "保存する" : "登録する"}</button>${sel.isNew ? btn("キャンセル", "pickC:") : sel.reg ? btn("削除", "delC", false, "", "danger-btn") : ""}${sel.reg && !cnt(sel.code) ? btn("続けて店舗を登録", "storesOf:" + sel.code) : ""}</div>
      ${msgLine()}</form>` : `<p class="muted">「新規登録」から登録してください。</p>${msgLine()}`}</section></div>`;
}

/* ================= 画面：部門マスタ・自社情報 ================= */
function settingsPage() {
  const c = M.company, codes = Object.keys(M.bumon).sort(codeCmp);
  return head("PREFERENCES", "部門マスタ・自社情報", "個数表のヘッダ・フッタに印字する項目です。")
    + `<form id="fset" class="cols eq" novalidate><section class="card vstack"><h2>部門マスタ</h2><p class="muted">部門コードは CSV の「EDI商品分類（大）」です。部門名は個数表の「部門」欄に印字します。</p>
      ${codes.map(b => textField("部門コード " + esc(b), "bm" + b, M.bumon[b], 'placeholder="未設定"')).join("")}
      <div class="inline-form">${textField("部門コードを追加", "bm_new", "", 'maxlength="4" style="width:100px"')}${btn("追加", "addBumon", false, "", "sm")}</div></section>
      <section class="card vstack"><h2>自社情報</h2>${textField("取引先コード（6桁）", "co_code", c.code, 'maxlength="6" inputmode="numeric"', true)}${textField("お取引先名", "co_name", c.name, "", true)}
      <div class="row" style="flex-wrap:nowrap">${textField("TEL", "co_tel", c.tel)}${textField("FAX", "co_fax", c.fax)}</div>
      <div class="row" style="flex-wrap:nowrap">${textField("ご担当者", "co_person", c.person)}${textField("緊急連絡先", "co_urgent", c.urgent)}</div>
      <h2 style="margin-top:8px">得意先</h2>${textField("得意先名（右下のセンター名の前に印字）", "cu_name", M.customer)}
      <div><button class="btn primary" type="submit">保存する</button></div>${msgLine()}</section></form>`;
}

/* ================= 画面：バックアップ ================= */
function backupPage() {
  return head("LOCAL MAINTENANCE", "バックアップ", "マスタ（商品・店舗・センター・部門）と自社情報を、1つのファイルに書き出します。売上データと客注は含めません。")
    + (S.meta.dirty ? notice("バックアップを書き出してください", "前回の書き出しのあとに、マスタまたは設定が変更されています。データフォルダを誤って消したときに戻せるよう、書き出してください。") : "")
    + `<div class="cols eq"><section class="card"><h2>書き出し</h2><p>最終バックアップ：${S.meta.backedAt ? esc(S.meta.backedAt) : "まだ書き出していません"}</p>
        <p class="fine">保存先を選ぶ画面が開きます。社内の決められた場所（PCの外のドライブなど）に保存してください。</p>
        <div style="margin-top:10px">${btn("バックアップを書き出す", "export", true)}</div></section>
      <section class="card"><h2>読み込み（元に戻す）</h2><p>書き出したファイルを読み込み、マスタと自社情報を置き換えます。</p><p class="fine">読み込む前に確認メッセージを表示します。売上データと客注はそのまま残ります。</p>
      <div style="margin-top:10px">${fileBtn("ファイルを選んで読み込む", "restore", ".json,application/json")}</div>${msgLine()}</section></div>
    <section class="card"><h2>データフォルダ</h2><p>すべてのデータ（マスタ・売上データ・客注・設定）を、共有のデータフォルダ「<b>${esc(Store.name())}</b>」に保存しています。
      全員が同じフォルダを使います。</p><p class="fine">フォルダを移したときや、別のフォルダに切り替えるときだけ使います。</p>
      <div style="margin-top:10px">${btn("データフォルダを変更", "changeFolder")}</div></section>`;
}

/* ================= データフォルダの準備 ================= */
const FOLDER_HINT = "C:\\Users\\Public\\Documents\\納品個数表データ";
function gatePage() {
  const msg = S.gateMsg ? notice("ご確認ください", esc(S.gateMsg), "", "danger") : "";
  if (S.gate === "loading") return `<div class="fatal"><p class="muted">読み込んでいます…</p></div>`;
  if (S.gate === "unsupported") return `<div class="fatal">${head("SETUP", "この画面を使えません")}${notice("Microsoft Edge で開いてください", "このブラウザは、データフォルダへの保存に対応していません。Microsoft Edge（最新版）で開いてください。", "", "danger")}</div>`;
  if (S.gate === "needperm") return `<div class="fatal">${head("DATA FOLDER", "データフォルダを開きます")}${msg}
    <section class="card"><p>データフォルダ「<b>${esc(Store.name())}</b>」を開きます。下のボタンを押し、Edge の「このサイトにファイルの編集を許可しますか？」で<b>「許可する」</b>を選んでください。</p>
    <p class="fine">セキュリティのため、Edge を開き直すたびに1回だけ確認されます。</p>
    <div class="row" style="margin-top:12px">${btn("データフォルダを開く", "grantFolder", true)}${btn("別のフォルダを選ぶ", "pickFolder")}</div></section></div>`;
  return `<div class="fatal">${head("FIRST SETUP", "データフォルダを選んでください")}${msg}
    <section class="card"><p>このシステムのデータ（マスタ・売上データ・客注・設定）は、<b>PCの共有フォルダ</b>に保存し、全員（すべてのWindowsユーザー）で同じデータを使います。</p>
    <ol style="line-height:1.9;margin:10px 0 0 1.2em;padding:0">
      <li>下のボタンを押し、データフォルダ <b class="num">${esc(FOLDER_HINT)}</b> を選んで<b>「フォルダーの選択」</b><br>
        <small>（「パブリックのドキュメント」の中。セットアップ.bat で作成済みです。ない場合はエクスプローラーで作ってください）</small></li>
      <li>「このサイトにファイルの編集を許可しますか？」で<b>「許可する」</b></li>
    </ol>
    <p class="fine">2人目以降の人は、1人目が作ったフォルダを選ぶだけで、同じデータを使えます。外部には通信しません。</p>
    <div class="row" style="margin-top:12px">${btn("データフォルダを選ぶ", "pickFolder", true)}</div></section></div>`;
}
/** フォルダを選んで使い始める。change = 使用中に別のフォルダへ切り替える */
async function pickFolder(change = false) {
  S.gateMsg = "";
  let h;
  try { h = await Store.choose(); }
  catch (e) { if (e.name !== "AbortError") S.gateMsg = e.message; return; }
  const info = await Store.inspect(h);
  if (!info.hasMasters && info.ours) { S.gateMsg = `フォルダ「${h.name}」には、このシステムのファイルが一部しかありません（masters.json がありません）。正しいフォルダを選んでください。`; return; }
  if (!info.hasMasters && info.other && !confirm(`フォルダ「${h.name}」には、ほかのファイルが ${info.other}件 入っています。\nこのフォルダをデータフォルダにしますか？（専用の空のフォルダをおすすめします）`)) return;
  if (info.hasMasters) {
    if (change && !confirm(`フォルダ「${h.name}」にはデータがあります。このフォルダのデータに切り替えますか？`)) return;
    await Store.use(h);
    try { await loadAll(); }
    catch (e) { S.gateMsg = e.message || String(e); if (!change) S.gate = "nofolder"; else S.banner = S.gateMsg; return; }
  } else {
    // 新しいフォルダ：今のデータ（切り替え時）か、v1.0 でブラウザ内に保存したデータを移す
    let src = null;
    if (change) src = "current";
    else {
      const legacy = await DB.loadLegacy();
      if (legacy && confirm(`このWindowsユーザーのEdgeに、以前のデータ（商品 ${legacy.products.length}件・店舗 ${legacy.stores.length}件・センター ${legacy.centers.length}件・売上 ${legacy.sales.length}日分）があります。\nデータフォルダに移しますか？`)) {
        src = "legacy";
        setMasters({products: legacy.products, stores: legacy.stores, centers: legacy.centers, ...Object.fromEntries(legacy.settings.map(x => [x.name, x.value]))});
        S.meta = legacy.settings.find(x => x.name === "meta")?.value || {backedAt: null, dirty: false};
        S.data = Object.fromEntries(legacy.sales.map(ds => [ds.date, ds]));
        S.orders = Object.fromEntries(legacy.orders.map(o => [o.id, o.qty]));
      }
    }
    if (!src) { setMasters(null); S.meta = {backedAt: null, dirty: false}; S.data = {}; S.orders = {}; }
    await Store.use(h);
    await saveEverything();
    if (src) S.banner = `データをフォルダ「${h.name}」に移しました。`;
  }
  S.date = datesDesc()[0] || null;
  S.gate = null; S.page = "home"; S.sel.clear(); touch();
}
async function grantFolder() {
  S.gateMsg = "";
  if (!(await Store.grant())) { S.gateMsg = "許可されませんでした。もう一度「データフォルダを開く」を押し、「許可する」を選んでください。"; return; }
  try { await loadAll(); }
  catch (e) { S.gateMsg = `データフォルダを読み込めませんでした（${e.message || e}）。フォルダが移動・削除されていないか確認し、「別のフォルダを選ぶ」から選び直してください。`; return; }
  S.gate = null;
}
/** ほかの人の変更を取り込む（画面に戻ってきたとき） */
let refreshing = false;
async function refreshIfChanged() {
  if (S.gate || S.busy || refreshing) return;
  refreshing = true;
  try {
    if (await Store.changed()) { await loadAll(); S.banner = "ほかの人が変更したデータを読み込みました。"; S.bannerKind = ""; render(); }
  } catch (e) {
    if (e?.name === "NotAllowedError") { S.gate = "needperm"; render(); }
  } finally { refreshing = false; }
}
window.addEventListener("focus", refreshIfChanged);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshIfChanged(); });

/* ================= 描画 ================= */
const routes = [["home", "メニュー", "毎日の作業"], ["import", "売上CSV取込"], ["check", "確認・客注入力"], ["print", "印刷"], ["products", "商品マスタ", "マスタ"], ["stores", "店舗マスタ"], ["centers", "センターマスタ"], ["settings", "部門・自社情報"], ["backup", "バックアップ", "その他"]];
const PAGES = {home, import: importPage, check: checkPage, print: printPage, preview, products: productsPage, stores: storesPage, centers: centersPage, settings: settingsPage, backup: backupPage};
function render(focus = false) {
  $(".menu-note").innerHTML = S.gate ? "" : `データフォルダ：<b>${esc(Store.name())}</b><br>マスタを変更したらバックアップを書き出してください。`;
  if (S.gate) { nav.innerHTML = ""; main.innerHTML = gatePage(); main.querySelector("h1")?.focus(); return; }
  const iss = issues(), cnt = {products: iss.filter(i => i.k === "p" || i.k === "pn").length, stores: iss.filter(i => i.k === "s").length, centers: iss.filter(i => i.k === "c").length, backup: S.meta.dirty ? "!" : 0};
  nav.innerHTML = routes.map(([p, t, g], i) => `${g ? `<div class="grp">${g}</div>` : ""}<button type="button" data-act="go:${p}" ${S.page === p || (p === "print" && S.page === "preview") ? 'aria-current="page"' : ""}><span class="ix">${String(i + 1).padStart(2, "0")}</span>${t}${cnt[p] ? `<span class="dot">${cnt[p]}</span>` : ""}</button>`).join("");
  const banner = S.banner ? `<div class="noprint">${notice(S.bannerKind === "danger" ? "保存できませんでした" : "お知らせ", esc(S.banner), btn("閉じる", "dismiss", false, "", "sm"), S.bannerKind)}</div>` : "";
  main.innerHTML = banner + PAGES[S.page]() + `<footer class="design-note noprint"><span>納品個数表作成システム ${APP_VERSION}</span><span>データフォルダ：${esc(Store.name())}</span></footer>`;
  if (focus) { main.querySelector("h1")?.focus(); window.scrollTo(0, 0); }
}
function go(p) { S.page = p; S.msg = ""; S.msgKind = ""; S.xl = null; S.banner = ""; render(true); }
function showFatal(text) {
  main.innerHTML = `<div class="fatal">${notice("この画面を使えません", esc(text), "", "danger")}</div>`;
}

/* ================= 操作 ================= */
const ACTIONS = {
  go,
  async pickFolder() { await pickFolder(false); },
  async changeFolder() { await pickFolder(true); },
  async grantFolder() { await grantFolder(); },
  date(d) { S.date = d; S.sel.clear(); S.lastImport = null; touch(); go("check"); },
  async apply() { const {ds, file} = S.pending; S.pending = null; await applySales(ds, file); },
  cancel() { S.pending = null; },
  fix(arg) {
    const [kind, ...rest] = arg.split(":"), id = rest.join(":");
    if (kind === "p") { S.pickP = id; S.pq = ""; S.pm = false; go("products"); }
    else if (kind === "pn") { S.pickP = "__new__"; S.newCode = id; S.newName = S.data[S.date]?.productNames[id] || ""; go("products"); }
    else if (kind === "s") { const [c, s] = id.split("|"); S.sc = c; S.pickS = s; go("stores"); }
    else { S.pickC = id; go("centers"); }
  },
  fixform(key) {
    const f = forms().get(key); if (!f) return;
    const first = [...f.block.keys()][0];
    if (first === "c") ACTIONS.fix("c:" + f.c);
    else if (first.startsWith("p:")) ACTIONS.fix((M.products.has(first.slice(2)) ? "p:" : "pn:") + first.slice(2));
    else ACTIONS.fix(`s:${f.c}|${first.slice(2)}`);
  },
  storesOf(c) { S.sc = c; S.pickS = null; go("stores"); },
  pickP(code) { S.pickP = code || null; S.msg = ""; },
  pickS(s) { S.pickS = s || null; S.msg = ""; },
  pickC(c) { S.pickC = c || null; S.msg = ""; },
  newP() { S.pickP = "__new__"; S.newCode = S.newName = ""; S.msg = ""; },
  newS() { S.pickS = "__new__"; S.msg = ""; },
  newC() { S.pickC = "__new__"; S.msg = ""; },
  moreP() { S.plimit += 500; },
  async delP() {
    const p = M.products.get(S.pickP); if (!p || !confirm(`商品「${p.code} ${p.name}」を削除します。よろしいですか？`)) return;
    M.products.delete(p.code); touch(); await saveMasters(); S.pickP = null; S.msg = "削除しました。"; S.msgKind = "done";
  },
  async delS() {
    const k = `${S.sc}|${S.pickS}`, s = M.stores.get(k); if (!s || !confirm(`店舗「${s.s} ${s.name}」を削除します。よろしいですか？\n（印字しないだけなら「無効」にしてください）`)) return;
    M.stores.delete(k); touch(); await saveMasters(); S.pickS = null; S.msg = "削除しました。"; S.msgKind = "done";
  },
  async delC() {
    const c = M.centers.get(S.pickC); if (!c) return;
    const n = [...M.stores.values()].filter(s => s.c === c.code).length;
    if (n) { alert(`このセンターには店舗が ${n}件 登録されています。先に店舗を削除するか、センターを「無効」にしてください。`); return; }
    if (!confirm(`センター「${c.code} ${c.name}」を削除します。よろしいですか？`)) return;
    M.centers.delete(c.code); touch(); await saveMasters(); S.pickC = null; S.msg = "削除しました。"; S.msgKind = "done";
  },
  addBumon() {
    const v = ($("#bm_new")?.value || "").trim();
    if (!/^\w{1,4}$/.test(v)) { S.msg = "部門コードは英数字4文字以内で入力してください。"; S.msgKind = "todo"; return; }
    if (!(v in M.bumon)) M.bumon[v] = "";
    S.msg = `部門コード ${v} を追加しました。部門名を入れて「保存する」を押してください。`; S.msgKind = "";
  },
  all() { for (const f of forms().values()) if (!f.block.size && (!S.filter || f.c === S.filter)) S.sel.add(f.key); },
  none() { S.sel.clear(); },
  one(key) { S.preview = [key]; go("preview"); },
  batch() { S.preview = [...forms().keys()].filter(x => S.sel.has(x)); go("preview"); },
  printNow() {
    const t = document.title; document.title = `納品個数表_${S.date}`;
    window.print(); document.title = t;
  },
  async xlApply() { await applyMasterExcel(); },
  xlCancel() { S.xl = null; },
  async export() {
    const data = {app: "nohin-kosuhyo", version: 1, exportedAt: new Date().toISOString(),
      products: [...M.products.values()], stores: [...M.stores.values()], centers: [...M.centers.values()], bumon: M.bumon, company: M.company, customer: M.customer};
    const blob = new Blob([JSON.stringify(data, null, 1)], {type: "application/json"});
    let saved = false;
    if (window.showSaveFilePicker) {                     // Edge：保存先を選ぶ画面を出す
      try {
        const h = await window.showSaveFilePicker({suggestedName: `納品個数表_バックアップ_${ymd(new Date())}.json`, types: [{description: "バックアップファイル", accept: {"application/json": [".json"]}}]});
        const w = await h.createWritable(); await w.write(blob); await w.close();
        saved = true;
      } catch (e) {
        if (e.name === "AbortError") { S.msg = "書き出しを取り消しました。"; S.msgKind = ""; return; }
      }
    }
    if (!saved) {                                        // 保存先を選べないときは「ダウンロード」フォルダへ
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `nohin-kosuhyo_backup_${ymd(new Date())}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    S.meta = {backedAt: stamp(new Date()), dirty: false};
    await saveMasters(false);
    S.msg = "書き出しました。"; S.msgKind = "done";
  },
};

document.addEventListener("click", async e => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled || S.busy) return;
  const a = el.dataset.act, k = a.indexOf(":"), cmd = k < 0 ? a : a.slice(0, k), arg = k < 0 ? "" : a.slice(k + 1);
  if (!ACTIONS[cmd]) return;
  if (cmd === "dismiss") { S.banner = ""; render(); return; }
  if (cmd === "go" || cmd === "one" || cmd === "batch" || cmd === "date" || cmd === "fix" || cmd === "fixform" || cmd === "storesOf") { ACTIONS[cmd](arg); return; }
  S.busy = true;
  await run(() => ACTIONS[cmd](arg));
  S.busy = false;
  if (cmd !== "printNow") render();
});
document.addEventListener("keydown", e => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("tr[data-act], label.btn")) { e.preventDefault(); e.target.click(); }
});

document.addEventListener("change", async e => {
  const t = e.target;
  if (t.matches("[data-select]")) { t.checked ? S.sel.add(t.dataset.select) : S.sel.delete(t.dataset.select); render(); main.querySelector(`[data-select="${CSS.escape(t.dataset.select)}"]`)?.focus(); return; }
  if (t.type === "file") {
    const file = t.files[0]; t.value = "";
    if (!file) return;
    S.busy = true;
    await run(async () => {
      if (t.id === "csv") await readSalesFile(file);
      else if (t.id.startsWith("xl_")) await readMasterExcel(t.id.slice(3), file);
      else if (t.id === "restore") await restore(file);
    });
    S.busy = false;
    render();
    return;
  }
  if (t.id === "date") { S.date = t.value; S.sel.clear(); touch(); }
  else if (["c", "b", "n", "filter", "sc"].includes(t.id)) { S[t.id] = t.value; if (t.id === "sc") { S.pickS = null; S.msg = ""; } }
  else if (t.id === "pm") { S.pm = t.checked; S.plimit = 200; }
  else return;
  render(); main.querySelector("#" + t.id)?.focus();
});

let orderTimer = null;
document.addEventListener("input", e => {
  const t = e.target;
  if (t.id === "pq") { S.pq = t.value; S.plimit = 200; const pos = t.selectionStart; render(); const n = $("#pq"); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (!t.matches("[data-order]")) return;
  const v = t.value.replace(/[０-９]/g, x => String.fromCharCode(x.charCodeAt(0) - 0xFEE0)).trim(), status = $("#autosave");
  if (!/^\d{0,5}$/.test(v)) { t.setAttribute("aria-invalid", "true"); status.textContent = "客注は0以上の整数で入力してください。"; return; }
  t.removeAttribute("aria-invalid");
  const f = forms().get(`${S.c}|${S.b}|${S.n}`); if (!f) return;
  const id = orderId(S.date, f, t.dataset.order), qty = Number(v);
  if (qty) S.orders[id] = qty; else delete S.orders[id];
  const rows = rowsOf(f), r = rows.find(x => x.s === t.dataset.order), tot = Calc.sum(rows);
  main.querySelector(`[data-sum="${CSS.escape(r.s)}"]`).textContent = r.tot || "";
  tot.forEach((n, j) => { main.querySelector(`[data-total="${j}"]`).textContent = n; });
  $("#tot").innerHTML = totalsHtml(tot);
  status.textContent = "保存中…";
  clearTimeout(orderTimer);
  orderTimer = setTimeout(async () => {
    const date = S.date;
    let saved = false;
    await run(async () => { await saveOrders(date); saved = true; });
    if (!saved) { render(); return; }
    if ($("#autosave")) $("#autosave").textContent = `${r.no} ${r.name} の客注を保存しました。`;
  }, 250);
});

document.addEventListener("submit", async e => {
  e.preventDefault();
  if (S.busy) return;
  S.busy = true;
  await run(() => submitForm(e.target));
  S.busy = false;
  render();
});
async function submitForm(f) {
  const get = id => (f.querySelector("#" + id)?.value || "").trim();
  const fail = m => { S.msg = m; S.msgKind = "todo"; };
  S.msgKind = "done";
  if (f.id === "fp") {
    const isNew = S.pickP === "__new__", code = get("f_code").replace(/[０-９]/g, x => String.fromCharCode(x.charCodeAt(0) - 0xFEE0));
    const unit = cleanNum(get("f_unit")), ni = Number(get("f_ni")), name = get("f_name");
    if (isNew && !/^\d{8,13}$/.test(code)) return fail("商品コードは8〜13桁の数字で入力してください。");
    if (isNew && M.products.has(code)) return fail(`商品コード ${code} はすでに登録されています。`);
    if (!name) return fail("商品名を入力してください。");
    if (!(unit > 0) || !decFrac(get("f_unit"))) return fail("受注単位は0より大きい数値で入力してください（例: 1、10、0.5）。");
    if (!ni) return fail("荷姿を選んでください。");
    const p = {code: isNew ? code : S.pickP, name, kana: get("f_kana"), unit, ni, bin: get("f_bin") ? Number(get("f_bin")) : null, mainte: false};
    M.products.set(p.code, p); S.pickP = p.code; touch();
    await saveMasters();
    S.msg = isNew ? "登録しました。" : "保存しました。集計と印刷状態を更新しました。";
  } else if (f.id === "fs") {
    const isNew = S.pickS === "__new__", s = isNew ? get("s_code") : S.pickS, no = get("s_no"), name = get("s_name");
    if (isNew && !/^\d{4}$/.test(s)) return fail("店舗コードは4桁の数字で入力してください。");
    if (isNew && M.stores.has(`${S.sc}|${s}`)) return fail(`店舗コード ${s} はこのセンターにすでに登録されています。`);
    if (!/^\d{3}$/.test(no)) return fail("店番は3桁の数字で入力してください（例: 051）。");
    if (!name) return fail("店舗名を入力してください。");
    const other = [...M.stores.values()].find(x => x.s === s && x.c !== S.sc);
    if (other && !confirm(`店舗コード ${s} は、センター ${other.c} にも登録されています。このまま登録しますか？`)) return;
    const st = {c: S.sc, s, no, name, active: get("s_on") === "1"};
    M.stores.set(`${st.c}|${st.s}`, st); S.pickS = s; touch();
    await saveMasters();
    S.msg = "保存しました。個数表の並びを更新しました。";
  } else if (f.id === "fc") {
    const isNew = S.pickC === "__new__", code = isNew ? get("c_code") : S.pickC, name = get("c_name");
    if (isNew && !/^\d{4}$/.test(code)) return fail("センターコードは4桁の数字で入力してください。");
    if (isNew && M.centers.has(code)) return fail(`センターコード ${code} はすでに登録されています。`);
    if (!name) return fail("センター名を入力してください。");
    const wasNew = !M.centers.has(code);
    const c = {code, name, short: get("c_short") || Importers.defaultShort(name), tel: get("c_tel"), fax: get("c_fax"), active: get("c_on") === "1"};
    M.centers.set(code, c); S.pickC = code; touch();
    await saveMasters();
    S.msg = wasNew ? "登録しました。続けて、このセンターの店舗を店舗マスタに登録してください。" : "保存しました。";
  } else if (f.id === "fset") {
    const code = get("co_code");
    if (!/^\d{6}$/.test(code)) return fail("取引先コードは6桁の数字で入力してください。");
    if (!get("co_name")) return fail("お取引先名を入力してください。");
    for (const b of Object.keys(M.bumon)) M.bumon[b] = get("bm" + b);
    M.company = {code, name: get("co_name"), tel: get("co_tel"), fax: get("co_fax"), person: get("co_person"), urgent: get("co_urgent")};
    M.customer = get("cu_name");
    touch();
    await saveMasters();
    S.msg = "保存しました。個数表のヘッダ・フッタに反映します。";
  }
}

async function restore(file) {
  S.msg = ""; S.msgKind = "todo";
  let j;
  try { j = JSON.parse(await file.text()); } catch { S.msg = "このファイルは読み込めませんでした（バックアップファイルではありません）。"; return; }
  if (j?.app !== "nohin-kosuhyo" || !Array.isArray(j.products) || !Array.isArray(j.stores) || !Array.isArray(j.centers)) {
    S.msg = "このファイルは、このシステムのバックアップファイルではありません。"; return;
  }
  if (!confirm(`現在のマスタと自社情報を、バックアップ（${j.exportedAt ? stamp(new Date(j.exportedAt)) : "日時不明"}・商品 ${j.products.length}件・店舗 ${j.stores.length}件・センター ${j.centers.length}件）の内容で置き換えます。よろしいですか？`)) { S.msg = ""; return; }
  setMasters(j);
  S.meta = {backedAt: S.meta.backedAt, dirty: false};
  await saveMasters(false);
  touch(); S.pickP = S.pickS = S.pickC = null;
  S.msg = "バックアップから元に戻しました。"; S.msgKind = "done";
}

for (const name of ["dragover", "dragleave", "drop"]) document.addEventListener(name, async e => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();                                 // 画面の外にドロップしてもファイルを開かない
  const z = e.target.closest?.("#drop");
  if (z) z.classList.toggle("drag", name === "dragover");
  if (name === "drop" && z && e.dataTransfer.files[0] && !S.busy) {
    S.busy = true;
    await run(() => readSalesFile(e.dataTransfer.files[0]));
    S.busy = false;
    render();
  }
});

/* ================= 起動 ================= */
(async () => {
  try {
    await DB.open();
    if (!Store.supported()) { S.gate = "unsupported"; render(); return; }
    S.gate = await Store.restore();
    if (S.gate === "ready") { await loadAll(); S.gate = null; }
  } catch (e) {
    console.error(e);
    S.gate = "nofolder";
    S.gateMsg = `データフォルダを開けませんでした（${e.message || e}）。フォルダが移動・削除されていないか確認し、もう一度選んでください。InPrivate ウィンドウでは使えません。`;
  }
  render();
})();
