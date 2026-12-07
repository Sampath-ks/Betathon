import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { Body, Button, Card, H1, H2, Label, Row, Screen, SourceBadge } from "@/components/ui";
import { BodyClock, QuestionCard, RippleChain } from "@/components/widgets";
import { prepareImage, readScreenTime } from "@/lib/ai";
import { buildTimeline, clock, habitReceipt, rippleChain } from "@/lib/engine";
import { detectPlace, mergeVisit } from "@/lib/sensors";
import { useStore } from "@/lib/store";
import { SYSTEM_META, colors, mono } from "@/lib/theme";

function Stepper({ label, value, unit, onChange, step }: { label: string; value: number; unit: string; onChange: (v: number) => void; step: number }) {
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <Body>{label}</Body>
      <Row>
        <Button title="−" small variant="soft" onPress={() => onChange(Math.max(0, +(value - step).toFixed(2)))} />
        <Text style={{ color: colors.text, fontFamily: mono, fontWeight: "800", minWidth: 70, textAlign: "center" }}>
          {value}{unit}
        </Text>
        <Button title="+" small variant="soft" onPress={() => onChange(+(value + step).toFixed(2))} />
      </Row>
    </Row>
  );
}

export default function DayScreen() {
  const store = useStore();
  const { today, systems, state } = store;
  const [locating, setLocating] = useState(false);
  const [reading, setReading] = useState(false);
  if (!systems) return null;
  const timeline = buildTimeline(today);
  const ripple = rippleChain(today);
  const receipt = habitReceipt(today, systems).filter((l) => l.total !== 0);

  const locate = async () => {
    setLocating(true);
    try {
      const place = await detectPlace(state.home);
      if (!place) return Alert.alert("Location off", "Allow location to let the agent recognise places.");
      store.updateToday((d) => ({ places: mergeVisit(d.places, place) }));
      Alert.alert("📍 Detected", `${place.name} (${place.kind})`);
    } catch (e) {
      Alert.alert("Couldn't get location", String(e));
    } finally {
      setLocating(false);
    }
  };

  const setHomeHere = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== "granted") return;
    const pos = await Location.getCurrentPositionAsync({});
    store.setHome({ lat: pos.coords.latitude, lon: pos.coords.longitude });
    Alert.alert("🏠 Home saved", "Your agent will now recognise when you're home.");
  };

  const importScreenTime = async () => {
    const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (pick.canceled) return;
    setReading(true);
    try {
      const b64 = await prepareImage(pick.assets[0].uri, 1024);
      const r = await readScreenTime(state.settings.serverUrl, b64);
      store.updateToday({
        screenMin: Math.round(r.totalMinutes),
        lateScreenMin: Math.round(r.lateNightMinutes),
        apps: r.apps.sort((a, b) => b.minutes - a.minutes),
      });
      Alert.alert("📱 Screen time read", `${Math.round(r.totalMinutes / 60 * 10) / 10}h total · top app ${r.apps[0]?.name ?? "n/a"}`);
    } catch (e) {
      Alert.alert("AI server unreachable", "Use the steppers below, or start the server (see Me → Settings).");
    } finally {
      setReading(false);
    }
  };

  return (
    <Screen>
      <Label>Your day, written by your agent</Label>
      <H1>Today</H1>

      {state.questions.map((q) => (
        <QuestionCard key={q.id} q={q} onYes={() => store.answerQuestion(q, true)} onNo={() => store.answerQuestion(q, false)} />
      ))}

      <Card>
        <Label>🤖 Agent timeline</Label>
        {timeline.length === 0 ? <Body dim>Nothing yet. Walk around, snap a meal, or tap "Where am I?". The agent fills the rest.</Body> : null}
        {timeline.map((t, i) => (
          <Row key={t.id + i} gap={10} style={{ alignItems: "flex-start" }}>
            <Text style={{ color: colors.textFaint, fontFamily: mono, fontSize: 11, width: 52, marginTop: 3 }}>{clock(t.hour)}</Text>
            <Text style={{ fontSize: 18 }}>{t.icon}</Text>
            <View style={{ flex: 1, gap: 3 }}>
              <Body style={{ fontWeight: "700" }}>{t.title}</Body>
              <Body dim style={{ fontSize: 12 }}>{t.detail}</Body>
              <SourceBadge source={t.source} />
            </View>
          </Row>
        ))}
        <Row>
          <Button title="📍 Where am I?" small variant="soft" loading={locating} onPress={locate} style={{ flex: 1 }} />
          <Button title="🏠 This is home" small variant="ghost" onPress={setHomeHere} style={{ flex: 1 }} />
        </Row>
      </Card>

      <Card>
        <Label>🌊 Ripple view: how today connects</Label>
        <RippleChain nodes={ripple.nodes} tone={ripple.tone} />
        <Body dim style={{ fontSize: 12 }}>
          {ripple.tone === "bad" ? "One habit set off a chain reaction across your body." : "Good habits are compounding. Keep the chain going."}
        </Body>
      </Card>

      <Card>
        <Label>🕐 Body clock</Label>
        <BodyClock day={today} />
      </Card>

      <Card>
        <Label>🧾 Habit cost receipt</Label>
        {receipt.length === 0 ? <Body dim>Your receipt appears as the day fills in.</Body> : null}
        {receipt.map((l) => (
          <View key={l.habit} style={{ gap: 2, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.border, borderStyle: "dashed" }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Body style={{ fontWeight: "700", flex: 1 }}>{l.label}</Body>
              <Text style={{ color: l.total >= 0 ? colors.good : colors.bad, fontFamily: mono, fontWeight: "800" }}>
                {l.total > 0 ? "+" : ""}{l.total}
              </Text>
            </Row>
            <Text style={{ color: colors.textDim, fontSize: 11, fontFamily: mono }}>
              {l.bySystem.map((b) => `${SYSTEM_META[b.key].emoji}${b.delta > 0 ? "+" : ""}${b.delta}`).join("  ")}
            </Text>
          </View>
        ))}
      </Card>

      <Card>
        <Label>📱 Screen time</Label>
        <Body dim style={{ fontSize: 12 }}>
          Screenshot your Screen Time / Digital Wellbeing page. The AI reads it so you don't have to type.
        </Body>
        <Button title="📸 Import screenshot" small loading={reading} onPress={importScreenTime} />
        {today.apps.length ? (
          <Body dim style={{ fontSize: 12 }}>{today.apps.slice(0, 4).map((a) => `${a.name} ${a.minutes}m`).join(" · ")}</Body>
        ) : null}
        <Stepper label="Total" value={today.screenMin} unit="m" step={30} onChange={(v) => store.updateToday({ screenMin: v })} />
        <Stepper label="After 11pm" value={today.lateScreenMin} unit="m" step={15} onChange={(v) => store.updateToday({ lateScreenMin: v })} />
      </Card>

      <Card>
        <Label>😴 Sleep</Label>
        <Body dim style={{ fontSize: 12 }}>Usually inferred from when your phone went quiet. Adjust if needed.</Body>
        <Stepper
          label="Hours slept" value={today.sleepHours} unit="h" step={0.5}
          onChange={(v) => store.updateToday((d) => ({ sleepHours: v, sleepSource: "asked", wakeTime: d.wakeTime || 7, bedtime: (d.wakeTime || 7) - v + 24 }))}
        />
        <Stepper label="Workout" value={today.workoutMin} unit="m" step={10} onChange={(v) => store.updateToday({ workoutMin: v })} />
      </Card>

      <H2>Focus</H2>
      <Button title="🎯 Start a 25-min focus session" variant="soft" onPress={() => router.push("/focus")} />
    </Screen>
  );
}
