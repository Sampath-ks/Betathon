/**
 * Form Coach, step 3: the live camera coach. The camera page (a WebView running MediaPipe on the
 * phone) sends body landmarks; FormCoachSession turns them into positioning guidance, the
 * countdown, reps and form cues, which are drawn over the picture and spoken one at a time.
 */
import { useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { router } from "expo-router";
import * as Speech from "expo-speech";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { ActivityIndicator, Alert, AppState, BackHandler, Linking, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import { Icon } from "@/components/Icon";
import { Body, Button, H1, Screen } from "@/components/ui";
import { FORM_EXERCISES } from "@/features/form-coach/analysis/exercises";
import { FormCoachSession } from "@/features/form-coach/analysis/session";
import type { CoachView } from "@/features/form-coach/analysis/session";
import { formCoachHtml } from "@/features/form-coach/pose/pose-html";
import type { CameraFacing } from "@/features/form-coach/pose/pose-html";
import type { Pose } from "@/features/form-coach/pose/landmarks";
import { saveFormCoachRecord } from "@/features/form-coach/store";
import { SkeletonOverlay } from "@/features/form-coach/ui/SkeletonOverlay";
import { useActivity } from "@/lib/activity-store";
import { useStore } from "@/lib/store";
import { colors, fonts, mono } from "@/lib/theme";

type PageMsg =
  | { type: "ready" }
  | { type: "pose"; w: number; h: number; lm: [number, number, number][] | null; b: number | null; m?: boolean }
  | { type: "error"; code: "camera" | "model"; message: string };

export default function LiveCoach() {
  useKeepAwake();
  const [permission, requestPermission] = useCameraPermissions();
  const { state } = useStore();
  const { settings } = useActivity();
  const voice = settings.voice;

  const [session] = useState(() => new FormCoachSession(null, { weightKg: state.profile?.weightKg }));
  const [view, setView] = useState<CoachView | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const webRef = useRef<ComponentRef<typeof WebView>>(null);
  // Back camera by default (phone propped up, or a friend filming); flip for the selfie camera.
  const [facing, setFacing] = useState<CameraFacing>("back");
  const html = useMemo(() => formCoachHtml(facing), [facing]);
  const ended = useRef(false);

  // Ask for the camera once, if never asked.
  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) requestPermission();
  }, [permission, requestPermission]);

  // Release the camera while the app is in the background; take it back on return.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      webRef.current?.injectJavaScript(s === "active" ? "window.startCamera && window.startCamera(); true;" : "window.stopCamera && window.stopCamera(); true;");
      if (s !== "active") Speech.stop();
    });
    return () => sub.remove();
  }, []);

  // Stop speaking when leaving; the WebView (and its camera) goes with the screen.
  useEffect(
    () => () => {
      Speech.stop();
      webRef.current?.injectJavaScript("window.stopCamera && window.stopCamera(); true;");
    },
    [],
  );

  // A clock for the timer.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const say = useCallback(
    (lines: string[]) => {
      if (!voice || !lines.length) return;
      // One thing at a time: the newest cue replaces whatever was being said.
      Speech.stop();
      Speech.speak(lines.join(". "), { rate: 1.05 });
    },
    [voice],
  );

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      if (ended.current) return;
      let msg: PageMsg;
      try {
        msg = JSON.parse(e.nativeEvent.data) as PageMsg;
      } catch {
        return;
      }
      if (msg.type === "ready") {
        setStatus("ready");
        return;
      }
      if (msg.type === "error") {
        setError({ code: msg.code, message: msg.message });
        setStatus("error");
        return;
      }
      setStatus("ready");
      const pose: Pose | null = msg.lm ? msg.lm.map(([x, y, v]) => ({ x, y, v })) : null;
      const v = session.push({ t: Date.now(), pose, frameW: msg.w, frameH: msg.h, brightness: msg.b, mirrored: msg.m ?? false });
      setView(v);
      say(v.speak);
      if (v.rep) {
        Haptics.impactAsync(v.rep.good ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }
      if (v.phase === "countdown" && v.speak.length) Haptics.selectionAsync().catch(() => undefined);
    },
    [session, say],
  );

  const end = useCallback(async () => {
    if (ended.current) return;
    ended.current = true;
    Speech.stop();
    webRef.current?.injectJavaScript("window.stopCamera && window.stopCamera(); true;");
    const stats = session.finish(Date.now());
    if (stats.reps === 0 && stats.holdSec < 3) {
      Alert.alert("Nothing recorded", session.started ? "No reps were counted in this set." : "The set didn't start: the coach needs to see all of you first.", [
        { text: "OK", onPress: () => router.back() },
      ]);
      return;
    }
    const id = `fc-${Date.now()}`;
    await saveFormCoachRecord({ id, stats, summary: null, source: null }).catch(() => undefined);
    router.replace({ pathname: "/form-coach/summary", params: { id, fresh: "1" } });
  }, [session]);

  const close = useCallback(() => {
    if (!session.started) {
      ended.current = true;
      Speech.stop();
      router.back();
      return;
    }
    Alert.alert("End workout?", "Your set so far goes to the summary.", [
      { text: "Keep going", style: "cancel" },
      { text: "End", onPress: end },
    ]);
  }, [session, end]);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  if (!permission) return <View style={{ flex: 1, backgroundColor: "#111" }} />;
  if (!permission.granted) {
    return (
      <Screen>
        <H1>Camera needed</H1>
        <Body dim>Form Coach uses your camera to see your form. Everything is analysed on your phone; no video is recorded or sent anywhere.</Body>
        {permission.canAskAgain ? (
          <Button title="Allow camera" onPress={requestPermission} />
        ) : (
          <Button title="Open settings" onPress={() => Linking.openSettings()} />
        )}
        <Button title="Back" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  const phase = view?.phase ?? "positioning";
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const cue = view?.cue;
  const guidance = view?.guidance;
  // The exercise is recognised as the user moves.
  const ex = view?.exercise ? FORM_EXERCISES[view.exercise] : null;
  const hold = ex?.kind === "hold";

  return (
    <View style={{ flex: 1, backgroundColor: "#111" }}>
      <View style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        session.setView(width, height);
        setSize({ w: width, h: height });
      }}>
        <WebView
          ref={webRef}
          originWhitelist={["*"]}
          key={facing}
          source={{ html, baseUrl: "https://localhost" }}
          onMessage={onMessage}
          javaScriptEnabled
          mediaCapturePermissionGrantType="grant"
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          style={{ flex: 1, backgroundColor: "#111" }}
          scrollEnabled={false}
        />
        <SkeletonOverlay pose={view?.pose ?? null} width={size.w} height={size.h} faultJoints={view?.faultJoints ?? []} angle={view?.angle ?? null} angleJoint={view?.angleJoint ?? null} />
      </View>

      <SafeAreaView style={{ flex: 1 }} pointerEvents="box-none">
        {/* Top bar: close, exercise and time, big rep counter. */}
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", padding: 16 }} pointerEvents="box-none">
          <View style={{ gap: 6 }}>
            <Pressable onPress={close} hitSlop={12} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}>
              <Icon name="close" size={20} color="#fff" />
            </Pressable>
            <View style={{ backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 }}>
              <Text style={{ color: "#fff", fontWeight: "700" }}>{ex ? ex.name : phase === "active" ? "Start any exercise…" : "Form Coach"}</Text>
              <Text style={{ color: "#ddd", fontFamily: mono, fontSize: 12 }}>{`${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`}</Text>
            </View>
            {phase !== "active" ? (
              <Pressable
                onPress={() => {
                  setStatus("loading");
                  setView(null);
                  setFacing((f) => (f === "back" ? "front" : "back"));
                }}
                style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 }}
              >
                <Icon name="camera" size={16} color="#fff" />
                <Text style={{ color: "#fff", fontSize: 12, fontWeight: "600" }}>{facing === "back" ? "Back camera" : "Selfie camera"} · flip</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={{ alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 14, paddingHorizontal: 18, paddingVertical: 6, minWidth: 96 }}>
            <Text style={{ color: "#fff", fontFamily: fonts.serif, fontSize: 64, lineHeight: 70 }}>{hold ? view?.holdSec ?? 0 : view?.reps ?? 0}</Text>
            <Text style={{ color: "#ddd", fontFamily: mono, fontSize: 11 }}>{hold ? "SECONDS" : `REPS · ${view?.goodReps ?? 0} GOOD`}</Text>
            {view && view.totalReps > view.reps ? (
              <Text style={{ color: "#bbb", fontFamily: mono, fontSize: 10 }}>{`TOTAL ${view.totalReps}`}</Text>
            ) : null}
          </View>
        </View>

        {/* Middle: loading, positioning guidance or the countdown. */}
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }} pointerEvents="none">
          {status === "loading" ? (
            <View style={{ alignItems: "center", gap: 10, backgroundColor: "rgba(0,0,0,0.6)", padding: 18, borderRadius: 12 }}>
              <ActivityIndicator color="#fff" />
              <Text style={{ color: "#fff", textAlign: "center" }}>Starting the camera and pose model…{"\n"}(the first time needs internet)</Text>
            </View>
          ) : status === "error" ? (
            <View style={{ backgroundColor: "rgba(0,0,0,0.75)", padding: 18, borderRadius: 12, gap: 6 }}>
              <Text style={{ color: "#fff", fontWeight: "700", fontSize: 17 }}>{error?.code === "camera" ? "Couldn't open the camera" : "Couldn't load the pose model"}</Text>
              <Text style={{ color: "#ddd" }}>{error?.code === "camera" ? "Close other apps using the camera and try again." : "Check your internet connection; it's only needed the first time."}</Text>
              <Text style={{ color: "#999", fontSize: 11 }}>{error?.message}</Text>
            </View>
          ) : phase === "countdown" && view?.countdown ? (
            <Text style={{ color: "#fff", fontFamily: fonts.serif, fontSize: 160, textShadowColor: "#000", textShadowRadius: 12 }}>{view.countdown}</Text>
          ) : guidance ? (
            <View style={{ alignItems: "center", gap: 14 }}>
              {guidance.code !== "ok" && phase === "positioning" ? (
                <Text style={{ color: "#eee", textAlign: "center", fontSize: 14, backgroundColor: "rgba(0,0,0,0.5)", padding: 10, borderRadius: 8, overflow: "hidden" }}>
                  Prop the phone up 2–3 m away so it sees you head to feet.{"\n"}Then do squats, lunges, push-ups, a plank, curls or presses:{"\n"}it recognises them by itself.
                </Text>
              ) : null}
            <View style={{ backgroundColor: guidance.code === "ok" ? "rgba(95,122,92,0.9)" : "rgba(0,0,0,0.7)", paddingHorizontal: 20, paddingVertical: 14, borderRadius: 12 }}>
              <Text style={{ color: "#fff", fontSize: 24, fontWeight: "700", textAlign: "center" }}>{guidance.text}</Text>
            </View>
            </View>
          ) : null}
        </View>

        {/* Bottom: the current cue, then End. */}
        <View style={{ padding: 16, gap: 12 }} pointerEvents="box-none">
          {cue && phase === "active" ? (
            <View style={{ alignSelf: "center", backgroundColor: cue.kind === "praise" ? "rgba(46,160,90,0.95)" : cue.kind === "fix" ? "rgba(200,60,50,0.95)" : "rgba(0,0,0,0.75)", paddingHorizontal: 22, paddingVertical: 14, borderRadius: 14 }}>
              <Text style={{ color: "#fff", fontSize: 26, fontWeight: "800", textAlign: "center" }}>{cue.text}</Text>
            </View>
          ) : null}
          <Pressable onPress={phase === "active" ? end : close} style={{ backgroundColor: phase === "active" ? colors.accent : "rgba(0,0,0,0.55)", borderRadius: 10, paddingVertical: 16, alignItems: "center" }}>
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 17 }}>{phase === "active" ? "End workout" : "Cancel"}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}
