import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import type { ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon } from "@/components/Icon";
import { Button, Row } from "@/components/ui";
import { askOrgan } from "@/lib/ai";
import { buildCoach, fmtH } from "@/lib/coach";
import type { Coach } from "@/lib/coach";
import { buildPlan } from "@/lib/plan";
import type { Plan } from "@/lib/plan";
import { dayNutrients, morningBrief } from "@/lib/engine";
import { useStore } from "@/lib/store";
import { SYSTEM_META, colors } from "@/lib/theme";
import { SYSTEM_KEYS } from "@/lib/types";
import type { DayLog, SystemKey, Systems } from "@/lib/types";

interface Msg {
  from: "me" | SystemKey;
  text: string;
}

const SUGGESTIONS = ["Why am I tired?", "How are you doing today?", "What should I eat next?", "What's hurting you most?"];

/**
 * Answers the question that was asked, from today's own numbers, when the AI server
 * can't be reached. Intent is matched by keywords; anything unmatched gets the organ's
 * status plus the next thing on the coach list.
 */
function offlineReply(organ: SystemKey, systems: Systems, action: string, q: string, ctx: { today: DayLog; coach: Coach; plan: Plan }): string {
  const { today, coach, plan } = ctx;
  const s = systems[organ];
  const worst = s.reasons.filter((r) => r.delta < 0)[0];
  const best = s.reasons.filter((r) => r.delta > 0)[0];
  const name = SYSTEM_META[organ].label.toLowerCase();
  const ql = q.toLowerCase();
  const has = (...w: string[]) => w.some((x) => ql.includes(x));
  const nextOf = (kind: string) => coach.items.find((i) => i.kind === kind);
  const sleep = today.sleepHours;
  const status = `I'm your ${name}, at ${s.score}/100 today.`;

  if (has("tired", "sleepy", "exhaust", "energy", "fatigue", "lazy")) {
    const bits: string[] = [];
    if (sleep && sleep < 7) bits.push(`you slept ${sleep.toFixed(1)} h, under the 7 h I need`);
    if ((today.lateScreenMin ?? 0) > 30) bits.push(`${today.lateScreenMin} min of screen after bedtime`);
    if (today.steps < 3000) bits.push(`only ${today.steps.toLocaleString()} steps so far, and sitting still drains me`);
    if (today.water < 6) bits.push(`${today.water} glasses of water`);
    const why = bits.length ? `Mostly: ${bits.join("; ")}.` : "Your numbers look fine, so it may be a post-meal dip or stress.";
    return `${status} ${why} Right now: a 10-minute walk outside and a glass of water beat caffeine. ${coach.sleep.note}`;
  }
  if (has("eat", "food", "hungry", "meal", "diet", "protein", "lunch", "dinner", "breakfast", "snack")) {
    const m = nextOf("eat");
    return `${status} You have about ${plan.today.caloriesLeft} kcal and ${plan.today.proteinLeft} g protein left for today. ${m ? `${m.title} at ${fmtH(m.time)}: ${m.detail}` : "You've covered today's food, so stick to water."}`;
  }
  if (has("sleep", "bed", "night", "insomnia", "wake")) {
    return `${status} ${sleep ? `Last night: ${sleep.toFixed(1)} h.` : ""} Tonight: caffeine stops at ${fmtH(coach.sleep.caffeineCutoff)}, screens off at ${fmtH(coach.sleep.screensOff)}, in bed by ${fmtH(coach.sleep.bedtime)}. ${coach.sleep.note}`;
  }
  if (has("exercise", "workout", "gym", "train", "walk", "steps", "move", "run")) {
    const m = nextOf("move");
    return `${status} ${plan.today.stepsLeft > 0 ? `${plan.today.stepsLeft.toLocaleString()} steps to go today.` : "Step goal done."} ${m ? `${m.title} at ${fmtH(m.time)}: ${m.detail}` : "Keep it light, it's close to bedtime: 10 minutes of stretching."} You have ${coach.awakeLeft.toFixed(1)} h awake left.`;
  }
  if (has("stress", "anxious", "anxiety", "sad", "depress", "lonely", "angry", "overwhelm", "mind", "mood")) {
    return `${status} I feel it too: stress shows up as a faster pulse and shallow breathing. Try 2 minutes of box breathing on the Mind screen (in 4, hold 4, out 4, hold 4). If it has been heavy for weeks, please talk to someone; in India you can call Tele-MANAS on 14416, free and 24/7.`;
  }
  if (has("hurt", "pain", "wrong", "worst", "problem", "bad")) {
    return `${status} ${worst ? `What's hurting me most: ${worst.text.toLowerCase()} (${worst.delta}).` : "Nothing is dragging me down much today."} One thing for me: ${action.toLowerCase()}.`;
  }
  // "How are you" and anything else.
  const nx = coach.items[0];
  return `${status}${worst ? ` Hurting: ${worst.text.toLowerCase()} (${worst.delta}).` : ""}${best ? ` Helping: ${best.text.toLowerCase()} (+${best.delta}).` : ""} ${nx ? `Next for you: ${nx.title.toLowerCase()} at ${fmtH(nx.time)}.` : `One thing for me: ${action.toLowerCase()}.`}`;
}

