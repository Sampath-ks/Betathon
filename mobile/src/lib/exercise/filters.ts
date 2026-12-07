/** Small signal-processing helpers. Pure functions, no React. */

export type Vec3 = [number, number, number];

export function norm(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

export function normalize(v: Vec3): Vec3 {
  const n = norm(v) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Angle between two unit vectors, in degrees. */
export function angleBetween(a: Vec3, b: Vec3): number {
  return (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI;
}

/** First-order low-pass filter: each new value moves `alpha` of the way toward the input. */
export class LowPass {
  private value: number | null = null;
  private readonly alpha: number;
  constructor(alpha: number) {
    this.alpha = alpha;
  }
  push(x: number): number {
    this.value = this.value === null ? x : this.value + this.alpha * (x - this.value);
    return this.value;
  }
  reset(): void {
    this.value = null;
  }
}

export class LowPass3 {
  private readonly f: [LowPass, LowPass, LowPass];
  constructor(alpha: number) {
    this.f = [new LowPass(alpha), new LowPass(alpha), new LowPass(alpha)];
  }
  push(v: Vec3): Vec3 {
    return [this.f[0].push(v[0]), this.f[1].push(v[1]), this.f[2].push(v[2])];
  }
}

/**
 * Complementary filter for orientation. It tracks the direction of gravity in the phone's own frame.
 * The gyroscope rotates the estimate (fast, but drifts); the accelerometer pulls it back (slow, but
 * noisy and fooled by movement). `trust` is how much of the gyroscope estimate is kept per sample.
 *
 * Works whatever sign convention the platform uses for the accelerometer, because the estimate
 * points along the accelerometer's own reading at rest.
 */
export class GravityFilter {
  private g: Vec3 | null = null;
  private readonly trust: number;
  constructor(trust = 0.96) {
    this.trust = trust;
  }

  push(acc: Vec3, gyro: Vec3, dtSec: number): Vec3 {
    const measured = normalize(acc);
    if (!this.g) {
      this.g = measured;
      return this.g;
    }
    // A vector fixed in the world, seen from a rotating phone, turns the other way: dv/dt = -ω × v.
    const w = cross(gyro, this.g);
    const predicted: Vec3 = [this.g[0] - w[0] * dtSec, this.g[1] - w[1] * dtSec, this.g[2] - w[2] * dtSec];
    const k = this.trust;
    this.g = normalize([
      k * predicted[0] + (1 - k) * measured[0],
      k * predicted[1] + (1 - k) * measured[1],
      k * predicted[2] + (1 - k) * measured[2],
    ]);
    return this.g;
  }

  get value(): Vec3 | null {
    return this.g;
  }

  reset(g: Vec3 | null = null): void {
    this.g = g;
  }
}

/** Pitch and roll in degrees from a gravity direction (for the debug overlay). */
export function pitchRoll(g: Vec3): { pitch: number; roll: number } {
  return {
    pitch: (Math.atan2(-g[0], Math.hypot(g[1], g[2])) * 180) / Math.PI,
    roll: (Math.atan2(g[1], g[2]) * 180) / Math.PI,
  };
}

/**
 * Vertical displacement from vertical acceleration, by integrating twice.
 * Integration drifts, so it is kept honest by a zero-velocity update: when the phone has been
 * still for a moment (between reps), speed is reset to zero and the position eases back to zero.
 * Leaks were tried and dropped: they bend every rep out of shape. Limits catch runaway drift.
 * The result is movement relative to the last still moment, not absolute height.
 */
export class LeakyDisplacement {
  private v = 0;
  private p = 0;
  private stillMs = 0;
  private readonly energy = new LowPass(0.2);
  /** Acceleration (m/s²) below which the phone counts as still. */
  static readonly STILL_ACC = 0.2;
  static readonly STILL_HOLD_MS = 200;
  /** Mid-rep, acceleration passes through zero while the phone moves fastest. Below this speed a
   * short still moment is trusted; above it, the phone must stay still for longer. */
  static readonly SLOW_MS = 0.12;
  static readonly LONG_HOLD_MS = 450;

  /** `accMs2`: vertical acceleration without gravity, in m/s². Returns displacement in cm. */
  push(accMs2: number, dtSec: number, rotating = false): number {
    const e = this.energy.push(Math.abs(accMs2));
    // The smoothed level reacts a few samples late, so one strong reading ends stillness at once:
    // otherwise the start of a sudden rep would be zeroed out.
    const calm = e < LeakyDisplacement.STILL_ACC && Math.abs(accMs2) < LeakyDisplacement.STILL_ACC * 2.5 && !rotating;
    this.stillMs = calm ? this.stillMs + dtSec * 1000 : 0;
    const hold = Math.abs(this.v) < LeakyDisplacement.SLOW_MS ? LeakyDisplacement.STILL_HOLD_MS : LeakyDisplacement.LONG_HOLD_MS;
    if (this.stillMs >= hold) {
      this.v = 0;
      this.p *= 0.9;
    } else {
      this.v += accMs2 * dtSec;
      this.p += this.v * dtSec;
    }
    // Nobody presses faster than 3 m/s or moves the phone more than 1.5 m: that is drift.
    if (Math.abs(this.v) > 3) this.v = 0;
    this.p = Math.max(-1.5, Math.min(1.5, this.p));
    return this.p * 100;
  }

  get isStill(): boolean {
    return this.stillMs >= LeakyDisplacement.STILL_HOLD_MS;
  }

  reset(): void {
    this.v = 0;
    this.p = 0;
    this.stillMs = 0;
    this.energy.reset();
  }
}
