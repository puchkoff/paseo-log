// A small Markdown subset for log entries: headings, paragraphs, bullet and numbered lists,
// quotes, fenced code, rules; inline bold, italic, code, strikethrough and links.
// Plugins get no Markdown component from Paseo, so this parses to plain data the client renders.

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "bold"; children: Inline[] }
  | { kind: "italic"; children: Inline[] }
  | { kind: "strike"; children: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; children: Inline[] };

export type Block =
  | { kind: "heading"; level: number; children: Inline[] }
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "list"; ordered: boolean; start: number; items: Inline[][] }
  | { kind: "quote"; children: Inline[] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "rule" };

const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBER = /^\s*(\d+)[.)]\s+(.*)$/;

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = /^\s*(```|~~~)\s*(\S*)/.exec(line);
    if (fence) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]);
      i++; // closing fence; an unclosed fence runs to the end
      out.push({ kind: "code", lang: fence[2], text: body.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) { out.push({ kind: "heading", level: h[1].length, children: parseInline(h[2]) }); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push({ kind: "rule" }); i++; continue; }
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ""));
      out.push({ kind: "quote", children: parseInline(body.join("\n")) });
      continue;
    }
    const num = NUMBER.exec(line);
    if (BULLET.test(line) || num) {
      const ordered = !!num;
      const re = ordered ? NUMBER : BULLET;
      const items: string[] = [];
      for (; i < lines.length; i++) {
        const m = re.exec(lines[i]);
        if (m) items.push(ordered ? m[2] : m[1]);
        else if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) items[items.length - 1] += "\n" + lines[i].trim();
        else break;
      }
      out.push({ kind: "list", ordered, start: num ? Number(num[1]) : 1, items: items.map(parseInline) });
      continue;
    }
    const body: string[] = [];
    for (; i < lines.length && lines[i].trim() && !isBlockStart(lines[i]); i++) body.push(lines[i]);
    out.push({ kind: "paragraph", children: parseInline(body.join("\n")) });
  }
  return out;
}

const isBlockStart = (l: string) =>
  /^\s*(```|~~~)/.test(l) || /^#{1,6}\s/.test(l) || /^\s*>/.test(l) || BULLET.test(l) || NUMBER.test(l);

// Earliest match wins; the order breaks ties (** before *).
const INLINE: [RegExp, (m: RegExpExecArray) => Inline][] = [
  [/`([^`]+)`/, (m) => ({ kind: "code", text: m[1] })],
  [/\[([^\]]+)\]\(([^)\s]+)\)/, (m) => ({ kind: "link", href: m[2], children: parseInline(m[1]) })],
  [/\*\*(.+?)\*\*|__(.+?)__/, (m) => ({ kind: "bold", children: parseInline(m[1] ?? m[2]) })],
  [/~~(.+?)~~/, (m) => ({ kind: "strike", children: parseInline(m[1]) })],
  [/\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])/, (m) => ({ kind: "italic", children: parseInline(m[1] ?? m[2]) })],
  [/https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/, (m) => ({ kind: "link", href: m[0], children: [{ kind: "text", text: m[0] }] })],
];

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let rest = src;
  while (rest) {
    let best: { m: RegExpExecArray; make: (m: RegExpExecArray) => Inline } | null = null;
    for (const [re, make] of INLINE) {
      const m = re.exec(rest);
      if (m && (!best || m.index < best.m.index)) best = { m, make };
    }
    if (!best) { out.push({ kind: "text", text: rest }); break; }
    if (best.m.index > 0) out.push({ kind: "text", text: rest.slice(0, best.m.index) });
    out.push(best.make(best.m));
    rest = rest.slice(best.m.index + best.m[0].length);
  }
  return out;
}

// Entries written before titles were required have only a message: its first line stands in.
export function entryTitle(e: { title?: string; message: string }): string {
  if (e.title) return e.title;
  const first = e.message.split("\n").find((l) => l.trim()) ?? "";
  return first.replace(/^\s*(#+|[-*+>]|\d+[.)])\s+/, "").replace(/[*_`~]/g, "").trim();
}
