# ClaudeSide

Claude in the sidebar of the [Zen browser](https://zen-browser.app). It reads the page you are looking at, answers questions about it, and clicks and fills in forms after you approve.

It runs through [Claude Code](https://code.claude.com/docs) on your own computer, signed in with your own Claude subscription. No API key is needed, and there is no server in between.

> **Unofficial.** This is a hobby project. It is not made, endorsed or supported by Anthropic, Zen or Mozilla. Using it is subject to Anthropic's terms for your plan.

<img src="docs/sidebar.png" width="360" alt="The Claude sidebar open in Zen, in dark colours, answering what time it is">

## What it does

- **Reads what you see:** web pages, embedded frames, PDFs, and local files you have opened.
- **Acts for you:** clicks, fills in fields, scrolls, drags, uploads files you attached, and opens and switches tabs.
- **Searches the web** when the page is not enough.
- **Takes files and pictures:** attach them or paste a screenshot, with or without a message.
- **Right-click menu:** explain, translate or rewrite the selected text.
- **Voice input:** you speak, Claude writes. Speech becomes text on your own computer.
- **History:** past chats can be reopened, saved to a file or deleted.
- **Usage ring:** shows how much of your plan's limits is used.
- **Eight languages:** English, Turkish, French, German, Russian, Spanish, Italian and Arabic.

## Installation

It takes six steps. You do not need to know anything about programming.

**You need:** Windows 10 or 11, the [Zen browser](https://zen-browser.app), and a paid Claude plan that includes Claude Code, such as Pro or Max. The free Claude plan does not work.

### Step 1: Open PowerShell

Press the **Windows key**, type `PowerShell` and press **Enter**. A window opens in which you can type commands. To run a command from this page, copy it, right-click in that window to paste it, and press **Enter**.

### Step 2: Install Node.js

Node.js runs the small helper program that connects Zen to Claude.

```powershell
winget install OpenJS.NodeJS.LTS
```

- If it asks you to agree to terms, read them, type `Y` and press **Enter**.
- If Windows asks whether the installer may make changes, choose **Yes**.

If `winget` is not recognized, download the **LTS** installer for Windows from [nodejs.org](https://nodejs.org) instead, open it, and keep the suggested settings.

### Step 3: Install Claude Code

```powershell
winget install Anthropic.ClaudeCode
```

Now **close PowerShell and open it again**, otherwise it does not find the new programs. Check both of them:

```powershell
node --version
claude --version
```

Each command should answer with a version number.

### Step 4: Connect your Claude account

```powershell
claude
```

1. The first time, it asks how you want to sign in. Choose the **Claude account with a subscription**, not the Console or API option, which is billed separately.
2. Your browser opens. Sign in to your own Claude account and approve.
3. Go back to PowerShell. When Claude Code is ready for a message, you are signed in and can close the window.

If you were already signed in, it does not ask. To change the account, type `/login` there.

You type your password only on Claude's own page. This extension never sees it. You use your own account and your own plan's limits.

### Step 5: Install the helper

1. At the top of this page, choose **Code → Download ZIP**.
2. Open your Downloads folder, right-click the ZIP file and choose **Extract All…**. Do not skip this: the installer does not work from inside the ZIP.
3. Open the extracted folder and double-click **`install.bat`**.
4. Windows may warn you about a file from the internet. You can open `install.bat` in Notepad first to see what it does. To go on, choose **More info → Run anyway**, or **Run**.
5. Wait for the message **"The helper is installed"**, then press any key.

It copies three small files to `%USERPROFILE%\.zen-claude` and adds one entry for your user account to the registry, so that Zen can find them. It needs no administrator rights. You can delete the ZIP and the extracted folder afterwards, but keep the `.zen-claude` folder.

### Step 6: Add the extension to Zen

First download **`claudeside.xpi`** from [Releases](../../releases/latest): right-click it and choose **Save Link As…**. Then choose one of two ways.

**To try it out** (it is gone when Zen closes):

1. Type `about:debugging#/runtime/this-firefox` in Zen's address bar and press **Enter**.
2. Choose **Load Temporary Add-on…** and pick `claudeside.xpi`.

**To keep it:** the file is not signed by Mozilla yet, so Zen refuses it by default.

> **This lowers your protection.** After this change, Zen accepts *any* unsigned extension you confirm. Only do it if you are careful about what you install, and set it back to `true` when you remove this extension.

1. Type `about:config` in the address bar, press **Enter**, and accept the warning.
2. Search for `xpinstall.signatures.required` and double-click it, so that it says `false`.
3. Press **Ctrl+O**, pick `claudeside.xpi`, and choose **Add**.
4. Close Zen completely and open it again.

### Start using it

Press **Alt+Shift+C** or the toolbar button. If the button is hidden, look in the extensions menu, right-click it and pin it to the toolbar. Open any web page and type, for example, *Summarize this page*. The settings button at the top of the sidebar changes the language and how much effort Claude puts into its answers.

### If something does not work

| Problem | What to do |
|---|---|
| `node` or `claude` is not recognized | Close PowerShell and open it again. If that does not help, repeat step 2 or 3. |
| "The helper could not be reached" | Run `install.bat` again and restart Zen. |
| "Claude Code was not found" | Repeat step 3, then restart Zen. |
| It says you are not signed in, or it stopped because of an API key | Repeat step 4 and choose the subscription. |
| Zen says the extension could not be verified | See "To keep it" in step 6. |
| The extension is gone after closing Zen | It was added temporarily. See "To keep it" in step 6. |

Still stuck? Open an [issue](../../issues) and add a screenshot, without private information in it.

### Voice, updating and removing

**Voice** is optional. The first press on the microphone opens a setup page that asks Zen to download its speech model (about 785 MB).

**Updating:** download the repository again, run `install.bat`, and open the new `.xpi` over the old one. Do not remove the old extension first, because that deletes your chats. Claude Code does not update itself when it was installed this way: run `winget upgrade Anthropic.ClaudeCode` now and then.

**Removing:** remove the extension in `about:addons`, delete the folder `%USERPROFILE%\.zen-claude`, and run:

```powershell
reg delete "HKCU\Software\Mozilla\NativeMessagingHosts\zen_claude" /f
```

## Security

An assistant that can act in your browser is a real risk. The main danger is **prompt injection**: a page contains hidden text that tries to give Claude orders. These measures are enforced by the extension's code, not only by asking Claude to behave:

| Measure | How it works |
|---|---|
| **Each site is asked about** | Sending a message lets Claude read the page you are on. Clicking or writing there, and every other site, needs your approval once per chat. |
| **Risky steps are always asked about** | Buying, paying, sending, deleting, closing an account, or answering "Yes" or "Continue", in eight languages. Submitting a form that is not a search, uploading a file and most keys are asked about too. |
| **Unknown buttons are asked about** | A button that is not known to be harmless is asked about once per site and chat. You can choose **Allow all on this site** for the rest of the chat; risky steps are still asked about. |
| **Protection against leaks** | With "Don't ask about sites" on, browsing and reading go without questions. You are still asked before Claude first writes on a site, and before it opens an address it made up itself. |
| **"Never ask" is your own choice** | It is off at first. Switching it on shows a warning you have to accept. After that **the questions above are gone**, for buying, sending and deleting too: Claude is only told to check with you first, and nothing enforces that. Private fields stay blocked. |
| **Private fields** | Password, card, security code, IBAN and one-time code fields that are recognised are not read or filled in, and are blurred in screenshots. Card numbers in page text are hidden. |
| **Only clicks approve** | A spoken "yes" does not count, because a video could say it. |
| **No access to your computer** | Claude Code runs with its own tools switched off, except web search. It gets no shell and no files, apart from those you attach and PDFs you have open. If other tools turn out to be on, the task stops. |
| **Closed to others** | The helper listens only on your own computer and requires a random key that changes each time it starts. |
| **Your subscription only** | API keys in the environment are ignored, so there are no surprise bills. |

### What it cannot protect you from

- A button with an innocent name can still do something else. **Read each question before you allow it.**
- Recognition works on words and patterns. A field or button with unusual wording can be missed.
- Card numbers shown as plain text or in a picture are visible in screenshots, and numbers inside attached files and PDFs are not hidden.
- No measure stops prompt injection completely. With "Never ask" on, a page that tricks Claude meets no question from the extension at all.

**Do not use it on banking, trading or crypto sites, or with accounts you cannot afford to lose.**

### Your data

- Your messages, the pages Claude reads, screenshots and attached files go to **Anthropic** through Claude Code. Web searches go through Anthropic as well.
- The extension sends nothing to anyone else. It has no analytics and no server of its own.
- Chats are stored **unencrypted** on your computer: in your Zen profile, and by Claude Code in your user folder. Deleting a chat in the panel deletes both.

Found a security problem? Please report it privately under **Security → Report a vulnerability**, not in a public issue.

## Limitations

- Windows only for now: the helper and the installer have not been adapted to macOS or Linux.
- Pages of the browser itself, and a few protected sites, are closed to all extensions.
- Tested with Zen 1.28b. Other Firefox-based browsers are untested.

## Development

There is no build step for the code; `src/` is the extension.

```powershell
python build.py      # packs src/ into claudeside.xpi
python test_zen.py   # end-to-end test in a real Zen, with a throwaway profile and a fake Claude (free)
```

| Path | Content |
|---|---|
| `src/panel.*` | The sidebar: chat, approvals, tools |
| `src/page.js` | Reading and acting inside the page |
| `src/i18n.js` | All texts in all languages |
| `host/host.mjs` | The helper between Zen and Claude Code |
| `zen-style/` | Optional: matching colours for the sidebar's title bar (`userChrome.css` goes into the `chrome` folder of your profile, `user.js` into the profile itself) |

`src/pdf/` contains Mozilla's [pdf.js](https://github.com/mozilla/pdf.js) under the Apache License 2.0.
