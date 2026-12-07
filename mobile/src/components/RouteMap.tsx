import { useEffect, useRef } from "react";
import type { ComponentRef } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import type { TrackPoint } from "@/lib/track";
import { colors } from "@/lib/theme";

/**
 * Light Leaflet map (CARTO Positron tiles over OpenStreetMap data, no API key).
 * Routes are drawn in the app's oxblood; the current position is a small ink dot.
 */
const HTML = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  html,body,#map{margin:0;height:100%;background:${colors.bg}}
  .leaflet-tile-pane{filter:sepia(.25) saturate(.7) brightness(1.02)}
  .leaflet-control-attribution{font:9px sans-serif;background:rgba(242,236,231,.8)!important;color:#6F685F}
  .leaflet-control-attribution a{color:#6F685F}
  .leaflet-control-zoom a{color:#1C1B19;background:#F7F3EF;border-color:#D9CFC4}
</style></head><body><div id="map"></div><script>
  const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([12.97, 77.59], 13);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    maxZoom: 19, subdomains: 'abcd',
    attribution: '&copy; OpenStreetMap &copy; CARTO'
  }).addTo(map);
  let layers = [], me = null, fitted = false;
  window.setData = function (d) {
    layers.forEach(l => map.removeLayer(l)); layers = [];
    const all = [];
    (d.segments || []).forEach((seg, i) => {
      if (seg.length < 2) return;
      const ll = seg.map(p => [p[0], p[1]]);
      all.push(...ll);
      layers.push(L.polyline(ll, { color: d.live && i === d.segments.length - 1 ? '#8E2F28' : '#8E2F28', weight: 4, opacity: .85, lineCap: 'round', lineJoin: 'round' }).addTo(map));
      layers.push(L.circleMarker(ll[0], { radius: 4, color: '#1C1B19', weight: 1.5, fillColor: '#F7F3EF', fillOpacity: 1 }).addTo(map));
    });
    if (d.me) {
      if (!me) me = L.circleMarker(d.me, { radius: 7, color: '#F7F3EF', weight: 3, fillColor: '#1C1B19', fillOpacity: 1 }).addTo(map);
      else me.setLatLng(d.me);
      all.push(d.me);
    }
    if (d.follow && d.me) map.setView(d.me, Math.max(map.getZoom(), 16));
    else if (all.length && (!fitted || d.refit)) { map.fitBounds(L.latLngBounds(all).pad(0.25), { maxZoom: 17 }); fitted = true; }
  };
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage('ready');
</script></body></html>`;

export function RouteMap({
  segments, me, follow = false, height,
}: { segments: TrackPoint[][]; me?: [number, number] | null; follow?: boolean; height: number }) {
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const ready = useRef(false);
  const last = useRef("");

  const push = () => {
    if (!ready.current) return;
    const payload = JSON.stringify({ segments, me: me ?? null, follow, live: follow });
    if (payload === last.current) return;
    const refit = last.current === "" ? true : false;
    last.current = payload;
    web.current?.injectJavaScript(`window.setData(${JSON.stringify({ segments, me: me ?? null, follow, live: follow, refit })});true;`);
  };

  useEffect(push);

  return (
    <View style={{ height, borderRadius: 4, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
      <WebView
        ref={web}
        originWhitelist={["*"]}
        source={{ html: HTML, baseUrl: "https://bodyverse.local/" }}
        onMessage={(e: WebViewMessageEvent) => {
          if (e.nativeEvent.data === "ready") {
            ready.current = true;
            last.current = "";
            push();
          }
        }}
        style={{ backgroundColor: colors.bg }}
        javaScriptEnabled
        nestedScrollEnabled
        setSupportMultipleWindows={false}
      />
    </View>
  );
}
