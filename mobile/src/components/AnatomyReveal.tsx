/**
 * The BodyVerse hero: a skin plate over a matching muscle plate.
 * Touch and drag to dissolve the skin like water and look at the muscles beneath.
 * The muscle under your finger gets an atlas-style callout whose text decodes from
 * gibberish into English, with an underline drawn beneath it.
 */
import { Canvas, Fill, ImageShader, Shader, Skia, useImage } from "@shopify/react-native-skia";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withDelay, withRepeat, withSequence, withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { BODY_ASPECT, MUSCLES, nearestMuscle } from "@/lib/anatomy";
import { colors, fonts } from "@/lib/theme";
import type { DayLog } from "@/lib/types";
import { ScrambleText } from "./ScrambleText";

const SKIN = require("../../assets/body/skin.jpg");
const MUSCLE = require("../../assets/body/muscle.jpg");

/** Plain copies of the hotspot positions so the gesture worklet can read them on the UI thread. */
const POINTS = MUSCLES.map(({ x, y }) => ({ x, y }));

const EFFECT = Skia.RuntimeEffect.Make(`
uniform shader skin;
uniform shader muscle;
uniform float2 touch;
uniform float radius;
uniform float time;
uniform float3 paper;
uniform float2 size;

float hash(float2 p) { return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
float noise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + float2(1.0, 0.0)), u.x),
             mix(hash(i + float2(0.0, 1.0)), hash(i + float2(1.0, 1.0)), u.x), u.y);
}

half4 main(float2 p) {
  float t = time * 0.001;
  float2 d = p - touch;
  float dist = length(d);

  // A liquid boundary: two layers of drifting noise push the edge in and out.
  float n = noise(p * 0.035 + float2(t * 0.9, -t * 0.7)) * 0.65
          + noise(p * 0.09 - float2(t * 1.3, t * 0.4)) * 0.35;
  float edge = radius * (0.8 + 0.4 * n);
  float open = step(0.5, radius);
  float mask = (1.0 - smoothstep(edge - 16.0, edge + 2.0, dist)) * open;

  // Ripples travelling outward bend the picture around the rim, like a water surface.
  float ring = exp(-pow((dist - edge) / 24.0, 2.0)) * open;
  float wave = sin(dist * 0.12 - t * 7.0);
  float2 dir = dist > 0.001 ? d / dist : float2(0.0);
  float2 off = dir * wave * 5.0 * ring;

  float4 s = float4(skin.eval(p + off));
  float4 m = float4(muscle.eval(p + off * 0.6));

  // Only the body dissolves; the paper around it stays still.
  float body = smoothstep(0.03, 0.08, max(distance(s.rgb, paper), distance(m.rgb, paper)));
  // The shorts are clothing, not skin: keep them as they are (dark and colourless on the skin plate).
  float lum = dot(s.rgb, float3(0.299, 0.587, 0.114));
  float sat = max(s.r, max(s.g, s.b)) - min(s.r, min(s.g, s.b));
  float cloth = (1.0 - smoothstep(0.32, 0.42, lum)) * (1.0 - smoothstep(0.06, 0.12, sat));
  body *= 1.0 - cloth;
  float4 c = mix(s, m, mask * body);

  // Soft light caught on the rim of the water.
  c.rgb += float3(1.0, 0.95, 0.88) * ring * 0.08 * body;

  // Paint the plate's background in the page's exact colour, so no rectangle shows.
  float figure = smoothstep(0.025, 0.06, distance(s.rgb, paper));
  float border = min(min(p.x, size.x - p.x), min(p.y, size.y - p.y));
  figure *= smoothstep(2.0, 12.0, border); // the plate's own edges never show
  c.rgb = mix(paper, c.rgb, figure);
  return half4(c);
}`)!;

const PAPER = [242 / 255, 236 / 255, 231 / 255];

