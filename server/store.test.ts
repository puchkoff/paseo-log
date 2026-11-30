import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("readNewest pages through a file larger than its first read", async () => {
  const home = mkdtempSync(join(tmpdir(), "paseo-log-home-"));
  process.env.HOME = home; // store.ts resolves the log path from homedir() at import time
  mkdirSync(join(home, ".paseo-log"));
  const at = (n: number) => `2026-01-01T00:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}.000Z`;
  const pad = "x".repeat(2000);
  writeFileSync(join(home, ".paseo-log", "log.jsonl"), Array.from({ length: 150 }, (_, i) => JSON.stringify({ at: at(i), level: "info", message: `m${i}${pad}` })).join("\n") + "\n");
  const { readNewest } = await import("./store.ts");
  const p1 = await readNewest(50);
  assert.equal(p1.entries.length, 50);
  assert.equal(p1.entries[0].at, at(149));
  assert.equal(p1.hasMore, true);
  const p2 = await readNewest(50, p1.entries.at(-1)!.at);
  assert.equal(p2.entries[0].at, at(99));
  assert.equal(p2.hasMore, true);
  const p3 = await readNewest(50, p2.entries.at(-1)!.at);
  assert.equal(p3.entries.length, 50);
  assert.equal(p3.entries.at(-1)!.at, at(0));
  assert.equal(p3.hasMore, false);
});
