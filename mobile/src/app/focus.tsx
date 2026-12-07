import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Body, Button, H1, Label, Ring, Row, Screen } from "@/components/ui";
import { useStore } from "@/lib/store";
import { colors, mono } from "@/lib/theme";

const LENGTH = 25 * 60;

export default function FocusScreen() {
  const { updateToday } = useStore();
  const [running, setRunning] = useState(false);
  const [left, setLeft] = useState(LENGTH);
  const [distractions, setDistractions] = useState(0);
  const [saved, setSaved] = useState(false);
  const endsAt = useRef(0);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const remain = Math.max(0, Math.round((endsAt.current - Date.now()) / 1000));
      setLeft(remain);
      if (remain === 0) {
        setRunning(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      }
    }, 500);
    // Leaving the app during a focus block counts as a distraction.
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") setDistractions((d) => d + 1);
    });
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [running]);

  const start = () => {
    endsAt.current = Date.now() + left * 1000;
    setRunning(true);
  };

  const save = () => {
    const minutes = Math.round((LENGTH - left) / 60);
    if (minutes > 0) updateToday((d) => ({ focusMin: d.focusMin + minutes, distractions: d.distractions + distractions }));
    setSaved(true);
    router.back();
  };

  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  const done = left === 0;

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Deep focus</Label>
        <Pressable hitSlop={12} onPress={() => (running || left < LENGTH) && !saved ? save() : router.back()}>
          <Icon name="close" size={22} />
        </Pressable>
      </Row>
      <H1>{done ? "Focus block complete" : "One thing. 25 minutes."}</H1>
      <Body dim>Leave the app and it counts as a distraction. Your Mind score feeds on these sessions.</Body>
      <View style={{ alignItems: "center", marginVertical: 24 }}>
        <Ring value={LENGTH - left} max={LENGTH} size={240} stroke={14} color={done ? colors.good : colors.accent}>
          <Text style={{ color: colors.text, fontSize: 56, fontWeight: "900", fontFamily: mono }}>{mm}:{ss}</Text>
          <Text style={{ color: distractions ? colors.warn : colors.textDim }}>{distractions} distractions</Text>
        </Ring>
      </View>
      {!done ? (
        <Button title={running ? "Pause" : left < LENGTH ? "Resume" : "Start focus"} onPress={() => (running ? setRunning(false) : start())} />
      ) : null}
      {left < LENGTH ? <Button title="Finish & save" variant={done ? "primary" : "ghost"} onPress={save} /> : null}
    </Screen>
  );
}
