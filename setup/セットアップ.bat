@echo off
chcp 932 >nul
setlocal
title 納品個数表作成 セットアップ
cd /d "%~dp0"

set "APPSRC=%~dp0納品個数表作成"
set "APPDIR=%LOCALAPPDATA%\納品個数表作成"
set "APPHTML=%LOCALAPPDATA%\納品個数表作成\納品個数表作成.html"
set "LNKNAME=納品個数表作成.lnk"

echo ==================================================
echo   納品個数表作成システム　セットアップ
echo ==================================================
echo.
echo   アプリの場所：%APPDIR%
echo.

if not exist "%APPSRC%\納品個数表作成.html" goto :noapp

echo [1/2] アプリをコピーしています…
robocopy "%APPSRC%" "%APPDIR%" /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto :copyfail
echo       完了

echo [2/2] デスクトップにショートカットを作っています…
set "EDGE="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined EDGE if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined EDGE echo       [注意] Microsoft Edge が見つかりません。ショートカットは既定のブラウザーで開きます。

powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Get-ChildItem -LiteralPath $env:APPDIR -Recurse -File | Unblock-File } catch {}; try { $w = New-Object -ComObject WScript.Shell; $l = $w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) $env:LNKNAME)); if ($env:EDGE) { $l.TargetPath = $env:EDGE; $l.Arguments = [char]34 + $env:APPHTML + [char]34; $l.IconLocation = $env:EDGE + ',0' } else { $l.TargetPath = $env:APPHTML }; $l.WorkingDirectory = $env:APPDIR; $l.Description = 'Nohin Kosuhyo'; $l.Save(); exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
  echo       [注意] ショートカットを作れませんでした。次のファイルを右クリック →
  echo              「プログラムから開く」→ Microsoft Edge で開いてください。
  echo              %APPHTML%
) else (
  echo       完了
)

echo.
echo ==================================================
echo   セットアップが終わりました
echo ==================================================
echo.
echo   デスクトップの「納品個数表作成」を開いてください。
echo   最初に、メニューの「はじめに：初期設定」の順にマスタを登録します。
echo.
echo   くわしくは「はじめにお読みください.txt」をご覧ください。
echo.
pause
exit /b 0

:noapp
echo [エラー]「納品個数表作成」フォルダが見つかりません。
echo         ZIPファイルを右クリック →「すべて展開」してから、展開したフォルダの中の
echo         セットアップ.bat を実行してください。
goto :fail
:copyfail
echo [エラー] アプリをコピーできませんでした。Edge で開いている場合は閉じてから、もう一度実行してください。
goto :fail
:fail
echo.
echo セットアップを中止しました。
pause
exit /b 1
