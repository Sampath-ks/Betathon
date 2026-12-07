import { Redirect, Tabs } from "expo-router";
import { ActivityIndicator, Text, View } from "react-native";
import { useAutoTracking } from "@/lib/sensors";
import { useStore } from "@/lib/store";
import { colors } from "@/lib/theme";

function TabIcon({ emoji, focused }: { emoji: string; focused: boolean }) {
  return <Text style={{ fontSize: focused ? 22 : 19, opacity: focused ? 1 : 0.55 }}>{emoji}</Text>;
}

export default function TabLayout() {
  const { loaded, state } = useStore();
  useAutoTracking();

  if (!loaded) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (!state.profile) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.bgSoft, borderTopColor: colors.border, height: 64, paddingTop: 6 },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarLabelStyle: { fontSize: 11, fontWeight: "700" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Twin", tabBarIcon: ({ focused }) => <TabIcon emoji="🧍" focused={focused} /> }} />
      <Tabs.Screen name="day" options={{ title: "Day", tabBarIcon: ({ focused }) => <TabIcon emoji="📅" focused={focused} /> }} />
      <Tabs.Screen name="food" options={{ title: "Food", tabBarIcon: ({ focused }) => <TabIcon emoji="🍽" focused={focused} /> }} />
      <Tabs.Screen name="future" options={{ title: "Future", tabBarIcon: ({ focused }) => <TabIcon emoji="🔮" focused={focused} /> }} />
      <Tabs.Screen name="me" options={{ title: "Me", tabBarIcon: ({ focused }) => <TabIcon emoji="👤" focused={focused} /> }} />
    </Tabs>
  );
}
