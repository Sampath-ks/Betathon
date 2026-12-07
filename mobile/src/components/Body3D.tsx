import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import { BODY3D_HTML } from "@/lib/body3d-html";
import type { BodyLayer, Mood } from "@/lib/body-parts";

type Props = {
  height: number;
  layer: BodyLayer;
  selected: string | null;
  moods: Record<string, Mood>;
  names: Record<string, string>;
  onLayer: (l: BodyLayer) => void;
  onSelect: (id: string | null) => void;
  /** three.js could not start (offline, no WebGL): the parent shows the 2D figure instead. */
  onFail: () => void;
  onReady?: () => void;
};

/** The 360° body. Layer and selection are owned by the parent and mirrored into the page. */
export function Body3D({ height, layer, selected, moods, names, onLayer, onSelect, onFail, onReady }: Props) {
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const [ready, setReady] = useState(false);
  /** Bumped on every "ready": a reloaded page starts blank and needs the state sent again. */
  const [loads, setLoads] = useState(0);
  const sent = useRef<{ layer?: BodyLayer; selected?: string | null }>({});

  const run = (js: string) => web.current?.injectJavaScript(`${js};true;`);

  const push = useEffectEvent(() => {
    if (!ready) return;
    run(`window.setInfo(${JSON.stringify({ moods, names })})`);
    if (sent.current.layer !== layer) { run(`window.setLayer(${JSON.stringify(layer)})`); sent.current.layer = layer; }
    if (sent.current.selected !== selected) { run(`window.select(${JSON.stringify(selected)})`); sent.current.selected = selected; }
  });
  useEffect(() => { push(); }, [ready, loads, layer, selected, moods, names]);

  const fail = useEffectEvent(() => onFail());
  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => fail(), 20000);
    return () => clearTimeout(t);
  }, [ready]);

  const onMessage = (e: WebViewMessageEvent) => {
    let m: { t: string; layer?: BodyLayer; id?: string | null; msg?: string };
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.t === "ready") { sent.current = {}; setReady(true); setLoads((n) => n + 1); onReady?.(); }
    else if (m.t === "layer" && m.layer) { sent.current.layer = m.layer; onLayer(m.layer); }
    else if (m.t === "select") { sent.current.selected = m.id ?? null; onSelect(m.id ?? null); }
    else if (m.t === "error" && !ready) onFail();
  };

  return (
    <View style={{ height, opacity: ready ? 1 : 0 }}>
      <WebView
        ref={web}
        originWhitelist={["*"]}
        source={{ html: BODY3D_HTML, baseUrl: "https://bodyverse.local/" }}
        onMessage={onMessage}
        onError={() => onFail()}
        style={{ backgroundColor: "transparent" }}
        containerStyle={{ backgroundColor: "transparent" }}
        javaScriptEnabled
        scrollEnabled={false}
        overScrollMode="never"
        setSupportMultipleWindows={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}
