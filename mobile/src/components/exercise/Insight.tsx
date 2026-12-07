/** The AI coach's notes: after one exercise, and after a whole tracking session. */
import { ActivityIndicator, Text, View } from "react-native";
import { Body, Card, Label, Pill, Row } from "@/components/ui";
import type { ActivityInsight, ExerciseInsight } from "@/lib/exercise/types";
import { colors, fonts } from "@/lib/theme";

function Bullets({ items }: { items: string[] }) {
  return (
    <View style={{ gap: 6 }}>
      {items.map((l, i) => (
        <Row key={`${i}-${l}`} style={{ alignItems: "flex-start" }}>
          <Text style={{ color: colors.good, marginTop: 1 }}>✓</Text>
          <Body style={{ flex: 1 }}>{l}</Body>
        </Row>
      ))}
    </View>
  );
}

function SourceTag({ source }: { source: "ai" | "offline" }) {
  return <Pill text={source === "ai" ? "AI coach" : "Offline notes"} color={source === "ai" ? colors.accent : colors.textFaint} />;
}

export function Thinking({ text = "AI coach is looking at your reps…" }: { text?: string }) {
  return (
    <Row>
      <ActivityIndicator color={colors.accent} />
      <Body dim>{text}</Body>
    </Row>
  );
}

/** Notes on one exercise: what it did, the benefits, the muscles and a tip. */
export function ExerciseInsightView({ insight }: { insight: ExerciseInsight | undefined }) {
  if (!insight) return <Thinking />;
  return (
    <View style={{ gap: 10 }}>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <Text style={{ fontFamily: fonts.serif, fontSize: 22, color: colors.text, flex: 1 }}>{insight.headline}</Text>
        <SourceTag source={insight.source} />
      </Row>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {insight.muscles.map((m) => (
          <View key={m} style={{ backgroundColor: colors.cardHi, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text style={{ color: colors.text, fontSize: 12 }}>💪 {m}</Text>
          </View>
        ))}
      </View>
      <Bullets items={insight.benefits} />
      <View style={{ borderLeftWidth: 3, borderLeftColor: colors.accent2, paddingLeft: 10, gap: 2 }}>
        <Label>Impact on your body</Label>
        <Body>{insight.impact}</Body>
      </View>
      <Body dim style={{ fontSize: 13 }}>Tip: {insight.tip}</Body>
    </View>
  );
}

/** Notes on a whole session, with today and the week. */
export function ActivityInsightCard({ insight }: { insight: ActivityInsight | undefined }) {
  return (
    <Card style={{ borderColor: colors.accent, gap: 12 }}>
      <Label>What this workout did for you</Label>
      {!insight ? (
        <Thinking text="AI coach is writing your summary…" />
      ) : (
        <>
          <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <Text style={{ fontFamily: fonts.serif, fontSize: 26, color: colors.text, flex: 1, lineHeight: 30 }}>{insight.headline}</Text>
            <SourceTag source={insight.source} />
          </Row>
          <Body>{insight.summary}</Body>
          <Bullets items={insight.benefits} />
          <View style={{ gap: 8 }}>
            <View style={{ borderLeftWidth: 3, borderLeftColor: colors.accent2, paddingLeft: 10, gap: 2 }}>
              <Label>Today</Label>
              <Body>{insight.today}</Body>
            </View>
            <View style={{ borderLeftWidth: 3, borderLeftColor: colors.blue, paddingLeft: 10, gap: 2 }}>
              <Label>This week</Label>
              <Body>{insight.week}</Body>
            </View>
          </View>
          <Body dim style={{ fontSize: 13 }}>Next time: {insight.tip}</Body>
        </>
      )}
    </Card>
  );
}
