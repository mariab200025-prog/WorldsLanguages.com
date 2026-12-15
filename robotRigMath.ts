/**
 * Pure deterministic kinematics and 10-state animation controller for:
 * 1) Layered 2.5D full-body articulated LingoBot Tutor (`computeRobotRigPose`)
 * 2) Voice Orb American Female AI Tutor portrait (`computeVoiceOrbPose`)
 *
 * Zero DOM/Canvas imports so every motion rule (YES nod, NO shake, zero mouth open
 * when silent, blinking curves, two-arm gestures, eye gaze) is unit-testable via node:test.
 */

import type { LipSyncVisemes } from './lipSyncEngine';

export type RobotTutorState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'HAPPY'
  | 'CORRECT'
  | 'INCORRECT'
  | 'EXPLAINING'
  | 'GREETING'
  | 'GOODBYE';

export type RobotArmGestureMode =
  | 'rest'
  | 'explain'
  | 'wave'
  | 'thumbsUp'
  | 'reassure'
  | 'chinThink';

export type RobotGlowTone = 'cyan' | 'emerald' | 'amber' | 'violet';

export interface RobotRigPose {
  state: RobotTutorState;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  headBobY: number;
  torsoBreathY: number;
  torsoScaleY: number;
  torsoLeanX: number;
  torsoLeanPitch: number;
  eyeGazeX: number;
  eyeGazeY: number;
  blinkAmount: number;
  happyEyeCrinkle: number;
  browOffsetY: number;
  browTilt: number;
  mouthOpen: number;
  mouthWide: number;
  mouthRound: number;
  mouthSmile: number;
  upperLipLift: number;
  rightArmMode: RobotArmGestureMode;
  rightArmRaise: number;
  rightArmWaveAngle: number;
  leftArmMode: RobotArmGestureMode;
  leftArmRaise: number;
  leftArmWaveAngle: number;
  chestGlowIntensity: number;
  headphoneGlowIntensity: number;
  micGlowIntensity: number;
  glowTone: RobotGlowTone;
  isQuestion: boolean;
}

export type VoiceOrbPhase =
  | 'idle'
  | 'requesting_mic'
  | 'listening'
  | 'voice_detected'
  | 'recording_clip'
  | 'transcribing'
  | 'thinking'
  | 'buffering_tts'
  | 'speaking'
  | 'paused'
  | 'error';

export interface VoiceOrbAvatarPose {
  phase: VoiceOrbPhase;
  headRoll: number;
  headBobY: number;
  headShiftX: number;
  breathScale: number;
  eyeGazeX: number;
  eyeGazeY: number;
  blinkAmount: number;
  browOffsetY: number;
  browTilt: number;
  happyEyeCrinkle: number;
  mouthOpen: number;
  mouthWide: number;
  mouthRound: number;
  mouthSmile: number;
  upperLipLift: number;
}

export const ALL_ROBOT_TUTOR_STATES: readonly RobotTutorState[] = [
  'IDLE',
  'LISTENING',
  'THINKING',
  'SPEAKING',
  'HAPPY',
  'CORRECT',
  'INCORRECT',
  'EXPLAINING',
  'GREETING',
  'GOODBYE',
] as const;

