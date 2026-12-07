/**
 * The Form Coach entry on the Activity tab: what it does, a small moving skeleton, today's
 * Form Coach stats, and Start.
 */
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Animated, Easing, Text, View } from "react-native";
import Svg, { Circle, Line } from "react-native-svg";
import { Body, Button, Card, Label, Row } from "@/components/ui";
import { colors, fonts, mono, scoreColor } from "@/lib/theme";
import { todayTotals, useFormCoachHistory } from "../store";

/** A stick figure doing squats. */
function SkeletonIcon({ size = 56 }: { size?: number }) {
  const t = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [t]);
  const body = t.interpolate({ inputRange: [0, 1], outputRange: [0, size * 0.16] });
  const legs = t.interpolate({ inputRange: [0, 1], outputRange: [1, 0.68] });
  const stroke = colors.accent;
  return (
    <View style={{ width: size, height: size, overflow: "hidden" }}>
      {/* Upper body sinks; the legs fold (squash) under it. */}
      <Animated.View style={{ position: "absolute", left: 0, top: 0, transform: [{ translateY: body }] }}>
        <Svg width={size} height={size * 0.55} viewBox="0 0 56 31">
          <Circle cx="28" cy="6" r="4.5" fill="none" stroke={stroke} strokeWidth="2.2" />
          <Line x1="28" y1="11" x2="28" y2="29" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <Line x1="28" y1="15" x2="44" y2="16" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <Line x1="28" y1="15" x2="12" y2="16" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <Circle cx="28" cy="29" r="2" fill={colors.good} />
        </Svg>
      </Animated.View>
      <Animated.View style={{ position: "absolute", left: 0, bottom: 0, height: size * 0.48, width: size, transform: [{ scaleY: legs }], transformOrigin: "bottom" }}>
        <Svg width={size} height={size * 0.48} viewBox="0 0 56 27">
          <Line x1="28" y1="0" x2="20" y2="13" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <Line x1="28" y1="0" x2="36" y2="13" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <Line x1="20" y1="13" x2="20" y2="26" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <Line x1="36" y1="13" x2="36" y2="26" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <Circle cx="20" cy="13" r="2" fill={colors.good} />
          <Circle cx="36" cy="13" r="2" fill={colors.good} />
        </Svg>
      </Animated.View>
    </View>
  );
}

export function FormCoachCard() {
  const history = useFormCoachHistory();
  const today = todayTotals(history);
  return (
    <Card style={{ gap: 12, borderColor: colors.accent }}>
      <Row gap={14}>
        <SkeletonIcon />
        <View style={{ flex: 1, gap: 2 }}>
          <Label>New · camera</Label>
          <Text style={{ fontFamily: fonts.serif, fontSize: 26, color: colors.text }}>Form Coach</Text>
          <Body dim style={{ fontSize: 13 }}>Your camera checks your form live. Just start moving: it recognises the exercise.</Body>
        </View>
      </Row>
      <Row style={{ justifyContent: "space-around" }}>
        {[
          { label: "Sessions today", value: String(today.sessions), color: colors.text },
          { label: "Reps today", value: String(today.reps), color: colors.text },
          { label: "Avg form", value: today.avgForm === null ? "–" : String(today.avgForm), color: today.avgForm === null ? colors.textDim : scoreColor(today.avgForm) },
        ].map((s) => (
          <View key={s.label} style={{ alignItems: "center" }}>
            <Text style={{ fontFamily: fonts.serif, fontSize: 24, color: s.color }}>{s.value}</Text>
            <Text style={{ fontFamily: mono, fontSize: 10, color: colors.textDim, textTransform: "uppercase" }}>{s.label}</Text>
          </View>
        ))}
      </Row>
      <Button title="Start Form Coach" onPress={() => router.push("/form-coach/live")} />
      {history.length ? (
        <Button title="Past Form Coach workouts" small variant="ghost" onPress={() => router.push("/form-coach/history")} />
      ) : null}
    </Card>
  );
}
