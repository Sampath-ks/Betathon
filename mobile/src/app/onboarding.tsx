import { useCameraPermissions } from "expo-camera";
import * as Location from "expo-location";
import { router } from "expo-router";
import { Pedometer } from "expo-sensors";
import { useState } from "react";
import { isDemoProfile } from "@/lib/demo";
import { Pressable, Text, TextInput, View } from "react-native";
import { PixelTwin } from "@/components/PixelTwin";
import { Body, Button, Card, H1, H2, Label, Row, Screen } from "@/components/ui";
import { defaultSprite } from "@/lib/pixel";
import { useStore } from "@/lib/store";
import { colors } from "@/lib/theme";
import type { Goal, Profile, Sex } from "@/lib/types";

const GOALS: { key: Goal; emoji: string; label: string }[] = [
  { key: "more_energy", emoji: "⚡", label: "More energy" },
  { key: "lose_fat", emoji: "🔥", label: "Lose fat" },
  { key: "build_muscle", emoji: "💪", label: "Build muscle" },
  { key: "better_sleep", emoji: "😴", label: "Sleep better" },
];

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
        style={{ backgroundColor: colors.bgSoft, borderRadius: 12, borderWidth: 1, borderColor: colors.border, color: colors.text, padding: 12, fontSize: 16 }}
      />
    </View>
  );
}

function Choice({ selected, onPress, children }: { selected: boolean; onPress: () => void; children: string }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        flex: 1, padding: 12, borderRadius: 12, borderWidth: 1, alignItems: "center",
        borderColor: selected ? colors.accent : colors.border, backgroundColor: selected ? colors.accent + "26" : colors.bgSoft,
      }}
    >
      <Text style={{ color: colors.text, fontWeight: "700" }}>{children}</Text>
    </Pressable>
  );
}

