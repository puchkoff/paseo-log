import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseNewest } from "../shared/log.ts";
import { MCP_SOURCE } from "./mcp-source.ts";

test("mcp script lists the tool and appends a valid entry", () => {
  const dir = mkdtempSync(join(tmpdir(), "paseo-log-"));
  const script = join(dir, "mcp.mjs");
  const file = join(dir, "sub", "log.jsonl");
  writeFileSync(script, MCP_SOURCE);
  const input = [
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "log", arguments: { title: "T", message: "hi", level: "warning" } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "log", arguments: {} } },
  ].map((m) => JSON.stringify(m)).join("\n");
  const out = spawnSync(process.execPath, [script], { input, env: { ...process.env, PASEO_LOG_FILE: file }, encoding: "utf8" });
  const replies = out.stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(replies[0].result.tools[0].name, "log");
  assert.equal(replies[2].result.isError, true);
  const [entry] = parseNewest(readFileSync(file, "utf8"), 5);
  assert.deepEqual([entry.message, entry.level], ["hi", "warning"]);
});

test("mcp script reads newest first and deletes by id", () => {
  const dir = mkdtempSync(join(tmpdir(), "paseo-log-"));
  const script = join(dir, "mcp.mjs");
  const file = join(dir, "log.jsonl");
  writeFileSync(script, MCP_SOURCE);
  const e = (at: string, message: string) => JSON.stringify({ at, level: "info", message });
  writeFileSync(file, [e("2026-01-01T00:00:01.000Z", "a"), "{torn", e("2026-01-01T00:00:02.000Z", "b"), e("2026-01-01T00:00:03.000Z", "c")].join("\n") + "\n");
  const call = (name: string, args: object, id: number) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
  const input = [
    call("read_log", { limit: 2 }, 1),
    call("delete_log", { ids: ["2026-01-01T00:00:02.000Z"] }, 2),
    call("delete_log", { ids: ["nope"] }, 3),
    call("read_log", {}, 4),
  ].map((m) => JSON.stringify(m)).join("\n");
  const out = spawnSync(process.execPath, [script], { input, env: { ...process.env, PASEO_LOG_FILE: file }, encoding: "utf8" });
  const r = out.stdout.trim().split("\n").map((l) => JSON.parse(l).result);
  assert.deepEqual(JSON.parse(r[0].content[0].text).map((x: { message: string }) => x.message), ["c", "b"]);
  assert.equal(r[1].content[0].text, "deleted 1");
  assert.equal(r[2].isError, true);
  assert.deepEqual(JSON.parse(r[3].content[0].text).map((x: { message: string }) => x.message), ["c", "a"]);
});

test("read_log pages with before and reports when more exist", () => {
  const dir = mkdtempSync(join(tmpdir(), "paseo-log-"));
  const script = join(dir, "mcp.mjs");
  const file = join(dir, "log.jsonl");
  writeFileSync(script, MCP_SOURCE);
  const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, "0")}.000Z`;
  const pad = "x".repeat(2000); // 100 entries ~ 200 KB, more than the first 64 KB read
  writeFileSync(file, Array.from({ length: 100 }, (_, i) => JSON.stringify({ at: at(i), level: "info", message: `m${i}${pad}` })).join("\n") + "\n");
  const call = (args: object, id: number) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "read_log", arguments: args } });
  const run = (msgs: object[]) => spawnSync(process.execPath, [script], { input: msgs.map((m) => JSON.stringify(m)).join("\n"), env: { ...process.env, PASEO_LOG_FILE: file }, encoding: "utf8" }).stdout.trim().split("\n").map((l) => (JSON.parse(l).result.content as { text: string }[]).map((c) => c.text).join("\n"));
  const [first, second, last] = run([call({ limit: 5 }, 1), call({ limit: 5, before: at(95) }, 2), call({ limit: 5, before: at(0) }, 3)]);
  assert.ok(first.includes(`"id": "${at(99)}"`) && first.includes(`"id": "${at(95)}"`) && !first.includes(`"id": "${at(94)}"`));
  assert.ok(first.includes(`before=${at(95)}`));
  assert.ok(second.includes(`"id": "${at(94)}"`) && second.includes(`"id": "${at(90)}"`));
  assert.equal(last, "No older entries.");
});
