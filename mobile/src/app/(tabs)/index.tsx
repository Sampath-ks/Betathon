import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { AnatomyReveal } from "@/components/AnatomyReveal";
import { PixelTwin } from "@/components/PixelTwin";
import { useHeroMetrics } from "@/lib/hero";
import { useMotion } from "@/lib/sensors";
import type { DayLog } from "@/lib/types";
import { Body, Button, Card, H1, H2, Label, Pill, Row, Screen, Stat } from "@/components/ui";
import { QuestionCard, SystemDetail, SystemGrid, systemsToScores } from "@/components/widgets";
import { dayStory } from "@/lib/ai";
import { bodyAge, morningBrief, twinMood, twinScore } from "@/lib/engine";
import { defaultSprite } from "@/lib/pixel";
import { useStore } from "@/lib/store";
import { SYSTEM_META, colors, fonts, mono, scoreColor, scoreLabel } from "@/lib/theme";
import type { SystemKey } from "@/lib/types";

/**
 * The same anatomy plate as the hero. It grows in from the size it had at the end of
 * onboarding, so arriving here feels like turning a page rather than changing apps.
 */
function TwinFigure({ day, steps, activeMin }: { day: DayLog; steps: number; activeMin: number }) {
  const m = useHeroMetrics();
  const motion = useMotion(true);
  const grow = useSharedValue(m.smallW / m.twinW);
  useEffect(() => {
    grow.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [grow]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: grow.value }] }));
  const motionWord = { still: "Still", moving: "Moving", active: "Active" }[motion.level];

  return (
    <View style={{ alignItems: "center", gap: 10 }}>
      <Animated.View style={[{ transformOrigin: "top" }, style]}>
        <AnatomyReveal width={m.twinW} holdToReveal day={day} />
      </Animated.View>
      <Label style={{ textAlign: "center" }}>Hold and drag on the body to see what today did to it</Label>
      <Row style={{ alignSelf: "stretch", justifyContent: "space-between", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: 12 }}>
        <Stat label="Steps" value={steps.toLocaleString()} sub="step counter" />
        <Stat label="Active min" value={String(activeMin)} sub="motion sensor" />
        <Stat label="Right now" value={motionWord} sub="accelerometer" color={motion.level === "still" ? colors.textDim : colors.good} />
      </Row>
    </View>
  );
}

