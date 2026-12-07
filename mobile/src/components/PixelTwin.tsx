import { memo, useEffect, useMemo, useRef } from "react";
import { Animated, Easing, Pressable, Text, View } from "react-native";
import Svg, { Defs, Ellipse, RadialGradient, Rect, Stop } from "react-native-svg";
import { ORGANS } from "@/lib/pixel";
import { scoreColor } from "@/lib/theme";
import type { Sprite, SystemKey } from "@/lib/types";

const SHAPES: Record<string, string[]> = {
  brain: [" XXX ", "XXXXX", "XXXXX", " X X "],
  heart: ["XX XX", "XXXXX", " XXX ", "  X  "],
  bolt: ["  XX", " XX ", "XXXX", " XX ", "XX  "],
  belly: [" XXX ", "XXXXX", "XXXXX", " XXX "],
  muscle: ["XX", "XX", "XX", "XX"],
  lungs: ["XX XX", "XX XX", "XX XX", "X   X"],
};

export interface PixelTwinProps {
  sprite: Sprite;
  height?: number;
  aura?: string;
  bubble?: string;
  bobMs?: number;
  slouch?: number; // 0..1
  waistScale?: number; // 1 = today
  xray?: boolean;
  scores?: Partial<Record<SystemKey, number>>;
  onOrganPress?: (key: SystemKey) => void;
  glow?: number; // 0..1 brightness of aura
  ghost?: boolean;
}

interface RunRect {
  x: number;
  y: number;
  w: number;
  c: number;
}

/** Splits the sprite into horizontal colour runs, applying waist and posture morphs. */
function useRuns(sprite: Sprite, waistScale: number, slouch: number): RunRect[] {
  return useMemo(() => {
    const { w, h, pixels, anchors } = sprite;
    const cx = w / 2;
    const k = w / 24; // sprites come in 24- and 48-wide grids; morphs are tuned in 24-grid units
    const span = Math.max(4, (anchors.hip - anchors.shoulder) * 1.1);
    const runs: RunRect[] = [];
    for (let y = 0; y < h; y++) {
      const dist = Math.abs(y - (anchors.waist + anchors.hip) / 2);
      const weight = Math.max(0, 1 - dist / span);
      const f = 1 + (waistScale - 1) * weight * 1.6;
      // Slouch: head pushes forward and drops, shoulders round.
      const above = y <= anchors.headEnd ? 1 : y <= anchors.shoulder + 3 * k ? 0.45 : 0;
      const dx = slouch * 2.2 * above * k;
      const dy = y <= anchors.headEnd ? slouch * 1.2 * k : 0;
      let x = 0;
      while (x < w) {
        const c = pixels[y * w + x];
        if (c < 0) {
          x++;
          continue;
        }
        let end = x;
        while (end + 1 < w && pixels[y * w + end + 1] === c) end++;
        const x0 = cx + (x - cx) * f + dx;
        const x1 = cx + (end + 1 - cx) * f + dx;
        runs.push({ x: x0, y: y + dy, w: x1 - x0, c });
        x = end + 1;
      }
    }
    return runs;
  }, [sprite, waistScale, slouch]);
}

function Organs({ sprite, scores }: { sprite: Sprite; scores: Partial<Record<SystemKey, number>> }) {
  const rects: { x: number; y: number; color: string }[] = [];
  const k = sprite.w / 24;
  (Object.keys(ORGANS) as SystemKey[]).forEach((key) => {
    const o = ORGANS[key];
    const shape = SHAPES[o.shape];
    const color = scoreColor(scores[key] ?? 70);
    const places = key === "muscles" ? [{ x: 0.37, y: 0.68 }, { x: 0.63, y: 0.68 }, { x: 0.15, y: 0.42 }, { x: 0.85, y: 0.42 }] : [o];
    for (const p of places) {
      const ox = p.x * sprite.w - (shape[0].length * k) / 2;
      const oy = p.y * sprite.h - (shape.length * k) / 2;
      shape.forEach((row, ry) =>
        [...row].forEach((ch, rx) => {
          if (ch === "X") rects.push({ x: ox + rx * k, y: oy + ry * k, color });
        }),
      );
    }
  });
  return (
    <>
      {rects.map((r, i) => (
        <Rect key={i} x={r.x - 0.04} y={r.y - 0.04} width={k + 0.08} height={k + 0.08} fill={r.color} />
      ))}
    </>
  );
}

