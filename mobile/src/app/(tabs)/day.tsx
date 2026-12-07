import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import type { IconKey } from "@/components/Icon";
import { Body, H1, H2, Hairline, Label, ListRow, Row, Screen } from "@/components/ui";
import { QuestionCard, RippleChain } from "@/components/widgets";
import { prepareImage, readScreenTime } from "@/lib/ai";
import { buildTimeline, clock, rippleChain } from "@/lib/engine";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

/** One habit you can nudge by hand when the agent guessed wrong. */
function LogRow({ icon, label, value, onMinus, onPlus }: { icon: IconKey; label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  const btn = (name: IconKey, onPress: () => void) => (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => ({ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
      <Icon name={name} size={16} />
    </Pressable>
  );
  return (
    <Row gap={14} style={{ paddingVertical: 10 }}>
      <Icon name={icon} size={19} color={colors.textDim} />
      <Text style={{ flex: 1, fontFamily: fonts.sans, fontSize: 15.5, color: colors.text }}>{label}</Text>
      {btn("minus", onMinus)}
      <Text style={{ width: 64, textAlign: "center", fontFamily: fonts.serif, fontSize: 22, color: colors.text }}>{value}</Text>
      {btn("plus", onPlus)}
    </Row>
  );
}

export default function DayScreen() {
  const store = useStore();
  const { today, systems, state } = store;
  const [reading, setReading] = useState(false);
  if (!systems) return null;
  const timeline = buildTimeline(today);
  const ripple = rippleChain(today);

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
    } catch {
      Alert.alert("Couldn't read the screenshot", "Set the screen time with − and + instead.");
    } finally {
      setReading(false);
    }
  };

  const setSleep = (v: number) =>
    store.updateToday((d) => ({ sleepHours: v, sleepSource: "asked", wakeTime: d.wakeTime || 7, bedtime: (d.wakeTime || 7) - v + 24 }));

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Label>Written by your agent</Label>
        <H1>Your day</H1>
      </View>

      {state.questions.map((q) => (
        <QuestionCard key={q.id} q={q} onYes={() => store.answerQuestion(q, true)} onNo={() => store.answerQuestion(q, false)} />
      ))}

      {/* Timeline */}
      {timeline.length === 0 ? (
        <Body dim>Nothing yet. Walk around or snap a meal, and your day fills itself in.</Body>
      ) : (
        <View>
          {timeline.map((t, i) => (
            <Row key={t.id + i} gap={14} style={{ alignItems: "flex-start", paddingVertical: 10 }}>
              <Text style={{ width: 50, fontFamily: fonts.mono, fontSize: 11, color: colors.textDim, marginTop: 3 }}>{clock(t.hour)}</Text>
              <Icon name={t.icon} size={17} color={colors.textDim} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: fonts.sans, fontSize: 15, color: colors.text }}>{t.title}</Text>
                <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>{t.detail}</Text>
              </View>
            </Row>
          ))}
        </View>
      )}

      {/* How today connects */}
      <H2 style={{ marginTop: 10 }}>How it connects</H2>
      <RippleChain nodes={ripple.nodes} tone={ripple.tone} />

      {/* Quick log */}
      <H2 style={{ marginTop: 10 }}>Adjust</H2>
      <View>
        <LogRow icon="sleep" label="Sleep" value={`${today.sleepHours}h`} onMinus={() => setSleep(Math.max(0, today.sleepHours - 0.5))} onPlus={() => setSleep(today.sleepHours + 0.5)} />
        <Hairline />
        <LogRow
          icon="phone" label="Screen" value={`${Math.round((today.screenMin / 60) * 10) / 10}h`}
          onMinus={() => store.updateToday({ screenMin: Math.max(0, today.screenMin - 30) })}
          onPlus={() => store.updateToday({ screenMin: today.screenMin + 30 })}
        />
        <Hairline />
        <LogRow
          icon="workout" label="Workout" value={`${today.workoutMin}m`}
          onMinus={() => store.updateToday({ workoutMin: Math.max(0, today.workoutMin - 10) })}
          onPlus={() => store.updateToday({ workoutMin: today.workoutMin + 10 })}
        />
      </View>
      <Pressable onPress={importScreenTime} disabled={reading} hitSlop={6}>
        <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.textDim, textDecorationLine: "underline" }}>
          {reading ? "Reading screenshot…" : "Or read screen time from a screenshot"}
        </Text>
      </Pressable>

      {/* Check-ins */}
      <View style={{ marginTop: 10 }}>
        <Hairline />
        <ListRow icon="pulse" title="Morning check-in" detail="Pulse from your fingertip and a reaction test" onPress={() => router.push("/checkin")} />
        <Hairline />
        <ListRow icon="timer" title="Focus session" detail="25 minutes, distractions counted" onPress={() => router.push("/focus")} />
        <Hairline />
      </View>
    </Screen>
  );
}
