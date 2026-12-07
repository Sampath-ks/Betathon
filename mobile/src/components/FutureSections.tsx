import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { KIND_COLOR } from "@/components/CoachCard";
import { Icon } from "@/components/Icon";
import type { IconKey } from "@/components/Icon";
import { TimeEditSheet } from "@/components/TimeEditSheet";
import { Body, H2, Label, Row } from "@/components/ui";
import { useActivity } from "@/lib/activity-store";
import { fetchTodayBrief, summarizeWorkouts } from "@/lib/brief";
import type { BriefAction, TodayBrief } from "@/lib/brief";
import { fmtH, SLOT_LABEL } from "@/lib/coach";
import { EXERCISES } from "@/lib/exercise/config";
import type { ExerciseId } from "@/lib/exercise/types";
import type { ModelRow } from "@/lib/model";
import { buildPlan } from "@/lib/plan";
import { fetchCatalog, inr, recommend } from "@/lib/shop";
import type { Product } from "@/lib/shop";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import { ACTIVITY_LABEL, loadWalks } from "@/lib/track";
import type { ActivityType, Walk } from "@/lib/track";

const WEEK_MS = 7 * 86400000;

// ---------------------------------------------------------------- your model
const SOURCE_ICON: Record<ModelRow["source"], IconKey> = { "Body scan": "scan", "Face scan": "face", "Health records": "shield", Profile: "gauge" };

export function ModelSection({ rows, horizon, missing }: { rows: ModelRow[]; horizon: string; missing: { body: boolean; face: boolean } }) {
  return (
    <View style={{ gap: 6 }}>
      <H2>Your model, now → {horizon}</H2>
      <Body dim style={{ fontSize: 12.5 }}>Every scan feeds this forecast. Move the habit sliders and watch each one change.</Body>
      {rows.map((r) => {
        const c = r.trend > 0 ? colors.good : r.trend < 0 ? colors.bad : colors.textDim;
        return (
          <View key={r.key} style={styles.row}>
            <Row style={{ justifyContent: "space-between" }}>
              <Row gap={8}>
                <Icon name={SOURCE_ICON[r.source]} size={14} color={colors.textDim} />
                <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14.5, color: colors.text }}>{r.label}</Text>
              </Row>
              <Row gap={8} style={{ alignItems: "baseline" }}>
                <Text style={{ fontFamily: fonts.mono, fontSize: 12.5, color: colors.textDim }}>{r.now}</Text>
                <Icon name="arrow" size={12} color={colors.textFaint} />
                <Text style={{ fontFamily: fonts.serif, fontSize: 19, color: c }}>{r.future}</Text>
              </Row>
            </Row>
            <Text style={{ fontFamily: fonts.sans, fontSize: 12, lineHeight: 16, color: colors.textDim }}>{r.why}</Text>
          </View>
        );
      })}
      {missing.body || missing.face ? (
        <Row gap={14} style={{ paddingTop: 6 }}>
          {missing.body ? <Link text="Add a body scan" onPress={() => router.push("/scan")} /> : null}
          {missing.face ? <Link text="Add a face scan" onPress={() => router.push("/face")} /> : null}
        </Row>
      ) : null}
    </View>
  );
}

const Link = ({ text, onPress }: { text: string; onPress: () => void }) => (
  <Pressable onPress={onPress} hitSlop={8}>
    <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.accent, textDecorationLine: "underline" }}>{text}</Text>
  </Pressable>
);

// ---------------------------------------------------------------- workouts
function useWorkouts() {
  const { sessions } = useActivity();
  const [walks, setWalks] = useState<Walk[]>([]);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      loadWalks().then((w) => live && setWalks(w)).catch(() => undefined);
      return () => {
        live = false;
      };
    }, []),
  );
  return { walks, sessions };
}

