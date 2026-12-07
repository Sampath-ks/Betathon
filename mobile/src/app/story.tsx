import { router } from "expo-router";
import { useMemo } from "react";
import { Pressable, Share, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { PixelTwin } from "@/components/PixelTwin";
import { Body, Button, Card, H1, Label, Row, Screen, Stat } from "@/components/ui";
import { computeSystems, dayNutrients, twinScore, weakest } from "@/lib/engine";
import { defaultSprite } from "@/lib/pixel";
import { useStore } from "@/lib/store";
import { SYSTEM_META, colors, mono, scoreColor } from "@/lib/theme";
import { SYSTEM_KEYS } from "@/lib/types";

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function StoryScreen() {
  const { history, state, latestScan } = useStore();
  const profile = state.profile!;
  const week = history.slice(-7);

  const data = useMemo(() => {
    const scored = week.map((d) => ({ d, s: computeSystems(d, profile, latestScan?.metrics.postureScore) }));
    const scores = scored.map((x) => twinScore(x.s));
    const prev = history.slice(-14, -7).map((d) => twinScore(computeSystems(d, profile)));
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
    const prevAvg = prev.length ? Math.round(prev.reduce((a, b) => a + b, 0) / prev.length) : avg;
    const best = scored[scores.indexOf(Math.max(...scores))];
    const worst = scored[scores.indexOf(Math.min(...scores))];
    const systemAvg = Object.fromEntries(
      SYSTEM_KEYS.map((k) => [k, Math.round(scored.reduce((a, x) => a + x.s[k].score, 0) / Math.max(1, scored.length))]),
    ) as Record<(typeof SYSTEM_KEYS)[number], number>;
    const steps = week.reduce((a, d) => a + d.steps, 0);
    const sleep = week.length ? week.reduce((a, d) => a + d.sleepHours, 0) / week.length : 0;
    const workouts = week.filter((d) => d.workoutMin > 0).length;
    const sugar = week.reduce((a, d) => a + dayNutrients(d).sugar, 0);
    const strongest = [...SYSTEM_KEYS].sort((a, b) => systemAvg[b] - systemAvg[a])[0];
    const weakestKey = best ? weakest(best.s, 1)[0] : "recovery";
    return { scores, avg, prevAvg, best, worst, systemAvg, steps, sleep, workouts, sugar, strongest, weakestKey };
  }, [week, history, profile, latestScan]);

  if (!week.length) {
    return (
      <Screen>
        <H1>Weekly story</H1>
        <Body dim>Live a few days with BodyVerse (or load the demo) and your first story appears here.</Body>
        <Button title="Back" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  const delta = data.avg - data.prevAvg;
  const narrative =
    `This week your twin averaged ${data.avg}/100${delta ? `, ${delta > 0 ? "up" : "down"} ${Math.abs(delta)} from last week` : ""}. ` +
    `You walked ${data.steps.toLocaleString()} steps, slept ${data.sleep.toFixed(1)}h a night and trained ${data.workouts}×. ` +
    `Your ${SYSTEM_META[data.strongest].label.toLowerCase()} was your strongest system; ` +
    `${data.best ? `${DAY[new Date(data.best.d.date).getDay()]} was your best day` : ""}` +
    `${data.worst && data.worst !== data.best ? ` and ${DAY[new Date(data.worst.d.date).getDay()]} your toughest` : ""}.`;

  const share = () =>
    Share.share({
      message: `My BodyVerse week\nTwin score ${data.avg}/100 (${delta >= 0 ? "+" : ""}${delta})\n${data.steps.toLocaleString()} steps · ${data.sleep.toFixed(1)}h sleep/night · ${data.workouts} workouts\nStrongest: ${SYSTEM_META[data.strongest].label}`,
    });

  const max = Math.max(...data.scores, 100);
  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Your week in body</Label>
        <Pressable hitSlop={12} onPress={() => router.back()}>
          <Icon name="close" size={22} />
        </Pressable>
      </Row>
      <H1>Weekly body story</H1>
      <Card style={{ alignItems: "center", backgroundColor: colors.bgSoft }}>
        <PixelTwin sprite={latestScan?.sprite ?? defaultSprite(profile.sex)} height={200} aura={scoreColor(data.avg)} />
        <Text style={{ color: scoreColor(data.avg), fontSize: 44, fontWeight: "900", fontFamily: mono }}>{data.avg}</Text>
        <Text style={{ color: delta >= 0 ? colors.good : colors.bad, fontWeight: "800" }}>
          {delta >= 0 ? "+" : "−"}{Math.abs(delta)} vs last week
        </Text>
      </Card>
      <Card>
        <Label>Daily twin score</Label>
        <Row style={{ alignItems: "flex-end", height: 120, gap: 6 }}>
          {data.scores.map((s, i) => (
            <View key={i} style={{ flex: 1, alignItems: "center", gap: 4 }}>
              <Text style={{ color: colors.textDim, fontSize: 10, fontFamily: mono }}>{s}</Text>
              <View style={{ width: "100%", height: (s / max) * 90, backgroundColor: scoreColor(s), borderRadius: 6 }} />
              <Text style={{ color: colors.textFaint, fontSize: 10 }}>{DAY[new Date(week[i].date).getDay()]}</Text>
            </View>
          ))}
        </Row>
      </Card>
      <Card>
        <Row>
          <Stat label="Steps" value={`${Math.round(data.steps / 1000)}k`} />
          <Stat label="Sleep" value={`${data.sleep.toFixed(1)}h`} sub="per night" />
          <Stat label="Workouts" value={`${data.workouts}`} />
        </Row>
        <Body>{narrative}</Body>
        <Body style={{ color: colors.accent2, fontWeight: "700" }}>
          Next week's focus: {SYSTEM_META[data.weakestKey].label}
        </Body>
      </Card>
      <Card>
        <Label>Systems this week</Label>
        {SYSTEM_KEYS.map((k) => (
          <Row key={k} style={{ justifyContent: "space-between" }}>
            <Row gap={10}>
              <Icon name={SYSTEM_META[k].icon} size={16} color={colors.textDim} />
              <Body>{SYSTEM_META[k].label}</Body>
            </Row>
            <Text style={{ color: scoreColor(data.systemAvg[k]), fontFamily: mono, fontWeight: "800" }}>{data.systemAvg[k]}</Text>
          </Row>
        ))}
      </Card>
      <Button title="Share my week" onPress={share} />
    </Screen>
  );
}
