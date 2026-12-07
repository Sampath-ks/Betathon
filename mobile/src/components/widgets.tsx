import { useEffect, useMemo } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import Svg, { Circle, G, Line, Path, Text as SvgText } from "react-native-svg";
import { clock, hourOf } from "@/lib/engine";
import type { RippleNode } from "@/lib/engine";
import { NUTRIENT_KEYS, NUTRIENT_META } from "@/lib/nutrition";
import { SYSTEM_META, colors, mono, scoreColor } from "@/lib/theme";
import { SYSTEM_KEYS } from "@/lib/types";
import type { DayLog, Nutrients, PendingQuestion, SystemKey, Systems } from "@/lib/types";
import { Bar, Body, Button, Card, Label, Row } from "./ui";

// ---------- Ripple chain ----------

export function RippleChain({ nodes, tone }: { nodes: RippleNode[]; tone: "bad" | "good" }) {
  const anims = useMemo(() => nodes.map(() => new Animated.Value(0)), [nodes]);
  useEffect(() => {
    Animated.stagger(
      220,
      anims.map((a) => Animated.spring(a, { toValue: 1, useNativeDriver: true, friction: 6 })),
    ).start();
  }, [anims]);
  const color = tone === "bad" ? colors.bad : colors.good;
  return (
    <View style={{ gap: 0 }}>
      {nodes.map((n, i) => {
        const a = anims[i] ?? new Animated.Value(1);
        return (
          <Animated.View
            key={`${n.label}-${i}`}
            style={{ opacity: a, transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [-30, 0] }) }] }}
          >
            <Row gap={12}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: color + "22", borderWidth: 1, borderColor: color + "88", alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontSize: 20 }}>{n.icon}</Text>
              </View>
              <Body style={{ flex: 1, fontWeight: "600" }}>{n.label}</Body>
            </Row>
            {i < nodes.length - 1 ? (
              <View style={{ marginLeft: 19, height: 16, width: 2, backgroundColor: color + "88" }} />
            ) : null}
          </Animated.View>
        );
      })}
    </View>
  );
}

// ---------- System tiles ----------

export function SystemGrid({ systems, onPress, selected }: { systems: Systems; onPress?: (k: SystemKey) => void; selected?: SystemKey | null }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {SYSTEM_KEYS.map((k) => {
        const s = systems[k];
        const m = SYSTEM_META[k];
        const c = scoreColor(s.score);
        return (
          <Pressable
            key={k}
            onPress={() => onPress?.(k)}
            style={{
              width: "31%", flexGrow: 1, backgroundColor: selected === k ? colors.cardHi : colors.card,
              borderRadius: 14, borderWidth: 1, borderColor: selected === k ? c : colors.border, padding: 10, gap: 6,
            }}
          >
            <Row gap={6}>
              <Text style={{ fontSize: 16 }}>{m.emoji}</Text>
              <Text style={{ color: colors.textDim, fontSize: 12, fontWeight: "700" }}>{m.label}</Text>
            </Row>
            <Text style={{ color: c, fontSize: 22, fontWeight: "800", fontFamily: mono }}>{s.score}</Text>
            <Bar value={s.score} color={c} height={5} />
          </Pressable>
        );
      })}
    </View>
  );
}

export function SystemDetail({ k, systems }: { k: SystemKey; systems: Systems }) {
  const s = systems[k];
  const m = SYSTEM_META[k];
  return (
    <Card>
      <Row>
        <Text style={{ fontSize: 22 }}>{m.emoji}</Text>
        <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800" }}>{m.label}</Text>
        <Text style={{ color: scoreColor(s.score), fontSize: 18, fontWeight: "800", fontFamily: mono, marginLeft: "auto" }}>{s.score}/100</Text>
      </Row>
      <Label>Why this score</Label>
      {s.reasons.length === 0 ? <Body dim>Not enough data yet. Log a little more of your day.</Body> : null}
      {s.reasons.slice(0, 6).map((r, i) => (
        <Row key={i} style={{ justifyContent: "space-between" }}>
          <Body style={{ flex: 1 }}>{r.text}</Body>
          <Text style={{ color: r.delta >= 0 ? colors.good : colors.bad, fontWeight: "800", fontFamily: mono }}>
            {r.delta > 0 ? "+" : ""}{r.delta}
          </Text>
        </Row>
      ))}
    </Card>
  );
}

