import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Body, Button, H1, H2, Label, ListRow, Row, Screen } from "@/components/ui";
import { prepareImage, readMedicalDoc } from "@/lib/ai";
import type { MedicalResult } from "@/lib/ai";
import { CONDITIONS } from "@/lib/health";
import { buildPlan } from "@/lib/plan";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import type { Condition, ConditionKey, HealthProfile } from "@/lib/types";

const EMPTY: HealthProfile = { conditions: [], labs: [], medications: [], allergies: [], restrictions: [], docs: [], updatedAt: "" };
const uniq = (a: string[]) => [...new Set(a.map((x) => x.trim()).filter(Boolean))];

/** Merges a newly read document into what we already know; newer lab values win. */
function merge(h: HealthProfile, r: MedicalResult, uri: string): HealthProfile {
  const conditions = [...h.conditions];
  for (const c of r.conditions) {
    if (!conditions.some((x) => x.key === c.key && (c.key !== "other" || x.label === c.label)))
      conditions.push({ key: c.key, label: c.label, evidence: c.evidence, source: "document" });
  }
  const labs = [...r.labs, ...h.labs.filter((l) => !r.labs.some((n) => n.name.toLowerCase() === l.name.toLowerCase()))];
  return {
    conditions,
    labs,
    medications: uniq([...h.medications, ...r.medications]),
    allergies: uniq([...h.allergies, ...r.allergies]),
    restrictions: uniq([...h.restrictions, ...r.restrictions]),
    docs: [...h.docs, { id: String(Date.now()), date: new Date().toISOString(), uri, summary: r.summary }],
    updatedAt: new Date().toISOString(),
  };
}

