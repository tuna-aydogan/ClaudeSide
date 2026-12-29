@echo off
rem Copies the helper to %USERPROFILE%\.zen-claude and tells Zen where it is. Needs no administrator rights.
setlocal
set "TARGET=%USERPROFILE%\.zen-claude"
where node >nul 2>nul || (echo Node.js is missing. Install it with:  winget install OpenJS.NodeJS.LTS & goto failed)
where claude >nul 2>nul || (echo Claude Code is missing. Install it with:  winget install Anthropic.ClaudeCode & echo Then run "claude" once and sign in with your subscription. & goto failed)
if not exist "%TARGET%" mkdir "%TARGET%"
for %%F in (host.mjs host.bat zen_claude.json) do copy /y "%~dp0host\%%F" "%TARGET%\" >nul || goto failed
reg add "HKCU\Software\Mozilla\NativeMessagingHosts\zen_claude" /ve /d "%TARGET%\zen_claude.json" /f >nul || goto failed
echo The helper is installed in %TARGET%. Now add ClaudeSide to Zen from https://addons.mozilla.org/addon/claudeside/
if not defined ZEN_CLAUDE_QUIET pause
exit /b 0
:failed
echo Not installed.
if not defined ZEN_CLAUDE_QUIET pause
exit /b 1
