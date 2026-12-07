import Slider from "@react-native-community/slider";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { PixelTwin } from "@/components/PixelTwin";
import { Bar, Body, Button, Card, H1, H2, Label, Row, Screen, Stat } from "@/components/ui";
import { dateKey } from "@/lib/demo";
import { computeSystems, currentPath, projectFuture, twinMood, twinScore } from "@/lib/engine";
import type { FutureInputs } from "@/lib/engine";
import { defaultSprite } from "@/lib/pixel";
import { useStore } from "@/lib/store";
import { SYSTEM_META, colors, mono, scoreColor } from "@/lib/theme";
import { SYSTEM_KEYS } from "@/lib/types";

const HORIZONS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];

const BETTER: FutureInputs = { sleep: 8, steps: 10000, sugar: 25, screen: 2.5, workouts: 4 };

const SLIDERS: { key: keyof FutureInputs; label: string; min: number; max: number; step: number; fmt: (v: number) => string }[] = [
  { key: "sleep", label: "😴 Sleep", min: 4, max: 10, step: 0.5, fmt: (v) => `${v}h` },
  { key: "steps", label: "🚶 Steps", min: 1000, max: 16000, step: 500, fmt: (v) => v.toLocaleString() },
  { key: "sugar", label: "🍩 Sugar", min: 10, max: 120, step: 5, fmt: (v) => `${v}g` },
  { key: "screen", label: "📱 Screen", min: 1, max: 10, step: 0.5, fmt: (v) => `${v}h` },
  { key: "workouts", label: "🏋️ Workouts", min: 0, max: 7, step: 1, fmt: (v) => `${v}/wk` },
];

const EXPERIMENTS = [
  { id: "no-screen", title: "📵 No screens after 11pm", target: "recovery" },
  { id: "walk", title: "🚶 10k steps every day", target: "heart" },
  { id: "sugar", title: "🍩 No added sugar", target: "metabolism" },
  { id: "sleep", title: "😴 Lights out by 11pm", target: "recovery" },
];

