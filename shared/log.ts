import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const levelSchema = z.enum(["info", "success", "warning", "error"]);

export const entrySchema = z.object({
  at: z.string(),
  level: levelSchema,
  title: z.string().optional(),
  message: z.string(),
  agentId: z.string().optional(),
  cwd: z.string().optional(),
});
export type Entry = z.infer<typeof entrySchema>;

export const PAGE_SIZE = 50;

// One page, newest first. `before` is the `at` of the oldest entry already loaded; only older entries are returned.
export const listLog = defineRpc({
  name: "log.list",
  input: z.object({ limit: z.number().int().min(1).max(200).default(PAGE_SIZE), before: z.string().optional() }),
  output: z.object({ entries: z.array(entrySchema), hasMore: z.boolean() }),
});

// Capped at UNREAD_CAP so the sidebar badge never needs more than the tail of the file.
export const UNREAD_CAP = 100;
export const unreadLog = defineRpc({
  name: "log.unread",
  input: z.object({ seenAt: z.string() }),
  output: z.object({ count: z.number().int() }),
});

// Newest first, only entries with `at` < `before`. Lines that are not valid entries (torn write, hand edit) are skipped.
export function parseNewest(jsonl: string, limit: number, before?: string): Entry[] {
  const out: Entry[] = [];
  const lines = jsonl.split("\n");
  for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
    if (!lines[i]) continue;
    try {
      const r = entrySchema.safeParse(JSON.parse(lines[i]));
      if (r.success && (before === undefined || r.data.at < before)) out.push(r.data);
    } catch {}
  }
  return out;
}

// Shared by every client of the host, so reading on one device clears the badge on the others.
export const readState = defineSettings({
  id: "read",
  scope: "host",
  version: 1,
  schema: z.object({ seenAt: z.string().default("") }),
});

// ISO timestamps from one writer sort as strings.
export const unreadCount = (entries: Entry[], seenAt: string): number => entries.filter((e) => e.at > seenAt).length;
