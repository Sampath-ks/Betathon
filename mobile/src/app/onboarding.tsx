import { router } from "expo-router";
import { Pedometer } from "expo-sensors";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Animated, { Easing, FadeIn, FadeInDown, interpolate, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { AnatomyReveal } from "@/components/AnatomyReveal";
import { Icon } from "@/components/Icon";
import { Body, Button, H1, Hairline, Label, Row } from "@/components/ui";
import { isDemoProfile } from "@/lib/demo";
import { useHeroMetrics } from "@/lib/hero";
import { PERM_ACTION, usePermissions } from "@/lib/permissions";
import type { PermKey, PermState } from "@/lib/permissions";
import { useMotion } from "@/lib/sensors";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import type { Profile, Sex } from "@/lib/types";

function Field({ label, value, onChange, numeric, placeholder }: { label: string; value: string; onChange: (v: string) => void; numeric?: boolean; placeholder?: string }) {
  return (
    <View style={{ gap: 6, flex: 1 }}>
      <Label>{label}</Label>
      <TextInput
        value={value}
        onChangeText={onChange}
        keyboardType={numeric ? "numeric" : "default"}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        style={styles.input}
      />
    </View>
  );
}

function Choice({ selected, onPress, children }: { selected: boolean; onPress: () => void; children: string }) {
  return (
    <Pressable onPress={onPress} style={[styles.choice, selected && { borderColor: colors.text, backgroundColor: colors.card }]}>
      <Text style={{ color: selected ? colors.text : colors.textDim, fontFamily: fonts.sansMedium }}>{children}</Text>
    </Pressable>
  );
}

/** Live step count since this screen opened: proof the phone's step counter is working. */
function useLiveSteps(enabled: boolean) {
  const [steps, setSteps] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const sub = Pedometer.watchStepCount((r) => setSteps(r.steps));
    return () => sub.remove();
  }, [enabled]);
  return steps;
}

