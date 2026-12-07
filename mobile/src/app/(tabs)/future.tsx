import Slider from "@react-native-community/slider";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, type IconKey } from "@/components/Icon";
import { AnatomyReveal } from "@/components/AnatomyReveal";
import { ModelSection, TodayBriefSection, WorkoutsSection } from "@/components/FutureSections";
import { Body, H1, Label, Row, Screen } from "@/components/ui";
import { currentPath, projectFuture, sugarIntake, twinMood, twinScore } from "@/lib/engine";
import type { FutureInputs } from "@/lib/engine";
import { modelRows } from "@/lib/model";
import { useStore } from "@/lib/store";
import { colors, fonts, scoreColor } from "@/lib/theme";

const FIG_W = 120;

const HORIZONS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];

const BETTER: FutureInputs = { sleep: 8, steps: 10000, sugar: 25, screen: 2.5, workouts: 4 };

const SLIDERS: { key: keyof FutureInputs; icon: IconKey; label: string; min: number; max: number; step: number; fmt: (v: number) => string }[] = [
  { key: "sleep", icon: "sleep", label: "Sleep", min: 4, max: 10, step: 0.5, fmt: (v) => `${v} h` },
  { key: "steps", icon: "steps", label: "Steps", min: 1000, max: 16000, step: 500, fmt: (v) => v.toLocaleString() },
  { key: "sugar", icon: "sugar", label: "Sugar", min: 10, max: 120, step: 5, fmt: (v) => `${v} g` },
  { key: "screen", icon: "phone", label: "Screen", min: 1, max: 10, step: 0.5, fmt: (v) => `${v} h` },
  { key: "workouts", icon: "workout", label: "Workouts", min: 0, max: 7, step: 1, fmt: (v) => `${v} / wk` },
];

function Figure({ title, score, children }: { title: string; score: number; children: React.ReactNode }) {
  return (
    <View style={{ alignItems: "center", gap: 4 }}>
      {children}
      <Text style={{ fontFamily: fonts.mono, fontSize: 10.5, letterSpacing: 1.2, color: colors.textDim }}>{title.toUpperCase()}</Text>
      <Text style={{ fontFamily: fonts.serif, fontSize: 30, color: scoreColor(score) }}>{score}</Text>
    </View>
  );
}

