/*
 * Translation of the site's HTML and the checks on the JavaScript strings (no dependencies).
 *
 * The Bosnian markup is the source (tools/pages/shell.html, frontend/tpl/<view>.html) and is never changed by the
 * build. Translated text is looked up by the Bosnian text itself (gettext style), so the Bosnian pages cannot drift
 * from what is written in the templates and every new or changed Bosnian text without an English entry fails the build.
 *
 *   translateHtml(html, dict, context) -> { html, missing: [keys], used: Set<keys> }
 *     A "message" is the inner HTML of the smallest element that has text of its own (a heading, a paragraph with a
 *     link, a button with an icon), with whitespace collapsed; plus the values of alt, title, aria-label, placeholder
 *     and data-empty. Messages without a letter (phone numbers, "·") are left as they are. dict["<context>|<message>"]
 *     wins over dict["<message>"], for the rare word that needs another translation in one place.
 *     Elements with translate="no" are left alone.
 *   jsMessages(source) -> [keys]   t("…") calls and Utils.plural(n, "…", "…", "…") forms in a script.
 */

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea"]);
const INLINE = new Set(["a", "abbr", "b", "br", "code", "em", "i", "mark", "s", "small", "span", "strong", "sub", "sup", "time", "u", "wbr"]);
const ATTRS = ["alt", "title", "aria-label", "placeholder", "data-empty"];
const LETTER = /[A-Za-zČĆŽŠĐčćžšđ]/;

const TOKEN = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;

/* A tree of elements with their offsets in the source: { name, attrs, start, openEnd, closeStart, end, children }. */
export function parseHtml(html) {
  const root = { name: "#root", attrs: "", start: 0, openEnd: 0, closeStart: html.length, end: html.length, children: [] };
  const stack = [root];
  let last = 0;
  let m;
  TOKEN.lastIndex = 0;
  const text = (from, to) => { if (to > from) stack[stack.length - 1].children.push({ text: html.slice(from, to), start: from, end: to }); };
  while ((m = TOKEN.exec(html))) {
    text(last, m.index);
    last = TOKEN.lastIndex;
    if (m[0].startsWith("<!")) continue;
    if (m[1]) {
      const name = m[1].toLowerCase();
      const top = stack.pop();
      if (!top || top.name !== name) throw new Error(`HTML: </${name}> at ${m.index} closes <${top && top.name}>`);
      top.closeStart = m.index;
      top.end = TOKEN.lastIndex;
      continue;
    }
    const name = m[2].toLowerCase();
    const el = { name, attrs: m[3] || "", start: m.index, openEnd: TOKEN.lastIndex, children: [] };
    stack[stack.length - 1].children.push(el);
    if (VOID.has(name) || m[4]) { el.closeStart = el.end = TOKEN.lastIndex; continue; }
    if (RAW.has(name)) {
      const close = html.toLowerCase().indexOf(`</${name}`, TOKEN.lastIndex);
      if (close < 0) throw new Error(`HTML: <${name}> at ${m.index} is not closed`);
      if (close > TOKEN.lastIndex) el.children.push({ text: html.slice(TOKEN.lastIndex, close), start: TOKEN.lastIndex, end: close, raw: true });
      const end = html.indexOf(">", close) + 1;
      el.closeStart = close;
      el.end = end;
      TOKEN.lastIndex = end;
      last = end;
      continue;
    }
    stack.push(el);
  }
  text(last, html.length);
  if (stack.length !== 1) throw new Error(`HTML: <${stack[stack.length - 1].name}> is not closed`);
  return root;
}

