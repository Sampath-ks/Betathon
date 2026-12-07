import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BODY_ASPECT } from "./anatomy";

/** Shared sizes so the figure keeps its place as it moves from the hero into the app. */
export function useHeroMetrics() {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reserved = 230; // headline + buttons under the hero figure
  const bigW = Math.min(W * 0.94, (H - insets.top - insets.bottom - reserved) / BODY_ASPECT);
  const bigH = bigW * BODY_ASPECT;
  const smallScale = 0.34;
  /** Width of the figure on the Twin tab. */
  const twinW = Math.min(W * 0.66, 300);
  return { W, H, insets, bigW, bigH, smallScale, smallW: bigW * smallScale, smallH: bigH * smallScale, twinW };
}
