/* 受入テスト（開発用）。ブラウザ（Chromium）で 納品個数表作成.html を開き、実際のファイルで操作する。
   データフォルダを選ぶ画面（OSのダイアログ）を操作するため、画面ありのブラウザを仮想ディスプレイで動かし、xdotool でキー操作する。
   使い方: xvfb-run -a -s "-screen 0 1920x1200x24" node app/test/e2e.js <商品マスタExcelのパス> [出力フォルダ]
   必要なもの: Node.js・Playwright・Xvfb・xdotool（開発PCのみ。利用者のPCには不要） */
"use strict";
const {chromium} = require("playwright");
const fs = require("fs"), path = require("path"), os = require("os");
const {execSync} = require("child_process");

const ROOT = path.resolve(__dirname, "../..");
const APP = "file://" + path.join(ROOT, "app", "納品個数表作成.html");
const TD = p => path.join(ROOT, "testdata", p);
const PRODUCT_XLSX = process.argv[2];
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), "e2e-"));
if (!PRODUCT_XLSX) { console.error("商品マスタExcelのパスを指定してください"); process.exit(2); }

let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? "  OK " : "  NG "} ${msg}`); if (!cond) failed++; };
const section = t => console.log(`\n■ ${t}`);

/** Shift-JIS の CSV を、1行目（見出し）とデータ行を変えて作る（異常系テスト用） */
function variantCsv(src, dst, edit) {
  const {execFileSync} = require("child_process");
  execFileSync("python3", ["-I", "-c", `
import sys
src,dst,mode=sys.argv[1:4]
t=open(src,encoding='cp932',newline='').read().split('\\r\\n')
h=t[0].split(',')
i=h.index('EDI商品コード（発注用）')
if mode=='exp':
    r=t[1].split(','); r[i]='4.90E+12'; t[1]=','.join(r)
elif mode=='nocol':
    h[i]='商品コード'; t[0]=','.join(h)
open(dst,'w',encoding='cp932',newline='').write('\\r\\n'.join(t))
`, src, dst, edit]);
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const key = (...k) => execSync(`xdotool key ${k.join(" ")}`);
const SHARED = fs.mkdtempSync(path.join(os.tmpdir(), "shared-"));      // 共有のデータフォルダ（C:\Users\Public\Documents\… の代わり）
const errors = [];

/** Windowsユーザー1人分（Edgeのプロファイル1つ）の画面 */
async function openUser(profileDir) {
  const ctx = await chromium.launchPersistentContext(profileDir, {headless: false, viewport: {width: 1440, height: 900}, acceptDownloads: true});
  const page = ctx.pages()[0] || await ctx.newPage();
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  page.on("dialog", d => d.accept());
  const u = {ctx, page,
    ev: (fn, arg) => page.evaluate(fn, arg),
    nav: t => page.click(`#nav >> text=${t}`),
    shot: n => page.screenshot({path: path.join(OUT, n + ".png"), fullPage: true}),
    // 日本語のファイル名をパスで渡すと選択されないことがあるため、中身とファイル名を渡す
    upload: (sel, file) => page.setInputFiles(sel, {name: path.basename(file), mimeType: "application/octet-stream", buffer: fs.readFileSync(file)}),
    // 保存ボタン（保存は非同期なので、結果のメッセージが出るまで待つ）
    submit: async () => { await page.evaluate(() => { S.msg = ""; S.banner = ""; }); await page.click("button[type=submit]"); await page.waitForFunction(() => S.msg !== "" || S.banner !== ""); },
    /** フォルダを選ぶダイアログでフォルダを選び、「許可する」 */
    pickFolder: async (dir, button = "データフォルダを選ぶ") => {
      await page.click(`button:has-text("${button}")`); await wait(1500);
      key("ctrl+l"); await wait(200);
      execSync(`xdotool type --delay 10 "${dir}/"`); await wait(200);
      key("Return"); await wait(700);
      key("alt+o"); await wait(1200);                    // 「開く」（フォルダーの選択）
      key("Tab", "Return"); await wait(1200);            // 「このサイトにファイルの編集を許可しますか？」→ 許可する
    },
    allow: async () => { await page.click('button:has-text("データフォルダを開く")'); await wait(1200); key("Tab", "Return"); await wait(1200); },
    ready: () => page.waitForFunction(() => S.gate === null, null, {timeout: 10000}),
  };
  return u;
}

