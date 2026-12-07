import { CameraView, useCameraPermissions } from "expo-camera";
import type { BarcodeScanningResult } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon } from "@/components/Icon";
import { router } from "expo-router";
import { Bar, Body, Button, Card, H1, H2, IconAction, Label, ListRow, Pill, Row, Screen } from "@/components/ui";
import { NutritionPanel } from "@/components/widgets";
import { analyzeFood, prepareImage } from "@/lib/ai";
import { dayNutrients, hourOf, clock } from "@/lib/engine";
import { FOOD_DB, NUTRIENT_META, buildMeal, dailyTargets, fromOpenFoodFacts, scaleItem, sumNutrients } from "@/lib/nutrition";
import { useStore } from "@/lib/store";
import { colors, fonts, scoreColor } from "@/lib/theme";
import type { FoodItem, Meal, Nutrients } from "@/lib/types";

interface DraftItem {
  base: FoodItem;
  factor: number;
}
interface Draft {
  items: DraftItem[];
  source: Meal["source"];
  ai?: Pick<Meal, "name" | "score" | "glycemic" | "impact" | "tips">;
}

const FACTORS = [0.5, 1, 1.5, 2];
const FACTOR_LABEL: Record<number, string> = { 0.5: "S", 1: "M", 1.5: "L", 2: "XL" };

function draftToMeal(d: Draft): Meal {
  const items = d.items.map((i) => (i.factor === 1 ? i.base : scaleItem(i.base, i.factor, `${FACTOR_LABEL[i.factor]} · ${i.base.portion}`)));
  const meal = buildMeal(items, d.source, d.ai?.name);
  const unchanged = d.ai && d.items.every((i) => i.factor === 1);
  return unchanged ? { ...meal, score: d.ai!.score, glycemic: d.ai!.glycemic, impact: d.ai!.impact, tips: d.ai!.tips } : { ...meal, tips: d.ai?.tips ?? [] };
}

