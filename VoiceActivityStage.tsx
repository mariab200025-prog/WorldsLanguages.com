import { memo, useEffect, useRef, type MutableRefObject } from 'react';
import {
  AlertCircle,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Radio,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LipSyncVisemes } from '../utils/lipSyncEngine';
import type { VoiceTelemetrySnapshot } from '../hooks/useVoiceActivityMonitor';
import { VoiceTelemetryMeter } from './VoiceTelemetryMeter';
import { VoiceOrbFemaleAvatar } from './VoiceOrbFemaleAvatar';
import { SessionClock } from './SessionClock';

export type SpeakingRoomPhase =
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

interface VoiceActivityStageProps {
  phase: SpeakingRoomPhase;
  isMuted: boolean;
  isDark: boolean;
  barsRef: MutableRefObject<number[]>;
  rmsRef: MutableRefObject<number>;
  visemesRef?: MutableRefObject<LipSyncVisemes>;
  isAudioSpeaking?: boolean;
  isQuestion?: boolean;
  subscribeTelemetry: (listener: () => void) => () => void;
  getTelemetry: () => VoiceTelemetrySnapshot;
  vadThreshold: number;
  sessionActive: boolean;
  isPaused: boolean;
  clockResetSignal: number;
  sessionSecondsRef: MutableRefObject<number>;
  targetLangName: string;
  targetLangNative: string;
  targetDir: 'ltr' | 'rtl';
  activeEngineLabel: string;
  interimTranscript: string;
  finalTranscript: string;
  recordingSeconds: number;
  onPrimaryAction: () => void;
  onCommitUtterance: () => void;
}

interface PhaseVisualMeta {
  label: string;
  detail: string;
  accentHex: string;
  ringHex: string;
  textClass: string;
}

