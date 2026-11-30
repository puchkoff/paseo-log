import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Entry, parseNewest } from "../shared/log.ts";

// Per OS user, so each daemon (puchkoff, oleg) keeps its own log.
export const LOG_DIR = join(homedir(), ".paseo-log");
export const LOG_FILE = join(LOG_DIR, "log.jsonl");
export const MCP_FILE = join(LOG_DIR, "mcp.mjs");

// Reads only the tail of the file: starts at 64 KB and doubles until the page (plus one entry, to know if more exist) is found.
export async function readNewest(limit: number, before?: string): Promise<{ entries: Entry[]; hasMore: boolean }> {
  const fh = await open(LOG_FILE, "r").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (!fh) return { entries: [], hasMore: false };
  try {
    const { size } = await fh.stat();
    for (let span = 64 * 1024; ; span *= 2) {
      const start = Math.max(0, size - span);
      const buf = Buffer.alloc(size - start);
      await fh.read(buf, 0, buf.length, start);
      let raw = buf.toString("utf8");
      if (start > 0) {
        const nl = raw.indexOf("\n"); // the first line is probably cut off
        raw = nl === -1 ? "" : raw.slice(nl + 1);
      }
      const found = parseNewest(raw, limit + 1, before);
      if (found.length > limit || start === 0) return { entries: found.slice(0, limit), hasMore: found.length > limit };
    }
  } finally {
    await fh.close();
  }
}
