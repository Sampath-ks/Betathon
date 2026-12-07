import { router } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { PixelTwin } from "@/components/PixelTwin";
import { Body, Button, Card, H1, H2, Label, Row, Screen, Stat } from "@/components/ui";
import { pingServer } from "@/lib/ai";
import { useStore } from "@/lib/store";
import { colors, mono, scoreColor } from "@/lib/theme";
import type { Settings } from "@/lib/types";

const SOURCES: { key: keyof Settings["sources"]; label: string; detail: string }[] = [
  { key: "steps", label: "🚶 Step counter", detail: "Phone motion sensor. Stays on the device." },
  { key: "location", label: "📍 Places", detail: "GPS coordinates are sent to OpenStreetMap only to look up the place type (gym, café…)." },
  { key: "sleep", label: "😴 Sleep inference", detail: "Uses when the app was last and first opened. Stays on the device." },
  { key: "camera", label: "📷 Body scan", detail: "Processed on-device by MediaPipe. Photos are never uploaded." },
  { key: "ai", label: "🤖 AI analysis", detail: "Food photos and screen-time screenshots go to your BodyVerse server, which asks Claude." },
];

export default function MeScreen() {
  const store = useStore();
  const { state } = store;
  const p = state.profile!;
  const [url, setUrl] = useState(state.settings.serverUrl);
  const [testing, setTesting] = useState(false);
  const scans = state.scans;
  const latest = scans[scans.length - 1];

  const test = async () => {
    setTesting(true);
    store.setSettings({ serverUrl: url.trim() });
    const ok = await pingServer(url.trim());
    setTesting(false);
    Alert.alert(ok ? "✅ Connected" : "❌ Not reachable", ok ? "AI features are live." : "Start the server on your laptop and use its LAN IP (same Wi-Fi).");
  };

  return (
    <Screen>
      <Label>Profile</Label>
      <H1>{p.name}</H1>
      <Card>
        <Row>
          <Stat label="Age" value={`${p.age}`} />
          <Stat label="Height" value={`${p.heightCm}cm`} />
          <Stat label="Weight" value={`${p.weightKg}kg`} />
        </Row>
        <Button title="Edit profile" small variant="ghost" onPress={() => router.push("/onboarding")} />
      </Card>

      <H2>Body scans</H2>
      {latest ? (
        <Card>
          <Row>
            <Stat label="Posture" value={`${latest.metrics.postureScore}`} color={scoreColor(latest.metrics.postureScore)} />
            <Stat label="Waist/height" value={latest.metrics.waistHeightRatio.toFixed(2)} />
            <Stat label="Symmetry" value={`${latest.metrics.symmetry}`} />
          </Row>
          <Body dim style={{ fontSize: 12 }}>Last scan {new Date(latest.date).toDateString()} · {latest.metrics.bodyShape}</Body>
          {scans.length > 1 ? (
            <>
              <Label>Evolution</Label>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
                {scans.map((s, i) => (
                  <View key={s.date} style={{ alignItems: "center", gap: 4 }}>
                    <PixelTwin sprite={s.sprite} height={110} aura={colors.accent} bobMs={1600 + i * 100} />
                    <Text style={{ color: colors.textDim, fontSize: 10, fontFamily: mono }}>{new Date(s.date).toLocaleDateString()}</Text>
                    <Text style={{ color: scoreColor(s.metrics.postureScore), fontSize: 11, fontWeight: "800" }}>{s.metrics.postureScore}</Text>
                  </View>
                ))}
              </ScrollView>
              <Body style={{ color: colors.accent2 }}>
                Posture {latest.metrics.postureScore - scans[0].metrics.postureScore >= 0 ? "+" : ""}
                {latest.metrics.postureScore - scans[0].metrics.postureScore} since your first scan
              </Body>
            </>
          ) : null}
          <Button title="📷 Scan again (weekly)" small onPress={() => router.push("/scan")} />
        </Card>
      ) : (
        <Card>
          <Body dim>No scan yet. A 20-second scan creates your personal pixel twin and posture report.</Body>
          <Button title="📷 Scan my body" onPress={() => router.push("/scan")} />
        </Card>
      )}

      <H2>Check-ins & stories</H2>
      <Row>
        <Button title="🫀 Morning scan" variant="soft" style={{ flex: 1 }} onPress={() => router.push("/checkin")} />
        <Button title="📖 Weekly story" variant="soft" style={{ flex: 1 }} onPress={() => router.push("/story")} />
      </Row>
      <Row>
        <Button title="💬 Talk to body" variant="soft" style={{ flex: 1 }} onPress={() => router.push("/chat")} />
        <Button title="🎯 Focus" variant="soft" style={{ flex: 1 }} onPress={() => router.push("/focus")} />
      </Row>

      <H2>🔒 Privacy</H2>
      <Card>
        {SOURCES.map((s) => (
          <View key={s.key} style={{ gap: 2 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Body style={{ fontWeight: "700" }}>{s.label}</Body>
              <Switch
                value={state.settings.sources[s.key]}
                onValueChange={(v) => store.setSettings({ sources: { ...state.settings.sources, [s.key]: v } })}
                trackColor={{ true: colors.accent, false: colors.border }}
              />
            </Row>
            <Body dim style={{ fontSize: 12 }}>{s.detail}</Body>
          </View>
        ))}
        <Body dim style={{ fontSize: 11 }}>
          All data lives on this phone. BodyVerse offers wellness insights, not medical advice. See a doctor for health concerns.
        </Body>
      </Card>

      <H2>⚙️ AI server</H2>
      <Card>
        <Body dim style={{ fontSize: 12 }}>Run `npm start` in /server on your laptop. The phone must be on the same Wi-Fi.</Body>
        <TextInput
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          style={{ backgroundColor: colors.bgSoft, borderRadius: 12, color: colors.text, padding: 12, borderWidth: 1, borderColor: colors.border, fontFamily: mono }}
        />
        <Button title="Save & test connection" small loading={testing} onPress={test} />
      </Card>

      <H2>🎬 Demo</H2>
      <Card>
        <Body dim>Load a two-week story: a rough exam week, then a reset week. Great for presenting.</Body>
        <Button title={state.demo ? "Reload demo story" : "▶ Load demo story"} onPress={() => { store.loadDemo(); router.replace("/"); }} />
        {state.demo ? (
          <Button title="Exit demo, use my real data" variant="ghost" onPress={() => { store.exitDemo(); router.replace("/"); }} />
        ) : null}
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
      </Card>
    </Screen>
  );
}
