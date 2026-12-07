/** Smaller pieces of the activity screens: signal graph, weekly chart, count-up numbers, debug overlay. */
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { G, Line, Polyline, Rect, Text as SvgText } from "react-native-svg";
import type { ExerciseConfig } from "@/lib/exercise/config";
import type { DetectorFrame } from "@/lib/exercise/detector";
import { colors, fonts, mono } from "@/lib/theme";

/** The recent signal with the count and rest thresholds. */
export function SignalGraph({
  values, config, width, height = 70,
}: {
  values: number[];
  config: ExerciseConfig;
  width: number;
  height?: number;
}) {
  const top = Math.max(config.target * 1.3, ...values);
  const bottom = Math.min(0, ...values);
  const y = (v: number) => height - 4 - ((v - bottom) / (top - bottom || 1)) * (height - 8);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <Svg width={width} height={height}>
      <Line x1={0} x2={width} y1={y(config.target)} y2={y(config.target)} stroke={colors.good} strokeWidth={1} strokeDasharray="4 4" />
      <Line x1={0} x2={width} y1={y(config.countAt)} y2={y(config.countAt)} stroke={colors.textFaint} strokeWidth={1} strokeDasharray="2 4" />
      <Line x1={0} x2={width} y1={y(config.resetAt)} y2={y(config.resetAt)} stroke={colors.border} strokeWidth={1} />
      {values.length > 1 ? <Polyline points={pts} fill="none" stroke={colors.accent} strokeWidth={2} strokeLinejoin="round" /> : null}
    </Svg>
  );
}

/** Reps per day for the last 7 days. */
export function WeeklyBars({ days, width, height = 120 }: { days: { label: string; reps: number; today: boolean }[]; width: number; height?: number }) {
  const max = Math.max(10, ...days.map((d) => d.reps));
  const gap = 10;
  const bw = (width - gap * (days.length - 1)) / days.length;
  const chartH = height - 34;
  return (
    <Svg width={width} height={height}>
      {days.map((d, i) => {
        const h = d.reps ? Math.max(3, (d.reps / max) * chartH) : 0;
        const x = i * (bw + gap);
        return (
          <G key={d.label + i}>
            <Rect x={x} y={chartH - h + 14} width={bw} height={h} rx={3} fill={d.today ? colors.accent : colors.accent2} opacity={d.reps ? 1 : 0.2} />
            {d.reps ? (
              <SvgText x={x + bw / 2} y={chartH - h + 10} fontSize={10} fill={colors.textDim} textAnchor="middle" fontFamily={fonts.mono}>
                {d.reps}
              </SvgText>
            ) : null}
            <SvgText x={x + bw / 2} y={height - 4} fontSize={10} fill={d.today ? colors.text : colors.textFaint} textAnchor="middle" fontFamily={fonts.mono}>
              {d.label}
            </SvgText>
            <Rect x={x} y={chartH + 14} width={bw} height={1} fill={colors.border} />
          </G>
        );
      })}
    </Svg>
  );
}

/** A number that counts up from zero when it first appears. */
export function CountUp({
  value, durationMs = 900, style, format = (n) => String(Math.round(n)),
}: {
  value: number;
  durationMs?: number;
  style?: object;
  format?: (n: number) => string;
}) {
  const [shown, setShown] = useState(0);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    const start = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / durationMs);
      const eased = 1 - (1 - t) ** 3;
      setShown(value * eased);
      if (t < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [value, durationMs]);
  return <Text style={style}>{format(shown)}</Text>;
}

/** Raw sensor values and the detector's state, for tuning thresholds on a real phone. */
export function DebugOverlay({ frame, config, onClose }: { frame: DetectorFrame | null; config: ExerciseConfig; onClose: () => void }) {
  if (!frame) return null;
  const f = (n: number) => (n >= 0 ? " " : "") + n.toFixed(2);
  const rows = [
    `phase ${frame.phase}  calib ${(frame.calibration * 100).toFixed(0)}%  steady ${frame.steady}`,
    `acc  ${f(frame.acc[0])} ${f(frame.acc[1])} ${f(frame.acc[2])} g`,
    `gyro ${f(frame.gyro[0])} ${f(frame.gyro[1])} ${f(frame.gyro[2])} rad/s`,
    `pitch ${frame.pitch.toFixed(0)}°  roll ${frame.roll.toFixed(0)}°`,
    `signal ${frame.value.toFixed(1)}${config.unit} (${config.signal})  state ${frame.state}`,
    `reset<${config.resetAt}  count≥${config.countAt}  target≥${config.target}  fast<${config.minRepMs}ms`,
  ];
  return (
    <Pressable onPress={onClose} style={{ backgroundColor: "rgba(28,27,25,0.88)", borderRadius: 6, padding: 10, gap: 2 }}>
      {rows.map((r) => (
        <Text key={r.slice(0, 6)} style={{ color: "#EDE6DC", fontFamily: mono, fontSize: 10.5 }}>
          {r}
        </Text>
      ))}
      <Text style={{ color: "#A39A8F", fontFamily: mono, fontSize: 9.5 }}>tap to hide</Text>
    </Pressable>
  );
}

/** Speed and play controls for a replay. */
export function SpeedPicker({ speed, onChange }: { speed: number; onChange: (s: number) => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      {[1, 2, 4].map((s) => (
        <Pressable
          key={s}
          onPress={() => onChange(s)}
          style={{
            paddingVertical: 6, paddingHorizontal: 10, borderRadius: 4, borderWidth: 1,
            borderColor: speed === s ? colors.text : colors.border,
            backgroundColor: speed === s ? colors.text : "transparent",
          }}
        >
          <Text style={{ fontFamily: mono, fontSize: 12, color: speed === s ? colors.bg : colors.textDim }}>{s}×</Text>
        </Pressable>
      ))}
    </View>
  );
}
