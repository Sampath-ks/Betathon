import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import type { StyleProp, TextStyle } from "react-native";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#%&*+=<>/\\";

/**
 * Text that starts as gibberish and settles into real words, letter by letter from the left.
 * Spaces and punctuation stay put so the word shapes are readable while decoding.
 */
export function ScrambleText({
  text, style, duration = 650, delay = 0, numberOfLines,
}: {
  text: string;
  style?: StyleProp<TextStyle>;
  duration?: number;
  delay?: number;
  numberOfLines?: number;
}) {
  const [shown, setShown] = useState(() => scramble(text, 0));
  const frame = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let start = 0;
    const tick = 32;
    setShown(scramble(text, 0));
    const startTimer = setTimeout(() => {
      start = Date.now();
      frame.current = setInterval(() => {
        const p = Math.min(1, (Date.now() - start) / duration);
        setShown(scramble(text, p));
        if (p >= 1 && frame.current) clearInterval(frame.current);
      }, tick);
    }, delay);
    return () => {
      clearTimeout(startTimer);
      if (frame.current) clearInterval(frame.current);
    };
  }, [text, duration, delay]);

  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {shown}
    </Text>
  );
}

function scramble(text: string, progress: number): string {
  const settled = Math.floor(text.length * easeOut(progress));
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (i < settled || !/[A-Za-z0-9]/.test(ch)) out += ch;
    else out += GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
  }
  return out;
}

function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 2);
}
