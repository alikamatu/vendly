import React, { useEffect, useId, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, RadialGradient, Stop } from 'react-native-svg';

export type VerndlyAiMood = 'idle' | 'working' | 'happy';

interface EyePose {
  /** Horizontal head turn: -1 (left) to 1 (right) */
  gx: number;
  /** Vertical head pitch: -1 (up) to 1 (down) */
  gy: number;
  /** Expressive head tilt in degrees */
  tilt: number;
  /** Eye vertical openness: 1 = open, 0.08 = blink, 0.58 = happy squint */
  openY: number;
}

// Signature look-up-right resting pose from web VerndlyAiIcon & HeroVerndlyOrb
const REST_POSE: EyePose = { gx: 0.46, gy: -0.36, tilt: -18, openY: 1 };

const IDLE_SEQUENCE: { pose: EyePose; duration: number }[] = [
  { pose: REST_POSE, duration: 2600 },
  { pose: { ...REST_POSE, openY: 0.08 }, duration: 130 },
  { pose: REST_POSE, duration: 1950 },
  { pose: { gx: -0.42, gy: -0.22, tilt: 14, openY: 1 }, duration: 1650 },
  { pose: { gx: 0, gy: -0.06, tilt: 0, openY: 1 }, duration: 1450 },
  { pose: { gx: 0, gy: -0.06, tilt: 0, openY: 0.08 }, duration: 120 },
  { pose: { gx: 0.24, gy: 0.14, tilt: -8, openY: 1 }, duration: 1400 },
];

const WORKING_SEQUENCE: { pose: EyePose; duration: number }[] = [
  { pose: { gx: 0.58, gy: -0.46, tilt: -25, openY: 1 }, duration: 700 },
  { pose: { gx: -0.56, gy: -0.2, tilt: 16, openY: 1 }, duration: 660 },
  { pose: { gx: -0.56, gy: -0.2, tilt: 16, openY: 0.1 }, duration: 110 },
  { pose: { gx: 0.52, gy: 0.16, tilt: -10, openY: 1 }, duration: 640 },
  { pose: { gx: -0.42, gy: 0.18, tilt: 10, openY: 1 }, duration: 620 },
  { pose: { gx: 0, gy: -0.32, tilt: 0, openY: 0.78 }, duration: 560 },
  { pose: { gx: 0, gy: -0.32, tilt: 0, openY: 0.1 }, duration: 110 },
  { pose: { gx: 0.45, gy: -0.38, tilt: -20, openY: 1 }, duration: 680 },
];

const HAPPY_POSE: EyePose = { gx: 0.22, gy: -0.24, tilt: -10, openY: 0.58 };

const EYE_SPRING = {
  stiffness: 290,
  damping: 24,
  mass: 0.75,
};

export interface VerndlyAiIconProps {
  /** Pixel diameter of the 3D icon (default 20) */
  size?: number;
  /** Expressive animation state */
  mood?: VerndlyAiMood;
  /** Looks down attentively toward the prompt input when true */
  isTypingPrompt?: boolean;
  /** Gentle vertical float (enabled automatically on large hero orbs) */
  floating?: boolean;
  /** Disable motion in dense static badges if desired */
  animated?: boolean;
}

/**
 * Exact mobile port of the web's 3D Verndly AI character (`VerndlyAiIcon` + `HeroVerndlyOrb`):
 * - Tactile 3D radial-shaded `red-700` sphere (#ef4444 → #dc2626 → #b91c1c → #991b1b → #7f1d1d)
 * - Upper-left specular 3D highlight + lower-right warm rim bounce
 * - Two expressive dark capsule eyes (#120a0a) with real 3D spherical foreshortening & spring blinking
 * - Strictly NO mouth, NO outer halo rings, NO borders
 */
