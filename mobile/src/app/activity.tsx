import { router, usePathname } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { ExerciseIcon } from "@/components/exercise/ExerciseIcon";
import { WeeklyBars } from "@/components/exercise/parts";
import { Body, Button, Card, H1, H2, Label, Pill, Row, Screen, Stat } from "@/components/ui";
import { trackOf, useActivity } from "@/lib/activity-store";
import { EXERCISES } from "@/lib/exercise/config";
import { byDay } from "@/lib/exercise/insights";
import { flushRecordings } from "@/lib/exercise/recording";
import { FormCoachCard } from "@/features/form-coach/ui/FormCoachCard";
import type { WorkoutSession } from "@/lib/exercise/types";
import { dateKey } from "@/lib/demo";
import { useStore } from "@/lib/store";
import { colors, mono, scoreColor } from "@/lib/theme";

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function ActivityScreen() {
  const activity = useActivity();
  const { state } = useStore();
  const serverUrl = state.settings.serverUrl;
  // Sends any session recordings that couldn't reach the dev server when they were made.
  useEffect(() => {
    flushRecordings(serverUrl).catch(() => undefined);
  }, [serverUrl]);
  const { sessions, settings } = activity;
  const [chartW, setChartW] = useState(0);

  const week = useMemo(() => {
    const days: { label: string; reps: number; today: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = dateKey(d);
      const reps = sessions.filter((s) => dateKey(new Date(s.date)) === key).reduce((n, s) => n + s.totalReps, 0);
      days.push({ label: i === 0 ? "Today" : DAY[d.getDay()], reps, today: i === 0 });
    }
    return days;
  }, [sessions]);
  const weekReps = week.reduce((n, d) => n + d.reps, 0);
  const weekSessions = sessions.filter((s) => Date.now() - new Date(s.date).getTime() < 7 * 86_400_000);

  const [demoOpen, setDemoOpen] = useState(false);
  // Also shown as the Move tab, where there is nothing to go back to.
  const asTab = usePathname() === "/move";
  const days = useMemo(() => byDay(sessions), [sessions]);

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        {asTab ? <View /> : <Button title="← Back" small variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace("/move"))} />}
        {settings.demoSensors ? <Pill text="Demo sensors" color={colors.warn} /> : null}
      </Row>
      <Pressable onLongPress={() => setDemoOpen((o) => !o)} delayLongPress={600}>
        <Label>Live exercise tracking</Label>
        <H1>Activity</H1>
      </Pressable>
      <Body dim>Hold your phone and just move. It recognises the exercise, counts every rep, and the AI coach tells you what each one did for your body.</Body>
      {demoOpen ? (
        <Card style={{ borderColor: colors.warn }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Label>Demo mode</Label>
            <Button title="✕" small variant="ghost" onPress={() => setDemoOpen(false)} />
          </Row>
          <Body dim style={{ fontSize: 12 }}>
            Simulated sensors play a recorded routine (curls, lateral raises, presses, arm raises) through the real detector, so recognition, coaching and the summary all work without exercising.
          </Body>
          <Row style={{ justifyContent: "space-between" }}>
            <Body>Simulated sensors</Body>
            <Switch value={settings.demoSensors} onValueChange={(v) => activity.setSettings({ demoSensors: v })} trackColor={{ true: colors.warn, false: colors.border }} />
          </Row>
          <Button title="Load sample history (2 weeks)" small variant="soft" onPress={() => activity.loadSampleHistory(state.profile?.weightKg ?? 70)} />
          {sessions.some((s) => s.simulated) ? (
            <Button title="Remove sample & demo workouts" small variant="ghost" onPress={() => activity.clearSampleHistory()} />
          ) : null}
        </Card>
      ) : null}
      {settings.demoSensors && !demoOpen ? (
        <View style={{ backgroundColor: colors.warn, borderRadius: 6, padding: 12, gap: 8 }}>
          <Text style={{ color: colors.onAccent, fontWeight: "700" }}>Demo mode is on: tracking plays a recorded routine instead of reading your phone.</Text>
          <Button title="Use my phone's sensors" small variant="soft" onPress={() => activity.setSettings({ demoSensors: false })} />
        </View>
      ) : null}
      <FormCoachCard />
      <Card style={{ gap: 10, borderColor: colors.text }}>
        <Button title="▶ Track activity" onPress={() => router.push("/track")} />
        <Row style={{ justifyContent: "space-around" }}>
          {(["armRaise", "bicepCurl"] as const).map((id) => (
            <View key={id} style={{ alignItems: "center", gap: 2 }}>
              <ExerciseIcon id={id} size={20} />
              <Text style={{ color: colors.textDim, fontSize: 10 }}>{EXERCISES[id].name}</Text>
            </View>
          ))}
        </Row>
        <Body dim style={{ fontSize: 12, textAlign: "center" }}>3 bicep curls, then 3 straight-arm raises, round after round. Tap Finish when you're done to see your summary.</Body>
      </Card>

      <Card>
        <Row style={{ justifyContent: "space-between" }}>
          <Label>Last 7 days</Label>
          <Text style={{ color: colors.textDim, fontFamily: mono, fontSize: 11 }}>{new Set(weekSessions.map(trackOf)).size} sessions</Text>
        </Row>
        <Row>
          <Stat label="Reps" value={`${weekReps}`} />
          <Stat label="Active days" value={`${week.filter((d) => d.reps > 0).length}/7`} />
        </Row>
        <View onLayout={(e) => setChartW(e.nativeEvent.layout.width)}>
          {chartW > 0 ? <WeeklyBars days={week} width={chartW} /> : null}
        </View>
      </Card>

      <H2>Day by day</H2>
      {days.length === 0 ? (
        <Card>
          <Body dim>Nothing tracked yet. Tap Track activity above, or long-press the Activity title to load sample history.</Body>
        </Card>
      ) : (
        days.map((d) => <DayCard key={d.key} day={d} />)
      )}
      <Text style={{ color: colors.textFaint, fontSize: 11, textAlign: "center" }}>Long-press the title for demo mode.</Text>
    </Screen>
  );
}

