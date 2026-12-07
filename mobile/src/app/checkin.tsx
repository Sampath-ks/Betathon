import { useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { Icon } from "@/components/Icon";
import { Bar, Body, Button, Card, H1, Label, Row, Screen, Stat } from "@/components/ui";
import { HEART_RATE_HTML } from "@/lib/scanner-html";
import { useStore } from "@/lib/store";
import { colors, fonts, mono } from "@/lib/theme";

type Step = "hr" | "reaction" | "mood" | "done";

function HeartRateStep({ onDone }: { onDone: (bpm: number, rmssd: number) => void }) {
  const [perm, requestPerm] = useCameraPermissions();
  const [progress, setProgress] = useState(0);
  const [covered, setCovered] = useState(false);
  const [error, setError] = useState("");
  const [manual, setManual] = useState(72);
  const [run, setRun] = useState(0);
  const beat = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 1.18, duration: 160, useNativeDriver: true }),
        Animated.timing(beat, { toValue: 1, duration: 520, useNativeDriver: true }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [beat]);

  if (!perm?.granted) {
    return (
      <Card>
        <Body>Your pulse is read through the camera with the flash on.</Body>
        <Button title="Allow camera" onPress={requestPerm} />
      </Card>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <Card style={{ alignItems: "center" }}>
        <Animated.View style={{ transform: [{ scale: beat }] }}>
          <Icon name="heart" size={64} color={colors.accent} strokeWidth={1.2} />
        </Animated.View>
        <Body style={{ textAlign: "center", fontWeight: "700" }}>
          {error ? "Measurement failed" : covered ? "Reading your pulse… hold still" : "Cover the back camera AND flash with your fingertip"}
        </Body>
        <View style={{ alignSelf: "stretch" }}>
          <Bar value={progress} max={1} color={colors.bad} height={10} />
        </View>
        <Text style={{ color: colors.textDim, fontFamily: mono }}>{Math.round(progress * 100)}%</Text>
      </Card>
      {!error ? (
        <View style={{ height: 120, borderRadius: 16, overflow: "hidden" }}>
          <WebView
            key={run}
            originWhitelist={["*"]}
            source={{ html: HEART_RATE_HTML, baseUrl: "https://localhost" }}
            mediaCapturePermissionGrantType="grant"
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled
            onMessage={(e) => {
              const m = JSON.parse(e.nativeEvent.data);
              if (m.type === "progress") {
                setProgress(m.p);
                setCovered(m.covered);
              } else if (m.type === "done") {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
                onDone(m.bpm, m.rmssd);
              } else if (m.type === "error") {
                setError(m.message);
              }
            }}
          />
        </View>
      ) : (
        <Card style={{ borderColor: colors.warn }}>
          <Body>{error}</Body>
          <Button title="Try again" small onPress={() => { setError(""); setProgress(0); setRun((r) => r + 1); }} />
          <Label>Or enter it manually</Label>
          <Row style={{ justifyContent: "center" }}>
            <Button title="−" small variant="soft" onPress={() => setManual((v) => v - 1)} />
            <Text style={{ color: colors.text, fontFamily: mono, fontSize: 22, fontWeight: "800", minWidth: 90, textAlign: "center" }}>{manual} bpm</Text>
            <Button title="+" small variant="soft" onPress={() => setManual((v) => v + 1)} />
          </Row>
          <Button title="Use this value" small variant="ghost" onPress={() => onDone(manual, 0)} />
        </Card>
      )}
      <Button title="Skip" variant="ghost" small onPress={() => onDone(0, 0)} />
    </View>
  );
}