export function VerndlyAiIcon({
  size = 20,
  mood = 'idle',
  isTypingPrompt = false,
  floating = false,
  animated = true,
}: VerndlyAiIconProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const sphereGradId = `verndlySphere_${rawId}`;
  const sheenGradId = `verndlySheen_${rawId}`;
  const rimGradId = `verndlyRim_${rawId}`;
  const clipId = `verndlyClip_${rawId}`;

  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (!animated || mood === 'happy') return;
    const seq = mood === 'working' ? WORKING_SEQUENCE : IDLE_SEQUENCE;
    const current = seq[stepIdx % seq.length]!;
    const timer = setTimeout(() => {
      setStepIdx((prev) => (prev + 1) % seq.length);
    }, current.duration);
    return () => clearTimeout(timer);
  }, [animated, mood, stepIdx]);

  const basePose: EyePose = !animated
    ? REST_POSE
    : mood === 'happy'
      ? HAPPY_POSE
      : mood === 'working'
        ? WORKING_SEQUENCE[stepIdx % WORKING_SEQUENCE.length]!.pose
        : IDLE_SEQUENCE[stepIdx % IDLE_SEQUENCE.length]!.pose;

  const targetGx = isTypingPrompt ? 0 : basePose.gx;
  const targetGy = isTypingPrompt ? 0.36 : basePose.gy;
  const targetTilt = isTypingPrompt ? 0 : basePose.tilt;
  const targetOpenY = basePose.openY < 0.2 ? 0.08 : isTypingPrompt ? 0.84 : basePose.openY;

  const gx = useSharedValue(targetGx);
  const gy = useSharedValue(targetGy);
  const tilt = useSharedValue(targetTilt);
  const openY = useSharedValue(targetOpenY);
  const floatY = useSharedValue(0);
  const workScale = useSharedValue(1);

  useEffect(() => {
    if (!animated) {
      gx.value = targetGx;
      gy.value = targetGy;
      tilt.value = targetTilt;
      openY.value = targetOpenY;
      return;
    }
    gx.value = withSpring(targetGx, EYE_SPRING);
    gy.value = withSpring(targetGy, EYE_SPRING);
    tilt.value = withSpring(targetTilt, EYE_SPRING);
    openY.value = withSpring(targetOpenY, EYE_SPRING);
  }, [animated, targetGx, targetGy, targetTilt, targetOpenY, gx, gy, tilt, openY]);

  useEffect(() => {
    if (animated && floating) {
      floatY.value = withRepeat(
        withSequence(
          withTiming(-Math.max(3, size * 0.036), {
            duration: 2200,
            easing: Easing.inOut(Easing.ease),
          }),
          withTiming(0, {
            duration: 2200,
            easing: Easing.inOut(Easing.ease),
          }),
        ),
        -1,
        false,
      );
    } else {
      floatY.value = withTiming(0, { duration: 200 });
    }
  }, [animated, floating, size, floatY]);

  useEffect(() => {
    if (animated && mood === 'working') {
      workScale.value = withRepeat(
        withSequence(
          withTiming(1.045, { duration: 650, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.98, { duration: 650, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 650, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
        false,
      );
    } else {
      workScale.value = withTiming(1, { duration: 200 });
    }
  }, [animated, mood, workScale]);

  const u = size / 100;

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }, { scale: workScale.value }],
  }));

  const eyePivotStyle = useAnimatedStyle(() => {
    const centerX = 50 + gx.value * 15.2;
    const centerY = 48 + gy.value * 13.2;
    return {
      position: 'absolute',
      left: (centerX - 4) * u,
      top: (centerY - 4) * u,
      width: 0,
      height: 0,
      transform: [{ rotate: `${tilt.value}deg` }],
    };
  });

  const leftEyeStyle = useAnimatedStyle(() => {
    const absGx = Math.abs(gx.value);
    const halfGap = 11.4 * (1 - 0.16 * absGx) * u;
    const w = 11.8 * (1 - 0.28 * Math.max(0, -gx.value)) * u;
    const h = Math.max(3, 24 * openY.value) * u;
    const offsetY = gx.value * 1.8 * u;
    return {
      position: 'absolute',
      left: -halfGap - w / 2,
      top: offsetY - h / 2,
      width: w,
      height: h,
      borderRadius: Math.min(w, h) / 2,
      backgroundColor: '#120a0a',
    };
  });

  const rightEyeStyle = useAnimatedStyle(() => {
    const absGx = Math.abs(gx.value);
    const halfGap = 11.4 * (1 - 0.16 * absGx) * u;
    const w = 11.8 * (1 - 0.28 * Math.max(0, gx.value)) * u;
    const h = Math.max(3, 24 * openY.value * (1 - 0.06 * absGx)) * u;
    const offsetY = -gx.value * 1.8 * u;
    return {
      position: 'absolute',
      left: halfGap - w / 2,
      top: offsetY - h / 2,
      width: w,
      height: h,
      borderRadius: Math.min(w, h) / 2,
      backgroundColor: '#120a0a',
    };
  });

  return (
    <Animated.View style={[{ width: size, height: size }, containerStyle]}>
      {/* 3D radial-shaded red-700 sphere */}
      <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
        <Defs>
          <RadialGradient id={sphereGradId} cx="34%" cy="26%" r="74%" fx="28%" fy="22%">
            <Stop offset="0%" stopColor="#ef4444" />
            <Stop offset="28%" stopColor="#dc2626" />
            <Stop offset="62%" stopColor="#b91c1c" />
            <Stop offset="88%" stopColor="#991b1b" />
            <Stop offset="100%" stopColor="#7f1d1d" />
          </RadialGradient>

          <RadialGradient id={sheenGradId} cx="30%" cy="22%" r="40%">
            <Stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
            <Stop offset="65%" stopColor="#ffffff" stopOpacity="0.06" />
            <Stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </RadialGradient>

          <RadialGradient id={rimGradId} cx="72%" cy="78%" r="48%">
            <Stop offset="0%" stopColor="#fca5a5" stopOpacity="0.16" />
            <Stop offset="100%" stopColor="#7f1d1d" stopOpacity="0" />
          </RadialGradient>

          <ClipPath id={clipId}>
            <Circle cx="50" cy="50" r="46" />
          </ClipPath>
        </Defs>

        <G clipPath={`url(#${clipId})`}>
          <Circle cx="50" cy="50" r="46" fill={`url(#${sphereGradId})`} />
          <Circle cx="50" cy="50" r="46" fill={`url(#${rimGradId})`} />
          <Circle cx="50" cy="50" r="46" fill={`url(#${sheenGradId})`} />
        </G>
      </Svg>

      {/* Clipped 3D-foreshortened dark capsule eyes (strictly NO mouth) */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 4 * u,
          top: 4 * u,
          width: 92 * u,
          height: 92 * u,
          borderRadius: 46 * u,
          overflow: 'hidden',
        }}
      >
        <Animated.View style={eyePivotStyle}>
          <Animated.View style={leftEyeStyle} />
          <Animated.View style={rightEyeStyle} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const ORB_SIZES = {
  sm: 30,
  md: 48,
  lg: 92,
  hero: 132,
} as const;

export function VerndlyAiOrb({
  size = 'md',
  active = false,
  mood,
  isTypingPrompt = false,
}: {
  size?: keyof typeof ORB_SIZES | number;
  active?: boolean;
  mood?: VerndlyAiMood;
  isTypingPrompt?: boolean;
}) {
  const px = typeof size === 'number' ? size : ORB_SIZES[size];
  const resolvedMood: VerndlyAiMood = mood ?? (active ? 'working' : 'idle');
  const shouldFloat = size === 'hero' || size === 'lg' || (typeof size === 'number' && size >= 80);

  return (
    <VerndlyAiIcon
      size={px}
      mood={resolvedMood}
      isTypingPrompt={isTypingPrompt}
      floating={shouldFloat}
    />
  );
}
