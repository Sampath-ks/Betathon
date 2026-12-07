/**
 * The AI coach's review of a Form Coach workout, and the shimmer shown while it's being written.
 */
import { useEffect, useState } from "react";
import { Animated, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Body, Card, Label, Pill, Row } from "@/components/ui";
import { colors, fonts, mono } from "@/lib/theme";
import type { CoachSummary, SummarySource } from "../ai/summary";

export function CoachShimmer() {
  const a = useState(() => new Animated.Value(0.35))[0];
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(a, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [a]);
  const bar = (w: `${number}%`, h = 12) => <Animated.View style={{ width: w, height: h, borderRadius: 6, backgroundColor: colors.cardHi, opacity: a }} />;
  return (
    <Card style={{ gap: 12 }}>
      <Label>AI coach</Label>
      <Body dim>Coach is reviewing your workout…</Body>
      {bar("80%", 22)}
      {bar("100%")}
      {bar("92%")}
      <Row>
        {bar("30%", 26)}
        {bar("30%", 26)}
      </Row>
      {bar("100%", 60)}
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Label>{title}</Label>
      {children}
    </View>
  );
}

export function CoachSummaryCard({ summary, source, unit }: { summary: CoachSummary; source: SummarySource; unit: "reps" | "seconds" }) {
  const nw = summary.next_workout;
  return (
    <Card style={{ gap: 16 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>AI coach</Label>
        <Pill text={source === "ai" ? "Gemini" : "Offline coach"} color={source === "ai" ? colors.accent2 : colors.textDim} />
      </Row>
      <Text style={{ fontFamily: fonts.serif, fontSize: 28, lineHeight: 32, color: colors.text }}>{summary.headline}</Text>
      {summary.day_summary ? <Body>{summary.day_summary}</Body> : null}

      {summary.what_went_well.length ? (
        <Section title="What went well">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {summary.what_went_well.map((w, i) => (
              <View key={`${i}-${w}`} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: "rgba(95,122,92,0.14)" }}>
                <Icon name="check" size={13} color={colors.good} />
                <Text style={{ color: colors.text, fontSize: 13 }}>{w}</Text>
              </View>
            ))}
          </View>
        </Section>
      ) : null}

      {summary.what_to_improve.length ? (
        <Section title="What to improve">
          {summary.what_to_improve.map((m, i) => (
            <View key={`${i}-${m.issue}`} style={{ borderLeftWidth: 3, borderLeftColor: colors.warn, paddingLeft: 10, gap: 3 }}>
              <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>{m.issue}</Text>
              {m.why_it_matters ? <Body dim style={{ fontSize: 13 }}>{m.why_it_matters}</Body> : null}
              <Text style={{ color: colors.text, fontSize: 14 }}>
                <Text style={{ fontWeight: "700", color: colors.good }}>Fix: </Text>
                {m.fix}
              </Text>
            </View>
          ))}
        </Section>
      ) : null}

      {nw.exercise ? (
        <Section title="Next workout">
          <View style={{ backgroundColor: colors.bgSoft, borderRadius: 8, padding: 12, gap: 4 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>{nw.exercise}</Text>
              <Text style={{ fontFamily: mono, color: colors.text }}>
                {nw.sets ? `${nw.sets} × ` : ""}{nw.reps ? `${nw.reps} ${unit === "seconds" ? "s" : "reps"}` : ""}
              </Text>
            </Row>
            {nw.focus ? <Body dim style={{ fontSize: 13 }}>Focus: {nw.focus}</Body> : null}
          </View>
        </Section>
      ) : null}

      {summary.recovery_tip ? (
        <Row gap={8} style={{ alignItems: "flex-start" }}>
          <Icon name="sleep" size={16} color={colors.blue} />
          <Body style={{ flex: 1, fontSize: 14 }}>{summary.recovery_tip}</Body>
        </Row>
      ) : null}
      {summary.motivation ? <Text style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.accent }}>{summary.motivation}</Text> : null}
    </Card>
  );
}
