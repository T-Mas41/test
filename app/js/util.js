/* 共通の小さな関数 */
"use strict";

const APP_VERSION = "v1.1.0";

const esc = x => String(x ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fmt = n => Number(n).toLocaleString("ja-JP");
const WD = ["日", "月", "火", "水", "木", "金", "土"];
const WDE = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad2 = n => String(n).padStart(2, "0");

/** "20261201" → Date */
const dObj = k => new Date(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8));
/** "20261201" → "2026/12/01 (火)" */
const dLabel = k => `${k.slice(0, 4)}/${k.slice(4, 6)}/${k.slice(6, 8)} (${WD[dObj(k).getDay()]})`;
/** Date → "2026/12/03 17:10" */
const stamp = d => `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const ymd = d => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;

/** 数字だけのコードを桁数→文字列の順で比べる（"999" < "1000"） */
const codeCmp = (a, b) => (String(a).length - String(b).length) || String(a).localeCompare(String(b));

/* ---- 分数（個口数を誤差なく計算する） ----
   値は [分子, 分母]（どちらも整数、分母 > 0、約分済み） */
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
const frac = (n, d = 1) => { const g = gcd(n, d); return [n / g, d / g]; };
const fadd = (a, b) => frac(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const fdiv = (a, b) => frac(a[0] * b[1], a[1] * b[0]);
/** 正の分数の切り上げ（整数演算のみ） */
const fceil = a => a[0] <= 0 ? 0 : Math.floor((a[0] + a[1] - 1) / a[1]);
/** 10進数（数値または文字列）→ 分数。0.125 → [1, 8] */
function decFrac(v) {
  let s = typeof v === "number" ? String(Number(v.toPrecision(12))) : String(v).trim();
  if (/e/i.test(s)) s = Number(s).toFixed(10).replace(/0+$/, "");
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) return null;
  const dec = (m[3] || "");
  const n = Number((m[2] || "0") + dec) * (m[1] ? -1 : 1);
  return frac(n, 10 ** dec.length);
}

/** 数値っぽい値を正規化する（Excel の 0.1 → 0.10000000000000001 対策） */
const cleanNum = v => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isFinite(n) ? Number(n.toPrecision(12)) : NaN;
};
/** Excel のセル値をコード文字列にする（数値の 4901234567890 → "4901234567890"） */
const cellCode = v => {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
};

if (typeof module !== "undefined") module.exports = {esc, fmt, WD, WDE, dObj, dLabel, stamp, ymd, codeCmp, gcd, frac, fadd, fdiv, fceil, decFrac, cleanNum, cellCode};
