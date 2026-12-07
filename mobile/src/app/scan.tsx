import { CameraView, useCameraPermissions } from "expo-camera";
import type { CameraType } from "expo-camera";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { Animated, Easing, Image, Pressable, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Line, Rect } from "react-native-svg";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import { Icon } from "@/components/Icon";
import { Directory, File, Paths } from "expo-file-system";
import { Bar, Body, Button, Card, H1, H2, Label, ListRow, Pill, Row, Screen, Stat } from "@/components/ui";
import { bodyShapeInfo, buildPlan } from "@/lib/plan";
import { fetchCatalog, inr, recommend } from "@/lib/shop";
import type { Recommendation } from "@/lib/shop";
import { prepareImage } from "@/lib/ai";
import { outlineSprite } from "@/lib/pixel";
import { BODY_SCANNER_HTML } from "@/lib/scanner-html";
import { useStore } from "@/lib/store";
import { colors, fonts, mono, scoreColor } from "@/lib/theme";
import type { BodyMetrics, Sprite } from "@/lib/types";

type Phase = "intro" | "front" | "side" | "analyzing" | "result" | "error";
interface Shot { uri: string; b64: string; w: number; h: number }
interface ScanResult { metrics: BodyMetrics; sprite: Sprite; landmarks: { x: number; y: number }[] }

const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32],
];

function GuideOverlay({ side }: { side: boolean }) {
  const { width, height } = useWindowDimensions();
  const w = width * (side ? 0.32 : 0.5);
  const h = height * 0.7;
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
      <Svg width={w} height={h} viewBox="0 0 100 200">
        <Circle cx="50" cy="18" r="13" stroke={colors.accent2} strokeWidth="1.5" strokeDasharray="4 3" fill="none" />
        <Rect x={side ? 34 : 22} y="34" width={side ? 32 : 56} height="70" rx="14" stroke={colors.accent2} strokeWidth="1.5" strokeDasharray="4 3" fill="none" />
        <Rect x={side ? 38 : 28} y="104" width={side ? 24 : 44} height="92" rx="10" stroke={colors.accent2} strokeWidth="1.5" strokeDasharray="4 3" fill="none" />
      </Svg>
    </View>
  );
}

function ScanLine() {
  const { height } = useWindowDimensions();
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [y]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute", left: 0, right: 0, height: 3, backgroundColor: colors.accent2,
        shadowColor: colors.accent2, shadowOpacity: 1, shadowRadius: 12, elevation: 8,
        transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [0, height * 0.55] }) }],
      }}
    />
  );
}

type ModelMessage = { type: string; [k: string]: any };

/**
 * Owns the single hidden WebView that runs the on-device body model, so it loads
 * once and survives every phase change of the scan flow.
 */
