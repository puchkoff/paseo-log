import assert from "node:assert/strict";
import { test } from "node:test";
import { entryTitle, parseInline, parseMarkdown } from "./markdown.ts";

test("blocks", () => {
  const md = "# Head\n\nPara line\nsecond\n\n- a\n- b\n\n1. x\n2. y\n\n> quoted\n\n```ts\nconst a = 1;\n```\n---";
  assert.deepEqual(parseMarkdown(md).map((b) => b.kind), ["heading", "paragraph", "list", "list", "quote", "code", "rule"]);
  const code = parseMarkdown(md).find((b) => b.kind === "code");
  assert.deepEqual(code, { kind: "code", lang: "ts", text: "const a = 1;" });
  const lists = parseMarkdown(md).filter((b) => b.kind === "list");
  assert.deepEqual(lists.map((l) => l.kind === "list" && [l.ordered, l.items.length]), [[false, 2], [true, 2]]);
});

test("inline", () => {
  assert.deepEqual(parseInline("a **b** `c` [d](http://e) *f*").map((n) => n.kind), ["text", "bold", "text", "code", "text", "link", "text", "italic"]);
  assert.deepEqual(parseInline("see https://x.io/a."), [{ kind: "text", text: "see " }, { kind: "link", href: "https://x.io/a", children: [{ kind: "text", text: "https://x.io/a" }] }, { kind: "text", text: "." }]);
  assert.deepEqual(parseInline("snake_case_name"), [{ kind: "text", text: "snake_case_name" }]);
});

test("entryTitle falls back to the first message line", () => {
  assert.equal(entryTitle({ title: "T", message: "m" }), "T");
  assert.equal(entryTitle({ message: "\n## **Done** deploy\nmore" }), "Done deploy");
});
