import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, cancelAnimation } from "react-native-reanimated";
import { Icon } from "@/components/Icon";
import { Bar, Body, Button, H1, H2, Label, Row, Screen } from "@/components/ui";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import type { DayLog, JournalEntry } from "@/lib/types";

const MOODS: { v: JournalEntry["mood"]; word: string }[] = [
  { v: 1, word: "Awful" },
  { v: 2, word: "Low" },
  { v: 3, word: "Okay" },
  { v: 4, word: "Good" },
  { v: 5, word: "Great" },
];
const TAGS = ["Work", "Study", "Family", "Friends", "Health", "Money", "Sleep", "Lonely", "Social media", "Exercise"];

/** 0..100, higher = more strain. Built only from signals the app already has. */
function stressLoad(today: DayLog, lastMood: number | null) {
  const parts: { label: string; pts: number }[] = [];
  const sleep = today.sleepHours ?? 7;
  if (sleep < 7) parts.push({ label: `Short sleep (${sleep.toFixed(1)} h)`, pts: Math.min(30, Math.round((7 - sleep) * 12)) });
  if ((today.lateScreenMin ?? 0) > 20) parts.push({ label: `Late-night screen (${today.lateScreenMin} min)`, pts: Math.min(15, Math.round((today.lateScreenMin ?? 0) / 6)) });
  if ((today.screenMin ?? 0) > 240) parts.push({ label: `Heavy screen time (${Math.round((today.screenMin ?? 0) / 60)} h)`, pts: Math.min(15, Math.round(((today.screenMin ?? 0) - 240) / 20)) });
  if (today.steps < 3000) parts.push({ label: "Barely moved today", pts: 10 });
  const mood = lastMood ?? (today.mood || null);
  if (mood != null && mood <= 2) parts.push({ label: "Low mood check-in", pts: mood === 1 ? 30 : 20 });
  const score = Math.min(100, parts.reduce((a, p) => a + p.pts, 0));
  return { score, parts };
}

// ---------------------------------------------------------------- breathing
const PHASES = ["Breathe in", "Hold", "Breathe out", "Hold"] as const;