export default function ChatScreen() {
  const { systems, today, state, latestScan } = useStore();
  const params = useLocalSearchParams<{ organ?: string }>();
  const [organ, setOrgan] = useState<SystemKey>(
    SYSTEM_KEYS.includes(params.organ as SystemKey) ? (params.organ as SystemKey) : "heart",
  );
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([
    { from: "heart", text: "Hey, it's your heart. Pick any part of your body and ask it anything." },
  ]);
  const [loading, setLoading] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  if (!systems) return null;

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || loading) return;
    setInput("");
    setMsgs((m) => [...m, { from: "me", text: q }]);
    setLoading(true);
    const n = dayNutrients(today);
    const context = {
      scores: Object.fromEntries(SYSTEM_KEYS.map((k) => [k, systems[k].score])),
      myReasons: systems[organ].reasons.map((r) => `${r.text} (${r.delta > 0 ? "+" : ""}${r.delta})`),
      sleepHours: today.sleepHours, steps: today.steps, workoutMin: today.workoutMin,
      screenMin: today.screenMin, lateScreenMin: today.lateScreenMin, pulse: today.heartRate || undefined,
      calories: Math.round(n.calories), protein: Math.round(n.protein), sugar: Math.round(n.sugar), water: today.water,
      meals: today.meals.map((m) => m.name),
      userTimes: state.schedule,
    };
    let reply: string;
    try {
      reply = await askOrgan(state.settings.serverUrl, organ, q, context);
    } catch {
      const action = morningBrief(today, systems).find((b) => b.key === organ)?.action ?? "a 10-minute walk and a glass of water";
      const plan = buildPlan(state.profile!, latestScan?.metrics ?? null, today, latestScan?.date ?? null, new Date(), state.health);
      const coach = buildCoach(state.profile!, today, systems, plan);
      reply = offlineReply(organ, systems, action, q, { today, coach, plan });
    }
    setMsgs((m) => [...m, { from: organ, text: reply }]);
    setLoading(false);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Row style={{ padding: 16, justifyContent: "space-between" }}>
          <Text style={{ color: colors.text, fontSize: 22, fontWeight: "800" }}>Talk to your body</Text>
          <Button title="Done" small variant="ghost" onPress={() => router.back()} />
        </Row>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }} style={{ flexGrow: 0 }}>
          {SYSTEM_KEYS.map((k) => (
            <Pressable
              key={k}
              onPress={() => setOrgan(k)}
              style={{
                paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1,
                borderColor: organ === k ? SYSTEM_META[k].color : colors.border,
                backgroundColor: organ === k ? SYSTEM_META[k].color + "30" : colors.card,
              }}
            >
              <Row gap={6}>
                <Icon name={SYSTEM_META[k].icon} size={15} color={organ === k ? SYSTEM_META[k].color : colors.textDim} />
                <Text style={{ color: colors.text, fontWeight: "700" }}>{SYSTEM_META[k].label}</Text>
              </Row>
            </Pressable>
          ))}
        </ScrollView>
        <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 10 }}>
          {msgs.map((m, i) => {
            const mine = m.from === "me";
            return (
              <View
                key={i}
                style={{
                  alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "85%", padding: 12, borderRadius: 16,
                  backgroundColor: mine ? colors.accent : colors.card, borderWidth: mine ? 0 : 1, borderColor: colors.border,
                }}
              >
                {!mine ? (
                  <Text style={{ color: SYSTEM_META[m.from as SystemKey].color, fontWeight: "800", fontSize: 12, marginBottom: 4 }}>
                    {SYSTEM_META[m.from as SystemKey].label}
                  </Text>
                ) : null}
                <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>{m.text}</Text>
              </View>
            );
          })}
          {loading ? <Text style={{ color: colors.textDim }}>{SYSTEM_META[organ].label} is thinking…</Text> : null}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }} style={{ flexGrow: 0 }}>
          {SUGGESTIONS.map((s) => (
            <Pressable key={s} onPress={() => send(s)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.cardHi }}>
              <Text style={{ color: colors.textDim, fontSize: 13 }}>{s}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Row style={{ padding: 16 }}>
          <TextInput
            value={input}
            onChangeText={setInput}
            onSubmitEditing={() => send(input)}
            placeholder={`Ask your ${SYSTEM_META[organ].label.toLowerCase()}…`}
            placeholderTextColor={colors.textFaint}
            style={{ flex: 1, backgroundColor: colors.card, borderRadius: 14, color: colors.text, padding: 12, borderWidth: 1, borderColor: colors.border }}
          />
          <Button title="Send" small onPress={() => send(input)} loading={loading} />
        </Row>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