export default function FutureScreen() {
  const store = useStore();
  const { state, systems, history, latestScan, today } = store;
  const profile = state.profile!;
  const path = useMemo(() => currentPath(history), [history]);
  const [inputs, setInputs] = useState<FutureInputs>(path);
  const [days, setDays] = useState(90);
  const sprite = useMemo(() => latestScan?.sprite ?? defaultSprite(profile.sex), [latestScan, profile.sex]);
  if (!systems) return null;

  const future = projectFuture(systems, inputs, profile, days);
  const nowMood = twinMood(today, systems);
  const nowScore = twinScore(systems);
  const futureAura = future.score >= 72 ? colors.good : future.score >= 55 ? colors.accent : colors.bad;
  const exp = state.experiment;

  const experimentProgress = (() => {
    if (!exp) return null;
    const start = new Date(exp.startDate);
    const elapsed = Math.min(exp.days, Math.floor((Date.now() - start.getTime()) / 86400000) + 1);
    const since = history.filter((d) => d.date >= dateKey(start));
    const avg = since.length
      ? Math.round(since.reduce((s, d) => s + twinScore(computeSystems(d, profile)), 0) / since.length)
      : exp.baseline;
    return { elapsed, avg, delta: avg - exp.baseline };
  })();

  return (
    <Screen>
      <Label>What if?</Label>
      <H1>Future self</H1>
      <Body dim>Move the sliders and watch your twin change. Today on the left, future you on the right.</Body>

      <Card style={{ backgroundColor: colors.bgSoft }}>
        <Row style={{ justifyContent: "space-around", alignItems: "flex-end" }}>
          <View style={{ alignItems: "center", gap: 6 }}>
            <PixelTwin sprite={sprite} height={200} aura={nowMood.aura} slouch={nowMood.slouch} bobMs={nowMood.bobMs} ghost />
            <Text style={{ color: colors.textDim, fontWeight: "700" }}>Today</Text>
            <Text style={{ color: scoreColor(nowScore), fontFamily: mono, fontWeight: "800", fontSize: 18 }}>{nowScore}</Text>
          </View>
          <Text style={{ color: colors.textFaint, fontSize: 26, marginBottom: 80 }}>→</Text>
          <View style={{ alignItems: "center", gap: 6 }}>
            <PixelTwin
              sprite={sprite}
              height={200}
              aura={futureAura}
              slouch={future.slouch}
              waistScale={future.waistScale}
              glow={future.score / 100}
              bubble={future.score >= 72 ? "✨" : future.score < 55 ? "😵" : ""}
              bobMs={future.score >= 72 ? 1100 : 2200}
            />
            <Text style={{ color: colors.text, fontWeight: "700" }}>In {HORIZONS.find((h) => h.days === days)?.label}</Text>
            <Text style={{ color: scoreColor(future.score), fontFamily: mono, fontWeight: "800", fontSize: 18 }}>{future.score}</Text>
          </View>
        </Row>
        <Text style={{ color: futureAura, fontWeight: "800", textAlign: "center", fontSize: 16 }}>{future.headline}</Text>
      </Card>

      <Row>
        {HORIZONS.map((h) => (
          <Pressable
            key={h.days}
            onPress={() => setDays(h.days)}
            style={{ flex: 1, padding: 10, borderRadius: 12, alignItems: "center", backgroundColor: days === h.days ? colors.accent : colors.card, borderWidth: 1, borderColor: colors.border }}
          >
            <Text style={{ color: colors.text, fontWeight: "700" }}>{h.label}</Text>
          </Pressable>
        ))}
      </Row>

      <Card>
        <Row>
          <Stat label="Body age" value={`${future.bodyAge}`} sub={`you are ${profile.age}`} color={future.bodyAge <= profile.age ? colors.good : colors.bad} />
          <Stat
            label="Weight"
            value={`${future.weightDeltaKg > 0 ? "+" : ""}${future.weightDeltaKg}kg`}
            color={future.weightDeltaKg > 1 ? colors.warn : future.weightDeltaKg < -0.5 ? colors.good : colors.text}
          />
          <Stat label="Posture" value={future.slouch > 0.5 ? "Slumped" : future.slouch > 0.25 ? "Rounded" : "Upright"} />
        </Row>
        {SYSTEM_KEYS.map((k) => (
          <View key={k} style={{ gap: 3 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Text style={{ color: colors.text, fontSize: 13 }}>{SYSTEM_META[k].emoji} {SYSTEM_META[k].label}</Text>
              <Text style={{ color: colors.textDim, fontFamily: mono, fontSize: 12 }}>
                {systems[k].score} → <Text style={{ color: scoreColor(future.systems[k]), fontWeight: "800" }}>{future.systems[k]}</Text>
              </Text>
            </Row>
            <Bar value={future.systems[k]} color={scoreColor(future.systems[k])} height={5} />
          </View>
        ))}
      </Card>

      <Card>
        <Row style={{ justifyContent: "space-between" }}>
          <Label>Your habits</Label>
          <Row gap={6}>
            <Button title="My path" small variant="ghost" onPress={() => setInputs(path)} />
            <Button title="Better path" small onPress={() => setInputs(BETTER)} />
          </Row>
        </Row>
        {SLIDERS.map((s) => (
          <View key={s.key}>
            <Row style={{ justifyContent: "space-between" }}>
              <Body>{s.label}</Body>
              <Text style={{ color: colors.text, fontFamily: mono, fontWeight: "800" }}>{s.fmt(inputs[s.key])}</Text>
            </Row>
            <Slider
              minimumValue={s.min}
              maximumValue={s.max}
              step={s.step}
              value={inputs[s.key]}
              onValueChange={(v) => setInputs((p) => ({ ...p, [s.key]: v }))}
              minimumTrackTintColor={colors.accent}
              maximumTrackTintColor={colors.border}
              thumbTintColor={colors.accent2}
            />
          </View>
        ))}
        <Body dim style={{ fontSize: 11 }}>Projection blends your current scores toward the habit target over ~3 weeks of adaptation. A wellness estimate, not a medical forecast.</Body>
      </Card>

      <H2>7-day body experiment</H2>
      {exp && experimentProgress ? (
        <Card style={{ borderColor: colors.accent2 }}>
          <Body style={{ fontWeight: "800" }}>{exp.title}</Body>
          <Body dim>Day {experimentProgress.elapsed} of {exp.days}</Body>
          <Bar value={experimentProgress.elapsed} max={exp.days} color={colors.accent2} />
          <Row>
            <Stat label="Before" value={`${exp.baseline}`} />
            <Stat label="Now (avg)" value={`${experimentProgress.avg}`} color={scoreColor(experimentProgress.avg)} />
            <Stat label="Change" value={`${experimentProgress.delta >= 0 ? "+" : ""}${experimentProgress.delta}`} color={experimentProgress.delta >= 0 ? colors.good : colors.bad} />
          </Row>
          <Button title="End experiment" small variant="ghost" onPress={() => store.setExperiment(null)} />
        </Card>
      ) : (
        <Card>
          <Body dim>Pick one change. Your twin measures the before and after.</Body>
          {EXPERIMENTS.map((e) => (
            <Button
              key={e.id}
              title={e.title}
              variant="soft"
              small
              onPress={() =>
                store.setExperiment({ id: e.id, title: e.title, startDate: new Date().toISOString(), days: 7, baseline: nowScore })
              }
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
