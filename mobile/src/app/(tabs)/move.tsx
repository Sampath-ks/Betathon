import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { router, useFocusEffect } from "expo-router";
import { ChevronLeft, LocateFixed, Trash2 } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, StyleSheet, Switch, Text, View, useWindowDimensions } from "react-native";
import { Icon } from "@/components/Icon";
import { Metric, RoundControl, Splits, TYPE_ICON, TypeSelector, fmtDuration, fmtKm, fmtRate, rateLabel } from "@/components/MoveKit";
import { MoveSummary } from "@/components/MoveSummary";
import type { SummaryData } from "@/components/MoveSummary";
import { RouteMap } from "@/components/RouteMap";
import { Body, Button, H1, Hairline, Label, ListRow, Row, Screen } from "@/components/ui";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import {
  ACTIVITY_LABEL, activityElapsedSec, activityKcal, activityMovingSec, activityTitle, activityType, appendPoints,
  deleteWalk, discardRecording, finishRecording, getRecording, isTracking, loadTrack, loadWalkPoints, loadWalks,
  movingMinutes, pathMeters, pauseRecording, restoreRecording, resumeRecording, saveRecording, segments,
  startRecording, startTracking, stopTracking, subscribeRecording, walkSegments,
} from "@/lib/track";
import type { ActivityType, Recording, TrackPoint, Walk } from "@/lib/track";

const haptic = {
  start: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
  pause: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined),
  auto: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined),
  finish: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
};

function GpsBadge({ accuracy }: { accuracy: number | null }) {
  const weak = accuracy == null || accuracy > 25;
  return (
    <Row gap={6}>
      <LocateFixed size={14} color={weak ? colors.warn : colors.good} strokeWidth={1.6} />
      <Text style={{ fontFamily: fonts.mono, fontSize: 10.5, letterSpacing: 1, color: colors.textDim }}>
        {accuracy == null ? "NO GPS" : weak ? `WEAK GPS ${Math.round(accuracy)} M` : `GPS ${Math.round(accuracy)} M`}
      </Text>
    </Row>
  );
}

function summaryOfRecording(r: Recording, weight: number): SummaryData {
  return {
    title: activityTitle(r.type, r.start),
    type: r.type,
    start: r.start,
    segments: r.segments,
    meters: r.meters,
    movingSec: r.movingSec,
    elapsedSec: r.elapsedSec,
    kcal: activityKcal(r.type, r.meters, r.movingSec, weight),
    steps: r.steps,
    elevGain: r.elevGain,
    splits: r.splits,
  };
}

function summaryOfWalk(w: Walk, points: TrackPoint[], weight: number): SummaryData {
  const type = activityType(w);
  const movingSec = activityMovingSec(w);
  return {
    title: activityTitle(type, w.start),
    type,
    start: w.start,
    segments: walkSegments(points, w.breaks),
    meters: w.meters,
    movingSec,
    elapsedSec: activityElapsedSec(w),
    kcal: w.kcal ?? activityKcal(type, w.meters, movingSec, weight),
    steps: w.steps,
    elevGain: w.elevGain,
    splits: w.splits ?? [],
  };
}