export default function Onboarding() {
  const { state, setProfile, loadDemo } = useStore();
  const m = useHeroMetrics();
  // Never pre-fill the form with the demo person's details.
  const p = isDemoProfile(state.profile) ? null : state.profile;
  const [step, setStep] = useState(p ? 1 : 0);
  const [touched, setTouched] = useState(false);
  const [name, setName] = useState(p?.name ?? "");
  const [age, setAge] = useState(p ? String(p.age) : "");
  const [height, setHeight] = useState(p ? String(p.heightCm) : "");
  const [weight, setWeight] = useState(p ? String(p.weightKg) : "");
  const [sex, setSex] = useState<Sex>(p?.sex ?? "male");
  const [bedtime, setBedtime] = useState(p?.bedtime ?? 23);
  const [wakeTime, setWakeTime] = useState(p?.wakeTime ?? 7);
  const profileReady = name.trim().length > 0 && Number(age) > 0 && Number(height) > 0 && Number(weight) > 0;

  // 0 = full hero, 1 = figure tucked at the top while the form appears beneath it.
  const progress = useSharedValue(step > 0 ? 1 : 0);
  useEffect(() => {
    progress.value = withTiming(step > 0 ? 1 : 0, { duration: 750, easing: Easing.inOut(Easing.cubic) });
  }, [step, progress]);

  const heroTop = m.insets.top + 44;
  const tuckedTop = m.insets.top + 12;
  const figureStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(progress.value, [0, 1], [0, tuckedTop - heroTop]) },
      { scale: interpolate(progress.value, [0, 1], [1, m.smallScale]) },
    ],
  }));
  const heroTextStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.4], [1, 0], "clamp"),
    transform: [{ translateY: interpolate(progress.value, [0, 1], [0, 30]) }],
  }));
  const formStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.45, 1], [0, 1], "clamp"),
    transform: [{ translateY: interpolate(progress.value, [0, 1], [40, 0]) }],
  }));

  const save = () => {
    const profile: Profile = {
      name: name.trim() || "Friend",
      age: Math.max(10, Math.min(100, Number(age) || 21)),
      heightCm: Math.max(100, Math.min(230, Number(height) || 170)),
      weightKg: Math.max(30, Math.min(250, Number(weight) || 68)),
      sex,
      goal: p?.goal,
      bedtime,
      wakeTime,
    };
    setProfile(profile);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Masthead */}
      <Animated.View style={[styles.masthead, { top: m.insets.top + 12 }, heroTextStyle]} pointerEvents="none">
        <Text style={styles.wordmark}>BODYVERSE</Text>
        <Text style={styles.plateNo}>PLATE I · ANTERIOR</Text>
      </Animated.View>

      {/* The figure: one element from hero to form, so the transition never cuts. */}
      <Animated.View
        style={[
          { position: "absolute", top: heroTop, left: (m.W - m.bigW) / 2, width: m.bigW, height: m.bigH, transformOrigin: "top" },
          figureStyle,
        ]}
      >
        <AnatomyReveal width={m.bigW} interactive={step === 0} intro={step === 0} onFirstTouch={() => setTouched(true)} />
      </Animated.View>

      {/* Hero text */}
      {step === 0 ? (
        <Animated.View style={[styles.heroText, { paddingBottom: m.insets.bottom + 18 }, heroTextStyle]}>
          <Text style={styles.headline}>
            Your body,{"\n"}
            <Text style={{ fontFamily: fonts.serifItalic, color: colors.accent }}>beneath the surface.</Text>
          </Text>
          <Text style={[styles.hint, touched && { opacity: 0 }]}>TOUCH AND DRAG TO LOOK UNDER THE SKIN</Text>
          <Button title="Begin" onPress={() => setStep(1)} />
          <Pressable
            onPress={() => {
              loadDemo();
              router.replace("/");
            }}
            hitSlop={10}
          >
            <Text style={styles.demoLink}>See a sample week first</Text>
          </Pressable>
        </Animated.View>
      ) : null}

      {/* Form, under the tucked figure */}
      {step > 0 ? (
        <Animated.View style={[{ position: "absolute", left: 0, right: 0, bottom: 0, top: tuckedTop + m.smallH + 10 }, formStyle]}>
          <ScrollView contentContainerStyle={{ padding: 22, paddingBottom: m.insets.bottom + 32, gap: 18 }} keyboardShouldPersistTaps="handled">
            {step === 1 ? (
              <StepAbout
                key="about"
                {...{ name, setName, age, setAge, height, setHeight, weight, setWeight, sex, setSex, bedtime, setBedtime, wakeTime, setWakeTime, profileReady }}
                onNext={() => { save(); setStep(2); }}
              />
            ) : null}
            {step === 2 ? <StepSenses key="senses" onNext={() => setStep(3)} /> : null}
            {step === 3 ? <StepScan key="scan" /> : null}
          </ScrollView>
        </Animated.View>
      ) : null}
    </View>
  );
}

function StepHeader({ n, title, sub }: { n: number; title: string; sub: string }) {
  return (
    <Animated.View entering={FadeInDown.duration(450)} style={{ gap: 8 }}>
      <Label>Step {n} of 3</Label>
      <H1>{title}</H1>
      <Body dim>{sub}</Body>
    </Animated.View>
  );
}

function StepAbout(props: {
  name: string; setName: (v: string) => void;
  age: string; setAge: (v: string) => void;
  height: string; setHeight: (v: string) => void;
  weight: string; setWeight: (v: string) => void;
  sex: Sex; setSex: (v: Sex) => void;
  bedtime: number; setBedtime: (v: number) => void;
  wakeTime: number; setWakeTime: (v: number) => void;
  profileReady: boolean;
  onNext: () => void;
}) {
  return (
    <>
      <StepHeader n={1} title="About you" sub="Your twin uses this to size your body and set daily targets." />
      <Animated.View entering={FadeIn.delay(120).duration(450)} style={{ gap: 16 }}>
        <Field label="Name" value={props.name} onChange={props.setName} placeholder="Your name" />
        <Row gap={12}>
          <Field label="Age" value={props.age} onChange={props.setAge} numeric placeholder="20" />
          <Field label="Height cm" value={props.height} onChange={props.setHeight} numeric placeholder="170" />
          <Field label="Weight kg" value={props.weight} onChange={props.setWeight} numeric placeholder="65" />
        </Row>
        <Label>Sex · for nutrition targets</Label>
        <Row gap={10}>
          <Choice selected={props.sex === "male"} onPress={() => props.setSex("male")}>Male</Choice>
          <Choice selected={props.sex === "female"} onPress={() => props.setSex("female")}>Female</Choice>
          <Choice selected={props.sex === "other"} onPress={() => props.setSex("other")}>Other</Choice>
        </Row>
        <Label>Your usual sleep · the agent checks the phone against it</Label>
        <Row gap={12}>
          <TimeStepper label="Bedtime" value={props.bedtime} onChange={props.setBedtime} />
          <TimeStepper label="Wake up" value={props.wakeTime} onChange={props.setWakeTime} />
        </Row>
        <Button title={props.profileReady ? "Continue" : "Fill in all four fields"} disabled={!props.profileReady} onPress={props.onNext} />
      </Animated.View>
    </>
  );
}

