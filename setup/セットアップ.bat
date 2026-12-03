@echo off
chcp 932 >nul
setlocal
title 納品個数表作成 セットアップ
cd /d "%~dp0"

set "APPSRC=%~dp0納品個数表作成"
set "APPDIR=%PUBLIC%\納品個数表作成"
set "APPHTML=%PUBLIC%\納品個数表作成\納品個数表作成.html"
set "DATADIR=%PUBLIC%\Documents\納品個数表データ"
set "LNKNAME=納品個数表作成.lnk"

echo ==================================================
echo   納品個数表作成システム　セットアップ
echo ==================================================
echo.
echo   アプリの場所　　：%APPDIR%
echo   データフォルダ　：%DATADIR%
echo.

if not exist "%APPSRC%\納品個数表作成.html" goto :noapp

echo [1/4] アプリをコピーしています…
robocopy "%APPSRC%" "%APPDIR%" /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto :copyfail
echo       完了

echo [2/4] データフォルダを用意しています…
if not exist "%DATADIR%" mkdir "%DATADIR%"
if not exist "%DATADIR%" goto :datafail
echo       完了

echo [3/4] データフォルダを、このPCの全員が使えるようにしています…
icacls "%DATADIR%" /grant *S-1-5-32-545:(OI)(CI)M >nul 2>&1
if errorlevel 1 goto :aclwarn
echo       完了
goto :shortcut
:aclwarn
echo       [注意] 権限を設定できませんでした（ほかの人が作ったフォルダの可能性があります）。
echo              2人目以降の人が保存できないときは、管理者に次の設定を依頼してください：
echo              データフォルダのプロパティ → セキュリティ → Users に「変更」を許可

:shortcut
echo [4/4] デスクトップにショートカットを作っています…
set "EDGE="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined EDGE if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined EDGE echo       [注意] Microsoft Edge が見つかりません。ショートカットは既定のブラウザーで開きます。

powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Get-ChildItem -LiteralPath $env:APPDIR -Recurse -File | Unblock-File } catch {}; $w = New-Object -ComObject WScript.Shell; function mk($d) { $l = $w.CreateShortcut((Join-Path $d $env:LNKNAME)); if ($env:EDGE) { $l.TargetPath = $env:EDGE; $l.Arguments = [char]34 + $env:APPHTML + [char]34; $l.IconLocation = $env:EDGE + ',0' } else { $l.TargetPath = $env:APPHTML }; $l.WorkingDirectory = $env:APPDIR; $l.Description = 'Nohin Kosuhyo'; $l.Save() }; try { mk ([Environment]::GetFolderPath('CommonDesktopDirectory')); exit 0 } catch { try { mk ([Environment]::GetFolderPath('Desktop')); exit 2 } catch { exit 1 } }" >nul 2>&1
set "RC=%errorlevel%"
if "%RC%"=="0" echo       完了（このPCの全員のデスクトップに「納品個数表作成」を作りました）
if "%RC%"=="2" echo       完了（あなたのデスクトップに作りました。ほかの人は、それぞれこのセットアップを実行してください）
if not "%RC%"=="0" if not "%RC%"=="2" echo       [注意] ショートカットを作れませんでした。%APPHTML% を右クリック →「プログラムから開く」→ Microsoft Edge で開いてください。

echo.
echo ==================================================
echo   セットアップが終わりました
echo ==================================================
echo.
echo   1. デスクトップの「納品個数表作成」を開く
echo   2.「データフォルダを選ぶ」を押し、次のフォルダを選んで「フォルダーの選択」
echo        %DATADIR%
echo   3.「このサイトにファイルの編集を許可しますか？」で「許可する」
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
:datafail
echo [エラー] データフォルダを作れませんでした：%DATADIR%
goto :fail
:fail
echo.
echo セットアップを中止しました。
pause
exit /b 1
