// The sidebar carries out page actions and asks for approval. Claude itself runs in host/host.mjs, through Claude Code.
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let port; // connection to host.mjs; one connection is one chat
let readable = new Set(); // sites the user sent a message from in this chat
let allowed = new Set(); // sites the user also approved for clicking and typing
let tabId; // the working tab
let frames = [{ frameId: 0 }]; // frames read so far; refs of frame i start at i * FRAME_REFS, so a frame keeps its place
let shotScale = 1; // size of the last screenshot relative to the page
let approvedButtons = new Set(); // "site|button", or a whole site, the user said yes to in this chat, for buttons that are merely unknown
let known = new Set(); // addresses that came from the user, a page or a search, so Claude cannot have put anything into them
let ownTabs = new Set(); // tabs Claude opened
let tabsAllowed = false; // may Claude see the list of open tabs?
const FRAME_REFS = 100000;
const MAX_CHARS = 40000;
let abort; // AbortController while a task runs

let chat = { log: [] }; // what the history keeps: { id (Claude Code session), title, time, log: [[kind, text]] }
let live; // the reply being written: { div, text }
let files = new Map(); // attached files by name; Claude can read or upload these and no others
let pdf; // text of the last PDF: { url, text }

function show(kind, text) {
  const box = $("log");
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80; // do not pull the user down while they read further up
  const div = document.createElement("div");
  div.className = kind;
  div.dir = "auto"; // a message can be in another language than the sidebar
  if (kind === "claude") div.append(...markdown(text)); else div.textContent = text;
  box.append(div);
  if (atEnd || kind === "user") box.scrollTop = box.scrollHeight;
  return div;
}

function log(kind, text) {
  chat.log.push([kind, text]);
  return show(kind, text);
}

function writeLive(text) {
  if (!live) {
    live = { div: show("claude", ""), text: "" };
    $("log").ariaBusy = "true"; // screen readers wait for the whole reply
  }
  live.text += text;
  if (live.timer) return;
  const mine = live;
  mine.timer = setTimeout(() => {
    mine.timer = 0;
    const box = $("log"), atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    mine.div.replaceChildren(...markdown(mine.text));
    if (atEnd) box.scrollTop = box.scrollHeight;
  }, 60);
}

// The finished text replaces what was streamed. Without one (stopped halfway) the part that arrived stays.
function endLive(text = live?.text) {
  if (live) {
    clearTimeout(live.timer);
    live.div.remove();
    live = undefined;
    $("log").ariaBusy = "false";
  }
  if (text?.trim()) log("claude", text);
}

// Two short notes: a reply is there, or a question is waiting.
async function bing() {
  const loudness = $("volume").value / 250;
  if (!loudness) return;
  const audio = new AudioContext();
  await audio.resume(); // the loudspeaker may take a while to wake up
  let last;
  for (const [at, frequency] of [[0, 880], [0.12, 1318.5]]) {
    const start = audio.currentTime + 0.25 + at;
    const tone = new OscillatorNode(audio, { frequency }), volume = new GainNode(audio, { gain: 0 });
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(loudness, start + 0.01);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 1.2);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 1.2);
    last = tone;
  }
  last.onended = () => setTimeout(() => audio.close(), 500); // what was played is still on its way to the loudspeaker
}

// Tell the user when they are looking at something else.
async function notify(title, message) {
  const { id, focused } = await browser.windows.getCurrent();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!focused || tab?.id !== tabId) browser.notifications.create(`claude-${id}`, { type: "basic", iconUrl: "icon.svg", title, message });
}

// ---------- voice ----------

let voice; // while a spoken conversation runs: { stream, until, recognition }

function voiceState(text = "") {
  $("mic").ariaPressed = String(!!voice);
  $("mic").title = $("mic").ariaLabel = t(voice ? "voiceEnd" : "voiceStart");
  $("voice").hidden = !voice;
  $("voiceState").textContent = text;
}

async function startVoice() {
  const state = await SpeechRecognition.available({ langs: [LANGUAGES[lang][1]], processLocally: true }).catch(() => "");
  if (state !== "available") return browser.tabs.create({ url: "voice.html" }); // first the model has to be downloaded
  const mine = (voice = {});
  voiceState(t("voicePermission"));
  try {
    // Opened here, because Zen leaves the speech recognition waiting forever when it asks for the microphone from the sidebar.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    mine.stream = stream;
    if (voice !== mine) return closeMicrophone(mine); // switched off meanwhile
    nextTurn();
  } catch (e) {
    if (voice !== mine) return;
    stopVoice();
    show("error", e.name === "NotFoundError" ? t("noMicrophone") : t("microphoneFailed", e.message));
  }
}

const closeMicrophone = (v) => { for (const track of v?.stream?.getTracks() ?? []) track.stop(); };

// Stop listening without sending anything.
function hush() {
  const r = voice?.recognition;
  if (!r) return;
  r.onresult = r.onend = null;
  clearTimeout(voice.timer);
  r.abort();
}

function stopVoice() {
  hush();
  closeMicrophone(voice);
  voice = undefined;
  voiceState();
}

