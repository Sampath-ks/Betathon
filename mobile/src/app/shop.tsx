import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { Body, H1, Label, ListRow, Row, Screen } from "@/components/ui";
import { buildPlan } from "@/lib/plan";
import { CATEGORY_META, fetchCatalog, inr, recommend } from "@/lib/shop";
import type { Product, ShopCategory } from "@/lib/shop";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

/** Square product image, or a quiet placeholder tile until the partner API supplies one. */
function ProductImage({ p, size }: { p: Product; size: number }) {
  const meta = CATEGORY_META[p.category];
  if (p.image) return <Image source={{ uri: p.image }} style={{ width: size, height: size, borderRadius: 12 }} resizeMode="cover" />;
  return (
    <View style={[styles.tile, { width: size, height: size }]}>
      <Icon name={meta.icon} size={size * 0.3} color={colors.textDim} />
      <Text style={styles.tileBrand} numberOfLines={1}>{p.brand.toUpperCase()}</Text>
    </View>
  );
}

export default function ShopScreen() {
  const { state, today, latestScan } = useStore();
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [cat, setCat] = useState<ShopCategory | "all">("all");
  useEffect(() => {
    fetchCatalog().then(setCatalog).catch(() => undefined);
  }, []);

  const face = state.faces?.length ? state.faces[state.faces.length - 1] : null;
  const recs = useMemo(() => {
    const plan = state.profile ? buildPlan(state.profile, latestScan?.metrics ?? null, today, latestScan?.date ?? null, new Date(), state.health) : null;
    return recommend(catalog, { plan, face, health: state.health, headForwardDeg: latestScan?.metrics.headForwardDeg, sleepHours: today.sleepHours || undefined });
  }, [catalog, state.profile, state.health, latestScan, today, face]);
  const shown = cat === "all" ? recs : recs.filter((r) => r.product.category === cat);
  const cats = (Object.keys(CATEGORY_META) as ShopCategory[]).filter((c) => recs.some((r) => r.product.category === c));
  const based = [latestScan ? "body scan" : null, face ? "face scan" : null, state.health?.conditions.length ? "health records" : null].filter(Boolean);

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Recommended for you</Label>
        <Pressable hitSlop={12} onPress={() => router.back()}>
          <Icon name="close" size={20} />
        </Pressable>
      </Row>
      <H1>Picked for your body</H1>
      <Body dim style={{ fontSize: 13 }}>
        {based.length ? `Matched to your ${based.join(", ")}.` : "Scan your body and face for sharper picks."} Prices and stock come from the store.
      </Body>

      {!latestScan || !face ? (
        <View>
          {!latestScan ? <ListRow icon="scan" title="Scan your body" detail="Shape, posture and goal" onPress={() => router.push("/scan")} /> : null}
          {!face ? <ListRow icon="face" title="Scan your face" detail="Skin type, dark circles, tiredness" onPress={() => router.push("/face")} /> : null}
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0 }}>
        {(["all", ...cats] as const).map((c) => {
          const on = cat === c;
          return (
            <Pressable key={c} onPress={() => setCat(c)} style={[styles.chip, on && styles.chipOn]}>
              <Text style={[styles.chipText, on && { color: colors.onAccent }]}>{c === "all" ? "All" : CATEGORY_META[c].label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View>
        {shown.map(({ product: p, reason }) => (
          <View key={p.id} style={styles.card}>
            <ProductImage p={p} size={92} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontFamily: fonts.mono, fontSize: 9.5, letterSpacing: 1, color: colors.textDim }}>{p.brand.toUpperCase()}</Text>
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 15, color: colors.text }}>{p.name}</Text>
              <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, lineHeight: 17, color: colors.accent2 }}>{reason}</Text>
              {p.askDoctor ? <Text style={{ fontFamily: fonts.sans, fontSize: 11.5, color: colors.warn }}>Check with your doctor before starting</Text> : null}
              <Row style={{ justifyContent: "space-between", marginTop: 4 }}>
                <Row gap={8} style={{ alignItems: "baseline" }}>
                  <Text style={{ fontFamily: fonts.serif, fontSize: 20, color: colors.text }}>{inr(p.priceInr)}</Text>
                  <Row gap={3}>
                    <Icon name="star" size={11} color={colors.warn} />
                    <Text style={{ fontFamily: fonts.mono, fontSize: 11, color: colors.textDim }}>{p.rating.toFixed(1)}</Text>
                  </Row>
                </Row>
                <Pressable onPress={() => Linking.openURL(p.affiliateUrl)} style={({ pressed }) => [styles.buy, pressed && { opacity: 0.7 }]}>
                  <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.onAccent }}>Buy</Text>
                  <Icon name="external" size={13} color={colors.onAccent} />
                </Pressable>
              </Row>
            </View>
          </View>
        ))}
        {!shown.length ? <Body dim>Nothing matched yet. Scan your body or face to get picks.</Body> : null}
      </View>

      <Text style={{ fontFamily: fonts.sans, fontSize: 11, lineHeight: 15, color: colors.textFaint }}>
        BodyVerse earns a small commission when you buy through these links, at no extra cost to you. We never recommend prescription medicine; supplements are suggestions to discuss with your doctor.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tile: { borderRadius: 12, backgroundColor: colors.cardHi, alignItems: "center", justifyContent: "center", gap: 6 },
  tileBrand: { fontFamily: fonts.mono, fontSize: 8, letterSpacing: 1, color: colors.textDim, paddingHorizontal: 6 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.text, borderColor: colors.text },
  chipText: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.text },
  card: { flexDirection: "row", gap: 14, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  buy: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.accent, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
});
