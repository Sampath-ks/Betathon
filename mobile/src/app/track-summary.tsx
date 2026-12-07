/**
 * Summary of one tracking session: the AI coach's notes on the whole workout (with today and the
 * week), then each detected exercise with its replay, stats and notes.
 */
import { router, useLocalSearchParams } from "expo-router";
import * as Speech from "expo-speech";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { ExerciseFigure } from "@/components/exercise/ExerciseFigure";
import { ExerciseIcon } from "@/components/exercise/ExerciseIcon";
import { ActivityInsightCard, ExerciseInsightView } from "@/components/exercise/Insight";
import { CountUp } from "@/components/exercise/parts";
import { useReplay } from "@/components/exercise/useReplay";
import { Body, Button, Card, H1, Label, Pill, Row, Screen } from "@/components/ui";
import { useActivity } from "@/lib/activity-store";
import { coachExercise, coachSession } from "@/lib/exercise/coach";
import { EXERCISES } from "@/lib/exercise/config";
import { flagCounts } from "@/lib/exercise/summary";
import type { WorkoutSession } from "@/lib/exercise/types";
import { useStore } from "@/lib/store";
import { colors, fonts, mono, scoreColor } from "@/lib/theme";

function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function TrackSummaryScreen() {
  const { track, fresh } = useLocalSearchParams<{ track?: string; fresh?: string }>();
  const activity = useActivity();
  const bouts = useMemo(() => (track ? activity.getTrack(track) : []), [activity, track]);
  if (!track || !bouts.length) {
    return (
      <Screen>
        <Body dim>{"This workout isn't available any more."}</Body>
        <Button title="Back" onPress={() => router.replace("/activity")} />
      </Screen>
    );
  }
  return <Summary trackId={track} bouts={bouts} fresh={fresh === "1"} />;
}

