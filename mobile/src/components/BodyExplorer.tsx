import { router } from "expo-router";
import { Check, MessageCircle, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { AnatomyReveal } from "@/components/AnatomyReveal";
import { Body3D } from "@/components/Body3D";
import { Label, Row } from "@/components/ui";
import { bodyCtx, LAYER_LABEL, LAYERS, PART_BY_ID, PARTS, partStatus } from "@/lib/body-parts";
import type { BodyCtx, BodyLayer, BodyPart, Mood } from "@/lib/body-parts";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import type { DayLog } from "@/lib/types";

const MOOD_TEXT: Record<Mood, string> = { happy: "Happy", okay: "Okay", strained: "Needs care" };
const MOOD_COLOR: Record<Mood, string> = { happy: colors.good, okay: colors.textDim, strained: colors.warn };

function LayerChips({ value, onChange }: { value: BodyLayer; onChange: (l: BodyLayer) => void }) {
  return (
    <Row gap={0} style={{ backgroundColor: colors.bgSoft, borderRadius: 22, padding: 4, alignSelf: "stretch" }}>
      {LAYERS.map((l) => {
        const on = l === value;
        return (
          <Pressable
            key={l}
            onPress={() => onChange(l)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={{ flex: 1, paddingVertical: 9, alignItems: "center", borderRadius: 18, backgroundColor: on ? colors.text : "transparent" }}
          >
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: on ? colors.onAccent : colors.textDim }}>{LAYER_LABEL[l]}</Text>
          </Pressable>
        );
      })}
    </Row>
  );
}

function Section({ title, items, color = colors.text }: { title: string; items: string[]; color?: string }) {
  if (!items.length) return null;
  return (
    <View style={{ gap: 5 }}>
      <Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.2, color: colors.textDim }}>{title.toUpperCase()}</Text>
      {items.map((t) => (
        <Row key={t} gap={8} style={{ alignItems: "flex-start" }}>
          <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: color, marginTop: 8 }} />
          <Text style={{ flex: 1, fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.text }}>{t}</Text>
        </Row>
      ))}
    </View>
  );
}

function PartCard({ part, ctx, onClose }: { part: BodyPart; ctx: BodyCtx; onClose: () => void }) {
  const { mood, reasons } = partStatus(part, ctx);
  return (
    <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 14, padding: 18, gap: 14 }}>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.2, color: colors.textDim }}>{LAYER_LABEL[part.layer].toUpperCase()}{part.aka ? ` · ${part.aka.toUpperCase()}` : ""}</Text>
          <Text style={{ fontFamily: fonts.serif, fontSize: 30, color: colors.text }}>{part.name}</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
          <X size={18} color={colors.textDim} strokeWidth={1.6} />
        </Pressable>
      </Row>

      <Row gap={8}>
        <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 3, backgroundColor: MOOD_COLOR[mood] }}>
          <Text style={{ fontFamily: fonts.monoMedium, fontSize: 10, letterSpacing: 1, color: colors.onAccent }}>{MOOD_TEXT[mood].toUpperCase()}</Text>
        </View>
        <Text style={{ fontFamily: fonts.sans, fontSize: 12, color: colors.textDim }}>{ctx.days > 1 ? `from your last ${ctx.days} days` : "from today"}</Text>
      </Row>
      {reasons.length ? (
        <View style={{ gap: 6 }}>
          {reasons.map((r) => (
            <Row key={r.text} gap={8}>
              {r.good ? <Check size={15} color={colors.good} strokeWidth={2} /> : <X size={15} color={colors.warn} strokeWidth={2} />}
              <Text style={{ flex: 1, fontFamily: fonts.sans, fontSize: 14, color: colors.text }}>{r.text.charAt(0).toUpperCase() + r.text.slice(1)}</Text>
            </Row>
          ))}
        </View>
      ) : (
        <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.textDim }}>Log a few days of sleep, steps and meals to see how your habits treat it.</Text>
      )}

      <Text style={{ fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.text }}>{part.does}</Text>
      <Section title="Facts" items={part.facts} color={colors.textFaint} />
      <Section title="Move" items={part.move} color={colors.good} />
      <Section title="Eat" items={part.eat} color={colors.good} />
      <Section title="Habits" items={part.habits} color={colors.good} />
      <Section title="What hurts it" items={part.hurts} color={colors.warn} />

      <Pressable
        onPress={() => router.push({ pathname: "/chat", params: { organ: part.system } })}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", paddingVertical: 10, paddingHorizontal: 14, borderRadius: 4, backgroundColor: pressed ? colors.cardHi : colors.bg, borderWidth: 1, borderColor: colors.border })}
      >
        <MessageCircle size={16} color={colors.accent} strokeWidth={1.7} />
        <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: colors.text }}>Ask your {part.name.toLowerCase()}</Text>
      </Pressable>
    </View>
  );
}

