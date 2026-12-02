import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/react-native";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Entry, PAGE_SIZE, listLog, readState, unreadLog } from "../shared/log.ts";
import { entryTitle } from "../shared/markdown.ts";
import { Markdown } from "./markdown.tsx";

const FS = { title: 29, body: 19, small: 17, tiny: 15 };

function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return min < 1440 ? `${Math.floor(min / 60)} h ago` : new Date(iso).toLocaleString();
}

// The newest page is polled; older pages are fetched on demand and kept below it.
export function useLog() {
  const list = useRpc(listLog);
  const newest = useQuery({ queryKey: ["paseo-log"], queryFn: () => list({ limit: PAGE_SIZE }), refetchInterval: 5000 });
  const [older, setOlder] = useState<{ entries: Entry[]; hasMore: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  // Entries polled in after an older page was loaded may overlap it; drop the overlap.
  const head = newest.data?.entries ?? [];
  const floor = head.at(-1)?.at;
  const entries = [...head, ...(older && floor ? older.entries.filter((e) => e.at < floor) : [])];
  const hasMore = older ? older.hasMore : (newest.data?.hasMore ?? false);

  const loadMore = async () => {
    const cursor = entries.at(-1)?.at;
    if (!cursor || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await list({ limit: PAGE_SIZE, before: cursor });
      setOlder((o) => ({ entries: [...(o?.entries ?? []), ...page.entries], hasMore: page.hasMore }));
    } catch (e) {
      setMoreError(String(e));
    } finally {
      setLoadingMore(false);
    }
  };
  return { entries, loaded: newest.data !== undefined, error: newest.error, hasMore, loadingMore, moreError, loadMore };
}

// Unread count for the sidebar badge; undefined until both the count and the read marker have loaded.
// Plain polling, not useQuery: sidebar items are not known to get a query client.
export function useUnread(): number | undefined {
  const unread = useRpc(unreadLog);
  const read = useSettings(readState);
  const seenAt = read.status === "ready" ? read.values.seenAt : null;
  const [count, setCount] = useState<number | undefined>();
  useEffect(() => {
    if (seenAt === null) return;
    let alive = true;
    const poll = () => unread({ seenAt }).then((r) => alive && setCount(r.count), () => {});
    void poll();
    const t = setInterval(poll, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [seenAt]);
  return seenAt === null ? undefined : count;
}

export function LogScreen({ theme, layout, host, navigation }: PluginScreenProps) {
  const c = theme.colors;
  const { entries, loaded, error, hasMore, loadingMore, moreError, loadMore } = useLog();
  const read = useSettings(readState);
  // Entries newer than this were unread when the screen opened; they keep their mark while you read them.
  const openedSeen = useRef<string | null>(null);
  if (openedSeen.current === null && read.status === "ready") openedSeen.current = read.values.seenAt;
  const newest = entries[0]?.at;
  useEffect(() => {
    if (read.status === "ready" && !read.saving && newest && newest > read.values.seenAt) {
      void read.save({ seenAt: newest }, read.revision);
    }
  }, [newest, read.status, read.status === "ready" ? read.values.seenAt : "", read.saving]);
  // Cards start folded to their title; the body opens on tap. Keyed by entry time, so polling keeps the state.
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (at: string) => setOpen((o) => { const n = new Set(o); n.has(at) ? n.delete(at) : n.add(at); return n; });
  const color = { info: c.accent, success: c.statusSuccess, warning: c.statusWarning, error: c.statusDanger } as const;

  const card = (e: Entry, i: number) => {
    const fresh = openedSeen.current !== null && e.at > openedSeen.current;
    return (
    <View key={`${e.at}-${i}`} style={{ backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderLeftColor: color[e.level], borderLeftWidth: 4, borderRadius: 10, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open.has(e.at) }} onPress={() => toggle(e.at)} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ color: c.foregroundMuted, fontSize: FS.small, width: 14 }}>{open.has(e.at) ? "▾" : "▸"}</Text>
          {fresh ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent }} accessibilityLabel="New" /> : null}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: c.foreground, fontSize: FS.body, fontWeight: "600" }} numberOfLines={open.has(e.at) ? undefined : 1}>{entryTitle(e)}</Text>
            <Text style={{ color: c.foregroundMuted, fontSize: FS.tiny }} numberOfLines={1}>
              {[e.cwd?.split("/").slice(-2).join("/"), ago(e.at)].filter(Boolean).join(" · ")}
            </Text>
          </View>
        </Pressable>
        {e.agentId && navigation ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Open agent" onPress={() => navigation.openAgent({ agentId: e.agentId!, serverId: host.id })}>
            <Text style={{ color: c.accent, fontSize: FS.tiny }}>Open agent</Text>
          </Pressable>
        ) : null}
      </View>
      {open.has(e.at) ? <Markdown source={e.message} colors={c} fontSize={FS.small} /> : null}
    </View>
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.surface0 }}
      scrollEventThrottle={200}
      onScroll={({ nativeEvent: n }) => {
        if (n.contentSize.height - n.layoutMeasurement.height - n.contentOffset.y < 600) void loadMore();
      }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 12, maxWidth: 860, width: "100%", alignSelf: "center" }}>
      <Text style={{ color: c.foreground, fontSize: FS.title, fontWeight: "600" }}>Log</Text>
      {error ? <Text style={{ color: c.statusWarning, fontSize: FS.small }}>Could not load: {String(error)}</Text> : null}
      {loaded && entries.length === 0 ? (
        <Text style={{ color: c.foregroundMuted, textAlign: "center", fontSize: FS.body, paddingVertical: 60 }}>Nothing logged yet. Agents started from now on have a `log` tool.</Text>
      ) : null}
      {entries.map(card)}
      {moreError ? <Text style={{ color: c.statusWarning, fontSize: FS.small }}>Could not load older entries: {moreError}</Text> : null}
      {hasMore ? (
        <Pressable accessibilityRole="button" disabled={loadingMore} onPress={() => void loadMore()} style={{ alignItems: "center", paddingVertical: 12 }}>
          <Text style={{ color: c.accent, fontSize: FS.small }}>{loadingMore ? "Loading…" : "Load older"}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