// ---------- Body clock ----------

function arcPath(cx: number, cy: number, r: number, h0: number, h1: number): string {
  const a = (h: number) => ((h % 24) / 24) * Math.PI * 2 - Math.PI / 2;
  let span = h1 - h0;
  if (span < 0) span += 24;
  const x0 = cx + r * Math.cos(a(h0));
  const y0 = cy + r * Math.sin(a(h0));
  const x1 = cx + r * Math.cos(a(h0 + span));
  const y1 = cy + r * Math.sin(a(h0 + span));
  return `M ${x0} ${y0} A ${r} ${r} 0 ${span > 12 ? 1 : 0} 1 ${x1} ${y1}`;
}

export function BodyClock({ day, size = 240 }: { day: DayLog; size?: number }) {
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2 - 22;
  const pt = (h: number, r: number) => {
    const a = ((h % 24) / 24) * Math.PI * 2 - Math.PI / 2;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  };
  const workout = day.places.find((p) => p.kind === "gym");
  return (
    <View style={{ alignItems: "center" }}>
      <Svg width={size} height={size}>
        <Circle cx={cx} cy={cy} r={R} stroke={colors.border} strokeWidth={14} fill="none" />
        {/* Natural rhythm: wind-down window 21:30-23:00 */}
        <Path d={arcPath(cx, cy, R + 14, 21.5, 23)} stroke={colors.accent + "66"} strokeWidth={4} fill="none" />
        {day.sleepHours > 0 ? (
          <Path d={arcPath(cx, cy, R, day.bedtime, day.wakeTime)} stroke={colors.accent2} strokeWidth={14} fill="none" strokeLinecap="round" />
        ) : null}
        {day.lateScreenMin > 0 ? (
          <Path d={arcPath(cx, cy, R - 16, 23, 23 + day.lateScreenMin / 60)} stroke={colors.blue} strokeWidth={8} fill="none" strokeLinecap="round" />
        ) : null}
        {workout ? (
          <Path d={arcPath(cx, cy, R - 16, hourOf(workout.start), hourOf(workout.start) + workout.minutes / 60)} stroke={colors.good} strokeWidth={8} fill="none" strokeLinecap="round" />
        ) : null}
        {day.meals.map((m) => {
          const p = pt(hourOf(m.time), R);
          return <Circle key={m.id} cx={p.x} cy={p.y} r={6} fill={m.glycemic === "spike" ? colors.bad : colors.warn} stroke={colors.bg} strokeWidth={2} />;
        })}
        {[0, 6, 12, 18].map((h) => {
          const p = pt(h, R - 34);
          const l1 = pt(h, R - 9);
          const l2 = pt(h, R + 9);
          return (
            <G key={h}>
              <Line x1={l1.x} y1={l1.y} x2={l2.x} y2={l2.y} stroke={colors.textFaint} strokeWidth={1} />
              <SvgText x={p.x} y={p.y + 4} fill={colors.textDim} fontSize={11} textAnchor="middle">
                {h === 0 ? "12am" : h === 12 ? "12pm" : clock(h).replace(":00", "")}
              </SvgText>
            </G>
          );
        })}
      </Svg>
      <Row gap={12} style={{ flexWrap: "wrap", justifyContent: "center" }}>
        <Legend color={colors.accent2} text="Sleep" />
        <Legend color={colors.warn} text="Meal" />
        <Legend color={colors.bad} text="Sugar spike" />
        <Legend color={colors.blue} text="Late screen" />
        <Legend color={colors.good} text="Workout" />
        <Legend color={colors.accent} text="Wind-down window" />
      </Row>
    </View>
  );
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <Row gap={4}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      <Text style={{ color: colors.textDim, fontSize: 11 }}>{text}</Text>
    </Row>
  );
}

