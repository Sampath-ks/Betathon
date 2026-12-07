import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { StyleProp, TextStyle, ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import { colors, fonts } from "@/lib/theme";
import type { Source } from "@/lib/types";
import { Icon } from "./Icon";
import type { IconKey } from "./Icon";

export function Screen({ children, scroll = true, padded = true }: { children: ReactNode; scroll?: boolean; padded?: boolean }) {
  const inner = <View style={[padded && { padding: 20, paddingBottom: 48 }, { gap: 16 }]}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={["top"]}>
      {scroll ? <ScrollView showsVerticalScrollIndicator={false}>{inner}</ScrollView> : inner}
    </SafeAreaView>
  );
}

/** A flat sheet of paper separated by a hairline — no drop shadows, no glass. */
export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const body = <View style={[styles.card, style]}>{children}</View>;
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

export function H1({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.h1, style]}>{children}</Text>;
}

export function H2({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.h2, style]}>{children}</Text>;
}

export function Label({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.label, style]}>{children}</Text>;
}

export function Body({ children, style, dim }: { children: ReactNode; style?: StyleProp<TextStyle>; dim?: boolean }) {
  return <Text style={[styles.body, dim && { color: colors.textDim }, style]}>{children}</Text>;
}

export function Row({ children, style, gap = 8 }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap }, style]}>{children}</View>;
}

/** A 1px rule, like the lines between entries in an atlas. */
export function Hairline({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, alignSelf: "stretch" }, style]} />;
}

/** A tappable row: icon, title, optional detail, chevron. The basic unit of every list. */
export function ListRow({ icon, title, detail, onPress, right }: { icon: IconKey; title: string; detail?: string; onPress?: () => void; right?: ReactNode }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => ({ paddingVertical: 14, opacity: pressed ? 0.6 : 1 })}>
      <Row gap={14}>
        <Icon name={icon} size={19} color={colors.textDim} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: fonts.sans, fontSize: 15.5, color: colors.text }}>{title}</Text>
          {detail ? <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>{detail}</Text> : null}
        </View>
        {right ?? (onPress ? <Icon name="chevron" size={18} color={colors.textFaint} /> : null)}
      </Row>
    </Pressable>
  );
}

/** Small secondary action: icon + word, no box. */
export function IconAction({ icon, title, onPress }: { icon: IconKey; title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => ({ alignItems: "center", gap: 6, flex: 1, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={20} />
      <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>{title}</Text>
    </Pressable>
  );
}

const BUTTON = {
  primary: { bg: colors.text, fg: colors.bg, border: colors.text },
  ghost: { bg: "transparent", fg: colors.text, border: colors.border },
  danger: { bg: colors.bad, fg: colors.onAccent, border: colors.bad },
  soft: { bg: colors.cardHi, fg: colors.text, border: colors.cardHi },
} as const;

export function Button({
  title, onPress, variant = "primary", loading, disabled, style, small,
}: {
  title: string;
  onPress: () => void;
  variant?: keyof typeof BUTTON;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const v = BUTTON[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        small && { paddingVertical: 9, paddingHorizontal: 14 },
        { backgroundColor: v.bg, borderColor: v.border, opacity: disabled ? 0.35 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <Text style={[styles.btnText, { color: v.fg }, small && { fontSize: 13 }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Pill({ text, color = colors.accent, style }: { text: string; color?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.pill, style]}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text style={[styles.pillText, { color: colors.textDim }]}>{text}</Text>
    </View>
  );
}

const SOURCE_META: Record<Source, { label: string; color: string }> = {
  measured: { label: "measured", color: colors.good },
  inferred: { label: "inferred", color: colors.warn },
  asked: { label: "you told me", color: colors.pink },
};

export function SourceBadge({ source }: { source: Source }) {
  const m = SOURCE_META[source];
  return <Pill text={m.label} color={m.color} />;
}

export function Bar({ value, max = 100, color = colors.accent, height = 4 }: { value: number; max?: number; color?: string; height?: number }) {
  const pct = Math.max(0, Math.min(1, max ? value / max : 0));
  return (
    <View style={{ height, backgroundColor: colors.border, borderRadius: height, overflow: "hidden" }}>
      <View style={{ width: `${pct * 100}%`, height, backgroundColor: color, borderRadius: height }} />
    </View>
  );
}

export function Ring({
  value, max, size = 64, stroke = 3, color = colors.accent, children,
}: {
  value: number;
  max: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, max ? value / max : 0));
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.border} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - pct)} strokeLinecap="round"
        />
      </Svg>
      {children}
    </View>
  );
}

export function Stat({ label, value, sub, color = colors.text }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.stat, { color }]}>{value}</Text>
      {sub ? <Text style={[styles.body, { color: colors.textDim, fontSize: 12 }]}>{sub}</Text> : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 18,
    gap: 12,
  },
  h1: { color: colors.text, fontSize: 34, lineHeight: 38, fontFamily: fonts.serif, letterSpacing: -0.3 },
  h2: { color: colors.text, fontSize: 22, lineHeight: 26, fontFamily: fonts.serif },
  label: { color: colors.textDim, fontSize: 10.5, letterSpacing: 1.6, textTransform: "uppercase", fontFamily: fonts.mono },
  body: { color: colors.text, fontSize: 14.5, lineHeight: 21, fontFamily: fonts.sans },
  stat: { fontSize: 26, fontFamily: fonts.serif },
  btn: { borderRadius: 4, borderWidth: 1, paddingVertical: 15, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  btnText: { fontFamily: fonts.sansMedium, fontSize: 15, letterSpacing: 0.2 },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  pillText: { fontSize: 10.5, fontFamily: fonts.mono, letterSpacing: 1, textTransform: "uppercase" },
});