function nextTurn() {
  voice.until = Date.now() + 45000; // nobody speaks: do not leave the microphone on
  listen();
}

function listen() {
  const mine = voice;
  if (Date.now() > mine.until) return stopVoice();
  const r = (mine.recognition = new SpeechRecognition());
  Object.assign(r, { lang: LANGUAGES[lang][1], processLocally: true, continuous: true, interimResults: true });
  let text = "", error = "";
  const stopIn = (ms) => { clearTimeout(mine.timer); mine.timer = setTimeout(() => r.stop(), ms); };
  stopIn(mine.until - Date.now());
  const hint = setTimeout(() => { if (voice === mine && mine.recognition === r && !text && !abort) voiceState(t("cannotHear")); }, 8000);
  r.onresult = (e) => {
    const heard = [...e.results].map((x) => x[0].transcript.trim()).join(" ").trim(), complete = e.results[e.results.length - 1].isFinal;
    if (voice !== mine || !heard || (heard === text && !complete)) return; // noise can repeat the same result for ever
    text = heard;
    $("input").value = text;
    voiceState(t("listening"));
    stopIn(complete ? 1000 : 1800); // a pause this long ends the message
  };
  r.onerror = (e) => { error = e.message === "concurrent-session" ? "aborted" : e.error; }; // the previous one is still closing: try again
  r.onend = async () => {
    clearTimeout(mine.timer);
    clearTimeout(hint);
    if (voice !== mine) return;
    if (error && !/^(no-speech|aborted)$/.test(error)) {
      stopVoice();
      show("error", t("voiceFailed", error));
    } else if (text) {
      $("form").requestSubmit();
    } else {
      await sleep(300);
      if (voice === mine) listen();
    }
  };
  voiceState(t("listening"));
  r.start(mine.stream.getAudioTracks()[0]);
}

// ---------- approvals ----------

// always: also offer "all on this site"; the promise gives true when that was chosen.
function ask(title, text, always = false) {
  if (abort.free && $("free").checked) return false; // every question comes through here
  $("askTitle").textContent = title;
  $("askText").textContent = text;
  $("always").hidden = !always;
  $("always").title = t("alwaysHint");
  $("ask").hidden = false;
  $("working").hidden = true;
  bing(); // in a spoken conversation too only a click counts as a yes: a video could say it
  notify(t("waiting"), title);
  const { signal } = abort;
  return new Promise((resolve, reject) => {
    const done = (fn, value) => { $("ask").hidden = true; $("working").hidden = false; $("yes").onclick = $("always").onclick = $("no").onclick = null; fn(value); };
    $("yes").onclick = () => done(resolve, false);
    $("always").onclick = () => done(resolve, true);
    $("no").onclick = () => done(reject, new Error("The user denied this step."));
    signal.addEventListener("abort", () => done(reject, signal.reason), { once: true });
  });
}

// Web pages count per origin. Anything else (a local file, a browser page) counts per address,
// so that seeing one file the user opened does not open up the whole disk.
const isWeb = (url) => /^https?:$/.test(URL.parse(url)?.protocol);
const siteOf = (url) => (isWeb(url) ? new URL(url).origin : url.split("#")[0]);

// carries: this step can hand something Claude has read elsewhere to the site, so "Siteleri sorma" does not cover it.
async function allowSite(url, carries = false, shown = siteOf(url)) {
  const site = siteOf(url);
  if (allowed.has(site) || ($("auto").checked && isWeb(url) && !carries)) return site;
  await ask(t("askSite"), [shown, $("auto").checked && isWeb(url) && t("askSiteWhy"), t("askSiteText")].filter(Boolean).join("\n\n"));
  allowed.add(site);
  return site;
}

// Sending a message from a page is the permission to read it; other sites are asked about.
const allowReading = async (url) => (readable.has(siteOf(url)) ? siteOf(url) : allowSite(url));

const learn = (text) => { for (const [url] of text.matchAll(/https?:\/\/[^\s"'<>()[\]\\]+/g)) known.add(URL.parse(url)?.href); };

// For an address Claude gives itself. A plain home page has no room for data, nor has a short prefix like "tr." or "m."; anything longer has, even a subdomain.
function allowAddress(url) {
  const u = new URL(url);
  const home = u.href === `${u.origin}/` && /^([a-z]{1,3}\.)?[^.]+\.([^.]+|[^.]{2,3}\.[^.]{2})$/.test(u.hostname) && !u.port;
  return allowSite(url, !home && !known.has(u.href), url.slice(0, 600));
}

// ---------- tools ----------

class Blocked extends Error {} // the browser keeps extensions out of this page

const inject = (frameId, action, site, args) => browser.scripting
  .executeScript({ target: { tabId, frameIds: [frameId] }, func: (...a) => globalThis.zenClaude(...a), args: [action, site, args] })
  .then(([r]) => r?.result);

async function inPage(action, site, args = {}, frameId = 0) {
  if (!abort) throw new Error("Stopped by the user.");
  let result;
  try {
    await browser.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ["page.js"] });
    result = await inject(frameId, action, site, args);
  } catch { /* no permission, or no frame it may run in */ }
  if (!result) throw new Blocked("The browser does not let extensions into this page: only screenshot and navigate work here.");
  if (result.error) throw new Error(result.error);
  return result.ok;
}

async function readAll(site) {
  let text = await inPage("read", site, { base: 0 });
  const found = await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["page.js"] }).catch(() => []);
  for (const { frameId } of found.filter((f) => f.frameId !== 0).slice(0, 20)) {
    try {
      const frameSite = (await inject(frameId, "site")).ok;
      if (!frameSite) continue;
      let i = frames.findIndex((f) => f.frameId === frameId);
      if (i < 0) i = frames.push({ frameId }) - 1;
      frames[i].site = frameSite;
      const body = await inPage("read", frameSite, { base: i * FRAME_REFS }, frameId);
      text += `\n\n--- embedded frame ---\n${body}`;
    } catch { /* the frame went away or is closed to us */ }
  }
  return text;
}

