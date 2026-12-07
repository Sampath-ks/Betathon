/**
 * The exercise figure: the home screen's man, with arms that bend at the shoulder and elbow to
 * follow the exercise. Used live, in the rest replay and in the session replay: the parent only
 * drives `progress` (0 = start position, 1 = target reached) and `flash` (a rep just happened).
 *
 * Everything per frame runs on the UI thread: the pose eases toward `progress`, a faint trail
 * follows the hands, the hands glow on each rep, and rings mark where the hands should reach.
 * With no exercise yet, he just stands with his arms down.
 */
import { BlurMask, Canvas, Group, Image, Path, Skia, useImage } from "@shopify/react-native-skia";
import type { SkImage } from "@shopify/react-native-skia";
import { useMemo } from "react";
import { useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import type { ExerciseId } from "@/lib/exercise/types";
import { colors } from "@/lib/theme";
import { RIG, VIEW, armOps, armPose, handsAt, skiaTransform } from "./rig";
import type { Pt, Side } from "./rig";

const TRAIL = 18;
/** Easing toward the target pose, per second. High enough to stay well under 100 ms behind. */
const FOLLOW = 22;

export type FlashKind = "good" | "warn";

const SOURCES = {
  body: require("../../../assets/body/rig/body.png"),
  L_upper: require("../../../assets/body/rig/armL_upper.png"),
  L_fore: require("../../../assets/body/rig/armL_fore.png"),
  R_upper: require("../../../assets/body/rig/armR_upper.png"),
  R_fore: require("../../../assets/body/rig/armR_fore.png"),
};

function Piece({ image, rect }: { image: SkImage | null; rect: [number, number, number, number] }) {
  if (!image) return null;
  return <Image image={image} x={rect[0]} y={rect[1]} width={rect[2]} height={rect[3]} fit="fill" />;
}

/** A dumbbell centred on (0, 0), handle across the palm. */
const DUMBBELL = (() => {
  const b = Skia.PathBuilder.Make();
  b.addRRect({ rect: { x: -16, y: -2.5, width: 32, height: 5 }, rx: 2, ry: 2 });
  for (const x of [-22, 14]) b.addRRect({ rect: { x, y: -11, width: 8, height: 22 }, rx: 2.5, ry: 2.5 });
  for (const x of [-26, 22]) b.addRRect({ rect: { x, y: -7, width: 4, height: 14 }, rx: 1.5, ry: 1.5 });
  return b.build();
})();

export function ExerciseFigure({
  exercise, progress, flash, flashKind, width, showZone = true, trail = true,
}: {
  /** null: no exercise recognised yet, so he stands with his arms down. */
  exercise: ExerciseId | null;
  progress: SharedValue<number>;
  /** 1 right after a rep, fading to 0. */
  flash: SharedValue<number>;
  flashKind: SharedValue<FlashKind>;
  width: number;
  showZone?: boolean;
  trail?: boolean;
}) {
  const scale = width / VIEW.w;
  const height = VIEW.h * scale;
  const images = {
    body: useImage(SOURCES.body),
    L_upper: useImage(SOURCES.L_upper),
    L_fore: useImage(SOURCES.L_fore),
    R_upper: useImage(SOURCES.R_upper),
    R_fore: useImage(SOURCES.R_fore),
  };
  const shown = useSharedValue(0);
  const trailPts = useSharedValue<Pt[][]>([]);

  // Rings where the hands should get to at the top of each rep.
  const zone = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    if (exercise) for (const h of handsAt(exercise, 1)) b.addCircle(h[0], h[1], 20);
    return b.build();
  }, [exercise]);

  useFrameCallback((f) => {
    const dt = Math.min(0.05, (f.timeSincePreviousFrame ?? 16) / 1000);
    const raw = exercise ? progress.value : 0;
    const target = Number.isFinite(raw) ? raw : 0;
    const next = shown.value + (target - shown.value) * Math.min(1, dt * FOLLOW);
    shown.value = Number.isFinite(next) ? next : 0;
    if (flash.value > 0) flash.value = Math.max(0, flash.value - dt * 1.6);
    if (trail) {
      const hands = handsAt(exercise, shown.value);
      const next = trailPts.value.length >= TRAIL ? trailPts.value.slice(1) : trailPts.value.slice();
      next.push([hands[0], hands[1]]);
      trailPts.value = next;
    }
  });

  const arm = (side: Side, part: "upper" | "fore") => () => {
    "worklet";
    const ops = armOps(side, armPose(exercise, shown.value, side));
    return skiaTransform(part === "upper" ? ops.upper : ops.fore);
  };
  const upperL = useDerivedValue(arm("L", "upper"));
  const foreL = useDerivedValue(arm("L", "fore"));
  const upperR = useDerivedValue(arm("R", "upper"));
  const foreR = useDerivedValue(arm("R", "fore"));
  const hands = useDerivedValue(() => handsAt(exercise, shown.value));
  const handL = useDerivedValue(() => [{ translateX: hands.value[0][0] }, { translateY: hands.value[0][1] }]);
  const handR = useDerivedValue(() => [{ translateX: hands.value[1][0] }, { translateY: hands.value[1][1] }]);
  const glowPath = useDerivedValue(() => {
    const b = Skia.PathBuilder.Make();
    b.addCircle(hands.value[0][0], hands.value[0][1], 22);
    b.addCircle(hands.value[1][0], hands.value[1][1], 22);
    return b.build();
  });
  const trailPath = useDerivedValue(() => {
    const pts = trailPts.value;
    const b = Skia.PathBuilder.Make();
    if (pts.length < 2) return b.build();
    for (let h = 0; h < 2; h++) {
      b.moveTo(pts[0][h][0], pts[0][h][1]);
      for (let i = 1; i < pts.length; i++) b.lineTo(pts[i][h][0], pts[i][h][1]);
    }
    return b.build();
  });
  const glowColor = useDerivedValue(() => (flashKind.value === "good" ? colors.good : colors.warn));
  const glowOpacity = useDerivedValue(() => flash.value * 0.85);
  // The rings light up while the hands are in them.
  const zoneOpacity = useDerivedValue(() => (shown.value >= 0.97 ? 0.75 : 0.3));

  return (
    <Canvas style={{ width, height }}>
      <Group transform={[{ scale }, { translateX: -VIEW.x }, { translateY: -VIEW.y }]}>
        {showZone && exercise ? (
          <Path path={zone} style="stroke" strokeWidth={5} color={colors.good} opacity={zoneOpacity} />
        ) : null}
        <Piece image={images.body} rect={[0, 0, RIG.size[0], RIG.size[1]]} />
        <Group transform={upperL}>
          <Piece image={images.L_upper} rect={RIG.arms.L.upper} />
        </Group>
        <Group transform={upperR}>
          <Piece image={images.R_upper} rect={RIG.arms.R.upper} />
        </Group>
        <Group transform={foreL}>
          <Piece image={images.L_fore} rect={RIG.arms.L.fore} />
        </Group>
        <Group transform={foreR}>
          <Piece image={images.R_fore} rect={RIG.arms.R.fore} />
        </Group>
        {trail && exercise ? (
          <Path path={trailPath} style="stroke" strokeWidth={4} strokeCap="round" color={colors.accent} opacity={0.3} />
        ) : null}
        <Path path={glowPath} color={glowColor} opacity={glowOpacity}>
          <BlurMask blur={14} style="normal" />
        </Path>
        {exercise ? (
          <>
            <Group transform={handL}>
              <Path path={DUMBBELL} color="#2A2826" />
            </Group>
            <Group transform={handR}>
              <Path path={DUMBBELL} color="#2A2826" />
            </Group>
          </>
        ) : null}
      </Group>
    </Canvas>
  );
}
