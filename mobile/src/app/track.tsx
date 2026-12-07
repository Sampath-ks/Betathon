/**
 * Auto tracking: no exercise to pick. The user holds the phone and moves; each rep is recognised
 * (arm raise, curl, lateral raise or press), reps are grouped into exercises, and when an exercise
 * ends the AI coach explains what it did for the body. Finishing opens the session summary.
 */
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { router, useLocalSearchParams } from "expo-router";
import * as Speech from "expo-speech";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, BackHandler, Text, View, useWindowDimensions } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { ExerciseFigure } from "@/components/exercise/ExerciseFigure";
import type { FlashKind } from "@/components/exercise/ExerciseFigure";
import { ExerciseIcon } from "@/components/exercise/ExerciseIcon";
import { ExerciseInsightView } from "@/components/exercise/Insight";
import { Body, Button, Card, H2, Label, Pill, Ring, Row, Screen } from "@/components/ui";
import { useActivity } from "@/lib/activity-store";
import { flushRecordings, saveRecording } from "@/lib/exercise/recording";
import { ArmTracker } from "@/lib/exercise/arms";
import type { RoutineStep } from "@/lib/exercise/simulator";
import type { AutoFrame, CompletedBout } from "@/lib/exercise/auto";
import { coachExercise } from "@/lib/exercise/coach";
import { EXERCISES } from "@/lib/exercise/config";
import { buildSession } from "@/lib/exercise/summary";
import type { ExerciseId, ExerciseInsight, MotionSample, WorkoutSession } from "@/lib/exercise/types";
import { useMotionStream } from "@/lib/exercise/useMotionStream";
import { dateKey } from "@/lib/demo";
import { useStore } from "@/lib/store";
import { colors, fonts, mono } from "@/lib/theme";

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const ARMS_DEMO: RoutineStep[] = [
  { exercise: "bicepCurl", reps: 3, fastRep: -1, partialRep: -1 },
  { exercise: "armRaise", reps: 3, fastRep: -1, partialRep: -1 },
];