export default function TwinScreen() {
  const store = useStore();
  const { state, today, systems, latestScan, history } = store;
  const profile = state.profile!;
  const [xray, setXray] = useState(false);
  const [selected, setSelected] = useState<SystemKey | null>(null);
  const [story, setStory] = useState<{ story: string; insight: string } | null>(null);
  const [storyLoading, setStoryLoading] = useState(false);

  const sprite = useMemo(() => latestScan?.sprite ?? defaultSprite(profile.sex), [latestScan, profile.sex]);
  if (!systems) return null;
  const mood = twinMood(today, systems);
  const score = twinScore(systems);
  const age = bodyAge(systems, profile.age);
  const brief = morningBrief(today, systems);
  const streak = (() => {
    let n = 0;
    for (let i = history.length - 1; i >= 0; i--) {
      const d = history[i];
      if (d.steps > 0 || d.meals.length || d.sleepHours > 0) n++;
      else break;
    }
    return n;
  })();

  const loadStory = async () => {
    setStoryLoading(true);
    try {
      setStory(await dayStory(state.settings.serverUrl, today, systems));
    } catch {
      const low = [...brief].map((b) => SYSTEM_META[b.key].label.toLowerCase());
      setStory({
        story: `Today your twin scored ${score}/100. Your ${low[0]} and ${low[1]} took the biggest hits, while the rest of your body held up. ${mood.caption}.`,
        insight: brief[0]?.action ?? "Keep going.",
      });
    } finally {
      setStoryLoading(false);
    }
  };

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <View style={{ gap: 4 }}>
          <Label>{new Date().toDateString()}</Label>
          <H1>{profile.name}</H1>
        </View>
        <View style={{ gap: 6, alignItems: "flex-end", paddingTop: 2 }}>
          {state.demo ? <Pill text="Sample week" color={colors.warn} /> : null}
          {streak > 1 ? <Pill text={`${streak} day streak`} color={colors.good} /> : null}
        </View>
      </Row>

      <TwinFigure day={today} activeMin={today.activeMin ?? 0} steps={today.steps} />

      {state.demo ? (
        <Card style={{ borderColor: colors.warn }}>
          <Body>You're looking at a sample person with two weeks of made-up data. Nothing here is yours.</Body>
          <Button title="Use my real data" onPress={() => { store.exitDemo(); router.replace("/"); }} />
        </Card>
      ) : null}

      {state.questions.map((q) => (
        <QuestionCard key={q.id} q={q} onYes={() => store.answerQuestion(q, true)} onNo={() => store.answerQuestion(q, false)} />
      ))}

      <Row style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <H2>Your pixel twin</H2>
        <Pressable onPress={() => setXray((x) => !x)} hitSlop={8} style={{ borderBottomWidth: 1, borderColor: colors.text }}>
          <Text style={{ color: colors.text, fontFamily: fonts.sansMedium, fontSize: 13 }}>{xray ? "Show skin" : "Show organs"}</Text>
        </Pressable>
      </Row>
      <Card style={{ alignItems: "center", paddingVertical: 20 }}>
        <Pill text={xray ? "Inside · organs" : "Outside · skin"} color={xray ? colors.accent2 : colors.accent} style={{ alignSelf: "flex-start" }} />
        <PixelTwin
          sprite={sprite}
          height={300}
          aura={mood.aura}
          bubble={mood.bubble}
          bobMs={mood.bobMs}
          slouch={mood.slouch}
          xray={xray}
          scores={systemsToScores(systems)}
          onOrganPress={setSelected}
          glow={score / 100}
        />
        <Body dim style={{ textAlign: "center" }}>{xray ? "Tap an organ to see what's affecting it" : mood.caption}</Body>
        {!latestScan ? (
          <Button title="Scan my body to personalise the twin" small variant="ghost" onPress={() => router.push("/scan")} />
        ) : null}
      </Card>

      <Row style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: 12 }}>
        <Stat label="Twin score" value={`${score}`} sub={scoreLabel(score)} color={scoreColor(score)} />
        <Stat label="Body age" value={`${age}`} sub={`you are ${profile.age}`} color={age <= profile.age ? colors.good : colors.warn} />
      </Row>

      <H2>Body systems</H2>
      <SystemGrid systems={systems} selected={selected} onPress={(k) => setSelected((s) => (s === k ? null : k))} />
      {selected ? <SystemDetail k={selected} systems={systems} /> : null}

      <Card>
        <Label>Morning brief · three moves for today</Label>
        {brief.map((b, i) => (
          <Row key={b.key} gap={12} style={{ alignItems: "flex-start" }}>
            <Text style={{ color: colors.accent, fontFamily: mono, fontSize: 11, marginTop: 4 }}>{String(i + 1).padStart(2, "0")}</Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: colors.textDim, fontFamily: mono, fontSize: 10, letterSpacing: 1.2 }}>{SYSTEM_META[b.key].label.toUpperCase()}</Text>
              <Body>{b.action}</Body>
            </View>
          </Row>
        ))}
      </Card>

      <Row>
        <Button title="Morning scan" variant="ghost" style={{ flex: 1 }} onPress={() => router.push("/checkin")} />
        <Button title="Talk to your body" variant="ghost" style={{ flex: 1 }} onPress={() => router.push("/chat")} />
      </Row>

      <Card>
        <Label>Today's body story</Label>
        {story ? (
          <>
            <Body>{story.story}</Body>
            <Body style={{ color: colors.accent, fontFamily: fonts.sansMedium }}>→ {story.insight}</Body>
          </>
        ) : (
          <Body dim>Let your twin narrate how today shaped your body.</Body>
        )}
        <Button title={story ? "Rewrite story" : "Write my story"} small variant="ghost" loading={storyLoading} onPress={loadStory} />
      </Card>
    </Screen>
  );
}
