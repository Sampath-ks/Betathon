import { CameraView, useCameraPermissions } from "expo-camera";
import type { BarcodeScanningResult } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Body, Button, Card, H1, H2, Label, Pill, Ring, Row, Screen } from "@/components/ui";
import { NutritionPanel } from "@/components/widgets";
import { analyzeFood, prepareImage } from "@/lib/ai";
import { dayNutrients, hourOf, clock } from "@/lib/engine";
import { FOOD_DB, NUTRIENT_META, buildMeal, dailyTargets, fromOpenFoodFacts, scaleItem, sumNutrients } from "@/lib/nutrition";
import { useStore } from "@/lib/store";
import { colors, mono, scoreColor } from "@/lib/theme";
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

  const ringData = [
    { k: "calories" as const, color: colors.accent },
    { k: "protein" as const, color: colors.blue },
    { k: "carbs" as const, color: colors.warn },
    { k: "fat" as const, color: colors.pink },
  ];

  return (
    <Screen>
      <Label>Snap it. Know it.</Label>
      <H1>Food</H1>

      <Card>
        <Row style={{ justifyContent: "space-around" }}>
          {ringData.map(({ k, color }) => (
            <View key={k} style={{ alignItems: "center", gap: 4 }}>
              <Ring value={totals[k]} max={targets[k]} color={color} size={70}>
                <Text style={{ color: colors.text, fontWeight: "800", fontFamily: mono, fontSize: 13 }}>{Math.round(totals[k])}</Text>
              </Ring>
              <Text style={{ color: colors.textDim, fontSize: 11 }}>{NUTRIENT_META[k].label}</Text>
              <Text style={{ color: colors.textFaint, fontSize: 10 }}>/ {targets[k]}{NUTRIENT_META[k].unit}</Text>
            </View>
          ))}
        </Row>
        <Row style={{ justifyContent: "space-between", marginTop: 6 }}>
          <Body>💧 Water</Body>
          <Row gap={4}>
            {Array.from({ length: 8 }).map((_, i) => (
              <Pressable key={i} onPress={() => store.updateToday({ water: today.water === i + 1 ? i : i + 1 })}>
                <Text style={{ fontSize: 20, opacity: i < today.water ? 1 : 0.25 }}>🥛</Text>
              </Pressable>
            ))}
          </Row>
        </Row>
      </Card>

      <Row>
        <Button title="📸 Scan meal" onPress={() => openCamera("photo")} style={{ flex: 1 }} />
        <Button title="▦ Barcode" variant="soft" onPress={() => openCamera("barcode")} style={{ flex: 1 }} />
      </Row>
      <Row>
        <Button title="🖼 From gallery" variant="ghost" small onPress={fromGallery} style={{ flex: 1 }} />
        <Button title="✍️ Pick from list" variant="ghost" small onPress={() => setPickerOpen(true)} style={{ flex: 1 }} />
      </Row>

      {busy ? (
        <Card style={{ alignItems: "center" }}>
          <ActivityIndicator color={colors.accent} />
          <Body dim>{busy}</Body>
        </Card>
      ) : null}

      {draftMeal && draftTotals ? (
        <Card style={{ borderColor: colors.accent }}>
          <Row style={{ justifyContent: "space-between" }}>
            <H2 style={{ flex: 1 }}>{draftMeal.name}</H2>
            <Pill text={`Score ${draftMeal.score}`} color={scoreColor(draftMeal.score)} />
          </Row>
          {draft!.items.map((it, idx) => (
            <View key={idx} style={{ gap: 6, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Row style={{ justifyContent: "space-between" }}>
                <Body style={{ fontWeight: "700", flex: 1 }}>{it.base.name}</Body>
                <Text style={{ color: colors.textDim, fontFamily: mono }}>{Math.round(it.base.calories * it.factor)} kcal</Text>
              </Row>
              <Row gap={6}>
                <Text style={{ color: colors.textFaint, fontSize: 12, flex: 1 }}>{it.base.portion} · {Math.round(it.base.grams * it.factor)}g</Text>
                {FACTORS.map((f) => (
                  <Pressable
                    key={f}
                    onPress={() => setDraft((d) => d && { ...d, items: d.items.map((x, j) => (j === idx ? { ...x, factor: f } : x)) })}
                    style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, backgroundColor: it.factor === f ? colors.accent : colors.cardHi }}
                  >
                    <Text style={{ color: colors.text, fontWeight: "700", fontSize: 12 }}>{FACTOR_LABEL[f]}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => setDraft((d) => d && { ...d, items: d.items.filter((_, j) => j !== idx) })}>
                  <Text style={{ fontSize: 16 }}>🗑</Text>
                </Pressable>
              </Row>
            </View>
          ))}
          <Button title="+ Add another item" small variant="ghost" onPress={() => setPickerOpen(true)} />
          <NutritionPanel n={draftTotals} targets={targets} />
          <Card style={{ backgroundColor: colors.bgSoft }}>
            <Label>⚡ What this meal will do to you</Label>
            <Body>{draftMeal.impact}</Body>
            <Pill
              text={draftMeal.glycemic === "spike" ? "🔺 Fast blood-sugar spike" : draftMeal.glycemic === "low" ? "🟢 Low blood-sugar impact" : "🟡 Steady release"}
              color={draftMeal.glycemic === "spike" ? colors.bad : draftMeal.glycemic === "low" ? colors.good : colors.warn}
            />
            {draftMeal.tips.map((t) => (
              <Body key={t} dim style={{ fontSize: 13 }}>💡 {t}</Body>
            ))}
          </Card>
          <Row>
            <Button title="Save meal" onPress={saveDraft} disabled={!draftMeal.items.length} style={{ flex: 1 }} />
            <Button title="Discard" variant="ghost" onPress={() => setDraft(null)} />
          </Row>
        </Card>
      ) : null}

      {gaps.length ? (
        <Card style={{ borderColor: colors.warn + "88" }}>
          <Label>⚠️ Nutrient gaps this week</Label>
          {gaps.map((g) => (
            <Body key={g.k}>
              Low on <Text style={{ fontWeight: "800" }}>{NUTRIENT_META[g.k].label}</Text>: {g.pct}% of daily need on average
            </Body>
          ))}
        </Card>
      ) : null}

      <H2>Today's meals</H2>
      {today.meals.length === 0 ? <Body dim>No meals yet. Snap your next plate.</Body> : null}
      {today.meals.map((m) => {
        const n = sumNutrients(m.items);
        const open = expanded === m.id;
        return (
          <Card key={m.id} onPress={() => setExpanded(open ? null : m.id)}>
            <Row style={{ justifyContent: "space-between" }}>
              <View style={{ flex: 1 }}>
                <Body style={{ fontWeight: "700" }}>{m.name}</Body>
                <Text style={{ color: colors.textDim, fontSize: 12 }}>
                  {clock(hourOf(m.time))} · {Math.round(n.calories)} kcal · P {Math.round(n.protein)}g · C {Math.round(n.carbs)}g · F {Math.round(n.fat)}g
                </Text>
              </View>
              <Pill text={`${m.score}`} color={scoreColor(m.score)} />
            </Row>
            {open ? (
              <>
                <Body dim style={{ fontSize: 13 }}>{m.items.map((i) => `${i.name} (${i.portion})`).join(", ")}</Body>
                <NutritionPanel n={n} targets={targets} />
                <Body style={{ color: colors.accent2 }}>⚡ {m.impact}</Body>
                <Button title="Delete meal" small variant="danger" onPress={() => store.removeMeal(m.id)} />
              </>
            ) : null}
          </Card>
        );
      })}

      {today.meals.length ? (
        <Card>
          <Label>Today's full nutrition</Label>
          <NutritionPanel n={totals} targets={targets} />
        </Card>
      ) : null}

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
          <SafeAreaView edges={["bottom"]} style={{ position: "absolute", bottom: 0, left: 0, right: 0, padding: 16, gap: 10 }}>
            <Text style={{ color: "#fff", textAlign: "center", fontWeight: "700" }}>
              {camMode === "barcode" ? "Point at the barcode" : "Fit the whole plate in frame"}
            </Text>
            <Row>
              <Button title="Cancel" variant="soft" onPress={() => setCamMode(null)} style={{ flex: 1 }} />
              {camMode === "photo" ? <Button title="📸 Snap" onPress={snap} style={{ flex: 2 }} /> : null}
            </Row>
          </SafeAreaView>
        </View>
      </Modal>

      <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, padding: 16, gap: 10 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <H2>Add food</H2>
            <Button title="Close" small variant="ghost" onPress={() => setPickerOpen(false)} />
          </Row>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search dal, roti, biryani…"
            placeholderTextColor={colors.textFaint}
            style={{ backgroundColor: colors.card, borderRadius: 12, color: colors.text, padding: 12, borderWidth: 1, borderColor: colors.border }}
          />
          <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 40 }}>
            {FOOD_DB.filter((f) => f.name.toLowerCase().includes(query.toLowerCase())).map((f) => (
              <Pressable
                key={f.name}
                onPress={() => addFromList(f)}
                style={{ backgroundColor: colors.card, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border }}
              >
                <Row style={{ justifyContent: "space-between" }}>
                  <Body style={{ fontWeight: "700" }}>{f.name}</Body>
                  <Text style={{ color: colors.textDim, fontFamily: mono }}>{f.calories} kcal</Text>
                </Row>
                <Text style={{ color: colors.textFaint, fontSize: 12 }}>
                  {f.portion} · P {f.protein}g · C {f.carbs}g · F {f.fat}g · sugar {f.sugar}g
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </Screen>
  );
}
