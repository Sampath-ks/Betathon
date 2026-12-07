/**
 * The skeleton drawn over the camera picture. The pose comes in screen coordinates (0–1 across the
 * camera view, already mirrored like the preview), so it lines up with the body. Joints are green,
 * or red where a form problem is; the key joint shows its live angle.
 */
import Svg, { Circle, G, Line, Rect, Text as SvgText } from "react-native-svg";
import { BONES, JOINTS, MIN_VISIBILITY } from "../pose/landmarks";
import type { Pose } from "../pose/landmarks";

const GOOD = "#5FD38D";
const BAD = "#FF5A4F";
const BONE = "rgba(255,255,255,0.85)";

export function SkeletonOverlay({
  pose, width, height, faultJoints, angle, angleJoint,
}: {
  pose: Pose | null;
  width: number;
  height: number;
  faultJoints: number[];
  angle: number | null;
  angleJoint: number | null;
}) {
  if (!pose || width <= 0 || height <= 0) return null;
  const bad = new Set(faultJoints);
  const ok = (i: number) => (pose[i]?.v ?? 0) >= MIN_VISIBILITY;
  const at = (i: number): [number, number] => [pose[i].x * width, pose[i].y * height];
  const label = angle !== null && angleJoint !== null && ok(angleJoint) ? at(angleJoint) : null;

  return (
    <Svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }} pointerEvents="none">
      {BONES.map(([a, b]) => {
        if (!ok(a) || !ok(b)) return null;
        const [x1, y1] = at(a);
        const [x2, y2] = at(b);
        const red = bad.has(a) && bad.has(b);
        return <Line key={`${a}-${b}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={red ? BAD : BONE} strokeWidth={red ? 6 : 4} strokeLinecap="round" />;
      })}
      {JOINTS.map((i) => {
        if (!ok(i)) return null;
        const [x, y] = at(i);
        const red = bad.has(i);
        return <Circle key={i} cx={x} cy={y} r={red ? 9 : 7} fill={red ? BAD : GOOD} stroke="#fff" strokeWidth={2} />;
      })}
      {label ? (
        <G>
          <Rect x={label[0] + 14} y={label[1] - 18} width={58} height={30} rx={8} fill="rgba(0,0,0,0.65)" />
          <SvgText x={label[0] + 43} y={label[1] + 3} fill="#fff" fontSize={17} fontWeight="700" textAnchor="middle">
            {`${angle}°`}
          </SvgText>
        </G>
      ) : null}
    </Svg>
  );
}
