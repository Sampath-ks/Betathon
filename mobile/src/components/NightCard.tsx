import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import type { IconKey } from "@/components/Icon";
import { Body, Label, Row } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { colors, fonts } from "@/lib/theme";
import type { DayLog, NightSession } from "@/lib/types";

const VERDICT: Record<NightSession["verdict"], { icon: IconKey; color: string; text: string }> = {
  urgent: { icon: "siren", color: colors.accent, text: "Urgent — not counted against you" },
  wasting: { icon: "phone", color: colors.bad, text: "Scrolling instead of sleeping" },
  awake: { icon: "sun", color: colors.warn, text: "Screen on 30+ min: awake" },
  brief: { icon: "clock", color: colors.textDim, text: "Quick check" },
};

const t = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Last night from the phone's usage log, plus today's screen time per app. */
export function NightCard({ day }: { day: DayLog }) {
  const { states, request } = usePermissions();
  const n = day.night;
  const usage = states.usage;

  if (usage !== "granted") {
    return (
      <View style={{ gap: 8 }}>
        <Label>Sleep & screen time</Label>
        <Row gap={12} style={{ alignItems: "flex-start" }}>
          <Icon name="night" size={18} color={colors.textDim} />
          <View style={{ flex: 1, gap: 6 }}>
            <Body dim style={{ fontSize: 13.5 }}>
              {usage === "unavailable"
                ? "Automatic sleep and screen time need the BodyVerse app build. For now sleep is estimated from when you open the app."
                : "Allow usage access and your phone tells the agent when you slept and which apps kept you up. No screenshots."}
            </Body>
            {usage !== "unavailable" ? (
              <Pressable onPress={() => request("usage")} hitSlop={8} style={styles.action}>
                <Text style={styles.actionText}>Allow usage access →</Text>
              </Pressable>
            ) : null}
          </View>
        </Row>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <Label>Last night · read from your phone</Label>
      {n ? (
        <>
          <Row style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
            <Text style={{ fontFamily: fonts.serif, fontSize: 40, color: colors.text, lineHeight: 44 }}>
              {(n.asleepMin / 60).toFixed(1)}
              <Text style={{ fontFamily: fonts.sans, fontSize: 15, color: colors.textDim }}> h asleep</Text>
            </Text>
            <Text style={{ fontFamily: fonts.mono, fontSize: 12, color: colors.textDim, marginBottom: 6 }}>
              {t(n.asleep)} → {t(n.woke)}
            </Text>
          </Row>
          {n.wastedMin > 0 ? (
            <Text style={{ fontFamily: fonts.sans, fontSize: 13.5, color: colors.bad }}>{n.wastedMin} min of sleep time went to scrolling and video.</Text>
          ) : (
            <Text style={{ fontFamily: fonts.sans, fontSize: 13.5, color: colors.good }}>No time lost to scrolling.</Text>
          )}
          {n.sessions.map((s) => {
            const v = VERDICT[s.verdict];
            return (
              <Row key={s.start} gap={12} style={styles.row}>
                <View style={[styles.badge, { borderColor: v.color }]}>
                  <Icon name={v.icon} size={15} color={v.color} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <Text style={{ fontFamily: fonts.sans, fontSize: 14.5, color: colors.text }}>{v.text}</Text>
                    <Text style={{ fontFamily: fonts.mono, fontSize: 11.5, color: colors.textDim }}>
                      {t(s.start)} · {s.minutes}m
                    </Text>
                  </Row>
                  {s.apps.length ? (
                    <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>
                      {s.apps.slice(0, 3).map((a) => `${a.label} ${a.minutes}m`).join(" · ")}
                    </Text>
                  ) : null}
                </View>
              </Row>
            );
          })}
        </>
      ) : (
        <Body dim style={{ fontSize: 13.5 }}>No clear sleep block yet. It appears after your first night with access on.</Body>
      )}

      {day.apps.length ? (
        <View style={{ gap: 6, marginTop: 6 }}>
          <Label>Screen today · {Math.floor(day.screenMin / 60)}h {day.screenMin % 60}m</Label>
          {day.apps.slice(0, 5).map((a) => {
            const waste = a.category === "social" || a.category === "video" || a.category === "games";
            return (
              <Row key={a.name} style={{ justifyContent: "space-between" }}>
                <Text style={{ fontFamily: fonts.sans, fontSize: 14, color: waste ? colors.bad : colors.text }}>{a.name}</Text>
                <Text style={{ fontFamily: fonts.mono, fontSize: 12, color: colors.textDim }}>{a.minutes}m</Text>
              </Row>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "flex-start", paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  badge: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  action: { alignSelf: "flex-start", borderBottomWidth: 1, borderColor: colors.text, paddingBottom: 1 },
  actionText: { fontFamily: fonts.sansMedium, fontSize: 13.5, color: colors.text },
});