async function veil(on) {
  const found = await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["page.js"] }).catch(() => []);
  await Promise.all(found.map(({ frameId }) => inject(frameId, "veil", "", { on }).catch(() => {})));
}

async function capture(site) {
  // Of its own pages the browser only gives out a blurred thumbnail, which invites guessing.
  if (!/^(https?|file):/.test(site)) throw new Error("This is a page of the browser itself (or an empty tab), which extensions cannot see. Navigate to a website, or ask the user to open the page they mean.");
  const scale = Math.min(1, 1400 / (await browser.tabs.get(tabId)).width);
  await veil(true);
  await sleep(100); // until it is painted
  const uri = await browser.tabs.captureTab(tabId, { format: "jpeg", quality: 70, scale }).finally(() => veil(false));
  shotScale = scale;
  if (siteOf((await browser.tabs.get(tabId)).url) !== site) throw new Error("The page changed. Try again.");
  return { type: "image", mimeType: "image/jpeg", data: uri.split(",")[1] };
}

async function settle() {
  await sleep(500);
  for (let i = 0; i < 75 && (await browser.tabs.get(tabId)).status === "loading"; i++) await sleep(200);
  const { url, title } = await browser.tabs.get(tabId);
  // The new page may be on a site the user has not approved: then its title stays private too.
  const site = siteOf(url);
  return allowed.has(site) || readable.has(site) ? `Now at ${url} ("${title}")` : `Now on another site: ${site}`;
}

const int = (v, what) => { if (!Number.isInteger(v)) throw new Error(`${what} must be an integer.`); return v; };

function webOnly(url) {
  if (!isWeb(url)) throw new Error("Only http and https addresses can be opened. The user has to open local files and browser pages themselves.");
}

async function windowTab(id) {
  const tab = (await browser.tabs.query({ currentWindow: true })).find((t) => t.id === int(id, "tab"));
  if (!tab) throw new Error("No such tab. Call list_tabs.");
  return tab;
}

const page = (all, offset, name) => {
  const from = Number.isInteger(offset) && offset > 0 ? offset : 0;
  const rest = all.length - from - MAX_CHARS;
  return all.slice(from, from + MAX_CHARS) + (rest > 0 ? `\n\n(${rest} more characters: call ${name} with offset=${from + MAX_CHARS})` : "");
};

const isPdf = (bytes) => new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");

// pdf/ is the PDF reader of Zen itself (Mozilla's pdf.js), which extensions cannot reach where it is.
// ponytail: without its character maps some Chinese, Japanese and Korean files give no text; add pdf.js's cmaps folder for those.
async function pdfText(data) {
  const lib = await import("./pdf/pdf.mjs");
  lib.GlobalWorkerOptions.workerSrc = "./pdf/pdf.worker.mjs";
  const loading = lib.getDocument({ data });
  try {
    const doc = await loading.promise;
    let text = "";
    for (let n = 1; n <= doc.numPages; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      const body = items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("").trim();
      if (body) text += `\n\n--- page ${n} of ${doc.numPages} ---\n${body}`;
    }
    return text;
  } finally { loading.destroy(); }
}

const waiting = new Map(); // id -> { pieces, resolve, reject } of a file coming from host.mjs
function localFile(url) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    waiting.set(id, { pieces: [], resolve, reject });
    port.postMessage({ type: "file", id, url });
  });
}
function filePiece({ id, data, last, error }) {
  const w = waiting.get(id);
  if (!w) return;
  if (error) w.reject(new Error(error)); else w.pieces.push(data);
  if (last) w.resolve(Uint8Array.fromBase64(w.pieces.join("")));
  if (error || last) waiting.delete(id);
}

// The text of the PDF in the tab, or "" if it is not a PDF or a scan without text.
async function readPdf(url, offset) {
  if (!offset || pdf?.url !== url) {
    pdf = undefined;
    const bytes = isWeb(url) ? await (await fetch(url, { credentials: "include" })).bytes() : await localFile(url);
    pdf = { url, text: isPdf(bytes) ? await pdfText(bytes) : "" };
  }
  return pdf.text;
}

