import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Body, Button, H1, H2, Label, ListRow, Row, Screen } from "@/components/ui";
import { buildPlan } from "@/lib/plan";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Label>{title}</Label>
      {children}
    </View>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontFamily: fonts.serif, fontSize: 28, color: colors.text }}>{value}</Text>
      <Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1, color: colors.textDim }}>{label.toUpperCase()}</Text>
    </View>
  );
}

/** The plan built from the latest body scan: diet, every nutrient, workout, and the clock. */
export default function PlanScreen() {
  const { state, latestScan, today } = useStore();
  const profile = state.profile!;
  const plan = useMemo(
    () => buildPlan(profile, latestScan?.metrics ?? null, today, latestScan?.date ?? null, new Date(), state.health),
    [profile, latestScan, today, state.health],
  );
  const [allNutrients, setAllNutrients] = useState(false);
  const shown = allNutrients ? plan.nutrients : plan.nutrients.slice(0, 5);

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Your plan{latestScan ? " · from your scan" : ""}</Label>
        <Pressable hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
          <Icon name="close" size={22} />
        </Pressable>
      </Row>
      <View style={{ gap: 6 }}>
        <H1>{plan.goalTitle}</H1>
        <Body dim>{plan.why}</Body>
      </View>

      {plan.shape ? (
        <Section title="Your body shape">
          <Row style={{ alignItems: "baseline", justifyContent: "space-between" }}>
            <Text style={{ fontFamily: fonts.serif, fontSize: 30, color: colors.text }}>{plan.shape.name}</Text>
            <Text style={{ fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1, color: colors.textDim }}>{plan.shape.somatotype.toUpperCase()}</Text>
          </Row>
          <Body dim style={{ fontSize: 13.5 }}>{plan.shape.meaning}</Body>
          <Body style={{ fontSize: 13.5 }}>Focus: {plan.shape.focus}</Body>
        </Section>
      ) : null}

      {plan.changes?.length ? (
        <Section title="Adjusted for your health">
          {plan.changes.map((c, i) => (
            <View key={i} style={styles.row}>
              <Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1, color: colors.accent }}>{c.condition.toUpperCase()}</Text>
              <Body style={{ fontSize: 14 }}>{c.what}</Body>
            </View>
          ))}
        </Section>
      ) : null}

      <View>
        <ListRow
          icon="shield"
          title={state.health?.conditions.length ? "Health records" : "Diabetes or other conditions?"}
          detail={state.health?.conditions.length ? state.health.conditions.map((c) => c.label).join(", ") : "Upload a report and the plan adapts to it"}
          onPress={() => router.push("/health")}
        />
        <ListRow icon="bag" title="Recommended for you" detail="Products matched to your scan and goals" onPress={() => router.push("/shop")} />
      </View>

      {/* The clock: what's left today and how long the whole thing takes */}
      <Section title="Time remaining">
        <Row gap={12}>
          <Tile value={`${plan.timeline.weeks} wk`} label="to goal" />
          <Tile value={`${plan.timeline.daysToNextScan} d`} label="next scan" />
          <Tile value={`${plan.today.hoursToBed} h`} label="until bed" />
        </Row>
        <Body dim style={{ fontSize: 13 }}>
          {plan.timeline.target}. Rescan on {plan.timeline.nextScan} to see the change.
        </Body>
        <Row gap={12}>
          <Tile value={plan.today.stepsLeft.toLocaleString()} label="steps left" />
          <Tile value={`${plan.today.proteinLeft} g`} label="protein left" />
          <Tile value={`${plan.today.caloriesLeft}`} label="kcal left" />
        </Row>
      </Section>

      <Section title="What to eat each day">
        {shown.map((n) => (
          <View key={n.key} style={styles.row}>
            <Row style={{ justifyContent: "space-between" }}>
              <Body style={{ fontFamily: fonts.sansMedium }}>{n.label}</Body>
              <Text style={{ fontFamily: fonts.mono, fontSize: 12.5, color: colors.text }}>{n.amount}</Text>
            </Row>
            {n.foods ? <Text style={styles.sub}>{n.foods}</Text> : null}
          </View>
        ))}
        <Pressable onPress={() => setAllNutrients((a) => !a)} hitSlop={8}>
          <Text style={styles.link}>{allNutrients ? "Show fewer" : `Show all ${plan.nutrients.length} nutrients`}</Text>
        </Pressable>
      </Section>

      <Section title="A day of meals">
        {plan.meals.map((m) => (
          <Row key={m.time} gap={14} style={[styles.row, { alignItems: "flex-start" }]}>
            <Text style={{ fontFamily: fonts.mono, fontSize: 12, color: colors.textDim, width: 44, marginTop: 2 }}>{m.time}</Text>
            <Body style={{ flex: 1 }}>{m.what}</Body>
          </Row>
        ))}
      </Section>

      <Section title={`Workout · ${plan.workout.days}`}>
        {plan.workout.blocks.map((e, i) => (
          <Row key={e.name} gap={14} style={[styles.row, { alignItems: "flex-start" }]}>
            <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: colors.accent, marginTop: 3 }}>{String(i + 1).padStart(2, "0")}</Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Row style={{ justifyContent: "space-between" }}>
                <Body style={{ fontFamily: fonts.sansMedium, flex: 1 }}>{e.name}</Body>
                <Text style={{ fontFamily: fonts.mono, fontSize: 12, color: colors.text }}>{e.dose}</Text>
              </Row>
              <Text style={styles.sub}>{e.why}</Text>
            </View>
          </Row>
        ))}
      </Section>

      {!latestScan ? (
        <View style={{ gap: 8 }}>
          <H2>Make it precise</H2>
          <Body dim>This plan uses your height and weight. A body scan measures your waist and posture and tailors it.</Body>
          <Button title="Scan my body" onPress={() => router.push("/scan")} />
        </View>
      ) : null}
      <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: colors.textFaint }}>Wellness guidance, not medical advice.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, gap: 3 },
  sub: { fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim },
  link: { fontFamily: fonts.sans, fontSize: 13, color: colors.textDim, textDecorationLine: "underline" },
});