function Summary({ trackId, bouts, fresh }: { trackId: string; bouts: WorkoutSession[]; fresh: boolean }) {
  const activity = useActivity();
  const { state } = useStore();
  const { width } = useWindowDimensions();
  const insight = activity.insights[trackId];
  const [picked, setPicked] = useState(0);
  const bout = bouts[Math.min(picked, bouts.length - 1)];
  const c = EXERCISES[bout.exercise];
  const replay = useReplay({ sets: bout.sets, config: c, speed: 2, loop: true, autoplay: true });
  const spoke = useRef(false);

  const coach = {
    serverUrl: state.settings.serverUrl,
    useAi: state.settings.sources.ai,
    profile: state.profile ? { age: state.profile.age, weightKg: state.profile.weightKg } : undefined,
  };

  // Ask the coach for anything missing: the whole-session notes and any exercise without notes.
  const { setInsight, attachInsight, sessions } = activity;
  const missing = bouts.filter((b) => !b.insight).map((b) => b.id).join(",");
  useEffect(() => {
    if (!insight) {
      coachSession(trackId, bouts, sessions, coach).then((i) => setInsight(trackId, i));
    }
    for (const b of bouts) if (!b.insight) coachExercise(b, coach).then((i) => attachInsight(b.id, i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, Boolean(insight), missing]);

  // Read the headline out once, right after a workout.
  useEffect(() => {
    if (fresh && insight && !spoke.current && activity.settings.voice) {
      spoke.current = true;
      Speech.speak(`${insight.headline} ${insight.summary}`, { rate: 1.02 });
    }
    return () => {
      Speech.stop();
    };
  }, [fresh, insight, activity.settings.voice]);

  const totals = useMemo(() => {
    const reps = bouts.reduce((n, b) => n + b.totalReps, 0);
    const sec = bouts.reduce((n, b) => n + b.durationSec, 0);
    const kcal = bouts.reduce((n, b) => n + b.calories, 0);
    const form = Math.round(bouts.reduce((n, b) => n + b.formScore * b.totalReps, 0) / Math.max(1, reps));
    // Per exercise: reps and sets, in the order first done.
    const byExercise: { id: (typeof bouts)[number]["exercise"]; reps: number; sets: number }[] = [];
    for (const b of bouts) {
      const e = byExercise.find((x) => x.id === b.exercise);
      if (e) {
        e.reps += b.totalReps;
        e.sets += 1;
      } else byExercise.push({ id: b.exercise, reps: b.totalReps, sets: 1 });
    }
    return { reps, sec, kcal, form, byExercise };
  }, [bouts]);
  const simulated = bouts.some((b) => b.simulated);
  const flags = flagCounts(bout.sets);
  const figureW = width - 72;

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Button title="← Activity" small variant="ghost" onPress={() => (router.canGoBack() && !fresh ? router.back() : router.replace("/activity"))} />
        {simulated ? <Pill text="Simulated" color={colors.warn} /> : null}
      </Row>
      <Label>{new Date(bouts[0].date).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Label>
      <H1>{totals.reps} reps · {bouts.length} set{bouts.length === 1 ? "" : "s"}</H1>
      <Card style={{ gap: 10 }}>
        {totals.byExercise.map((e) => (
          <Row key={e.id} gap={10}>
            <ExerciseIcon id={e.id} size={22} />
            <Text style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: "600" }}>{EXERCISES[e.id].name}</Text>
            <Text style={{ color: colors.text, fontFamily: fonts.serif, fontSize: 18 }}>
              {e.reps} reps · {e.sets} set{e.sets === 1 ? "" : "s"}
            </Text>
          </Row>
        ))}
      </Card>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {[
          { label: "Time", value: totals.sec, format: (n: number) => clock(n * 1000), color: colors.text },
          { label: "Calories ~", value: totals.kcal, format: (n: number) => `${Math.round(n)} kcal`, color: colors.text },
          { label: "Form", value: totals.form, format: undefined, color: scoreColor(totals.form) },
        ].map((s) => (
          <Card key={s.label} style={{ width: (width - 40 - 20) / 3, gap: 4, padding: 12 }}>
            <Label>{s.label}</Label>
            <CountUp value={s.value} format={s.format} style={{ fontFamily: fonts.serif, fontSize: 24, color: s.color }} />
          </Card>
        ))}
      </View>

      <ActivityInsightCard insight={insight} />

      <Label>Sets · tap one to replay it</Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {bouts.map((b, i) => (
          <Pressable
            key={b.id}
            onPress={() => setPicked(i)}
            style={{
              flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, borderWidth: 1,
              borderColor: i === picked ? colors.text : colors.border, backgroundColor: i === picked ? colors.card : "transparent",
            }}
          >
            <ExerciseIcon id={b.exercise} size={18} />
            <Text style={{ color: colors.text, fontWeight: i === picked ? "700" : "400" }}>{EXERCISES[b.exercise].name} · {b.totalReps}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <Card style={{ gap: 12 }}>
        <View style={{ alignItems: "center" }}>
          <ExerciseFigure key={bout.id} exercise={bout.exercise} progress={replay.progress} flash={replay.flash} flashKind={replay.flashKind} width={figureW} />
          <View style={{ position: "absolute", top: 0, left: 0 }}>
            <Pill text="Replay 2×" color={colors.accent2} />
          </View>
          <View style={{ position: "absolute", top: 0, right: 0, alignItems: "flex-end" }}>
            <Text style={{ fontFamily: mono, fontSize: 40, color: colors.text, lineHeight: 44 }}>{replay.reps}</Text>
            <Text style={{ fontFamily: mono, fontSize: 10, color: colors.textDim }}>OF {bout.totalReps}</Text>
          </View>
          {replay.lastFlag ? (
            <View style={{ position: "absolute", bottom: 10, backgroundColor: colors.warn, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 4 }}>
              <Text style={{ color: colors.onAccent, fontWeight: "700" }}>{replay.lastFlag}</Text>
            </View>
          ) : null}
        </View>
        <Row style={{ justifyContent: "space-between" }}>
          <Row gap={8}>
            <ExerciseIcon id={bout.exercise} size={22} />
            <Body style={{ fontWeight: "700" }}>{c.name}</Body>
          </Row>
          <Text style={{ fontFamily: mono, fontSize: 11, color: colors.textDim }}>
            {clock(bout.durationSec * 1000)} · ~{bout.calories} kcal · <Text style={{ color: scoreColor(bout.formScore) }}>form {bout.formScore}</Text>
          </Text>
        </Row>
        {flags.tooFast || flags.partialRange ? (
          <Text style={{ fontFamily: mono, fontSize: 11, color: colors.warn }}>
            {[flags.tooFast ? `${flags.tooFast} too fast` : "", flags.partialRange ? `${flags.partialRange} short of full range` : ""].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
        <ExerciseInsightView insight={bout.insight} />
      </Card>

      <Button title="▶ Track again" onPress={() => router.replace("/track")} />
      <Button title="Done" variant="ghost" onPress={() => router.replace("/activity")} />
      <Button
        title="Delete this workout"
        variant="danger"
        small
        onPress={() =>
          Alert.alert("Delete this workout?", "Its exercises, replays and AI notes will be removed.", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: () => { activity.deleteTrack(trackId); router.replace("/activity"); } },
          ])
        }
      />
    </Screen>
  );
}
