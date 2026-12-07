import { router } from "expo-router";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { AnatomyReveal } from "@/components/AnatomyReveal";
import { CoachCard } from "@/components/CoachCard";
import { HabitCostCard } from "@/components/HabitCostCard";
import { Icon } from "@/components/Icon";
import type { IconKey } from "@/components/Icon";
import { Body, H1, H2, Label, ListRow, Row, Screen, Stat } from "@/components/ui";
import { QuestionCard, SystemList } from "@/components/widgets";
import { twinScore } from "@/lib/engine";
import { useHeroMetrics } from "@/lib/hero";
import { useMotion } from "@/lib/sensors";
import { useStore } from "@/lib/store";
import { colors, fonts, scoreColor, scoreLabel } from "@/lib/theme";
import type { DayLog } from "@/lib/types";

function IconButton({ name, onPress, label }: { name: IconKey; onPress: () => void; label: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={8}
      style={({ pressed }) => ({
        width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.border,
        alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1,
      })}
    >
      <Icon name={name} size={18} />
    </Pressable>
  );
}

/** The three scans, up front where they're easy to find. */
function ScanButtons({ faceDone, bodyDone, spinDone }: { faceDone: boolean; bodyDone: boolean; spinDone: boolean }) {
  const items: { icon: IconKey; title: string; sub: string; to: "/scan" | "/face" | "/spin" }[] = [
    { icon: "scan", title: "Body scan", sub: bodyDone ? "Shape · posture" : "2 photos", to: "/scan" },
    { icon: "face", title: "Face scan", sub: faceDone ? "Skin · tiredness" : "1 selfie", to: "/face" },
    { icon: "spin", title: "360° body", sub: spinDone ? "Turn & zoom" : "12 s video", to: "/spin" },
  ];
  return (
    <Row gap={10}>
      {items.map((it) => (
        <Pressable
          key={it.to}
          onPress={() => router.push(it.to)}
          style={({ pressed }) => ({
            flex: 1, alignItems: "center", gap: 6, paddingVertical: 16, borderRadius: 14, borderWidth: 1,
            borderColor: colors.border, backgroundColor: pressed ? colors.cardHi : colors.card,
          })}
        >
          <Icon name={it.icon} size={22} color={colors.accent} />
          <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: colors.text }}>{it.title}</Text>
          <Text style={{ fontFamily: fonts.mono, fontSize: 9.5, letterSpacing: 0.6, color: colors.textDim }}>{it.sub.toUpperCase()}</Text>
        </Pressable>
      ))}
    </Row>
  );
}

/**
 * The same anatomy plate as the hero. It grows in from the size it had at the end of
 * onboarding, so arriving here feels like turning a page rather than changing apps.
 */
function TwinFigure({ day }: { day: DayLog }) {
  const m = useHeroMetrics();
  const motion = useMotion(true);
  const grow = useSharedValue(m.smallW / m.twinW);
  useEffect(() => {
    grow.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [grow]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: grow.value }] }));
  const motionWord = { still: "Still", moving: "Moving", active: "Active" }[motion.level];

  return (
    <View style={{ alignItems: "center", gap: 12 }}>
      <Animated.View style={[{ transformOrigin: "top" }, style]}>
        <AnatomyReveal width={m.twinW} holdToReveal day={day} />
      </Animated.View>
      <Label style={{ textAlign: "center" }}>Hold the body to look inside</Label>
      <Row style={{ alignSelf: "stretch", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: 14 }}>
        <Stat label="Steps" value={day.steps.toLocaleString()} />
        <Stat label="Active min" value={String(day.activeMin ?? 0)} />
        <Stat label="Now" value={motionWord} color={motion.level === "still" ? colors.textDim : colors.good} />
      </Row>
    </View>
  );
}

export default function BodyScreen() {
  const store = useStore();
  const { state, today, systems } = store;
  const profile = state.profile!;
  if (!systems) return null;
  const score = twinScore(systems);

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <View style={{ gap: 4, flex: 1 }}>
          <Label>{new Date().toDateString()}</Label>
          <H1>{profile.name}</H1>
        </View>
        <Row gap={10}>
          <IconButton name="workout" label="Workout tracking" onPress={() => router.push("/activity")} />
          <IconButton name="chat" label="Talk to your body" onPress={() => router.push("/chat")} />
          <IconButton name="settings" label="Settings" onPress={() => router.push("/me")} />
        </Row>
      </Row>

      {state.demo ? (
        <Row style={{ justifyContent: "space-between" }}>
          <Body dim style={{ fontSize: 13, flex: 1 }}>Showing a sample week.</Body>
          <Pressable onPress={() => { store.exitDemo(); router.replace("/"); }} hitSlop={8}>
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.text, textDecorationLine: "underline" }}>Use my data</Text>
          </Pressable>
        </Row>
      ) : null}

      {state.questions.map((q) => (
        <QuestionCard key={q.id} q={q} onYes={() => store.answerQuestion(q, true)} onNo={() => store.answerQuestion(q, false)} />
      ))}

      <TwinFigure day={today} />

      <ScanButtons faceDone={!!state.faces?.length} bodyDone={!!store.latestScan} spinDone={!!state.spin} />

      <CoachCard />

      <HabitCostCard />

      <View>
        <ListRow icon="plan" title="Your plan" detail="What to eat, which workout, time left" onPress={() => router.push("/plan")} />
        <ListRow icon="shield" title="Health records" detail={state.health?.conditions.length ? state.health.conditions.map((c) => c.label).join(", ") : "Diabetes, BP, thyroid: upload a report"} onPress={() => router.push("/health")} />
        <ListRow icon="bag" title="Recommended for you" detail="Products matched to your scans" onPress={() => router.push("/shop")} />
        <ListRow icon="mind" title="Mind" detail="Mood check-in, breathing, grounding, journal" onPress={() => router.push("/mind")} />
        <ListRow icon="games" title="Brain games" detail="Train memory, focus and speed" onPress={() => router.push("/games")} />
      </View>

      <Row style={{ justifyContent: "space-between", alignItems: "flex-end", marginTop: 8 }}>
        <H2>Today</H2>
        <Row gap={8} style={{ alignItems: "baseline" }}>
          <Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.2, color: colors.textDim }}>{scoreLabel(score).toUpperCase()}</Text>
          <Text style={{ fontFamily: fonts.serif, fontSize: 30, color: scoreColor(score) }}>{score}</Text>
        </Row>
      </Row>
      <SystemList systems={systems} />
    </Screen>
  );
}
