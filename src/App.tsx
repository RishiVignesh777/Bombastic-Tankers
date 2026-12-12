/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { GamePhase, HudTelemetry, TankArenaEngine } from './game/TankArenaEngine';

function getInitialPhase(): GamePhase {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return 'playing';
    }
  }
  return 'title';
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TankArenaEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>(getInitialPhase);
  const [hud, setHud] = useState<HudTelemetry>({
    speedKmh: 0,
    headingDeg: 0,
    reverse: false,
  });
  const [contextLost, setContextLost] = useState(false);

  // Sync body[data-state] immediately
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialPhase = getInitialPhase();
    document.body.dataset.state = initialPhase;

    const engine = new TankArenaEngine(
      container,
      {
        onPhaseChange: (nextPhase) => {
          document.body.dataset.state = nextPhase;
          setPhase(nextPhase);
        },
        onHudUpdate: (telemetry) => {
          setHud(telemetry);
        },
        onContextLostChange: (lost) => {
          setContextLost(lost);
        },
      },
      initialPhase,
    );

    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    document.body.dataset.state = 'playing';
    setPhase('playing');
    engineRef.current?.setPhase('playing');
  }, []);

  const handlePause = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    document.body.dataset.state = 'paused';
    setPhase('paused');
    engineRef.current?.setPhase('paused');
  }, []);

  const handleResume = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    document.body.dataset.state = 'playing';
    setPhase('playing');
    engineRef.current?.setPhase('playing');
  }, []);

  const handleReset = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    engineRef.current?.resetTank();
  }, []);

  const handleReturnTitle = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    engineRef.current?.resetTank();
    document.body.dataset.state = 'title';
    setPhase('title');
    engineRef.current?.setPhase('title');
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#d7c7a9]">
      {/* Isolated WebGL canvas mount — sibling to HUD so state updates never reset WebGL */}
      <div ref={mountRef} className="fixed inset-0" />

      {/* Title Screen Overlay — upper sky negative space so parked tank stays prominent */}
      {phase === 'title' && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between px-6 py-8 sm:px-10 sm:py-10">
          <div className="max-w-xl pointer-events-auto">
            {/* Custom inline SVG military armor emblem + title lockup */}
            <div className="flex items-center gap-3.5 mb-3">
              <svg
                viewBox="0 0 48 32"
                className="w-12 h-8 shrink-0"
                aria-hidden="true"
              >
                <path
                  d="M6 21 L12 13 L34 13 L41 21 Z"
                  fill="#495336"
                  stroke="#1f211a"
                  strokeWidth="2"
                />
                <path
                  d="M15 13 L18 7 L29 7 L31 13 Z"
                  fill="#5a6643"
                  stroke="#1f211a"
                  strokeWidth="2"
                />
                <rect
                  x="30"
                  y="9"
                  width="15"
                  height="2.8"
                  rx="1"
                  fill="#2f322c"
                  stroke="#1f211a"
                  strokeWidth="1.2"
                />
                <rect
                  x="4"
                  y="21"
                  width="39"
                  height="6"
                  rx="3"
                  fill="#262822"
                  stroke="#161714"
                  strokeWidth="1.8"
                />
                <circle cx="10" cy="24" r="1.7" fill="#8f7e5d" />
                <circle cx="17" cy="24" r="1.7" fill="#8f7e5d" />
                <circle cx="24" cy="24" r="1.7" fill="#8f7e5d" />
                <circle cx="31" cy="24" r="1.7" fill="#8f7e5d" />
                <circle cx="38" cy="24" r="1.7" fill="#8f7e5d" />
              </svg>
              <h1
                className="font-display text-3xl sm:text-5xl font-bold tracking-wider uppercase text-[#23251d]"
                style={{ textShadow: '0 1px 0 rgba(255,248,232,0.55)' }}
              >
                Desert Armor
              </h1>
            </div>

            <p className="text-sm sm:text-base font-medium text-[#3b392e] max-w-md mb-6 leading-relaxed">
              Open scrubland proving ground. Drive across rolling dunes, low ridgelines, craters, and concrete bunkers.
            </p>

            <button
              type="button"
              data-start="true"
              onClick={handleStart}
              className="px-7 py-3 bg-[#475234] hover:bg-[#55623f] active:bg-[#3b442b] text-[#f6f1e4] font-display font-semibold text-base tracking-wider uppercase border border-[#232819] shadow-[0_3px_0_#232819] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#23251d]"
            >
              Start Driving
            </button>
          </div>

          <div className="flex justify-center">
            <p className="text-xs sm:text-sm font-medium tracking-wide text-[#2d2c24] bg-[#ebe2cd]/75 px-3.5 py-1.5 border border-[#8e8269]/40">
              W / S Forward &amp; Reverse · A / D Rotate Hull · Arrow Keys Supported · P Pause
            </p>
          </div>
        </div>
      )}

      {/* Active Driving HUD — compact corner readouts, >= 90% unobstructed viewport */}
      {phase === 'playing' && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            {/* Top-left tactical speed & heading instrument */}
            <div
              className="flex items-baseline gap-5 px-4 py-2.5 bg-[#23251e]/85 border border-[#96896b]/50 text-[#f3ecdc]"
              aria-label="Tank Telemetry"
            >
              <div className="flex items-baseline gap-1.5">
                <span
                  className="font-display text-3xl font-bold tabular-nums leading-none"
                  data-testid="hud-speed"
                >
                  {hud.speedKmh}
                </span>
                <span className="font-display text-[11px] font-semibold tracking-widest uppercase text-[#c7b896]">
                  {hud.reverse ? 'REV KM/H' : 'KM/H'}
                </span>
              </div>

              <div className="w-px h-5 bg-[#96896b]/35 self-center" aria-hidden="true" />

              <div className="flex items-baseline gap-1.5">
                <span
                  className="font-display text-2xl font-semibold tabular-nums leading-none"
                  data-testid="hud-heading"
                >
                  {String(hud.headingDeg).padStart(3, '0')}°
                </span>
                <span className="font-display text-[11px] font-semibold tracking-widest uppercase text-[#c7b896]">
                  HDG
                </span>
              </div>
            </div>

            {/* Top-right compact Reset & Pause controls */}
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                tabIndex={-1}
                onClick={handleReset}
                aria-label="Reset tank position"
                className="flex items-center gap-1.5 px-3 py-2 bg-[#23251e]/85 hover:bg-[#32352b] text-[#f3ecdc] border border-[#96896b]/50 font-display text-xs font-semibold tracking-wider uppercase cursor-pointer transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                </svg>
                <span>Reset [R]</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={handlePause}
                aria-label="Pause simulation"
                className="flex items-center gap-1.5 px-3 py-2 bg-[#23251e]/85 hover:bg-[#32352b] text-[#f3ecdc] border border-[#96896b]/50 font-display text-xs font-semibold tracking-wider uppercase cursor-pointer transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
                  <rect x="6" y="5" width="4" height="14" />
                  <rect x="14" y="5" width="4" height="14" />
                </svg>
                <span>Pause [P]</span>
              </button>
            </div>
          </div>

          <div className="flex justify-center">
            <p className="text-xs font-medium tracking-wide text-[#f3ecdc]/90 bg-[#23251e]/70 px-3 py-1 border border-[#96896b]/35">
              W / S Throttle · A / D Steer Hull · R Reset · P Pause
            </p>
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {phase === 'paused' && (
        <div
          className="fixed inset-0 z-20 flex items-center justify-center bg-[#181914]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
        >
          <div className="w-full max-w-sm bg-[#262820] border border-[#96896b]/60 p-6 text-[#f3ecdc] shadow-xl">
            <h2
              id="pause-title"
              className="font-display text-2xl font-bold tracking-wider uppercase mb-2"
            >
              Simulation Paused
            </h2>
            <p className="text-sm text-[#c7b896] mb-6">
              Speed {hud.speedKmh} km/h · Heading {String(hud.headingDeg).padStart(3, '0')}°
            </p>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleResume}
                className="w-full py-2.5 px-4 bg-[#53603c] hover:bg-[#627147] text-[#f6f1e4] font-display font-semibold text-sm tracking-wider uppercase border border-[#2c331f] cursor-pointer transition-colors"
              >
                Resume Driving
              </button>
              <button
                type="button"
                onClick={(e) => {
                  handleReset(e);
                  handleResume();
                }}
                className="w-full py-2.5 px-4 bg-[#34372c] hover:bg-[#414537] text-[#f3ecdc] font-display font-semibold text-sm tracking-wider uppercase border border-[#96896b]/40 cursor-pointer transition-colors"
              >
                Reset to Spawn
              </button>
              <button
                type="button"
                onClick={handleReturnTitle}
                className="w-full py-2.5 px-4 bg-transparent hover:bg-[#34372c] text-[#c7b896] font-display font-semibold text-sm tracking-wider uppercase border border-[#96896b]/30 cursor-pointer transition-colors"
              >
                Return to Title
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WebGL Context Lost Recovery Notice */}
      {contextLost && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#23251e]/90 text-[#f3ecdc] p-6">
          <div className="max-w-sm text-center">
            <h2 className="font-display text-xl font-bold uppercase tracking-wider mb-2">
              Graphics Context Interrupted
            </h2>
            <p className="text-sm text-[#c7b896]">
              Restoring 3D battlefield viewport...
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