export default function FutureScreen() {
  const store = useStore();
  const { state, systems, history, today, latestScan } = store;
  const profile = state.profile!;
  const path = useMemo(() => currentPath(history), [history]);
  const sugar = useMemo(() => sugarIntake(history), [history]);
  const [inputs, setInputs] = useState<FutureInputs>(path);
  const [days, setDays] = useState(90);
  if (!systems) return null;

  const future = projectFuture(systems, inputs, profile, days);
  const nowMood = twinMood(today, systems);
  const nowScore = twinScore(systems);
  const futureAura = future.score >= 72 ? colors.good : future.score >= 55 ? colors.warn : colors.bad;
  const horizon = HORIZONS.find((h) => h.days === days)?.label ?? "";
  // Every scan feeds the forecast: body (waist, posture), face (tiredness, skin), health records.
  const rows = modelRows({
    profile, scan: latestScan, face: state.faces?.at(-1) ?? null, health: state.health,
    path, inputs, days, weightDeltaKg: future.weightDeltaKg,
  });
  const onBetter = (Object.keys(BETTER) as (keyof FutureInputs)[]).every((k) => inputs[k] === BETTER[k]);

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Label>What if?</Label>
        <H1>Future you</H1>
      </View>

      {/* The same smooth 2D figure as the Body tab. The future one is reshaped by the
          projected waist change and leans forward when posture is projected to slip. */}
      <Row style={{ justifyContent: "space-around", alignItems: "flex-end", marginTop: 4 }}>
        <Figure title="Today" score={nowScore}>
          <View style={{ borderBottomWidth: 2, borderBottomColor: nowMood.aura, paddingBottom: 4 }}>
            <AnatomyReveal width={FIG_W} interactive={false} />
          </View>
        </Figure>
        <View style={{ marginBottom: 70 }}>
          <Icon name="arrow" size={20} color={colors.textFaint} />
        </View>
        <Figure title={`In ${horizon}`} score={future.score}>
          <View style={{ borderBottomWidth: 2, borderBottomColor: futureAura, paddingBottom: 4 }}>
            <View style={{ transform: [{ scaleX: Math.max(0.85, Math.min(1.18, future.waistScale)) }, { rotate: `${Math.min(4, future.slouch * 6)}deg` }], opacity: 0.55 + (future.score / 100) * 0.45 }}>
              <AnatomyReveal width={FIG_W} interactive={false} />
            </View>
          </View>
        </Figure>
      </Row>

      <Text style={{ fontFamily: fonts.serifItalic, fontSize: 20, color: colors.text, textAlign: "center" }}>{future.headline}</Text>
      <Text style={{ fontFamily: fonts.mono, fontSize: 11.5, color: colors.textDim, textAlign: "center" }}>
        BODY AGE {future.bodyAge} · WEIGHT {future.weightDeltaKg > 0 ? "+" : ""}
        {future.weightDeltaKg} KG
      </Text>

      {/* Horizon: one segmented control */}
      <Row gap={0} style={{ borderWidth: 1, borderColor: colors.text, borderRadius: 8, overflow: "hidden" }}>
        {HORIZONS.map((h) => {
          const on = days === h.days;
          return (
            <Pressable key={h.days} onPress={() => setDays(h.days)} style={{ flex: 1, paddingVertical: 9, alignItems: "center", backgroundColor: on ? colors.text : "transparent" }}>
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: on ? colors.bg : colors.text }}>{h.label}</Text>
            </Pressable>
          );
        })}
      </Row>

      <View style={{ gap: 6 }}>
        <Row style={{ justifyContent: "space-between" }}>
          <Label>If you keep these habits</Label>
          <Pressable hitSlop={8} onPress={() => setInputs(onBetter ? path : BETTER)}>
            <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.accent, textDecorationLine: "underline" }}>
              {onBetter ? "Back to my path" : "Show a better path"}
            </Text>
          </Pressable>
        </Row>
        {SLIDERS.map((s) => (
          <View key={s.key}>
            <Row style={{ justifyContent: "space-between" }}>
              <Row gap={10}>
                <Icon name={s.icon} size={17} color={colors.textDim} />
                <Body>{s.label}</Body>
              </Row>
              <Text style={{ color: colors.text, fontFamily: fonts.mono, fontSize: 13 }}>{s.fmt(inputs[s.key])}</Text>
            </Row>
            {s.key === "sugar" ? (
              <Text style={{ fontFamily: fonts.sans, fontSize: 12, color: colors.textDim, marginLeft: 27, marginTop: 2 }}>
                {sugar.meals
                  ? `${Math.round(sugar.grams)} g a day from ${sugar.meals} meal${sugar.meals === 1 ? "" : "s"} you logged`
                  : "Log meals in Food to measure your real sugar"}
              </Text>
            ) : null}
            <Slider
              minimumValue={s.min}
              maximumValue={s.max}
              step={s.step}
              value={inputs[s.key]}
              onValueChange={(v) => setInputs((p) => ({ ...p, [s.key]: v }))}
              minimumTrackTintColor={colors.text}
              maximumTrackTintColor={colors.border}
              thumbTintColor={colors.text}
            />
          </View>
        ))}
      </View>

      <ModelSection rows={rows} horizon={horizon} missing={{ body: !latestScan, face: !state.faces?.length }} />

      <TodayBriefSection />

      <WorkoutsSection />

      <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.textFaint }}>A wellness estimate, not a medical forecast.</Text>
    </Screen>
  );
}