function PixelTwinBase({
  sprite, height = 300, aura = "#8E2F28", bubble, bobMs = 1500, slouch = 0, waistScale = 1,
  xray = false, scores = {}, onOrganPress, glow = 0.6, ghost = false,
}: PixelTwinProps) {
  const runs = useRuns(sprite, waistScale, slouch);
  const pad = 4 * (sprite.w / 24);
  const vbW = sprite.w + pad * 2;
  const width = (height * vbW) / sprite.h;
  const bob = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: bobMs, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: bobMs, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const p = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    );
    a.start();
    p.start();
    return () => {
      a.stop();
      p.stop();
    };
  }, [bob, pulse, bobMs]);

  const translateY = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -height * 0.012] });
  const scaleY = bob.interpolate({ inputRange: [0, 1], outputRange: [1, 1.006] });
  const auraOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35 * glow + 0.1, 0.6 * glow + 0.15] });
  const organOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] });

  return (
    <View style={{ width, height: height * 1.04, alignItems: "center", justifyContent: "flex-end" }}>
      <Animated.View style={{ position: "absolute", width: width * 1.6, height: height * 1.05, opacity: auraOpacity }}>
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <Defs>
            <RadialGradient id="aura" cx="50%" cy="55%" r="50%">
              <Stop offset="0" stopColor={aura} stopOpacity={0.9} />
              <Stop offset="0.6" stopColor={aura} stopOpacity={0.25} />
              <Stop offset="1" stopColor={aura} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx="50" cy="55" rx="50" ry="45" fill="url(#aura)" />
        </Svg>
      </Animated.View>

      <Animated.View style={{ width, height, transform: [{ translateY }, { scaleY }], opacity: ghost ? 0.55 : 1 }}>
        <Svg width={width} height={height} viewBox={`${-pad} 0 ${vbW} ${sprite.h}`}>
          {runs.map((r, i) => (
            <Rect
              key={i} x={r.x - 0.04} y={r.y - 0.04} width={r.w + 0.08} height={1.08}
              fill={xray ? (sprite.palette[r.c] === "#0A0E1A" ? "#8E2F28" : "#E6DED5") : sprite.palette[r.c]}
              opacity={xray ? 0.85 : 1}
            />
          ))}
        </Svg>
        {xray ? (
          <Animated.View style={{ position: "absolute", left: 0, top: 0, opacity: organOpacity }}>
            <Svg width={width} height={height} viewBox={`${-pad} 0 ${vbW} ${sprite.h}`}>
              <Organs sprite={sprite} scores={scores} />
            </Svg>
          </Animated.View>
        ) : null}
        {xray && onOrganPress
          ? (Object.keys(ORGANS) as SystemKey[]).map((key) => {
              const o = ORGANS[key];
              const size = height * 0.11;
              return (
                <Pressable
                  key={key}
                  onPress={() => onOrganPress(key)}
                  hitSlop={6}
                  style={{
                    position: "absolute",
                    left: ((o.x * sprite.w + pad) / vbW) * width - size / 2,
                    top: o.y * height - size / 2,
                    width: size,
                    height: size,
                  }}
                />
              );
            })
          : null}
      </Animated.View>

      {bubble && !xray ? (
        <Animated.View style={{ position: "absolute", top: height * 0.02, right: -width * 0.15, transform: [{ translateY }] }}>
          <Text style={{ fontSize: height * 0.09 }}>{bubble}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

export const PixelTwin = memo(PixelTwinBase);
