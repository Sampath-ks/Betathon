/**
 * Building blocks for the Move tab's activity recorder: formatting, the activity type
 * selector, big round controls, stat blocks and the per-kilometre splits table.
 * Static by design: no decorative motion.
 */
import { Pause, PersonCycling, PersonRunning, PersonWalking, Play, Square } from "lucide-react-native";
import type { LucideIcon } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, fonts } from "@/lib/theme";
import { ACTIVITY_LABEL } from "@/lib/track";
import type { ActivityType } from "@/lib/track";

export const TYPE_ICON: Record<ActivityType, LucideIcon> = { walk: PersonWalking, run: PersonRunning, ride: PersonCycling };

/** 1:02:33 or 12:07 */
export function fmtDuration(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export const fmtKm = (m: number) => (m / 1000).toFixed(2);

/** Pace (min/km) for walks and runs, speed (km/h) for rides, from metres per second. */
export function fmtRate(type: ActivityType, speedMs: number): { value: string; unit: string } {
  if (type === "ride") return { value: speedMs > 0.3 ? (speedMs * 3.6).toFixed(1) : "0.0", unit: "km/h" };
  if (speedMs < 0.3) return { value: "–:––", unit: "/km" };
  const secPerKm = 1000 / speedMs;
  return { value: secPerKm >= 3600 ? "–:––" : fmtDuration(secPerKm), unit: "/km" };
}

export const rateLabel = (type: ActivityType) => (type === "ride" ? "Speed" : "Pace");

export function TypeSelector({ value, onChange }: { value: ActivityType; onChange: (t: ActivityType) => void }) {
  return (
    <View style={s.seg}>
      {(Object.keys(ACTIVITY_LABEL) as ActivityType[]).map((t) => {
        const on = t === value;
        const I = TYPE_ICON[t];
        return (
          <Pressable
            key={t}
            onPress={() => onChange(t)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[s.segBtn, on && { backgroundColor: colors.text }]}
          >
            <I size={17} color={on ? colors.bg : colors.text} strokeWidth={1.6} />
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13.5, color: on ? colors.bg : colors.text }}>{ACTIVITY_LABEL[t]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const CONTROL = {
  start: { icon: Play, bg: colors.accent, fg: colors.onAccent, border: colors.accent },
  resume: { icon: Play, bg: colors.accent, fg: colors.onAccent, border: colors.accent },
  pause: { icon: Pause, bg: colors.text, fg: colors.bg, border: colors.text },
  finish: { icon: Square, bg: colors.card, fg: colors.text, border: colors.text },
} as const;

/** A large round control with a word underneath. */
export function RoundControl({ kind, label, onPress, size = 76 }: { kind: keyof typeof CONTROL; label: string; onPress: () => void; size?: number }) {
  const c = CONTROL[kind];
  const I = c.icon;
  return (
    <View style={{ alignItems: "center", gap: 8 }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={8}
        style={({ pressed }) => ({
          width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg, borderWidth: 1.5, borderColor: c.border,
          alignItems: "center", justifyContent: "center", opacity: pressed ? 0.8 : 1,
        })}
      >
        <I size={size * 0.34} color={c.fg} fill={c.fg} strokeWidth={1.5} />
      </Pressable>
      <Text style={s.label}>{label}</Text>
    </View>
  );
}

/** A number in the app's serif with a small unit and a mono caption. */
export function Metric({ value, unit, label, size = 34, align = "left" }: { value: string; unit?: string; label: string; size?: number; align?: "left" | "center" }) {
  return (
    <View style={{ flex: 1, gap: 2, alignItems: align === "center" ? "center" : "flex-start" }}>
      <Text style={s.label}>{label}</Text>
      <Text style={{ fontFamily: fonts.serif, fontSize: size, lineHeight: size * 1.08, color: colors.text, fontVariant: ["tabular-nums"] }} numberOfLines={1}>
        {value}
        {unit ? <Text style={{ fontFamily: fonts.sans, fontSize: Math.max(12, size * 0.36), color: colors.textDim }}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

/**
 * Time for each completed kilometre, with a plain bar scaled to the fastest one.
 * `partial` is the kilometre in progress while recording.
 */
export function Splits({ type, splits, partial }: { type: ActivityType; splits: number[]; partial?: { meters: number; sec: number } }) {
  if (!splits.length && !(partial && partial.meters > 20)) return null;
  const fastest = Math.min(...splits.filter((x) => x > 0), Infinity);
  const shown = (sec: number) => (type === "ride" ? `${(3600 / Math.max(1, sec)).toFixed(1)} km/h` : `${fmtDuration(sec)} /km`);
  return (
    <View>
      <View style={[s.splitRow, { paddingVertical: 8 }]}>
        <Text style={[s.label, { width: 34 }]}>Km</Text>
        <Text style={[s.label, { width: 92 }]}>{rateLabel(type)}</Text>
        <View style={{ flex: 1 }} />
      </View>
      {splits.map((sec, i) => (
        <View key={i} style={s.splitRow}>
          <Text style={[s.splitKm, { width: 34 }]}>{i + 1}</Text>
          <Text style={[s.splitVal, { width: 92 }]}>{shown(sec)}</Text>
          <View style={{ flex: 1, height: 6, backgroundColor: colors.bgSoft, borderRadius: 3, overflow: "hidden" }}>
            <View
              style={{
                width: `${Math.max(8, Math.min(100, (fastest / Math.max(1, sec)) * 100))}%`, height: 6, borderRadius: 3,
                backgroundColor: sec === fastest ? colors.accent : colors.textFaint,
              }}
            />
          </View>
        </View>
      ))}
      {partial && partial.meters > 20 ? (
        <View style={s.splitRow}>
          <Text style={[s.splitKm, { width: 34, color: colors.textDim }]}>{(partial.meters / 1000).toFixed(1)}</Text>
          <Text style={[s.splitVal, { width: 92, color: colors.textDim }]}>{fmtDuration(partial.sec)}</Text>
          <Text style={[s.label, { flex: 1 }]}>In progress</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  seg: { flexDirection: "row", borderWidth: 1, borderColor: colors.text, borderRadius: 6, overflow: "hidden" },
  segBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingVertical: 11 },
  label: { color: colors.textDim, fontSize: 10.5, letterSpacing: 1.6, textTransform: "uppercase", fontFamily: fonts.mono },
  splitRow: {
    flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  splitKm: { fontFamily: fonts.mono, fontSize: 12.5, color: colors.text },
  splitVal: { fontFamily: fonts.serif, fontSize: 19, color: colors.text, fontVariant: ["tabular-nums"] },
});
