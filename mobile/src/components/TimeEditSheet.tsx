import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Body, Button, Label, Row } from "@/components/ui";
import { fmtH } from "@/lib/coach";
import { colors, fonts } from "@/lib/theme";

const norm = (h: number) => ((h % 24) + 24) % 24;

/**
 * Bottom sheet to move a suggested item to the user's own time. The choice is saved per
 * slot, so tomorrow's plan and the AI both start from it.
 */
export function TimeEditSheet({
  open,
  title,
  suggested,
  current,
  onSave,
  onReset,
  onClose,
}: {
  open: boolean;
  title: string;
  suggested: number;
  current: number;
  onSave: (hour: number) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      {/* Remount per opening so the stepper starts from the current time. */}
      {open ? <Sheet key={`${title}-${current}`} {...{ title, suggested, current, onSave, onReset, onClose }} /> : null}
    </Modal>
  );
}

function Sheet({ title, suggested, current, onSave, onReset, onClose }: Omit<Parameters<typeof TimeEditSheet>[0], "open">) {
  const [h, setH] = useState(norm(current));
  const step = (d: number) => {
    Haptics.selectionAsync().catch(() => undefined);
    setH((x) => norm(x + d));
  };
  return (
    <View style={styles.sheet}>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Your time</Label>
        <Pressable hitSlop={12} onPress={onClose}>
          <Icon name="close" size={20} />
        </Pressable>
      </Row>
      <Text style={{ fontFamily: fonts.serif, fontSize: 26, color: colors.text }}>{title}</Text>
      <Row style={{ justifyContent: "space-between", alignItems: "center", paddingVertical: 10 }}>
        <Pressable onPress={() => step(-0.25)} onLongPress={() => step(-1)} style={styles.round} accessibilityLabel="15 minutes earlier">
          <Icon name="minus" size={20} />
        </Pressable>
        <Text style={{ fontFamily: fonts.serif, fontSize: 48, color: colors.text }}>{fmtH(h)}</Text>
        <Pressable onPress={() => step(0.25)} onLongPress={() => step(1)} style={styles.round} accessibilityLabel="15 minutes later">
          <Icon name="plus" size={20} />
        </Pressable>
      </Row>
      <Body dim style={{ fontSize: 12.5, textAlign: "center" }}>
        Tap for 15 min, hold for an hour. Suggested: {fmtH(suggested)}. The AI plans around your time from now on.
      </Body>
      <Button
        title="Save my time"
        onPress={() => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
          onSave(h);
        }}
      />
      <Button title="Use the suggestion" variant="ghost" onPress={onReset} />
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.25)" },
  sheet: { gap: 12, padding: 24, paddingBottom: 36, backgroundColor: colors.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  round: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
});
