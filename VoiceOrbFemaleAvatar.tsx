import { memo, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { VOICE_ORB_TUTOR_IMAGE_URL } from '../data/scenarios';
import {
  averageSampledColor,
  drawNaturalAnimatedEye,
  extractEyebrowPatch,
  extractIrisPatch,
  inpaintBrowRegionOnCanvas,
} from '../utils/avatarCanvasHelpers';
import type { LipSyncVisemes } from '../utils/lipSyncEngine';
import {
  computeVoiceOrbPose,
  type VoiceOrbAvatarPose,
  type VoiceOrbPhase,
} from '../utils/robotRigMath';

interface VoiceOrbFemaleAvatarProps {
  phase: VoiceOrbPhase;
  visemesRef?: MutableRefObject<LipSyncVisemes>;
  isAudioSpeaking: boolean;
  micEnergyRef?: MutableRefObject<number>;
  isQuestion?: boolean;
}

const SRC_W = 1672;
const SRC_H = 941;

// Exact circular portrait framing centered cleanly on the American adult female AI tutor
// in public/assets/aistudio/image_4eb03771.png (excludes wall sign, preserves full face + hair + shirt collar)
const ORB_CROP = { x: 406, y: 52, size: 552 };
const HEAD_PIVOT = { x: 682, y: 542 };
const FACE_TILT_RAD = Math.atan2(306 - 312, 744 - 618); // ~ -0.0475 rad
const EYE_LEFT = { x: 618, y: 312, rx: 24, ry: 13.5 };
const EYE_RIGHT = { x: 744, y: 306, rx: 24, ry: 13.5 };
const BROW_LEFT = { x: 572, y: 263, w: 86, h: 24 };
const BROW_RIGHT = { x: 702, y: 256, w: 90, h: 24 };
const MOUTH_CENTER = { x: 688, y: 438, rx: 40, ry: 16 };
const LOWER_JAW_BOX = { x: 632, y: 435, w: 112, h: 66 };

interface FemaleOrbLayers {
  portraitCanvas: HTMLCanvasElement;
  leftIris: HTMLCanvasElement;
  rightIris: HTMLCanvasElement;
  leftBrow: HTMLCanvasElement;
  rightBrow: HTMLCanvasElement;
  lowerLipJawPatch: HTMLCanvasElement;
  skinUpper: string;
  skinBase: string;
  skinShadow: string;
  lidColor: string;
  lipColor: string;
  lipShadow: string;
}

function buildFemaleOrbLayers(img: HTMLImageElement): FemaleOrbLayers {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = SRC_W;
  srcCanvas.height = SRC_H;
  const sctx = srcCanvas.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(img, 0, 0, SRC_W, SRC_H);

  const imgData = sctx.getImageData(0, 0, SRC_W, SRC_H);

  const upperMouthSkin = averageSampledColor(imgData, SRC_W, [
    [662, 412],
    [688, 410],
    [714, 412],
  ]);
  const lowerMouthSkin = averageSampledColor(imgData, SRC_W, [
    [658, 468],
    [688, 475],
    [718, 466],
  ]);
  const lidTone = averageSampledColor(imgData, SRC_W, [
    [618, 294],
    [744, 288],
  ]);
  const lipTone = averageSampledColor(imgData, SRC_W, [
    [676, 442],
    [690, 443],
    [704, 440],
  ]);

  const leftIris = extractIrisPatch(srcCanvas, EYE_LEFT, 1.32);
  const rightIris = extractIrisPatch(srcCanvas, EYE_RIGHT, 1.32);
  const leftBrow = extractEyebrowPatch(srcCanvas, BROW_LEFT);
  const rightBrow = extractEyebrowPatch(srcCanvas, BROW_RIGHT);

  // Extract lower-lip + chin patch so speaking drops her real lower lip smoothly
  const lowerLipJawPatch = document.createElement('canvas');
  lowerLipJawPatch.width = LOWER_JAW_BOX.w;
  lowerLipJawPatch.height = LOWER_JAW_BOX.h;
  const jctx = lowerLipJawPatch.getContext('2d')!;
  jctx.drawImage(
    srcCanvas,
    LOWER_JAW_BOX.x,
    LOWER_JAW_BOX.y,
    LOWER_JAW_BOX.w,
    LOWER_JAW_BOX.h,
    0,
    0,
    LOWER_JAW_BOX.w,
    LOWER_JAW_BOX.h
  );
  jctx.globalCompositeOperation = 'destination-in';
  const jGrad = jctx.createRadialGradient(
    LOWER_JAW_BOX.w / 2,
    LOWER_JAW_BOX.h * 0.42,
    LOWER_JAW_BOX.w * 0.16,
    LOWER_JAW_BOX.w / 2,
    LOWER_JAW_BOX.h * 0.48,
    LOWER_JAW_BOX.w * 0.5
  );
  jGrad.addColorStop(0, 'rgba(0,0,0,1)');
  jGrad.addColorStop(0.68, 'rgba(0,0,0,0.92)');
  jGrad.addColorStop(1, 'rgba(0,0,0,0)');
  jctx.fillStyle = jGrad;
  jctx.fillRect(0, 0, LOWER_JAW_BOX.w, LOWER_JAW_BOX.h);
  jctx.globalCompositeOperation = 'source-over';

  // Clean forehead behind brows on the cropped base portrait so animated brows move cleanly
  const portraitCanvas = document.createElement('canvas');
  portraitCanvas.width = SRC_W;
  portraitCanvas.height = SRC_H;
  const pctx = portraitCanvas.getContext('2d', { willReadFrequently: true })!;
  pctx.drawImage(srcCanvas, 0, 0);
  inpaintBrowRegionOnCanvas(pctx, SRC_W, SRC_H, BROW_LEFT);
  inpaintBrowRegionOnCanvas(pctx, SRC_W, SRC_H, BROW_RIGHT);

  return {
    portraitCanvas,
    leftIris,
    rightIris,
    leftBrow,
    rightBrow,
    lowerLipJawPatch,
    skinUpper: upperMouthSkin.base,
    skinBase: lowerMouthSkin.base,
    skinShadow: lowerMouthSkin.shadow,
    lidColor: lidTone.base,
    lipColor: lipTone.base,
    lipShadow: lipTone.shadow,
  };
}

function drawFemaleOrbMouth(
  ctx: CanvasRenderingContext2D,
  pose: VoiceOrbAvatarPose,
  layers: FemaleOrbLayers
): void {
  const open = pose.mouthOpen; // Strictly 0 when audio is silent!
  if (open < 0.04) {
    // Keep her natural authentic closed pink lips completely intact when silent!
    return;
  }

  ctx.save();
  ctx.translate(MOUTH_CENTER.x, MOUTH_CENTER.y);
  ctx.rotate(FACE_TILT_RAD);

  const jawDrop = 2 + open * 15;
  const halfW = (28 + pose.mouthWide * 6 - pose.mouthRound * 8) * (1 - open * 0.06);
  const smileLift = (pose.mouthSmile - 0.35) * 4;

  // Draw lowered chin/lower-lip patch first so lower lip moves down realistically
  ctx.save();
  ctx.rotate(-FACE_TILT_RAD);
  ctx.drawImage(
    layers.lowerLipJawPatch,
    LOWER_JAW_BOX.x - MOUTH_CENTER.x,
    LOWER_JAW_BOX.y - MOUTH_CENTER.y + jawDrop * 0.65
  );
  ctx.restore();

  // Oral cavity & natural upper teeth inside parted lips
  ctx.beginPath();
  ctx.moveTo(-halfW, -1 - smileLift * 0.2);
  ctx.quadraticCurveTo(0, -3 - pose.upperLipLift * 3, halfW, -1 - smileLift * 0.2);
  ctx.quadraticCurveTo(0, 4 + jawDrop + smileLift * 0.2, -halfW, -1 - smileLift * 0.2);
  ctx.closePath();

  ctx.save();
  ctx.clip();

  const cavGrad = ctx.createLinearGradient(0, -4, 0, jawDrop + 6);
  cavGrad.addColorStop(0, '#44131c');
  cavGrad.addColorStop(0.55, '#681c28');
  cavGrad.addColorStop(1, '#852936');
  ctx.fillStyle = cavGrad;
  ctx.fillRect(-halfW - 4, -8, halfW * 2 + 8, jawDrop + 20);

  // Soft natural upper teeth row
  ctx.fillStyle = 'rgba(247, 246, 248, 0.94)';
  ctx.beginPath();
  ctx.roundRect(-halfW * 0.72, -3.5, halfW * 1.44, Math.min(7.5, 3 + open * 4.5), 3);
  ctx.fill();

  // Subtle tongue hint on wider open vowels
  if (open > 0.35) {
    ctx.fillStyle = '#c45b68';
    ctx.beginPath();
    ctx.ellipse(0, jawDrop * 0.72 + 2, halfW * 0.48, Math.max(3, jawDrop * 0.32), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Upper & lower natural pink lip contours
  ctx.strokeStyle = layers.lipShadow;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-halfW, -1 - smileLift * 0.2);
  ctx.quadraticCurveTo(0, -3.5 - pose.upperLipLift * 3, halfW, -1 - smileLift * 0.2);
  ctx.stroke();

  ctx.strokeStyle = layers.lipColor;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-halfW * 0.92, 0.5);
  ctx.quadraticCurveTo(0, 5.5 + jawDrop, halfW * 0.92, 0.5);
  ctx.stroke();

  ctx.restore();
}

export const VoiceOrbFemaleAvatar = memo(function VoiceOrbFemaleAvatar({
  phase,
  visemesRef,
  isAudioSpeaking,
  micEnergyRef,
  isQuestion = false,
}: VoiceOrbFemaleAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layersRef = useRef<FemaleOrbLayers | null>(null);
  const liveRef = useRef({ phase, visemesRef, isAudioSpeaking, micEnergyRef, isQuestion });
  liveRef.current = { phase, visemesRef, isAudioSpeaking, micEnergyRef, isQuestion };

  const [ready, setReady] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      layersRef.current = buildFemaleOrbLayers(img);
      setReady(true);
    };
    img.onerror = () => {
      if (!cancelled) setImgFailed(true);
    };
    img.src = VOICE_ORB_TUTOR_IMAGE_URL;
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ready) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const startMs = performance.now();

    const renderFrame = (nowMs: number) => {
      const layers = layersRef.current;
      if (!layers) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const size = Math.max(120, Math.round(Math.min(rect.width || 156, rect.height || 156) * dpr));
      if (canvas.width !== size || canvas.height !== size) {
        canvas.width = size;
        canvas.height = size;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const {
        phase: curPhase,
        visemesRef: vRef,
        isAudioSpeaking: speakingNow,
        micEnergyRef: mRef,
        isQuestion: questionNow,
      } = liveRef.current;

      const pose = computeVoiceOrbPose({
        phase: curPhase,
        elapsedSec: (nowMs - startMs) / 1000,
        visemes: vRef?.current ?? null,
        isAudioSpeaking: speakingNow,
        micEnergy: mRef?.current ?? 0,
        isQuestion: questionNow,
        reducedMotion,
      });

      const scale = size / ORB_CROP.size;

      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(-ORB_CROP.x, -ORB_CROP.y);

      // Gentle head + upper-shoulder breathing & tilt pivoted at neck base
      ctx.translate(HEAD_PIVOT.x + pose.headShiftX, HEAD_PIVOT.y + pose.headBobY);
      ctx.rotate(pose.headRoll);
      ctx.scale(pose.breathScale, pose.breathScale);
      ctx.translate(-HEAD_PIVOT.x, -HEAD_PIVOT.y);

      // Draw slightly oversized portrait crop so gentle tilts never show empty corners
      ctx.drawImage(
        layers.portraitCanvas,
        ORB_CROP.x - 45,
        ORB_CROP.y - 45,
        ORB_CROP.size + 90,
        ORB_CROP.size + 90,
        ORB_CROP.x - 45,
        ORB_CROP.y - 45,
        ORB_CROP.size + 90,
        ORB_CROP.size + 90
      );

      // Animated left & right eyebrows
      ctx.save();
      ctx.translate(BROW_LEFT.x + BROW_LEFT.w / 2, BROW_LEFT.y + BROW_LEFT.h / 2 + pose.browOffsetY);
      ctx.rotate(pose.browTilt * 0.35);
      ctx.drawImage(layers.leftBrow, -BROW_LEFT.w / 2, -BROW_LEFT.h / 2);
      ctx.restore();

      ctx.save();
      ctx.translate(
        BROW_RIGHT.x + BROW_RIGHT.w / 2,
        BROW_RIGHT.y + BROW_RIGHT.h / 2 + pose.browOffsetY
      );
      ctx.rotate(-pose.browTilt * 0.25);
      ctx.drawImage(layers.rightBrow, -BROW_RIGHT.w / 2, -BROW_RIGHT.h / 2);
      ctx.restore();

      // Natural blinking, subtle gaze shift & warm smile crinkles
      drawNaturalAnimatedEye({
        ctx,
        localX: EYE_LEFT.x,
        localY: EYE_LEFT.y,
        rx: EYE_LEFT.rx,
        ry: EYE_LEFT.ry,
        tiltRad: FACE_TILT_RAD,
        irisPatch: layers.leftIris,
        eyeGazeX: pose.eyeGazeX,
        eyeGazeY: pose.eyeGazeY,
        blinkAmount: pose.blinkAmount,
        happyEyeCrinkle: pose.happyEyeCrinkle,
        skinUpper: layers.skinUpper,
        skinBase: layers.skinBase,
        skinShadow: layers.skinShadow,
        lidColor: layers.lidColor,
        maxGazeShiftX: 3.6,
        maxGazeShiftY: 2.2,
      });

      drawNaturalAnimatedEye({
        ctx,
        localX: EYE_RIGHT.x,
        localY: EYE_RIGHT.y,
        rx: EYE_RIGHT.rx,
        ry: EYE_RIGHT.ry,
        tiltRad: FACE_TILT_RAD,
        irisPatch: layers.rightIris,
        eyeGazeX: pose.eyeGazeX,
        eyeGazeY: pose.eyeGazeY,
        blinkAmount: pose.blinkAmount,
        happyEyeCrinkle: pose.happyEyeCrinkle,
        skinUpper: layers.skinUpper,
        skinBase: layers.skinBase,
        skinShadow: layers.skinShadow,
        lidColor: layers.lidColor,
        maxGazeShiftX: 3.6,
        maxGazeShiftY: 2.2,
      });

      // Audio-gated lip synchronization (untouched natural closed lips when silent)
      drawFemaleOrbMouth(ctx, pose, layers);

      ctx.restore();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [ready]);

  if (imgFailed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-blue-100 to-slate-200 text-slate-800 dark:from-slate-800 dark:to-slate-900 dark:text-slate-100">
        <span className="font-display text-2xl font-semibold">AI</span>
        <span className="text-[11px] font-medium">Voice Tutor</span>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-full bg-slate-900">
      <canvas
        ref={canvasRef}
        data-testid="voice-orb-female-canvas"
        aria-label="Animated American adult female AI voice tutor"
        className="block h-full w-full"
      />
      {!ready && (
        <img
          src={VOICE_ORB_TUTOR_IMAGE_URL}
          alt="American adult female AI voice tutor"
          className="absolute inset-0 h-full w-full scale-[1.48] object-cover object-[40%_22%]"
        />
      )}
    </div>
  );
});