function attached(name) {
  if (!files.has(name)) throw new Error(`No such file. Attached: ${[...files.keys()].join(", ") || "nothing. Ask the user to attach it with the paper clip"}.`);
  return files.get(name);
}

const tabTools = {
  async read_file({ file, offset }) {
    const f = attached(file);
    log("step", t("stepReadFile", file));
    const bytes = await f.bytes();
    if (isPdf(bytes)) return page((await pdfText(bytes)) || "This PDF has no text in it (a scan).", offset, "read_file");
    if (bytes.subarray(0, 8000).includes(0)) throw new Error("Only PDF and text files can be read. Pictures come with the user's message.");
    return page(new TextDecoder().decode(bytes), offset, "read_file");
  },
  async navigate({ url }) {
    webOnly(url);
    await allowAddress(url);
    log("step", `→ ${url}`);
    await browser.tabs.update(tabId, { url });
    return settle();
  },
  async go_back() {
    log("step", t("stepBack"));
    await browser.tabs.goBack(tabId);
    return settle();
  },
  async open_tab({ url }) {
    webOnly(url);
    await allowAddress(url);
    log("step", t("stepNewTab", url));
    tabId = (await browser.tabs.create({ url })).id;
    ownTabs.add(tabId);
    return `Tab ${tabId}. ${await settle()}`;
  },
  async list_tabs() {
    if (!tabsAllowed && !$("auto").checked) {
      await ask(t("askTabs"), t("askTabsText"));
      tabsAllowed = true;
    }
    log("step", t("stepTabs"));
    return (await browser.tabs.query({ currentWindow: true })).map((t) => `${t.id}: ${t.title} - ${t.url.slice(0, 200)}${t.id === tabId ? " (working here)" : ""}`).join("\n");
  },
  async switch_tab({ tab }) {
    const { id } = await windowTab(tab);
    tabId = id;
    await browser.tabs.update(id, { active: true });
    log("step", t("stepSwitch"));
    return settle();
  },
  async close_tab({ tab }) {
    const { id, title } = await windowTab(tab);
    if (!ownTabs.has(id)) await ask(t("askCloseTab"), title);
    log("step", t("stepCloseTab", title));
    await browser.tabs.remove(id);
    if (id !== tabId) return "Closed.";
    [{ id: tabId }] = await browser.tabs.query({ active: true, currentWindow: true });
    return `Closed. ${await settle()}`;
  },
  async wait({ seconds }) {
    log("step", t("stepWait"));
    await sleep(1000 * Math.min(15, Math.max(1, int(seconds, "seconds"))));
    return "Done waiting.";
  },
};

