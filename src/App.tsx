/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GamePhase,
  HudTelemetry,
  TankArenaEngine,
  TargetScreenProjection,
} from './game/TankArenaEngine';
import { ARMOR_PARAMS, PRACTICE_TARGET_SPAWNS } from './game/physics';

function getInitialPhase(): GamePhase {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return 'playing';
    }
  }
  return 'title';
}

function createInitialTargetsHud() {
  return PRACTICE_TARGET_SPAWNS.map((s) => ({
    id: s.id,
    label: s.label,
    hp: ARMOR_PARAMS.targetMaxHp,
    maxHp: ARMOR_PARAMS.targetMaxHp,
    destroyed: false,
    lastHitArc: null,
    lastHitDamage: 0,
    hitCalloutVisible: false,
  }));
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TankArenaEngine | null>(null);
  const reloadBarRef = useRef<HTMLDivElement | null>(null);
  const targetHudRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastProjectionsRef = useRef<TargetScreenProjection[]>([]);

  const [phase, setPhase] = useState<GamePhase>(getInitialPhase);
  const [hud, setHud] = useState<HudTelemetry>({
    speedKmh: 0,
    headingDeg: 0,
    turretHeadingDeg: 0,
    reverse: false,
    cameraMode: 'chase',
    reloadReady: true,
    reloadRemaining: 0,
    playerHp: ARMOR_PARAMS.playerMaxHp,
    playerMaxHp: ARMOR_PARAMS.playerMaxHp,
    targets: createInitialTargetsHud(),
  });
  const [contextLost, setContextLost] = useState(false);

  const applyTargetProjections = useCallback((projections: TargetScreenProjection[]) => {
    lastProjectionsRef.current = projections;
    for (let i = 0; i < projections.length; i++) {
      const p = projections[i];
      const el = targetHudRefs.current[p.id];
      if (!el) continue;
      if (!p.visible) {
        el.style.opacity = '0';
      } else {
        el.style.transform = `translate3d(${p.xPx.toFixed(1)}px, ${p.yPx.toFixed(1)}px, 0) translate(-50%, -100%)`;
        el.style.opacity = p.opacity.toFixed(3);
      }
    }
  }, []);

  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  useEffect(() => {
    document.body.dataset.camera = hud.cameraMode;
  }, [hud.cameraMode]);

  useEffect(() => {
    if (phase === 'playing' && lastProjectionsRef.current.length > 0) {
      applyTargetProjections(lastProjectionsRef.current);
    }
  }, [phase, hud.targets, applyTargetProjections]);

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
        onReloadBarFrame: (progress, ready) => {
          if (reloadBarRef.current) {
            reloadBarRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
            reloadBarRef.current.style.backgroundColor = ready ? '#7da052' : '#e6b85c';
          }
        },
        onTargetsScreenFrame: applyTargetProjections,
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
  }, [applyTargetProjections]);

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

  const handleToggleSight = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    engineRef.current?.toggleCameraMode();
  }, []);

  const handleReturnTitle = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    engineRef.current?.resetTank();
    document.body.dataset.state = 'title';
    setPhase('title');
    engineRef.current?.setPhase('title');
  }, []);

  const isGunner = hud.cameraMode === 'gunner';
  const armorPct = Math.max(
    0,
    Math.min(100, (hud.playerHp / Math.max(1, hud.playerMaxHp)) * 100),
  );
  const armorStatus =
    armorPct <= 25 ? 'CRITICAL' : armorPct <= 60 ? 'DAMAGED' : 'INTACT';
  const armorFillColor =
    armorPct <= 25 ? '#d95836' : armorPct <= 60 ? '#e6b85c' : '#7da052';

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#d7c7a9]">
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="fixed inset-0" />

      {/* Title Screen Overlay */}
      {phase === 'title' && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between px-6 py-8 sm:px-10 sm:py-10">
          <div className="max-w-xl pointer-events-auto">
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
              Open scrubland proving ground. Drive across rolling dunes, flank armored practice targets, and test front, side, and rear shell damage.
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
              WASD Drive · Mouse Aim · Left-Click Fire · Right-Click / V Gunner Sight · P Pause
            </p>
          </div>
        </div>
      )}

      {/* Active Driving, Firing & Target Armor HUD */}
      {phase === 'playing' && (
        <>
          {isGunner && (
            <div
              className="fixed inset-0 z-10 pointer-events-none"
              style={{
                background:
                  'radial-gradient(circle at 50% 50%, rgba(16,18,13,0) 46%, rgba(16,18,13,0.42) 78%, rgba(12,14,10,0.78) 100%)',
              }}
              aria-hidden="true"
            />
          )}

          {/* World-Projected Practice Target Health Bars */}
          <div className="fixed inset-0 z-10 pointer-events-none overflow-hidden">
            {hud.targets.map((target) => {
              const hpPct = Math.max(
                0,
                Math.min(100, (target.hp / Math.max(1, target.maxHp)) * 100),
              );
              const arcColor =
                target.lastHitArc === 'rear'
                  ? 'border-[#e8673a] text-[#ff936b]'
                  : target.lastHitArc === 'side'
                    ? 'border-[#e6b85c] text-[#f4cf7a]'
                    : 'border-[#c7b896]/75 text-[#ebe2cd]';
              const barColor = target.destroyed
                ? '#5e5a4e'
                : hpPct <= 35
                  ? '#d95836'
                  : '#c86a2f';

              return (
                <div
                  key={target.id}
                  ref={(el) => {
                    targetHudRefs.current[target.id] = el;
                  }}
                  data-testid={`target-hud-${target.id}`}
                  data-hp={target.hp}
                  data-destroyed={target.destroyed ? 'true' : 'false'}
                  data-last-arc={target.lastHitArc ?? ''}
                  className="absolute left-0 top-0 flex flex-col items-center will-change-transform"
                  style={{ opacity: 0 }}
                >
                  {target.hitCalloutVisible && target.lastHitArc && (
                    <div
                      data-testid={`target-callout-${target.id}`}
                      className={`mb-1 px-2 py-0.5 bg-[#191b16]/90 border font-display text-[11px] font-bold tracking-wider uppercase tabular-nums ${arcColor}`}
                    >
                      {target.lastHitArc.toUpperCase()} -{target.lastHitDamage}
                    </div>
                  )}

                  <div className="w-44 px-2.5 py-1.5 bg-[#23251e]/85 border border-[#96896b]/60 text-[#f3ecdc]">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-display text-[10px] font-semibold tracking-widest uppercase text-[#d8ccb2] truncate">
                        {target.label}
                      </span>
                      <span className="font-display text-[10px] font-bold tracking-wider uppercase tabular-nums text-[#f3ecdc]">
                        {target.destroyed ? 'DESTROYED' : `${target.hp}/${target.maxHp}`}
                      </span>
                    </div>
                    <div className="relative w-full h-1.5 bg-[#141611] overflow-hidden">
                      <div
                        className="absolute inset-y-0 left-0 bg-[#f0c79b]/45 transition-[width] duration-300 ease-out"
                        style={{ width: `${hpPct}%` }}
                      />
                      <div
                        className="relative h-full transition-[width] duration-100 ease-out"
                        style={{
                          width: `${hpPct}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Center Reticle — visible in both Chase and Gunner Sight camera modes */}
          <div
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none"
            data-testid="center-reticle"
            data-mode={hud.cameraMode}
            aria-hidden="true"
          >
            {isGunner ? (
              <svg viewBox="0 0 120 120" className="w-28 h-28 overflow-visible">
                <circle
                  cx="60"
                  cy="60"
                  r="48"
                  fill="none"
                  stroke="#181a14"
                  strokeOpacity="0.6"
                  strokeWidth="2.4"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="48"
                  fill="none"
                  stroke={hud.reloadReady ? '#f4ebd4' : '#e6b85c'}
                  strokeOpacity="0.85"
                  strokeWidth="1.1"
                />
                <g stroke="#181a14" strokeOpacity="0.7" strokeWidth="2.8" strokeLinecap="square">
                  <line x1="8" y1="60" x2="48" y2="60" />
                  <line x1="72" y1="60" x2="112" y2="60" />
                  <line x1="60" y1="8" x2="60" y2="48" />
                  <line x1="60" y1="72" x2="60" y2="112" />
                </g>
                <g stroke="#f4ebd4" strokeOpacity="0.95" strokeWidth="1.3" strokeLinecap="square">
                  <line x1="8" y1="60" x2="48" y2="60" />
                  <line x1="72" y1="60" x2="112" y2="60" />
                  <line x1="60" y1="8" x2="60" y2="48" />
                  <line x1="60" y1="72" x2="60" y2="112" />
                </g>
                <g stroke="#f4ebd4" strokeOpacity="0.85" strokeWidth="1.2">
                  <line x1="34" y1="57" x2="34" y2="63" />
                  <line x1="86" y1="57" x2="86" y2="63" />
                  <line x1="57" y1="78" x2="63" y2="78" />
                  <line x1="58" y1="88" x2="62" y2="88" />
                </g>
                <circle
                  cx="60"
                  cy="60"
                  r="2.2"
                  fill={hud.reloadReady ? '#7da052' : '#e6b85c'}
                  stroke="#181a14"
                  strokeWidth="1"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 48 48" className="w-11 h-11 overflow-visible">
                <g stroke="#181a14" strokeOpacity="0.65" strokeWidth="2.6" strokeLinecap="square">
                  <line x1="6" y1="24" x2="17" y2="24" />
                  <line x1="31" y1="24" x2="42" y2="24" />
                  <line x1="24" y1="6" x2="24" y2="17" />
                  <line x1="24" y1="31" x2="24" y2="42" />
                </g>
                <g stroke="#f6eed8" strokeOpacity="0.95" strokeWidth="1.3" strokeLinecap="square">
                  <line x1="6" y1="24" x2="17" y2="24" />
                  <line x1="31" y1="24" x2="42" y2="24" />
                  <line x1="24" y1="6" x2="24" y2="17" />
                  <line x1="24" y1="31" x2="24" y2="42" />
                </g>
                <circle
                  cx="24"
                  cy="24"
                  r="1.9"
                  fill={hud.reloadReady ? '#7da052' : '#e6b85c'}
                  stroke="#181a14"
                  strokeWidth="0.9"
                />
              </svg>
            )}
          </div>

          <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              {/* Top-left tactical speed, headings & Player Armor stack */}
              <div className="flex flex-col items-start gap-2">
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
                      HULL
                    </span>
                  </div>

                  <div className="w-px h-5 bg-[#96896b]/35 self-center" aria-hidden="true" />

                  <div className="flex items-baseline gap-1.5">
                    <span
                      className="font-display text-2xl font-semibold tabular-nums leading-none text-[#e6b85c]"
                      data-testid="hud-turret"
                    >
                      {String(hud.turretHeadingDeg).padStart(3, '0')}°
                    </span>
                    <span className="font-display text-[11px] font-semibold tracking-widest uppercase text-[#c7b896]">
                      TUR
                    </span>
                  </div>
                </div>

                {/* Player Tank Armor / Health HUD */}
                <div
                  className="w-60 px-3.5 py-2 bg-[#23251e]/85 border border-[#96896b]/50 text-[#f3ecdc]"
                  data-testid="player-armor-panel"
                  aria-label="Tank Armor Health"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <svg
                        viewBox="0 0 24 24"
                        className="w-3.5 h-3.5 shrink-0 fill-none"
                        stroke={armorFillColor}
                        strokeWidth="2.1"
                        aria-hidden="true"
                      >
                        <path d="M12 3 L19 6 V12 C19 16.4 16 19.8 12 21 C8 19.8 5 16.4 5 12 V6 Z" />
                      </svg>
                      <span className="font-display text-[11px] font-semibold tracking-widest uppercase text-[#c7b896]">
                        Armor
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span
                        className="font-display text-xs font-bold tracking-wider uppercase tabular-nums text-[#f3ecdc]"
                        data-testid="player-armor-value"
                      >
                        {hud.playerHp} / {hud.playerMaxHp}
                      </span>
                      <span
                        className="font-display text-[10px] font-bold tracking-widest uppercase"
                        style={{ color: armorFillColor }}
                      >
                        {armorStatus}
                      </span>
                    </div>
                  </div>
                  <div className="relative w-full h-2 bg-[#151712] overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 bg-[#f4d7a1]/40 transition-[width] duration-300 ease-out"
                      style={{ width: `${armorPct}%` }}
                    />
                    <div
                      className="relative h-full transition-[width] duration-100 ease-out"
                      style={{
                        width: `${armorPct}%`,
                        backgroundColor: armorFillColor,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Top-right compact Sight toggle, Reset & Pause controls */}
              <div className="flex items-center gap-2 pointer-events-auto">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={handleToggleSight}
                  data-testid="toggle-sight-btn"
                  aria-label="Toggle gunner sight camera"
                  className={`flex items-center gap-1.5 px-3 py-2 border font-display text-xs font-semibold tracking-wider uppercase cursor-pointer transition-colors ${
                    isGunner
                      ? 'bg-[#53603c] hover:bg-[#627147] text-[#f6f1e4] border-[#e6b85c]/70'
                      : 'bg-[#23251e]/85 hover:bg-[#32352b] text-[#f3ecdc] border-[#96896b]/50'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
                    <circle cx="12" cy="12" r="7" />
                    <line x1="12" y1="2" x2="12" y2="7" />
                    <line x1="12" y1="17" x2="12" y2="22" />
                    <line x1="2" y1="12" x2="7" y2="12" />
                    <line x1="17" y1="12" x2="22" y2="12" />
                  </svg>
                  <span>{isGunner ? 'Gunner 2.4× [V]' : 'Chase View [V]'}</span>
                </button>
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

            {/* Bottom-center Main Gun Reload Indicator + Control Hint */}
            <div className="flex flex-col items-center gap-2">
              <div
                className="w-64 px-3.5 py-2 bg-[#23251e]/85 border border-[#96896b]/50 text-[#f3ecdc]"
                data-testid="reload-panel"
                data-reload-state={hud.reloadReady ? 'ready' : 'reloading'}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <svg viewBox="0 0 24 12" className="w-5 h-2.5 shrink-0" aria-hidden="true">
                      <path
                        d="M2 3 H15 L22 6 L15 9 H2 Z"
                        fill={hud.reloadReady ? '#7da052' : '#e6b85c'}
                      />
                    </svg>
                    <span className="font-display text-[11px] font-semibold tracking-widest uppercase text-[#c7b896]">
                      Main Gun
                    </span>
                  </div>
                  <span
                    className={`font-display text-xs font-bold tracking-wider uppercase tabular-nums ${
                      hud.reloadReady ? 'text-[#9ec26f]' : 'text-[#e6b85c]'
                    }`}
                    data-testid="reload-status"
                  >
                    {hud.reloadReady ? 'Ready' : `Reloading ${hud.reloadRemaining.toFixed(1)}s`}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-[#151712] overflow-hidden">
                  <div
                    ref={reloadBarRef}
                    data-testid="reload-bar"
                    className="h-full origin-left"
                    style={{
                      transform: 'scaleX(1)',
                      backgroundColor: '#7da052',
                    }}
                  />
                </div>
              </div>

              <p className="text-xs font-medium tracking-wide text-[#f3ecdc]/90 bg-[#23251e]/70 px-3 py-1 border border-[#96896b]/35">
                WASD Drive · Mouse Aim · Left-Click Fire · Right-Click / V Gunner Sight · R Reset · P Pause
              </p>
            </div>
          </div>
        </>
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
              Speed {hud.speedKmh} km/h · Hull {String(hud.headingDeg).padStart(3, '0')}° · Turret {String(hud.turretHeadingDeg).padStart(3, '0')}°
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
