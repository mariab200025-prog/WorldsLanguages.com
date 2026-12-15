import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import type { LipSyncVisemes } from '../utils/lipSyncEngine';
import type { RobotTutorState } from '../utils/robotRigMath';

const RobotTutor3DCanvas = lazy(() => import('./RobotTutor3DCanvas'));

interface RobotTutorStageProps {
  tutorState: RobotTutorState;
  visemesRef?: MutableRefObject<LipSyncVisemes>;
  isAudioSpeaking: boolean;
  micEnergyRef?: MutableRefObject<number>;
  targetLangName?: string;
  compact?: boolean;
  className?: string;
  interactive?: boolean;
  showStateBadge?: boolean;
  onStartSpeaking?: () => void;
  sessionActive?: boolean;
  isQuestion?: boolean;
}

const STATE_BADGE_META: Record<
  RobotTutorState,
  { label: string; dotClass: string }
> = {
  IDLE: { label: 'Ready to chat', dotClass: 'bg-cyan-400' },
  LISTENING: { label: 'Listening closely', dotClass: 'bg-emerald-400' },
  THINKING: { label: 'Thinking...', dotClass: 'bg-violet-400' },
  SPEAKING: { label: 'Speaking', dotClass: 'bg-cyan-400' },
  HAPPY: { label: 'Encouraging you', dotClass: 'bg-emerald-400' },
  CORRECT: { label: 'Great answer!', dotClass: 'bg-emerald-400' },
  INCORRECT: { label: 'Gentle tip', dotClass: 'bg-amber-400' },
  EXPLAINING: { label: 'Explaining clearly', dotClass: 'bg-sky-400' },
  GREETING: { label: 'Saying hello', dotClass: 'bg-cyan-400' },
  GOODBYE: { label: 'See you soon!', dotClass: 'bg-indigo-400' },
};

function StudioLoadingBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="flex aspect-[1672/941] w-full items-center justify-center bg-gradient-to-br from-[#071022] via-[#0c1d3d] to-[#081326] text-xs font-medium text-cyan-200/80"
    >
      <div className="flex flex-col items-center gap-2">
        <div className="h-10 w-10 rounded-full border-2 border-cyan-400/35 border-t-cyan-300" />
        <span>Loading 3D LingoBot Studio...</span>
      </div>
    </div>
  );
}

export const RobotTutorStage = memo(function RobotTutorStage({
  tutorState,
  visemesRef,
  isAudioSpeaking,
  micEnergyRef,
  targetLangName,
  compact = false,
  className = '',
  interactive = true,
  showStateBadge = true,
  onStartSpeaking,
  sessionActive,
  isQuestion = false,
}: RobotTutorStageProps) {
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const handleModelReady = useCallback(() => {
    setReady(true);
    setLoadError(false);
  }, []);

  const handleModelError = useCallback(() => {
    setLoadError(true);
  }, []);

  const badge = STATE_BADGE_META[tutorState] ?? STATE_BADGE_META.IDLE;

  return (
    <div
      data-tutor-state={tutorState}
      data-compact={compact ? 'true' : 'false'}
      onPointerMove={(e) => {
        if (!interactive) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
        pointerRef.current = { x: nx, y: ny };
      }}
      onPointerLeave={() => {
        pointerRef.current = { x: 0, y: 0 };
      }}
      className={`relative overflow-hidden rounded-2xl border border-slate-200/80 bg-[#071022] shadow-sm dark:border-slate-700/80 ${className}`}
    >
      <Suspense fallback={<StudioLoadingBackdrop />}>
        <RobotTutor3DCanvas
          tutorState={tutorState}
          visemesRef={visemesRef}
          isAudioSpeaking={isAudioSpeaking}
          micEnergyRef={micEnergyRef}
          pointerRef={pointerRef}
          interactive={interactive}
          isQuestion={isQuestion}
          onModelReady={handleModelReady}
          onModelError={handleModelError}
        />
      </Suspense>

      {!ready && !loadError && (
        <div className="pointer-events-none absolute inset-0">
          <StudioLoadingBackdrop />
        </div>
      )}

      {loadError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#071022]/95 px-4 text-center text-xs text-slate-300">
          3D tutor studio could not initialize WebGL on this device.
        </div>
      )}

      {showStateBadge && (
        <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/90 px-2 py-0.5 text-[10px] font-medium text-white sm:px-2.5 sm:py-1 sm:text-[11px]">
          <span className={`h-1.5 w-1.5 rounded-full sm:h-2 sm:w-2 ${badge.dotClass}`} />
          <span className="hidden sm:inline">LingoBot 3D</span>
          <span className="hidden text-slate-400 sm:inline">·</span>
          <span className="text-cyan-200">{badge.label}</span>
          {targetLangName && (
            <>
              <span className="hidden text-slate-500 sm:inline">·</span>
              <span className="hidden text-slate-300 sm:inline">{targetLangName}</span>
            </>
          )}
        </div>
      )}

      {onStartSpeaking && !sessionActive && (
        <div className="absolute right-2 bottom-2">
          <button
            type="button"
            onClick={onStartSpeaking}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-2.5 py-1 text-[10px] font-semibold text-slate-950 shadow-lg transition hover:bg-cyan-400 focus-visible:outline-2 focus-visible:outline-cyan-300 sm:px-3 sm:py-1.5 sm:text-[11px]"
          >
            <span className="sm:hidden">Speak</span>
            <span className="hidden sm:inline">Start Speaking with LingoBot</span>
          </button>
        </div>
      )}
    </div>
  );
});

export default RobotTutorStage;