export function normalizeRobotTutorState(raw: unknown): RobotTutorState {
  if (typeof raw !== 'string') return 'IDLE';
  const upper = raw.trim().toUpperCase();
  if (ALL_ROBOT_TUTOR_STATES.includes(upper as RobotTutorState)) {
    return upper as RobotTutorState;
  }
  return 'IDLE';
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

/**
 * Deterministic organic double-blink curve (0 = open, 1 = closed).
 */
export function evaluateRobotBlink(elapsedSec: number): number {
  const period = 3.6;
  const cycle = Math.floor(Math.max(0, elapsedSec) / period);
  const local = Math.max(0, elapsedSec) - cycle * period;
  const jitter = (((Math.sin(cycle * 19.37 + 1.1) * 43758.5453) % 1) + 1) % 1;
  const start = 0.55 + jitter * 1.9;
  const dur = 0.16;

  const pulse = (t: number, s: number, d: number) => {
    const u = (t - s) / d;
    if (u <= 0 || u >= 1) return 0;
    if (u < 0.4) {
      const p = u / 0.4;
      return p * p * (3 - 2 * p);
    }
    const p = 1 - (u - 0.4) / 0.6;
    return p * p * (3 - 2 * p);
  };

  let weight = pulse(local, start, dur);
  if (cycle % 4 === 2) {
    weight = Math.max(weight, pulse(local, start + 0.23, 0.14) * 0.94);
  }
  return clamp(weight, 0, 1);
}

/**
 * Compute full articulated 2.5D robot rig pose for a given timestamp and live audio state.
 * Guarantees mouthOpen === 0 whenever speech audio is inactive so the tutor never mouths silently.
 */
export function computeRobotRigPose(params: {
  state: RobotTutorState;
  elapsedSec: number;
  stateElapsedSec?: number;
  visemes?: LipSyncVisemes | null;
  isAudioSpeaking: boolean;
  micEnergy?: number;
  pointerX?: number;
  pointerY?: number;
  isQuestion?: boolean;
  reducedMotion?: boolean;
}): RobotRigPose {
  const {
    state,
    elapsedSec: t,
    stateElapsedSec = elapsedSecOrDefault(params.elapsedSec, params.stateElapsedSec),
    visemes,
    isAudioSpeaking,
    micEnergy = 0,
    pointerX = 0,
    pointerY = 0,
    isQuestion = false,
    reducedMotion = false,
  } = params;

  const motion = reducedMotion ? 0.2 : 1;
  const px = clamp(pointerX, -1, 1);
  const py = clamp(pointerY, -1, 1);
  const speechEnergy = isAudioSpeaking ? clamp(visemes?.energy ?? 0.35, 0, 1) : 0;
  const voiceIn = clamp(micEnergy, 0, 1);

  const breath = Math.sin(t * 1.55);
  const torsoBreathY = breath * 3.0 * motion;
  const torsoScaleY = 1 + breath * 0.009 * motion;
  let torsoLeanX = Math.sin(t * 0.48) * 3.2 * motion;
  let torsoLeanPitch = breath * 0.01 * motion;
  const blinkAmount = evaluateRobotBlink(t);

  // Subtle natural human micro-saccades even when cursor isn't moving
  const saccadeX = Math.sin(t * 0.72) * 0.15 + Math.sin(t * 1.9 + 0.7) * 0.06;
  const saccadeY = Math.cos(t * 0.51) * 0.1;

  let headPitch = breath * 0.016 * motion;
  let headYaw = Math.sin(t * 0.42) * 0.032 * motion + px * 0.045;
  let headRoll = Math.sin(t * 0.31 + 0.6) * 0.025 * motion;
  let headBobY = breath * 2.4 * motion;

  let eyeGazeX = clamp(px * 0.65 + saccadeX * motion, -1, 1);
  let eyeGazeY = clamp(py * 0.5 + saccadeY * motion, -1, 1);
  let happyEyeCrinkle = 0;
  let browOffsetY = breath * -0.4 * motion;
  let browTilt = 0;

  let mouthSmile = 0.4;
  let rightArmMode: RobotArmGestureMode = 'rest';
  let rightArmRaise = 0.08 + breath * 0.035 * motion;
  let rightArmWaveAngle = 0;
  let leftArmMode: RobotArmGestureMode = 'rest';
  let leftArmRaise = 0.05 + breath * 0.025 * motion;
  let leftArmWaveAngle = 0;

  let chestGlowIntensity = 0.48 + (breath * 0.5 + 0.5) * 0.16;
  let headphoneGlowIntensity = 0.46 + (breath * 0.5 + 0.5) * 0.14;
  let micGlowIntensity = 0.35;
  let glowTone: RobotGlowTone = 'cyan';

  switch (state) {
    case 'GREETING': {
      // Enthusiastic wave + welcoming head tilt + bright smile + supportive open left posture
      const waveCycle = Math.sin(t * 7.2) * Math.exp(-Math.max(0, stateElapsedSec - 2.8) * 0.45);
      headRoll = (0.068 + Math.sin(t * 2.4) * 0.026) * motion;
      headPitch = -0.04 + Math.sin(t * 3.1) * 0.03 * motion;
      headBobY += -2.8 * motion;
      torsoLeanX = -4.0 * motion;
      mouthSmile = 0.85;
      happyEyeCrinkle = 0.38;
      browOffsetY = -3.0;
      rightArmMode = 'wave';
      rightArmRaise = 0.94;
      rightArmWaveAngle = waveCycle * 0.44 * motion;
      leftArmMode = 'explain';
      leftArmRaise = 0.24;
      leftArmWaveAngle = Math.sin(t * 2.4) * 0.06 * motion;
      chestGlowIntensity = 0.88 + Math.sin(t * 4) * 0.15;
      headphoneGlowIntensity = 0.82;
      glowTone = 'cyan';
      break;
    }
    case 'GOODBYE': {
      const waveCycle = Math.sin(t * 6.4);
      headRoll = 0.058 * motion;
      headPitch = 0.04 + Math.sin(t * 2.2) * 0.038 * motion;
      mouthSmile = 0.74;
      happyEyeCrinkle = 0.26;
      browOffsetY = -2.0;
      rightArmMode = 'wave';
      rightArmRaise = 0.9;
      rightArmWaveAngle = waveCycle * 0.38 * motion;
      leftArmMode = 'rest';
      leftArmRaise = 0.12;
      chestGlowIntensity = 0.72;
      headphoneGlowIntensity = 0.72;
      glowTone = 'cyan';
      break;
    }
    case 'LISTENING': {
      // Attentive lean-in, direct eye contact, micro-nods synced to user speech energy
      torsoLeanPitch = 0.045 * motion;
      torsoLeanX = 2.5 * motion;
      headRoll = 0.075 * motion;
      headPitch = 0.035 + Math.max(0, Math.sin(t * 2.4)) * (0.028 + voiceIn * 0.08) * motion;
      headYaw = px * 0.06;
      headBobY += (2.2 + voiceIn * 2.8) * motion;
      eyeGazeX = clamp(px * 0.4, -0.6, 0.6);
      eyeGazeY = clamp(py * 0.3, -0.5, 0.5);
      browOffsetY = -1.8 - voiceIn * 1.6;
      mouthSmile = 0.48 + voiceIn * 0.12;
      rightArmMode = 'explain';
      rightArmRaise = 0.22 + voiceIn * 0.12;
      rightArmWaveAngle = Math.sin(t * 1.6) * 0.04 * motion;
      leftArmMode = 'rest';
      leftArmRaise = 0.12;
      headphoneGlowIntensity = 0.9 + voiceIn * 0.45;
      micGlowIntensity = 0.8 + voiceIn * 0.55;
      chestGlowIntensity = 0.65 + voiceIn * 0.45;
      glowTone = 'cyan';
      break;
    }
    case 'THINKING': {
      // Reflective upward-right gaze + raised asymmetric brow + right hand near chin
      torsoLeanX = -3.0 * motion;
      headYaw = 0.11 * motion;
      headRoll = -0.075 * motion;
      headPitch = -0.075 + Math.sin(t * 1.1) * 0.022 * motion;
      eyeGazeX = 0.55 + Math.sin(t * 0.9) * 0.12;
      eyeGazeY = -0.48;
      browOffsetY = -1.6;
      browTilt = 0.18;
      mouthSmile = 0.16;
      rightArmMode = 'chinThink';
      rightArmRaise = 0.72;
      leftArmMode = 'rest';
      leftArmRaise = 0.08;
      chestGlowIntensity = 0.55 + (Math.sin(t * 5.2) * 0.5 + 0.5) * 0.55;
      headphoneGlowIntensity = 0.68 + (Math.cos(t * 4.6) * 0.5 + 0.5) * 0.35;
      glowTone = 'violet';
      break;
    }
    case 'CORRECT': {
      // Positive 2-beat YES nod + celebratory raised hand + warm Duchenne smile
      const nodEnvelope = Math.exp(-Math.max(0, stateElapsedSec - 1.5) * 0.85);
      const yesNod = Math.sin(stateElapsedSec * 9.0) * 0.24 * nodEnvelope;
      headPitch = 0.065 + Math.max(-0.08, yesNod) * motion;
      headBobY += Math.sin(stateElapsedSec * 9.0) * 6.8 * nodEnvelope * motion;
      headYaw = 0.02 * motion;
      headRoll = 0.042 * motion;
      torsoLeanPitch = 0.03 * nodEnvelope * motion;
      happyEyeCrinkle = 0.58;
      browOffsetY = -3.2;
      mouthSmile = 0.94;
      rightArmMode = 'thumbsUp';
      rightArmRaise = 0.88;
      leftArmMode = 'explain';
      leftArmRaise = 0.36;
      leftArmWaveAngle = 0.12 * motion;
      chestGlowIntensity = 1.2 + Math.sin(t * 6) * 0.18;
      headphoneGlowIntensity = 1.08;
      glowTone = 'emerald';
      break;
    }
    case 'INCORRECT': {
      // Gentle empathetic NO head shake + reassuring open-palm hand + warm amber pulse
      const shakeEnvelope = Math.exp(-Math.max(0, stateElapsedSec - 1.4) * 0.95);
      const noShake = Math.sin(stateElapsedSec * 10.2) * 0.24 * shakeEnvelope;
      headYaw = noShake * motion;
      headPitch = 0.035;
      headRoll = -0.052 * motion;
      browOffsetY = -0.9;
      browTilt = -0.2;
      mouthSmile = 0.16;
      rightArmMode = 'reassure';
      rightArmRaise = 0.58;
      rightArmWaveAngle = Math.sin(t * 3.4) * 0.09 * motion;
      leftArmMode = 'rest';
      leftArmRaise = 0.16;
      chestGlowIntensity = 0.85 + Math.sin(t * 4.5) * 0.15;
      headphoneGlowIntensity = 0.72;
      glowTone = 'amber';
      break;
    }
    case 'HAPPY': {
      headRoll = Math.sin(t * 1.9) * 0.058 * motion;
      headBobY += Math.sin(t * 3.2) * 3.2 * motion;
      happyEyeCrinkle = 0.7;
      browOffsetY = -2.8;
      mouthSmile = 0.96;
      rightArmMode = 'thumbsUp';
      rightArmRaise = 0.78;
      leftArmMode = 'explain';
      leftArmRaise = 0.38;
      leftArmWaveAngle = Math.sin(t * 2.5) * 0.08 * motion;
      chestGlowIntensity = 1.08 + Math.sin(t * 5) * 0.2;
      headphoneGlowIntensity = 0.98;
      glowTone = 'emerald';
      break;
    }
    case 'EXPLAINING': {
      // Clear two-handed open-palm teaching gestures coupled to speech energy
      const beat = Math.sin(t * 2.8) * (0.38 + speechEnergy * 0.62) * motion;
      const counterBeat = Math.cos(t * 2.2 + 0.6) * (0.32 + speechEnergy * 0.58) * motion;
      torsoLeanPitch = 0.032 * motion;
      torsoLeanX = Math.sin(t * 0.9) * 4.0 * motion;
      headPitch = 0.02 + Math.sin(t * 1.9) * 0.048 * motion;
      headYaw = Math.sin(t * 0.9) * 0.075 * motion + px * 0.035;
      headRoll = 0.045 + Math.cos(t * 1.1) * 0.032 * motion;
      browOffsetY = -2.2 - speechEnergy * 1.8;
      mouthSmile = 0.44;
      rightArmMode = 'explain';
      rightArmRaise = 0.64 + beat * 0.18;
      rightArmWaveAngle = beat * 0.16;
      leftArmMode = 'explain';
      leftArmRaise = 0.52 + counterBeat * 0.18;
      leftArmWaveAngle = counterBeat * 0.15;
      chestGlowIntensity = 0.74 + speechEnergy * 0.48;
      headphoneGlowIntensity = 0.78 + speechEnergy * 0.35;
      glowTone = 'cyan';
      break;
    }
    case 'SPEAKING': {
      const beat = Math.sin(t * 2.6) * (0.34 + speechEnergy * 0.66) * motion;
      const counterBeat = Math.cos(t * 2.0 + 0.7) * (0.28 + speechEnergy * 0.55) * motion;
      torsoLeanPitch = (0.02 + speechEnergy * 0.02) * motion;
      torsoLeanX = Math.sin(t * 0.78) * 3.8 * motion;
      headPitch = Math.sin(t * 3.1) * (0.026 + speechEnergy * 0.055) * motion;
      headYaw = Math.sin(t * 0.95) * 0.075 * motion + px * 0.045;
      headRoll =
        (isQuestion ? 0.062 : 0) * motion + Math.sin(t * 0.75 + 0.4) * 0.045 * motion;
      browOffsetY = (isQuestion ? -2.4 : -1.3) - speechEnergy * 2.0;
      browTilt = isQuestion ? 0.12 : 0;
      mouthSmile = isQuestion ? 0.56 : 0.5;
      rightArmMode = 'explain';
      rightArmRaise = 0.56 + beat * 0.2;
      rightArmWaveAngle = beat * 0.14;
      leftArmMode = 'explain';
      leftArmRaise = 0.32 + counterBeat * 0.15;
      leftArmWaveAngle = counterBeat * 0.12;
      chestGlowIntensity = 0.74 + speechEnergy * 0.55;
      headphoneGlowIntensity = 0.78 + speechEnergy * 0.45;
      glowTone = 'cyan';
      break;
    }
    case 'IDLE':
    default: {
      mouthSmile = 0.42;
      rightArmMode = 'rest';
      rightArmRaise = 0.08 + breath * 0.03 * motion;
      leftArmMode = 'rest';
      leftArmRaise = 0.05 + breath * 0.02 * motion;
      chestGlowIntensity = 0.46 + (breath * 0.5 + 0.5) * 0.14;
      headphoneGlowIntensity = 0.44 + (breath * 0.5 + 0.5) * 0.12;
      glowTone = 'cyan';
      break;
    }
  }

  // CRITICAL: Strict speech-synced mouth clamping — never keep mouth open after audio finishes!
  const mouthOpen = isAudioSpeaking ? clamp(visemes?.jawOpen ?? 0, 0, 1) : 0;
  const mouthWide = isAudioSpeaking ? clamp(visemes?.mouthWide ?? 0.2, 0, 1) : 0;
  const mouthRound = isAudioSpeaking ? clamp(visemes?.mouthRound ?? 0, 0, 1) : 0;
  const upperLipLift = isAudioSpeaking ? clamp(visemes?.upperLipLift ?? 0, 0, 1) : 0;

  return {
    state,
    headPitch,
    headYaw,
    headRoll,
    headBobY,
    torsoBreathY,
    torsoScaleY,
    torsoLeanX,
    torsoLeanPitch,
    eyeGazeX,
    eyeGazeY,
    blinkAmount,
    happyEyeCrinkle,
    browOffsetY,
    browTilt,
    mouthOpen,
    mouthWide,
    mouthRound,
    mouthSmile,
    upperLipLift,
    rightArmMode,
    rightArmRaise,
    rightArmWaveAngle,
    leftArmMode,
    leftArmRaise,
    leftArmWaveAngle,
    chestGlowIntensity,
    headphoneGlowIntensity,
    micGlowIntensity,
    glowTone,
    isQuestion,
  };
}

/**
 * Deterministic pose generator for the Voice Orb American adult female AI tutor portrait.
 * Guarantees mouthOpen === 0 when audio is silent so her lips stay naturally closed.
 */
export function computeVoiceOrbPose(params: {
  phase: VoiceOrbPhase;
  elapsedSec: number;
  visemes?: LipSyncVisemes | null;
  isAudioSpeaking: boolean;
  micEnergy?: number;
  isQuestion?: boolean;
  reducedMotion?: boolean;
}): VoiceOrbAvatarPose {
  const {
    phase,
    elapsedSec: t,
    visemes,
    isAudioSpeaking,
    micEnergy = 0,
    isQuestion = false,
    reducedMotion = false,
  } = params;

  const motion = reducedMotion ? 0.2 : 1;
  const speechEnergy = isAudioSpeaking ? clamp(visemes?.energy ?? 0.35, 0, 1) : 0;
  const voiceIn = clamp(micEnergy, 0, 1);

  const breath = Math.sin(t * 1.45);
  const blinkAmount = evaluateRobotBlink(t + 0.7);
  const breathScale = 1 + breath * 0.007 * motion;

  let headRoll = Math.sin(t * 0.36 + 0.4) * 0.018 * motion;
  let headBobY = breath * 1.8 * motion;
  let headShiftX = Math.sin(t * 0.45) * 1.6 * motion;
  let eyeGazeX = Math.sin(t * 0.65) * 0.14 * motion;
  let eyeGazeY = Math.cos(t * 0.48) * 0.08 * motion;
  let browOffsetY = breath * -0.3 * motion;
  let browTilt = 0;
  let happyEyeCrinkle = 0;
  let mouthSmile = 0.42;

  if (phase === 'listening' || phase === 'voice_detected' || phase === 'recording_clip') {
    headRoll = 0.035 * motion;
    headBobY += Math.max(0, Math.sin(t * 2.2)) * (1.2 + voiceIn * 2.6) * motion;
    eyeGazeX = Math.sin(t * 0.5) * 0.06 * motion;
    eyeGazeY = 0;
    browOffsetY = -1.4 - voiceIn * 1.2;
    happyEyeCrinkle = 0.16;
    mouthSmile = 0.52 + voiceIn * 0.1;
  } else if (phase === 'thinking' || phase === 'transcribing' || phase === 'buffering_tts') {
    headRoll = -0.042 * motion;
    headBobY += -1.5 * motion;
    eyeGazeX = 0.45 + Math.sin(t * 0.8) * 0.1;
    eyeGazeY = -0.36;
    browOffsetY = -1.1;
    browTilt = 0.14;
    mouthSmile = 0.22;
  } else if (phase === 'speaking' || isAudioSpeaking) {
    headRoll =
      (isQuestion ? 0.045 : 0) * motion + Math.sin(t * 0.85) * 0.03 * motion;
    headBobY += Math.sin(t * 2.9) * (1.4 + speechEnergy * 2.4) * motion;
    headShiftX = Math.sin(t * 0.72) * 2.2 * motion;
    eyeGazeX = Math.sin(t * 0.6) * 0.12 * motion;
    eyeGazeY = Math.cos(t * 0.52) * 0.06 * motion;
    browOffsetY = (isQuestion ? -2.2 : -1.2) - speechEnergy * 1.6;
    browTilt = isQuestion ? 0.1 : 0;
    happyEyeCrinkle = 0.25;
    mouthSmile = isQuestion ? 0.56 : 0.48;
  } else if (phase === 'paused') {
    headRoll = 0.015 * motion;
    mouthSmile = 0.3;
  } else if (phase === 'error') {
    headRoll = -0.025 * motion;
    browOffsetY = -0.5;
    browTilt = -0.14;
    mouthSmile = 0.18;
  }

  const mouthOpen = isAudioSpeaking ? clamp(visemes?.jawOpen ?? 0, 0, 1) : 0;
  const mouthWide = isAudioSpeaking ? clamp(visemes?.mouthWide ?? 0.2, 0, 1) : 0;
  const mouthRound = isAudioSpeaking ? clamp(visemes?.mouthRound ?? 0, 0, 1) : 0;
  const upperLipLift = isAudioSpeaking ? clamp(visemes?.upperLipLift ?? 0, 0, 1) : 0;

  return {
    phase,
    headRoll,
    headBobY,
    headShiftX,
    breathScale,
    eyeGazeX,
    eyeGazeY,
    blinkAmount,
    browOffsetY,
    browTilt,
    happyEyeCrinkle,
    mouthOpen,
    mouthWide,
    mouthRound,
    mouthSmile,
    upperLipLift,
  };
}

function elapsedSecOrDefault(elapsed: number, stateElapsed?: number): number {
  return typeof stateElapsed === 'number' && Number.isFinite(stateElapsed)
    ? Math.max(0, stateElapsed)
    : elapsed;
}
