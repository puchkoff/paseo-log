// The plugin subprocess has no path to its own files, so the stdio MCP script ships as a string
// and is written to disk at startup (see index.server.ts). No backticks or `${` allowed inside.
export const MCP_SOURCE = String.raw`// Stdio MCP server, spawned per agent session. Zero dependencies: plain JSON-RPC over newline-delimited stdin/stdout.
import { appendFileSync, closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";

const file = process.env.PASEO_LOG_FILE;
const LEVELS = ["info", "success", "warning", "error"];

const writeTool = {
  name: "log",
  description:
    "Write a message to the user's Log screen in Paseo. Use it for things the user should read later: " +
    "a finished result, a decision that needs them, a blocker, a surprise. Each entry is a title plus a Markdown body; " +
    "the user sees the title list and opens an entry to read its body. Newest entries show on top.",
  inputSchema: {
    type: "object",
    properties: {
      title: { type: "string", description: "Short headline, one line. Shown as the entry's clickable title." },
      message: { type: "string", description: "The full text, in Markdown (headings, lists, **bold**, code, links). Shown when the user opens the entry." },
      level: { type: "string", enum: LEVELS, description: "Defaults to info." },
    },
    required: ["title", "message"],
  },
};

const readTool = {
  name: "read_log",
  description:
    "Read the latest entries of the user's Log, newest first. Each entry has an id (use it with delete_log), time, level, title and message (Markdown).",
  inputSchema: {
    type: "object",
    properties: {
      limit: { type: "integer", minimum: 1, maximum: 100, description: "How many entries. Defaults to 10." },
      before: { type: "string", description: "An entry id from an earlier read_log; returns only older entries (next page)." },
    },
  },
};

const deleteTool = {
  name: "delete_log",
  description: "Delete entries from the user's Log by id (the id field from read_log). Cannot be undone.",
  inputSchema: {
    type: "object",
    properties: { ids: { type: "array", items: { type: "string" }, minItems: 1, description: "Entry ids to delete." } },
    required: ["ids"],
  },
};

const text = (t, isError) => ({ isError: isError || undefined, content: [{ type: "text", text: t }] });

// The id of an entry is its timestamp. shortcut: two entries written in the same millisecond share an id, so deleting one deletes both.
function readAll() {
  let raw = "";
  try {
    raw = readFileSync(file, "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  return raw.split("\n").filter(Boolean).flatMap((l) => {
    try {
      const e = JSON.parse(l);
      return typeof e.at === "string" && typeof e.message === "string" ? [{ line: l, entry: e }] : [];
    } catch {
      return [];
    }
  });
}

// Reads only the tail of the file: starts at 64 KB and doubles until the page (plus one entry, to know if more exist) is found.
function readTail(limit, before) {
  let fd;
  try {
    fd = openSync(file, "r");
  } catch (e) {
    if (e.code === "ENOENT") return { entries: [], hasMore: false };
    throw e;
  }
  try {
    const size = fstatSync(fd).size;
    for (let span = 65536; ; span *= 2) {
      const start = Math.max(0, size - span);
      const buf = Buffer.alloc(size - start);
      readSync(fd, buf, 0, buf.length, start);
      let raw = buf.toString("utf8");
      if (start > 0) {
        const nl = raw.indexOf("\n"); // the first line is probably cut off
        raw = nl === -1 ? "" : raw.slice(nl + 1);
      }
      const found = [];
      const lines = raw.split("\n");
      for (let i = lines.length - 1; i >= 0 && found.length <= limit; i--) {
        try {
          const e = JSON.parse(lines[i]);
          if (typeof e.at === "string" && typeof e.message === "string" && (before === undefined || e.at < before)) found.push(e);
        } catch {}
      }
      if (found.length > limit || start === 0) return { entries: found.slice(0, limit), hasMore: found.length > limit };
    }
  } finally {
    closeSync(fd);
  }
}

function read(args) {
  const limit = Number.isInteger(args?.limit) ? Math.min(Math.max(args.limit, 1), 100) : 10;
  const { entries, hasMore } = readTail(limit, typeof args?.before === "string" ? args.before : undefined);
  if (!entries.length) return text(args?.before ? "No older entries." : "The log is empty.");
  const out = entries.map((e) => ({ id: e.at, level: e.level, title: e.title, message: e.message }));
  const res = text(JSON.stringify(out, null, 1));
  if (hasMore) res.content.push({ type: "text", text: "More entries exist: call read_log again with before=" + out.at(-1).id });
  return res;
}

// shortcut: rewrite via temp file + rename; an entry appended by another agent during the rewrite can be lost. Fine for a personal log.
function remove(args) {
  const ids = Array.isArray(args?.ids) ? args.ids.filter((i) => typeof i === "string") : [];
  if (!ids.length) return text("ids is required", true);
  const all = readAll();
  const kept = all.filter(({ entry }) => !ids.includes(entry.at));
  if (kept.length === all.length) return text("no entry matched those ids", true);
  try {
    writeFileSync(file + ".tmp", kept.map((k) => k.line + "\n").join(""));
    renameSync(file + ".tmp", file);
  } catch (e) {
    return text("could not delete: " + e.message, true);
  }
  return text("deleted " + (all.length - kept.length));
}

function write(args) {
  const message = typeof args?.message === "string" ? args.message.trim() : "";
  const title = typeof args?.title === "string" ? args.title.trim().split("\n")[0].trim() : "";
  if (!title) return text("title is required", true);
  if (!message) return text("message is required", true);
  const entry = {
    at: new Date().toISOString(),
    level: LEVELS.includes(args.level) ? args.level : "info",
    title,
    message,
    agentId: process.env.PASEO_AGENT_ID || undefined,
    cwd: process.env.PASEO_AGENT_CWD || process.cwd(),
  };
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, JSON.stringify(entry) + "\n");
  } catch (e) {
    return { isError: true, content: [{ type: "text", text: "could not write log: " + e.message }] };
  }
  return { content: [{ type: "text", text: "logged" }] };
}

function handle(msg) {
  switch (msg.method) {
    case "initialize":
      return {
        protocolVersion: msg.params?.protocolVersion ?? "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "paseo-log", version: "1.0.0" },
      };
    case "tools/list":
      return { tools: [writeTool, readTool, deleteTool] };
    case "tools/call": {
      const run = { log: write, read_log: read, delete_log: remove }[msg.params?.name];
      return run ? run(msg.params.arguments) : text("unknown tool", true);
    }
    case "ping":
      return {};
    default:
      return undefined;
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.id === undefined) return; // notification
  const result = handle(msg);
  const reply = result === undefined ? { error: { code: -32601, message: "method not found" } } : { result };
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...reply }) + "\n");
});
`;