function fmtClock(h: number) {
  const hh = Math.floor(h) % 24;
  const mm = Math.round((h % 1) * 60);
  const ap = hh >= 12 ? "PM" : "AM";
  return `${hh % 12 === 0 ? 12 : hh % 12}:${String(mm).padStart(2, "0")} ${ap}`;
}

/** Half-hour steps; wraps around midnight. */
function TimeStepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const step = (d: number) => onChange((value + d + 24) % 24);
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={styles.status}>{label}</Text>
      <Row style={{ justifyContent: "space-between", borderBottomWidth: 1, borderColor: colors.border, paddingBottom: 6 }}>
        <Pressable hitSlop={10} onPress={() => step(-0.5)}>
          <Icon name="minus" size={18} color={colors.textDim} />
        </Pressable>
        <Text style={{ fontFamily: fonts.serif, fontSize: 20, color: colors.text }}>{fmtClock(value)}</Text>
        <Pressable hitSlop={10} onPress={() => step(0.5)}>
          <Icon name="plus" size={18} color={colors.textDim} />
        </Pressable>
      </Row>
    </View>
  );
}

const STATE_COLOR: Record<PermState, string> = {
  granted: colors.good,
  undetermined: colors.textFaint,
  denied: colors.warn,
  blocked: colors.bad,
  unavailable: colors.textFaint,
};

function SenseRow({
  n, title, body, status, statusColor, action, onAction, children,
}: {
  n: number;
  title: string;
  body: string;
  status: string;
  statusColor: string;
  action?: string;
  onAction?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Animated.View entering={FadeInDown.delay(80 * n).duration(420)} style={{ gap: 8 }}>
      <Row style={{ alignItems: "flex-start" }} gap={14}>
        <Text style={styles.num}>{String(n).padStart(2, "0")}</Text>
        <View style={{ flex: 1, gap: 4 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Text style={styles.senseTitle}>{title}</Text>
            <Row gap={6}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: statusColor }} />
              <Text style={styles.status}>{status}</Text>
            </Row>
          </Row>
          <Body dim style={{ fontSize: 13.5 }}>{body}</Body>
          {children}
          {action && onAction ? (
            <Pressable onPress={onAction} hitSlop={8} style={styles.action}>
              <Text style={styles.actionText}>{action} →</Text>
            </Pressable>
          ) : null}
        </View>
      </Row>
      <Hairline style={{ marginTop: 8 }} />
    </Animated.View>
  );
}