export default function TrackScreen() {
  useKeepAwake();
  const activity = useActivity();
  const { state, updateDay } = useStore();
  const { settings } = activity;
  // ?demo=1 plays a recorded session (3 curls, then 3 raises) instead of the phone's sensors.
  const params = useLocalSearchParams<{ demo?: string }>();
  const demo = settings.demoSensors || params.demo === "1";
  const voice = settings.voice;
  const { width } = useWindowDimensions();
  const coach = {
    serverUrl: state.settings.serverUrl,
    useAi: state.settings.sources.ai,
    profile: state.profile ? { age: state.profile.age, weightKg: state.profile.weightKg } : undefined,
  };
  const coachRef = useRef(coach);
  coachRef.current = coach;
  useEffect(() => {
    flushRecordings(coachRef.current.serverUrl).catch(() => undefined);
  }, []);

  const [trackId] = useState(() => `t${Date.now().toString(36)}`);
  // A guided session: 3 bicep curls, 3 straight-arm raises, and round again until the user finishes.
  const [armTracker] = useState(() => new ArmTracker(null));
  const tracker = useRef<ArmTracker | null>(armTracker);
  const trackerReady = true;
  const wallStart = useRef(0);
  const latest = useRef<AutoFrame | null>(null);
  const [frame, setFrame] = useState<AutoFrame | null>(null);
  const [running, setRunning] = useState(true);
  const [shown, setShown] = useState<ExerciseId | null>(null);
  const shownRef = useRef<ExerciseId | null>(null);
  const [bouts, setBouts] = useState<WorkoutSession[]>([]);
  const boutsRef = useRef<WorkoutSession[]>([]);
  const [insights, setInsights] = useState<Record<string, ExerciseInsight>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finished = useRef(false);
  /** Raw sensor samples of this session [t, ax, ay, az, gx, gy, gz], sent to the dev server for tuning. */
  const raw = useRef<number[][]>([]);
  const progress = useSharedValue(0);
  const flash = useSharedValue(0);
  const flashKind = useSharedValue<FlashKind>("good");

  const say = useCallback((text: string) => {
    if (voice) Speech.speak(text, { rate: 1.02 });
  }, [voice]);

  const showBanner = (text: string) => {
    setBanner(text);
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), 1600);
  };

  /** Turns a finished bout into a saved-style session and asks the coach about it. */
  const toSession = useCallback(
    (b: CompletedBout): WorkoutSession => {
      const s: WorkoutSession = {
        ...buildSession({
          exercise: b.exercise, sets: [b.record], startedAt: wallStart.current + b.startT, endedAt: wallStart.current + b.endT,
          weightKg: state.profile?.weightKg ?? 70, simulated: demo,
        }),
        id: `${trackId}-${b.id}`,
        trackId,
      };
      return s;
    },
    [demo, state.profile?.weightKg, trackId],
  );

  const onBoutEnd = useCallback(
    (b: CompletedBout) => {
      const s = toSession(b);
      boutsRef.current = [...boutsRef.current, s];
      setBouts(boutsRef.current);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      say(`${s.totalReps} ${EXERCISES[s.exercise].name} done.`);
      coachExercise(s, coachRef.current).then((insight) => {
        setInsights((m) => ({ ...m, [s.id]: insight }));
        // Saved already if the user finished while the coach was thinking.
        activity.attachInsight(s.id, insight);
        if (!finished.current) say(`${insight.headline} ${insight.benefits[0] ?? ""}`);
      });
    },
    [toSession, say, activity],
  );

  const onSample = useCallback(
    (s: MotionSample) => {
      if (finished.current) return;
      if (raw.current.length < 120000) {
        const r4 = (v: number) => Math.round(v * 10000) / 10000;
        raw.current.push([Math.round(s.t), r4(s.ax), r4(s.ay), r4(s.az), r4(s.gx), r4(s.gy), r4(s.gz)]);
      }
      const tr = tracker.current;
      if (!tr) return;
      const f = tr.push(s);
      const prev = latest.current;
      latest.current = f;
      if (f.phase !== "calibrating" && !wallStart.current) {
        wallStart.current = s.t - f.t;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        if (f.phase === "active") say("Ready. Do your curls and arm raises.");
      }
      // Teaching prompts.
      const teach = f.teach;
      const was = prev?.teach;
      if (teach && f.phase === "teach") {
        if (!teach.ready && (!was || prev?.phase === "calibrating")) say("Let your arm hang down by your side and keep it still.");
        else if (teach.ready && (!was?.ready || was.exercise !== teach.exercise)) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
          say(teach.exercise === "bicepCurl" ? "Now do 3 bicep curls." : "Now do 3 straight arm raises.");
        }
      }
      for (const e of f.events) {
        if (e.kind === "taught") {
          // One full round done: keep going, round after round, until the user finishes.
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        }
      }
      progress.value = f.progress;
      if (f.shown !== shownRef.current && f.shown) {
        shownRef.current = f.shown;
        setShown(f.shown);
      }
      for (const e of f.events) {
        if (e.kind === "boutStart") {
          showBanner(`Detected: ${EXERCISES[e.exercise].name}`);
          shownRef.current = e.exercise;
          setShown(e.exercise);
          say(EXERCISES[e.exercise].name);
        } else if (e.kind === "rep") {
          console.log(`[rep] ${e.exercise} #${e.boutReps} · ${e.detail}`);
          const bad = e.rep.tooFast || e.rep.partialRange;
          flash.value = 1;
          flashKind.value = bad ? "warn" : "good";
          if (bad) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
            showBanner(e.rep.tooFast ? "Too fast" : "Go higher");
          } else {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
          }
          if (e.boutReps % 5 === 0) say(String(e.boutReps));
        } else if (e.kind === "boutEnd") {
          onBoutEnd(e.bout);
        }
      }
    },
    [progress, flash, flashKind, say, onBoutEnd],
  );

  useEffect(() => {
    const t = setInterval(() => {
      if (latest.current) setFrame(latest.current);
    }, 100);
    return () => {
      clearInterval(t);
      Speech.stop();
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
    };
  }, []);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setRunning(false);
    Speech.stop();
    const known = new Set(boutsRef.current.map((b) => b.id));
    const rest = (tracker.current?.finish() ?? []).filter((b) => !known.has(`${trackId}-${b.id}`)).map(toSession);
    const all = [...boutsRef.current, ...rest];
    if (!demo && raw.current.length) {
      // Dev aid: the raw recording goes to the local server so detection can be tuned on real movement.
      saveRecording(coachRef.current.serverUrl, {
        trackId,
        bouts: all.map((b) => ({ exercise: b.exercise, reps: b.totalReps })),
        samples: raw.current,
      }).catch(() => undefined);
    }
    if (!all.length) {
      if (router.canGoBack()) router.back();
      else router.replace("/activity");
      return;
    }
    activity.saveSessions(all.map((b) => (insights[b.id] ? { ...b, insight: insights[b.id] } : b)));
    for (const b of rest) coachExercise(b, coachRef.current).then((i) => activity.attachInsight(b.id, i));
    if (!demo) {
      const minutes = Math.max(1, Math.round(all.reduce((n, b) => n + b.durationSec, 0) / 60));
      // Feeds the twin's Muscles score through the day's workout minutes.
      updateDay(dateKey(new Date()), (d) => ({ workoutMin: d.workoutMin + minutes }));
    }
    router.replace({ pathname: "/track-summary", params: { track: trackId, fresh: "1" } });
  }, [activity, demo, insights, toSession, trackId, updateDay]);


  const { error } = useMotionStream({
    active: running && trackerReady,
    source: demo ? "demo" : "sensors",
    demoSeed: 11,
    demoSteps: ARMS_DEMO,
    onSample,
    onDemoEnd: finish,
  });

  const close = () => {
    const hasReps = boutsRef.current.length > 0 || Boolean(latest.current?.bout);
    if (!hasReps) {
      finished.current = true;
      // Dev aid: keep the recording even when nothing was counted, to see why.
      if (!demo && raw.current.length) {
        saveRecording(coachRef.current.serverUrl, { trackId, bouts: [], samples: raw.current }).catch(() => undefined);
      }
      return router.canGoBack() ? router.back() : router.replace("/activity");
    }
    Alert.alert("Finish tracking?", "Your exercises so far go to the summary.", [
      { text: "Keep going", style: "cancel" },
      { text: "Finish", onPress: finish },
    ]);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const calibrating = !frame || frame.phase === "calibrating";
  const reference = frame?.phase === "reference";
  const teach = frame?.phase === "teach" ? frame.teach : undefined;
  const current = frame?.bout ?? null;
  const figureW = width - 40;
  const totalReps = bouts.reduce((n, b) => n + b.totalReps, 0) + (current?.reps ?? 0);

  let status: { title: string; sub: string };
  if (calibrating) status = { title: "Getting ready", sub: "Phone in your hand, arm hanging down by your side. Hold still." };
  else if (teach && !teach.ready)
    status = { title: "Arm down, keep still", sub: "Let your arm hang by your side, phone in your hand, for a couple of seconds." };
  else if (teach)
    status = {
      title: `Set ${teach.set ?? 1} · ${teach.exercise === "bicepCurl" ? "Bicep curls" : "Arm raises"}: ${teach.reps} of ${teach.of}`,
      sub: teach.exercise === "bicepCurl" ? "Elbow at your side, fold your forearm up, then lower it." : "Straight arm, raise it in front of you, then lower it.",
    };
  else if (reference) status = { title: "Raise your arm forward once", sub: "Straight arm, up to shoulder height, then back down. This teaches me which way is forward for your grip." };
  else if (current && frame?.shown && frame.shown !== current.exercise)
    status = { title: `Switching to ${EXERCISES[frame.shown].name}…`, sub: "One more rep and I'll start counting it." };
  else if (current) status = { title: EXERCISES[current.exercise].name, sub: "Keep going. Pause a few seconds when you switch exercise." };
  else if (frame?.moving) status = { title: "Detecting…", sub: "Finish the rep and I'll name the exercise." };
  else if (bouts.length) status = { title: "Next exercise?", sub: "Start any move whenever you're ready." };
  else status = { title: "Start moving", sub: "Arm raise: straight arm forward, up to shoulder height. Bicep curl: elbow at your side, fold your forearm all the way up." };

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Auto tracking · {clock(frame && frame.phase === "active" ? frame.t : 0)}</Label>
        <Row>
          {demo ? <Pill text="Demo" color={colors.warn} /> : null}
          <Button title="✕" small variant="ghost" onPress={close} />
        </Row>
      </Row>
      {demo ? (
        <View style={{ backgroundColor: colors.warn, borderRadius: 6, padding: 10 }}>
          <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 12 }}>{"Demo mode: a recorded routine plays instead of your phone's sensors."}</Text>
        </View>
      ) : null}

      <Row gap={12}>
        {current || (shown && !calibrating) ? <ExerciseIcon id={current?.exercise ?? shown ?? "armRaise"} size={30} /> : null}
        <View style={{ flex: 1 }}>
          <H2>{status.title}</H2>
          <Body dim style={{ fontSize: 13 }}>{status.sub}</Body>
        </View>
      </Row>

      <View style={{ alignItems: "center" }}>
        <ExerciseFigure exercise={reference ? "armRaise" : frame?.shown ?? current?.exercise ?? null} progress={progress} flash={flash} flashKind={flashKind} width={figureW} showZone={Boolean(current)} />
        <View style={{ position: "absolute", top: 0, right: 0, alignItems: "flex-end" }}>
          <Text style={{ fontFamily: mono, fontSize: 64, color: current ? colors.text : colors.textFaint, lineHeight: 70 }}>{current?.reps ?? 0}</Text>
          <Text style={{ fontFamily: mono, fontSize: 10, color: colors.textDim }}>REPS</Text>
        </View>
        <View style={{ position: "absolute", top: 6, left: 0 }}>
          <Text style={{ fontFamily: mono, fontSize: 11, color: colors.textDim }}>TOTAL {totalReps}</Text>
        </View>
        {banner ? (
          <View style={{ position: "absolute", bottom: 20, backgroundColor: banner.startsWith("Detected") ? colors.accent2 : colors.warn, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 4 }}>
            <Text style={{ color: colors.onAccent, fontWeight: "700" }}>{banner}</Text>
          </View>
        ) : null}
        {calibrating ? (
          <View style={{ position: "absolute", top: "35%", alignItems: "center", gap: 8, backgroundColor: colors.bg, padding: 14, borderRadius: 6 }}>
            <Ring value={frame?.calibration ?? 0} max={1} size={64} stroke={4} color={colors.accent}>
              <Text style={{ fontFamily: mono, color: colors.text }}>{Math.ceil(3 - (frame?.calibration ?? 0) * 3)}</Text>
            </Ring>
            <Body style={{ textAlign: "center" }}>Hold still</Body>
          </View>
        ) : null}
      </View>
      {frame && !calibrating ? (
        <Row style={{ justifyContent: "center", gap: 18 }}>
          <Text style={{ fontFamily: mono, fontSize: 12, color: colors.textDim }}>ARM {Math.round(frame.tilt)}°</Text>
          <Text style={{ fontFamily: mono, fontSize: 12, color: colors.textDim }}>FORWARD {Math.round(frame.forward)}°</Text>
          <Text style={{ fontFamily: mono, fontSize: 12, color: colors.textDim }}>SIDEWAYS {Math.round(frame.side)}°</Text>
        </Row>
      ) : null}
      {frame && !frame.steady && !calibrating ? (
        <Body style={{ color: colors.warn, fontSize: 12 }}>The phone moved while getting ready. If detection seems off, close and start again.</Body>
      ) : null}
      {error ? <Body style={{ color: colors.bad, fontSize: 12 }}>{error}</Body> : null}

      <Button title={bouts.length || current ? "Finish & get AI summary" : "Cancel"} onPress={bouts.length || current ? finish : close} />

      {bouts.length ? <Label>This session</Label> : null}
      {[...bouts].reverse().map((b, i) => (
        <Card key={b.id} style={{ gap: 12, borderColor: i === 0 ? colors.accent2 : colors.border }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Row gap={10} style={{ flex: 1 }}>
              <ExerciseIcon id={b.exercise} size={26} />
              <View>
                <Body style={{ fontWeight: "700" }}>{EXERCISES[b.exercise].name}</Body>
                <Text style={{ color: colors.textDim, fontFamily: mono, fontSize: 11 }}>
                  {clock(b.durationSec * 1000)} · ~{b.calories} kcal · form {b.formScore}
                </Text>
              </View>
            </Row>
            <Text style={{ fontFamily: fonts.serif, fontSize: 30, color: colors.text }}>{b.totalReps}</Text>
          </Row>
          {i === 0 ? <ExerciseInsightView insight={insights[b.id]} /> : insights[b.id] ? (
            <Body dim style={{ fontSize: 13 }}>{insights[b.id].headline}</Body>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
