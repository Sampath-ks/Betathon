/**
 * Every pictogram in the app comes from Lucide (lucide.dev, MIT licence): one consistent
 * 1.5px line style instead of emoji. Data code refers to icons by key, so nothing outside
 * this file imports the icon library directly.
 */
import {
  Activity, ArrowRight, BedDouble, Brain, Briefcase, Camera, Candy, Check, ChevronRight, Clock,
  CloudLightning, CloudSun, Dumbbell, Flame, Footprints, Gauge, Heart, HeartPulse, House, Image,
  Lightbulb, MapPin, MessageCircle, Minus, Moon, Plus, Salad, ScanLine, Search, Settings, Smartphone,
  Sun, Target, Timer, Trash, Trees, TrendingUp, TrendingDown, Utensils, X, Zap, Barcode, Droplet, Lock, Share2, Siren, MoonStar, Rotate3d, ZoomIn, Video, Hourglass, ShieldCheck, ClipboardList, Gamepad2, Wind, Smile, PenLine, Phone, Eye, Calculator, Grid3x3, Palette, Layers, ShoppingBag, ScanFace, FileText, Upload, Pill, ExternalLink, Star, Sparkles,
} from "lucide-react-native";
import type { LucideIcon } from "lucide-react-native";
import { colors } from "@/lib/theme";

const ICONS = {
  activity: Activity, arrow: ArrowRight, sleep: BedDouble, mind: Brain, work: Briefcase, camera: Camera,
  sugar: Candy, check: Check, chevron: ChevronRight, clock: Clock, storm: CloudLightning, dip: CloudSun,
  workout: Dumbbell, metabolism: Flame, steps: Footprints, gauge: Gauge, heart: Heart, pulse: HeartPulse,
  home: House, image: Image, tip: Lightbulb, place: MapPin, chat: MessageCircle, minus: Minus, moon: Moon,
  plus: Plus, meal: Salad, scan: ScanLine, search: Search, settings: Settings, phone: Smartphone, sun: Sun,
  focus: Target, timer: Timer, trash: Trash, park: Trees, up: TrendingUp, food: Utensils, close: X,
  energy: Zap, barcode: Barcode, water: Droplet, down: TrendingDown, lock: Lock, share: Share2, siren: Siren, night: MoonStar, spin: Rotate3d, zoom: ZoomIn, video: Video, hourglass: Hourglass, shield: ShieldCheck, plan: ClipboardList, games: Gamepad2, breathe: Wind, mood: Smile, journal: PenLine, call: Phone, eye: Eye, math: Calculator, grid: Grid3x3, color: Palette, layers: Layers, bag: ShoppingBag, face: ScanFace, file: FileText, upload: Upload, pill: Pill, external: ExternalLink, star: Star, sparkle: Sparkles,
} satisfies Record<string, LucideIcon>;

export type IconKey = keyof typeof ICONS;

/** `name` is an IconKey; plain strings from data (timeline, ripple) fall back to a neutral mark. */
export function Icon({ name, size = 18, color = colors.text, strokeWidth = 1.5 }: { name: IconKey | (string & {}); size?: number; color?: string; strokeWidth?: number }) {
  const C = (ICONS as Record<string, LucideIcon>)[name] ?? Activity;
  return <C size={size} color={color} strokeWidth={strokeWidth} />;
}
