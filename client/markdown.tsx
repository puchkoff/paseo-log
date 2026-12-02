import { Linking, Text, View } from "react-native";
import { type Inline, parseMarkdown } from "../shared/markdown.ts";

type Colors = { foreground: string; foregroundMuted: string; accent: string; border: string; surface0: string };
const MONO = "Menlo, Consolas, monospace";

function inlines(nodes: Inline[], c: Colors): React.ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.kind) {
      case "text": return n.text;
      case "bold": return <Text key={i} style={{ fontWeight: "700" }}>{inlines(n.children, c)}</Text>;
      case "italic": return <Text key={i} style={{ fontStyle: "italic" }}>{inlines(n.children, c)}</Text>;
      case "strike": return <Text key={i} style={{ textDecorationLine: "line-through" }}>{inlines(n.children, c)}</Text>;
      case "code": return <Text key={i} style={{ fontFamily: MONO, backgroundColor: c.surface0 }}>{n.text}</Text>;
      case "link": return <Text key={i} style={{ color: c.accent, textDecorationLine: "underline" }} onPress={() => void Linking.openURL(n.href)}>{inlines(n.children, c)}</Text>;
    }
  });
}

export function Markdown({ source, colors: c, fontSize }: { source: string; colors: Colors; fontSize: number }) {
  const base = { color: c.foreground, fontSize, lineHeight: Math.round(fontSize * 1.4) };
  return (
    <View style={{ gap: 8 }}>
      {parseMarkdown(source).map((b, i) => {
        switch (b.kind) {
          case "heading":
            return <Text key={i} selectable style={{ ...base, fontWeight: "700", fontSize: fontSize + Math.max(0, 6 - b.level * 2) }}>{inlines(b.children, c)}</Text>;
          case "paragraph":
            return <Text key={i} selectable style={base}>{inlines(b.children, c)}</Text>;
          case "quote":
            return (
              <View key={i} style={{ borderLeftColor: c.border, borderLeftWidth: 3, paddingLeft: 10 }}>
                <Text selectable style={{ ...base, color: c.foregroundMuted }}>{inlines(b.children, c)}</Text>
              </View>
            );
          case "list":
            return (
              <View key={i} style={{ gap: 4 }}>
                {b.items.map((item, j) => (
                  <View key={j} style={{ flexDirection: "row", gap: 8 }}>
                    <Text style={{ ...base, minWidth: b.ordered ? 22 : 12 }}>{b.ordered ? `${b.start + j}.` : "•"}</Text>
                    <Text selectable style={{ ...base, flex: 1 }}>{inlines(item, c)}</Text>
                  </View>
                ))}
              </View>
            );
          case "code":
            return (
              <View key={i} style={{ backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1, borderRadius: 6, padding: 10 }}>
                <Text selectable style={{ ...base, fontFamily: MONO, fontSize: fontSize - 2 }}>{b.text}</Text>
              </View>
            );
          case "rule":
            return <View key={i} style={{ height: 1, backgroundColor: c.border }} />;
        }
      })}
    </View>
  );
}
