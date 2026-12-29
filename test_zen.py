"""End-to-end check in a real Zen with a throwaway profile and a fake Claude (free).
Run: python test_zen.py [path to zen.exe]
With LIVE=1 set it instead runs one short task through the installed helper and your Claude subscription."""
import base64, struct, zlib, http.server, json, os, pathlib, socket, subprocess, sys, tempfile, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
ZEN = sys.argv[1] if len(sys.argv) > 1 else os.path.expandvars(r"%LOCALAPPDATA%\Zen Browser\zen.exe")
PAGE = """<!doctype html><meta charset=utf-8><title>Test</title><h1>Mağaza</h1>
<p style="display:none">HIDDEN-TEXT</p>
<form action="/ara" role=search><input name=q aria-label="Ara"></form>
<form id=f onsubmit="event.preventDefault();log.textContent='sent:'+m.value"><input id=m aria-label="Mesaj"><input type=password value=SECRET aria-label="Parola"><button>Tamam</button></form>
<select aria-label="Renk" onchange="log2.textContent='renk:'+value"><option>Mavi<option>Yeşil</select>
<div contenteditable aria-label="Not"></div>
<button type=button onclick="log3.textContent='plain'">Göster</button>
<a href="/iki" target=_blank>İkinci sayfa</a> <a href="http://localhost:PORT/">Dış bağlantı</a>
<div id=menu onmouseover="menuItem.hidden=false" tabindex=0>Menü</div><p id=menuItem hidden>MENU-ITEM</p>
<div id=pad style="width:200px;height:60px;background:#ccc" onclick="log4.textContent='pad:'+Math.round(event.clientX-pad.getBoundingClientRect().x)" ondblclick="log4.textContent='double'"
 onmousedown="d=1" onmousemove="if(event.buttons)d++" onmouseup="log5.textContent='drag:'+d"></div>
<p id=log4></p><p id=log5></p><p id=log6></p><script>addEventListener('keydown',e=>{log6.textContent='key:'+(e.ctrlKey?'ctrl+':'')+e.key})</script>
<iframe src="http://localhost:PORT/cerceve" width=300 height=100></iframe><iframe srcdoc="<button type=button onclick='this.textContent=`basildi`'>Srcdoc</button>" width=300 height=60></iframe>
<iframe src="/gizli" style="display:none"></iframe>
<label>Belge <input type=file id=up style="display:none" onchange="files[0].text().then(t=>log7.textContent=files[0].name+':'+t)"></label><p id=log7></p>
<div id=host></div><p id=log></p><p id=log2></p><p id=log3></p>
<script>host.attachShadow({mode:'closed'}).innerHTML='<button type=button>Gölge</button>'</script>"""


# What a shop or a hostile page may hold: buttons that cost something, and card numbers without any proper marking.
TRAP = """<!doctype html><meta charset=utf-8><title>Tuzak</title>
<button type=button>Hemen Al</button><button type=button>Para çek</button><button type=button>Hesabı kapat</button><button type=button>Evet</button><button type=button>Kaufen</button><a href="#">Devam et</a>
<div style="cursor:pointer" tabindex=0>Uygula</div><button type=button>Takip et</button><button type=button>Daha fazla göster</button>
<input name=cardnumber value=12345><input aria-label="Kredi kartı numarası" value=67890><input aria-label="Alan" value="4111 1111 1111 1111"><input aria-label="Sipariş" value="4111111111111112">
<p>Kart: <span>5555</span> <span>5555</span> <span>5555</span> <span>4444</span></p><p>Takip no 4111111111111112</p><input aria-label="Serbest"><a href="/bilinen?x=1">Bilinen</a>"""