function dayLabel(d: Date): string {
  const today = new Date();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const diff = Math.round((t0 - d.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

/** One day: totals, the coach's note on the day, and each tracking session. */
function DayCard({ day }: { day: ReturnType<typeof byDay>[number] }) {
  const { insights } = useActivity();
  const tracks = useMemo(() => {
    const m = new Map<string, WorkoutSession[]>();
    for (const s of day.sessions) m.set(trackOf(s), [...(m.get(trackOf(s)) ?? []), s]);
    return [...m.entries()]
      .map(([id, list]) => ({ id, list: list.sort((a, b) => a.date.localeCompare(b.date)) }))
      .sort((a, b) => a.list[0].date.localeCompare(b.list[0].date));
  }, [day.sessions]);
  // The newest AI note written about this day, else a plain recap.
  const note =
    tracks.map((t) => insights[t.id]).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date))[0]?.today ??
    `${day.reps} reps of ${day.exercises.map((e) => EXERCISES[e].name.toLowerCase()).join(", ")}.`;
  const form = Math.round(day.sessions.reduce((n, s) => n + s.formScore * s.totalReps, 0) / Math.max(1, day.reps));

  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Body style={{ fontWeight: "700" }}>{dayLabel(day.date)}</Body>
        <Text style={{ color: colors.textDim, fontFamily: mono, fontSize: 11 }}>
          {day.reps} reps · {Math.max(1, Math.round(day.minutes))} min · ~{Math.round(day.calories)} kcal · <Text style={{ color: scoreColor(form) }}>form {form}</Text>
        </Text>
      </Row>
      <View style={{ borderLeftWidth: 3, borderLeftColor: colors.accent, paddingLeft: 10 }}>
        <Body style={{ fontSize: 14 }}>{note}</Body>
      </View>
      {tracks.map((t) => (
        <Pressable
          key={t.id}
          onPress={() => router.push({ pathname: "/track-summary", params: { track: t.id } })}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}
        >
          <Row gap={8} style={{ flex: 1 }}>
            <Text style={{ color: colors.textDim, fontFamily: mono, fontSize: 11, width: 44 }}>
              {new Date(t.list[0].date).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false })}
            </Text>
            {t.list.map((s) => (
              <Row key={s.id} gap={3}>
                <ExerciseIcon id={s.exercise} size={16} />
                <Text style={{ color: colors.text, fontFamily: mono, fontSize: 12 }}>{s.totalReps}</Text>
              </Row>
            ))}
          </Row>
          <Text style={{ color: colors.textDim }}>›</Text>
        </Pressable>
      ))}
    </Card>
  );
}
