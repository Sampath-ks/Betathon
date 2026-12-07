import { useState } from "react";
import { Image, Text, View } from "react-native";
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { colors, fonts } from "@/lib/theme";

const PX_PER_FRAME = 6; // 60 frames: one pixel of drag per degree

/**
 * Full-quality 360° body viewer built from frames of a turn-around video.
 * Drag sideways to rotate, pinch to zoom (then drag to pan), double-tap to reset.
 * Every frame stays mounted and only one is visible, so rotation never flickers.
 */
export function SpinViewer({ frames, width, height }: { frames: string[]; width: number; height: number }) {
  const [index, setIndex] = useState(0);
  const n = frames.length;

  const startIndex = useSharedValue(0);
  const current = useSharedValue(0);
  const scale = useSharedValue(1);
  const baseScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const baseTx = useSharedValue(0);
  const baseTy = useSharedValue(0);

  const pan = usePanGesture({
    minDistance: 2,
    onBegin: () => {
      "worklet";
      startIndex.value = current.value;
      baseTx.value = tx.value;
      baseTy.value = ty.value;
    },
    onUpdate: (e) => {
      "worklet";
      if (scale.value > 1.05) {
        // Zoomed in: drag moves around the body instead of rotating it.
        const limX = (width * (scale.value - 1)) / 2;
        const limY = (height * (scale.value - 1)) / 2;
        tx.value = Math.max(-limX, Math.min(limX, baseTx.value + e.translationX));
        ty.value = Math.max(-limY, Math.min(limY, baseTy.value + e.translationY));
        return;
      }
      const next = (((startIndex.value - Math.round(e.translationX / PX_PER_FRAME)) % n) + n) % n;
      if (next !== current.value) {
        current.value = next;
        scheduleOnRN(setIndex, next);
      }
    },
  });

  const pinch = usePinchGesture({
    onBegin: () => {
      "worklet";
      baseScale.value = scale.value;
    },
    onUpdate: (e) => {
      "worklet";
      scale.value = Math.max(1, Math.min(4, baseScale.value * e.scale));
    },
    onFinalize: () => {
      "worklet";
      if (scale.value < 1.05) {
        scale.value = withTiming(1);
        tx.value = withTiming(0);
        ty.value = withTiming(0);
      }
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      "worklet";
      const zoomed = scale.value > 1.05;
      scale.value = withTiming(zoomed ? 1 : 2.2);
      tx.value = withTiming(0);
      ty.value = withTiming(0);
    },
  });

  const gesture = useSimultaneousGestures(pan, pinch, doubleTap);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  return (
    <View style={{ width, height, overflow: "hidden", backgroundColor: colors.bgSoft, borderRadius: 4 }}>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[{ width, height }, style]}>
          {frames.map((uri, i) => (
            <Image
              key={uri}
              source={{ uri }}
              resizeMode="contain"
              fadeDuration={0}
              style={{ position: "absolute", width, height, opacity: i === index ? 1 : 0 }}
            />
          ))}
        </Animated.View>
      </GestureDetector>
      <Text style={{ position: "absolute", right: 10, bottom: 8, fontFamily: fonts.mono, fontSize: 10, color: colors.textDim }}>
        {Math.round((index / Math.max(1, n)) * 360)}°
      </Text>
    </View>
  );
}