(async () => {
  const profA = fs.mkdtempSync(path.join(os.tmpdir(), "userA-"));
  let A = await openUser(profA);
  let {page, ev, nav, shot, upload, submit} = A;
  await page.goto(APP);

  section("データフォルダ（1人目）");
  await page.waitForSelector("text=データフォルダを選んでください");
  ok(true, "初回はデータフォルダを選ぶ画面を表示");
  await shot("00_データフォルダを選ぶ");
  await A.pickFolder(SHARED);
  await A.ready();
  ok(fs.existsSync(path.join(SHARED, "masters.json")), "データフォルダに masters.json を作成");

  section("初期状態");
  ok(await page.locator("text=はじめに：初期設定").count() === 1, "マスタが空のとき初期設定の案内を表示");
  await shot("01_初期設定");

  section("マスタのExcel一括取込");
  await nav("商品マスタ");
  await upload("#xl_products", PRODUCT_XLSX);
  const pn = await page.locator(".notice").innerText();
  ok(/7桁のコード \d+件を読み飛ばします/.test(pn), "7桁コードの読み飛ばし件数を表示: " + (pn.match(/7桁のコード \d+件/) || [""])[0]);
  ok(/重複/.test(pn), "重複コードの件数を表示");
  await page.click("text=取り込む");
  const np = await ev(() => M.products.size);
  ok(np > 900, `商品マスタ ${np}件`);
  ok(await ev(() => [...M.products.keys()].every(k => /^\d{8,13}$/.test(k))), "全コードが8〜13桁の文字列（先頭の0を保持）");
  await nav("センターマスタ");
  await upload("#xl_centers", TD("センターマスタ_案.xlsx"));
  await page.click("text=取り込む");
  ok(await ev(() => M.centers.size) === 6 && await ev(() => M.centers.get("1998").short) === "伊勢崎", "センター6件、略称の初期値「伊勢崎」");
  await nav("店舗マスタ");
  await upload("#xl_stores", TD("店舗マスタ_案.xlsx"));
  await page.click("text=取り込む");
  ok(await ev(() => M.stores.size) === 207, `店舗 ${await ev(() => M.stores.size)}件`);
  ok(await ev(() => M.stores.get("1998|1051").no) === "051", "店番は3桁の文字列（051）");

  section("売上CSV取込（正常系）と期待値の照合");
  await nav("売上CSV取込");
  await upload("#csv", TD("売上データ_テスト_正常系_20261201.csv"));
  await page.waitForSelector("text=取込が完了しました");
  ok(await ev(() => S.data["20261201"].rows) === 1650, "1,650行を取込");
  ok(await ev(() => S.lastImport.added.length) === 0, "未登録商品なし");
  await shot("02_取込結果_正常系");

  // 期待値Excelを、アプリと同じ読み込み処理で読む
  const expBytes = [...fs.readFileSync(TD("期待値_個数表_正常系_20261201.xlsx"))];
  const result = await ev(async bytes => {
    const sheets = await XLSX.read(new Uint8Array(bytes).buffer);
    const exp = {};
    for (const sh of sheets.slice(1)) exp[sh.name] = sh.rows.slice(3).filter(r => r[1]).map(r => [String(r[1]), r[3] || 0, r[4] || 0, r[5] || 0, r[6] || 0]);
    const got = {};
    for (const f of forms().values()) got[`${f.c}_部門${f.b}_${f.n}便`] = {block: f.block.size, cols: Calc.columns(rowsOf(f).length), rows: rowsOf(f).map(r => [r.no, r.tot, r.q[0], r.q[1], r.q[2]])};
    const ng = [];
    for (const k of Object.keys(exp)) if (!got[k] || JSON.stringify(got[k].rows) !== JSON.stringify(exp[k])) ng.push(k);
    for (const k of Object.keys(got)) if (!exp[k]) ng.push("余分:" + k);
    return {n: Object.keys(exp).length, got: Object.keys(got).length, ng, blocked: Object.values(got).filter(g => g.block).length, sayama: got["1991_部門2_1便"]?.cols};
  }, expBytes);
  ok(result.ng.length === 0 && result.n === 30 && result.got === 30, `個数表 30枚すべて店舗単位で期待値と一致（不一致: ${result.ng.join(", ") || "なし"}）`);
  ok(result.blocked === 0, "正常系は全て印刷可能");
  ok(result.sayama === 4, "狭山（46店舗）は4列");

  section("通し枚数");
  const tooshi = await ev(() => [...forms().values()].filter(f => f.c === "1951").map(f => `${f.b}-${f.n}:${f.no}/${f.of}`).join(" "));
  ok(tooshi === "0-1:1/5 1-1:2/5 1-2:3/5 2-1:4/5 2-2:5/5", "熊谷: " + tooshi);

  section("保存（データフォルダのファイル）");
  ok(fs.existsSync(path.join(SHARED, "sales_20261201.json")), "売上データを sales_20261201.json に保存");
  ok(JSON.parse(fs.readFileSync(path.join(SHARED, "masters.json"), "utf8")).products.length === np, "マスタを masters.json に保存");
  await page.reload(); await A.ready();
  ok(await ev(() => M.products.size) === np && await ev(() => S.date) === "20261201" && await ev(() => M.stores.size) === 207, "再読み込み後もマスタと売上データが残る");

  section("2人目（別のWindowsユーザー）");
  const B = await openUser(fs.mkdtempSync(path.join(os.tmpdir(), "userB-")));
  await B.page.goto(APP);
  await B.page.waitForSelector("text=データフォルダを選んでください");
  await B.pickFolder(SHARED);
  await B.ready();
  ok(await B.ev(() => M.products.size) === np && await B.ev(() => S.date) === "20261201", "同じフォルダを選ぶと、1人目と同じデータが見える");
  const [p1, p2] = await ev(() => [...M.products.keys()].slice(0, 2));
  await B.ev(async code => { M.products.get(code).name = "2人目が変更"; touch(); await saveMasters(); }, p1);
  // 1人目は古いまま、別の商品を変更しようとする → 上書きせず、最新を読み込み直す
  await nav("商品マスタ");
  await page.fill("#pq", p2); await page.locator("tr.pick").first().click();
  await page.fill("#f_name", "1人目が変更"); await submit();
  ok(/同時にデータを変更していた/.test(await ev(() => S.banner)), "同時に変更したら、上書きせずにお知らせを表示");
  ok(await ev(c => M.products.get(c).name, p1) === "2人目が変更" && await ev(c => M.products.get(c).name, p2) !== "1人目が変更", "2人目の変更を読み込み、1人目の操作は保存していない");
  await shot("01_同時変更のお知らせ");
  await page.locator("tr.pick").first().click();
  await page.fill("#f_name", "1人目が変更"); await submit();
  ok(await ev(c => M.products.get(c).name, p2) === "1人目が変更", "もう一度操作すると保存できる");
  await B.ev(() => refreshIfChanged());
  await B.page.waitForFunction(() => S.banner !== "");
  ok(await B.ev(c => M.products.get(c).name, p2) === "1人目が変更", "2人目の画面に戻ると、1人目の変更を読み込む");
  await B.ctx.close();
  await page.fill("#pq", ""); await nav("メニュー");

  section("Edgeを開き直す");
  await A.ctx.close();
  A = await openUser(profA);
  ({page, ev, nav, shot, upload, submit} = A);
  await page.goto(APP);
  await page.waitForSelector("text=データフォルダを開きます");
  ok(true, "前回のフォルダを覚えていて、「データフォルダを開く」だけを表示");
  await shot("02_データフォルダを開く");
  await A.allow(); await A.ready();
  ok(await ev(() => M.products.size) === np && await ev(() => S.date) === "20261201", "許可するとデータを読み込む");

  section("客注の入力");
  await nav("確認・客注入力");
  await page.selectOption("#c", "1998"); await page.selectOption("#b", "2");
  const before = await ev(() => Calc.sum(rowsOf(forms().get(`${S.c}|${S.b}|${S.n}`)))[0]);
  const first = page.locator("[data-order]").first();
  await first.fill("3");
  await page.waitForSelector("text=/の客注を保存しました/");
  const totText = await page.locator("#tot").innerText();
  ok(totText.includes(String(before + 3)), `個口数計 ${before} → ${before + 3}`);
  await first.fill("３a"); ok(await first.getAttribute("aria-invalid") === "true", "数字以外はエラー表示");
  await first.fill("3"); await page.waitForTimeout(400);
  await shot("03_確認・客注入力");
  await page.reload(); await A.ready();
  ok(await ev(() => Object.values(S.orders).reduce((a, b) => a + b, 0)) === 3, "再読み込み後も客注が残る");

  section("異常系CSV（同じ納品日の置き換え）");
  await nav("売上CSV取込");
  await upload("#csv", TD("売上データ_テスト_異常系_20261201.csv"));
  await page.waitForSelector("text=同じ納品日のデータがあります", {timeout: 5000}).catch(() => {});
  ok(await page.locator("text=同じ納品日のデータがあります").count() === 1, "置き換えの確認を表示");
  await page.click("text=置き換える");
  await page.waitForSelector("text=取込が完了しました");
  ok(await ev(() => S.lastImport.added.join()) === "4999999999994", "未登録商品 4999999999994 を自動追記（要メンテ）");
  ok(await ev(() => Object.values(S.orders).reduce((a, b) => a + b, 0)) === 3, "置き換え後も客注が残る");
  const blocked = await ev(() => [...forms().values()].filter(f => f.block.size).map(f => [f.key, [...f.block.keys()]]));
  const bk = Object.fromEntries(blocked);
  ok(Object.keys(bk).filter(k => k.startsWith("1998|")).length === await ev(() => [...forms().keys()].filter(k => k.startsWith("1998|")).length)
     && Object.keys(bk).filter(k => k.startsWith("1998|")).every(k => bk[k].includes("s:1299")), "未登録店舗 1299 → 伊勢崎の個数表はすべて印刷不可");
  ok(bk["1998|2|1"]?.includes("p:4999999999994"), "要メンテ商品 → 伊勢崎・部門2・1便は印刷不可");
  ok(Object.keys(bk).filter(k => k.startsWith("1991|")).length > 0 && Object.keys(bk).filter(k => k.startsWith("1991|")).every(k => bk[k].includes("s:1401")), "未登録店舗 1401（荷姿4の行だけ）→ 狭山の個数表もすべて印刷不可");
  ok(bk["1999|2|1"]?.includes("c"), "未登録センター 1999 → 印刷不可");
  ok(Object.keys(bk).every(k => /^(1998|1991|1999)\|/.test(k)), "ほかのセンターは印刷可能");
  await shot("04_取込結果_異常系");

  section("マスタ登録で印刷不可を解消");
  await nav("センターマスタ");
  ok(await page.inputValue("#c_code") === "1999" && await page.inputValue("#c_short") === "本庄", "未登録センター 1999 を初期値（略称: 本庄）つきで表示");
  await submit();
  await page.click("text=続けて店舗を登録");
  for (let i = 0; i < 5; i++) { await page.locator("tr.need").first().click(); await submit(); }
  ok(await ev(() => [...M.stores.values()].filter(s => s.c === "1999").length) === 5, "本庄の店舗 5件を登録");
  await page.selectOption("#sc", "1998");
  await page.locator("tr.need").first().click();
  await page.fill("#s_name", "新店テスト"); await submit();
  await page.selectOption("#sc", "1991");
  while (await page.locator("tr.need").count()) { await page.locator("tr.need").first().click(); await submit(); }
  await nav("商品マスタ");
  await page.check("#pm");
  await page.locator("tr.pick", {hasText: "4999999999994"}).click();
  await submit();
  ok(/受注単位/.test(await page.locator(".snack").innerText()), "受注単位・荷姿が空ならエラー");
  await page.fill("#f_unit", "1"); await page.selectOption("#f_ni", "3"); await submit();
  ok(await ev(() => [...forms().values()].filter(f => f.block.size).length) === 0, "すべての個数表が印刷可能になった");
  ok(await ev(() => Calc.columns(rowsOf(forms().get("1991|2|1")).length)) === 4, "狭山（48店舗）は4列");
  await shot("05_商品マスタ");

  section("取込エラー");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "csv-"));
  variantCsv(TD("売上データ_テスト_正常系_20261201.csv"), path.join(tmp, "exp.csv"), "exp");
  variantCsv(TD("売上データ_テスト_正常系_20261201.csv"), path.join(tmp, "nocol.csv"), "nocol");
  await nav("売上CSV取込");
  for (const [f, re, label] of [["exp.csv", /指数表記/, "指数表記"], ["nocol.csv", /EDI商品コード（発注用）/, "項目が見つからない"]]) {
    await upload("#csv", path.join(tmp, f));
    ok(await page.locator(".notice.danger", {hasText: re}).waitFor({timeout: 5000}).then(() => true, () => false), `${label} → 取り込まない`);
  }
  await upload("#csv", TD("店舗マスタ_案.xlsx"));
  ok(await page.locator(".notice.danger", {hasText: "CSVファイルではありません"}).waitFor({timeout: 5000}).then(() => true, () => false), "Excelを選んだらエラー");
  ok(await ev(() => S.data["20261201"].rows) === 1669, "エラーのときは保存中のデータを変えない");

  section("3日分の保持");
  for (const d of ["20261202", "20261203", "20261204"]) {
    await upload("#csv", TD(`売上データ_テスト_伊勢崎のみ_${d}.csv`));
    await page.waitForFunction(d2 => S.lastImport?.date === d2 && !S.busy, d);
  }
  ok(await ev(() => Object.keys(S.data).sort().join()) === "20261202,20261203,20261204", "12/01 を自動削除し、12/02〜12/04 を保持");
  ok(await ev(() => Object.keys(S.orders).length) === 0, "12/01 の客注も削除");
  ok(!fs.existsSync(path.join(SHARED, "sales_20261201.json")) && !fs.existsSync(path.join(SHARED, "orders_20261201.json")), "データフォルダからも 12/01 のファイルを削除");
  await upload("#csv", TD("売上データ_テスト_正常系_20261201.csv"));
  ok(await page.locator(".notice.danger", {hasText: "より古いため取り込めません"}).waitFor({timeout: 5000}).then(() => true, () => false), "保持期間より古い納品日は取り込まない");

  section("バックアップと復元");
  await nav("バックアップ");
  await ev(() => { window.showSaveFilePicker = undefined; });   // 保存先を選ぶ画面は自動テストで操作できないため、ダウンロードで確認
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("text=バックアップを書き出す")]);
  const bkFile = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(bkFile);
  ok(/^nohin-kosuhyo_backup_\d{8}\.json$/.test(dl.suggestedFilename()) && await ev(() => S.meta.dirty) === false, "書き出し: " + dl.suggestedFilename());
  await ev(async () => { M.products.delete("4999999999994"); touch(); await saveMasters(); });
  await upload("#restore", bkFile);
  ok(await ev(() => M.products.get("4999999999994")?.ni) === 3, "復元でマスタが元に戻る");

  section("印刷（PDF）");
  await nav("印刷");
  await page.click("text=表示中の印刷可能分を選択");
  const nsel = await ev(() => S.sel.size);
  await page.click("text=/選択した \\d+枚をプレビュー/");
  await shot("06_印刷プレビュー");
  // PDF出力は画面なしのブラウザでしかできないため、同じデータを画面なしのブラウザに渡して出力する
  const snap = await ev(() => ({doc: mastersDoc(), data: S.data, orders: S.orders, date: S.date, preview: S.preview}));
  const hb = await chromium.launch();
  const hp = await hb.newPage({viewport: {width: 1440, height: 900}});
  await hp.goto(APP); await hp.waitForFunction(() => S.gate && S.gate !== "loading");
  await hp.evaluate(s => { setMasters(s.doc); Object.assign(S, {data: s.data, orders: s.orders, date: s.date, preview: s.preview, gate: null}); touch(); go("preview"); }, snap);
  await hp.emulateMedia({media: "print"});
  const pdf = path.join(OUT, "print.pdf");
  await hp.pdf({path: pdf, preferCSSPageSize: true, printBackground: true});
  await hb.close();
  const txt = fs.readFileSync(pdf, "latin1");
  const pages = (txt.match(/\/Type\s*\/Page[^s]/g) || []).length;
  const box = (txt.match(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/) || []).slice(1).map(Number);
  ok(pages === nsel, `PDF ${pages}ページ（選択 ${nsel}枚）`);
  ok(Math.abs(box[0] - 841.9) < 2 && Math.abs(box[1] - 595.3) < 2, `A4横（${box.join(" × ")} pt）`);

  section("画面");
  for (const [t, n] of [["メニュー", "07_メニュー"], ["印刷", "08_印刷一覧"], ["店舗マスタ", "09_店舗マスタ"], ["センターマスタ", "10_センターマスタ"], ["部門・自社情報", "11_部門・自社情報"], ["バックアップ", "12_バックアップ"]]) { await nav(t); await shot(n); }


  section("v1.0 のデータを移す（ブラウザ内に保存していたデータ）");
  const profC = fs.mkdtempSync(path.join(os.tmpdir(), "userC-"));
  const C = await openUser(profC);
  const legacyHtml = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "legacy-")), "legacy.html");
  fs.writeFileSync(legacyHtml, `<!doctype html><meta charset="utf-8"><script>
    const r = indexedDB.open("nohin-kosuhyo", 1);
    r.onupgradeneeded = () => { const d = r.result; for (const [n, k] of Object.entries({products: "code", stores: "id", centers: "code", settings: "name", sales: "date", orders: "id"})) d.createObjectStore(n, {keyPath: k}); };
    r.onsuccess = () => { const tx = r.result.transaction(["products", "centers", "settings"], "readwrite");
      tx.objectStore("products").put({code: "12345678", name: "旧データの商品", kana: "", unit: 2, ni: 1, bin: null, mainte: false});
      tx.objectStore("centers").put({code: "1951", name: "熊谷チルドセンター", short: "熊谷", tel: "", fax: "", active: true});
      tx.objectStore("settings").put({name: "company", value: {code: "999999", name: "旧データの会社", tel: "", fax: "", person: "", urgent: ""}});
      tx.oncomplete = () => { r.result.close(); document.title = "done"; }; };
  </script>`);
  await C.page.goto("file://" + legacyHtml); await C.page.waitForFunction(() => document.title === "done");
  await C.page.goto(APP);
  await C.page.waitForSelector("text=データフォルダを選んでください");
  const NEW = fs.mkdtempSync(path.join(os.tmpdir(), "shared2-"));
  await C.pickFolder(NEW); await C.ready();
  ok(await C.ev(() => M.products.get("12345678")?.name) === "旧データの商品" && await C.ev(() => M.company.name) === "旧データの会社", "以前のデータを新しいデータフォルダに移す");
  ok(JSON.parse(fs.readFileSync(path.join(NEW, "masters.json"), "utf8")).products.length === 1, "移したデータを masters.json に保存");
  await C.ctx.close();

  ok(errors.length === 0, "ブラウザのエラーなし" + (errors.length ? "：" + errors.join(" | ") : ""));
  await A.ctx.close();
  console.log(`\n${failed ? `NG ${failed}件` : "すべて OK"}（画面とPDF: ${OUT}）`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