export function AnatomyReveal({
  width, interactive = true, intro = false, holdToReveal = false, day, onFirstTouch,
}: {
  width: number;
  interactive?: boolean;
  /** Play one automatic reveal so people see what the figure can do. */
  intro?: boolean;
  /** Inside a scroll view: a short hold starts the reveal, a quick swipe still scrolls. */
  holdToReveal?: boolean;
  /** When given, callouts show live numbers from today. */
  day?: DayLog;
  onFirstTouch?: () => void;
}) {
  const height = Math.round(width * BODY_ASPECT);
  const R = width * 0.2;
  const skin = useImage(SKIN);
  const muscle = useImage(MUSCLE);

  const tx = useSharedValue(width / 2);
  const ty = useSharedValue(height * 0.3);
  const radius = useSharedValue(0);
  const activeSV = useSharedValue(-1);
  const [active, setActive] = useState(-1);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const touched = useRef(false);

  // Skia's useClock doesn't tick in this setup, so drive time from Reanimated —
  // and only while the reveal is open, so an idle figure costs nothing.
  const time = useSharedValue(0);
  useFrameCallback((f) => {
    if (radius.value > 0.5) time.value += f.timeSincePreviousFrame ?? 16;
  });

  const uniforms = useDerivedValue(() => ({
    touch: [tx.value, ty.value],
    radius: radius.value,
    time: time.value,
    paper: PAPER,
    size: [width, height],
  }));

  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  const showMuscle = useCallback((idx: number) => {
    clearTimers();
    setActive(idx);
    Haptics.selectionAsync().catch(() => undefined);
    if (!touched.current) {
      touched.current = true;
      onFirstTouch?.();
    }
  }, [clearTimers, onFirstTouch]);

  const release = useCallback(() => {
    clearTimers();
    timers.current.push(setTimeout(() => setActive(-1), 1800));
  }, [clearTimers]);

  const begin = useCallback(() => clearTimers(), [clearTimers]);

  const pan = usePanGesture({
    enabled: interactive,
    minDistance: 0,
    // 0 = activate on touch. The worklets compiler can't take a spread here.
    activateAfterLongPress: holdToReveal ? 160 : 0,
    onBegin: (e) => {
      tx.value = e.x;
      ty.value = e.y;
      scheduleOnRN(begin);
    },
    onActivate: (e) => {
      tx.value = e.x;
      ty.value = e.y;
      radius.value = withTiming(R, { duration: 420, easing: Easing.out(Easing.cubic) });
      const idx = nearestMuscle(e.x / width, e.y / height, POINTS);
      if (idx >= 0 && idx !== activeSV.value) {
        activeSV.value = idx;
        scheduleOnRN(showMuscle, idx);
      }
    },
    onUpdate: (e) => {
      tx.value = e.x;
      ty.value = e.y;
      const idx = nearestMuscle(e.x / width, e.y / height, POINTS);
      if (idx >= 0 && idx !== activeSV.value) {
        activeSV.value = idx;
        scheduleOnRN(showMuscle, idx);
      }
    },
    onFinalize: () => {
      radius.value = withTiming(0, { duration: 900, easing: Easing.out(Easing.cubic) });
      activeSV.value = -1;
      scheduleOnRN(release);
    },
  });

  // One automatic sweep from chest to stomach the first time the figure appears.
  const ready = !!skin && !!muscle;
  useEffect(() => {
    if (!intro || !ready) return;
    const chest = MUSCLES.findIndex((m) => m.id === "pec");
    const abs = MUSCLES.findIndex((m) => m.id === "abs");
    tx.value = width * 0.47;
    ty.value = height * 0.2;
    radius.value = withSequence(
      withDelay(500, withTiming(R * 1.05, { duration: 700, easing: Easing.out(Easing.cubic) })),
      withDelay(1900, withTiming(0, { duration: 1000, easing: Easing.inOut(Easing.cubic) })),
    );
    ty.value = withDelay(500, withTiming(height * 0.38, { duration: 2600, easing: Easing.inOut(Easing.sin) }));
    tx.value = withDelay(500, withTiming(width * 0.5, { duration: 2600 }));
    timers.current.push(
      setTimeout(() => setActive(chest), 800),
      setTimeout(() => setActive(abs), 2100),
      setTimeout(() => setActive(-1), 4200),
    );
    return clearTimers;
  }, [intro, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => clearTimers, [clearTimers]);

  return (
    <GestureDetector gesture={pan}>
      <View style={{ width, height }}>
        {ready ? (
          <Canvas style={{ width, height }}>
            <Fill>
              <Shader source={EFFECT} uniforms={uniforms}>
                <ImageShader image={skin} fit="fill" rect={{ x: 0, y: 0, width, height }} />
                <ImageShader image={muscle} fit="fill" rect={{ x: 0, y: 0, width, height }} />
              </Shader>
            </Fill>
          </Canvas>
        ) : (
          <Image source={SKIN} style={{ width, height }} />
        )}
        {active >= 0 ? <Callout key={active} index={active} width={width} height={height} day={day} /> : null}
      </View>
    </GestureDetector>
  );
}

/** An anatomy-atlas label: pulsing dot, leader line, decoding name, drawn underline. */
function Callout({ index, width, height, day }: { index: number; width: number; height: number; day?: DayLog }) {
  const m = MUSCLES[index];
  const mx = m.x * width;
  const my = m.y * height;
  const onRight = m.x < 0.5;
  const labelW = width * 0.47;
  const labelLeft = onRight ? width * 0.52 : width * 0.01;
  const lineStart = onRight ? mx + 6 : labelLeft + labelW;
  const lineLen = Math.max(8, onRight ? labelLeft - 6 - lineStart : mx - 6 - lineStart);
  const top = Math.max(0, Math.min(height - 120, my - 16));
  const detail = day && m.live ? m.live(day) : m.habit;

  const line = useSharedValue(0);
  const under = useSharedValue(0);
  const pulse = useSharedValue(0);
  useEffect(() => {
    line.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) });
    under.value = withDelay(420, withTiming(1, { duration: 520, easing: Easing.inOut(Easing.cubic) }));
    pulse.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), -1, false);
  }, [line, under, pulse]);

  const lineStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: line.value }] }));
  const underStyle = useAnimatedStyle(() => ({ width: `${under.value * 100}%` }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: 1 - pulse.value, transform: [{ scale: 1 + pulse.value * 1.6 }] }));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.ring, { left: mx - 7, top: my - 7 }, ringStyle]} />
      <View style={[styles.dot, { left: mx - 3.5, top: my - 3.5 }]} />
      <Animated.View
        style={[
          styles.line,
          { left: lineStart, top: my, width: lineLen, transformOrigin: onRight ? "left" : "right" },
          lineStyle,
        ]}
      />
      <View style={[styles.plate, { left: labelLeft, top, width: labelW }]}>
        <Text style={styles.index}>{String(index + 1).padStart(2, "0")} —</Text>
        <ScrambleText text={m.name} style={styles.name} duration={520} />
        <View style={styles.underTrack}>
          <Animated.View style={[styles.underline, underStyle]} />
        </View>
        <ScrambleText text={m.role.toUpperCase()} style={styles.role} delay={180} duration={480} />
        <ScrambleText text={detail} style={styles.detail} delay={320} duration={700} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { position: "absolute", width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent },
  ring: { position: "absolute", width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: colors.accent },
  line: { position: "absolute", height: StyleSheet.hairlineWidth * 2, backgroundColor: colors.text },
  plate: { position: "absolute", backgroundColor: "rgba(242,236,231,0.93)", paddingHorizontal: 10, paddingVertical: 8, gap: 3 },
  index: { fontFamily: fonts.mono, fontSize: 10, color: colors.accent, letterSpacing: 1 },
  name: { fontFamily: fonts.serif, fontSize: 21, lineHeight: 24, color: colors.text },
  underTrack: { height: 1.5, alignSelf: "stretch", marginBottom: 3 },
  underline: { height: 1.5, backgroundColor: colors.accent },
  role: { fontFamily: fonts.mono, fontSize: 9.5, letterSpacing: 1.2, color: colors.textDim },
  detail: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 16, color: colors.text },
});