const ORDER: Record<string, number> = { organs: 0, muscle: 1, skeleton: 2, skin: 3 };

/** A short read of how your habits treat what's inside: organs first, a few names each. */
function MoodSummary({ moods, onPick }: { moods: Record<string, Mood>; onPick: (id: string) => void }) {
  const group = (m: Mood) =>
    PARTS.filter((p) => p.layer !== "skin" && moods[p.id] === m).sort((a, b) => ORDER[a.layer] - ORDER[b.layer]);
  const care = group("strained");
  const happy = group("happy");
  const rows: { mood: Mood; title: string; items: BodyPart[] }[] = [
    { mood: "strained", title: `${care.length} need care`, items: care.slice(0, 5) },
    { mood: "happy", title: `${happy.length} doing well`, items: happy.slice(0, 5) },
  ];
  return (
    <View style={{ gap: 12, padding: 16, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ fontFamily: fonts.serif, fontSize: 24, color: colors.text }}>Inside you</Text>
      {rows.map((row) =>
        row.items.length ? (
          <View key={row.mood} style={{ gap: 8 }}>
            <Row gap={6}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: MOOD_COLOR[row.mood] }} />
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 13, color: colors.textDim }}>{row.title}</Text>
            </Row>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {row.items.map((p) => (
                <Pressable
                  key={p.id}
                  onPress={() => onPick(p.id)}
                  style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: pressed ? colors.cardHi : colors.bg, borderWidth: 1, borderColor: colors.border })}
                >
                  <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.text }}>{p.name}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null,
      )}
    </View>
  );
}

/** The Body tab hero: a 3D body you can turn, hold to see inside, and tap for what each part needs. */
export function BodyExplorer({ day }: { day: DayLog }) {
  const { width } = useWindowDimensions();
  const { history, state } = useStore();
  const [layer, setLayer] = useState<BodyLayer>("skin");
  const [selected, setSelected] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [touched, setTouched] = useState(false);

  const ctx = useMemo(() => bodyCtx(history, state.health), [history, state.health]);
  const moods = useMemo(() => Object.fromEntries(PARTS.map((p) => [p.id, partStatus(p, ctx).mood])), [ctx]);
  const names = useMemo(() => Object.fromEntries(PARTS.map((p) => [p.id, p.name])), []);
  const part = selected ? PART_BY_ID[selected] : null;

  const h = Math.round(Math.min(width * 1.22, 540));
  const pick = (id: string | null) => {
    setSelected(id);
    if (id && PART_BY_ID[id]) setLayer(PART_BY_ID[id].layer);
  };

  if (failed) {
    return (
      <View style={{ alignItems: "center", gap: 12 }}>
        <AnatomyReveal width={Math.min(width * 0.66, 300)} holdToReveal day={day} />
        <Label style={{ textAlign: "center" }}>Hold the body to look inside</Label>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={{ height: h, marginHorizontal: -20 }}>
        <Body3D
          height={h}
          layer={layer}
          selected={selected}
          moods={moods}
          names={names}
          onLayer={(l) => { setLayer(l); setTouched(true); }}
          onSelect={(id) => { setSelected(id); setTouched(true); }}
          onFail={() => setFailed(true)}
          onReady={() => setReady(true)}
        />
        {!ready ? (
          <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 10 }}>
            <AnatomyReveal width={Math.min(width * 0.5, 240)} interactive={false} />
          </View>
        ) : !touched ? (
          <View pointerEvents="none" style={{ position: "absolute", bottom: 14, alignSelf: "center", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: "rgba(247,243,239,0.92)", borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>Hold to look inside</Text>
          </View>
        ) : null}
      </View>
      <LayerChips value={layer} onChange={(l) => { setLayer(l); if (part && part.layer !== l) setSelected(null); }} />
      {part ? <PartCard part={part} ctx={ctx} onClose={() => setSelected(null)} /> : <MoodSummary moods={moods} onPick={pick} />}
    </View>
  );
}