// ---------- Nutrition ----------

export function NutritionPanel({ n, targets, compact }: { n: Nutrients; targets: Nutrients; compact?: boolean }) {
  const macros: (keyof Nutrients)[] = ["protein", "carbs", "fat", "fiber", "sugar"];
  const micros = NUTRIENT_KEYS.filter((k) => !macros.includes(k) && k !== "calories");
  const macroColor: Partial<Record<keyof Nutrients, string>> = {
    protein: colors.blue, carbs: colors.warn, fat: colors.pink, fiber: colors.good, sugar: colors.bad,
  };
  const fmt = (v: number) => (v >= 100 ? Math.round(v).toString() : (Math.round(v * 10) / 10).toString());
  return (
    <View style={{ gap: 10 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <View>
          <Label>Calories</Label>
          <Text style={{ color: colors.text, fontSize: 30, fontWeight: "800", fontFamily: mono }}>
            {Math.round(n.calories)}
            <Text style={{ fontSize: 14, color: colors.textDim }}> kcal</Text>
          </Text>
        </View>
        <Text style={{ color: colors.textDim, fontFamily: mono }}>{Math.round((n.calories / targets.calories) * 100)}% of day</Text>
      </Row>
      {macros.map((k) => (
        <View key={k} style={{ gap: 4 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: "600" }}>{NUTRIENT_META[k].label}</Text>
            <Text style={{ color: colors.textDim, fontSize: 12, fontFamily: mono }}>
              {fmt(n[k])}{NUTRIENT_META[k].unit} / {targets[k]}{NUTRIENT_META[k].unit}
            </Text>
          </Row>
          <Bar value={n[k]} max={targets[k]} color={macroColor[k]} height={6} />
        </View>
      ))}
      {!compact ? (
        <>
          <Label style={{ marginTop: 6 }}>Vitamins & minerals</Label>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {micros.map((k) => {
              const pct = Math.round((n[k] / (targets[k] || 1)) * 100);
              const c = k === "sodium" ? (pct > 100 ? colors.bad : colors.good) : pct >= 60 ? colors.good : pct >= 25 ? colors.warn : colors.textFaint;
              return (
                <View key={k} style={{ width: "31%", flexGrow: 1, backgroundColor: colors.bgSoft, borderRadius: 10, padding: 8, gap: 2 }}>
                  <Text style={{ color: colors.textDim, fontSize: 11 }}>{NUTRIENT_META[k].label}</Text>
                  <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700", fontFamily: mono }}>
                    {fmt(n[k])}<Text style={{ color: colors.textDim, fontSize: 10 }}>{NUTRIENT_META[k].unit}</Text>
                  </Text>
                  <Text style={{ color: c, fontSize: 10, fontWeight: "700" }}>{pct}% DV</Text>
                </View>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

// ---------- One-tap question ----------

export function QuestionCard({ q, onYes, onNo }: { q: PendingQuestion; onYes: () => void; onNo: () => void }) {
  return (
    <Card style={{ borderColor: colors.accent + "88" }}>
      <Label>🤖 Your agent asks</Label>
      <Body style={{ fontWeight: "600", fontSize: 15 }}>{q.text}</Body>
      <Row>
        <Button title="✅ Yes" onPress={onYes} small style={{ flex: 1 }} />
        <Button title="❌ No" onPress={onNo} small variant="ghost" style={{ flex: 1 }} />
      </Row>
    </Card>
  );
}

export function systemsToScores(s: Systems): Record<SystemKey, number> {
  return Object.fromEntries(SYSTEM_KEYS.map((k) => [k, s[k].score])) as Record<SystemKey, number>;
}
