"""PCセットアップ用ZIPを作る（開発用）。
使い方: python3 setup/make_package.py <出力ZIP> [--products 商品マスタ.xlsx] [--manual 操作説明書.docx]
ZIPの中身:
  セットアップ.bat / はじめにお読みください.txt / 操作説明書.docx
  納品個数表作成/      … アプリ（app フォルダから test を除いたもの）
  初期データ/          … 商品マスタ.xlsx（指定したとき）・センターマスタ_案.xlsx・店舗マスタ_取込用/（センター別6ファイル）
"""
import argparse, os, re, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("--products")
ap.add_argument("--manual")
a = ap.parse_args()

ver = re.search(r'APP_VERSION = "([^"]+)"', open(os.path.join(ROOT, "app/js/util.js"), encoding="utf-8").read()).group(1)
top = f"納品個数表作成_セットアップ_{ver}/"
with zipfile.ZipFile(a.out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in ["セットアップ.bat", "はじめにお読みください.txt"]:
        z.write(os.path.join(ROOT, "setup", f), top + f)
    if a.manual:
        z.write(a.manual, top + "操作説明書.docx")
    app = os.path.join(ROOT, "app")
    for d, dirs, files in os.walk(app):
        dirs[:] = [x for x in dirs if x != "test"]
        for f in files:
            if f == "README.md":
                continue
            p = os.path.join(d, f)
            z.write(p, top + "納品個数表作成/" + os.path.relpath(p, app).replace(os.sep, "/"))
    z.write(os.path.join(ROOT, "testdata", "センターマスタ_案.xlsx"), top + "初期データ/センターマスタ_案.xlsx")
    sd = os.path.join(ROOT, "testdata", "店舗マスタ_取込用")
    for f in sorted(os.listdir(sd)):
        if f.endswith(".xlsx"):
            z.write(os.path.join(sd, f), top + "初期データ/店舗マスタ_取込用/" + f)
    if a.products:
        z.write(a.products, top + "初期データ/商品マスタ.xlsx")
print("\n".join(zipfile.ZipFile(a.out).namelist()))