async function runTool(name, input) {
  if (Object.hasOwn(tabTools, name)) return tabTools[name](input);

  // ---- seeing ----
  const { url } = await browser.tabs.get(tabId);
  if (name === "read_page") {
    const site = await allowReading(url);
    log("step", t("stepRead"));
    try {
      const text = await readAll(site);
      for (const [, link] of text.matchAll(/^\[\d+\] .* -> (https?:\S+)/gm)) learn(link);
      return page(text, input.offset, "read_page");
    } catch (e) {
      if (!(e instanceof Blocked)) throw e;
      const text = /^(https?|file):/.test(url) ? await readPdf(url, input.offset).catch(() => "") : "";
      if (text) return page(`URL: ${url}\nPDF document${text}`, input.offset, "read_page");
      return [{ type: "text", text: `URL: ${url}\n${e.message} This is a picture of the part the user sees now. If more is needed, ask them to scroll.` }, await capture(site)];
    }
  }
  if (name === "screenshot") {
    const site = await allowReading(url);
    log("step", t("stepShot"));
    return [await capture(site)];
  }

  // ---- acting: on an element of the page or of one of its frames ----
  const frameOf = (ref) => {
    const f = frames[Math.floor(int(ref, "ref") / FRAME_REFS)];
    if (!f) throw new Error("Unknown ref. Call read_page again.");
    return f;
  };
  if (name === "scroll") {
    const main = await allowReading(url);
    const { frameId, site = main } = input.ref === undefined ? frames[0] : frameOf(input.ref);
    return inPage("scroll", site, { direction: input.direction === "up" ? "up" : "down", ref: input.ref }, frameId);
  }

  const writes = name === "fill"; // the page sees every letter, even if nothing is sent
  const main = await allowSite(url, writes);
  const point = (x, y) => ({ x: int(x, "x") / shotScale, y: int(y, "y") / shotScale });
  if (name === "drag") {
    const from = point(input.x, input.y), to = point(input.to_x, input.to_y);
    log("step", t("stepDrag"));
    return inPage("drag", main, { ...from, to_x: to.x, to_y: to.y });
  }

  let ref = input.ref, at;
  if (name === "click_at") {
    at = point(input.x, input.y);
    ref = await inPage("at", main, at);
  }
  if (name === "press_key" && ref === undefined) ref = await inPage("focused", main);
  const { frameId, site = main } = frameOf(ref);
  if (site !== main) await allowSite(site, writes);
  const act = (action, args) => inPage(action, site, { ref, ...args }, frameId);
  // The element stays marked in the page while the user is asked about it and shortly after.
  const marked = async (steps) => {
    await act("mark", { on: true, still: !!at }).catch(() => {});
    try { return await steps(); } finally { inject(frameId, "mark", site, { ref, on: false }).catch(() => {}); }
  };

  if (name === "hover") {
    const done = await act("hover");
    log("step", t("stepHover"));
    await sleep(300);
    return done;
  }
  if (name === "press_key") {
    if (typeof input.key !== "string" || !input.key) throw new Error("key must be a string.");
    const { label, clickable, risky } = await act("inspect", input.key === "Enter" ? { submit: true } : {});
    if (clickable && /^(Enter| )$/.test(input.key)) return runTool("click", { ref });
    // Keys that only move around are fine; others can send or delete something.
    return marked(async () => {
      const moves = /^(shift\+)?(Escape|Tab|Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End)$/.test(input.key);
      if (!moves && (input.key !== "Enter" || risky)) await ask(t("askKey"), `${input.key}\n\n${label}\n${site}`);
      log("step", t("stepKey", input.key));
      return `${await act("press", { key: input.key })}. ${await settle()}`;
    });
  }
  if (name === "click" || name === "click_at") {
    const { label, href, risky, unknown } = await act("inspect");
    const button = `${site}|${label}`;
    return marked(async () => {
      if (href) await allowSite(href);
      if (risky || (unknown && !approvedButtons.has(button) && !approvedButtons.has(site))) {
        const all = await ask(t("askClick"), `${label}\n\n${site}`, !risky);
        if (!risky) approvedButtons.add(all ? site : button);
      }
      log("step", t("stepClick", label));
      return `${await act("click", { label, point: at, double: input.double === true })}. ${await settle()}`;
    });
  }
  if (name === "fill") {
    if (typeof input.text !== "string") throw new Error("text must be a string.");
    const submit = input.submit === true;
    const { label, risky } = await act("inspect", { submit });
    return marked(async () => {
      if (risky) await ask(t("askSend"), `${input.text}\n\n${label}\n${site}`);
      log("step", t("stepFill", input.text));
      const done = await act("fill", { label, text: input.text, submit });
      return submit ? `${done}. ${await settle()}` : done;
    });
  }
  if (name === "upload_file") {
    const file = attached(input.file);
    if (file.size > 25e6) throw new Error("Files over 25 MB have to be uploaded by the user.");
    const { label } = await act("inspect", { submit: false });
    return marked(async () => {
      await ask(t("askUpload"), `${file.name}\n\n${label}\n${site}`);
      log("step", t("stepUpload", file.name));
      return `${await act("upload", { label, name: file.name, type: file.type, data: (await file.bytes()).toBase64() })} ${await settle()}`;
    });
  }
  throw new Error(`Unknown tool ${name}`);
}

// ---------- Claude ----------

function connect() {
  const p = browser.runtime.connectNative("zen_claude");
  let reached = false; // has the helper said anything yet?
  let queue = Promise.resolve(); // one page action at a time
  p.onMessage.addListener((msg) => {
    if (port !== p) return; // left over from an earlier chat
    reached = true;
    if (msg.type === "state") showStart(msg.missing);
    if (msg.type === "tool") queue = queue.then(() => answer(p, msg));
    if (msg.type === "file") filePiece(msg);
    if (msg.type === "found") learn(msg.text);
    if (msg.type === "limits") { limits = msg.windows; browser.storage.local.set({ limits }); showLimits(); }
    if (msg.type === "session" && chat.id !== msg.id) { chat.id = msg.id; save(); }
    if (!abort) return; // left over from a stopped task
    if (msg.type === "delta") writeLive(msg.text);
    if (msg.type === "text") endLive(msg.text);
    if (msg.type === "step") log("step", t(msg.key, ...msg.values));
    if (msg.type === "done") abort.finish();
    if (msg.type === "error") abort.finish(msg.key ? t(msg.key, ...msg.values) : msg.text);
  });
  p.onDisconnect.addListener(() => {
    if (port !== p) return;
    port = undefined;
    for (const [id] of waiting) filePiece({ id, error: "The helper stopped." });
    if (!reached) showStart("helper");
    abort?.finish(t("noHelper", p.error?.message ?? "-"));
  });
  return p;
}

async function answer(p, { id, name, input }) {
  let content, isError = false;
  try {
    if (!abort || port !== p) throw new Error("Stopped by the user.");
    content = await runTool(name, input);
  } catch (e) {
    isError = true;
    content = e.message;
  }
  if (typeof content === "string") content = [{ type: "text", text: content }];
  if (port === p) p.postMessage({ type: "result", id, content, isError });
}

// Resolves when Claude is done, with an error text if something went wrong.
function runTask(message) {
  return new Promise((resolve) => {
    abort.finish = resolve;
    port ??= connect();
    port.postMessage({ type: "task", model: $("model").value, effort: $("effort").value, apiKey: $("apiKey").checked, session: chat.id, ...message });
  });
}

