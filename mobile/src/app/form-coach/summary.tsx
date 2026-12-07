/**
 * Form Coach, step 4: the workout summary. Stats count up, and the AI coach's review appears below.
 * The review is written once (Gemini through the server, or the offline coach if that isn't
 * available) and saved with the workout, so reopening it later doesn't call the AI again.
 */
import { router, useLocalSearchParams } from "expo-router";
import * as Speech from "expo-speech";
import { useEffect, useRef, useState } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { CountUp } from "@/components/exercise/parts";
import { Body, Button, Card, H1, Label, Row, Screen } from "@/components/ui";
import { fetchCoachSummary } from "@/features/form-coach/ai/client";
import { buildPayload } from "@/features/form-coach/ai/summary";
import { getFormCoachRecord, lastSevenDays, loadFormCoachHistory, saveFormCoachRecord, formCoachDayKey } from "@/features/form-coach/store";
import type { FormCoachRecord } from "@/features/form-coach/store";
import { CoachShimmer, CoachSummaryCard } from "@/features/form-coach/ui/CoachSummaryCard";
import { useActivity } from "@/lib/activity-store";
import { useStore } from "@/lib/store";
import { colors, fonts, scoreColor } from "@/lib/theme";

export default function FormCoachSummary() {
  const { id, fresh } = useLocalSearchParams<{ id?: string; fresh?: string }>();
  const { width } = useWindowDimensions();
  const { state } = useStore();
  const activity = useActivity();
  const [record, setRecord] = useState<FormCoachRecord | null | undefined>(undefined);
  const asked = useRef(false);
  const spoke = useRef(false);

  useEffect(() => {
    let live = true;
    (id ? getFormCoachRecord(id) : Promise.resolve(null)).then((r) => live && setRecord(r));
    return () => {
      live = false;
    };
  }, [id]);

  // Write the review once, if this workout doesn't have one yet.
  useEffect(() => {
    if (!record || record.summary || asked.current) return;
    asked.current = true;
    (async () => {
      const history = (await loadFormCoachHistory()).filter((r) => r.id !== record.id);
      const otherReps = (d: Date) => {
        const k = formCoachDayKey(d);
        return activity.sessions.filter((s) => formCoachDayKey(new Date(s.date)) === k).reduce((n, s) => n + s.totalReps, 0);
      };
      const p = state.profile;
      const payload = buildPayload(
        record.stats,
        { age: p?.age, sex: p?.sex, weight_kg: p?.weightKg, goal: p?.goal },
        lastSevenDays(history, otherReps),
      );
      const { summary, source } = await fetchCoachSummary(state.settings.serverUrl, record.stats, payload);
      const next = { ...record, summary, source };
      await saveFormCoachRecord(next).catch(() => undefined);
      setRecord(next);
    })();
  }, [record, activity.sessions, state.profile, state.settings.serverUrl]);

  // Read the headline out once, right after the workout.
  useEffect(() => {
    if (fresh && record?.summary && !spoke.current && activity.settings.voice) {
      spoke.current = true;
      Speech.speak(`${record.summary.headline}. ${record.summary.day_summary}`, { rate: 1.02 });
    }
    return () => {
      Speech.stop();
    };
  }, [fresh, record?.summary, activity.settings.voice]);

  const done = () => router.replace("/move");

  if (record === undefined) return <Screen><Body dim>Loading…</Body></Screen>;
  if (record === null) {
    return (
      <Screen>
        <Body>This workout couldn&apos;t be found.</Body>
        <Button title="Back to Activity" onPress={done} />
      </Screen>
    );
  }

  const s = record.stats;
  const hold = s.kind === "hold";
  const tile = (width - 40 - 20) / 3;
  const tiles = [
    hold ? { label: "Held", value: s.holdSec, fmt: (n: number) => `${Math.round(n)}s`, color: colors.text } : { label: "Reps", value: s.reps, fmt: undefined, color: colors.text },
    hold ? { label: "Good form", value: s.goodHoldSec, fmt: (n: number) => `${Math.round(n)}s`, color: colors.good } : { label: "Good reps", value: s.goodReps, fmt: undefined, color: colors.good },
    { label: "Form score", value: s.formScore, fmt: undefined, color: scoreColor(s.formScore) },
    { label: "Time", value: s.durationSec, fmt: (n: number) => `${Math.floor(n / 60)}:${String(Math.round(n) % 60).padStart(2, "0")}`, color: colors.text },
    { label: "Calories ~", value: s.calories, fmt: (n: number) => `${Math.round(n)}`, color: colors.text },
    hold ? { label: "Sets", value: s.sets, fmt: undefined, color: colors.text } : { label: "Sec / rep", value: s.avgRepSec, fmt: (n: number) => n.toFixed(1), color: colors.text },
  ];

  return (
    <Screen>
      <Button title="← Activity" small variant="ghost" style={{ alignSelf: "flex-start" }} onPress={done} />
      <Label>
        Form Coach · {new Date(s.startedAt).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
      </Label>
      <H1>{s.exerciseName}</H1>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {tiles.map((t) => (
          <Card key={t.label} style={{ width: tile, gap: 4, padding: 12 }}>
            <Label>{t.label}</Label>
            <CountUp value={t.value} format={t.fmt} style={{ fontFamily: fonts.serif, fontSize: 26, color: t.color }} />
          </Card>
        ))}
      </View>

      {s.breakdown && s.breakdown.length > 1 ? (
        <Card style={{ gap: 8 }}>
          <Label>Exercises recognised</Label>
          {s.breakdown.map((b) => (
            <Row key={b.exercise} style={{ justifyContent: "space-between" }}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: "600", flex: 1 }}>{b.name}</Text>
              <Text style={{ color: colors.text, fontSize: 15 }}>{b.reps ? `${b.reps} reps · ${b.goodReps} good` : `${b.holdSec}s hold`}</Text>
              <Text style={{ color: scoreColor(b.formScore), fontWeight: "700", width: 44, textAlign: "right" }}>{b.formScore}</Text>
            </Row>
          ))}
        </Card>
      ) : null}

      {s.mistakes.length ? (
        <Card style={{ gap: 8 }}>
          <Label>Form cues during the workout</Label>
          {s.mistakes.slice(0, 5).map((m) => (
            <Row key={m.cue} style={{ justifyContent: "space-between" }}>
              <Text style={{ color: colors.text, fontSize: 15 }}>{m.cue}</Text>
              <Text style={{ color: colors.warn, fontWeight: "700" }}>{m.count}×</Text>
            </Row>
          ))}
        </Card>
      ) : null}

      {record.summary && record.source ? (
        <CoachSummaryCard summary={record.summary} source={record.source} unit={hold ? "seconds" : "reps"} />
      ) : (
        <CoachShimmer />
      )}

      <Button title="Done" onPress={done} />
      <Button title="Train again" variant="ghost" onPress={() => router.replace("/form-coach/live")} />
    </Screen>
  );
}
