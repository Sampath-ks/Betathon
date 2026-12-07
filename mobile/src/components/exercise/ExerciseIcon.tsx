import { ArrowUpToLine, Hand, MoveHorizontal } from "lucide-react-native";
import Svg, { Rect } from "react-native-svg";
import { EXERCISES } from "@/lib/exercise/config";
import type { ExerciseId } from "@/lib/exercise/types";
import { colors } from "@/lib/theme";

/** A dumbbell, drawn because there is no dumbbell emoji. */
export function Dumbbell({ size = 26, color = colors.text }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={7} y={11} width={10} height={2} rx={1} fill={color} />
      <Rect x={3.5} y={6.5} width={3.5} height={11} rx={1.2} fill={color} />
      <Rect x={1} y={9} width={2.5} height={6} rx={1} fill={color} />
      <Rect x={17} y={6.5} width={3.5} height={11} rx={1.2} fill={color} />
      <Rect x={20.5} y={9} width={2.5} height={6} rx={1} fill={color} />
    </Svg>
  );
}

/** The exercise's icon: a drawn dumbbell for bicep curls, Lucide line icons for the rest (no emoji). */
export function ExerciseIcon({ id, size = 26 }: { id: ExerciseId; size?: number }) {
  if (id === "bicepCurl") return <Dumbbell size={size * 1.3} />;
  const C = id === "lateralRaise" ? MoveHorizontal : id === "shoulderPress" ? ArrowUpToLine : Hand;
  return <C size={size} color={colors.text} strokeWidth={1.5} accessibilityLabel={EXERCISES[id].name} />;
}
