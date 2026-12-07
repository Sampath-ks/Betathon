import { useEffect, useRef } from "react";
import type { ComponentRef } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import type { TrackPoint } from "@/lib/track";
import { colors } from "@/lib/theme";

/** MapTiler key from mobile/.env.local (EXPO_PUBLIC_MAPTILER_KEY); without it the map uses CARTO. */
const MAPTILER_KEY = process.env.EXPO_PUBLIC_MAPTILER_KEY ?? "";

/**
 * Light Leaflet map: MapTiler Streets tiles when a key is set, CARTO Positron otherwise
 * (and if MapTiler tiles keep failing). The route is a bold oxblood line on a paper casing,
 * with a start ring, an optional finish dot, the current position, a marker at every
 * kilometre and the route distance in the corner, like Strava. While recording, only new
 * points are sent to the page, so long activities stay cheap to draw.
 */
const HTML = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  html,body,#map{margin:0;height:100%;background:${colors.bg}}
  .leaflet-tile-pane{filter:saturate(.9) contrast(1.06)}
  .leaflet-control-attribution{font:9px sans-serif;background:rgba(242,236,231,.85)!important;color:#6F685F}
  .leaflet-control-attribution a{color:#6F685F}
  .leaflet-control-zoom a{color:#1C1B19;background:#F7F3EF;border-color:#D9CFC4}
  .km{display:flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:10px;background:#1C1B19;color:#F7F3EF;font:600 10px sans-serif;border:2px solid #F7F3EF;box-sizing:border-box}
  #dist{position:absolute;top:10px;left:10px;z-index:500;background:rgba(247,243,239,.94);border:1px solid #D9CFC4;border-radius:4px;padding:5px 9px;font:600 15px sans-serif;color:#1C1B19;display:none}
  #dist small{font:500 10px sans-serif;color:#6F685F;letter-spacing:.08em;margin-left:3px}
</style></head><body><div id="map"></div><div id="dist"></div><script>
  const ROUTE = '#8E2F28', INK = '#1C1B19', PAPER = '#F7F3EF', FAINT = '#A39A8F';
  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([12.97, 77.59], 13);
  const KEY = '${MAPTILER_KEY}';
  function carto() {
    return L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19, subdomains: 'abcd', attribution: '&copy; OpenStreetMap &copy; CARTO'
    });
  }
  let tiles = KEY
    ? L.tileLayer('https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=' + KEY, {
        tileSize: 512, zoomOffset: -1, maxZoom: 20, crossOrigin: true,
        attribution: '&copy; MapTiler &copy; OpenStreetMap contributors'
      })
    : carto();
  let tileErrors = 0;
  tiles.on('tileerror', () => {
    if (++tileErrors === 4 && KEY) { map.removeLayer(tiles); tiles = carto().addTo(map); }
  });
  tiles.addTo(map);

  // Distance: running total along the route, with a marker at every whole kilometre.
  const kms = L.layerGroup().addTo(map), distEl = document.getElementById('dist');
  let total = 0, last = null, nextKm = 1;
  function hav(a, b) {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function track(p, newSeg) {
    const q = [p[0], p[1]];
    if (last && !newSeg) {
      const d = hav(last, q);
      while (d > 0 && total + d >= nextKm * 1000) {
        const f = (nextKm * 1000 - total) / d;
        const at = [last[0] + (q[0] - last[0]) * f, last[1] + (q[1] - last[1]) * f];
        L.marker(at, { interactive: false, icon: L.divIcon({ className: '', html: '<div class="km">' + nextKm + '</div>', iconSize: [20, 20], iconAnchor: [10, 10] }) }).addTo(kms);
        nextKm++;
      }
      total += d;
    }
    last = q;
  }
  function showDist() {
    if (!lines.length || total < 1) { distEl.style.display = 'none'; return; }
    distEl.style.display = 'block';
    distEl.innerHTML = (total / 1000).toFixed(2) + '<small>KM</small>';
  }
  const route = L.layerGroup().addTo(map), ghost = L.layerGroup().addTo(map), marks = L.layerGroup().addTo(map);
  let lines = [], start = null, finish = null, me = null, halo = null, centred = false, opts = {};

  function bounds() {
    const ll = [];
    lines.forEach(l => ll.push(...l.line.getLatLngs()));
    return ll;
  }
  function addSeg(seg) {
    seg.forEach((p, i) => track(p, i === 0));
    const ll = seg.map(p => [p[0], p[1]]);
    const casing = L.polyline(ll, { color: PAPER, weight: 9, opacity: .9, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(route);
    const line = L.polyline(ll, { color: ROUTE, weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(route);
    lines.push({ casing, line });
  }
  function ends() {
    marks.clearLayers(); start = null; finish = null;
    const first = lines.find(l => l.line.getLatLngs().length);
    if (first) start = L.circleMarker(first.line.getLatLngs()[0], { radius: 6, color: INK, weight: 2.5, fillColor: PAPER, fillOpacity: 1 }).addTo(marks);
    if (opts.finished) {
      const last = [...lines].reverse().find(l => l.line.getLatLngs().length);
      if (last) { const pts = last.line.getLatLngs(); finish = L.circleMarker(pts[pts.length - 1], { radius: 6, color: PAPER, weight: 2.5, fillColor: INK, fillOpacity: 1 }).addTo(marks); }
    }
  }
  function view() {
    if (opts.follow && opts.me) { map.setView(opts.me, Math.max(map.getZoom(), 16), { animate: true }); centred = true; return; }
    const ll = bounds();
    if (opts.fit && ll.length > 1) { map.fitBounds(L.latLngBounds(ll).pad(0.15), { maxZoom: 17, animate: false }); centred = true; return; }
    if (!centred && opts.me) { map.setView(opts.me, 16, { animate: false }); centred = true; return; }
    if (!centred && ll.length) { map.fitBounds(L.latLngBounds(ll).pad(0.2), { maxZoom: 17, animate: false }); centred = true; }
  }
  function setMe(p, acc) {
    if (!p) { if (me) { map.removeLayer(me); map.removeLayer(halo); me = halo = null; } return; }
    if (!me) {
      halo = L.circle(p, { radius: acc || 0, color: ROUTE, weight: 0, fillColor: ROUTE, fillOpacity: .08, interactive: false }).addTo(map);
      me = L.circleMarker(p, { radius: 7, color: PAPER, weight: 3, fillColor: ROUTE, fillOpacity: 1 }).addTo(map);
    } else { me.setLatLng(p); halo.setLatLng(p); halo.setRadius(acc || 0); }
    me.bringToFront();
  }
  window.reset = function (d) {
    opts = d; route.clearLayers(); ghost.clearLayers(); kms.clearLayers(); lines = [];
    total = 0; last = null; nextKm = 1;
    (d.segments || []).forEach(addSeg);
    (d.background || []).forEach(seg => { if (seg.length > 1) L.polyline(seg.map(p => [p[0], p[1]]), { color: FAINT, weight: 3, opacity: .7, dashArray: '1 6', lineCap: 'round', interactive: false }).addTo(ghost); });
    if (d.refit) centred = false;
    ends(); setMe(d.me, d.accuracy); showDist(); view();
  };
  window.extend = function (d) {
    opts = Object.assign(opts, d.opts);
    d.tails.forEach((tail, k) => {
      const i = d.from + k;
      if (!lines[i]) addSeg(tail);
      else tail.forEach(p => { track(p, false); lines[i].casing.addLatLng([p[0], p[1]]); lines[i].line.addLatLng([p[0], p[1]]); });
    });
    if (!start) ends();
    showDist();
    setMe(opts.me, opts.accuracy); view();
  };
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage('ready');
</script></body></html>`;

type Props = {
  /** The route: one array per continuous stretch. */
  segments: TrackPoint[][];
  /** Faint dotted context (for example today's all-day track). */
  background?: TrackPoint[][];
  me?: [number, number] | null;
  /** Accuracy of `me` in metres, drawn as a faint halo. */
  accuracy?: number | null;
  /** Keep the current position centred (while recording). */
  follow?: boolean;
  /** Fit the whole route in view (summaries). */
  fit?: boolean;
  /** Mark the end of the route (finished activities). */
  finished?: boolean;
  height: number;
};

/** New points appended since `prev`, or null when the route changed in some other way. */
function appended(prev: TrackPoint[][], next: TrackPoint[][]) {
  if (prev.length === 0 && next.length === 0) return { from: 0, tails: [] as TrackPoint[][] };
  if (prev.length === 0 || next.length < prev.length) return null;
  for (let i = 0; i < prev.length - 1; i++) if (prev[i] !== next[i]) return null;
  const i = prev.length - 1;
  const a = prev[i];
  const b = next[i];
  if (b.length < a.length || (a.length > 0 && b[0] !== a[0]) || (a.length > 0 && b[a.length - 1] !== a[a.length - 1])) return null;
  return { from: i, tails: [b.slice(a.length), ...next.slice(i + 1)] };
}

export function RouteMap({ segments, background, me, accuracy, follow = false, fit = false, finished = false, height }: Props) {
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const ready = useRef(false);
  const sent = useRef<{ segments: TrackPoint[][]; background?: TrackPoint[][]; fit: boolean; finished: boolean; opts: string } | null>(null);
  const latest = useRef({ segments, background, me, accuracy, follow, fit, finished });

  const sync = () => {
    if (!ready.current) return;
    const d = latest.current;
    const opts = { me: d.me ?? null, accuracy: d.accuracy ?? null, follow: d.follow, fit: d.fit, finished: d.finished };
    const s = sent.current;
    const same = s && s.background === d.background && s.fit === d.fit && s.finished === d.finished;
    const diff = same && s ? appended(s.segments, d.segments) : null;
    const optsKey = JSON.stringify(opts);
    if (diff && s && diff.tails.every((t) => t.length === 0) && s.opts === optsKey) return; // nothing new
    if (diff) {
      web.current?.injectJavaScript(`window.extend(${JSON.stringify({ ...diff, opts })});true;`);
    } else {
      const refit = !s || s.fit !== d.fit;
      web.current?.injectJavaScript(
        `window.reset(${JSON.stringify({ ...opts, segments: d.segments, background: d.background ?? [], refit })});true;`,
      );
    }
    sent.current = { segments: d.segments, background: d.background, fit: d.fit, finished: d.finished, opts: optsKey };
  };

  useEffect(() => {
    latest.current = { segments, background, me, accuracy, follow, fit, finished };
    sync();
  });

  return (
    <View style={{ height, borderRadius: 4, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
      <WebView
        ref={web}
        originWhitelist={["*"]}
        source={{ html: HTML, baseUrl: "https://bodyverse.local/" }}
        onMessage={(e: WebViewMessageEvent) => {
          if (e.nativeEvent.data === "ready") {
            ready.current = true;
            sent.current = null;
            sync();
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
