import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon } from "@/components/Icon";
import { Bar, Body, Button, H1, H2, Label, ListRow, Row, Screen } from "@/components/ui";
import { analyzeFace, prepareImage } from "@/lib/ai";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import type { FaceConcernKey, FaceScan } from "@/lib/types";

const CONCERN: Record<FaceConcernKey, string> = {
  acne: "Breakouts", dark_circles: "Dark circles", puffiness: "Puffy eyes", redness: "Redness", pigmentation: "Uneven tone",
  dullness: "Dullness", oiliness: "Oiliness", dryness: "Dryness", fine_lines: "Fine lines",
};
const SEVERITY = ["", "Mild", "Moderate", "Marked"];

function Result({ f, onRescan }: { f: FaceScan; onRescan: () => void }) {
  const fatigueColor = f.fatigue >= 60 ? colors.bad : f.fatigue >= 35 ? colors.warn : colors.good;
  return (
    <>
      <Row gap={16} style={{ alignItems: "center" }}>
        {f.photoUri ? <Image source={{ uri: f.photoUri }} style={styles.thumb} /> : null}
        <View style={{ flex: 1, gap: 4 }}>
          <Label>Skin type</Label>
          <Text style={{ fontFamily: fonts.serif, fontSize: 32, color: colors.text, textTransform: "capitalize" }}>{f.skinType}</Text>
          <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: colors.textDim }}>HYDRATION {f.hydration.toUpperCase()}</Text>
        </View>
      </Row>
      <Body>{f.summary}</Body>

      <View style={{ gap: 8 }}>
        <Row style={{ justifyContent: "space-between", alignItems: "baseline" }}>
          <H2>Tiredness</H2>
          <Text style={{ fontFamily: fonts.serif, fontSize: 28, color: fatigueColor }}>{f.fatigue}</Text>
        </Row>
        <Bar value={f.fatigue} color={fatigueColor} height={5} />
        <Body dim style={{ fontSize: 13 }}>How tired your face looks. It tracks your sleep: watch it drop after a few early nights.</Body>
      </View>

      {f.concerns.length ? (
        <View style={{ gap: 4 }}>
          <H2>What the scan saw</H2>
          {f.concerns.map((c) => (
            <View key={c.key} style={styles.row}>
              <Row style={{ justifyContent: "space-between" }}>
                <Text style={{ fontFamily: fonts.sansMedium, fontSize: 15, color: colors.text }}>{CONCERN[c.key]}</Text>
                <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: c.severity >= 3 ? colors.bad : c.severity === 2 ? colors.warn : colors.textDim }}>
                  {SEVERITY[c.severity].toUpperCase()}
                </Text>
              </Row>
              <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.textDim }}>{c.note}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={{ gap: 4 }}>
        <H2>What to do</H2>
        {f.tips.map((t, i) => (
          <Row key={i} gap={12} style={[styles.row, { alignItems: "flex-start" }]}>
            <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: colors.accent, marginTop: 3 }}>{String(i + 1).padStart(2, "0")}</Text>
            <Body style={{ flex: 1, fontSize: 14 }}>{t}</Body>
          </Row>
        ))}
      </View>

      <ListRow icon="bag" title="Products for your skin" detail="Matched to this scan" onPress={() => router.push("/shop")} />
      <Button title="Scan again" variant="ghost" onPress={onRescan} />
      <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.textFaint }}>
        A wellness check from one photo, not a diagnosis. See a dermatologist for anything painful, spreading or changing.
      </Text>
    </>
  );
}

export default function FaceScreen() {
  const { state, addFace } = useStore();
  const [perm, requestPerm] = useCameraPermissions();
  const last = state.faces?.length ? state.faces[state.faces.length - 1] : null;
  const [mode, setMode] = useState<"result" | "camera" | "busy">(last ? "result" : "camera");
  const [error, setError] = useState("");
  const cam = useRef<CameraView>(null);

  const snap = async () => {
    try {
      const pic = await cam.current?.takePictureAsync({ quality: 0.8 });
      if (!pic) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      setMode("busy");
      setError("");
      const b64 = await prepareImage(pic.uri, 720);
      const r = await analyzeFace(state.settings.serverUrl, b64);
      addFace({ ...r, date: new Date().toISOString(), photoUri: pic.uri });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setMode("result");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/not reachable/i.test(msg) ? "The AI server isn't reachable. Connect the phone and try again." : msg);
      setMode("camera");
    }
  };

  if (mode === "camera") {
    if (!perm?.granted) {
      return (
        <Screen>
          <Label>Face scan</Label>
          <H1>Let the camera see your face</H1>
          <Body dim>One selfie in good light. It reads skin type, dark circles, puffiness and how tired you look. The photo stays on this phone.</Body>
          <Button title="Allow camera" onPress={requestPerm} />
          <Button title="Not now" variant="ghost" onPress={() => router.back()} />
        </Screen>
      );
    }
    return (
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="front" />
        <SafeAreaView style={{ flex: 1, justifyContent: "space-between" }}>
          <Row style={{ justifyContent: "space-between", padding: 20 }}>
            <Text style={styles.camLabel}>FACE SCAN</Text>
            <Pressable hitSlop={12} onPress={() => (last ? setMode("result") : router.back())}>
              <Icon name="close" size={22} color="#fff" />
            </Pressable>
          </Row>
          <View style={styles.oval} />
          <View style={{ alignItems: "center", gap: 14, paddingBottom: 30 }}>
            {error ? <Text style={styles.camError}>{error}</Text> : null}
            <Text style={styles.camHint}>Face the light, no glasses, fill the oval</Text>
            <Pressable onPress={snap} style={styles.shutter} accessibilityLabel="Take photo" />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Face scan{last ? ` · ${new Date(last.date).toLocaleDateString()}` : ""}</Label>
        <Pressable hitSlop={12} onPress={() => router.back()}>
          <Icon name="close" size={20} />
        </Pressable>
      </Row>
      {mode === "busy" || !last ? (
        <View style={{ paddingVertical: 80, alignItems: "center", gap: 10 }}>
          <Icon name="face" size={36} color={colors.textDim} />
          <Body dim>Reading your skin…</Body>
        </View>
      ) : (
        <Result f={last} onRescan={() => setMode("camera")} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 96, height: 120, borderRadius: 14 },
  row: { paddingVertical: 10, gap: 3, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  camLabel: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5, color: "#fff" },
  oval: { alignSelf: "center", width: 240, height: 320, borderRadius: 160, borderWidth: 2, borderColor: "rgba(255,255,255,0.8)" },
  camHint: { fontFamily: fonts.sans, fontSize: 14, color: "#fff" },
  camError: { fontFamily: fonts.sans, fontSize: 13, color: "#FFB4A8", textAlign: "center", paddingHorizontal: 30 },
  shutter: { width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: "#fff", backgroundColor: "rgba(255,255,255,0.25)" },
});
