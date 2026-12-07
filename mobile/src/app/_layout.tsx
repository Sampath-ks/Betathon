import { InstrumentSans_400Regular, InstrumentSans_500Medium, InstrumentSans_600SemiBold } from "@expo-google-fonts/instrument-sans";
import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif";
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from "@expo-google-fonts/jetbrains-mono";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ActivityProvider } from "@/lib/activity-store";
import { StoreProvider } from "@/lib/store";
// Defines the background location task; must load before any screen.
import "@/lib/track";
import { colors } from "@/lib/theme";

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
    InstrumentSans_400Regular,
    InstrumentSans_500Medium,
    InstrumentSans_600SemiBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });

  // Plain paper while fonts load, so nothing flashes in the wrong typeface.
  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <StoreProvider>
          <ActivityProvider>
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.bg },
              animation: "fade",
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="onboarding" />
            <Stack.Screen name="scan" options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
            <Stack.Screen name="checkin" options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
            <Stack.Screen name="focus" options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
            <Stack.Screen name="chat" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="me" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="plan" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="spin" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="mind" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="games" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="face" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="health" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="shop" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="story" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="activity" options={{ animation: "slide_from_right" }} />
            <Stack.Screen name="track" options={{ presentation: "fullScreenModal", animation: "slide_from_bottom", gestureEnabled: false }} />
            <Stack.Screen name="track-summary" options={{ animation: "slide_from_right", gestureEnabled: false }} />
          </Stack>
          </ActivityProvider>
        </StoreProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
