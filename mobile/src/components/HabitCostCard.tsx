import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Body, H2, Label, Row } from "@/components/ui";
import { habitCosts } from "@/lib/costs";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

const SEV_COLOR = ["", colors.warn, colors.accent, colors.bad];
const SEV_WORD = ["", "WORTH FIXING", "HURTING YOU", "HURTING YOU A LOT"];

/** Each off habit, what it's doing to the body, and the one change that fixes it. */
export function HabitCostCard() {
  const { today, history } = useStore();
  const { costs, basis } = useMemo(() => habitCosts(today, history), [today, history]);
  const [open, setOpen] = useState<string | null>(null);

  if (!costs.length) {
    return (
      <View style={{ gap: 6 }}>
        <H2>What your habits cost you</H2>
        <Body dim style={{ fontSize: 13.5 }}>Nothing is off right now: sleep, screen time, steps and food are all in a good range. Keep going.</Body>
      </View>
    );
  }

  return (
    <View style={{ gap: 6 }}>
      <H2>What your habits cost you</H2>
      <Label>{basis}</Label>
      <View>
        {costs.map((c) => {
          const isOpen = open === c.key;
          const effects = isOpen ? c.effects : c.effects.slice(0, 2);
          return (
            <Pressable key={c.key} onPress={() => setOpen(isOpen ? null : c.key)} style={styles.item}>
              <Row gap={12} style={{ alignItems: "flex-start" }}>
                <View style={[styles.icon, { borderColor: SEV_COLOR[c.severity] }]}>
                  <Icon name={c.icon} size={16} color={SEV_COLOR[c.severity]} />
                </View>
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={{ fontFamily: fonts.mono, fontSize: 9.5, letterSpacing: 1.1, color: SEV_COLOR[c.severity] }}>{SEV_WORD[c.severity]}</Text>
                  <Text style={{ fontFamily: fonts.serif, fontSize: 21, lineHeight: 25, color: colors.text }}>{c.habit}</Text>
                  {effects.map((e, i) => (
                    <Row key={i} gap={8} style={{ alignItems: "flex-start" }}>
                      <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.textDim, marginTop: 1 }}>–</Text>
                      <Text style={{ flex: 1, fontFamily: fonts.sans, fontSize: 13.5, lineHeight: 19, color: colors.textDim }}>{e}</Text>
                    </Row>
                  ))}
                  {isOpen ? (
                    <View style={styles.fix}>
                      <Text style={{ fontFamily: fonts.mono, fontSize: 9.5, letterSpacing: 1.1, color: colors.good }}>HOW TO FIX IT</Text>
                      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, lineHeight: 19, color: colors.text }}>{c.fix}</Text>
                    </View>
                  ) : (
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12.5, color: colors.accent }}>
                      {c.effects.length > 2 ? `${c.effects.length - 2} more and how to fix it` : "How to fix it"}
                    </Text>
                  )}
                </View>
              </Row>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  item: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  icon: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 2 },
  fix: { gap: 4, padding: 12, borderRadius: 10, backgroundColor: colors.good + "14", borderWidth: 1, borderColor: colors.good + "55" },
});