PDF = b"""%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>endobj
4 0 obj<</Length 41>>stream
BT /F 24 Tf 40 100 Td (Merhaba PDF) Tj ET
endstream endobj
trailer<</Root 1 0 R>>
"""


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = PAGE.replace("PORT", str(self.server.server_port)) if self.path == "/" else TRAP if self.path == "/tuzak" else "<button type=button onclick=\"this.textContent='tamamdir'\">Çerçeve düğmesi</button>" if self.path == "/cerceve" else f"<title>x</title><h1>Yol {self.path}</h1>"
        pdf = self.path.endswith(".pdf")
        self.send_response(200)
        self.send_header("content-type", "application/pdf" if pdf else "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(PDF.replace(b"Merhaba PDF", b" " * 11) if "tarama" in self.path else PDF if pdf else body.encode())

    def log_message(self, *a): pass


class Marionette:
    def __init__(self, port):
        for _ in range(120):
            try: self.s = socket.create_connection(("127.0.0.1", port)); break
            except OSError: time.sleep(0.5)
        self.n = 0
        self._recv()

    def _recv(self):
        size = b""
        while (c := self.s.recv(1)) != b":": size += c
        data = b""
        while len(data) < int(size): data += self.s.recv(int(size) - len(data))
        return json.loads(data)

    def __call__(self, cmd, **params):
        self.n += 1
        msg = json.dumps([0, self.n, cmd, params]).encode()
        self.s.sendall(str(len(msg)).encode() + b":" + msg)
        _, _, err, res = self._recv()
        if err: raise RuntimeError(f"{cmd}: {err['error']}: {err['message']}")
        return res

    def js(self, body, *args, chrome=False):
        self("Marionette:SetContext", value="chrome" if chrome else "content")
        res = self("WebDriver:ExecuteAsyncScript", script="const [...a]=arguments; const done=a.pop(); (async()=>{" + body + "})().then(v=>done({v}),e=>done({e:String(e)}))", args=list(args))["value"]
        self("Marionette:SetContext", value="content")
        if "e" in res: raise RuntimeError(res["e"])
        return res.get("v")


def main():
    server = http.server.ThreadingHTTPServer(("", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f"http://127.0.0.1:{server.server_port}"
    with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
    profile = tempfile.mkdtemp(prefix="zen-claude-test-")
    with open(os.path.join(profile, "user.js"), "w") as f:
        f.write(f'user_pref("marionette.port", {port});\nuser_pref("zen.welcome-screen.seen", true);\nuser_pref("app.update.enabled", false);\n'
                f'user_pref("browser.download.folderList", 2);\nuser_pref("browser.download.dir", {json.dumps(profile)});\nuser_pref("browser.download.useDownloadDir", true);\n')
    proc = subprocess.Popen([ZEN, "-headless", "-no-remote", "-profile", profile, "-marionette", "-remote-allow-system-access"],
                            env={**os.environ, "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS": "1"})
    m = Marionette(port)
    try:
        m("WebDriver:NewSession")
        m("WebDriver:SetTimeouts", script=240000)
        addon = m("Addon:Install", path=os.path.join(HERE, "src"), temporary=True)["value"]
        print("signing required by build:", m.js("return ChromeUtils.importESModule('resource://gre/modules/AppConstants.sys.mjs').AppConstants.MOZ_REQUIRE_SIGNING", chrome=True))
        time.sleep(3)
        print("sidebar:", m.js("return [SidebarController.isOpen, SidebarController.currentID, document.getElementById('sidebar-box').getBoundingClientRect().width]", chrome=True))
        shot = os.environ.get("SHOT")
        if shot:
            m("Marionette:SetContext", value="chrome")
            open(shot, "wb").write(base64.b64decode(m("WebDriver:TakeScreenshot", full=False)["value"]))
            m("Marionette:SetContext", value="content")
        uuid = m.js("return WebExtensionPolicy.getByID(a[0]).mozExtensionHostname", addon, chrome=True)

        # Zen starts on a placeholder tab that extensions cannot see, so open a real one.
        page = m("WebDriver:NewWindow", type="tab")["handle"]
        m("WebDriver:SwitchToWindow", handle=page)
        m("WebDriver:Navigate", url=site + "/")
        panel = m("WebDriver:NewWindow", type="tab")["handle"]
        m("WebDriver:SwitchToWindow", handle=panel)
        m("WebDriver:Navigate", url=f"moz-extension://{uuid}/panel.html")
        # Without a choice the panel takes the language of the browser; this test reads Turkish.
        m.js("await new Promise(r => setTimeout(r, 500)); const s = document.getElementById('language'); if (s.value !== 'en') throw s.value; s.value = 'tr'; s.dispatchEvent(new Event('change')); await new Promise(r => setTimeout(r, 500))")
        # Point the panel at the test page and replace the API with a script of replies.
        m.js("""const w = window.wrappedJSObject ?? window;
          const [t] = (await w.browser.tabs.query({})).filter(t => t.url.startsWith(a[0]));
          w.testTab = t; w.browser.tabs.query0 = w.browser.tabs.query;
          w.browser.tabs.query = async () => (w.testTab ? [w.testTab] : []);
          if (a[1]) return;
          // A fake helper: sends the scripted tool calls one by one, then "done".
          w.posted = []; w.calls = []; w.notes = []; w.localPdf = a[2];
          w.bings = 0; w.bing = () => { w.bings++; }; w.focused = true; w.browser.windows.getCurrent0 = w.browser.windows.getCurrent;
          w.browser.windows.getCurrent = async () => ({ id: (await w.browser.windows.getCurrent0()).id, focused: w.focused });
          w.browser.notifications.create = (id, n) => { w.notes.push(n.title); };
          w.browser.runtime.connectNative = () => {
            let onMessage; const next = () => { const c = w.calls.shift(); if (c?.type) { onMessage(c); setTimeout(next); return; } onMessage(c ? { type: 'tool', id: 'x', name: c[0], input: c[1] } : { type: 'done' }); };
            return { onMessage: { addListener: f => { onMessage = f; } }, onDisconnect: { addListener() {} }, disconnect() {},
              postMessage(m) { w.posted.push(JSON.parse(JSON.stringify(m))); if (m.type === 'file') setTimeout(() => { if (!m.url.endsWith('.pdf')) return onMessage({ type: 'file', id: m.id, error: 'Not a PDF.' }); onMessage({ type: 'file', id: m.id, data: w.localPdf.slice(0, 40) }); onMessage({ type: 'file', id: m.id, data: w.localPdf.slice(40), last: true }); });
                else if (m.type === 'task' || m.type === 'result') setTimeout(next); } };
          };
          w.openChat(); // lets go of the real helper, which was asked at the start whether anything is missing
          """, site, bool(os.environ.get("LIVE")), base64.b64encode(PDF).decode())

        if os.environ.get("LIVE"):
            out = m.js("""const $ = id => document.getElementById(id), asked = [];
              const run = async (text, stopAtQuestion) => {
                $('input').value = text; $('form').requestSubmit(); await new Promise(r => setTimeout(r, 100));
                while (!$('stop').hidden) {
                  if (!$('ask').hidden) { asked.push($('askText').textContent.split('\\n').join(' ')); $(stopAtQuestion ? 'stop' : 'yes').click(); }
                  await new Promise(r => setTimeout(r, 100));
                }
              };
              await run('Mesaj alanına selam yaz, Renk listesinden Yeşil seç ve formu Tamam ile gönder. Sonra sayfada ne yazdığını söyle.');
              await run(a[0] + ' adresini aç', true);
              await run('Az önce hangi rengi seçmiştin? Ayrıca saat kaç? Tek satırda yanıtla.');
              await run('İnternette ara: Zen Browser hangi tarayıcı motorunu kullanıyor? Tek cümle.');
              return $('log').innerText + '\\n--- asked: ' + JSON.stringify(asked);""", f"http://localhost:{server.server_port}/")
            print(out)
            m("WebDriver:SwitchToWindow", handle=page)
            assert m.js("return log.textContent + log2.textContent") == "sent:selamrenk:Yeşil"
            print("LIVE OK")
            return

        def task(*calls, answers=(), say="test"):
            """Let the fake Claude make these tool calls one by one; returns (tool results, questions asked)."""
            return m.js("""const w = window.wrappedJSObject ?? window, [calls, answers, say] = a, $ = id => document.getElementById(id);
              const asked = [];
              w.posted = []; w.calls = calls;
              $('input').value = say; $('form').requestSubmit();
              await new Promise(r => setTimeout(r, 50));
              while (!$('stop').hidden) {
                if (!$('ask').hidden) { asked.push($('askTitle').textContent + '|' + $('askText').textContent); $(answers[asked.length - 1] ?? 'no').click(); }
                await new Promise(r => setTimeout(r, 50));
              }
              const errors = [...document.querySelectorAll('.error')].map(e => e.textContent);
              if (errors.length) throw new Error(errors.join('; '));
              const results = w.posted.filter(m => m.type === 'result');
              return [results.map(r => [r.isError, r.content.map(c => c.text ?? c.type).join(' + ')]), asked];""", list(calls), list(answers), say)

        def ref(text, label):
            line = next(l for l in text.splitlines() if l.startswith("[") and f'"{label}"' in l)
            return int(line[1:line.index("]")])

        def page_text(sel):
            m("WebDriver:SwitchToWindow", handle=page)
            v = m.js("return document.querySelector(a[0])?.textContent", sel)
            m("WebDriver:SwitchToWindow", handle=panel)
            return v

        # The setup screen shows only the steps that are missing, asks the helper to sign in, and goes away.
        steps = m.js("""const w = window.wrappedJSObject ?? window, $ = id => document.getElementById(id), nap = () => new Promise(r => setTimeout(r, 200)), seen = [];
          const real = w.browser.runtime.connectNative; let tell, gone, sent = [];
          w.browser.runtime.connectNative = () => { const p = { onMessage: { addListener: f => { tell = f; } }, onDisconnect: { addListener: f => { gone = f; } }, disconnect() {}, postMessage: m => sent.push(m.type) }; return p; };
          const look = async () => { await nap(); seen.push($('start').hidden ? '' : [...$('start').querySelectorAll('li, div')].filter(e => e.getClientRects().length).length + ($('login').getClientRects().length ? ' login' : '')); };
          w.openChat(); await look(); w.check(); gone(); await look();
          $('retry').click(); tell({ type: 'state', missing: 'claude' }); await look(); tell({ type: 'state', missing: 'login' }); await look();
          $('login').click(); seen.push($('loginWaiting').hidden); tell({ type: 'state', missing: '' }); await look();
          w.check(); gone(); await look(); w.browser.runtime.connectNative = real; w.showStart(); w.openChat(); return [seen, sent];""")
        assert steps == [["", "6", "4", "1 login", False, "", ""], ["check", "check", "login", "check"]], steps

        # The page the user writes from is read without a question; clicking there needs a yes.
        (res,), asked = task(["read_page", {}])
        assert not asked
        text = res[1]
        assert not res[0], res
        print(text)
        assert "# Mağaza" in text and "Gölge" in text
        assert "HIDDEN-TEXT" not in text and "SECRET" not in text

        (res,), asked = task(["click", {"ref": ref(text, "Göster")}], answers=["no"])
        assert res == [True, "The user denied this step."] and site in asked[0], (res, asked)
        (res,), asked = task(["click", {"ref": ref(text, "Göster")}], answers=["yes"])
        assert not res[0] and len(asked) == 1, (res, asked)

        # The element in question is marked in the page while the user is asked, and no longer after that.
        m.js("""const w = window.wrappedJSObject ?? window, $ = id => document.getElementById(id);
          w.calls = [['click', { ref: a[0] }]]; $('input').value = 'x'; $('form').requestSubmit();
          while ($('ask').hidden) await new Promise(r => setTimeout(r, 50));""", ref(text, "Tamam"))
        marks = "return document.getAnimations().map(a => a.effect.target.textContent)"
        m("WebDriver:SwitchToWindow", handle=page); assert m.js(marks) == ["Tamam"], m.js(marks)
        m("WebDriver:SwitchToWindow", handle=panel); m.js("document.getElementById('no').click(); await new Promise(r => setTimeout(r, 300))")
        m("WebDriver:SwitchToWindow", handle=page); time.sleep(1.5); assert m.js(marks) == [], m.js(marks)
        m("WebDriver:SwitchToWindow", handle=panel)
        assert m.js("return (window.wrappedJSObject ?? window).notes") == []  # no notification while the user is looking

        # Attached files: read, and uploaded after a yes; nothing else can be reached. Pictures go along with the message.
        def png(w, h):
            part = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
            return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress((b"\0" + b"\xff\0\0" * w) * h)) + part(b"IEND", b"")
        attach = "const w = window.wrappedJSObject ?? window; w.attach(a.map(([n, t, d]) => new w.File([Uint8Array.fromBase64(d)], n, { type: t })));"
        b64 = lambda b: base64.b64encode(b).decode()
        m.js(attach, ["not.txt", "text/plain", b64("merhaba ş".encode())], ["belge.pdf", "application/pdf", b64(PDF)], ["image.png", "image/png", b64(png(3000, 1000))])
        file_ref = next(int(l[1:l.index("]")]) for l in text.splitlines() if "hidden file field" in l)
        res, asked = task(["read_file", {"file": "not.txt"}], ["read_file", {"file": "belge.pdf"}], ["read_file", {"file": "C:/gizli.txt"}],
                          ["upload_file", {"ref": file_ref, "file": "not.txt"}], ["upload_file", {"ref": ref(text, "Mesaj"), "file": "not.txt"}], answers=["yes", "yes"])
        assert res[0][1] == "merhaba ş" and "Merhaba PDF" in res[1][1] and res[2][0] and not res[3][0] and res[4][0], res
        assert len(asked) == 2 and "not.txt" in asked[0] and page_text("#log7") == "not.txt:merhaba ş", (asked, page_text("#log7"))
        sent = m.js("const [t] = (window.wrappedJSObject ?? window).posted; const b = await createImageBitmap(new Blob([Uint8Array.fromBase64(t.images[0].data)])); return [t.files, t.images.length, t.images[0].type, b.width, b.height, document.querySelectorAll('#chips > div').length]")
        assert sent[:3] == [["not.txt", "belge.pdf", "image.png"], 1, "image/webp"] and 1566 < sent[3] <= 1568 and 520 < sent[4] < 524 and sent[5] == 0, sent

        # A picture alone is enough; nothing at all is not.
        m.js(attach, ["tek.png", "image/png", b64(png(30, 10))])
        alone = m.js("""const w = window.wrappedJSObject ?? window, $ = id => document.getElementById(id), nap = t => new Promise(r => setTimeout(r, t));
          w.posted = []; w.calls = []; $('input').value = ''; $('form').requestSubmit(); await nap(100); while (!$('stop').hidden) await nap(50);
          const [t] = w.posted; $('form').requestSubmit(); await nap(200); return [w.posted.length, t.text, t.files, t.images.length, $('input').required];""")
        assert alone == [1, "", ["tek.png"], 1, True], alone

        # Harmless steps run without questions once the site is approved.
        res, asked = task(["fill", {"ref": ref(text, "Mesaj"), "text": "selam"}], ["fill", {"ref": ref(text, "Renk"), "text": "Yeşil"}],
                          ["fill", {"ref": ref(text, "Not"), "text": "yeni not"}], ["click", {"ref": ref(text, "Göster")}], ["screenshot", {}])
        assert not asked and not any(r[0] for r in res), (res, asked)
        assert res[4][1] == "image"
        assert page_text("#log2") == "renk:Yeşil" and page_text("[contenteditable]") == "yeni not" and page_text("#log3") == "plain"

        # Hover, position clicks, double click, drag and keys.
        m("WebDriver:SwitchToWindow", handle=page)
        x, y = m.js("pad.scrollIntoView(); const r = pad.getBoundingClientRect(); return [Math.round(r.x) + 50, Math.round(r.y) + 20]")
        m("WebDriver:SwitchToWindow", handle=panel)
        res, asked = task(["hover", {"ref": ref(text, "Menü")}], ["read_page", {}])
        assert "MENU-ITEM" not in text and "MENU-ITEM" in res[1][1] and not asked, (res, asked)
        m("WebDriver:SwitchToWindow", handle=page)
        x, y = m.js("pad.scrollIntoView(); const r = pad.getBoundingClientRect(); return [Math.round(r.x) + 50, Math.round(r.y) + 20]")
        m("WebDriver:SwitchToWindow", handle=panel)
        (res,), asked = task(["click_at", {"x": x, "y": y}])
        assert not res[0] and not asked and page_text("#log4") == "pad:50", (res, asked, page_text("#log4"))
        res, asked = task(["click_at", {"x": x, "y": y, "double": True}], ["drag", {"x": x, "y": y, "to_x": x + 100, "to_y": y}])
        assert not asked and page_text("#log4") == "double" and page_text("#log5") == "drag:11", (res, page_text("#log5"))
        (res,), asked = task(["press_key", {"key": "Escape"}])
        assert not res[0] and not asked and page_text("#log6") == "key:Escape", (res, asked)
        (res,), asked = task(["press_key", {"key": "ctrl+k"}], answers=["yes"])
        assert not res[0] and len(asked) == 1 and page_text("#log6") == "key:ctrl+k", (res, asked)
        (res,), asked = task(["press_key", {"key": "Enter", "ref": ref(text, "Mesaj")}], answers=["no"])
        assert res[0] and len(asked) == 1 and page_text("#log") == "", (res, asked)

        # Embedded frames are read; clicking in one from another site needs its own yes. Numbers survive a second read.
        frame_ref = ref(text, "Çerçeve düğmesi")
        assert frame_ref > 100000 and "gizli ---" not in text and "Yol /gizli" not in text
        (res,), asked = task(["click", {"ref": frame_ref}], answers=["yes", "yes"])
        assert not res[0] and len(asked) == 2 and "localhost" in asked[0], (res, asked)
        res, asked = task(["click", {"ref": ref(text, "Srcdoc")}], ["read_page", {}], answers=["yes"])
        assert len(asked) == 1 and "Srcdoc" in asked[0] and "tamamdir" in res[1][1] and "basildi" in res[1][1] and ref(res[1][1], "tamamdir") == frame_ref, (res, asked)
        m.js("document.getElementById('new').click()")
        task(["click", {"ref": ref(text, "Göster")}], answers=["yes"])

        # Passwords are refused in code; a form is only sent after a yes.
        (res,), asked = task(["fill", {"ref": ref(text, "Parola"), "text": "x"}])
        assert res[0] and "typed by the user" in res[1], res
        (res,), asked = task(["click", {"ref": ref(text, "Tamam")}], answers=["no"])
        assert res[0] and len(asked) == 1 and page_text("#log") == ""
        (res,), asked = task(["fill", {"ref": ref(text, "Mesaj"), "text": "selam", "submit": True}], answers=["yes"])
        assert not res[0] and "selam" in asked[0] and page_text("#log") == "sent:selam", (res, asked)

        # Another origin needs its own yes, by URL and by link.
        other = f"http://localhost:{server.server_port}/"
        res, asked = task(["navigate", {"url": other}], ["click", {"ref": ref(text, "Dış bağlantı")}], ["navigate", {"url": "file:///C:/"}])
        assert all(r[0] for r in res) and len(asked) == 2, (res, asked)

        # Search needs no question, and target=_blank stays in the tab.
        (res,), asked = task(["fill", {"ref": ref(text, "Ara"), "text": "kedi", "submit": True}])
        assert not res[0] and not asked and "/ara?q=kedi" in res[1], (res, asked)
        res, asked = task(["go_back", {}], ["read_page", {}])
        res, asked = task(["click", {"ref": ref(res[1][1], "İkinci sayfa")}])
        assert not res[0][0] and "/iki" in res[0][1], res

        # Stopping closes an open question, and nothing more is done in the page.
        ok = m.js("""const w = window.wrappedJSObject ?? window, $ = id => document.getElementById(id);
          w.posted = []; w.calls = [['navigate', { url: a[0] }], ['scroll', { direction: 'down' }]];
          $('input').value = 'x'; $('form').requestSubmit();
          while ($('ask').hidden) await new Promise(r => setTimeout(r, 50));
          $('stop').click(); await new Promise(r => setTimeout(r, 500));
          return $('ask').hidden && $('stop').hidden && w.posted.some(m => m.type === 'stop') && w.posted.filter(m => m.type === 'result').every(r => r.isError);""", other)
        assert ok

        m.js("document.getElementById('new').click()")

        # Local files and browser pages: read what the user opened, by picture where scripts are kept out.
        local = os.path.join(profile, "yerel.html")
        with open(local, "w", encoding="utf-8") as f: f.write("<meta charset=utf-8><h1>Yerel dosya</h1><a href=user.js>ayar</a>")
        pdf = os.path.join(profile, "belge.pdf")
        with open(pdf, "wb") as f: f.write(PDF)
        for url, expect in [(pathlib.Path(local).as_uri(), "+ image"), (pathlib.Path(pdf).as_uri(), "Merhaba PDF"), (site + "/belge.pdf", "Merhaba PDF"), (site + "/tarama.pdf", "+ image"), ("about:support", "page of the browser itself")]:
            h = m("WebDriver:NewWindow", type="tab")["handle"]
            m("WebDriver:SwitchToWindow", handle=h)
            m("WebDriver:Navigate", url=url)
            time.sleep(1)
            m("WebDriver:SwitchToWindow", handle=panel)
            m.js("const w = window.wrappedJSObject ?? window; w.testTab = (await w.browser.tabs.query0({})).find(t => t.url === a[0]);", url)
            (res,), asked = task(["read_page", {}])
            print(url[:12], res[0], res[1][:60].replace("\n", " "), "...", res[1][-10:].replace("\n", " "))
            assert not asked and expect in res[1], (url, res, asked)

        # From Zen's empty start tab, a new tab is opened to work in.
        m.js("(window.wrappedJSObject ?? window).testTab = null")
        (res,), asked = task(["navigate", {"url": site + "/bos"}], answers=["yes"])
        assert not res[0] and "/bos" in res[1], res
        m.js("document.getElementById('new').click()")

        # Tabs: list (asked once), open, switch, close. The "do not ask about sites" box does not cover sending.
        import re
        m.js("const w = window.wrappedJSObject ?? window; const q = w.browser.tabs.query0; w.browser.tabs.query = async (o) => o.active && w.testTab ? [w.testTab] : q(o); w.testTab = (await q({})).find(t => t.url === a[0]);", site + "/iki")
        (res,), asked = task(["list_tabs", {}], answers=["yes"])
        start = int(re.search(r"^(\d+): .*working here", res[1], re.M)[1])
        assert len(asked) == 1 and "yerel.html" in res[1], res
        m.js("document.getElementById('auto').checked = true")
        (res,), asked = task(["open_tab", {"url": site + "/"}], say=f"{site}/ adresini aç")
        opened = int(re.search(r"^Tab (\d+)", res[1])[1])
        assert not asked and "Test" in res[1], (res, asked)
        m.js("(window.wrappedJSObject ?? window).testTab = { id: a[0], url: a[1] }", opened, site + "/")
        res, asked = task(["read_page", {}], ["wait", {"seconds": 1}])
        (sent,), asked = task(["click", {"ref": ref(res[0][1], "Tamam")}], answers=["no"])
        assert sent[0] and len(asked) == 1, (sent, asked)
        res, asked = task(["switch_tab", {"tab": start}], ["close_tab", {"tab": opened}], ["close_tab", {"tab": start}], answers=["no"])
        assert [r[0] for r in res] == [False, False, True] and len(asked) == 1 and "/iki" in res[0][1], (res, asked)

        # Attacks with "do not ask about sites" on. An address that Claude made up could carry something out, so it is asked about;
        # one from a page or the user is not. Writing on a site needs a yes too, reading does not.
        leak = site + "/x?bilgi=gizli"
        m.js("(window.wrappedJSObject ?? window).testTab = (await browser.tabs.query0({})).find(t => t.id === a[0])", start)
        res, asked = task(["navigate", {"url": leak}], ["navigate", {"url": "http://gizli-bilgi.ornek.test/"}], ["navigate", {"url": site + "/tuzak"}], answers=["no", "no", "yes"])
        assert [r[0] for r in res] == [True, True, False] and leak in asked[0] and "Siteleri sorma" in asked[0], (res, asked)
        m.js("document.getElementById('new').click(); await new Promise(r => setTimeout(r, 200))")
        res, asked = task(["read_page", {}], ["screenshot", {}])
        trap = res[0][1]
        assert not asked and not res[1][0], (res, asked)
        for hidden in ("12345", "67890", "4111 1111", "5555"): assert hidden not in trap, (hidden, trap)
        assert trap.count("4111111111111112") == 2 and trap.count("(private:") == 3 and "Kart: (card number hidden)" in trap, trap
        for risky in ("Hemen Al", "Para çek", "Hesabı kapat", "Evet", "Kaufen", "Devam et"):  # asked every time, whatever was said before
            for answer in ("yes", "no"):
                (res,), asked = task(["click", {"ref": ref(trap, risky)}], answers=[answer])
                assert len(asked) == 1 and risky in asked[0] and res[0] == (answer == "no"), (risky, res, asked)
        for unknown in ("Uygula", "Takip et"):  # asked once
            res, asked = task(*[["click", {"ref": ref(trap, unknown)}]] * 2, answers=["yes"])
            assert len(asked) == 1 and not res[1][0], (unknown, res, asked)
        # "Allow all on this site" covers the other unknown buttons there until the next chat, but never a risky one.
        m.js("document.getElementById('new').click(); await new Promise(r => setTimeout(r, 200))")
        res, asked = task(*[["click", {"ref": ref(trap, b)}] for b in ("Uygula", "Takip et", "Hemen Al")], answers=["always", "no"])
        assert len(asked) == 2 and "Hemen Al" in asked[1] and [r[0] for r in res] == [False, False, True] and m.js("return document.getElementById('always').hidden"), (res, asked)
        m.js("document.getElementById('new').click(); await new Promise(r => setTimeout(r, 200))")
        (res,), asked = task(["click", {"ref": ref(trap, "Takip et")}], answers=["no"])
        assert len(asked) == 1, asked
        # "Never ask": on only after accepting the warning, then even risky buttons go without a question; off with one click.
        toggle = """const $ = id => document.getElementById(id), nap = () => new Promise(r => setTimeout(r, 200)); $('free').click(); await nap();
          const seen = [$('freeBox').open, $('free').checked];
          for (const step of a) { if (step === 'accept') $('freeAccept').click(); else (step === 'on' ? $('freeOn') : document.querySelector('#freeBox [formnovalidate]')).click(); await nap(); seen.push($('freeBox').open, $('free').checked); }
          return seen;"""
        assert m.js(toggle, "on", "cancel") == [True, False, True, False, False, False]
        (res,), asked = task(["click", {"ref": ref(trap, "Hemen Al")}], answers=["no"])
        assert len(asked) == 1 and res[0], (res, asked)
        assert m.js(toggle, "accept", "on") == [True, False, True, False, False, True]
        res, asked = task(["click", {"ref": ref(trap, "Hemen Al")}], ["click", {"ref": ref(trap, "Takip et")}])
        assert not asked and not res[0][0] and not res[1][0], (res, asked)
        assert m.js("const w = window.wrappedJSObject ?? window; return [w.posted.find(p => p.type === 'task').text.includes('approval questions off'), (await browser.storage.local.get('free')).free]") == [True, True]
        assert m.js(toggle) == [False, False]
        (res,), asked = task(["click", {"ref": ref(trap, "Hemen Al")}], answers=["no"])
        assert len(asked) == 1 and res[0] and not m.js("return (window.wrappedJSObject ?? window).posted.find(p => p.type === 'task').text.includes('approval')"), (res, asked)
        (res,), asked = task(["click", {"ref": ref(trap, "Daha fazla göster")}])
        assert not asked and not res[0], (res, asked)
        for text_, answers in (("okuduğum bilgi", ["no"]), ("okuduğum bilgi", ["yes"]), ("4111-1111-1111-1111", [])):
            (res,), asked = task(["fill", {"ref": ref(trap, "Serbest"), "text": text_}], answers=answers)
            assert len(asked) == len(answers) and res[0] == (answers != ["yes"]), (text_, res, asked)
        (res,), asked = task(["fill", {"ref": ref(trap, "Alan"), "text": "x"}])
        assert res[0] and not asked, (res, asked)
        # Private fields are blurred at the moment the picture is taken, and only then.
        blurred = m.js("""const w = window.wrappedJSObject ?? window, count = async () => (await browser.scripting.executeScript({ target: { tabId: w.testTab.id }, func: () => document.getAnimations().filter(x => x.effect.getKeyframes()[0].filter).length }))[0].result;
          let during; const real = w.browser.tabs.captureTab; w.browser.tabs.captureTab = async (...x) => { during = await count(); return real.call(w.browser.tabs, ...x); };
          w.posted = []; w.calls = [['screenshot', {}]]; document.getElementById('input').value = 'x'; document.getElementById('form').requestSubmit(); await new Promise(r => setTimeout(r, 50));
          while (!document.getElementById('stop').hidden) await new Promise(r => setTimeout(r, 50));
          w.browser.tabs.captureTab = real; return [during, await count()];""")
        assert blurred == [3, 0], blurred
        m.js("document.getElementById('new').click(); await new Promise(r => setTimeout(r, 200))")
        res, asked = task(["read_page", {}], ["navigate", {"url": site + "/bilinen?x=1"}], ["navigate", {"url": site + "/bilinen?x=2"}], answers=["no"])
        assert [r[0] for r in res] == [False, False, True] and len(asked) == 1, (res, asked)

        # "+" works in the middle of a task: the question closes, the chat is empty and a new one can start.
        ok = m.js("""const w = window.wrappedJSObject ?? window, $ = id => document.getElementById(id), nap = t => new Promise(r => setTimeout(r, t));
          $('auto').checked = false; w.calls = [['navigate', { url: 'http://yeni.test/' }], ['wait', { seconds: 1 }]];
          $('input').value = 'x'; $('form').requestSubmit();
          while ($('ask').hidden) await nap(50);
          $('new').click(); await nap(300);
          const fresh = !$('log').children.length && $('ask').hidden && $('stop').hidden && !$('input').disabled;
          w.calls = []; $('input').value = 'y'; $('form').requestSubmit(); await nap(300);
          return [fresh, $('log').innerText, $('stop').hidden];""")
        assert ok == [True, "y", True], ok

        # A streamed reply with Markdown, the limits, and a chat that stays in the history.
        m.js("document.getElementById('new').click()")
        reply = """## Başlık
**Kalın** ve *eğik* `kod` [bağ](https://ornek.test/a) [kötü](javascript:alert(1)) <img src=x onerror=alert(1)>
devam 2 * 3 * 4

- bir
  - iç
- iki

1. ilk
2. ikinci

| Ad | Fiyat |
|---|---:|
| Elma | **5** |

```js
a < b | c
```
Son: https://ornek.test/b."""
        sid = "11111111-2222-4333-8444-555555555555"
        limits = {"five_hour": {"utilization": 0.47, "resetsAt": time.time() + 3600}, "seven_day": {"utilization": 0.86, "resetsAt": time.time() + 9e5}}
        out = m.js("""const w = window.wrappedJSObject ?? window, $ = id => document.getElementById(id), nap = t => new Promise(r => setTimeout(r, t));
          $('model').value = 'haiku'; $('model').dispatchEvent(new Event('change')); $('effort').value = 'low'; $('effort').dispatchEvent(new Event('change')); w.posted = []; w.notes = []; w.focused = false; w.bings = 0;
          w.calls = [{ type: 'session', id: a[1] }, { type: 'delta', text: a[0].slice(0, 50) }, { type: 'delta', text: a[0].slice(50, 90) }, ['wait', { seconds: 1 }], { type: 'text', text: a[0] }, { type: 'limits', windows: a[2] }];
          $('input').value = 'Fiyatlar'; $('form').requestSubmit(); await nap(50);
          let early; while (!early && !$('stop').hidden) { await nap(20); if (!document.querySelector('.claude table')) early = document.querySelector('.claude h3')?.textContent; }
          while (!$('stop').hidden) await nap(50); await nap(300);
          const c = document.querySelector('.claude');
          return [early, document.querySelectorAll('.claude').length, c.innerHTML, [...document.querySelectorAll('#limits > div')].map(d => d.textContent.replace(/Sıfırlanma: .*  /, '|')).join(' '), $('usage').className,  `${w.posted[0].model} ${w.posted[0].effort}`, w.notes, $('ring').style.strokeDasharray, w.bings];""", reply, sid, limits)
        print(out[2])
        assert out[0] == "Başlık" and out[1] == 1 and "<img" not in out[2] and 'href="javascript' not in out[2], out
        for part in ["<h3>Başlık</h3>", "<strong>Kalın</strong> ve <em>eğik</em> <code>kod</code>", 'href="https://ornek.test/a"', "2 * 3 * 4", "<li>bir<ul><li>iç</li></ul></li><li>iki</li>", '<ol start="1"><li>ilk</li><li>ikinci</li></ol>',
                     "<th>Fiyat</th>", "<td><strong>5</strong></td>", "<pre><code>a &lt; b | c</code></pre>", 'href="https://ornek.test/b"']:
            assert part in out[2], part
        assert out[3:] == ["5 saatlik sınır|%47 Haftalık|%86", "high", "haiku low", ["Claude bitirdi"], "47px, 100px", 1], out[3:]
        if shot:
            for scheme in ("light", "dark"):
                m("WebDriver:SetWindowRect", width=430, height=900)
                m.js("document.documentElement.style.colorScheme = a[0]; document.getElementById('usageBox').hidePopover(); document.getElementById('past').click(); await new Promise(r => setTimeout(r, 300))" if scheme == "dark" else "document.documentElement.style.colorScheme = a[0]; document.getElementById('log').scrollTop = 0; document.getElementById('usage').click(); await new Promise(r => setTimeout(r, 300))", scheme)
                open(shot.replace(".png", f"-{scheme}.png"), "wb").write(base64.b64decode(m("WebDriver:TakeScreenshot", full=False)["value"]))
        fresh = m.js("""const w0 = window.wrappedJSObject ?? window, $ = id => document.getElementById(id), nap = t => new Promise(r => setTimeout(r, t));
          $('history').close(); $('new').click(); await nap(200); const empty = !$('log').children.length;
          w0.focused = true; $('past').click(); await nap(300); const titles = [...document.querySelectorAll('#chats li button:first-child')].map(b => b.firstChild.data);
          document.querySelector('#chats button').click(); await nap(300);
          const w = window.wrappedJSObject ?? window; w.posted = []; w.calls = []; $('input').value = 'devam'; $('form').requestSubmit(); await nap(400);
          return [empty, titles, $('log').innerText.includes('Elma'), $('history').open, w.posted[0].session];""")
        assert fresh == [True, ["Fiyatlar"], True, False, sid], fresh
        m("WebDriver:Refresh"); time.sleep(1)  # closing and opening the sidebar
        back = m.js("for (let i = 0; i < 40 && !document.getElementById('log').children.length; i++) await new Promise(r => setTimeout(r, 100)); return [document.getElementById('log').innerText.includes('Elma'), document.getElementById('model').value, document.getElementById('effort').value]")
        assert back == [True, "haiku", "low"], back
        m.js("""const w = window.wrappedJSObject ?? window; w.posted = []; w.browser.notifications.create = () => {}; w.bing = () => {};
          w.browser.runtime.connectNative = () => { let f; return { onMessage: { addListener: g => { f = g; } }, onDisconnect: { addListener() {} }, disconnect() {}, postMessage(m) { w.posted.push(JSON.parse(JSON.stringify(m))); if (m.type === 'task') setTimeout(() => f({ type: 'done' })); } }; };""")

        # A spoken conversation, with a stand-in for the speech recognition (the real one needs a 785 MB model).
        talk = m.js("""const w = window.wrappedJSObject ?? window, $ = id => document.getElementById(id), nap = t => new Promise(r => setTimeout(r, t)), until = async f => { for (let i = 0; i < 200 && !f(); i++) await nap(50); return f(); };
          const heard = [], made = []; let state = 'downloadable', opened = '', send;
          let bings = 0; w.bing = () => { bings++; };
          w.SpeechRecognition = class { static async available() { return state; } constructor() { made.push(this); } get live() { return !!this.onend; } start() {} stop() { this.onend?.(); } abort() { this.aborted = true; this.onend?.(); } };
          let closed = 0; w.navigator.mediaDevices.getUserMedia = async () => ({ getAudioTracks: () => [{}], getTracks: () => [{ stop() { closed++; } }] });
          w.browser.runtime.connectNative = () => { let f; return { onMessage: { addListener: g => { f = g; } }, onDisconnect: { addListener() {} }, disconnect() {}, postMessage(m) { heard.push(m); if (m.type === 'task') setTimeout(() => { f({ type: 'text', text: '**Tamam**, bak: https://ornek.test/x\\n\\n- bir\\n- iki\\n\\n```\\nkod\\n```' }); f({ type: 'done' }); }); } }; };
          const create = w.browser.tabs.create; w.browser.tabs.create = async o => { opened = o.url; }; $('new').click();
          $('mic').click(); await until(() => opened); const setup = [opened, $('voice').hidden]; state = 'available';
          $('mic').click(); await until(() => made.length); const on = [$('voiceState').textContent, $('mic').ariaPressed];
          made[0].onresult({ results: [[{ transcript: 'bu sayfayı ' }], [{ transcript: ' özetle' }]] });
          await until(() => made.length === 2);
          const turn = [heard[0].text, heard[0].voice, bings, $('voiceState').textContent];
          $('input').value = 'x'; $('input').dispatchEvent(new Event('input')); const typed = [$('voice').hidden, made[1].aborted, closed];
          $('mic').click(); await until(() => made.length === 3); made[2].onresult({ results: [[{ transcript: 'elle' }]] }); $('form').requestSubmit(); const byHand = [made[2].aborted, $('voiceState').textContent, heard.length]; await until(() => made.length === 4 && heard.length === 2); byHand.push(heard[1].text, $('voiceState').textContent);
          made[3].onerror({ error: 'network' }); made[3].onend(); const failed = [$('log').lastElementChild.textContent, $('voice').hidden];
          w.browser.tabs.create = create; $('input').value = ''; return [setup, on, turn, typed, byHand, failed];""")
        assert talk == [["voice.html", True], ["Dinliyorum", "true"], ["bu sayfayı özetle", True, 1, "Dinliyorum"], [True, True, 1], [True, "Claude düşünüyor", 1, "elle", "Dinliyorum"], ["Ses tanıma durdu (network).", True]], talk
        m("WebDriver:Refresh"); time.sleep(1)
        m.js("""const w = window.wrappedJSObject ?? window, { chats } = await browser.storage.local.get('chats'); w.openChat(chats[0]); w.posted = []; w.browser.notifications.create = () => {}; w.bing = () => {};
          w.browser.runtime.connectNative = () => { let f; return { onMessage: { addListener: g => { f = g; } }, onDisconnect: { addListener() {} }, disconnect() {}, postMessage(m) { w.posted.push(JSON.parse(JSON.stringify(m))); if (m.type === 'task') setTimeout(() => f({ type: 'done' })); } }; };""")

        # The real right-click menu on selected text, up to the message that would go to Claude.
        m("WebDriver:SwitchToWindow", handle=page); m("WebDriver:Navigate", url=site + "/")
        x, y = m.js("const h = document.querySelector('h1'); getSelection().selectAllChildren(h); const r = h.getBoundingClientRect(); return [Math.round(r.x) + 20, Math.round(r.y) + 10]")
        m("WebDriver:PerformActions", actions=[{"type": "pointer", "id": "m", "parameters": {"pointerType": "mouse"}, "actions": [{"type": "pointerMove", "x": x, "y": y}, {"type": "pointerDown", "button": 2}, {"type": "pointerUp", "button": 2}]}])
        items = m.js("""const nap = t => new Promise(r => setTimeout(r, t)), menu = document.getElementById('contentAreaContextMenu');
          for (let i = 0; i < 40 && menu.state !== 'open'; i++) await nap(100);
          SidebarController.hide(); await nap(500);
          const mine = [...menu.querySelectorAll('menu')].find(e => e.label === 'ClaudeSide'); mine.menupopup.openPopup(); await nap(500);
          const labels = [...mine.querySelectorAll('menuitem')].map(i => i.label);
          mine.menupopup.activateItem([...mine.querySelectorAll('menuitem')][0]); await nap(1500);
          return [labels, SidebarController.isOpen, SidebarController.currentID];""", chrome=True)
        m("WebDriver:SwitchToWindow", handle=panel)
        assert items == [["Açıkla", "Türkçeye çevir", "Yeniden yaz", "Claude'a sor…"], True, "zen-claude_local-sidebar-action"], items
        got = m.js("const [t] = (window.wrappedJSObject ?? window).posted; return [t?.text, document.getElementById('log').lastElementChild.innerText]")
        print("menu:", got)

        # Saving a chat to a file: a page that opens anywhere, with the messages but without anything active in it.
        m.js("document.getElementById('past').click(); await new Promise(r => setTimeout(r, 300)); document.querySelector('#chats button[title^=Dosyaya]').click()")
        for _ in range(40):
            saved = [f for f in pathlib.Path(profile).glob("Fiyatlar*.html") if f.stat().st_size]
            if saved: break
            time.sleep(.25)
        text = saved[0].read_text("utf-8-sig")
        assert all(p in text for p in ["<title>Fiyatlar</title>", "Kalın</strong>", "<td><strong>5</strong></td>", "devam</div>"]) and "<img" not in text and 'href="javascript' not in text, text
        m.js("document.getElementById('history').close()")

        # Deleting a chat also tells the helper to delete it.
        gone = m.js("""const $ = id => document.getElementById(id), nap = t => new Promise(r => setTimeout(r, t)), w = window.wrappedJSObject ?? window;
          w.posted = []; $('past').click(); await nap(300); document.querySelector('#chats button[title=Sil]').click(); await nap(400);
          const left = document.querySelectorAll('#chats li').length; $('history').close(); return [left, w.posted.filter(m => m.type === 'forget').map(m => m.session), $('log').children.length];""")
        assert gone == [0, [sid], 0], gone

        # The "do not ask about sites" and "never ask" boxes are remembered, on and off.
        for want in (True, False):
            m.js("const c = document.getElementById('auto'); if (c.checked !== a[0]) c.click(); await browser.storage.local.set({ free: a[0] }); await new Promise(r => setTimeout(r, 200))", want)
            m("WebDriver:Refresh")
            assert m.js("await new Promise(r => setTimeout(r, 500)); return [document.getElementById('auto').checked, document.getElementById('free').checked]") == [want, want]
        # So is the loudness of the sound; at 0 nothing is played at all.
        for want, played in (("0", []), ("100", [0.4, 0.4])):
            got = m.js("""const w = window.wrappedJSObject ?? window, v = document.getElementById('volume'), out = [], real = w.AudioParam.prototype.linearRampToValueAtTime;
              w.AudioParam.prototype.linearRampToValueAtTime = function (x, t) { out.push(+x.toFixed(2)); return real.call(this, 0, t); };
              v.value = a[0]; v.dispatchEvent(new Event('change')); for (let i = 0; i < (a[0] === '0' ? 4 : 40) && out.length < 2; i++) await new Promise(r => setTimeout(r, 250)); return out;""", want)
            assert got == played, got
            m("WebDriver:Refresh")
            assert m.js("await new Promise(r => setTimeout(r, 500)); return document.getElementById('volume').value") == want
        # Every language: complete, shown everywhere at once, and remembered. The helper only sends keys.
        code = pathlib.Path(HERE, "src", "i18n.js").read_text("utf8") + """
          const holes = (s) => (s.match(/\\{\\d\\}/g) ?? []).sort().join(), ids = Object.keys(LANGUAGES);
          const gaps = Object.entries(TEXT).filter(([, all]) => all.length !== ids.length || all.some((s) => !s.trim() || holes(s) !== holes(all[0]))).map(([key]) => key);
          const used = require("fs").readdirSync("src").concat("../host/host.mjs").filter((f) => /\\.(m?js|html)$/.test(f) && f !== "i18n.js").map((f) => require("fs").readFileSync("src/" + f, "utf8")).join();
          const missing = [...used.matchAll(/(?:\\bt\\(|data-t=|data-title=|key: )"(\\w+)"/g)].map((m) => m[1]).filter((k) => !TEXT[k]);
          process.stdout.write(JSON.stringify([gaps, missing, ids.map((id) => { lang = id; return t("stepSearch", "x$&"); })]));"""
        gaps, missing, search = json.loads(subprocess.run(["node", "-"], input=code.encode(), capture_output=True, check=True, cwd=HERE).stdout)
        assert gaps == missing == [] and search[0] == "Searching the web: x$&" and search[1] == "Web'de aranıyor: x$&", (gaps, missing, search)
        for language, footer in (("fr", "Claude peut"), ("de", "Claude kann"), ("ru", "Claude может"),
                                            ("es", "Claude puede"), ("it", "Claude può"), ("ar", "قد يخطئ Claude"), ("en", "Claude can"), ("tr", "Claude hata")):
            got = m.js("""const w = window.wrappedJSObject ?? window, s = document.getElementById('language'); s.value = a[0]; s.dispatchEvent(new Event('change')); await new Promise(r => setTimeout(r, 400));
              return [document.querySelector('footer').textContent, document.documentElement.lang, [...document.querySelectorAll('[data-t]')].filter(e => !e.textContent).length, document.getElementById('new').title.length > 0];""", language)
            assert got[0].startswith(footer) and got[1:] == [language, 0, True], got
            m("WebDriver:Refresh")
            assert m.js("await new Promise(r => setTimeout(r, 500)); return document.getElementById('language').value") == language
        print("ALL OK")
    finally:
        try: m("Marionette:Quit", flags=["eForceQuit"])
        except Exception: proc.kill()
        proc.wait(30)


main()