export function WorkoutsSection() {
  const { walks, sessions } = useWorkouts();
  const [since] = useState(() => Date.now() - WEEK_MS);
  const w = summarizeWorkouts(walks, sessions, since);
  const km = w.gps.reduce((a, g) => a + g.km, 0);
  const reps = w.arms.reduce((a, s) => a + s.reps, 0);
  const minutes = w.gps.reduce((a, g) => a + g.min, 0) + w.arms.reduce((a, s) => a + s.min, 0);
  const items = [
    ...w.gps.map((g) => ({ when: g.when, icon: "steps" as IconKey, title: `${ACTIVITY_LABEL[g.type as ActivityType] ?? "Walk"} · ${g.km.toFixed(2)} km`, sub: `${g.min} min moving` })),
    ...w.arms.map((s) => ({ when: s.when, icon: "workout" as IconKey, title: `${EXERCISES[s.exercise as ExerciseId]?.name ?? s.exercise} · ${s.reps} reps`, sub: `${s.min} min` })),
  ].sort((a, b) => b.when.localeCompare(a.when));

  return (
    <View style={{ gap: 6 }}>
      <H2>Workouts this week</H2>
      <Row style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: 12 }}>
        <Stat label="Active min" value={String(minutes)} />
        <Stat label="Distance" value={`${km.toFixed(1)} km`} />
        <Stat label="Reps" value={String(reps)} />
      </Row>
      {items.slice(0, 8).map((it, i) => (
        <Row key={i} gap={12} style={styles.row}>
          <Icon name={it.icon} size={16} color={colors.good} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14.5, color: colors.text }}>{it.title}</Text>
            <Text style={{ fontFamily: fonts.sans, fontSize: 12, color: colors.textDim }}>{it.sub}</Text>
          </View>
          <Text style={{ fontFamily: fonts.mono, fontSize: 10.5, color: colors.textDim }}>
            {new Date(it.when).toLocaleDateString(undefined, { weekday: "short" }).toUpperCase()}
          </Text>
        </Row>
      ))}
      {!items.length ? <Body dim style={{ fontSize: 13 }}>Nothing yet this week. Every walk, run and workout you track shows up here and moves the forecast.</Body> : null}
      <Row gap={14} style={{ paddingTop: 4 }}>
        <Link text="Record a walk or run" onPress={() => router.push("/move")} />
        <Link text="Track a workout" onPress={() => router.push("/activity")} />
      </Row>
    </View>
  );
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <View style={{ flex: 1, gap: 2 }}>
    <Text style={{ fontFamily: fonts.mono, fontSize: 9.5, letterSpacing: 1, color: colors.textDim }}>{label.toUpperCase()}</Text>
    <Text style={{ fontFamily: fonts.serif, fontSize: 24, color: colors.text }}>{value}</Text>
  </View>
);

// ---------------------------------------------------------------- AI brief
const STATUS = {
  on_track: { word: "On track", color: colors.good },
  slipping: { word: "Slipping", color: colors.warn },
  off_track: { word: "Not going well", color: colors.bad },
} as const;
const ACTION_ICON: Record<BriefAction["kind"], IconKey> = { eat: "meal", move: "steps", sleep: "moon", mind: "mind", skin: "face" };
const ACTION_COLOR: Record<BriefAction["kind"], string> = { ...KIND_COLOR, skin: colors.pink };

// One brief per app session unless the user refreshes; it's an AI call.
let cached: TodayBrief | null = null;

