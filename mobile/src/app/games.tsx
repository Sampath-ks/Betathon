/**
 * Four short cognitive drills. They train working memory, inhibition and processing
 * speed; scores rise with practice. Framed honestly: practice makes you better at these
 * skills, not a guaranteed IQ gain.
 */
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import type { IconKey } from "@/components/Icon";
import { Body, Button, H1, H2, Label, Row, Screen } from "@/components/ui";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

type GameId = "memory" | "stroop" | "math" | "nback";
const GAMES: { id: GameId; icon: IconKey; title: string; trains: string; how: string }[] = [
  { id: "memory", icon: "grid", title: "Pattern memory", trains: "Visual working memory", how: "Tiles flash. Tap the same ones. Each round adds a tile." },
  { id: "stroop", icon: "color", title: "Colour clash", trains: "Attention and impulse control", how: "Tap the INK colour, not the word. 30 seconds." },
  { id: "math", icon: "math", title: "Quick maths", trains: "Processing speed", how: "Solve as many as you can in 45 seconds." },
  { id: "nback", icon: "layers", title: "2-back", trains: "Working memory (the one with research behind it)", how: "Tap Match when the letter is the same as two letters ago." },
];

const tap = () => Haptics.selectionAsync().catch(() => undefined);
const good = () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
const bad = () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
const rnd = (n: number) => Math.floor(Math.random() * n);

/** Counts down once from mount; the game components remount for each play. */
function useCountdown(seconds: number, onEnd: () => void) {
  const [left, setLeft] = useState(seconds);
  const end = useEffectEvent(onEnd);
  useEffect(() => {
    const endsAt = Date.now() + seconds * 1000;
    const t = setInterval(() => {
      const r = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setLeft(r);
      if (r === 0) {
        clearInterval(t);
        end();
      }
    }, 200);
    return () => clearInterval(t);
  }, [seconds]);
  return left;
}

// ---------------------------------------------------------------- pattern memory
function makeRound(level: number, id: number) {
  const size = level >= 8 ? 5 : level >= 5 ? 4 : 3;
  const cells = new Set<number>();
  while (cells.size < level) cells.add(rnd(size * size));
  return { id, level, size, target: [...cells] };
}