export default function Onboarding() {
  const { state, setProfile, loadDemo } = useStore();
  // Never pre-fill the form with the demo person's details.
  const p = isDemoProfile(state.profile) ? null : state.profile;
  const [step, setStep] = useState(p ? 1 : 0);
  const [name, setName] = useState(p?.name ?? "");
  const [age, setAge] = useState(p ? String(p.age) : "");
  const [height, setHeight] = useState(p ? String(p.heightCm) : "");
  const [weight, setWeight] = useState(p ? String(p.weightKg) : "");
  const [sex, setSex] = useState<Sex>(p?.sex ?? "male");
  const [goal, setGoal] = useState<Goal>(p?.goal ?? "more_energy");
  const [camPerm, requestCam] = useCameraPermissions();
  const profileReady = name.trim().length > 0 && Number(age) > 0 && Number(height) > 0 && Number(weight) > 0;
  const [locGranted, setLocGranted] = useState(false);
  const [stepsGranted, setStepsGranted] = useState(false);

  const save = () => {
    const profile: Profile = {
      name: name.trim() || "Friend",
      age: Math.max(10, Math.min(100, Number(age) || 21)),
      heightCm: Math.max(100, Math.min(230, Number(height) || 170)),
      weightKg: Math.max(30, Math.min(250, Number(weight) || 68)),
      sex,
      goal,
    };
    setProfile(profile);
  };

  if (step === 0) {
    return (
      <Screen>
        <View style={{ alignItems: "center", marginTop: 24, gap: 12 }}>
          <PixelTwin sprite={defaultSprite()} height={260} aura={colors.accent} bubble="✨" />
          <H1 style={{ textAlign: "center", fontSize: 34 }}>BodyVerse</H1>
          <Body dim style={{ textAlign: "center" }}>
            Your life. Your body. Your digital twin.{"\n"}A living pixel version of you that shows how every meal, step, hour of sleep and scroll changes your body.
          </Body>
        </View>
        <Button title="Create my twin" onPress={() => setStep(1)} />
        <Button
          title="▶ Try the demo story"
          variant="ghost"
          onPress={() => {
            loadDemo();
            router.replace("/");
          }}
        />
      </Screen>
    );
  }

  if (step === 1) {
    return (
      <Screen>
        <Label>Step 1 of 3</Label>
        <H1>About you</H1>
        <Body dim>Your twin uses this to calibrate calories, protein and body age.</Body>
        <Card>
          <Field label="Name" value={name} onChange={setName} placeholder="Your name" />
          <Row gap={10}>
            <Field label="Age" value={age} onChange={setAge} numeric placeholder="e.g. 20" />
            <Field label="Height (cm)" value={height} onChange={setHeight} numeric placeholder="e.g. 170" />
            <Field label="Weight (kg)" value={weight} onChange={setWeight} numeric placeholder="e.g. 65" />
          </Row>
          <Label>Sex (for nutrition targets)</Label>
          <Row>
            <Choice selected={sex === "male"} onPress={() => setSex("male")}>Male</Choice>
            <Choice selected={sex === "female"} onPress={() => setSex("female")}>Female</Choice>
            <Choice selected={sex === "other"} onPress={() => setSex("other")}>Other</Choice>
          </Row>
        </Card>
        <H2>Your main goal</H2>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {GOALS.map((g) => (
            <Pressable
              key={g.key}
              onPress={() => setGoal(g.key)}
              style={{
                width: "47%", flexGrow: 1, padding: 16, borderRadius: 16, borderWidth: 1, gap: 6,
                borderColor: goal === g.key ? colors.accent : colors.border, backgroundColor: goal === g.key ? colors.accent + "26" : colors.card,
              }}
            >
              <Text style={{ fontSize: 26 }}>{g.emoji}</Text>
              <Text style={{ color: colors.text, fontWeight: "700" }}>{g.label}</Text>
            </Pressable>
          ))}
        </View>
        <Button
          title={profileReady ? "Next" : "Fill in name, age, height and weight"}
          disabled={!profileReady}
          onPress={() => { save(); setStep(2); }}
        />
      </Screen>
    );
  }

  if (step === 2) {
    const perms = [
      {
        emoji: "📷", title: "Camera", why: "Scan your body, snap meals, read your pulse from your fingertip.",
        granted: !!camPerm?.granted, ask: requestCam,
      },
      {
        emoji: "🚶", title: "Motion & steps", why: "Count steps with the phone's built-in step counter. No watch needed.",
        granted: stepsGranted, ask: async () => setStepsGranted((await Pedometer.requestPermissionsAsync()).granted),
      },
      {
        emoji: "📍", title: "Location", why: "Recognise the gym, restaurants and your workplace so your day fills itself in.",
        granted: locGranted, ask: async () => setLocGranted((await Location.requestForegroundPermissionsAsync()).granted),
      },
    ];
    return (
      <Screen>
        <Label>Step 2 of 3</Label>
        <H1>Let your agent watch</H1>
        <Body dim>You live, the agent fills in your day. Each permission is optional and can be switched off later in Privacy.</Body>
        {perms.map((pm) => (
          <Card key={pm.title}>
            <Row>
              <Text style={{ fontSize: 26 }}>{pm.emoji}</Text>
              <View style={{ flex: 1 }}>
                <H2 style={{ fontSize: 16 }}>{pm.title}</H2>
                <Body dim style={{ fontSize: 13 }}>{pm.why}</Body>
              </View>
            </Row>
            <Button title={pm.granted ? "✓ Allowed" : "Allow"} small variant={pm.granted ? "soft" : "primary"} disabled={pm.granted} onPress={() => pm.ask()} />
          </Card>
        ))}
        <Body dim style={{ fontSize: 12 }}>🔒 Body-scan photos are processed on your phone and never uploaded.</Body>
        <Button title="Next" onPress={() => setStep(3)} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Label>Step 3 of 3</Label>
      <H1>Build your twin</H1>
      <Body dim>
        A 20-second camera scan turns you into a pixel twin and measures your proportions and posture. Prop your phone up, step back about 2.5 m, and stand against a plain wall.
      </Body>
      <View style={{ alignItems: "center" }}>
        <PixelTwin sprite={defaultSprite(sex)} height={220} aura={colors.accent2} bubble="📷" />
      </View>
      <Button title="📷 Scan my body now" onPress={() => router.replace("/scan")} />
      <Button title="Later, show my twin" variant="ghost" onPress={() => router.replace("/")} />
    </Screen>
  );
}
