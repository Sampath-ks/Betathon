import { CameraView, useCameraPermissions } from "expo-camera";
import { Directory, File, Paths } from "expo-file-system";
import { router } from "expo-router";
import * as VideoThumbnails from "expo-video-thumbnails";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon } from "@/components/Icon";
import { SpinViewer } from "@/components/SpinViewer";
import { Body, Button, H1, Label, Row, Screen } from "@/components/ui";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";

const SECONDS = 12;
const FRAMES = 60; // one every 6 degrees

type Phase = "view" | "camera" | "processing";

/** Pulls evenly spaced frames out of the turn-around video and keeps them in app storage. */
async function extractFrames(videoUri: string, durationMs: number, onProgress: (p: number) => void): Promise<string[]> {
  const dir = new Directory(Paths.document, "spin");
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true, idempotent: true });
  const stamp = Date.now();
  const frames: string[] = [];
  for (let i = 0; i < FRAMES; i++) {
    const time = Math.round((i / FRAMES) * Math.max(1000, durationMs - 300));
    const { uri } = await VideoThumbnails.getThumbnailAsync(videoUri, { time, quality: 0.92 });
    const dest = new File(dir, `f-${stamp}-${String(i).padStart(2, "0")}.jpg`);
    new File(uri).move(dest);
    frames.push(dest.uri);
    onProgress((i + 1) / FRAMES);
  }
  return frames;
}

export default function SpinScreen() {
  const { state, setSpin } = useStore();
  const { width } = useWindowDimensions();
  const [perm, requestPerm] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>("view");
  const [facing, setFacing] = useState<"front" | "back">("back");
  const [count, setCount] = useState(0); // countdown, then seconds recorded
  const [recording, setRecording] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const cam = useRef<CameraView>(null);
  const started = useRef(0);

  const open = async () => {
    if (!perm?.granted && !(await requestPerm()).granted) return;
    setError("");
    setPhase("camera");
  };

  const record = async () => {
    for (let i = 3; i > 0; i--) {
      setCount(i);
      await new Promise((r) => setTimeout(r, 1000));
    }
    setCount(0);
    setRecording(true);
    started.current = Date.now();
    try {
      const video = await cam.current?.recordAsync({ maxDuration: SECONDS });
      const duration = Date.now() - started.current;
      setRecording(false);
      if (!video?.uri) throw new Error("Recording failed");
      setPhase("processing");
      const frames = await extractFrames(video.uri, duration, setProgress);
      setSpin({ date: new Date().toISOString(), frames });
      setPhase("view");
    } catch (e) {
      setRecording(false);
      setError(e instanceof Error ? e.message : String(e));
      setPhase("view");
    }
  };

  // Seconds counter while recording.
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setCount(Math.floor((Date.now() - started.current) / 1000)), 250);
    return () => clearInterval(t);
  }, [recording]);

  if (phase === "camera") {
    return (
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <CameraView ref={cam} style={{ flex: 1 }} facing={facing} mode="video" videoQuality="1080p" mute />
        <SafeAreaView edges={["top", "bottom"]} style={{ position: "absolute", inset: 0, justifyContent: "space-between", padding: 20 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Pressable hitSlop={12} onPress={() => (recording ? cam.current?.stopRecording() : setPhase("view"))}>
              <Icon name="close" size={24} color="#fff" />
            </Pressable>
            <Text style={{ color: "#fff", fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1 }}>
              {recording ? `REC ${count}s / ${SECONDS}s` : "360° CAPTURE"}
            </Text>
          </Row>
          {count > 0 && !recording ? (
            <Text style={{ color: "#fff", fontFamily: fonts.serif, fontSize: 120, textAlign: "center" }}>{count}</Text>
          ) : null}
          <View style={{ gap: 18, alignItems: "center" }}>
            <Text style={{ color: "#fff", fontFamily: fonts.sans, fontSize: 15, textAlign: "center" }}>
              {recording ? "Turn slowly on the spot, one full circle" : "Whole body in frame, arms slightly out. You'll turn one full circle in 12 seconds."}
            </Text>
            <Row gap={40} style={{ alignItems: "center" }}>
              <Pressable
                disabled={recording}
                onPress={() => setFacing((f) => (f === "back" ? "front" : "back"))}
                style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.15)" }}
              >
                <Icon name="spin" size={22} color="#fff" />
              </Pressable>
              <Pressable
                disabled={recording || count > 0}
                onPress={record}
                style={{ width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: "#fff", alignItems: "center", justifyContent: "center" }}
              >
                <View style={{ width: recording ? 28 : 58, height: recording ? 28 : 58, borderRadius: recording ? 6 : 29, backgroundColor: colors.accent }} />
              </Pressable>
              <View style={{ width: 48 }} />
            </Row>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  const spin = state.spin;
  const viewerW = width - 40;
  return (
    <Screen>
      <Row style={{ justifyContent: "space-between" }}>
        <Label>Body in 360°</Label>
        <Pressable hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
          <Icon name="close" size={22} />
        </Pressable>
      </Row>

      {phase === "processing" ? (
        <View style={{ alignItems: "center", gap: 12, paddingVertical: 60 }}>
          <ActivityIndicator color={colors.text} />
          <Body dim>Building your 360° view… {Math.round(progress * 100)}%</Body>
        </View>
      ) : spin ? (
        <>
          <SpinViewer frames={spin.frames} width={viewerW} height={viewerW * 1.45} />
          <Row gap={18}>
            <Row gap={6}>
              <Icon name="spin" size={15} color={colors.textDim} />
              <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>Drag to turn</Text>
            </Row>
            <Row gap={6}>
              <Icon name="zoom" size={15} color={colors.textDim} />
              <Text style={{ fontFamily: fonts.sans, fontSize: 12.5, color: colors.textDim }}>Pinch or double-tap to zoom</Text>
            </Row>
          </Row>
          <Body dim style={{ fontSize: 12 }}>Captured {new Date(spin.date).toDateString()} · stays on this phone</Body>
          <Button title="Record again" variant="ghost" onPress={open} />
        </>
      ) : (
        <>
          <H1>See yourself from every side</H1>
          <Body dim>
            Prop the phone at waist height (or ask a friend to hold it), step back until your whole body fits, then turn slowly on the spot for 12 seconds. You
            get a full-quality view you can turn and zoom.
          </Body>
          <Button title="Record 360°" onPress={open} />
        </>
      )}
      {error ? <Body style={{ color: colors.bad }}>{error}</Body> : null}
    </Screen>
  );
}