const norm = (s) => s.replace(/\s+/g, " ").trim();
const attrValue = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`).exec(attrs);
  return m ? m[1] : null;
};

function phrasingOnly(el) {
  return el.children.every((c) => c.text !== undefined || (INLINE.has(c.name) && phrasingOnly(c)));
}

export function translateHtml(html, dict, context = "") {
  const tree = parseHtml(html);
  const edits = [];
  const missing = [];
  const used = new Set();
  const lookup = (key) => {
    for (const k of [`${context}|${key}`, key]) {
      if (Object.prototype.hasOwnProperty.call(dict, k)) { used.add(k); return dict[k]; }
    }
    missing.push(key);
    return null;
  };

  function attributes(el) {
    // Only double-quoted values are translated: any other form of a translatable attribute (or of translate=)
    // would slip through unnoticed, so it stops the build.
    for (const name of [...ATTRS, "translate"]) {
      if (new RegExp(`(?:^|\\s)${name}\\s*=\\s*[^"\\s]`).test(el.attrs)) {
        throw new Error(`${context}: <${el.name}> at ${el.start}: write ${name}="…" with double quotes`);
      }
    }
    for (const name of ATTRS) {
      const re = new RegExp(`(\\s${name}\\s*=\\s*")([^"]*)(")`);
      const m = re.exec(el.attrs);
      if (!m || !LETTER.test(m[2])) continue;
      const value = lookup(norm(m[2]));
      if (value === null) continue;
      const at = el.start + 1 + el.name.length + m.index + m[1].length;
      edits.push([at, at + m[2].length, value.replace(/"/g, "&quot;")]);
    }
  }

  function walk(el) {
    if (attrValue(el.attrs, "translate") === "no") return;
    if (el.name !== "#root") attributes(el);
    if (RAW.has(el.name)) return;
    const ownText = el.children.some((c) => c.text !== undefined && c.text.trim());
    if (ownText && el.name !== "#root") {
      if (!phrasingOnly(el)) throw new Error(`${context}: <${el.name}> at ${el.start} mixes text and block elements`);
      const inner = html.slice(el.openEnd, el.closeStart);
      if (!LETTER.test(inner.replace(/<[^>]*>/g, ""))) return;
      const value = lookup(norm(inner));
      if (value === null) return;
      const lead = inner.match(/^\s*/)[0];
      const trail = inner.match(/\s*$/)[0];
      edits.push([el.openEnd, el.closeStart, lead + value + trail]);
      return;
    }
    if (ownText && el.name === "#root") {
      const loose = el.children.filter((c) => c.text !== undefined && LETTER.test(c.text));
      if (loose.length) throw new Error(`${context}: text outside any element: ${norm(loose[0].text).slice(0, 40)}`);
    }
    for (const c of el.children) if (c.text === undefined) walk(c);
  }
  walk(tree);

  edits.sort((a, b) => b[0] - a[0]);
  let out = html;
  for (const [from, to, value] of edits) out = out.slice(0, from) + value + out.slice(to);
  return { html: out, missing, used };
}

/* Every message of a Bosnian HTML source (for the list of unused dictionary entries). */
export function htmlMessages(html, context = "") {
  return translateHtml(html, new Proxy({}, { has: () => false }), context).missing;
}

const JS_T = /\bt\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g;
const JS_PLURAL = /\bplural\(\s*[^,()]+(?:\([^()]*\))?\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*\)/g;
const unquote = (s) => JSON.parse(`"${s}"`);

/* t( calls whose first argument is not a single string literal (their text could not be checked). */
export function jsNonLiteralCalls(source) {
  const bad = [];
  const ok = /^\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*[,)]/;
  for (const m of source.matchAll(/(^|[^\w$.])t\(|I18n\.t\(/g)) {
    if (/function\s*$/.test(source.slice(Math.max(0, m.index - 12), m.index + (m[1] || "").length))) continue;
    const rest = source.slice(m.index + m[0].length);
    if (!ok.test(rest)) bad.push(source.slice(m.index, m.index + m[0].length + 40).split("\n")[0]);
  }
  return bad;
}

export function jsMessages(source) {
  const keys = [];
  for (const m of source.matchAll(JS_T)) keys.push(m[1] !== undefined ? unquote(m[1]) : unquote(m[2].replace(/\\'/g, "'").replace(/"/g, '\\"')));
  for (const m of source.matchAll(JS_PLURAL)) keys.push([m[1], m[2], m[3]].map(unquote).join("|"));
  return keys;
}
