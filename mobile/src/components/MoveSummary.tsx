/**
 * The after-activity sheet: fitted route, headline numbers and splits.
 * Used for a just-finished recording and for opening a saved activity.
 */
import { Text, View } from "react-native";
import { RouteMap } from "@/components/RouteMap";
import { Hairline, Label } from "@/components/ui";
import { colors, fonts } from "@/lib/theme";
import type { ActivityType, TrackPoint } from "@/lib/track";
import { Metric, Splits, TYPE_ICON, fmtDuration, fmtKm, fmtRate, rateLabel } from "./MoveKit";

export interface SummaryData {
  title: string;
  type: ActivityType;
  start: number;
  segments: TrackPoint[][];
  meters: number;
  movingSec: number;
  elapsedSec: number;
  kcal: number;
  steps: number;
  elevGain: number | null | undefined;
  splits: number[];
}

export function MoveSummary({ data, mapHeight }: { data: SummaryData; mapHeight: number }) {
  const I = TYPE_ICON[data.type];
  const avg = fmtRate(data.type, data.movingSec > 0 ? data.meters / data.movingSec : 0);
  const when = new Date(data.start);
  const extras: { value: string; unit?: string; label: string }[] = [
    { value: `${data.kcal}`, unit: "kcal", label: "Energy" },
  ];
  if (data.type !== "ride" && data.steps > 0) extras.push({ value: data.steps.toLocaleString(), label: "Steps" });
  if (data.elevGain != null) extras.push({ value: `${data.elevGain}`, unit: "m", label: "Elev gain" });

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <I size={16} color={colors.textDim} strokeWidth={1.6} />
          <Text style={{ fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1, color: colors.textDim }}>
            {when.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }).toUpperCase()} ·{" "}
            {when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </Text>
        </View>
        <Text style={{ fontFamily: fonts.serif, fontSize: 30, lineHeight: 34, color: colors.text }}>{data.title}</Text>
      </View>

      {data.segments.some((s) => s.length > 1) ? (
        <RouteMap segments={data.segments} fit finished height={mapHeight} />
      ) : (
        <View style={{ height: 64, borderWidth: 1, borderColor: colors.border, borderRadius: 4, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontFamily: fonts.sans, fontSize: 13, color: colors.textDim }}>No GPS route was recorded.</Text>
        </View>
      )}

      <View style={{ flexDirection: "row" }}>
        <Metric value={fmtKm(data.meters)} unit="km" label="Distance" />
        <Metric value={avg.value} unit={avg.unit} label={`Avg ${rateLabel(data.type).toLowerCase()}`} />
      </View>
      <Hairline />
      <View style={{ flexDirection: "row" }}>
        <Metric value={fmtDuration(data.movingSec)} label="Moving time" size={26} />
        <Metric value={fmtDuration(data.elapsedSec)} label="Elapsed time" size={26} />
      </View>
      <Hairline />
      <View style={{ flexDirection: "row" }}>
        {extras.map((e) => (
          <Metric key={e.label} value={e.value} unit={e.unit} label={e.label} size={26} />
        ))}
      </View>

      {data.splits.length ? (
        <View style={{ gap: 4, marginTop: 4 }}>
          <Label>Splits</Label>
          <Splits type={data.type} splits={data.splits} />
        </View>
      ) : null}
    </View>
  );
}
