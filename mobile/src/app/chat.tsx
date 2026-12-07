import { router } from "expo-router";
import { useRef, useState } from "react";
import type { ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon } from "@/components/Icon";
import { Button, Row } from "@/components/ui";
import { askOrgan } from "@/lib/ai";
import { dayNutrients, morningBrief } from "@/lib/engine";
import { useStore } from "@/lib/store";
import { SYSTEM_META, colors } from "@/lib/theme";
import { SYSTEM_KEYS } from "@/lib/types";
import type { SystemKey, Systems } from "@/lib/types";

interface Msg {
  from: "me" | SystemKey;
  text: string;
}

const SUGGESTIONS = ["Why am I tired?", "How are you doing today?", "What should I eat next?", "What's hurting you most?"];

function offlineReply(organ: SystemKey, systems: Systems, action: string): string {
  const s = systems[organ];
  const worst = s.reasons.filter((r) => r.delta < 0)[0];
  const best = s.reasons.filter((r) => r.delta > 0)[0];
  const name = SYSTEM_META[organ].label.toLowerCase();
  let text = `I'm your ${name}, running at ${s.score}/100 today.`;
  if (worst) text += ` What's hurting me most: ${worst.text.toLowerCase()} (${worst.delta}).`;
  if (best) text += ` What's helping: ${best.text.toLowerCase()} (+${best.delta}).`;
  return `${text} One thing for me: ${action.toLowerCase()}.`;
}

export default function ChatScreen() {
  const { systems, today, state } = useStore();
  const [organ, setOrgan] = useState<SystemKey>("heart");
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
    };
    let reply: string;
    try {
      reply = await askOrgan(state.settings.serverUrl, organ, q, context);
    } catch {
      const action = morningBrief(today, systems).find((b) => b.key === organ)?.action ?? "a 10-minute walk and a glass of water";
      reply = offlineReply(organ, systems, action);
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
