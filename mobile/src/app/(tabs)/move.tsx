import * as Location from "expo-location";
import { useFocusEffect } from "expo-router";
import { Pedometer } from "expo-sensors";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, Text, View, useWindowDimensions } from "react-native";
import { Icon } from "@/components/Icon";
import { RouteMap } from "@/components/RouteMap";
import { Body, Button, H1, Label, Row, Screen } from "@/components/ui";
import { dateKey } from "@/lib/demo";
import { clock } from "@/lib/engine";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import {
  appendPoints, distance, isTracking, loadTrack, loadWalks, movingMinutes, pathMeters, saveWalk, segments,
  startTracking, stopTracking, walkKcal,
} from "@/lib/track";
import type { TrackPoint, Walk } from "@/lib/track";

function Stat({ value, unit, label }: { value: string; unit?: string; label: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontFamily: fonts.serif, fontSize: 28, color: colors.text }}>
        {value}
        {unit ? <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.textDim }}> {unit}</Text> : null}
      </Text>
      <Text style={{ fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1, color: colors.textDim }}>{label.toUpperCase()}</Text>
    </View>
  );
}

const hm = (t: number) => {
  const d = new Date(t);
  return clock(d.getHours() + d.getMinutes() / 60);
};
const km = (m: number) => (m / 1000).toFixed(m < 10000 ? 2 : 1);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function MoveScreen() {
  const { state, today, history } = useStore();
  const { width } = useWindowDimensions();
  const weight = state.profile?.weightKg ?? 65;
  const [dayOffset, setDayOffset] = useState(0); // 0 today, 1 yesterday
  const [points, setPoints] = useState<TrackPoint[]>([]);
  const [me, setMe] = useState<[number, number] | null>(null);
  const [tracking, setTracking] = useState(false);
  const [walks, setWalks] = useState<Walk[]>([]);

  // Walk mode
  const [walk, setWalk] = useState<{ start: number; points: TrackPoint[]; steps: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const walkRef = useRef(walk);
  walkRef.current = walk;

  const day = dateKey(new Date(Date.now() - dayOffset * 86400000));
  const dayLog = dayOffset === 0 ? today : history.find((d) => d.date === day);

  const reload = useCallback(async () => {
    setPoints(await loadTrack(day));
    setTracking(await isTracking());
    setWalks(await loadWalks());
  }, [day]);

  // Live position + recording while this tab is open (works even without all-day tracking).
  useFocusEffect(
    useCallback(() => {
      let sub: Location.LocationSubscription | null = null;
      let cancelled = false;
      reload();
      (async () => {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || cancelled) return;
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, distanceInterval: 8, timeInterval: 4000 },
          async (loc) => {
            setMe([loc.coords.latitude, loc.coords.longitude]);
            if (walkRef.current && (loc.coords.accuracy ?? 0) <= 40) {
              const p: TrackPoint = [loc.coords.latitude, loc.coords.longitude, loc.timestamp];
              setWalk((w) => {
                if (!w) return w;
                const prev = w.points[w.points.length - 1];
                return !prev || distance(prev, p) >= 5 ? { ...w, points: [...w.points, p] } : w;
              });
            }
            if (dayOffset === 0) {
              await appendPoints([loc]);
              setPoints(await loadTrack(dateKey()));
            }
          },
        );
        if (cancelled) sub.remove();
      })();
      return () => {
        cancelled = true;
        sub?.remove();
      };
    }, [reload, dayOffset]),
  );

  // Walk timer and step counter
  useEffect(() => {
    if (!walk) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    const steps = Pedometer.watchStepCount((r) => setWalk((w) => (w ? { ...w, steps: r.steps } : w)));
    return () => {
      clearInterval(t);
      steps.remove();
    };
    // Only (re)subscribe when a walk starts or ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walk === null]);

  const toggleTracking = async (on: boolean) => {
    if (!on) {
      await stopTracking();
      setTracking(false);
      return;
    }
    const r = await startTracking();
    if (r === "denied")
      Alert.alert(
        "Location needed all the time",
        "To map your whole day, allow location \"All the time\" for BodyVerse. You can still map walks with the app open.",
        [{ text: "OK" }],
      );
    setTracking(await isTracking());
  };

  const startWalk = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return Alert.alert("Location is off", "Allow location to map your walk.");
    setNow(Date.now());
    setWalk({ start: Date.now(), points: me ? [[me[0], me[1], Date.now()]] : [], steps: 0 });
  };

  const finishWalk = async () => {
    const w = walkRef.current;
    setWalk(null);
    if (!w) return;
    const meters = pathMeters(w.points);
    if (meters < 50 && w.steps < 50) return;
    await saveWalk({ id: String(w.start), start: w.start, end: Date.now(), points: w.points, steps: w.steps, meters });
    setWalks(await loadWalks());
  };

  const segs = useMemo(() => segments(points), [points]);
  const meters = useMemo(() => pathMeters(points), [points]);
  const moving = useMemo(() => movingMinutes(points), [points]);
  const steps = dayLog?.steps ?? 0;

  const walkMeters = walk ? pathMeters(walk.points) : 0;
  const walkSecs = walk ? (now - walk.start) / 1000 : 0;
  const pace = walkMeters > 50 ? walkSecs / (walkMeters / 1000) : 0;

  const mapSegs = walk ? [...segs, walk.points] : segs;

  return (
    <Screen>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <View style={{ gap: 4 }}>
          <Label>Where you moved</Label>
          <H1>Move</H1>
        </View>
        <Row gap={0} style={styles.seg}>
          {["Today", "Yesterday"].map((t, i) => (
            <Pressable key={t} onPress={() => setDayOffset(i)} disabled={!!walk} style={[styles.segBtn, dayOffset === i && { backgroundColor: colors.text }]}>
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12.5, color: dayOffset === i ? colors.bg : colors.text }}>{t}</Text>
            </Pressable>
          ))}
        </Row>
      </Row>

      <RouteMap segments={mapSegs} me={dayOffset === 0 ? me : null} follow={!!walk} height={width * 0.95} />

      {walk ? (
        <View style={{ gap: 14 }}>
          <Row>
            <Stat value={mmss(walkSecs)} label="time" />
            <Stat value={km(walkMeters)} unit="km" label="distance" />
          </Row>
          <Row>
            <Stat value={walk.steps.toLocaleString()} label="steps" />
            <Stat value={pace ? mmss(pace) : "–"} unit="/km" label="pace" />
            <Stat value={`${walkKcal(walkMeters, weight)}`} unit="kcal" label="burned" />
          </Row>
          <Button title="Finish walk" onPress={finishWalk} />
        </View>
      ) : (
        <>
          <Row>
            <Stat value={steps.toLocaleString()} label="steps" />
            <Stat value={km(meters)} unit="km" label="mapped" />
            <Stat value={`${moving}`} unit="min" label="moving" />
            <Stat value={`${walkKcal(meters, weight)}`} unit="kcal" label="burned" />
          </Row>
          {dayOffset === 0 ? <Button title="Start a walk" onPress={startWalk} /> : null}
        </>
      )}

      {!walk ? (
        <>
          <Row gap={14} style={styles.row}>
            <Icon name="place" size={18} color={colors.textDim} />
            <View style={{ flex: 1 }}>
              <Body>Map my whole day</Body>
              <Text style={styles.sub}>
                {tracking ? "On · records even when the app is closed" : "Off · only maps while this screen is open"}
              </Text>
            </View>
            <Switch value={tracking} onValueChange={toggleTracking} trackColor={{ true: colors.text, false: colors.border }} thumbColor={colors.card} />
          </Row>

          {segs.length ? (
            <View>
              <Label>Outings {dayOffset === 0 ? "today" : "yesterday"}</Label>
              {segs
                .filter((s) => s.length > 1)
                .map((s) => (
                  <Row key={s[0][2]} gap={14} style={styles.row}>
                    <Text style={styles.time}>{hm(s[0][2])}</Text>
                    <Text style={{ flex: 1, fontFamily: fonts.sans, fontSize: 14.5, color: colors.text }}>
                      {km(pathMeters(s))} km · {Math.max(1, Math.round((s[s.length - 1][2] - s[0][2]) / 60000))} min
                    </Text>
                  </Row>
                ))}
            </View>
          ) : (
            <Body dim style={{ fontSize: 13.5 }}>
              {dayOffset === 0
                ? "No route yet. Start a walk, or turn on \"Map my whole day\" and just go about your day."
                : "Nothing was mapped yesterday."}
            </Body>
          )}

          {walks.length ? (
            <View>
              <Label>Recent walks</Label>
              {walks.slice(0, 6).map((w) => (
                <Row key={w.id} gap={14} style={styles.row}>
                  <Text style={styles.time}>{new Date(w.start).toLocaleDateString([], { day: "numeric", month: "short" })}</Text>
                  <Text style={{ flex: 1, fontFamily: fonts.sans, fontSize: 14.5, color: colors.text }}>
                    {km(w.meters)} km · {w.steps.toLocaleString()} steps · {Math.round((w.end - w.start) / 60000)} min
                  </Text>
                </Row>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  seg: { borderWidth: 1, borderColor: colors.text, borderRadius: 8, overflow: "hidden" },
  segBtn: { paddingHorizontal: 12, paddingVertical: 7 },
  row: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, alignItems: "center" },
  sub: { fontFamily: fonts.sans, fontSize: 12, color: colors.textDim },
  time: { fontFamily: fonts.mono, fontSize: 11.5, color: colors.textDim, width: 56 },
});
