// Renders the Markdown Claude uses in replies. It builds elements itself, so nothing in a reply can become HTML.
// ponytail: covers what replies contain, not all of CommonMark; swap in a library if something is missing.
const INLINE = /(`+)(.+?)\1|\*\*(.+?)\*\*|\*([^\s*](?:[^*\n]*[^\s*])?)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)\]]*[^\s<>)\].,;:!?'"*])/;

function node(tag, ...kids) {
  const el = document.createElement(tag);
  el.append(...kids);
  return el;
}

function link(url, ...kids) {
  const a = node("a", ...kids);
  Object.assign(a, { href: url, target: "_blank", rel: "noreferrer", title: url });
  return a;
}

function inline(text) {
  const out = [];
  for (let m; (m = INLINE.exec(text)); text = text.slice(m.index + m[0].length)) {
    const [, tick, code, bold, italic, label, url, bare] = m;
    out.push(text.slice(0, m.index));
    out.push(tick ? node("code", code) : bold ? node("strong", ...inline(bold)) : italic ? node("em", ...inline(italic)) : label ? link(url, label) : link(bare, bare));
  }
  return [...out, text];
}

const LIST = /^(\s*)([-*•]|\d+[.)])\s+(.*)/;
const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

function markdown(text) {
  const lines = text.split("\n"), out = [];
  let i = 0;
  const isTable = () => lines[i].includes("|") && /^[\s|:-]*-[\s|:-]*$/.test(lines[i + 1] ?? "") && lines[i + 1].includes("|");
  const special = () => /^\s*(```|#{1,6}\s|>|---+\s*$)/.test(lines[i]) || LIST.test(lines[i]) || isTable();
  while (i < lines.length) {
    const line = lines[i];
    let m;
    if (!line.trim()) i++;
    else if (/^\s*```/.test(line)) {
      const body = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i]);
      i++;
      out.push(node("pre", node("code", body.join("\n"))));
    } else if ((m = /^\s*(#{1,6})\s+(.*)/.exec(line))) {
      out.push(node(m[1].length < 3 ? "h3" : "h4", ...inline(m[2])));
      i++;
    } else if (/^\s*---+\s*$/.test(line)) {
      out.push(node("hr"));
      i++;
    } else if (/^\s*>/.test(line)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(node("blockquote", ...markdown(body.join("\n"))));
    } else if (isTable()) {
      const table = node("table", node("thead", node("tr", ...cells(line).map((c) => node("th", ...inline(c))))));
      const body = table.appendChild(node("tbody"));
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) body.append(node("tr", ...cells(lines[i]).map((c) => node("td", ...inline(c)))));
      const box = node("div", table);
      box.className = "table";
      out.push(box);
    } else if (LIST.test(line)) {
      const open = []; // [indent, list element], outermost first
      for (; i < lines.length && ((m = LIST.exec(lines[i])) || /^\s+\S/.test(lines[i])); i++) {
        if (!m) { open.at(-1)[1].lastChild.append("\n", ...inline(lines[i].trim())); continue; }
        const indent = m[1].length;
        while (open.length > 1 && indent < open.at(-1)[0]) open.pop();
        if (!open.length || indent > open.at(-1)[0] + 1) {
          const list = node(/\d/.test(m[2]) ? "ol" : "ul");
          if (list.localName === "ol") list.start = parseInt(m[2]);
          if (open.length) open.at(-1)[1].lastChild.append(list); else out.push(list);
          open.push([indent, list]);
        }
        open.at(-1)[1].append(node("li", ...inline(m[3])));
      }
    } else {
      const body = [line];
      while (++i < lines.length && lines[i].trim() && !special()) body.push(lines[i]);
      out.push(node("p", ...inline(body.join("\n"))));
    }
  }
  return out;
}