function ReactionStep({ onDone }: { onDone: (ms: number) => void }) {
  const ROUNDS = 5;
  const [phase, setPhase] = useState<"idle" | "wait" | "go" | "early">("idle");
  const [times, setTimes] = useState<number[]>([]);
  const goAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const arm = () => {
    setPhase("wait");
    timer.current = setTimeout(() => {
      goAt.current = Date.now();
      setPhase("go");
    }, 1200 + Math.random() * 2500);
  };

  const tap = () => {
    if (phase === "idle" || phase === "early") return arm();
    if (phase === "wait") {
      if (timer.current) clearTimeout(timer.current);
      setPhase("early");
      return;
    }
    const ms = Date.now() - goAt.current;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    const next = [...times, ms];
    setTimes(next);
    if (next.length >= ROUNDS) {
      const best = [...next].sort((a, b) => a - b).slice(0, ROUNDS - 1);
      onDone(Math.round(best.reduce((s, v) => s + v, 0) / best.length));
    } else arm();
  };

  const bg = { idle: colors.card, wait: "#8E2F28", go: "#5F7A5C", early: "#B0822F" }[phase];
  const text = {
    idle: "Tap to start. When the screen turns GREEN, tap as fast as you can.",
    wait: "Wait for green…",
    go: "TAP!",
    early: "Too soon! Tap to retry this round.",
  }[phase];

  return (
    <View style={{ gap: 12 }}>
      <Pressable onPressIn={tap} style={{ height: 320, borderRadius: 24, backgroundColor: bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ color: "#fff", fontSize: phase === "go" ? 48 : 18, fontWeight: "900", textAlign: "center" }}>{text}</Text>
        <Text style={{ color: "#ffffffaa", marginTop: 12, fontFamily: mono }}>
          Round {Math.min(times.length + 1, ROUNDS)}/{ROUNDS}
          {times.length ? ` · last ${times[times.length - 1]}ms` : ""}
        </Text>
      </Pressable>
      <Button title="Skip" variant="ghost" small onPress={() => onDone(0)} />
    </View>
  );
}

const MOODS = ["Drained", "Low", "Okay", "Good", "Great"];

export default function CheckinScreen() {
  const { updateToday, today } = useStore();
  const [step, setStep] = useState<Step>("hr");
  const [hr, setHr] = useState({ bpm: 0, rmssd: 0 });
  const [rt, setRt] = useState(0);
  const [mood, setMood] = useState(0);

  const finish = (m: number) => {
    setMood(m);
    updateToday({
      heartRate: hr.bpm || today.heartRate,
      reactionMs: rt || today.reactionMs,
      mood: m || today.mood,
    });
    setStep("done");
  };

  const stress = hr.rmssd ? (hr.rmssd > 50 ? "Relaxed" : hr.rmssd > 25 ? "Moderate" : "High") : "–";
  const stepIndex = { hr: 1, reaction: 2, mood: 3, done: 3 }[step];

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Morning body scan · {stepIndex}/3</Label>
        <Pressable hitSlop={12} onPress={() => router.back()}>
          <Icon name="close" size={22} />
        </Pressable>
      </Row>
      {step === "hr" ? (
        <>
          <H1>Heart check</H1>
          <Body dim>30 seconds. Your fingertip's colour changes with every heartbeat, and the camera can see it.</Body>
          <HeartRateStep onDone={(bpm, rmssd) => { setHr({ bpm, rmssd }); setStep("reaction"); }} />
        </>
      ) : null}
      {step === "reaction" ? (
        <>
          <H1>Mind check</H1>
          <Body dim>5 quick rounds measure how alert your brain is this morning.</Body>
          <ReactionStep onDone={(ms) => { setRt(ms); setStep("mood"); }} />
        </>
      ) : null}
      {step === "mood" ? (
        <>
          <H1>How do you feel?</H1>
          <Row gap={6}>
            {MOODS.map((e, i) => (
              <Pressable key={e} onPress={() => finish(i + 1)} style={{ flex: 1, alignItems: "center", paddingVertical: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 8 }}>
                <Text style={{ fontFamily: fonts.serif, fontSize: 26, color: colors.text }}>{i + 1}</Text>
                <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.textDim }}>{e}</Text>
              </Pressable>
            ))}
          </Row>
        </>
      ) : null}
      {step === "done" ? (
        <>
          <H1>Twin updated</H1>
          <Card>
            <Row>
              <Stat label="Pulse" value={hr.bpm ? `${hr.bpm}` : "–"} sub="bpm" color={hr.bpm > 85 ? colors.bad : colors.good} />
              <Stat label="Stress" value={stress} sub={hr.rmssd ? `HRV ${hr.rmssd}ms` : undefined} />
              <Stat label="Reaction" value={rt ? `${rt}` : "–"} sub="ms" color={rt && rt < 300 ? colors.good : colors.warn} />
            </Row>
            <Body>Mood: {mood ? MOODS[mood - 1] : "–"}</Body>
          </Card>
          <Button title="See my twin" onPress={() => router.replace("/")} />
        </>
      ) : null}
    </Screen>
  );
}