export default function ScanScreen() {
  const webRef = useRef<ComponentRef<typeof WebView>>(null);
  const [modelReady, setModelReady] = useState(false);
  const [modelError, setModelError] = useState("");
  const pending = useRef<string | null>(null);
  const listener = useRef<((msg: ModelMessage) => void) | null>(null);

  const analyze = (payload: string, onResult: (msg: ModelMessage) => void) => {
    listener.current = onResult;
    if (modelReady) webRef.current?.injectJavaScript(`window.analyze(${payload}); true;`);
    else pending.current = payload;
  };

  const onMessage = (e: WebViewMessageEvent) => {
    const msg = JSON.parse(e.nativeEvent.data) as ModelMessage;
    if (msg.type === "ready") {
      setModelReady(true);
      if (pending.current) {
        webRef.current?.injectJavaScript(`window.analyze(${pending.current}); true;`);
        pending.current = null;
      }
    } else if (msg.type === "error") {
      setModelError(msg.message);
      listener.current?.({ type: "result", ok: false, reason: msg.message });
    } else {
      listener.current?.(msg);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScanFlow analyze={analyze} modelReady={modelReady} modelError={modelError} />
      <View style={{ width: 1, height: 1, opacity: 0, position: "absolute" }} pointerEvents="none">
        <WebView
          ref={webRef}
          originWhitelist={["*"]}
          source={{ html: BODY_SCANNER_HTML, baseUrl: "https://localhost" }}
          onMessage={onMessage}
          javaScriptEnabled
        />
      </View>
    </View>
  );
}

function ScanFlow({
  analyze, modelReady, modelError,
}: {
  analyze: (payload: string, onResult: (msg: ModelMessage) => void) => void;
  modelReady: boolean;
  modelError: string;
}) {
  const { state, addScan, today } = useStore();
  const [picks, setPicks] = useState<Recommendation[]>([]);
  const [perm, requestPerm] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>("intro");
  const [facing, setFacing] = useState<CameraType>("front");
  const [count, setCount] = useState(0);
  const [front, setFront] = useState<Shot | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  // Product picks for the finished scan (shape, goal, posture, health records).
  useEffect(() => {
    if (!result || !state.profile) return;
    let live = true;
    const plan = buildPlan(state.profile, result.metrics, today, null, new Date(), state.health);
    fetchCatalog().then((c) => {
      if (live) setPicks(recommend(c, { plan, face: state.faces?.at(-1) ?? null, health: state.health, headForwardDeg: result.metrics.headForwardDeg }).slice(0, 3));
    });
    return () => {
      live = false;
    };
  }, [result, state.profile, state.health, state.faces, today]);
  const [error, setError] = useState("");
  const camRef = useRef<CameraView>(null);
  const { width } = useWindowDimensions();

  const runAnalysis = (payload: string) => analyze(payload, onResult);

  const onResult = (msg: ModelMessage) => {
    if (msg.type === "result") {
      if (!msg.ok) {
        setError(msg.reason);
        setPhase("error");
        return;
      }
      setResult({ metrics: msg.metrics, sprite: outlineSprite(msg.sprite), landmarks: msg.landmarks });
      setPhase("result");
    }
  };

  const capture = async (): Promise<Shot | null> => {
    const pic = await camRef.current?.takePictureAsync({ quality: 0.7, skipProcessing: false });
    if (!pic) return null;
    const b64 = await prepareImage(pic.uri, 640);
    return { uri: `data:image/jpeg;base64,${b64}`, b64, w: 640, h: Math.round((640 * pic.height) / pic.width) };
  };

  const startCountdown = () => {
    let n = 5;
    setCount(n);
    const t = setInterval(async () => {
      n -= 1;
      setCount(n);
      if (n > 0) return;
      clearInterval(t);
      try {
        const shot = await capture();
        if (!shot) throw new Error("Camera did not return a photo");
        if (phase === "front") {
          setFront(shot);
          setPhase("side");
        } else {
          setPhase("analyzing");
          const f = front ?? shot;
          runAnalysis(
            JSON.stringify({
              front: `data:image/jpeg;base64,${f.b64}`,
              side: front ? `data:image/jpeg;base64,${shot.b64}` : null,
              heightCm: state.profile?.heightCm ?? 170,
            }),
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setPhase("error");
      }
    }, 1000);
  };

  const save = () => {
    if (!result || !front) return;
    // Keep the front photo: it becomes the real-body view for today and the future.
    let photoUri: string | undefined;
    try {
      const dir = new Directory(Paths.document, "scans");
      dir.create({ intermediates: true, idempotent: true });
      const dest = new File(dir, `front-${Date.now()}.jpg`);
      new File(front.uri).copy(dest);
      photoUri = dest.uri;
    } catch {
      photoUri = undefined;
    }
    addScan({ date: new Date().toISOString(), metrics: result.metrics, sprite: result.sprite, landmarks: result.landmarks, photoUri });
    // Straight to what the scan means for him: diet, workout and the timeline.
    router.replace("/plan");
  };

  if (!perm?.granted) {
    return (
      <Screen>
        <H1>Camera needed</H1>
        <Body dim>The body scan runs on your phone. Photos are never uploaded.</Body>
        <Button title="Allow camera" onPress={requestPerm} />
        <Button title="Cancel" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (phase === "intro") {
    return (
      <Screen>
        <Label>Full body scan</Label>
        <H1>Let's build your twin</H1>
        {[
          ["phone", "Prop your phone up at waist height (against a bottle or books)."],
          ["steps", "Step back ~2.5 m so your whole body, head to feet, fits the outline."],
          ["sun", "Stand against a plain wall in good light, in fitted clothes."],
          ["activity", "Keep your arms slightly away from your body."],
          ["camera", "We'll take a front photo, then a side photo. 5-second timer each."],
        ].map(([e, t]) => (
          <Row key={t} gap={12}>
            <Icon name={e} size={20} color={colors.textDim} />
            <Body style={{ flex: 1 }}>{t}</Body>
          </Row>
        ))}
        <Card>
          <Body dim style={{ fontSize: 12 }}>
            On-device AI (MediaPipe) finds 33 body points and your outline. Nothing leaves your phone. {modelError ? modelError : modelReady ? "Model loaded." : "Loading model…"}
          </Body>
        </Card>
        <Button title="Start scan" onPress={() => setPhase("front")} />
        <Button title="Cancel" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (phase === "front" || phase === "side") {
    return (
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <CameraView ref={camRef} style={{ flex: 1 }} facing={facing} />
        <GuideOverlay side={phase === "side"} />
        <SafeAreaView style={{ position: "absolute", left: 0, right: 0, top: 0, padding: 16, gap: 8 }}>
          <Pill text={phase === "front" ? "1/2 · FRONT" : "2/2 · SIDE"} color={colors.accent2} />
          <Text style={{ color: "#fff", fontSize: 20, fontWeight: "800" }}>
            {phase === "front" ? "Face the camera, fit inside the outline" : "Turn sideways (left side to camera)"}
          </Text>
          {phase === "side" ? (
            <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 13.5, fontFamily: fonts.sans }}>
              Why the side? The front can't see depth. From the side we measure how deep your waist is (for a real waist size) and how far your head sits in front of your shoulders (tech neck).
            </Text>
          ) : null}
        </SafeAreaView>
        {count > 0 ? (
          <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: "#fff", fontSize: 120, fontWeight: "900", fontFamily: mono }}>{count}</Text>
          </View>
        ) : null}
        <SafeAreaView edges={["bottom"]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 16, gap: 10 }}>
          <Row>
            <Button title="Flip" variant="soft" small onPress={() => setFacing((f) => (f === "front" ? "back" : "front"))} />
            <Button title={count > 0 ? "Hold still…" : "Start 5s timer"} disabled={count > 0} onPress={startCountdown} style={{ flex: 1 }} />
          </Row>
          {phase === "side" ? <Button title="Skip side photo" variant="ghost" small onPress={() => {
            if (!front) return;
            setPhase("analyzing");
            runAnalysis(JSON.stringify({ front: `data:image/jpeg;base64,${front.b64}`, side: null, heightCm: state.profile?.heightCm ?? 170 }));
          }} /> : null}
        </SafeAreaView>
      </View>
    );
  }

  if (phase === "analyzing") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", gap: 18 }}>
        {front ? (
          <View style={{ width: width * 0.7, height: width * 0.7 * (front.h / front.w), overflow: "hidden", borderRadius: 18 }}>
            <Image source={{ uri: front.uri }} style={{ width: "100%", height: "100%", opacity: 0.6 }} />
            <ScanLine />
          </View>
        ) : null}
        <H2>Building your twin…</H2>
        <Body dim>Mapping 33 body points · measuring proportions · building your twin</Body>
      </View>
    );
  }

  if (phase === "error") {
    return (
      <Screen>
        <H1>Let's try that again</H1>
        <Card style={{ borderColor: colors.warn }}>
          <Body>{error || "Something went wrong."}</Body>
        </Card>
        <Body dim>Tips: plain background, bright light, whole body visible, arms slightly out.</Body>
        <Button title="Retry scan" onPress={() => { setFront(null); setError(""); setPhase("front"); }} />
        <Button title="Cancel" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  // Result
  const m = result!.metrics;
  const imgW = width - 32 - 32;
  const imgH = front ? imgW * (front.h / front.w) : imgW;
  const shape = state.profile ? bodyShapeInfo(m, state.profile) : null;
  const whtrLabel = m.waistHeightRatio < 0.5 ? "Healthy range" : m.waistHeightRatio < 0.6 ? "Slightly elevated" : "Elevated";
  return (
    <Screen>
      <Label>Scan complete · body shape</Label>
      <H1>{shape?.name ?? m.bodyShape}</H1>
      {shape ? (
        <>
          <Text style={{ fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1.2, color: colors.textDim }}>{shape.somatotype.toUpperCase()}</Text>
          <Body dim style={{ fontSize: 14 }}>{shape.meaning}</Body>
          <Body style={{ fontSize: 14 }}>Focus: {shape.focus}</Body>
        </>
      ) : null}
      {front ? (
        <Card>
          <Label>33 body points detected</Label>
          <View style={{ width: imgW, height: imgH, borderRadius: 12, overflow: "hidden" }}>
            <Image source={{ uri: front.uri }} style={{ width: imgW, height: imgH }} />
            <Svg width={imgW} height={imgH} style={{ position: "absolute" }}>
              {BONES.map(([a, b]) => {
                const p = result!.landmarks[a];
                const q = result!.landmarks[b];
                return <Line key={`${a}-${b}`} x1={p.x * imgW} y1={p.y * imgH} x2={q.x * imgW} y2={q.y * imgH} stroke={colors.accent2} strokeWidth={3} />;
              })}
              {result!.landmarks.map((p, i) => (
                <Circle key={i} cx={p.x * imgW} cy={p.y * imgH} r={3.5} fill={colors.accent} />
              ))}
            </Svg>
          </View>
        </Card>
      ) : null}
      <Card>
        <Label>Posture</Label>
        <Row>
          <Stat label="Posture score" value={`${m.postureScore}`} color={scoreColor(m.postureScore)} />
          <Stat label="Head forward" value={`${m.headForwardDeg}°`} sub={m.headForwardDeg > 15 ? "Tech neck · side photo" : "Neutral · side photo"} />
          <Stat label="Shoulder tilt" value={`${m.shoulderTiltDeg}°`} />
        </Row>
        <Bar value={m.postureScore} color={scoreColor(m.postureScore)} />
        {m.postureScore < 80 ? (
          <Body dim style={{ fontSize: 13 }}>
            Fixes: 10 chin tucks · 10 wall angels · 30s doorway chest stretch, daily. Re-scan in a week to see the change.
          </Body>
        ) : null}
      </Card>
      <Card>
        <Label>Proportions</Label>
        <Row>
          <Stat label="Waist / height" value={m.waistHeightRatio.toFixed(2)} sub={whtrLabel} color={m.waistHeightRatio < 0.5 ? colors.good : colors.warn} />
          <Stat label="Shoulder / hip" value={m.shoulderHipRatio.toFixed(2)} />
          <Stat label="Symmetry" value={`${m.symmetry}`} />
        </Row>
        <Row>
          <Stat label="Body shape" value={m.bodyShape.split(" (")[0]} sub={m.bodyShape.includes("(") ? m.bodyShape.split("(")[1].replace(")", "") : undefined} />
          <Stat label="Leg / torso" value={m.legTorsoRatio.toFixed(2)} />
        </Row>
        <Body dim style={{ fontSize: 11 }}>Estimates from photos for tracking change over time, not medical measurements.</Body>
      </Card>
      {picks.length ? (
        <View style={{ gap: 4 }}>
          <H2>Picked for your body</H2>
          {picks.map(({ product: p, reason }) => (
            <Row key={p.id} gap={12} style={{ paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: colors.border, alignItems: "flex-start" }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14.5, color: colors.text }}>{p.name}</Text>
                <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.accent2 }}>{reason}</Text>
              </View>
              <Text style={{ fontFamily: fonts.serif, fontSize: 18, color: colors.text }}>{inr(p.priceInr)}</Text>
            </Row>
          ))}
          <ListRow icon="bag" title="See all picks" detail="Fitness, supplements, skin and devices" onPress={() => router.push("/shop")} />
          <ListRow icon="face" title="Add a face scan" detail="Skin type, dark circles and tiredness" onPress={() => router.push("/face")} />
        </View>
      ) : null}
      <Button title="Save & see my plan" onPress={save} />
      <Button title="Rescan" variant="ghost" onPress={() => { setFront(null); setResult(null); setPhase("front"); }} />
    </Screen>
  );
}
