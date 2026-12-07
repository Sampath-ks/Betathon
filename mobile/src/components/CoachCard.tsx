import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Label, Row } from "@/components/ui";
import { buildCoach, fmtH } from "@/lib/coach";
import { buildPlan } from "@/lib/plan";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

const KIND_COLOR = { eat: colors.warn, move: colors.good, sleep: colors.blue, mind: "#6E5A7E" } as const;

/** "Today, from now": the rest of the day planned around what you've already done. */
export function CoachCard() {
  const { state, today, systems, latestScan } = useStore();
  const [now, setNow] = useState(new Date());
  // Re-plan every 5 minutes so the list moves with the day.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 5 * 60000);
    return () => clearInterval(t);
  }, []);

  const coach = useMemo(() => {
    const profile = state.profile!;
    const plan = buildPlan(profile, latestScan?.metrics ?? null, today, latestScan?.date ?? null, now, state.health);
    return buildCoach(profile, today, systems, plan, now);
  }, [state.profile, state.health, latestScan, today, systems, now]);

  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 4 }}>
        <Label>{coach.greeting} · today, from now</Label>
        <Text style={{ fontFamily: fonts.serif, fontSize: 22, lineHeight: 27, color: colors.text }}>{coach.headline}</Text>
      </View>
      <View>
        {coach.items.slice(0, 6).map((it, i) => (
          <Row key={`${it.title}-${i}`} gap={12} style={styles.row}>
            <Text style={styles.time}>{fmtH(it.time)}</Text>
            <View style={[styles.dot, { borderColor: KIND_COLOR[it.kind] }]}>
              <Icon name={it.icon} size={14} color={KIND_COLOR[it.kind]} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 15, color: colors.text }}>{it.title}</Text>
              <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, lineHeight: 17, color: colors.textDim }}>{it.detail}</Text>
            </View>
          </Row>
        ))}
      </View>
      <Text style={{ fontFamily: fonts.sans, fontSize: 12, color: colors.textDim }}>{coach.sleep.note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "flex-start", paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  time: { fontFamily: fonts.mono, fontSize: 11, color: colors.textDim, width: 58, marginTop: 6 },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