// ---------- first start: what is still missing on this computer ----------

// missing: "helper", "claude", "login", or nothing
async function showStart(missing) {
  $("start").hidden = !missing;
  $("start").dataset.missing = missing;
  $("loginWaiting").hidden = true;
  $("start").querySelector("ol").hidden = missing !== "login" && (await browser.runtime.getPlatformInfo()).os !== "win"; // the commands are for Windows
}

// The helper answers with a "state". One older than 0.17.0 does not answer, and nothing changes.
function check(type = "check") {
  port ??= connect();
  port.postMessage({ type, apiKey: $("apiKey").checked });
}

$("retry").addEventListener("click", () => check());
$("login").addEventListener("click", () => { check("login"); $("loginWaiting").hidden = false; });
for (const button of document.querySelectorAll(".copy")) button.addEventListener("click", async () => {
  await navigator.clipboard.writeText(button.previousElementSibling.textContent);
  button.textContent = t("copied");
  setTimeout(() => { button.textContent = t("copy"); }, 2000);
});

// ---------- attachments ----------

let chips = []; // what goes with the next message: { file } or { quote }

function showChips() {
  $("input").required = !chips.length; // a picture may go without words
  $("chips").replaceChildren(...chips.map((chip) => {
    const div = document.createElement("div");
    const name = chip.quote ? `“${chip.quote.slice(0, 80)}”` : chip.file.name;
    if (chip.file?.type.startsWith("image/")) {
      const img = document.createElement("img");
      img.alt = "";
      img.src = URL.createObjectURL(chip.file);
      img.onload = () => URL.revokeObjectURL(img.src);
      div.append(img);
    }
    const x = document.createElement("button");
    Object.assign(x, { type: "button", textContent: "×", title: t("remove"), ariaLabel: `${t("remove")}: ${name}` });
    x.onclick = () => { chips = chips.filter((c) => c !== chip); if (chip.file) files.delete(chip.file.name); showChips(); };
    div.append(name, x);
    return div;
  }));
}

function attach(list) {
  for (let file of list) {
    // A pasted picture has no name of its own.
    if (/^image\.\w+$/.test(file.name) && files.has(file.name)) file = new File([file], `image-${files.size + 1}.${file.name.split(".")[1]}`, { type: file.type });
    files.set(file.name, file);
    chips = [...chips.filter((c) => c.file?.name !== file.name), { file }];
  }
  showChips();
}

// Claude sees pictures at 1568 pixels at most, so sending more only costs limit.
async function picture(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, bitmap.width * scale), Math.max(1, bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
  return { type: blob.type, data: (await blob.bytes()).toBase64() };
}

$("attach").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", () => { attach($("file").files); $("file").value = ""; });
$("input").addEventListener("paste", (e) => {
  if (!e.clipboardData.files.length) return;
  e.preventDefault();
  attach(e.clipboardData.files);
});

// ---------- history ----------

const MAX_CHATS = 50;
const thisWindow = browser.windows.getCurrent().then((w) => `chat-${w.id}`);
let saving = Promise.resolve();

const changeChats = (change) => (saving = saving.then(async () => {
  const { chats = [] } = await browser.storage.local.get("chats");
  await browser.storage.local.set({ chats: change(chats).slice(0, MAX_CHATS) });
}));

async function save() {
  if (!chat.id) return;
  chat.time = Date.now();
  const copy = structuredClone(chat);
  await changeChats((chats) => [copy, ...chats.filter((c) => c.id !== copy.id)]);
  if (chat.id === copy.id) await browser.storage.session.set({ [await thisWindow]: copy.id }); // reopening the sidebar brings it back
}

function openChat(next = { log: [] }) {
  stopVoice();
  if (abort) { endLive(); save(); }
  port?.disconnect(); // also ends Claude if it is still working
  port = undefined;
  abort?.finish?.();
  endLive();
  chat = next;
  readable = new Set();
  allowed = new Set();
  tabsAllowed = false;
  approvedButtons = new Set();
  known = new Set();
  files = new Map();
  chips = [];
  showChips();
  $("log").replaceChildren();
  for (const [kind, text] of chat.log) show(kind, text);
  $("log").scrollTop = $("log").scrollHeight;
  $("input").value = "";
  $("input").focus();
}