function StepSenses({ onNext }: { onNext: () => void }) {
  const { states, request } = usePermissions();
  const motion = useMotion(true);
  const liveSteps = useLiveSteps(states.motion === "granted");

  const permRow = (key: PermKey) => {
    const s = states[key];
    const needsAction = s === "undetermined" || s === "denied" || s === "blocked";
    return {
      status: s === "blocked" ? "Turned off" : s === "granted" ? "On" : s === "unavailable" ? "Unavailable" : "Off",
      statusColor: STATE_COLOR[s],
      action: needsAction ? PERM_ACTION[s] : undefined,
      onAction: needsAction ? () => request(key) : undefined,
    };
  };

  const motionWord = { still: "Still", moving: "Moving", active: "Active" }[motion.level];

  return (
    <>
      <StepHeader n={2} title="What your twin senses" sub="You live your day. The phone fills it in. Everything stays on this phone unless you ask the AI." />
      <View style={{ gap: 14 }}>
        <SenseRow
          n={1}
          title="Habit tracking"
          body="Sleep, meals, screen time and focus, pieced together by the agent. It only asks when it isn't sure."
          status="Always on"
          statusColor={colors.good}
        />
        <SenseRow
          n={2}
          title="Motion sensor"
          body="Feels whether you're still, walking or active, and counts your active minutes."
          status={motionWord}
          statusColor={motion.level === "still" ? colors.textFaint : colors.good}
        >
          <View style={styles.meterTrack}>
            <View style={[styles.meterFill, { width: `${Math.max(3, motion.intensity * 100)}%` }]} />
          </View>
          <Text style={styles.meterCaption}>Shake the phone gently to see it respond</Text>
        </SenseRow>
        <SenseRow
          n={3}
          title="Step counting"
          body="Your phone's own step counter. No watch needed."
          {...permRow("motion")}
        >
          {states.motion === "granted" ? (
            <Text style={styles.meterCaption}>{liveSteps} steps since you opened this screen</Text>
          ) : null}
          {states.motion === "blocked" ? (
            <Text style={[styles.meterCaption, { color: colors.bad }]}>Physical activity was denied earlier. Open settings, allow it, then come back.</Text>
          ) : null}
        </SenseRow>
        <SenseRow
          n={4}
          title="Sleep & screen time"
          body="Reads when the screen was on at night and which apps ran, so sleep and screen time log themselves. Instagram at 2am counts as awake; calls and emergency apps never count against you."
          {...permRow("usage")}
        >
          {states.usage === "unavailable" ? (
            <Text style={styles.meterCaption}>Needs the BodyVerse app build (not Expo Go). Until then sleep is estimated.</Text>
          ) : states.usage !== "granted" ? (
            <Text style={styles.meterCaption}>Opens Settings → Usage access → BodyVerse → allow.</Text>
          ) : null}
        </SenseRow>
        <SenseRow n={5} title="Camera" body="Scans your body and your meals. Photos of you never leave the phone." {...permRow("camera")} />
        <SenseRow n={6} title="Location · optional" body="Recognises the gym, so a workout logs itself." {...permRow("location")} />
      </View>
      <Button title="Continue" onPress={onNext} />
      <Text style={styles.footnote}>You can change any of these later in Settings.</Text>
    </>
  );
}

function StepScan() {
  return (
    <>
      <StepHeader n={3} title="Make it yours" sub="A 20-second camera scan measures your proportions and posture, and turns you into your own twin. Prop the phone up, step back about 2.5 m, and stand against a plain wall." />
      <Animated.View entering={FadeIn.delay(150).duration(450)} style={{ gap: 12 }}>
        <Button title="Scan my body" onPress={() => router.replace("/scan")} />
        <Button title="Later — take me in" variant="ghost" onPress={() => router.replace("/")} />
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  masthead: { position: "absolute", left: 22, right: 22, flexDirection: "row", justifyContent: "space-between" },
  wordmark: { fontFamily: fonts.monoMedium, fontSize: 12, letterSpacing: 3.5, color: colors.text },
  plateNo: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.5, color: colors.textDim },
  heroText: { position: "absolute", left: 22, right: 22, bottom: 0, gap: 14 },
  headline: { fontFamily: fonts.serif, fontSize: 40, lineHeight: 42, color: colors.text, letterSpacing: -0.5 },
  hint: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.6, color: colors.textDim },
  demoLink: { fontFamily: fonts.sans, fontSize: 13.5, color: colors.textDim, textAlign: "center", textDecorationLine: "underline" },
  input: {
    borderBottomWidth: 1, borderColor: colors.border, color: colors.text,
    paddingVertical: 8, fontSize: 18, fontFamily: fonts.serif,
  },
  choice: {
    flex: 1, paddingVertical: 11, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: "center",
  },
  num: { fontFamily: fonts.mono, fontSize: 11, color: colors.accent, marginTop: 6, letterSpacing: 1 },
  senseTitle: { fontFamily: fonts.serif, fontSize: 21, color: colors.text },
  status: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.2, color: colors.textDim, textTransform: "uppercase" },
  action: { alignSelf: "flex-start", marginTop: 4, borderBottomWidth: 1, borderColor: colors.text, paddingBottom: 1 },
  actionText: { fontFamily: fonts.sansMedium, fontSize: 13.5, color: colors.text },
  meterTrack: { height: 2, backgroundColor: colors.border, marginTop: 6 },
  meterFill: { height: 2, backgroundColor: colors.accent },
  meterCaption: { fontFamily: fonts.mono, fontSize: 10, letterSpacing: 0.6, color: colors.textDim, marginTop: 2 },
  footnote: { fontFamily: fonts.sans, fontSize: 12, color: colors.textDim, textAlign: "center" },
});
