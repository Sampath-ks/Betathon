/**
 * The user's real body: the front frame of their 360° recording (or the scan photo).
 * For "future you" the same photo is reshaped by the projected waist change: a gentle
 * horizontal squeeze or stretch that is centred on the body, plus a tone wash. It's an
 * illustration of direction, not a prediction of exactly how they'll look.
 */
import { router } from "expo-router";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/Icon";
import { colors } from "@/lib/theme";

export function realBodyUri(spinFrames: string[] | undefined, scanPhoto: string | undefined): string | null {
  return spinFrames?.[0] ?? scanPhoto ?? null;
}

export function RealBody({
  uri,
  height,
  waistScale = 1,
  tone,
  glow = 0,
  onPress,
}: {
  uri: string;
  height: number;
  waistScale?: number;
  tone?: string;
  glow?: number;
  onPress?: () => void;
}) {
  const width = height * 0.62;
  const sx = Math.max(0.86, Math.min(1.16, waistScale));
  return (
    <Pressable onPress={onPress ?? (() => router.push("/spin"))} style={[styles.frame, { width, height, borderColor: tone ?? colors.border, shadowOpacity: glow * 0.35 }]}>
      <Image source={{ uri }} style={{ width, height, transform: [{ scaleX: sx }] }} resizeMode="cover" />
      {tone ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tone, opacity: 0.08 }]} /> : null}
      <View style={styles.badge}>
        <Icon name="spin" size={12} color="#fff" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: 18, overflow: "hidden", borderWidth: 1.5, backgroundColor: colors.cardHi, shadowColor: "#000", shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  badge: { position: "absolute", right: 8, bottom: 8, width: 24, height: 24, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
});