export default function HealthScreen() {
  const { state, setHealth, today, latestScan } = useStore();
  const health = state.health ?? EMPTY;
  const [busy, setBusy] = useState(false);
  const [lastRead, setLastRead] = useState<MedicalResult | null>(null);

  const plan = useMemo(
    () => (state.profile ? buildPlan(state.profile, latestScan?.metrics ?? null, today, latestScan?.date ?? null, new Date(), state.health) : null),
    [state.profile, latestScan, today, state.health],
  );

  const read = async (uri: string) => {
    setBusy(true);
    try {
      const b64 = await prepareImage(uri, 1400);
      const r = await readMedicalDoc(state.settings.serverUrl, b64);
      setHealth(merge(health, r, uri));
      setLastRead(r);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      Alert.alert("Couldn't read that", /not reachable/i.test(msg) ? "The AI server isn't reachable. Connect the phone, or tick your conditions below." : msg);
    } finally {
      setBusy(false);
    }
  };

  const pick = async (camera: boolean) => {
    if (camera) {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) return;
    }
    const r = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
    if (!r.canceled) read(r.assets[0].uri);
  };

  const toggle = (key: ConditionKey, label: string) => {
    const on = health.conditions.some((c) => c.key === key);
    const conditions: Condition[] = on ? health.conditions.filter((c) => c.key !== key) : [...health.conditions, { key, label, source: "manual" }];
    setHealth({ ...health, conditions, updatedAt: new Date().toISOString() });
    Haptics.selectionAsync().catch(() => undefined);
  };

  const clearAll = () =>
    Alert.alert("Remove all health records?", "Your plan goes back to the standard version.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => setHealth(null) },
    ]);

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Health records</Label>
        <Pressable hitSlop={12} onPress={() => router.back()}>
          <Icon name="close" size={20} />
        </Pressable>
      </Row>
      <H1>Your plan, fitted to your health</H1>
      <Body dim style={{ fontSize: 13.5 }}>
        Photograph a lab report, prescription or discharge summary. Diabetes, blood pressure, cholesterol, thyroid and more are read automatically, and your food, targets and exercises change to suit them.
      </Body>

      <Row gap={10}>
        <View style={{ flex: 1 }}>
          <Button title={busy ? "Reading…" : "Photograph report"} onPress={() => pick(true)} disabled={busy} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="From gallery" variant="ghost" onPress={() => pick(false)} disabled={busy} />
        </View>
      </Row>

      {lastRead ? (
        <View style={styles.read}>
          <Row gap={8}>
            <Icon name="check" size={16} color={colors.good} />
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: colors.text }}>Read just now</Text>
          </Row>
          <Body dim style={{ fontSize: 13 }}>{lastRead.summary}</Body>
        </View>
      ) : null}

      <View style={{ gap: 10 }}>
        <H2>Conditions</H2>
        <Body dim style={{ fontSize: 12.5 }}>Found in your documents, or tap to add or remove.</Body>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {CONDITIONS.map((c) => {
            const found = health.conditions.find((x) => x.key === c.key);
            return (
              <Pressable key={c.key} onPress={() => toggle(c.key, c.label)} style={[styles.chip, found && styles.chipOn]}>
                {found?.source === "document" ? <Icon name="file" size={12} color={colors.onAccent} /> : null}
                <Text style={[styles.chipText, found && { color: colors.onAccent }]}>{c.label}</Text>
              </Pressable>
            );
          })}
          {health.conditions
            .filter((c) => c.key === "other")
            .map((c) => (
              <View key={c.label} style={[styles.chip, styles.chipOn]}>
                <Text style={[styles.chipText, { color: colors.onAccent }]}>{c.label}</Text>
              </View>
            ))}
        </View>
      </View>

      {health.labs.length ? (
        <View style={{ gap: 2 }}>
          <H2>Lab values</H2>
          {health.labs.map((l) => (
            <Row key={l.name} style={[styles.row, { justifyContent: "space-between" }]}>
              <Body style={{ flex: 1, fontSize: 14 }}>{l.name}</Body>
              <Text style={{ fontFamily: fonts.mono, fontSize: 13, color: l.flag === "normal" ? colors.text : l.flag === "high" ? colors.bad : colors.warn }}>
                {l.value} {l.unit} {l.flag !== "normal" ? (l.flag === "high" ? "↑" : "↓") : ""}
              </Text>
            </Row>
          ))}
        </View>
      ) : null}

      {health.medications.length || health.allergies.length ? (
        <View style={{ gap: 6 }}>
          {health.medications.length ? (
            <>
              <Label>Medications</Label>
              <Body style={{ fontSize: 14 }}>{health.medications.join(", ")}</Body>
            </>
          ) : null}
          {health.allergies.length ? (
            <>
              <Label>Allergies</Label>
              <Body style={{ fontSize: 14, color: colors.bad }}>{health.allergies.join(", ")}</Body>
            </>
          ) : null}
        </View>
      ) : null}

      {plan?.changes?.length ? (
        <View style={{ gap: 2 }}>
          <H2>What changed in your plan</H2>
          {plan.changes.map((c, i) => (
            <View key={i} style={styles.row}>
              <Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1, color: colors.accent }}>{c.condition.toUpperCase()}</Text>
              <Body style={{ fontSize: 14 }}>{c.what}</Body>
            </View>
          ))}
          <ListRow icon="plan" title="See the full plan" onPress={() => router.push("/plan")} />
        </View>
      ) : null}

      {health.docs.length ? (
        <View style={{ gap: 6 }}>
          <Label>{health.docs.length} document{health.docs.length > 1 ? "s" : ""} read</Label>
          <Pressable onPress={clearAll} hitSlop={8}>
            <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.bad, textDecorationLine: "underline" }}>Remove all health records</Text>
          </Pressable>
        </View>
      ) : null}

      <Text style={{ fontFamily: fonts.sans, fontSize: 11, lineHeight: 15, color: colors.textFaint }}>
        Documents stay on this phone; only the photo is sent to read it. This adjusts food and exercise choices, it does not replace your doctor or change any medicine.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.text },
  row: { paddingVertical: 10, gap: 3, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  read: { gap: 6, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.good },
});
