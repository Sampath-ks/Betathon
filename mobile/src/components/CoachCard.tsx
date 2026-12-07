import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { TimeEditSheet } from "@/components/TimeEditSheet";
import { Label, Row } from "@/components/ui";
import { buildCoach, fmtH } from "@/lib/coach";
import type { CoachItem } from "@/lib/coach";
import { buildPlan } from "@/lib/plan";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

export const KIND_COLOR = { eat: colors.warn, move: colors.good, sleep: colors.blue, mind: "#6E5A7E" } as const;

/** "Today, from now": the rest of the day planned around what you've already done. Tap a time to change it. */
export function CoachCard() {
  const { state, today, systems, latestScan, setSlotTime } = useStore();
  const [now, setNow] = useState(new Date());
  const [editing, setEditing] = useState<CoachItem | null>(null);
  // Re-plan every 5 minutes so the list moves with the day.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 5 * 60000);
    return () => clearInterval(t);
  }, []);

  const { coach, suggested } = useMemo(() => {
    const profile = state.profile!;
    const plan = buildPlan(profile, latestScan?.metrics ?? null, today, latestScan?.date ?? null, now, state.health);
    const coach = buildCoach(profile, today, systems, plan, now, state.schedule ?? {});
    // The same plan without the user's times, to show what was suggested.
    const base = buildCoach(profile, today, systems, plan, now);
    const suggested = Object.fromEntries(base.items.filter((i) => i.slot).map((i) => [i.slot!, i.time]));
    return { coach, suggested };
  }, [state.profile, state.health, state.schedule, latestScan, today, systems, now]);

  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 4 }}>
        <Label>{coach.greeting} · today, from now</Label>
        <Text style={{ fontFamily: fonts.serif, fontSize: 22, lineHeight: 27, color: colors.text }}>{coach.headline}</Text>
      </View>
      <View>
        {coach.items.slice(0, 6).map((it, i) => (
          <Row key={`${it.title}-${i}`} gap={12} style={styles.row}>
            <Pressable
              disabled={!it.slot}
              onPress={() => setEditing(it)}
              hitSlop={8}
              style={styles.timeBtn}
              accessibilityLabel={`Change time for ${it.title}`}
            >
              <Text style={[styles.time, it.custom && { color: colors.accent }]}>{fmtH(it.time)}</Text>
              {it.slot ? <Text style={styles.edit}>{it.custom ? "YOURS" : "EDIT"}</Text> : null}
            </Pressable>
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
      <TimeEditSheet
        open={!!editing}
        title={editing?.title ?? ""}
        current={editing?.time ?? 12}
        suggested={(editing?.slot ? suggested[editing.slot] : undefined) ?? editing?.time ?? 12}
        onSave={(h) => {
          if (editing?.slot) setSlotTime(editing.slot, h);
          setEditing(null);
        }}
        onReset={() => {
          if (editing?.slot) setSlotTime(editing.slot, null);
          setEditing(null);
        }}
        onClose={() => setEditing(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "flex-start", paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  timeBtn: { width: 62, marginTop: 4, gap: 2 },
  time: { fontFamily: fonts.mono, fontSize: 11, color: colors.textDim },
  edit: { fontFamily: fonts.mono, fontSize: 8.5, letterSpacing: 1, color: colors.textFaint, textDecorationLine: "underline" },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