export default function FoodScreen() {
  const store = useStore();
  const { today, state, history } = store;
  const targets = dailyTargets(state.profile!);
  const totals = dayNutrients(today);
  const [perm, requestPerm] = useCameraPermissions();
  const [camMode, setCamMode] = useState<"photo" | "barcode" | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const camRef = useRef<CameraView>(null);
  const scanned = useRef(false);

  const draftMeal = draft ? draftToMeal(draft) : null;
  const draftTotals = draftMeal ? sumNutrients(draftMeal.items) : null;

  const gaps = useMemo(() => {
    const week = history.slice(-7).filter((d) => d.meals.length);
    if (!week.length) return [];
    const avg = sumNutrients(week.map((d) => dayNutrients(d)));
    const keys: (keyof Nutrients)[] = ["fiber", "iron", "calcium", "potassium", "vitA", "vitC", "vitD", "vitB12", "protein"];
    return keys
      .map((k) => ({ k, pct: Math.round((avg[k] / week.length / targets[k]) * 100) }))
      .filter((g) => g.pct < 60)
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 4);
  }, [history, targets]);

  const openCamera = async (mode: "photo" | "barcode") => {
    if (!perm?.granted) {
      const r = await requestPerm();
      if (!r.granted) return;
    }
    scanned.current = false;
    setCamMode(mode);
  };

  const analyzeUri = async (uri: string) => {
    setBusy("Identifying your food…");
    try {
      const b64 = await prepareImage(uri, 768);
      const meal = await analyzeFood(state.settings.serverUrl, b64);
      setDraft({
        items: meal.items.map((base) => ({ base, factor: 1 })),
        source: "photo",
        ai: { name: meal.name, score: meal.score, glycemic: meal.glycemic, impact: meal.impact, tips: meal.tips },
      });
    } catch (e) {
      Alert.alert("Couldn't analyse the photo", `${e instanceof Error ? e.message : e}\n\nPick the dishes from the list instead.`);
      setDraft({ items: [], source: "photo" });
      setPickerOpen(true);
    } finally {
      setBusy("");
    }
  };

  const snap = async () => {
    const pic = await camRef.current?.takePictureAsync({ quality: 0.7 });
    setCamMode(null);
    if (pic) analyzeUri(pic.uri);
  };

  const fromGallery = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (!r.canceled) analyzeUri(r.assets[0].uri);
  };

  const onBarcode = async (res: BarcodeScanningResult) => {
    if (scanned.current) return;
    scanned.current = true;
    setCamMode(null);
    setBusy("Looking up product…");
    try {
      const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(res.data)}.json`);
      const json = await r.json();
      const item = json?.status === 1 ? fromOpenFoodFacts(json.product) : null;
      if (!item) throw new Error("Product not found in Open Food Facts");
      setDraft({ items: [{ base: item, factor: 1 }], source: "barcode" });
    } catch (e) {
      Alert.alert("Barcode lookup failed", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const addFromList = (item: FoodItem) => {
    setDraft((d) => ({ items: [...(d?.items ?? []), { base: item, factor: 1 }], source: d?.source ?? "manual", ai: undefined }));
    setPickerOpen(false);
    setQuery("");
  };

  const saveDraft = () => {
    if (!draftMeal || !draftMeal.items.length) return;
    store.addMeal(draftMeal);
    setDraft(null);
  };

  const glyColor = draftMeal?.glycemic === "spike" ? colors.bad : draftMeal?.glycemic === "low" ? colors.good : colors.warn;
  const pct = Math.min(100, Math.round((totals.calories / targets.calories) * 100));

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Label>Snap it. Know it.</Label>
        <H1>Food</H1>
      </View>

      {/* Today's intake: one number, three macros, details on tap */}
      <Pressable onPress={() => setShowAll((s) => !s)} style={{ gap: 10 }}>
        <Row style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
          <Text style={{ fontFamily: fonts.serif, fontSize: 44, color: colors.text, lineHeight: 48 }}>
            {Math.round(totals.calories)}
            <Text style={{ fontFamily: fonts.sans, fontSize: 15, color: colors.textDim }}> / {targets.calories} kcal</Text>
          </Text>
        </Row>
        <Bar value={pct} max={100} color={colors.text} height={2} />
        <Row style={{ justifyContent: "space-between" }}>
          {(["protein", "carbs", "fat"] as const).map((k) => (
            <Text key={k} style={{ fontFamily: fonts.mono, fontSize: 11.5, color: colors.textDim }}>
              {NUTRIENT_META[k].label.toUpperCase()} {Math.round(totals[k])}/{targets[k]}g
            </Text>
          ))}
        </Row>
        <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim, textDecorationLine: "underline" }}>
          {showAll ? "Hide nutrients" : "See all nutrients"}
        </Text>
      </Pressable>
      {showAll ? <NutritionPanel n={totals} targets={targets} /> : null}

      {/* One clear action, three quiet alternatives */}
      <View style={{ gap: 4, marginTop: 6 }}>
        <Button title="Scan a meal" onPress={() => openCamera("photo")} />
        <Row>
          <IconAction icon="barcode" title="Barcode" onPress={() => openCamera("barcode")} />
          <IconAction icon="image" title="Gallery" onPress={fromGallery} />
          <IconAction icon="search" title="Search" onPress={() => setPickerOpen(true)} />
        </Row>
      </View>

      <ListRow icon="plan" title="What you should eat" detail="Every nutrient, with foods, from your scan" onPress={() => router.push("/plan")} />

      {busy ? (
        <Row gap={10}>
          <ActivityIndicator color={colors.text} />
          <Body dim>{busy}</Body>
        </Row>
      ) : null}

      {draftMeal && draftTotals ? (
        <Card>
          <Row style={{ justifyContent: "space-between" }}>
            <H2 style={{ flex: 1 }}>{draftMeal.name}</H2>
            <Pill text={`Score ${draftMeal.score}`} color={scoreColor(draftMeal.score)} />
          </Row>
          {draft!.items.map((it, idx) => (
            <View key={idx} style={{ gap: 8, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
              <Row style={{ justifyContent: "space-between" }}>
                <Body style={{ fontFamily: fonts.sansMedium, flex: 1 }}>{it.base.name}</Body>
                <Text style={{ color: colors.textDim, fontFamily: fonts.mono, fontSize: 12 }}>{Math.round(it.base.calories * it.factor)} kcal</Text>
              </Row>
              <Row gap={6}>
                <Text style={{ color: colors.textFaint, fontSize: 12, flex: 1, fontFamily: fonts.sans }}>{Math.round(it.base.grams * it.factor)} g</Text>
                {FACTORS.map((f) => (
                  <Pressable
                    key={f}
                    onPress={() => setDraft((d) => d && { ...d, items: d.items.map((x, j) => (j === idx ? { ...x, factor: f } : x)) })}
                    style={{ minWidth: 30, alignItems: "center", paddingVertical: 4, borderRadius: 6, backgroundColor: it.factor === f ? colors.text : "transparent" }}
                  >
                    <Text style={{ color: it.factor === f ? colors.bg : colors.textDim, fontFamily: fonts.mono, fontSize: 11.5 }}>{FACTOR_LABEL[f]}</Text>
                  </Pressable>
                ))}
                <Pressable hitSlop={8} onPress={() => setDraft((d) => d && { ...d, items: d.items.filter((_, j) => j !== idx) })} style={{ paddingLeft: 6 }}>
                  <Icon name="trash" size={16} color={colors.textDim} />
                </Pressable>
              </Row>
            </View>
          ))}
          <Pressable onPress={() => setPickerOpen(true)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 }}>
            <Icon name="plus" size={16} color={colors.textDim} />
            <Body dim>Add another item</Body>
          </Pressable>
          <Row gap={8} style={{ alignItems: "flex-start" }}>
            <Icon name="pulse" size={16} color={glyColor} />
            <View style={{ flex: 1, gap: 4 }}>
              <Body>{draftMeal.impact}</Body>
              <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: glyColor }}>
                {draftMeal.glycemic === "spike" ? "FAST SUGAR SPIKE" : draftMeal.glycemic === "low" ? "LOW SUGAR IMPACT" : "STEADY RELEASE"}
              </Text>
            </View>
          </Row>
          {draftMeal.tips.slice(0, 2).map((t) => (
            <Row key={t} gap={8} style={{ alignItems: "flex-start" }}>
              <Icon name="tip" size={16} color={colors.textDim} />
              <Body dim style={{ flex: 1, fontSize: 13 }}>{t}</Body>
            </Row>
          ))}
          <Row>
            <Button title="Save meal" onPress={saveDraft} disabled={!draftMeal.items.length} style={{ flex: 1 }} />
            <Button title="Discard" variant="ghost" onPress={() => setDraft(null)} />
          </Row>
        </Card>
      ) : null}

      {gaps.length ? (
        <Row gap={10} style={{ alignItems: "flex-start" }}>
          <Icon name="dip" size={18} color={colors.warn} />
          <Body dim style={{ flex: 1 }}>
            Low this week: {gaps.map((g) => `${NUTRIENT_META[g.k].label} ${g.pct}%`).join(" · ")}
          </Body>
        </Row>
      ) : null}

      <View style={{ gap: 2, marginTop: 8 }}>
        <Label>Today's meals</Label>
        {today.meals.length === 0 ? <Body dim style={{ paddingVertical: 8 }}>Nothing logged yet.</Body> : null}
        {today.meals.map((m) => {
          const n = sumNutrients(m.items);
          const open = expanded === m.id;
          return (
            <View key={m.id} style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
              <Pressable onPress={() => setExpanded(open ? null : m.id)} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }}>
                <Text style={{ fontFamily: fonts.mono, fontSize: 11.5, color: colors.textDim, width: 46 }}>{clock(hourOf(m.time))}</Text>
                <View style={{ flex: 1 }}>
                  <Body style={{ fontFamily: fonts.sansMedium }}>{m.name}</Body>
                  <Text style={{ color: colors.textDim, fontSize: 12, fontFamily: fonts.sans }}>{Math.round(n.calories)} kcal · P {Math.round(n.protein)}g</Text>
                </View>
                <Text style={{ fontFamily: fonts.serif, fontSize: 22, color: scoreColor(m.score) }}>{m.score}</Text>
              </Pressable>
              {open ? (
                <View style={{ gap: 10, paddingBottom: 14 }}>
                  <Body dim style={{ fontSize: 13 }}>{m.items.map((i) => `${i.name} (${i.portion})`).join(", ")}</Body>
                  <Body style={{ fontSize: 13 }}>{m.impact}</Body>
                  <Pressable onPress={() => store.removeMeal(m.id)} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Icon name="trash" size={15} color={colors.bad} />
                    <Text style={{ color: colors.bad, fontFamily: fonts.sans, fontSize: 13 }}>Delete meal</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      <Modal visible={camMode !== null} animationType="slide" onRequestClose={() => setCamMode(null)}>
        <View style={{ flex: 1, backgroundColor: "#000" }}>
          {camMode ? (
            <CameraView
              ref={camRef}
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={camMode === "barcode" ? { barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"] } : undefined}
              onBarcodeScanned={camMode === "barcode" ? onBarcode : undefined}
            />
          ) : null}
          <SafeAreaView edges={["bottom"]} style={{ position: "absolute", bottom: 0, left: 0, right: 0, padding: 20, gap: 18, alignItems: "center" }}>
            <Text style={{ color: "#fff", fontFamily: fonts.sans }}>
              {camMode === "barcode" ? "Point at the barcode" : "Fit the whole plate in frame"}
            </Text>
            <Row gap={40} style={{ alignItems: "center" }}>
              <Pressable onPress={() => setCamMode(null)} hitSlop={12} style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.15)" }}>
                <Icon name="close" size={22} color="#fff" />
              </Pressable>
              {camMode === "photo" ? (
                <Pressable onPress={snap} style={{ width: 72, height: 72, borderRadius: 36, borderWidth: 4, borderColor: "#fff", alignItems: "center", justifyContent: "center" }}>
                  <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: "#fff" }} />
                </Pressable>
              ) : null}
              <View style={{ width: 48 }} />
            </Row>
          </SafeAreaView>
        </View>
      </Modal>

      <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 12 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <H2>Add food</H2>
            <Pressable hitSlop={12} onPress={() => setPickerOpen(false)}>
              <Icon name="close" size={22} />
            </Pressable>
          </Row>
          <Row gap={8} style={{ borderBottomWidth: 1, borderBottomColor: colors.text, paddingVertical: 6 }}>
            <Icon name="search" size={18} color={colors.textDim} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Dal, roti, biryani…"
              placeholderTextColor={colors.textFaint}
              style={{ flex: 1, color: colors.text, fontFamily: fonts.sans, fontSize: 16, padding: 0 }}
            />
          </Row>
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
            {FOOD_DB.filter((f) => f.name.toLowerCase().includes(query.toLowerCase())).map((f) => (
              <Pressable
                key={f.name}
                onPress={() => addFromList(f)}
                style={{ paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
              >
                <Row style={{ justifyContent: "space-between" }}>
                  <Body style={{ fontFamily: fonts.sansMedium }}>{f.name}</Body>
                  <Text style={{ color: colors.textDim, fontFamily: fonts.mono, fontSize: 12 }}>{f.calories} kcal</Text>
                </Row>
                <Text style={{ color: colors.textFaint, fontSize: 12, fontFamily: fonts.sans }}>{f.portion}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </Screen>
  );
}