export default function MoveScreen() {
  const { state, today, todayKey } = useStore();
  const { width } = useWindowDimensions();
  const weight = state.profile?.weightKg ?? 65;
  const rec = useSyncExternalStore(subscribeRecording, getRecording);

  const [type, setType] = useState<ActivityType>("walk");
  const [here, setHere] = useState<{ p: [number, number]; acc: number | null } | null>(null);
  const [dayPts, setDayPts] = useState<TrackPoint[]>([]);
  const [tracking, setTracking] = useState(false);
  const [walks, setWalks] = useState<Walk[]>([]);
  const [open, setOpen] = useState<{ walk: Walk; points: TrackPoint[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    setDayPts(await loadTrack(todayKey));
    setTracking(await isTracking());
    setWalks(await loadWalks());
  }, [todayKey]);

  // A recording survives app restarts: bring back a draft, paused.
  useEffect(() => {
    void restoreRecording();
  }, []);

  // Where you are, while this tab is open. Also feeds today's track like before.
  useFocusEffect(
    useCallback(() => {
      let sub: Location.LocationSubscription | null = null;
      let cancelled = false;
      void reload();
      (async () => {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || cancelled) return;
        const last = await Location.getLastKnownPositionAsync().catch(() => null);
        if (last && !cancelled) setHere({ p: [last.coords.latitude, last.coords.longitude], acc: last.coords.accuracy });
        const s = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 5, timeInterval: 3000 }, async (loc) => {
          setHere({ p: [loc.coords.latitude, loc.coords.longitude], acc: loc.coords.accuracy });
          await appendPoints([loc]);
          setDayPts(await loadTrack(todayKey));
        });
        if (cancelled) s.remove();
        else sub = s;
      })();
      return () => {
        cancelled = true;
        sub?.remove();
      };
    }, [reload, todayKey]),
  );

  // A light tap when the recorder pauses or resumes on its own.
  const prevStatus = useRef(rec?.status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = rec?.status;
    if ((was === "recording" && rec?.status === "autopaused") || (was === "autopaused" && rec?.status === "recording")) void haptic.auto();
  }, [rec?.status]);

  const daySegs = useMemo(() => segments(dayPts), [dayPts]);
  const dayMeters = useMemo(() => pathMeters(dayPts), [dayPts]);
  const dayMoving = useMemo(() => movingMinutes(dayPts), [dayPts]);

  const start = async () => {
    const r = await startRecording(type, here?.p ?? null);
    if (r === "denied") {
      Alert.alert("Location is off", "Allow location for BodyVerse to record your route.");
      return;
    }
    void haptic.start();
  };
  const pause = () => {
    pauseRecording();
    void haptic.pause();
  };
  const resume = async () => {
    void haptic.pause();
    await resumeRecording();
  };
  const finish = async () => {
    await finishRecording();
    void haptic.finish();
  };
  const save = async () => {
    setBusy(true);
    await saveRecording(weight);
    setBusy(false);
    setWalks(await loadWalks());
  };
  const discard = () =>
    Alert.alert("Discard this activity?", "The route and stats will be deleted.", [
      { text: "Keep", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => void discardRecording() },
    ]);

  const openActivity = async (w: Walk) => setOpen({ walk: w, points: await loadWalkPoints(w) });
  const removeOpen = () => {
    const w = open?.walk;
    if (!w) return;
    Alert.alert("Delete this activity?", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          await deleteWalk(w.id);
          setOpen(null);
          setWalks(await loadWalks());
        },
      },
    ]);
  };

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
        "To map your whole day, allow location \"All the time\" for BodyVerse. Recording activities works without it.",
        [{ text: "OK" }],
      );
    setTracking(await isTracking());
  };

  const mapHeight = Math.round(width * 0.95);

  // ---- Finished: review, then save or discard --------------------------------------------
  if (rec?.status === "finished") {
    return (
      <Screen>
        <Label>Activity complete</Label>
        <MoveSummary data={summaryOfRecording(rec, weight)} mapHeight={Math.round(width * 0.8)} />
        <Button title="Save activity" onPress={save} loading={busy} />
        <Button title="Discard" variant="ghost" onPress={discard} disabled={busy} />
      </Screen>
    );
  }

  // ---- Viewing a saved activity -----------------------------------------------------------
  if (open && !rec) {
    return (
      <Screen>
        <Row style={{ justifyContent: "space-between" }}>
          <Pressable onPress={() => setOpen(null)} hitSlop={10} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, opacity: pressed ? 0.6 : 1 })}>
            <ChevronLeft size={18} color={colors.text} strokeWidth={1.6} />
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14, color: colors.text }}>Activities</Text>
          </Pressable>
          <Pressable onPress={removeOpen} hitSlop={10} accessibilityLabel="Delete activity" style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
            <Trash2 size={18} color={colors.textDim} strokeWidth={1.6} />
          </Pressable>
        </Row>
        <MoveSummary data={summaryOfWalk(open.walk, open.points, weight)} mapHeight={Math.round(width * 0.8)} />
      </Screen>
    );
  }

  // ---- Recording ----------------------------------------------------------------------------
  if (rec) {
    const rate = fmtRate(rec.type, rec.speed);
    const avg = fmtRate(rec.type, rec.movingSec > 0 ? rec.meters / rec.movingSec : 0);
    const splitSec = rec.splits.reduce((a, b) => a + b, 0);
    const statusText =
      rec.status === "recording" ? "Recording" : rec.status === "autopaused" ? "Auto-paused" : "Paused";
    const statusColor = rec.status === "recording" ? colors.accent : colors.warn;
    const I = TYPE_ICON[rec.type];
    return (
      <Screen>
        <Row style={{ justifyContent: "space-between" }}>
          <Row gap={8}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: statusColor }} />
            <Text style={styles.status}>{statusText.toUpperCase()}</Text>
            <Text style={[styles.status, { color: colors.textFaint }]}>·</Text>
            <I size={15} color={colors.textDim} strokeWidth={1.6} />
            <Text style={styles.status}>{ACTIVITY_LABEL[rec.type].toUpperCase()}</Text>
          </Row>
          <GpsBadge accuracy={rec.accuracy} />
        </Row>

        <RouteMap segments={rec.segments} me={rec.me ?? here?.p ?? null} accuracy={rec.accuracy} follow height={Math.round(width * 0.85)} />

        <View style={{ alignItems: "center", gap: 2, paddingTop: 4 }}>
          <Text style={styles.label}>Moving time</Text>
          <Text style={styles.hero}>{fmtDuration(rec.movingSec)}</Text>
        </View>
        <Hairline />
        <Row gap={0}>
          <Metric value={fmtKm(rec.meters)} unit="km" label="Distance" size={40} align="center" />
          <View style={styles.vrule} />
          <Metric value={rate.value} unit={rate.unit} label={rateLabel(rec.type)} size={40} align="center" />
        </Row>
        <Hairline />
        <Row gap={0}>
          <Metric value={avg.value} unit={avg.unit} label={`Avg ${rateLabel(rec.type).toLowerCase()}`} size={24} align="center" />
          <Metric value={fmtDuration(rec.elapsedSec)} label="Elapsed" size={24} align="center" />
          {rec.type === "ride" ? (
            <Metric value={`${activityKcal(rec.type, rec.meters, rec.movingSec, weight)}`} unit="kcal" label="Energy" size={24} align="center" />
          ) : (
            <Metric value={rec.steps.toLocaleString()} label="Steps" size={24} align="center" />
          )}
        </Row>

        {rec.status === "autopaused" ? (
          <Body dim style={{ textAlign: "center", fontSize: 13 }}>Paused while you are stopped. Resumes when you move.</Body>
        ) : null}

        <Row gap={36} style={{ justifyContent: "center", paddingVertical: 8 }}>
          {rec.status === "paused" ? (
            <>
              <RoundControl kind="resume" label="Resume" onPress={resume} />
              <RoundControl kind="finish" label="Finish" onPress={finish} />
            </>
          ) : (
            <RoundControl kind="pause" label="Pause" onPress={pause} />
          )}
        </Row>

        <View style={{ gap: 4 }}>
          <Label>Splits</Label>
          {rec.splits.length || rec.meters > 20 ? (
            <Splits type={rec.type} splits={rec.splits} partial={{ meters: rec.meters - rec.splits.length * 1000, sec: rec.movingSec - splitSec }} />
          ) : (
            <Body dim style={{ fontSize: 13 }}>Your time for each kilometre shows here.</Body>
          )}
        </View>
      </Screen>
    );
  }

  // ---- Ready to record ----------------------------------------------------------------------
  const todaySteps = today?.steps ?? 0;
  return (
    <Screen>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <View style={{ gap: 4 }}>
          <Label>Record an activity</Label>
          <H1>Move</H1>
        </View>
        <GpsBadge accuracy={here?.acc ?? null} />
      </Row>

      <RouteMap segments={[]} background={daySegs} me={here?.p ?? null} accuracy={here?.acc ?? null} height={mapHeight} />

      <TypeSelector value={type} onChange={setType} />

      <View style={{ alignItems: "center", paddingVertical: 4 }}>
        <RoundControl kind="start" label={`Start ${ACTIVITY_LABEL[type].toLowerCase()}`} onPress={start} size={84} />
      </View>

      <ListRow icon="workout" title="Workout tracking" detail="Curls and arm raises counted from motion, with an AI coach" onPress={() => router.push("/activity")} />

      <View>
        <Label>Your activities</Label>
        {walks.length ? (
          walks.slice(0, 30).map((w) => {
            const t = activityType(w);
            const TI = TYPE_ICON[t];
            const mv = activityMovingSec(w);
            const r = fmtRate(t, mv > 0 ? w.meters / mv : 0);
            const d = new Date(w.start);
            return (
              <Pressable key={w.id} onPress={() => void openActivity(w)} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
                <TI size={20} color={colors.textDim} strokeWidth={1.5} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <Text style={{ fontFamily: fonts.sansMedium, fontSize: 15, color: colors.text }}>{activityTitle(t, w.start)}</Text>
                    <Text style={styles.time}>{d.toLocaleDateString([], { day: "numeric", month: "short" })}</Text>
                  </Row>
                  <Row gap={16}>
                    <Text style={styles.mini}>
                      {fmtKm(w.meters)}
                      <Text style={styles.miniUnit}> km</Text>
                    </Text>
                    <Text style={styles.mini}>{fmtDuration(mv)}</Text>
                    <Text style={styles.mini}>
                      {r.value}
                      <Text style={styles.miniUnit}> {r.unit}</Text>
                    </Text>
                  </Row>
                </View>
                <Icon name="chevron" size={16} color={colors.textFaint} />
              </Pressable>
            );
          })
        ) : (
          <Body dim style={{ fontSize: 13.5, paddingVertical: 12 }}>No activities yet. Pick Walk, Run or Ride and press Start.</Body>
        )}
      </View>

      <View>
        <Label>All day</Label>
        <Row gap={14} style={styles.row}>
          <Icon name="place" size={18} color={colors.textDim} />
          <View style={{ flex: 1, gap: 2 }}>
            <Body>Map my whole day</Body>
            <Text style={styles.sub}>
              {tracking ? "On · records even when the app is closed" : "Off · maps only while this screen is open"}
            </Text>
          </View>
          <Switch value={tracking} onValueChange={toggleTracking} trackColor={{ true: colors.text, false: colors.border }} thumbColor={colors.card} />
        </Row>
        <Row gap={0} style={{ paddingTop: 12 }}>
          <Metric value={fmtKm(dayMeters)} unit="km" label="Mapped today" size={22} />
          <Metric value={`${dayMoving}`} unit="min" label="Moving" size={22} />
          <Metric value={todaySteps.toLocaleString()} label="Steps" size={22} />
        </Row>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  sub: { fontFamily: fonts.sans, fontSize: 12, color: colors.textDim },
  time: { fontFamily: fonts.mono, fontSize: 11, color: colors.textDim },
  mini: { fontFamily: fonts.serif, fontSize: 18, color: colors.text, fontVariant: ["tabular-nums"] },
  miniUnit: { fontFamily: fonts.sans, fontSize: 11.5, color: colors.textDim },
  status: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1.2, color: colors.textDim },
  label: { color: colors.textDim, fontSize: 10.5, letterSpacing: 1.6, textTransform: "uppercase", fontFamily: fonts.mono },
  hero: { fontFamily: fonts.serif, fontSize: 76, lineHeight: 82, color: colors.text, fontVariant: ["tabular-nums"] },
  vrule: { width: StyleSheet.hairlineWidth, alignSelf: "stretch", backgroundColor: colors.border },
});