function Breathing() {
  const [running, setRunning] = useState(false);
  const [minutes, setMinutes] = useState(2);
  const [phase, setPhase] = useState(0);
  const [left, setLeft] = useState(0);
  const scale = useSharedValue(0.55);
  const endsAt = useRef(0);

  useEffect(() => {
    if (!running) return;
    let i = 0;
    const step = () => {
      const p = i % 4;
      setPhase(p);
      if (p === 0) scale.value = withTiming(1, { duration: 4000, easing: Easing.inOut(Easing.quad) });
      if (p === 2) scale.value = withTiming(0.55, { duration: 4000, easing: Easing.inOut(Easing.quad) });
      Haptics.impactAsync(p % 2 === 0 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      i++;
    };
    step();
    const t = setInterval(() => {
      const remain = Math.max(0, Math.round((endsAt.current - Date.now()) / 1000));
      setLeft(remain);
      if (remain === 0) {
        setRunning(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      }
    }, 500);
    const b = setInterval(step, 4000);
    return () => {
      clearInterval(t);
      clearInterval(b);
      cancelAnimation(scale);
      scale.value = withTiming(0.55, { duration: 600 });
    };
  }, [running, scale]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const start = () => {
    endsAt.current = Date.now() + minutes * 60000;
    setLeft(minutes * 60);
    setRunning(true);
  };

  return (
    <View style={{ gap: 14 }}>
      <View style={{ height: 220, alignItems: "center", justifyContent: "center" }}>
        <Animated.View style={[styles.breath, style]} />
        <View style={{ position: "absolute", alignItems: "center", gap: 4 }}>
          <Text style={{ fontFamily: fonts.serif, fontSize: 26, color: colors.text }}>{running ? PHASES[phase] : "Box breathing"}</Text>
          <Text style={{ fontFamily: fonts.mono, fontSize: 12, color: colors.textDim }}>
            {running ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "4 in · 4 hold · 4 out · 4 hold"}
          </Text>
        </View>
      </View>
      {running ? (
        <Button title="Stop" variant="ghost" onPress={() => setRunning(false)} />
      ) : (
        <Row gap={8}>
          {[1, 2, 3].map((m) => (
            <Pressable key={m} onPress={() => setMinutes(m)} style={[styles.chip, minutes === m && styles.chipOn]}>
              <Text style={[styles.chipText, minutes === m && { color: colors.onAccent }]}>{m} min</Text>
            </Pressable>
          ))}
          <View style={{ flex: 1 }}>
            <Button title="Start" onPress={start} />
          </View>
        </Row>
      )}
      <Body dim style={{ fontSize: 13 }}>Slow breathing with a long exhale calms the nervous system. The phone taps on each change, so you can close your eyes.</Body>
    </View>
  );
}

// ---------------------------------------------------------------- grounding
const GROUND = [
  { n: 5, sense: "things you can see", icon: "eye" },
  { n: 4, sense: "things you can touch", icon: "focus" },
  { n: 3, sense: "things you can hear", icon: "pulse" },
  { n: 2, sense: "things you can smell", icon: "park" },
  { n: 1, sense: "thing you can taste", icon: "meal" },
] as const;

function Grounding() {
  const [step, setStep] = useState(-1);
  if (step < 0) {
    return (
      <View style={{ gap: 10 }}>
        <Body dim style={{ fontSize: 13 }}>For panic or racing thoughts: pull attention back into the room, one sense at a time.</Body>
        <Button title="Start 5-4-3-2-1" variant="ghost" onPress={() => setStep(0)} />
      </View>
    );
  }
  if (step >= GROUND.length) {
    return (
      <View style={{ gap: 10 }}>
        <Text style={{ fontFamily: fonts.serif, fontSize: 22, color: colors.text }}>You're here. You're okay.</Text>
        <Button title="Again" variant="ghost" onPress={() => setStep(0)} />
      </View>
    );
  }
  const g = GROUND[step];
  return (
    <Pressable onPress={() => { Haptics.selectionAsync().catch(() => undefined); setStep(step + 1); }} style={styles.ground}>
      <Icon name={g.icon} size={22} color={colors.accent} />
      <Text style={{ fontFamily: fonts.serif, fontSize: 48, color: colors.text }}>{g.n}</Text>
      <Text style={{ fontFamily: fonts.sansMedium, fontSize: 16, color: colors.text }}>Name {g.n} {g.sense}</Text>
      <Label>Say them out loud, then tap</Label>
    </Pressable>
  );
}

// ---------------------------------------------------------------- screen
export default function MindScreen() {
  const { state, today, addJournal, updateToday } = useStore();
  const journal = state.journal ?? [];
  const todayKey = today.date;
  const todays = journal.filter((j) => j.at.slice(0, 10) === todayKey);
  const lastMood = journal.length ? journal[journal.length - 1].mood : null;
  const load = useMemo(() => stressLoad(today, todays.length ? todays[todays.length - 1].mood : null), [today, todays]);

  const [mood, setMood] = useState<JournalEntry["mood"] | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [good, setGood] = useState(["", "", ""]);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);

  const week = journal.slice(-7);
  const save = () => {
    if (!mood) return;
    const g = good.map((x) => x.trim()).filter(Boolean);
    addJournal({ id: String(Date.now()), at: new Date().toISOString(), mood, tags, good: g.length ? g : undefined, note: note.trim() || undefined });
    // Feed it back into the day log so the twin's mind system reflects it.
    updateToday({ mood });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setSaved(true);
    setMood(null);
    setTags([]);
    setGood(["", "", ""]);
    setNote("");
  };

  const loadColor = load.score >= 60 ? colors.bad : load.score >= 30 ? colors.warn : colors.good;

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Mind</Label>
        <Pressable hitSlop={12} onPress={() => router.back()}>
          <Icon name="close" size={20} />
        </Pressable>
      </Row>
      <H1>How's your head today?</H1>

      {/* Strain meter */}
      <View style={{ gap: 8 }}>
        <Row style={{ justifyContent: "space-between", alignItems: "baseline" }}>
          <H2>Mental load</H2>
          <Text style={{ fontFamily: fonts.serif, fontSize: 30, color: loadColor }}>{load.score}</Text>
        </Row>
        <Bar value={load.score} color={loadColor} height={5} />
        {load.parts.length ? (
          load.parts.map((p) => (
            <Row key={p.label} style={{ justifyContent: "space-between" }}>
              <Body dim style={{ fontSize: 13 }}>{p.label}</Body>
              <Text style={{ fontFamily: fonts.mono, fontSize: 12, color: colors.textDim }}>+{p.pts}</Text>
            </Row>
          ))
        ) : (
          <Body dim style={{ fontSize: 13 }}>Nothing in today's data is weighing on you. Keep it that way.</Body>
        )}
      </View>

      {/* Check-in */}
      <View style={{ gap: 12, marginTop: 8 }}>
        <H2>Check in</H2>
        {saved && !mood ? <Body dim style={{ fontSize: 13 }}>Saved. Check in again whenever it changes.</Body> : null}
        <Row style={{ justifyContent: "space-between" }}>
          {MOODS.map((m) => (
            <Pressable key={m.v} onPress={() => setMood(m.v)} style={[styles.mood, mood === m.v && styles.chipOn]}>
              <Text style={{ fontFamily: fonts.serif, fontSize: 24, color: mood === m.v ? colors.onAccent : colors.text }}>{m.v}</Text>
              <Text style={{ fontFamily: fonts.sans, fontSize: 11, color: mood === m.v ? colors.onAccent : colors.textDim }}>{m.word}</Text>
            </Pressable>
          ))}
        </Row>
        {mood ? (
          <>
            <Label>What's behind it?</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {TAGS.map((t) => {
                const on = tags.includes(t);
                return (
                  <Pressable key={t} onPress={() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t])} style={[styles.chip, on && styles.chipOn]}>
                    <Text style={[styles.chipText, on && { color: colors.onAccent }]}>{t}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Label>Three good things today</Label>
            {good.map((g, i) => (
              <TextInput
                key={i}
                value={g}
                onChangeText={(v) => setGood(good.map((x, j) => (j === i ? v : x)))}
                placeholder={["Something that went well", "Someone you're glad about", "A small pleasure"][i]}
                placeholderTextColor={colors.textFaint}
                style={styles.input}
              />
            ))}
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Anything else on your mind (stays on this phone)"
              placeholderTextColor={colors.textFaint}
              multiline
              style={[styles.input, { minHeight: 70, textAlignVertical: "top" }]}
            />
            <Button title="Save check-in" onPress={save} />
          </>
        ) : null}
        {week.length ? (
          <Row gap={6} style={{ alignItems: "flex-end", height: 56 }}>
            {week.map((j) => (
              <View key={j.id} style={{ flex: 1, alignItems: "center", gap: 4 }}>
                <View style={{ width: "70%", height: 8 + j.mood * 8, borderRadius: 3, backgroundColor: j.mood <= 2 ? colors.bad : j.mood === 3 ? colors.warn : colors.good }} />
                <Text style={{ fontFamily: fonts.mono, fontSize: 9, color: colors.textDim }}>{new Date(j.at).toLocaleDateString(undefined, { weekday: "narrow" })}</Text>
              </View>
            ))}
          </Row>
        ) : null}
      </View>

      <View style={{ gap: 12, marginTop: 8 }}>
        <H2>Breathe</H2>
        <Breathing />
      </View>

      <View style={{ gap: 12, marginTop: 8 }}>
        <H2>Ground yourself</H2>
        <Grounding />
      </View>

      <View style={{ gap: 12, marginTop: 8 }}>
        <H2>Sharpen</H2>
        <Pressable onPress={() => router.push("/games")} style={styles.link}>
          <Icon name="games" size={18} />
          <Body style={{ flex: 1 }}>Brain games: memory, focus, speed</Body>
          <Icon name="chevron" size={16} color={colors.textDim} />
        </Pressable>
      </View>

      {/* Safety net, always visible, more prominent after low check-ins. */}
      <View style={[styles.help, lastMood != null && lastMood <= 2 && { borderColor: colors.accent }]}>
        <Row gap={10}>
          <Icon name="shield" size={18} color={colors.accent} />
          <Text style={{ fontFamily: fonts.sansMedium, fontSize: 15, color: colors.text, flex: 1 }}>If it's more than a bad day</Text>
        </Row>
        <Body dim style={{ fontSize: 13 }}>
          Feeling hopeless or unsafe is a reason to talk to a person, not an app. Tele-MANAS is free, confidential and open 24/7 in Indian languages.
        </Body>
        <Row gap={8}>
          <View style={{ flex: 1 }}>
            <Button title="Call 14416" onPress={() => Linking.openURL("tel:14416")} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Emergency 112" variant="ghost" onPress={() => Linking.openURL("tel:112")} />
          </View>
        </Row>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  breath: { width: 200, height: 200, borderRadius: 100, backgroundColor: colors.accent2 + "33", borderWidth: 1, borderColor: colors.accent2 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.text },
  mood: { width: 58, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: "center", gap: 2 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontFamily: fonts.sans, fontSize: 14, color: colors.text, backgroundColor: colors.bgSoft },
  ground: { alignItems: "center", gap: 6, paddingVertical: 24, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  link: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  help: { gap: 10, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.border, marginTop: 12 },
});
