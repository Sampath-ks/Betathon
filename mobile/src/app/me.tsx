import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Icon, type IconKey } from "@/components/Icon";
import { Body, Button, H1, Label, ListRow, Row, Screen } from "@/components/ui";
import { pingServer } from "@/lib/ai";
import { useStore } from "@/lib/store";
import { colors, fonts, scoreColor } from "@/lib/theme";
import type { Settings } from "@/lib/types";

const SOURCES: { key: keyof Settings["sources"]; icon: IconKey; label: string; detail: string }[] = [
  { key: "steps", icon: "steps", label: "Steps & motion", detail: "Phone sensors. Stays on this phone." },
  { key: "location", icon: "place", label: "Places", detail: "Only the place type (gym, café) is looked up." },
  { key: "sleep", icon: "sleep", label: "Sleep & apps", detail: "Screen on/off at night and which apps ran, from the phone log." },
  { key: "camera", icon: "camera", label: "Body scan", detail: "Processed on-device. Photos never leave." },
  { key: "ai", icon: "scan", label: "AI analysis", detail: "Food photos and screenshots go to your server." },
];

/** Settings: profile, scan, data sources. Everything rarely used sits under "Advanced". */
export default function MeScreen() {
  const store = useStore();
  const { state } = store;
  const p = state.profile!;
  const [url, setUrl] = useState(state.settings.serverUrl);
  const [testing, setTesting] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const latest = state.scans[state.scans.length - 1];

  const test = async () => {
    setTesting(true);
    store.setSettings({ serverUrl: url.trim() });
    const ok = await pingServer(url.trim());
    setTesting(false);
    Alert.alert(ok ? "Connected" : "Not reachable", ok ? "AI features are live." : "Start the server on your laptop and use its LAN IP (same Wi-Fi).");
  };

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Settings</Label>
        <Pressable hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
          <Icon name="close" size={22} />
        </Pressable>
      </Row>

      <View style={{ gap: 4 }}>
        <H1>{p.name}</H1>
        <Body dim>
          {p.age} yrs · {p.heightCm} cm · {p.weightKg} kg
        </Body>
      </View>

      <View>
        <ListRow icon="settings" title="Edit profile" onPress={() => router.push("/onboarding")} />
        <ListRow
          icon="camera"
          title={latest ? "Scan again" : "Scan my body"}
          detail={latest ? `Posture ${latest.metrics.postureScore} · ${new Date(latest.date).toDateString()}` : "20 seconds, on-device"}
          onPress={() => router.push("/scan")}
          right={latest ? <Text style={{ fontFamily: fonts.serif, fontSize: 22, color: scoreColor(latest.metrics.postureScore) }}>{latest.metrics.postureScore}</Text> : undefined}
        />
        <ListRow icon="spin" title="Body in 360°" onPress={() => router.push("/spin")} />
        <ListRow icon="plan" title="Your plan" onPress={() => router.push("/plan")} />
        <ListRow
          icon="workout"
          title="Activity"
          detail="Just move: exercises are recognised and the AI coach explains each one"
          onPress={() => router.push("/activity")}
        />
        <ListRow icon="clock" title="Weekly story" onPress={() => router.push("/story")} />
      </View>

      <View style={{ gap: 2 }}>
        <Label>What your twin can use</Label>
        {SOURCES.map((s) => (
          <Row key={s.key} gap={14} style={{ paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
            <Icon name={s.icon} size={18} color={colors.textDim} />
            <View style={{ flex: 1 }}>
              <Body>{s.label}</Body>
              <Text style={{ fontFamily: fonts.sans, fontSize: 12, color: colors.textDim }}>{s.detail}</Text>
            </View>
            <Switch
              value={state.settings.sources[s.key]}
              onValueChange={(v) => store.setSettings({ sources: { ...state.settings.sources, [s.key]: v } })}
              trackColor={{ true: colors.text, false: colors.border }}
              thumbColor={colors.card}
            />
          </Row>
        ))}
      </View>

      <Pressable onPress={() => setAdvanced((a) => !a)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Text style={{ fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1.2, color: colors.textDim }}>ADVANCED</Text>
        <View style={{ transform: [{ rotate: advanced ? "90deg" : "0deg" }] }}>
          <Icon name="chevron" size={14} color={colors.textDim} />
        </View>
      </Pressable>

      {advanced ? (
        <View style={{ gap: 18 }}>
          <View style={{ gap: 8 }}>
            <Body dim style={{ fontSize: 13 }}>AI server address (same Wi-Fi as this phone)</Body>
            <TextInput
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              style={{ borderBottomWidth: 1, borderBottomColor: colors.text, color: colors.text, paddingVertical: 6, fontFamily: fonts.mono, fontSize: 14 }}
            />
            <Button title="Save & test" small variant="ghost" loading={testing} onPress={test} />
          </View>

          <View style={{ gap: 8 }}>
            <Body dim style={{ fontSize: 13 }}>A two-week sample: a rough week, then a reset week.</Body>
            {state.demo ? (
              <Button title="Use my real data" variant="ghost" small onPress={() => { store.exitDemo(); router.replace("/"); }} />
            ) : (
              <Button title="Load sample week" variant="ghost" small onPress={() => { store.loadDemo(); router.replace("/"); }} />
            )}
          </View>

          <Button
            title="Reset everything"
            variant="danger"
            small
            onPress={() =>
              Alert.alert("Reset BodyVerse?", "This deletes your twin, scans and history from this phone.", [
                { text: "Cancel", style: "cancel" },
                { text: "Reset", style: "destructive", onPress: () => store.resetAll() },
              ])
            }
          />
        </View>
      ) : null}

      <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.textFaint, marginTop: 8 }}>
        All data lives on this phone. Wellness insights, not medical advice.
      </Text>
    </Screen>
  );
}