export function TodayBriefSection() {
  const { state, today, history, systems, latestScan, setSlotTime } = useStore();
  const { walks, sessions } = useWorkouts();
  const [brief, setBrief] = useState<TodayBrief | null>(cached);
  const [busy, setBusy] = useState(false);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [editing, setEditing] = useState<BriefAction | null>(null);
  const face = state.faces?.at(-1) ?? null;

  useEffect(() => {
    fetchCatalog().then(setCatalog).catch(() => undefined);
  }, []);

  const plan = useMemo(
    () => (state.profile ? buildPlan(state.profile, latestScan?.metrics ?? null, today, latestScan?.date ?? null, new Date(), state.health) : null),
    [state.profile, latestScan, today, state.health],
  );
  const recs = useMemo(
    () => recommend(catalog, { plan, face, health: state.health, headForwardDeg: latestScan?.metrics.headForwardDeg, sleepHours: today.sleepHours || undefined }),
    [catalog, plan, face, state.health, latestScan, today.sleepHours],
  );

  const refresh = useCallback(async () => {
    if (!state.profile || !systems || !plan) return;
    setBusy(true);
    const b = await fetchTodayBrief({
      serverUrl: state.settings.serverUrl, profile: state.profile, today, history, systems, plan,
      scan: latestScan, face, health: state.health, workouts: summarizeWorkouts(walks, sessions, Date.now() - WEEK_MS),
      recs, schedule: state.schedule ?? {},
    });
    cached = b;
    setBrief(b);
    setBusy(false);
  }, [state.profile, state.settings.serverUrl, state.health, state.schedule, systems, plan, today, history, latestScan, face, walks, sessions, recs]);

  // First open: fetch once the catalogue is in, so product picks can be included.
  useEffect(() => {
    if (cached || !catalog.length) return;
    // A beat for the saved walks to load, so the AI sees this week's GPS workouts too.
    const t = setTimeout(refresh, 600);
    return () => clearTimeout(t);
  }, [catalog.length, refresh]);

  const saveTime = (a: BriefAction, h: number | null) => {
    setSlotTime(a.slot, h);
    if (brief && h != null) {
      const next = { ...brief, actions: brief.actions.map((x) => (x === a ? { ...x, time: h } : x)).sort((x, y) => x.time - y.time) };
      cached = next;
      setBrief(next);
    }
    setEditing(null);
  };

  const st = brief ? STATUS[brief.status] : null;
  return (
    <View style={{ gap: 10 }}>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <H2>Today, from your AI</H2>
        <Pressable onPress={refresh} disabled={busy} hitSlop={10}>
          <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: busy ? colors.textFaint : colors.accent, textDecorationLine: "underline" }}>
            {busy ? "Thinking…" : "Refresh"}
          </Text>
        </Pressable>
      </Row>

      {!brief ? (
        <Row gap={10} style={{ paddingVertical: 20 }}>
          <ActivityIndicator color={colors.textDim} />
          <Body dim>Reading your scans, habits and workouts…</Body>
        </Row>
      ) : (
        <>
          <View style={[styles.status, { borderColor: st!.color }]}>
            <Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.2, color: st!.color }}>{st!.word.toUpperCase()}</Text>
            <Text style={{ fontFamily: fonts.serif, fontSize: 22, lineHeight: 27, color: colors.text }}>{brief.headline}</Text>
            <Body dim style={{ fontSize: 13.5 }}>{brief.why}</Body>
          </View>

          <Label>What to do with the rest of today · tap a time to change it</Label>
          {brief.actions.map((a, i) => {
            const mine = state.schedule?.[a.slot] != null;
            return (
              <Row key={`${a.slot}-${i}`} gap={12} style={[styles.row, { alignItems: "flex-start" }]}>
                <Pressable onPress={() => setEditing(a)} hitSlop={8} style={{ width: 62, marginTop: 3, gap: 2 }}>
                  <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: mine ? colors.accent : colors.textDim }}>{fmtH(a.time)}</Text>
                  <Text style={{ fontFamily: fonts.mono, fontSize: 8.5, letterSpacing: 1, color: colors.textFaint, textDecorationLine: "underline" }}>{mine ? "YOURS" : "EDIT"}</Text>
                </Pressable>
                <Icon name={ACTION_ICON[a.kind]} size={16} color={ACTION_COLOR[a.kind]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: fonts.sansMedium, fontSize: 15, color: colors.text }}>{a.title}</Text>
                  <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, lineHeight: 17, color: colors.textDim }}>{a.detail}</Text>
                </View>
              </Row>
            );
          })}

          {brief.foods.length ? (
            <View style={{ gap: 4 }}>
              <Label>Eat today</Label>
              {brief.foods.map((f, i) => (
                <Row key={i} gap={10} style={[styles.row, { alignItems: "flex-start" }]}>
                  <Icon name="meal" size={15} color={colors.warn} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14.5, color: colors.text }}>{f.name}</Text>
                    <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>{f.why}</Text>
                  </View>
                </Row>
              ))}
            </View>
          ) : null}

          {brief.products.length ? (
            <View style={{ gap: 4 }}>
              <Label>Worth getting</Label>
              {brief.products.map((bp) => {
                const p = catalog.find((c) => c.id === bp.id);
                if (!p) return null;
                return (
                  <Row key={p.id} gap={12} style={[styles.row, { alignItems: "center" }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14.5, color: colors.text }}>{p.name}</Text>
                      <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.accent2 }}>{bp.why}</Text>
                    </View>
                    <Pressable onPress={() => Linking.openURL(p.affiliateUrl)} style={styles.buy}>
                      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12.5, color: colors.onAccent }}>{inr(p.priceInr)}</Text>
                      <Icon name="external" size={12} color={colors.onAccent} />
                    </Pressable>
                  </Row>
                );
              })}
              <Link text="See all picks" onPress={() => router.push("/shop")} />
            </View>
          ) : null}

          <Text style={{ fontFamily: fonts.serifItalic, fontSize: 17, color: colors.text }}>{brief.encouragement}</Text>
          <Text style={{ fontFamily: fonts.mono, fontSize: 9.5, letterSpacing: 0.8, color: colors.textFaint }}>
            {brief.source === "ai" ? "WRITTEN BY AI" : "OFFLINE PLAN · CONNECT THE AI SERVER FOR A PERSONAL ONE"} · {new Date(brief.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </Text>
        </>
      )}

      <TimeEditSheet
        open={!!editing}
        title={editing ? SLOT_LABEL[editing.slot] ?? editing.title : ""}
        current={editing?.time ?? 12}
        suggested={editing?.time ?? 12}
        onSave={(h) => editing && saveTime(editing, h)}
        onReset={() => editing && saveTime(editing, null)}
        onClose={() => setEditing(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 10, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  status: { gap: 6, padding: 16, borderRadius: 14, borderWidth: 1.5 },
  buy: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.accent, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
});
