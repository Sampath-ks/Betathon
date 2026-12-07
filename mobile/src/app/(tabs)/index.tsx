import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { PixelTwin } from "@/components/PixelTwin";
import { Body, Button, Card, H1, H2, Label, Pill, Row, Screen, Stat } from "@/components/ui";
import { QuestionCard, SystemDetail, SystemGrid, systemsToScores } from "@/components/widgets";
import { dayStory } from "@/lib/ai";
import { bodyAge, morningBrief, twinMood, twinScore } from "@/lib/engine";
import { defaultSprite } from "@/lib/pixel";
import { useStore } from "@/lib/store";
import { SYSTEM_META, colors, mono, scoreColor, scoreLabel } from "@/lib/theme";
import type { SystemKey } from "@/lib/types";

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
      <Row style={{ justifyContent: "space-between" }}>
        <View>
          <Label>{new Date().toDateString()}</Label>
          <H1>Hi {profile.name} 👋</H1>
        </View>
        <Row gap={6}>
          {state.demo ? <Pill text="DEMO" color={colors.warn} /> : null}
          {streak > 1 ? <Pill text={`🔥 ${streak}d`} color={colors.warn} /> : null}
        </Row>
      </Row>

      {state.demo ? (
        <Card style={{ borderColor: colors.warn }}>
          <Body>🎬 You're looking at a made-up demo person (2 weeks of sample data). Nothing here is yours.</Body>
          <Button title="Use my real data" onPress={() => { store.exitDemo(); router.replace("/"); }} />
        </Card>
      ) : null}

      {state.questions.map((q) => (
        <QuestionCard key={q.id} q={q} onYes={() => store.answerQuestion(q, true)} onNo={() => store.answerQuestion(q, false)} />
      ))}

      <Card style={{ alignItems: "center", paddingVertical: 20, backgroundColor: colors.bgSoft }}>
        <Row style={{ alignSelf: "stretch", justifyContent: "space-between" }}>
          <Pill text={xray ? "X-RAY · inside" : "SKIN · outside"} color={xray ? colors.accent2 : colors.accent} />
          <Pressable onPress={() => setXray((x) => !x)} style={{ backgroundColor: colors.cardHi, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: colors.text, fontWeight: "700" }}>{xray ? "🧍 Skin view" : "🩻 X-ray view"}</Text>
          </Pressable>
        </Row>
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
        <Text style={{ color: colors.textDim, fontWeight: "700" }}>{xray ? "Tap an organ to see what's affecting it" : mood.caption}</Text>
        {!latestScan ? (
          <Button title="📷 Scan my body to personalise the twin" small variant="soft" onPress={() => router.push("/scan")} />
        ) : null}
      </Card>

      <Card>
        <Row>
          <Stat label="Twin score" value={`${score}`} sub={scoreLabel(score)} color={scoreColor(score)} />
          <Stat label="Body age" value={`${age}`} sub={`you are ${profile.age}`} color={age <= profile.age ? colors.good : colors.warn} />
          <Stat label="Steps" value={today.steps.toLocaleString()} sub="auto-counted" />
        </Row>
      </Card>

      <H2>Body systems</H2>
      <SystemGrid systems={systems} selected={selected} onPress={(k) => setSelected((s) => (s === k ? null : k))} />
      {selected ? <SystemDetail k={selected} systems={systems} /> : null}

      <Card>
        <Label>☀️ Morning brief: 3 moves for today</Label>
        {brief.map((b, i) => (
          <Row key={b.key} gap={10}>
            <Text style={{ color: colors.textDim, fontFamily: mono, fontWeight: "800" }}>{i + 1}</Text>
            <Text style={{ fontSize: 18 }}>{SYSTEM_META[b.key].emoji}</Text>
            <Body style={{ flex: 1 }}>{b.action}</Body>
          </Row>
        ))}
      </Card>

      <Row>
        <Button title="🫀 Morning scan" variant="soft" style={{ flex: 1 }} onPress={() => router.push("/checkin")} />
        <Button title="💬 Talk to body" variant="soft" style={{ flex: 1 }} onPress={() => router.push("/chat")} />
      </Row>

      <Card>
        <Label>📖 Today's body story</Label>
        {story ? (
          <>
            <Body>{story.story}</Body>
            <Body style={{ color: colors.accent2, fontWeight: "700" }}>→ {story.insight}</Body>
          </>
        ) : (
          <Body dim>Let your twin narrate how today shaped your body.</Body>
        )}
        <Button title={story ? "Rewrite story" : "Write my story"} small variant="ghost" loading={storyLoading} onPress={loadStory} />
      </Card>
    </Screen>
  );
}