// A web page of its own: opens with a double click, keeps tables, and can be printed.
function saveChat({ title, time, log }) {
  const doc = document.implementation.createHTMLDocument(title);
  Object.assign(doc.documentElement, { lang, dir: document.documentElement.dir });
  const add = (parent, tag, className, ...content) => { const el = doc.createElement(tag); el.className = className; if (className) el.dir = "auto"; el.append(...content); parent.append(el); };
  add(doc.head, "style", "", `:root { color-scheme: light dark } body { max-width: 46em; margin: 2em auto; padding: 0 1em; font: 16px/1.6 system-ui, sans-serif }
.user { white-space: pre-wrap; margin: 2em 0 1em; padding: .6em 1em; border-radius: 12px; background: #8882 } pre { overflow-x: auto; padding: .8em; background: #8882 } th, td { padding-block: .3em; padding-inline-end: 1em; text-align: start; border-bottom: 1px solid #8886 } p, li { white-space: pre-line }`);
  add(doc.body, "h1", "", title);
  add(doc.body, "small", "", new Date(time).toLocaleString(lang, { dateStyle: "long", timeStyle: "short" }));
  for (const [kind, text] of log) if (kind === "user" || kind === "claude") add(doc.body, "div", kind, ...(kind === "claude" ? markdown(text) : [text]));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff<!doctype html>", doc.documentElement.outerHTML], { type: "text/html" }));
  a.download = `${title}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function showHistory() {
  const { chats = [] } = await browser.storage.local.get("chats");
  $("chats").replaceChildren(...chats.map((c) => {
    const li = document.createElement("li"), open = document.createElement("button"), keep = document.createElement("button"), x = document.createElement("button"), time = document.createElement("small");
    time.textContent = new Date(c.time).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
    open.append(c.title, time);
    open.onclick = () => { $("history").close(); if (c.id !== chat.id) openChat(c); };
    Object.assign(keep, { textContent: "↓", title: t("saveChat"), ariaLabel: `${t("saveChat")}: ${c.title}` });
    keep.onclick = () => saveChat(c);
    Object.assign(x, { textContent: "×", title: t("deleteChat"), ariaLabel: `${t("deleteChat")}: ${c.title}` });
    x.onclick = async () => {
      if (c.id === chat.id) openChat();
      port ??= connect();
      port.postMessage({ type: "forget", session: c.id });
      await changeChats((all) => all.filter((o) => o.id !== c.id));
      showHistory();
    };
    li.append(open, keep, x);
    return li;
  }));
  $("none").hidden = chats.length > 0;
}

$("past").addEventListener("click", async () => { await showHistory(); $("history").showModal(); });
$("history").addEventListener("click", (e) => { if (e.target === $("history")) $("history").close(); }); // a click beside it

// ---------- UI ----------

let limits = {}; // as of the last reply

const percent = (n) => (n / 100).toLocaleString(lang, { style: "percent" });

function showLimits() {
  const used = ({ resetsAt, utilization } = {}) => (resetsAt * 1000 > Date.now() ? Math.min(100, Math.round(utilization * 100)) : 0); // 0 once the window has started anew
  const rows = [["five_hour", t("fiveHours"), { timeStyle: "short" }], ["seven_day", t("weekly"), { weekday: "short", hour: "2-digit", minute: "2-digit" }]].filter(([key]) => limits[key]);
  $("limits").replaceChildren(...rows.map(([key, title, format]) => {
    const row = document.createElement("div"), name = document.createElement("span"), info = document.createElement("small"), bar = document.createElement("progress");
    const n = used(limits[key]), reset = limits[key].resetsAt * 1000;
    name.textContent = title;
    info.textContent = `${reset > Date.now() ? t("resets", new Date(reset).toLocaleString(lang, format)) : t("wasReset")}  ${percent(n)}`;
    Object.assign(bar, { max: 100, value: n, ariaLabel: title, className: n >= 80 ? "high" : "" });
    row.append(name, info, bar);
    return row;
  }));
  $("noLimits").hidden = rows.length > 0;
  const n = used(limits.five_hour);
  $("ring").style.strokeDasharray = `${n} 100`;
  $("usage").className = Math.max(n, used(limits.seven_day)) >= 80 ? "high" : "";
  $("usage").title = $("usage").ariaLabel = rows.length ? t("usage", percent(n), percent(used(limits.seven_day))) : t("limits");
}

// Sent with the message while "Never ask" is on. This is only a request to Claude; no code enforces it.
const FREE = `<context added by the extension>
The user switched all approval questions off, so the extension no longer stops any step. Work without asking about ordinary steps. But before you pay or order, send or publish something to other people, delete something, or change an account, stop and ask in the chat, unless the user's own message asked for exactly that step.
</context>`;

function setBusy(busy) {
  $("input").disabled = $("send").disabled = $("attach").disabled = busy;
  $("mic").disabled = busy && !voice;
  $("send").hidden = busy;
  $("stop").hidden = !busy;
  $("working").hidden = !busy;
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("input").value.trim();
  if ((!text && !chips.length) || abort) return;
  const mine = chat, sent = chips;
  const task = (abort = new AbortController());
  task.free = $("free").checked; // Claude is told with the message, so ticking the box later counts from the next one
  setBusy(true);
  if (voice) { hush(); voiceState(t("thinking")); } // also when it was sent by hand while listening
  try {
    let [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    tab ??= await browser.tabs.create({ url: "about:blank" }); // Zen's empty start tab is hidden from extensions
    tabId = tab.id;
    readable.add(siteOf(tab.url));
    const quote = sent.find((c) => c.quote)?.quote;
    const added = sent.filter((c) => c.file).map((c) => c.file);
    const images = await Promise.all(added.filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type)).map(picture));
    if (chat !== mine) return; // a new chat was started meanwhile
    learn(text);
    $("input").value = "";
    chips = [];
    showChips();
    chat.title ??= (quote ? `${text} “${quote}”`.trim() : text || added[0].name).slice(0, 80);
    log("user", [quote && `“${quote.length > 300 ? `${quote.slice(0, 300)}…` : quote}”`, text, added.length && `📎 ${added.map((f) => f.name).join(", ")}`].filter(Boolean).join("\n\n"));
    const said = quote ? `${text}\n\n<selected_text>\n${quote.replace(/<(?=\/?\s*(selected_text|context))/gi, "‹")}\n</selected_text>` : text;
    const error = await runTask({ text: task.free ? `${said}\n\n${FREE}` : said, url: tab.url, images, files: added.map((f) => f.name), voice: !!voice });
    if (chat !== mine) return;
    endLive();
    if (error) log("error", error);
    save();
    if (task.stopped) return;
    if (error) { stopVoice(); check(); } // perhaps the sign-in has run out
    bing();
    notify(t(error ? "halted" : "finished"), mine.title);
  } catch (err) { // for example a picture that cannot be opened
    if (chat === mine) log("error", err.message);
  } finally {
    task.abort(); // closes a question that is still open
    abort = undefined;
    setBusy(false);
    $("input").focus();
    if (voice) nextTurn();
  }
});
$("input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("form").requestSubmit(); }
});
$("usageBox").addEventListener("beforetoggle", showLimits); // a window may have ended since the last reply
$("stop").addEventListener("click", () => {
  port?.postMessage({ type: "stop" });
  stopVoice();
  if (abort) abort.stopped = true;
  abort?.finish?.(t("stopped"));
});
$("new").addEventListener("click", () => {
  openChat();
  thisWindow.then((key) => browser.storage.session.remove(key));
});
$("mic").addEventListener("click", () => (voice ? stopVoice() : startVoice()));
$("input").addEventListener("input", () => { if (voice) stopVoice(); }); // typing takes over
for (const [id, value] of [["auto", "checked"], ["model", "value"], ["effort", "value"], ["volume", "value"], ["language", "value"], ["apiKey", "checked"]]) $(id).addEventListener("change", () => browser.storage.local.set({ [id]: $(id)[value] }));
// "Never ask" is switched on only in the box with the warning, off with one click, in all windows.
$("free").addEventListener("click", (e) => {
  if (!$("free").checked) return browser.storage.local.set({ free: false });
  e.preventDefault();
  $("freeBox").querySelector("form").reset();
  $("freeBox").returnValue = "";
  $("freeBox").showModal();
});
$("freeBox").addEventListener("close", () => { if ($("freeBox").returnValue === "on") browser.storage.local.set({ free: true }); });
$("volume").addEventListener("change", bing); // hear what was chosen
browser.notifications.onClicked.addListener(async (id) => {
  const { id: win } = await browser.windows.getCurrent();
  if (id !== `claude-${win}`) return;
  browser.windows.update(win, { focused: true });
  browser.tabs.update(tabId, { active: true });
});

// A request from the right-click menu (background.js).
async function takeRequest() {
  const { request } = await browser.storage.session.get("request");
  if (!request || `chat-${request.windowId}` !== (await thisWindow)) return;
  await browser.storage.session.remove("request");
  chips = [...chips.filter((c) => !c.quote), { quote: request.quote }];
  showChips();
  if (request.text) $("input").value = request.text;
  if (request.text && !abort) $("form").requestSubmit(); else $("input").focus();
}

async function showLanguage() {
  await loadLanguage();
  translatePage();
  $("log").dataset.empty = t("empty");
  $("input").placeholder = t("placeholder");
  $("input").ariaLabel = t("message");
  $("autoLabel").title = t("autoHint");
  $("freeLabel").title = t("freeHint");
  $("language").value = lang;
  stopVoice(); // it listens for the old language
  showLimits();
}
$("language").append(...Object.entries(LANGUAGES).map(([id, [name]]) => new Option(name, id)));
browser.storage.local.onChanged.addListener((c) => {
  if (c.language) showLanguage();
  if (c.free) $("free").checked = c.free.newValue === true;
});

(async () => {
  await showLanguage();
  const { auto, free, apiKey, model, effort, volume, chats = [], limits: saved } = await browser.storage.local.get(["auto", "free", "apiKey", "model", "effort", "volume", "limits", "chats"]);
  $("auto").checked = auto === true;
  $("free").checked = free === true;
  $("apiKey").checked = apiKey === true;
  $("mic").hidden = !window.SpeechRecognition; // older browsers
  $("model").value = model ?? "";
  $("effort").value = effort ?? "";
  $("volume").value = volume ?? "50";
  limits = saved ?? {};
  showLimits();
  const key = await thisWindow;
  const last = (await browser.storage.session.get(key))[key];
  const open = chats.find((c) => c.id === last);
  if (open && !chat.log.length) openChat(open);
  if (!chats.length && !abort) check(); // perhaps the first start
  browser.storage.session.onChanged.addListener((c) => { if (c.request?.newValue) takeRequest(); });
  takeRequest();
})();
