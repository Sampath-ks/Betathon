import { useEffect, useMemo, useState } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import type { RippleNode } from "@/lib/engine";
import { NUTRIENT_KEYS, NUTRIENT_META } from "@/lib/nutrition";
import { SYSTEM_META, colors, fonts, scoreColor } from "@/lib/theme";
import { SYSTEM_KEYS } from "@/lib/types";
import type { Nutrients, PendingQuestion, SystemKey, Systems } from "@/lib/types";
import { Icon } from "./Icon";
import { Bar, Body, Button, Hairline, Label, Row } from "./ui";

// ---------- Ripple chain: how one habit leads to the next ----------

export function RippleChain({ nodes, tone }: { nodes: RippleNode[]; tone: "bad" | "good" }) {
  const anims = useMemo(() => nodes.map(() => new Animated.Value(0)), [nodes]);
  useEffect(() => {
    Animated.stagger(140, anims.map((a) => Animated.timing(a, { toValue: 1, duration: 380, useNativeDriver: true }))).start();
  }, [anims]);
  const color = tone === "bad" ? colors.bad : colors.good;
  return (
    <View>
      {nodes.map((n, i) => {
        const a = anims[i] ?? new Animated.Value(1);
        return (
          <Animated.View
            key={`${n.label}-${i}`}
            style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}
          >
            <Row gap={14}>
              <View style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: color, alignItems: "center", justifyContent: "center" }}>
                <Icon name={n.icon} size={15} color={color} />
              </View>
              <Body style={{ flex: 1 }}>{n.label}</Body>
            </Row>
            {i < nodes.length - 1 ? <View style={{ marginLeft: 15.5, height: 14, width: 1, backgroundColor: color }} /> : null}
          </Animated.View>
        );
      })}
    </View>
  );
}

// ---------- Body systems: one quiet list, tap a row for the reasons ----------

export function SystemList({ systems }: { systems: Systems }) {
  const [open, setOpen] = useState<SystemKey | null>(null);
  return (
    <View>
      {SYSTEM_KEYS.map((k, i) => {
        const s = systems[k];
        const m = SYSTEM_META[k];
        const c = scoreColor(s.score);
        const isOpen = open === k;
        return (
          <View key={k}>
            {i > 0 ? <Hairline /> : null}
            <Pressable onPress={() => setOpen(isOpen ? null : k)} style={({ pressed }) => ({ paddingVertical: 14, gap: 8, opacity: pressed ? 0.6 : 1 })}>
              <Row gap={12}>
                <Icon name={m.icon} size={18} color={colors.textDim} />
                <Text style={{ flex: 1, fontFamily: fonts.sans, fontSize: 15, color: colors.text }}>{m.label}</Text>
                <Text style={{ fontFamily: fonts.serif, fontSize: 22, color: c }}>{s.score}</Text>
              </Row>
              <Bar value={s.score} color={c} height={2} />
            </Pressable>
            {isOpen ? <SystemReasons k={k} systems={systems} /> : null}
          </View>
        );
      })}
    </View>
  );
}

function SystemReasons({ k, systems }: { k: SystemKey; systems: Systems }) {
  const s = systems[k];
  return (
    <View style={{ paddingBottom: 14, paddingLeft: 30, gap: 6 }}>
      {s.reasons.length === 0 ? <Body dim style={{ fontSize: 13 }}>Not enough data yet today.</Body> : null}
      {s.reasons.slice(0, 4).map((r, i) => (
        <Row key={i} style={{ justifyContent: "space-between" }}>
          <Body dim style={{ flex: 1, fontSize: 13 }}>{r.text}</Body>
          <Text style={{ color: r.delta >= 0 ? colors.good : colors.bad, fontFamily: fonts.mono, fontSize: 12 }}>
            {r.delta > 0 ? "+" : ""}{r.delta}
          </Text>
        </Row>
      ))}
    </View>
  );
}

// ---------- Nutrition ----------

export function NutritionPanel({ n, targets, compact }: { n: Nutrients; targets: Nutrients; compact?: boolean }) {
  const macros: (keyof Nutrients)[] = ["protein", "carbs", "fat", "fiber", "sugar"];
  const micros = NUTRIENT_KEYS.filter((k) => !macros.includes(k) && k !== "calories");
  const fmt = (v: number) => (v >= 100 ? Math.round(v).toString() : (Math.round(v * 10) / 10).toString());
  return (
    <View style={{ gap: 12 }}>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <Text style={{ color: colors.text, fontSize: 34, fontFamily: fonts.serif }}>
          {Math.round(n.calories)}
          <Text style={{ fontSize: 14, color: colors.textDim, fontFamily: fonts.sans }}> kcal</Text>
        </Text>
        <Text style={{ color: colors.textDim, fontFamily: fonts.mono, fontSize: 11 }}>{Math.round((n.calories / targets.calories) * 100)}% OF DAY</Text>
      </Row>
      {macros.map((k) => (
        <View key={k} style={{ gap: 5 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={{ color: colors.text, fontSize: 13.5, fontFamily: fonts.sans }}>{NUTRIENT_META[k].label}</Text>
            <Text style={{ color: colors.textDim, fontSize: 12, fontFamily: fonts.mono }}>
              {fmt(n[k])} / {targets[k]}{NUTRIENT_META[k].unit}
            </Text>
          </Row>
          <Bar value={n[k]} max={targets[k]} color={k === "sugar" && n[k] > targets[k] ? colors.bad : colors.text} height={2} />
        </View>
      ))}
      {!compact ? (
        <>
          <Label style={{ marginTop: 6 }}>Vitamins & minerals</Label>
          <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 12 }}>
            {micros.map((k) => {
              const pct = Math.round((n[k] / (targets[k] || 1)) * 100);
              const c = k === "sodium" ? (pct > 100 ? colors.bad : colors.textDim) : pct >= 60 ? colors.good : colors.textDim;
              return (
                <View key={k} style={{ width: "33%", gap: 1 }}>
                  <Text style={{ color: colors.textDim, fontSize: 11, fontFamily: fonts.sans }}>{NUTRIENT_META[k].label}</Text>
                  <Text style={{ color: colors.text, fontSize: 14, fontFamily: fonts.mono }}>
                    {fmt(n[k])}<Text style={{ color: colors.textDim, fontSize: 10 }}>{NUTRIENT_META[k].unit}</Text>
                  </Text>
                  <Text style={{ color: c, fontSize: 10, fontFamily: fonts.mono }}>{pct}%</Text>
                </View>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

// ---------- One-tap question from the agent ----------

export function QuestionCard({ q, onYes, onNo }: { q: PendingQuestion; onYes: () => void; onNo: () => void }) {
  return (
    <View style={{ borderLeftWidth: 2, borderColor: colors.accent, paddingLeft: 14, gap: 10 }}>
      <Label>Quick check</Label>
      <Body style={{ fontSize: 16 }}>{q.text}</Body>
      <Row gap={10}>
        <Button title="Yes" onPress={onYes} small style={{ flex: 1 }} />
        <Button title="No" onPress={onNo} small variant="ghost" style={{ flex: 1 }} />
      </Row>
    </View>
  );
}
