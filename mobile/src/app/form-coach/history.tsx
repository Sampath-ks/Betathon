/** Past Form Coach workouts; each opens its saved summary (no new AI call). */
import { router } from "expo-router";
import { Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Body, Button, Card, H1, Label, Row, Screen } from "@/components/ui";
import { useFormCoachHistory } from "@/features/form-coach/store";
import { colors, fonts, mono, scoreColor } from "@/lib/theme";

export default function FormCoachHistory() {
  const list = useFormCoachHistory();
  return (
    <Screen>
      <Button title="← Back" small variant="ghost" style={{ alignSelf: "flex-start" }} onPress={() => (router.canGoBack() ? router.back() : router.replace("/move"))} />
      <Label>Form Coach</Label>
      <H1>Past workouts</H1>
      {list.length === 0 ? <Body dim>Nothing yet. Start a Form Coach set from the Activity tab.</Body> : null}
      {list.map((r) => {
        const s = r.stats;
        return (
          <Card key={r.id} onPress={() => router.push({ pathname: "/form-coach/summary", params: { id: r.id } })}>
            <Row gap={12}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: fonts.serif, fontSize: 20, color: colors.text }}>{s.exerciseName}</Text>
                <Text style={{ fontFamily: mono, fontSize: 11, color: colors.textDim }}>
                  {new Date(s.startedAt).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {" · "}
                  {s.kind === "hold" ? `${s.holdSec}s hold` : `${s.reps} reps, ${s.goodReps} good`}
                </Text>
                {r.summary ? <Body dim style={{ fontSize: 13 }}>{r.summary.headline}</Body> : null}
              </View>
              <Text style={{ fontFamily: fonts.serif, fontSize: 26, color: scoreColor(s.formScore) }}>{s.formScore}</Text>
              <Icon name="chevron" size={18} color={colors.textDim} />
            </Row>
          </Card>
        );
      })}
    </Screen>
  );
}
