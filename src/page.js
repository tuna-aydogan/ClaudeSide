// Runs in the page, in the extension's isolated world. Injected before every tool call, so it must be idempotent.
globalThis.zenClaude ??= (() => {
  const INTERACTIVE = [
    "a[href]", "button", "input:not([type=hidden])", "textarea", "select", "summary",
    "[contenteditable='']", "[contenteditable=true]", "[onclick]", "[tabindex]:not([tabindex='-1'])",
    ...["button", "link", "checkbox", "radio", "switch", "tab", "option", "menuitem", "combobox", "textbox", "searchbox"].map((r) => `[role=${r}]`),
  ].join(",");
  const BUTTON = "button,[role=button],[role=menuitem],[role=switch],input[type=button],input[type=submit],input[type=reset],input[type=image],[onclick],a[href='#'],a[href^='javascript:']";
  // Always asked about, on links too.
  const RISKY = /(?<!\p{L})(buy|purchase|order|pay|checkout|send|submit|delete|remove|publish|post(?!\p{L})|confirm|transfer|subscribe|unsubscribe|accept|agree|allow|authorize|sign up|register|book(?!mark)|reserve|bid(?!\p{L})|donate|withdraw|close account|deactivate|satın|al(?!\p{L})|sipariş|tamamla|öde|gönder|sil|kaldır|yayınla|paylaş|onay|kabul|izin ver|abone|kaydol|üye ol|havale|bağış|rezerv|para (çek|yatır)|teklif ver|hesabı(mı)? (kapat|dondur)|kaufen|bestellen|(jetzt |be)zahlen|(ab)?senden|abschicken|löschen|entfernen|bestätigen|akzeptieren|zustimmen|buchen|spenden|überweisen|abheben|veröffentlichen|abonnieren|registrieren|kündigen|acheter|payer|commander|envoyer|supprimer|confirmer|accepter|réserver|publier|s.abonner|s.inscrire|retirer|virement|faire un don|compra|pagar|enviar|eliminar|borrar|confirmar|aceptar|reservar|publicar|suscrib|registrarse|donar|retirar|transferir|pedir|acquista|ordina(?!t)|paga(?!\p{L})|invia|elimina|cancella|conferma|accetta|prenota|pubblica(?!\p{L})|iscriviti|registrati|preleva|bonifico|куп|оплат|заказ|отправ|удал|подтверд|принять|соглас|брон|опублик|подпис|зарегистр|перевести|снять|пожертв|شراء|اشتر|ادفع|دفع|إرسال|ارسال|أرسل|ارسل|حذف|احذف|إزالة|ازالة|تأكيد|تاكيد|أكد|اطلب|طلب|نشر|انشر|تحويل|موافق|أوافق|اوافق|قبول|اقبل|تسجيل|سجل|حجز|احجز|تبرع|سحب|سماح|السماح|إغلاق الحساب|إتمام|اتمام)/u;
  // On a button these answer a question we cannot see, so a yes for one is no yes for the next.
  const ANSWER = /^(evet|tamam|olur|devam( et)?|ileri|bitir|yes|ok|okay|continue|proceed|next|finish|done|ja|weiter|fertig|fortfahren|oui|continuer|suivant|terminer|sí|si|sì|continuar?|siguiente|listo|finalizar|avanti|fatto|va bene|да|далее|готово|продолжить|نعم|حسن|متابعة|تابع|التالي|استمرار|تم|إنهاء)(?!\p{L})/u;
  // Buttons that only show something. Any other button is asked about once per site and chat.
  const HARMLESS = /^((daha (fazla|çok)|tümünü|hepsini|devamını|detayları|yorumları|ayrıntıları)( göster| gör| oku)?|göster|gizle|genişlet|daralt|kapat|menü(yü aç)?|ara|filtrele|filtreler|sırala|önceki|sonraki( sayfa)?|geri|yenile|oynat|duraklat|(show|see|view|read|load) (more|all|less|details)|more|show|hide|expand|collapse|close|(open )?menu|search|filters?|sort|previous|back|refresh|play|pause|mute|unmute|mehr( anzeigen| laden)?|alle anzeigen|anzeigen|ausblenden|schließen|menü|suchen?|filtern?|sortieren|zurück|aktualisieren|(afficher|voir) (plus|tout)|afficher|masquer|fermer|menu|rechercher|filtrer|trier|précédent|retour|actualiser|lire|(ver|mostrar|cargar) (más|todo)|mostrar|ocultar|cerrar|menú|buscar|filtrar|ordenar|anterior|atrás|volver|actualizar|(mostra|vedi|carica) (altro|tutto|di più)|mostra|nascondi|chiudi|cerca|filtra|ordina|precedente|indietro|aggiorna|(показать|загрузить) (ещё|еще|всё|все|больше)|ещё|еще|показать|скрыть|закрыть|меню|поиск|найти|фильтры?|сортировка|назад|обновить|عرض( المزيد| الكل)?|المزيد|إظهار|إخفاء|إغلاق|القائمة|بحث|تصفية|فرز|السابق|رجوع|تحديث|تشغيل)$/u;

  const refs = new Map(); // number -> WeakRef(element)
  const ids = new WeakMap(); // element -> number
  let next = 0; // the panel gives every frame its own range

  const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const visible = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const editable = (el) => el.isContentEditable;
  // Passwords and card details: never read out, never filled in.
  const SECRET = /((card|kart\p{L}*|cc)[\s_-]*(no(?!\p{L})|num))|num(é|e)ro de (la )?carte|tarjeta|numero (della )?carta|номер карты|prüfnummer|code de sécurité|código de seguridad|codice di sicurezza|код безопасности|ablaufdatum|fecha de caducidad|(bestätigungs|sicherheits)code|(code|código|codice) de? ?(vérification|verificación|verifica)|codice di verifica|رقم البطاقة|رمز (ال)?(أمان|تحقق|تأكيد)|код (подтверждения|из смс)|cvv|cvc|csc|security[\s_-]*code|güvenlik kodu|son kullanma|expir|(?<!\p{L})(otp|pin|iban|ssn)(?!\p{L})|(sms|onay|doğrulama|verification|one.?time)[\s_-]*(kodu|code)|(t\.?c\.?|vatandaşlık) *(kimlik)? *(no|num)|tckn/u;
  const secret = (el) => el.type === "password" || /(^|\s)(cc-|current-password|new-password|one-time-code)/.test(el.autocomplete ?? "") ||
    (el.matches("input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=image],[type=file],[type=search]),textarea") && (SECRET.test(`${el.name} ${el.id} ${name(el)}`.toLocaleLowerCase("tr")) || SECRET.test(`${el.name} ${el.id} ${name(el)}`.toLowerCase()) || hideCards(el.value) !== el.value));

  // Card numbers standing anywhere in the text: 15 or 16 digits with a correct check digit.
  function hideCards(text) {
    return text.replace(/(?<!\d)[2-6]\d{3}(?:[ -]?\d{4}){2}[ -]?\d{4}(?!\d)|(?<!\d)3[47]\d{2}[ -]?\d{6}[ -]?\d{5}(?!\d)/g, (number) => {
      const sum = [...number.replace(/\D/g, "")].reverse().reduce((total, d, i) => total + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : +d), 0);
      return sum % 10 ? number : "(card number hidden)";
    });
  }

  function refOf(el) {
    if (!ids.has(el)) { ids.set(el, next); refs.set(next++, new WeakRef(el)); }
    return ids.get(el);
  }

  function name(el) {
    const by = clean((el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => id && el.getRootNode().getElementById?.(id)?.textContent).join(" "));
    return hideCards(
      clean(el.getAttribute("aria-label")) || by || clean(el.labels?.[0]?.textContent) ||
      (/^(submit|button|reset)$/.test(el.type) && el.localName === "input" ? clean(el.value) || el.type : "") ||
      clean(el.placeholder) || (editable(el) || el.matches("select,textarea") ? "" : clean(el.innerText)) ||
      clean(el.title) || clean(el.querySelector?.("img[alt]")?.alt) || clean(el.getAttribute("name"))
    ).slice(0, 150);
  }

  function role(el) {
    if (el.getAttribute("role")) return el.getAttribute("role");
    if (el.localName === "a") return "link";
    if (el.localName === "input") return /^(submit|button|reset|image)$/.test(el.type) ? "button" : `input:${el.type}`;
    return editable(el) ? "textbox" : el.localName;
  }

  function describe(el) {
    let s = `${role(el)} "${name(el)}"`;
    if (el.localName === "a") s += ` -> ${el.href.slice(0, 200)}`;
    if (el.localName === "select") s += ` options=${JSON.stringify([...el.options].slice(0, 60).map((o) => clean(o.text)))} selected="${clean(el.selectedOptions[0]?.text)}"`;
    else if (secret(el)) s += " (private: only the user may fill this)";
    else if (/^(checkbox|radio)$/.test(el.type)) s += el.checked ? " checked" : " unchecked";
    else if (el.matches("input,textarea") && !/^(submit|button|reset|image|file)$/.test(el.type) && el.value) s += ` value="${el.value.slice(0, 500)}"`;
    else if (editable(el)) s += ` value="${hideCards(clean(el.innerText)).slice(0, 500)}"`;
    if (el.type === "file" && el.files.length) s += ` files=${JSON.stringify([...el.files].map((f) => f.name))}`;
    for (const a of ["aria-checked", "aria-expanded", "aria-selected"]) if (el.hasAttribute(a)) s += ` ${a.slice(5)}=${el.getAttribute(a)}`;
    if (el.disabled) s += " disabled";
    return s;
  }

  function snapshot() {
    let out = "";
    const line = () => { if (out && !out.endsWith("\n")) out += "\n"; };
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = clean(node.data);
        if (t) out += (out && !/\s$/.test(out) ? " " : "") + t;
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      if (/^(script|style|noscript|template|svg|head)$/.test(el.localName)) return;
      const shows = visible(el);
      // display:contents and custom elements can be box-less while their children are visible
      if (!shows && getComputedStyle(el).display !== "contents") return;
      const block = !/^(inline|contents)$/.test(getComputedStyle(el).display);
      if (block) line();
      if (/^h[1-6]$/.test(el.localName)) out += "#".repeat(+el.localName[1]) + " ";
      if (el.matches(INTERACTIVE)) {
        line();
        out += `[${refOf(el)}] ${describe(el)}\n`;
        if (editable(el) || el.matches("select,textarea,input") || !el.querySelector(INTERACTIVE)) return;
      } else if (el.localName === "img") {
        if (clean(el.alt)) out += ` (image: ${clean(el.alt)})`;
        return;
      } else if (/^i?frame$/.test(el.localName)) {
        out += `\n(iframe ${el.src.slice(0, 200)})\n`; // the panel reads its content separately
        return;
      }
      const root = el.openOrClosedShadowRoot;
      const kids = el.localName === "slot" && el.assignedNodes().length ? el.assignedNodes() : (root ?? el).childNodes;
      for (const kid of kids) walk(kid);
      if (block) line();
    };
    walk(document.body);
    // File fields are often hidden behind a styled button.
    for (const el of document.querySelectorAll("input[type=file]")) if (!visible(el)) out += `\n[${refOf(el)}] ${describe(el)} (hidden file field)`;
    // Here, because a number is often split over several elements. Links are left alone: long numbers in addresses are normal.
    return out.split("\n").map((l) => (/ -> https?:/.test(l) ? l : hideCards(l))).join("\n");
  }

  function get(ref) {
    const el = refs.get(ref)?.deref();
    if (!el?.isConnected) throw new Error(`Element [${ref}] is not on the page any more. Call read_page again.`);
    return el;
  }

  const isSearch = (form) => form.method === "get" && (form.matches("[role=search]") || !!form.querySelector("input[type=search],[role=searchbox],input[name=q],input[name=query],input[name=search],input[name=search_query]"));

  const center = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };

  function mouse(el, type, x, y, more = {}) {
    const init = { bubbles: !/enter$/.test(type), cancelable: true, composed: true, button: 0, clientX: x, clientY: y, ...more };
    return el.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true }) : new MouseEvent(type, init));
  }

  function hoverAt(el, x, y) {
    for (const type of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]) mouse(el, type, x, y);
  }

  function pressKey(el, key, mods = {}) {
    const keyCode = { Enter: 13, Escape: 27, Tab: 9, " ": 32, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, PageUp: 33, PageDown: 34, End: 35, Home: 36 }[key] ?? key.toUpperCase().charCodeAt(0);
    const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key === " " ? "Space" : key;
    const init = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true, ...mods };
    const go = el.dispatchEvent(new KeyboardEvent("keydown", init));
    el.dispatchEvent(new KeyboardEvent("keyup", init));
    if (go && key === "Enter" && el.form && el.localName === "input") el.form.requestSubmit();
  }

  let marked; // shows the user which element is meant; an animation leaves the page's own markup and styles alone
  const outline = (el, timing) => el.animate({ outline: Array(2).fill("3px solid #c6613f"), outlineOffset: Array(2).fill("2px"), boxShadow: Array(2).fill("0 0 0 7px #c6613f55") }, timing);

  const actions = {
    mark({ ref, on, still }) {
      marked?.cancel();
      const el = get(ref);
      if (el === document.body) return true;
      if (on && !still) el.scrollIntoView({ block: "nearest", behavior: "instant" });
      marked = outline(el, on ? { duration: 1000, iterations: Infinity } : { duration: 700 });
      return true;
    },

    upload({ ref, label, name, type, data }) {
      const el = get(ref);
      if (describe(el) !== label) throw new Error("The element changed before the upload. Call read_page again.");
      if (el.localName !== "input" || el.type !== "file") throw new Error("This is not a file field. Look for input:file in read_page.");
      if (el.disabled) throw new Error("The field is disabled.");
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.fromBase64(data)], name, { type }));
      el.files = dt.files;
      for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true, composed: true }));
      return `Put ${name} into [${ref}]. Check the page for the result.`;
    },

    read({ base }) {
      next ||= base + 1;
      return `URL: ${location.href}\nTitle: ${document.title}\n\n${snapshot()}`;
    },

    // The element at a point, for clicks by screenshot position.
    at({ x, y }) {
      let el = document.elementFromPoint(x, y);
      for (let inner; (inner = el?.openOrClosedShadowRoot?.elementFromPoint(x, y)) && inner !== el; ) el = inner;
      if (!el) throw new Error("There is nothing at that point.");
      if (/^i?frame$/.test(el.localName)) throw new Error("That point is inside an embedded frame. Use a ref from read_page.");
      next ||= 1;
      return refOf(el.closest(INTERACTIVE) ?? el);
    },

    focused() {
      let el = document.activeElement ?? document.body;
      while (el.openOrClosedShadowRoot?.activeElement) el = el.openOrClosedShadowRoot.activeElement;
      next ||= 1;
      return refOf(el);
    },

    // What the panel needs to know before it lets an action through.
    inspect({ ref, submit }) {
      const el = get(ref);
      const label = describe(el);
      const link = el.closest("a[href]");
      const looksClickable = !link && !el.matches("input,select,textarea,label,option,canvas") && getComputedStyle(el).cursor === "pointer";
      const button = el.closest(BUTTON) ?? (looksClickable ? el : null);
      const text = name(button ?? el);
      const words = `${text.toLowerCase()} ${text.toLocaleLowerCase("tr")}`;
      const box = el.getBoundingClientRect();
      const icon = box.width < 100 && box.height < 100; // an icon without a name could do anything; a map or canvas is fine
      const submits = submit ?? (!!el.form && /^(submit|image)$/.test(el.type));
      return {
        label,
        clickable: el.matches("a[href],button,summary,[role=button],[role=link],input[type=submit],input[type=button]"),
        href: /^https?:/.test(link?.href) ? link.href : null,
        risky: (submits && !(el.form && isSearch(el.form))) || (submit === undefined && ((!text && el.matches(INTERACTIVE) && icon) || RISKY.test(words) || (!!button && ANSWER.test(text.toLocaleLowerCase("tr"))) || (!!button && ANSWER.test(text.toLowerCase())))),
        unknown: submit === undefined && !!button && !!text && !el.matches("summary,[role=tab],[aria-expanded],[aria-haspopup]") &&
          ![text.toLowerCase(), text.toLocaleLowerCase("tr")].some((t) => HARMLESS.test(t.replace(/[^\p{L}\s]/gu, "").trim())),
      };
    },

    click({ ref, label, point, double }) {
      const el = get(ref);
      if (describe(el) !== label) throw new Error("The element changed before the click. Call read_page again.");
      if (el.disabled) throw new Error("The element is disabled.");
      if (!point) el.scrollIntoView({ block: "center", behavior: "instant" });
      // Stay in the working tab: a scripted click may not open a new one anyway.
      const link = el.closest("a[target]");
      if (link) link.target = "_self";
      const { x, y } = point ?? center(el);
      hoverAt(el, x, y);
      for (let detail = 1; detail <= (double ? 2 : 1); detail++) {
        mouse(el, "pointerdown", x, y, { buttons: 1, detail });
        mouse(el, "mousedown", x, y, { buttons: 1, detail });
        if (detail === 1) (el.closest(INTERACTIVE) ?? el).focus({ preventScroll: true });
        mouse(el, "pointerup", x, y, { detail });
        mouse(el, "mouseup", x, y, { detail });
        // click() also works where a page ignores scripted events; a dispatched click carries the position.
        if (point) mouse(el, "click", x, y, { detail });
        else el.click();
      }
      if (double) mouse(el, "dblclick", x, y, { detail: 2 });
      return `Clicked ${label}`;
    },

    hover({ ref }) {
      const el = get(ref);
      el.scrollIntoView({ block: "center", behavior: "instant" });
      const { x, y } = center(el);
      hoverAt(el, x, y);
      return `Mouse is over ${describe(el)}`;
    },

    drag({ x, y, to_x, to_y }) {
      const from = document.elementFromPoint(x, y);
      if (!from) throw new Error("There is nothing at the start point.");
      const source = from.closest("[draggable=true]");
      const dataTransfer = new DataTransfer();
      const dnd = (el, type, px, py) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: px, clientY: py, dataTransfer }));
      mouse(from, "pointerdown", x, y, { buttons: 1 });
      mouse(from, "mousedown", x, y, { buttons: 1 });
      if (source) dnd(source, "dragstart", x, y);
      let over = from;
      for (let i = 1; i <= 10; i++) {
        const px = x + ((to_x - x) * i) / 10, py = y + ((to_y - y) * i) / 10;
        over = document.elementFromPoint(px, py) ?? over;
        mouse(over, "pointermove", px, py, { buttons: 1 });
        mouse(over, "mousemove", px, py, { buttons: 1 });
        if (source) { dnd(over, "dragenter", px, py); dnd(over, "dragover", px, py); }
      }
      if (source) { dnd(over, "drop", to_x, to_y); dnd(source, "dragend", to_x, to_y); }
      mouse(over, "pointerup", to_x, to_y);
      mouse(over, "mouseup", to_x, to_y);
      return "Dragged. Check the result.";
    },

    press({ ref, key }) {
      const el = get(ref);
      if (secret(el)) throw new Error("This field is for the user only.");
      const parts = key.split("+");
      const name = parts.pop() || "+";
      const mods = parts.map((p) => p.trim().toLowerCase());
      if (el !== document.body) el.focus({ preventScroll: true });
      pressKey(el, name, { ctrlKey: mods.includes("ctrl"), shiftKey: mods.includes("shift"), altKey: mods.includes("alt"), metaKey: mods.includes("meta") });
      return `Pressed ${key}`;
    },

    fill({ ref, label, text, submit }) {
      const el = get(ref);
      if (describe(el) !== label) throw new Error("The element changed before it was filled in. Call read_page again.");
      if (secret(el)) throw new Error("Passwords, one-time codes and card details must be typed by the user. Ask them to do it.");
      if (hideCards(text) !== text) throw new Error("Card numbers must be typed by the user. Ask them to do it.");
      if (el.disabled || el.readOnly) throw new Error("The field cannot be edited.");
      el.scrollIntoView({ block: "center", behavior: "instant" });
      el.focus({ preventScroll: true });
      if (el.localName === "select") {
        const option = [...el.options].find((o) => clean(o.text) === clean(text)) ?? [...el.options].find((o) => o.value === text);
        if (!option) throw new Error("No such option.");
        el.value = option.value;
      } else if (editable(el)) {
        getSelection().selectAllChildren(el);
        document.execCommand(text ? "insertText" : "delete", false, text);
      } else if (el.matches("textarea,input") && !/^(checkbox|radio|file|submit|button|reset|image)$/.test(el.type)) {
        el.value = text;
        if (el.value !== text && text) throw new Error(`The field did not accept this value; it now holds "${el.value}".`);
      } else throw new Error("This element is not a text field or a list.");
      if (!editable(el)) {
        el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: text }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (submit) pressKey(el, "Enter");
      return `Filled in [${ref}]${submit ? " and pressed Enter" : ""}`;
    },

    scroll({ direction, ref }) {
      let box = ref ? get(ref) : null;
      while (box && !(box.scrollHeight > box.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      box ??= document.scrollingElement;
      box.scrollBy({ top: box.clientHeight * 0.85 * (direction === "up" ? -1 : 1), behavior: "instant" });
      return `Scrolled ${direction}. ${Math.max(0, Math.round(box.scrollHeight - box.clientHeight - box.scrollTop))}px left below.`;
    },
  };

  // The panel approved a site; refuse if the tab has moved to another one since. Same rule as siteOf in panel.js.
  // A frame without an address of its own (about:srcdoc) belongs to the page that made it.
  const here = () => (/^https?:$/.test(location.protocol) ? location.origin : window !== top && location.protocol === "about:" ? window.origin : location.href.split("#")[0]);
  let veils = [];
  return (action, site, args) => {
    if (action === "veil") { // blurs private fields while a screenshot is taken
      for (const v of veils) v.cancel();
      veils = args.on ? [...document.querySelectorAll("input,textarea")].filter((el) => el.value && secret(el)).map((el) => el.animate({ filter: ["blur(9px)", "blur(9px)"] }, { duration: 5000 })) : [];
      return { ok: true };
    }
    if (action === "site") return { ok: innerWidth * innerHeight > 2500 ? here() : null }; // null: invisible frame
    try {
      if (here() !== site) throw new Error("The page changed. Call read_page again.");
      return { ok: actions[action](args) };
    } catch (e) {
      return { error: e.message };
    }
  };
})();
0; // executeScript must be able to clone the last value, and a function is not cloneable
