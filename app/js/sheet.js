/* 納品個数表（得意先指定フォーマット、A4横）の組み立て */
"use strict";

const Sheet = (() => {
  /**
   * @param f    個数表（Calc.compute の1件）
   * @param rows Calc.rows の結果
   * @param ctx  {date, center, bumonName, company, customer}
   */
  function html(f, rows, ctx) {
    const ncol = Calc.columns(rows.length), t = Calc.sum(rows), d = dObj(ctx.date);
    const avail = 281 - 4 * (ncol - 1), tw = avail / ncol;            // 用紙幅 297mm − 余白 16mm、列の間 4mm
    const w = {no: tw * 0.11, nm: tw * 0.2}; w.v = (tw - w.no - w.nm - 0.6) / 5;
    const mm = x => x.toFixed(2) + "mm";
    const nf = v => v ? fmt(v) : "";
    const cen = ctx.center, co = ctx.company;
    let body = "";
    for (let c = 0; c < ncol; c++) {
      body += `<table class="f" style="width:${mm(tw - 0.6)}"><colgroup><col style="width:${mm(w.no)}"><col style="width:${mm(w.nm)}">${`<col style="width:${mm(w.v)}">`.repeat(5)}</colgroup>
        <tr><th rowspan="2">店番</th><th rowspan="2">店舗名</th><th rowspan="2" class="kt">個口数計</th><th>荷姿1</th><th>荷姿2</th><th>荷姿3</th><th>客注</th></tr>
        <tr><th>ダンボール</th><th>自社コンテナ</th><th>トート</th><th>(　　　)</th></tr>`;
      for (let i = 0; i < 15; i++) {
        const r = rows[c * 15 + i];
        body += r ? `<tr><td class="no">${esc(r.no)}</td><td class="nm">${esc(r.name)}</td><td>${nf(r.tot)}</td><td>${nf(r.q[0])}</td><td>${nf(r.q[1])}</td><td>${nf(r.q[2])}</td><td>${nf(r.k)}</td></tr>`
                  : "<tr>" + "<td></td>".repeat(7) + "</tr>";
      }
      if (c === ncol - 1) body += `<tr class="sm"><td class="lb" colspan="2">合計</td><td>${fmt(t[0])}</td><td>${fmt(t[1])}</td><td>${fmt(t[2])}</td><td>${fmt(t[3])}</td><td>${nf(t[4])}</td></tr>`;
      body += "</table>";
    }
    const code = String(co.code || "").padEnd(6).slice(0, 6);
    return `<div class="fs ${ncol >= 4 ? "c4" : ""} ${ncol >= 5 ? "c5" : ""}">
    <div class="hd">
      <div>
        <div class="lbl" style="width:66mm">取引先コード</div><div class="code">${[...code].map(x => `<div>${esc(x)}</div>`).join("")}</div>
        <div class="small" style="margin-top:2mm">お取引先名</div><div class="tori">${esc(co.name)}</div>
        <div class="bumon"><div>部門</div><div>${esc(ctx.bumonName)}</div></div>
        <div class="note-s">※日配部門のお取引先は、洋日配・和日配を明記願います。</div>
        <div class="shiwake"><div>仕分<br>区分</div><div>ソータ１</div><div>ソータ２</div><div>アソート</div><div>テオロシ</div></div>
        <div class="note-s">※該当する『仕分区分』に○を記入して下さい。　※複数仕分区分の選択は不可です</div>
      </div>
      <div class="mid">
        <div class="ln"><span>TEL</span><span>${esc(co.tel)}</span></div><div class="ln"><span>FAX</span><span>${esc(co.fax)}</span></div>
        <div class="ln"><span>ご担当者</span><span>${esc(co.person)}</span></div><div class="ln"><span>緊急連絡先</span><span>${esc(co.urgent)}</span></div>
      </div>
      <div class="rt">
        <div class="top"><div class="ryaku"><div>${esc(cen.short)}</div></div><div class="sign"><div>検品者サイン</div><div>事務検収印</div><i></i><i></i></div></div>
        <div class="date"><div class="d1">店納品日<b>西暦${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日(${WDE[d.getDay()]})</b></div><div class="bin">${esc(f.n)}便</div><div class="te">手書き伝票<b>枚</b></div></div>
        <div class="tooshi"><span>通し枚数</span><span>${f.no}　／　${f.of}</span><span>枚</span></div>
      </div>
    </div>
    <div class="body">${body}</div>
    <div class="ft"><div><div class="note1">※詰合せの荷姿形態が違う場合は、必ず別の列にご記入ください。</div><div class="n1">※取引先コード・部門・仕分区分が異なる場合は必ず用紙を分けて記入して下さい。</div></div>
      <div class="cn">${esc(ctx.customer)}　${esc(cen.name)}<br>tel：${esc(cen.tel)}　　fax：${esc(cen.fax)}</div></div>
  </div>`;
  }
  return {html};
})();