function getPhaseMeta(phase: SpeakingRoomPhase, isMuted: boolean, isDark: boolean): PhaseVisualMeta {
  switch (phase) {
    case 'requesting_mic':
      return {
        label: 'Requesting microphone',
        detail: 'Confirm access in your browser prompt to open the acoustic channel.',
        accentHex: isDark ? '#60A5FA' : '#1D4ED8',
        ringHex: isDark ? 'rgba(96,165,250,0.35)' : 'rgba(29,78,216,0.22)',
        textClass: 'text-blue-700 dark:text-blue-300',
      };
    case 'voice_detected':
      return {
        label: 'Voice detected',
        detail: 'Capturing your speech in real time. Pause briefly when finished.',
        accentHex: isDark ? '#34D399' : '#059669',
        ringHex: isDark ? 'rgba(52,211,153,0.42)' : 'rgba(5,150,105,0.28)',
        textClass: 'text-emerald-700 dark:text-emerald-300',
      };
    case 'listening':
      return {
        label: 'Listening',
        detail: 'Microphone live. Speak naturally whenever you are ready.',
        accentHex: isDark ? '#10B981' : '#047857',
        ringHex: isDark ? 'rgba(16,185,129,0.28)' : 'rgba(4,120,87,0.18)',
        textClass: 'text-emerald-700 dark:text-emerald-400',
      };
    case 'recording_clip':
      return {
        label: 'Recording audio clip',
        detail: 'Press "Stop & Transcribe" when you finish your sentence.',
        accentHex: isDark ? '#34D399' : '#059669',
        ringHex: isDark ? 'rgba(52,211,153,0.38)' : 'rgba(5,150,105,0.26)',
        textClass: 'text-emerald-700 dark:text-emerald-300',
      };
    case 'transcribing':
      return {
        label: 'Transcribing speech',
        detail: 'Processing your recorded clip with cloud audio transcription.',
        accentHex: isDark ? '#FBBF24' : '#B45309',
        ringHex: isDark ? 'rgba(251,191,36,0.3)' : 'rgba(180,83,9,0.2)',
        textClass: 'text-amber-700 dark:text-amber-300',
      };
    case 'thinking':
      return {
        label: 'Tutor thinking',
        detail: 'Preparing a natural response and checking for helpful grammar feedback.',
        accentHex: isDark ? '#FBBF24' : '#B45309',
        ringHex: isDark ? 'rgba(251,191,36,0.32)' : 'rgba(180,83,9,0.22)',
        textClass: 'text-amber-700 dark:text-amber-300',
      };
    case 'buffering_tts':
      return {
        label: 'Streaming voice audio',
        detail: 'Connecting to live text-to-speech PCM audio stream.',
        accentHex: isDark ? '#60A5FA' : '#1D4ED8',
        ringHex: isDark ? 'rgba(96,165,250,0.34)' : 'rgba(29,78,216,0.24)',
        textClass: 'text-blue-700 dark:text-blue-300',
      };
    case 'speaking':
      return {
        label: isMuted ? 'Tutor speaking (muted)' : 'Tutor speaking',
        detail: isMuted
          ? 'Audio output is muted. Unmute or read the live transcript on the right.'
          : 'Tap "Interrupt" anytime to reply mid-sentence.',
        accentHex: isDark ? '#60A5FA' : '#1D4ED8',
        ringHex: isDark ? 'rgba(96,165,250,0.44)' : 'rgba(29,78,216,0.28)',
        textClass: 'text-blue-700 dark:text-blue-300',
      };
    case 'paused':
      return {
        label: 'Session paused',
        detail: 'Microphone is on hold. Resume when you are ready to continue.',
        accentHex: isDark ? '#94A3B8' : '#64748B',
        ringHex: isDark ? 'rgba(148,163,184,0.22)' : 'rgba(100,116,139,0.16)',
        textClass: 'text-slate-600 dark:text-slate-300',
      };
    case 'error':
      return {
        label: 'Attention needed',
        detail: 'Review the notice below to reconnect microphone or retry.',
        accentHex: isDark ? '#F87171' : '#DC2626',
        ringHex: isDark ? 'rgba(248,113,113,0.32)' : 'rgba(220,38,38,0.22)',
        textClass: 'text-red-700 dark:text-red-400',
      };
    default:
      return {
        label: 'Ready to speak',
        detail: 'Press Start Speaking or tap the Voice Orb tutor to begin a live session.',
        accentHex: isDark ? '#3B82F6' : '#1D4ED8',
        ringHex: isDark ? 'rgba(148,163,184,0.18)' : 'rgba(100,116,139,0.15)',
        textClass: 'text-slate-700 dark:text-slate-200',
      };
  }
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const VoiceActivityStage = memo(function VoiceActivityStage({
  phase,
  isMuted,
  isDark,
  barsRef,
  rmsRef,
  visemesRef,
  isAudioSpeaking = false,
  isQuestion = false,
  subscribeTelemetry,
  getTelemetry,
  vadThreshold,
  sessionActive,
  isPaused,
  clockResetSignal,
  sessionSecondsRef,
  targetLangName,
  targetLangNative,
  targetDir,
  activeEngineLabel,
  interimTranscript,
  finalTranscript,
  recordingSeconds,
  onPrimaryAction,
  onCommitUtterance,
}: VoiceActivityStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const meta = getPhaseMeta(phase, isMuted, isDark);

  // Store latest dynamic visual props in refs so canvas animation loop stays smooth and leak-free
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const darkRef = useRef(isDark);
  darkRef.current = isDark;
  const mutedRef = useRef(isMuted);
  mutedRef.current = isMuted;
  const getTelemetryRef = useRef(getTelemetry);
  getTelemetryRef.current = getTelemetry;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let cachedWidth = Math.max(256, canvas.clientWidth || 272);
    let cachedHeight = Math.max(256, canvas.clientHeight || 272);

    const drawFrame = (now: number) => {
      const width = cachedWidth;
      const height = cachedHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const baseRadius = Math.min(width, height) * 0.295;
      const currentPhase = phaseRef.current;
      const dark = darkRef.current;
      const currentMeta = getPhaseMeta(currentPhase, mutedRef.current, dark);
      const rms = rmsRef.current;
      const bars = barsRef.current;
      const barCount = bars.length || 48;
      const t = reduceMotion ? 0 : now * 0.001;

      const isAnimatedActive =
        currentPhase === 'listening' ||
        currentPhase === 'voice_detected' ||
        currentPhase === 'recording_clip' ||
        currentPhase === 'speaking' ||
        currentPhase === 'thinking' ||
        currentPhase === 'transcribing' ||
        currentPhase === 'buffering_tts' ||
        currentPhase === 'requesting_mic';

      // 1. Subtle calibrated studio grid rings
      const guideColor = dark ? 'rgba(148, 163, 184, 0.09)' : 'rgba(15, 23, 42, 0.065)';
      ctx.lineWidth = 1;
      for (const mult of [1.16, 1.42, 1.66]) {
        ctx.beginPath();
        ctx.strokeStyle = guideColor;
        ctx.arc(cx, cy, baseRadius * mult, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 2. Acoustic energy halo scaled by live RMS
      const energyBoost =
        currentPhase === 'voice_detected' || currentPhase === 'speaking' || currentPhase === 'recording_clip'
          ? Math.min(1, rms * 5.2)
          : currentPhase === 'listening'
            ? Math.min(0.45, rms * 4)
            : 0;

      const breathe = isAnimatedActive && !reduceMotion ? Math.sin(t * 2.2) * 3 : 0;
      const outerHaloR = baseRadius * (1.26 + energyBoost * 0.4) + breathe;
      const grad = ctx.createRadialGradient(cx, cy, baseRadius * 0.85, cx, cy, outerHaloR);
      grad.addColorStop(0, currentMeta.ringHex);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.beginPath();
      ctx.fillStyle = grad;
      ctx.arc(cx, cy, outerHaloR, 0, Math.PI * 2);
      ctx.fill();

      // 3. Radial 48-bar real-time frequency spectrum
      const innerSpecR = baseRadius + 9;
      const maxBarLen = Math.min(width, height) * 0.15;
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.6;

      for (let i = 0; i < barCount; i += 1) {
        const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
        const mirrorIdx = i < barCount / 2 ? i * 2 : (barCount - 1 - i) * 2;
        const rawLevel = bars[Math.min(barCount - 1, Math.max(0, mirrorIdx))] ?? 0;

        let barLen = 4;
        if (
          currentPhase === 'listening' ||
          currentPhase === 'voice_detected' ||
          currentPhase === 'recording_clip' ||
          currentPhase === 'speaking'
        ) {
          const idleRipple = reduceMotion ? 0 : (Math.sin(t * 3 + i * 0.4) * 0.5 + 0.5) * 3;
          barLen = 5 + idleRipple + Math.pow(rawLevel, 0.85) * maxBarLen;
        } else if (
          currentPhase === 'thinking' ||
          currentPhase === 'transcribing' ||
          currentPhase === 'buffering_tts' ||
          currentPhase === 'requesting_mic'
        ) {
          const sweep = Math.sin(angle * 2 - t * 4.5) * 0.5 + 0.5;
          barLen = 4 + sweep * 14;
        } else {
          barLen = i % 4 === 0 ? 8 : 4;
        }

        const x1 = cx + Math.cos(angle) * innerSpecR;
        const y1 = cy + Math.sin(angle) * innerSpecR;
        const x2 = cx + Math.cos(angle) * (innerSpecR + barLen);
        const y2 = cy + Math.sin(angle) * (innerSpecR + barLen);

        ctx.beginPath();
        ctx.strokeStyle =
          currentPhase === 'idle' || currentPhase === 'paused'
            ? dark
              ? 'rgba(148,163,184,0.34)'
              : 'rgba(100,116,139,0.28)'
            : currentMeta.accentHex;
        ctx.globalAlpha =
          currentPhase === 'voice_detected' || currentPhase === 'speaking'
            ? 0.45 + Math.min(0.55, rawLevel * 0.85)
            : 0.72;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // 4. Precision inner ring + silence auto-send progress arc
      ctx.beginPath();
      ctx.lineWidth = 2;
      ctx.strokeStyle =
        currentPhase === 'idle' || currentPhase === 'paused'
          ? dark
            ? 'rgba(148,163,184,0.35)'
            : 'rgba(100,116,139,0.28)'
          : currentMeta.accentHex;
      ctx.arc(cx, cy, baseRadius + 4, 0, Math.PI * 2);
      ctx.stroke();

      const silenceProg = getTelemetryRef.current().silenceProgress;
      if (silenceProg > 0.02 && (currentPhase === 'voice_detected' || currentPhase === 'listening')) {
        ctx.beginPath();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = dark ? '#FBBF24' : '#D97706';
        ctx.arc(
          cx,
          cy,
          baseRadius + 4,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * Math.min(1, silenceProg)
        );
        ctx.stroke();
      }

      // 5. Spinning subtle arc while thinking/transcribing/buffering
      if (
        (currentPhase === 'thinking' ||
          currentPhase === 'transcribing' ||
          currentPhase === 'buffering_tts' ||
          currentPhase === 'requesting_mic') &&
        !reduceMotion
      ) {
        ctx.beginPath();
        ctx.lineWidth = 3;
        ctx.strokeStyle = currentMeta.accentHex;
        const start = t * 2.8;
        ctx.arc(cx, cy, baseRadius * 1.16, start, start + Math.PI * 0.65);
        ctx.stroke();
      }
    };

    const needsLoop =
      !reduceMotion &&
      phase !== 'idle' &&
      phase !== 'paused' &&
      phase !== 'error';

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        cachedWidth = Math.max(256, entry.contentRect.width || 272);
        cachedHeight = Math.max(256, entry.contentRect.height || 272);
      }
      if (!needsLoop) {
        drawFrame(performance.now());
      }
    });
    resizeObserver.observe(canvas);

    // Paint initial frame immediately
    drawFrame(performance.now());

    if (!needsLoop) {
      return () => {
        resizeObserver.disconnect();
      };
    }

    let rafId = 0;
    let active = true;
    const loop = (now: number) => {
      if (!active) return;
      if (document.hidden) {
        rafId = 0;
        return;
      }
      drawFrame(now);
      rafId = window.requestAnimationFrame(loop);
    };

    const onVisibilityChange = () => {
      if (!document.hidden && active && rafId === 0) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    if (!document.hidden) {
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [phase, isDark, isMuted, barsRef, rmsRef]);

  const combinedLiveText = `${finalTranscript}${finalTranscript && interimTranscript ? ' ' : ''}${interimTranscript}`.trim();

  const renderPhaseIcon = () => {
    if (phase === 'thinking' || phase === 'transcribing' || phase === 'buffering_tts' || phase === 'requesting_mic') {
      return <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />;
    }
    if (phase === 'speaking') {
      return isMuted ? (
        <VolumeX className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Volume2 className="h-4 w-4" aria-hidden="true" />
      );
    }
    if (phase === 'voice_detected' || phase === 'recording_clip') {
      return <Radio className="h-4 w-4" aria-hidden="true" />;
    }
    if (phase === 'listening') {
      return <Mic className="h-4 w-4" aria-hidden="true" />;
    }
    if (phase === 'paused') {
      return <Pause className="h-4 w-4" aria-hidden="true" />;
    }
    if (phase === 'error') {
      return <AlertCircle className="h-4 w-4" aria-hidden="true" />;
    }
    return <MicOff className="h-4 w-4" aria-hidden="true" />;
  };

  return (
    <div
      data-testid="voice-activity-stage"
      data-phase={phase}
      className="flex flex-1 flex-col items-center justify-between gap-3.5 px-5 py-4 sm:px-7 sm:py-5"
    >
      {/* Top quiet unboxed acoustic metadata bar */}
      <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-700 dark:text-slate-200">{targetLangName}</span>
          <span aria-hidden="true">·</span>
          <span dir={targetDir}>{targetLangNative}</span>
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span>{activeEngineLabel}</span>
          <span aria-hidden="true">·</span>
          <SessionClock
            sessionActive={sessionActive}
            isPaused={isPaused}
            resetSignal={clockResetSignal}
            sessionSecondsRef={sessionSecondsRef}
          />
        </div>
      </div>

      {/* Central Interactive Voice Activity Orb + Radial FFT Spectrum */}
      <div className="relative flex h-[256px] w-[256px] items-center justify-center sm:h-[272px] sm:w-[272px]">
        <canvas
          ref={canvasRef}
          data-testid="vad-canvas"
          aria-hidden="true"
          className="h-full w-full"
        />

        {/* Clickable center medallion holding distinct American adult female AI tutor */}
        <button
          type="button"
          onClick={onPrimaryAction}
          aria-label={
            phase === 'idle' || phase === 'paused' || phase === 'error'
              ? 'Start speaking with AI Voice Tutor'
              : phase === 'speaking'
                ? 'Interrupt AI Voice Tutor speech'
                : 'Stop listening'
          }
          className="group absolute flex h-[146px] w-[146px] items-center justify-center overflow-hidden rounded-full border-2 border-white bg-slate-900 shadow-lg transition-transform duration-150 hover:scale-[1.03] active:scale-[0.98] focus-visible:ring-4 focus-visible:ring-blue-500/40 sm:h-[156px] sm:w-[156px] dark:border-slate-900"
        >
          <VoiceOrbFemaleAvatar
            phase={phase}
            visemesRef={visemesRef}
            isAudioSpeaking={isAudioSpeaking}
            micEnergyRef={rmsRef}
            isQuestion={isQuestion}
          />
        </button>
      </div>

      {/* Unobstructed interaction hint placed cleanly below the face orb */}
      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
        {phase === 'idle'
          ? 'Voice Orb AI Tutor · Tap portrait to speak'
          : phase === 'paused'
            ? 'Session paused · Tap portrait to resume'
            : phase === 'speaking'
              ? 'Speaking live · Tap portrait to interrupt'
              : phase === 'recording_clip'
                ? `Recording (${recordingSeconds}s) · Tap portrait to stop`
                : 'Listening live · Tap portrait to stop'}
      </span>

      {/* Explicit dual-coded Voice Activity Status Readout */}
      <div className="flex flex-col items-center text-center" role="status" aria-live="polite">
        <div className={`inline-flex items-center gap-2 text-sm font-semibold ${meta.textClass}`}>
          {renderPhaseIcon()}
          <span>{meta.label}</span>
          {phase === 'recording_clip' && (
            <span className="font-mono text-xs tabular-nums">({formatDuration(recordingSeconds)})</span>
          )}
        </div>
        <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {meta.detail}
        </p>
      </div>

      {/* Real-time Voice Activity Level Meter (isolated 12Hz subscriber) */}
      <VoiceTelemetryMeter
        variant="orb"
        phase={phase}
        vadThreshold={vadThreshold}
        subscribeTelemetry={subscribeTelemetry}
        getTelemetry={getTelemetry}
      />

      {/* Live Interim / Final STT Transcript Ribbon */}
      <div
        className={`w-full rounded-xl border px-4 py-2.5 text-sm transition-colors ${
          combinedLiveText
            ? 'border-emerald-300 bg-emerald-50/70 text-slate-900 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-slate-100'
            : 'border-slate-200 bg-slate-50/70 text-slate-400 dark:border-slate-800 dark:bg-[#0D1320] dark:text-slate-500'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div
            dir={combinedLiveText ? targetDir : 'ltr'}
            className="min-h-[1.35rem] flex-1 leading-relaxed"
          >
            {combinedLiveText ? (
              <>
                {finalTranscript && (
                  <span className="font-medium text-slate-900 dark:text-white">
                    {finalTranscript}
                  </span>
                )}
                {finalTranscript && interimTranscript && ' '}
                {interimTranscript && (
                  <span className="italic text-slate-500 dark:text-slate-400">
                    {interimTranscript}
                  </span>
                )}
              </>
            ) : (
              <span className="text-xs">
                {phase === 'listening'
                  ? 'Live speech transcript will appear here as you speak...'
                  : phase === 'recording_clip'
                    ? 'Recording audio clip for cloud transcription...'
                    : 'Your live recognized words appear here during a speaking turn.'}
              </span>
            )}
          </div>
          {combinedLiveText && (
            <button
              type="button"
              onClick={onCommitUtterance}
              className="shrink-0 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              Send now
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