function MemoryGame({ onDone }: { onDone: (score: number) => void }) {
  const [level, setLevel] = useState(3);
  const [round, setRound] = useState(() => makeRound(3, 0));
  const [picked, setPicked] = useState<number[]>([]);
  const [showing, setShowing] = useState(true);
  const [lives, setLives] = useState(2);
  const { size, target } = round;

  // Each new round flashes its tiles, then hands over to the player.
  useEffect(() => {
    const t = setTimeout(() => setShowing(false), 900 + round.level * 120);
    return () => clearTimeout(t);
  }, [round]);
  const newRound = (lvl: number) => {
    setRound(makeRound(lvl, round.id + 1));
    setPicked([]);
    setShowing(true);
  };

  const press = (i: number) => {
    if (showing || picked.includes(i)) return;
    if (!target.includes(i)) {
      bad();
      if (lives <= 1) return onDone(level - 1);
      setLives(lives - 1);
      setTimeout(() => newRound(level), 400);
      setPicked([...picked, i]);
      return;
    }
    tap();
    const next = [...picked, i];
    setPicked(next);
    if (next.filter((x) => target.includes(x)).length === target.length) {
      good();
      setLevel(level + 1);
      setTimeout(() => newRound(level + 1), 500);
    }
  };

  const cell = Math.floor(300 / size) - 8;
  return (
    <View style={{ gap: 14, alignItems: "center" }}>
      <Row style={{ alignSelf: "stretch", justifyContent: "space-between" }}>
        <Label>Level {level - 2}</Label>
        <Label>{showing ? "Watch" : "Your turn"} · {lives} {lives === 1 ? "life" : "lives"}</Label>
      </Row>
      <View style={{ width: 300, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {Array.from({ length: size * size }, (_, i) => {
          const lit = (showing && target.includes(i)) || (picked.includes(i) && target.includes(i));
          const wrong = picked.includes(i) && !target.includes(i);
          return (
            <Pressable
              key={`${size}-${i}`}
              onPress={() => press(i)}
              style={{ width: cell, height: cell, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: wrong ? colors.bad : lit ? colors.accent2 : colors.card }}
            />
          );
        })}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- stroop
const INKS = [
  { name: "RED", c: "#B03A2E" },
  { name: "GREEN", c: "#4E7A4A" },
  { name: "BLUE", c: "#3F5F8A" },
  { name: "YELLOW", c: "#C49A2A" },
];
/** Mostly mismatched word/ink pairs: that is where the training effect is. */
function makeStroop() {
  let n = { word: rnd(4), ink: rnd(4) };
  while (n.word === n.ink && Math.random() < 0.75) n = { word: rnd(4), ink: rnd(4) };
  return n;
}
function StroopGame({ onDone }: { onDone: (score: number) => void }) {
  const [q, setQ] = useState(makeStroop);
  const [right, setRight] = useState(0);
  const [wrong, setWrong] = useState(0);
  const left = useCountdown(30, () => onDone(Math.max(0, right - wrong)));
  const answer = (i: number) => {
    if (i === q.ink) { tap(); setRight((r) => r + 1); } else { bad(); setWrong((w) => w + 1); }
    setQ(makeStroop());
  };
  return (
    <View style={{ gap: 20 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>{left}s</Label>
        <Label>{right} right · {wrong} wrong</Label>
      </Row>
      <Text style={{ textAlign: "center", fontFamily: fonts.sansBold, fontSize: 52, color: INKS[q.ink].c, paddingVertical: 30 }}>{INKS[q.word].name}</Text>
      <Row gap={10} style={{ flexWrap: "wrap" }}>
        {INKS.map((ink, i) => (
          <Pressable key={ink.name} onPress={() => answer(i)} style={[styles.answer, { borderColor: ink.c }]}>
            <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: ink.c }} />
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 15, color: colors.text }}>{ink.name.toLowerCase()}</Text>
          </Pressable>
        ))}
      </Row>
    </View>
  );
}

// ---------------------------------------------------------------- quick maths
function MathGame({ onDone }: { onDone: (score: number) => void }) {
  const [solved, setSolved] = useState(0);
  const make = (lvl: number) => {
    const big = 5 + lvl * 3;
    const op = rnd(lvl > 4 ? 3 : 2);
    let a = rnd(big) + 2, b = rnd(big) + 2, ans: number, text: string;
    if (op === 0) { ans = a + b; text = `${a} + ${b}`; }
    else if (op === 1) { if (b > a) [a, b] = [b, a]; ans = a - b; text = `${a} − ${b}`; }
    else { a = rnd(11) + 2; b = rnd(9) + 2; ans = a * b; text = `${a} × ${b}`; }
    const opts = new Set([ans]);
    while (opts.size < 4) opts.add(Math.max(0, ans + (rnd(9) - 4) || ans + 5));
    return { text, ans, opts: [...opts].sort(() => Math.random() - 0.5) };
  };
  const [q, setQ] = useState(() => make(0));
  const left = useCountdown(45, () => onDone(solved));
  const answer = (v: number) => {
    if (v === q.ans) { tap(); setSolved((s) => s + 1); setQ(make(solved + 1)); } else { bad(); setQ(make(solved)); }
  };
  return (
    <View style={{ gap: 20 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>{left}s</Label>
        <Label>{solved} solved</Label>
      </Row>
      <Text style={{ textAlign: "center", fontFamily: fonts.serif, fontSize: 56, color: colors.text, paddingVertical: 24 }}>{q.text}</Text>
      <Row gap={10} style={{ flexWrap: "wrap" }}>
        {q.opts.map((o) => (
          <Pressable key={o} onPress={() => answer(o)} style={styles.answer}>
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 22, color: colors.text }}>{o}</Text>
          </Pressable>
        ))}
      </Row>
    </View>
  );
}

// ---------------------------------------------------------------- 2-back
const LETTERS = "BCDFGHKLMNPRST";
function NBackGame({ onDone }: { onDone: (score: number) => void }) {
  const TOTAL = 24;
  const [seq, setSeq] = useState<string[]>([]);
  const [hits, setHits] = useState(0);
  const [errors, setErrors] = useState(0);
  const [answered, setAnswered] = useState(false);
  const state = useRef({ seq: [] as string[], answered: false, hits: 0, errors: 0 });
  const finish = useEffectEvent((score: number) => onDone(score));

  useEffect(() => {
    const t = setInterval(() => {
      const s = state.current;
      // A missed match counts as an error.
      const n = s.seq.length;
      if (n >= 3 && !s.answered && s.seq[n - 1] === s.seq[n - 3]) { s.errors++; setErrors(s.errors); }
      if (n >= TOTAL) {
        clearInterval(t);
        finish(Math.max(0, Math.round(((s.hits - s.errors * 0.5) / Math.max(1, s.hits + s.errors)) * 100)));
        return;
      }
      const match = n >= 2 && Math.random() < 0.33;
      const next = match ? s.seq[n - 2] : LETTERS[rnd(LETTERS.length)];
      s.seq = [...s.seq, next];
      s.answered = false;
      setSeq(s.seq);
      setAnswered(false);
    }, 2200);
    return () => clearInterval(t);
  }, []);

  const press = () => {
    const s = state.current;
    const n = s.seq.length;
    if (s.answered || n < 3) return;
    s.answered = true;
    setAnswered(true);
    if (s.seq[n - 1] === s.seq[n - 3]) { good(); s.hits++; setHits(s.hits); } else { bad(); s.errors++; setErrors(s.errors); }
  };

  const cur = seq[seq.length - 1];
  return (
    <View style={{ gap: 20 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>{seq.length}/{TOTAL}</Label>
        <Label>{hits} hits · {errors} misses</Label>
      </Row>
      <View style={styles.letterBox}>
        <Text key={seq.length} style={{ fontFamily: fonts.serif, fontSize: 96, color: colors.text }}>{cur ?? "·"}</Text>
      </View>
      <Button title={answered ? "Got it" : "Match"} onPress={press} />
      <Body dim style={{ fontSize: 13, textAlign: "center" }}>Same as two letters back? Tap Match. Otherwise do nothing.</Body>
    </View>
  );
}

// ---------------------------------------------------------------- hub
export default function GamesScreen() {
  const { state, recordGame } = useStore();
  const brain = state.brain ?? {};
  const [playing, setPlaying] = useState<GameId | null>(null);
  const [result, setResult] = useState<{ id: GameId; score: number; best: boolean } | null>(null);

  // Games call this through useEffectEvent, so a new function each render is fine.
  const finish = (id: GameId) => (score: number) => {
    const best = score > (brain[id]?.best ?? 0);
    recordGame(id, score);
    if (best) good();
    setResult({ id, score, best });
    setPlaying(null);
  };

  const game = GAMES.find((g) => g.id === playing);
  const units: Record<GameId, string> = { memory: "level", stroop: "points", math: "solved", nback: "% accuracy" };
  const trained = Object.values(brain).reduce((a, b) => a + b.plays, 0);

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Brain games</Label>
        <Pressable hitSlop={12} onPress={() => (playing ? setPlaying(null) : router.back())}>
          <Icon name="close" size={20} />
        </Pressable>
      </Row>

      {game ? (
        <View style={{ gap: 16 }}>
          <H1>{game.title}</H1>
          <Body dim style={{ fontSize: 13 }}>{game.how}</Body>
          {game.id === "memory" && <MemoryGame onDone={finish("memory")} />}
          {game.id === "stroop" && <StroopGame onDone={finish("stroop")} />}
          {game.id === "math" && <MathGame onDone={finish("math")} />}
          {game.id === "nback" && <NBackGame onDone={finish("nback")} />}
        </View>
      ) : (
        <>
          <H1>Train your brain</H1>
          <Body dim style={{ fontSize: 13 }}>
            Five minutes a day. These train memory, focus and speed, and your scores will climb. Sleep, exercise and reading do more for raw intelligence than any game, so do those too.
          </Body>
          {result ? (
            <View style={styles.result}>
              <Label>{GAMES.find((g) => g.id === result.id)!.title}</Label>
              <Text style={{ fontFamily: fonts.serif, fontSize: 40, color: result.best ? colors.accent : colors.text }}>
                {result.score} <Text style={{ fontSize: 16, color: colors.textDim }}>{units[result.id]}</Text>
              </Text>
              <Body dim style={{ fontSize: 13 }}>{result.best ? "New personal best." : `Best: ${brain[result.id]?.best ?? result.score}`}</Body>
            </View>
          ) : null}
          <View>
            {GAMES.map((g) => (
              <Pressable key={g.id} onPress={() => { setResult(null); setPlaying(g.id); }} style={styles.row}>
                <View style={styles.icon}>
                  <Icon name={g.icon} size={18} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: fonts.sansMedium, fontSize: 16, color: colors.text }}>{g.title}</Text>
                  <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>{g.trains}</Text>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={{ fontFamily: fonts.serif, fontSize: 22, color: colors.text }}>{brain[g.id]?.best ?? "–"}</Text>
                  <Text style={{ fontFamily: fonts.mono, fontSize: 9, color: colors.textDim }}>BEST</Text>
                </View>
              </Pressable>
            ))}
          </View>
          <H2>{trained} sessions played</H2>
          <Button title="Play today's set" variant="ghost" onPress={() => { setResult(null); setPlaying(GAMES[trained % GAMES.length].id); }} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  answer: { flexBasis: "47%", flexGrow: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingVertical: 18, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  letterBox: { height: 180, alignItems: "center", justifyContent: "center", borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  icon: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  result: { gap: 4, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
});
