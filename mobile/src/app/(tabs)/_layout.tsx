import { Redirect, Tabs } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { useAutoTracking } from "@/lib/sensors";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

type IconName = "twin" | "day" | "move" | "food" | "future";

/** Thin 1.4px line icons drawn to match the hairlines used across the app. */
function TabIcon({ name, color }: { name: IconName; color: string }) {
  const s = { stroke: color, strokeWidth: 1.4, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      {name === "twin" ? (
        <>
          <Circle cx={12} cy={5} r={2.6} {...s} />
          <Path d="M7 21 L8.5 13 L6 9.5 Q12 7.5 18 9.5 L15.5 13 L17 21" {...s} />
        </>
      ) : null}
      {name === "day" ? (
        <>
          <Circle cx={12} cy={12} r={8.5} {...s} />
          <Path d="M12 7 V12 L15.5 14" {...s} />
        </>
      ) : null}
      {name === "move" ? (
        <>
          <Path d="M3 6.5 L9 4 L15 6.5 L21 4 V17.5 L15 20 L9 17.5 L3 20 Z" {...s} />
          <Line x1={9} y1={4} x2={9} y2={17.5} {...s} />
          <Line x1={15} y1={6.5} x2={15} y2={20} {...s} />
        </>
      ) : null}
      {name === "food" ? (
        <>
          <Path d="M4 12 H20 A8 8 0 0 1 4 12 Z" {...s} />
          <Line x1={9} y1={4} x2={9} y2={9} {...s} />
          <Line x1={12.5} y1={3} x2={12.5} y2={9} {...s} />
        </>
      ) : null}
      {name === "future" ? (
        <>
          <Path d="M3 18 Q8 17 11 12 T21 5" {...s} />
          <Path d="M16 5 H21 V10" {...s} />
        </>
      ) : null}
    </Svg>
  );
}

export default function TabLayout() {
  const { loaded, state } = useStore();
  useAutoTracking();

  if (!loaded) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }
  if (!state.profile) return <Redirect href="/onboarding" />;

  const icon = (name: IconName) => ({ color }: { color: unknown }) => <TabIcon name={name} color={String(color)} />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        animation: "fade",
        sceneStyle: { backgroundColor: colors.bg },
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border, borderTopWidth: 1, height: 66, paddingTop: 8, elevation: 0 },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarLabelStyle: { fontSize: 10, fontFamily: fonts.mono, letterSpacing: 1, textTransform: "uppercase" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Body", tabBarIcon: icon("twin") }} />
      <Tabs.Screen name="day" options={{ title: "Day", tabBarIcon: icon("day") }} />
      <Tabs.Screen name="move" options={{ title: "Move", tabBarIcon: icon("move") }} />
      <Tabs.Screen name="food" options={{ title: "Food", tabBarIcon: icon("food") }} />
      <Tabs.Screen name="future" options={{ title: "Future", tabBarIcon: icon("future") }} />
    </Tabs>
  );
}
