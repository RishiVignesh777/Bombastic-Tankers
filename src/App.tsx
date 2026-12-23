/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EnemyHudInfo,
  GamePhase,
  HudTelemetry,
  RadarFrameData,
  TankArenaEngine,
  TargetScreenProjection,
} from './game/TankArenaEngine';
import {
  ARMOR_PARAMS,
  ARTILLERY_PARAMS,
  TANK_CLASSES,
  TankClassId,
  getTankClassSpec,
} from './game/physics';
import {
  CAMPAIGN_MISSIONS,
  CampaignProgress,
  GRAND_BATTLE_MISSION,
  MissionId,
  MissionSpec,
  getMissionById,
  getNextMissionId,
  isMissionUnlocked,
  loadCampaignProgress,
  markMissionCompleted,
  saveCampaignProgress,
} from './game/missions';
import {
  GameSettings,
  SETTINGS_LIMITS,
  clampMouseSensitivity,
  clampVolume,
  loadGameSettings,
  saveGameSettings,
} from './game/settings';
import { tankSound } from './game/sound';
import {
  TRANSITION_TIMING,
  shouldFadePhaseChange,
  shouldUseSceneVeil,
} from './game/transitions';

const CLASS_ORDER: readonly TankClassId[] = ['light', 'medium', 'heavy'];

function getInitialPhase(): GamePhase {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return 'playing';
    }
    if (params.get('briefing') === '1') {
      return 'briefing';
    }
  }
  return 'title';
}

function getInitialTankClass(): TankClassId {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const cls = params.get('class');
    if (cls === 'light' || cls === 'medium' || cls === 'heavy') {
      return cls;
    }
  }
  return 'medium';
}

function getInitialMissionId(): MissionId {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'battle') {
      return GRAND_BATTLE_MISSION.id;
    }
    const m = Number(params.get('mission'));
    if (m === 1 || m === 2 || m === 3 || m === 4 || m === 5) {
      return m;
    }
  }
  return 1;
}

function shortObjectiveBadge(mission: MissionSpec): string {
  if (mission.objectiveType === 'hold_position') {
    return `Hold ${mission.holdZone?.durationSec ?? 30}s`;
  }
  if (mission.objectiveType === 'eliminate_hvt') {
    return 'Destroy HVT';
  }
  return 'Eliminate All';
}

function createInitialEnemiesHud(mission: MissionSpec): EnemyHudInfo[] {
  return mission.enemies.map((s) => {
    const maxHp =
      s.maxHp ??
      (s.unitType === 'artillery' ? ARTILLERY_PARAMS.maxHp : ARMOR_PARAMS.enemyMaxHp);
    return {
      id: s.id,
      label: s.label,
      unitType: s.unitType,
      faction: 'enemy',
      zone: s.zone,
      isHvt: Boolean(s.isHvt),
      hp: maxHp,
      maxHp,
      destroyed: false,
      aiMode: 'patrol',
      telegraphing: false,
      lastHitArc: null,
      lastHitDamage: 0,
      hitCalloutVisible: false,
    };
  });
}

function createInitialAlliesHud(mission: MissionSpec): EnemyHudInfo[] {
  return (mission.allies ?? []).map((s) => {
    const maxHp = s.maxHp ?? 115;
    return {
      id: s.id,
      label: s.label,
      unitType: 'tank',
      faction: 'ally',
      isHvt: false,
      hp: maxHp,
      maxHp,
      destroyed: false,
      aiMode: 'patrol',
      telegraphing: false,
      lastHitArc: null,
      lastHitDamage: 0,
      hitCalloutVisible: false,
    };
  });
}

function createInitialHud(mission: MissionSpec, classSpec: ReturnType<typeof getTankClassSpec>): HudTelemetry {
  const hvtSpawn = mission.hvtEnemyId
    ? mission.enemies.find((e) => e.id === mission.hvtEnemyId)
    : undefined;
  const zoneTotals: [number, number, number] = [0, 0, 0];
  for (const e of mission.enemies) {
    if (e.zone === 1 || e.zone === 2 || e.zone === 3) {
      zoneTotals[e.zone - 1]++;
    }
  }
  const allies = createInitialAlliesHud(mission);
  return {
    missionId: mission.id,
    missionCode: mission.code,
    missionName: mission.name,
    objectiveType: mission.objectiveType,
    objectiveLabel: mission.objectiveLabel,
    objectiveLine: mission.objectiveLine,
    objectiveCompleted: false,
    holdElapsedSec: 0,
    holdTargetSec: mission.holdZone?.durationSec ?? 0,
    playerInZone: false,
    hvtLabel: hvtSpawn?.label ?? '',
    hvtHp: hvtSpawn?.maxHp ?? 0,
    hvtMaxHp: hvtSpawn?.maxHp ?? 0,
    hvtDestroyed: false,
    tankClass: classSpec.id,
    speedKmh: 0,
    headingDeg: 0,
    turretHeadingDeg: 0,
    reverse: false,
    cameraMode: 'chase',
    reloadReady: true,
    reloadRemaining: 0,
    smokeActive: false,
    smokeReady: true,
    smokeActiveRemaining: 0,
    smokeCooldownRemaining: 0,
    playerConcealed: false,
    playerHp: classSpec.maxHp,
    playerMaxHp: classSpec.maxHp,
    playerHitArc: null,
    playerHitDamage: 0,
    playerHitIsSplash: false,
    playerHitVisible: false,
    playerHitFlash: false,
    enemiesRemaining: mission.enemies.length,
    enemiesTotal: mission.enemies.length,
    elapsedSec: 0,
    damageTaken: 0,
    gameOutcome: null,
    enemies: createInitialEnemiesHud(mission),
    isGrandBattle: Boolean(mission.isGrandBattle),
    alliesRemaining: allies.length,
    alliesTotal: allies.length,
    allies,
    zoneRemaining: [zoneTotals[0], zoneTotals[1], zoneTotals[2]],
    zoneTotals,
    radarRange: mission.radarRange ?? 75,
    coverCalloutVisible: false,
    coverCalloutKind: null,
    coverCalloutHp: 0,
    coverCalloutMaxHp: 0,
    coverCalloutDestroyed: false,
  };
}

function formatMissionTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TankArenaEngine | null>(null);
  const reloadBarRef = useRef<HTMLDivElement | null>(null);
  const smokeBarRef = useRef<HTMLDivElement | null>(null);
  const hitMarkerRef = useRef<HTMLDivElement | null>(null);
  const hitMarkerGroupRef = useRef<SVGGElement | null>(null);
  const hitMarkerArcRef = useRef<SVGPathElement | null>(null);
  const hitMarkerChevronRef = useRef<SVGPathElement | null>(null);
  const enemyHudRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const compassRingRef = useRef<SVGGElement | null>(null);
  const radarHullRef = useRef<SVGGElement | null>(null);
  const radarSmokeRef = useRef<SVGCircleElement | null>(null);
  const radarHoldZoneRef = useRef<SVGCircleElement | null>(null);
  const radarBlipRefs = useRef<Record<string, SVGGElement | null>>({});
  const lastProjectionsRef = useRef<TargetScreenProjection[]>([]);
  const lastRadarRef = useRef<RadarFrameData | null>(null);

  const [phase, setPhase] = useState<GamePhase>(getInitialPhase);
  const [displayedPhase, setDisplayedPhase] = useState<GamePhase>(getInitialPhase);
  const [screenOpacity, setScreenOpacity] = useState<number>(1);
  const [veilOpacity, setVeilOpacity] = useState<number>(0);
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false);
  const displayedPhaseRef = useRef<GamePhase>(phase);
  const pendingTargetRef = useRef<GamePhase | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const fadeInRafRef = useRef<number | null>(null);
  const [showMissionSelect, setShowMissionSelect] = useState(false);
  const [selectedClass, setSelectedClass] = useState<TankClassId>(getInitialTankClass);
  const [selectedMissionId, setSelectedMissionId] = useState<MissionId>(getInitialMissionId);
  const [campaignProgress, setCampaignProgress] = useState<CampaignProgress>(() =>
    loadCampaignProgress(),
  );
  const [gameSettings, setGameSettings] = useState<GameSettings>(() => loadGameSettings());
  const initialMission = getMissionById(getInitialMissionId());
  const initialClassSpec = getTankClassSpec(getInitialTankClass());
  const [hud, setHud] = useState<HudTelemetry>(() =>
    createInitialHud(initialMission, initialClassSpec),
  );
  const [contextLost, setContextLost] = useState(false);

  const applyEnemyProjections = useCallback((projections: TargetScreenProjection[]) => {
    lastProjectionsRef.current = projections;
    for (let i = 0; i < projections.length; i++) {
      const p = projections[i];
      const el = enemyHudRefs.current[p.id];
      if (!el) continue;
      if (!p.visible) {
        el.style.opacity = '0';
      } else {
        el.style.transform = `translate3d(${p.xPx.toFixed(1)}px, ${p.yPx.toFixed(1)}px, 0) translate(-50%, -100%)`;
        el.style.opacity = p.opacity.toFixed(3);
        el.style.zIndex = String(p.zIndex);
      }
    }
  }, []);

  const applyRadarFrame = useCallback((radar: RadarFrameData) => {
    lastRadarRef.current = radar;
    if (compassRingRef.current) {
      compassRingRef.current.setAttribute(
        'transform',
        `rotate(${(-radar.turretHeadingDeg).toFixed(2)} 68 68)`,
      );
    }
    if (radarHullRef.current) {
      radarHullRef.current.setAttribute(
        'transform',
        `rotate(${radar.hullRelativeDeg.toFixed(2)} 68 68)`,
      );
    }
    if (radarSmokeRef.current) {
      if (radar.smokeBlip.active) {
        const sx = 68 + radar.smokeBlip.nx * 46;
        const sy = 68 + radar.smokeBlip.ny * 46;
        const sr = Math.max(4, radar.smokeBlip.radiusNorm * 46);
        radarSmokeRef.current.setAttribute('cx', sx.toFixed(2));
        radarSmokeRef.current.setAttribute('cy', sy.toFixed(2));
        radarSmokeRef.current.setAttribute('r', sr.toFixed(2));
        radarSmokeRef.current.setAttribute(
          'opacity',
          (0.65 * radar.smokeBlip.fade).toFixed(3),
        );
      } else {
        radarSmokeRef.current.setAttribute('opacity', '0');
      }
    }
    if (radarHoldZoneRef.current) {
      if (radar.holdZoneBlip.active) {
        const zx = 68 + radar.holdZoneBlip.nx * 46;
        const zy = 68 + radar.holdZoneBlip.ny * 46;
        const zr = Math.max(6, radar.holdZoneBlip.radiusNorm * 46);
        const zoneColor = radar.holdZoneBlip.playerInZone ? '#9ec26f' : '#e6b85c';
        radarHoldZoneRef.current.setAttribute('cx', zx.toFixed(2));
        radarHoldZoneRef.current.setAttribute('cy', zy.toFixed(2));
        radarHoldZoneRef.current.setAttribute('r', zr.toFixed(2));
        radarHoldZoneRef.current.setAttribute('stroke', zoneColor);
        radarHoldZoneRef.current.setAttribute('fill', zoneColor);
        radarHoldZoneRef.current.setAttribute('opacity', '1');
      } else {
        radarHoldZoneRef.current.setAttribute('opacity', '0');
      }
    }
    for (let i = 0; i < radar.blips.length; i++) {
      const b = radar.blips[i];
      const blipEl = radarBlipRefs.current[b.id];
      if (!blipEl) continue;
      if (b.destroyed) {
        blipEl.setAttribute('opacity', '0');
        continue;
      }
      const px = 68 + b.nx * 46;
      const py = 68 + b.ny * 46;
      blipEl.setAttribute('opacity', b.clamped ? '0.88' : '1');
      blipEl.setAttribute('transform', `translate(${px.toFixed(2)} ${py.toFixed(2)})`);
      blipEl.setAttribute(
        'data-blip-mode',
        b.telegraphing ? 'lock' : b.aiMode,
      );
      blipEl.setAttribute('data-clamped', b.clamped ? 'true' : 'false');
    }
    for (let i = 0; i < radar.allyBlips.length; i++) {
      const a = radar.allyBlips[i];
      const blipEl = radarBlipRefs.current[a.id];
      if (!blipEl) continue;
      if (a.destroyed) {
        blipEl.setAttribute('opacity', '0');
        continue;
      }
      const px = 68 + a.nx * 46;
      const py = 68 + a.ny * 46;
      blipEl.setAttribute('opacity', a.clamped ? '0.88' : '1');
      blipEl.setAttribute('transform', `translate(${px.toFixed(2)} ${py.toFixed(2)})`);
    }
  }, []);

  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  useEffect(() => {
    document.body.dataset.camera = hud.cameraMode;
  }, [hud.cameraMode]);

  useEffect(() => {
    document.body.dataset.outcome = hud.gameOutcome ?? '';
    document.body.dataset.mission = String(hud.missionId);
  }, [hud.gameOutcome, hud.missionId]);

  useEffect(() => {
    displayedPhaseRef.current = displayedPhase;
  }, [displayedPhase]);

  const prefersReducedMotion = useCallback((): boolean => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const clearTransitionTimers = useCallback(() => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (fadeInRafRef.current !== null) {
      window.cancelAnimationFrame(fadeInRafRef.current);
      fadeInRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTransitionTimers();
    };
  }, [clearTransitionTimers]);

  const runScreenTransition = useCallback(
    (nextPhase: GamePhase, applyTargetState: () => void) => {
      const fromPhase = displayedPhaseRef.current;
      clearTransitionTimers();

      if (!shouldFadePhaseChange(fromPhase, nextPhase) || prefersReducedMotion()) {
        pendingTargetRef.current = null;
        applyTargetState();
        displayedPhaseRef.current = nextPhase;
        setDisplayedPhase(nextPhase);
        setScreenOpacity(1);
        setVeilOpacity(0);
        setIsTransitioning(false);
        return;
      }

      const useVeil = shouldUseSceneVeil(fromPhase, nextPhase);
      pendingTargetRef.current = nextPhase;
      setIsTransitioning(true);
      setScreenOpacity(0);
      if (useVeil) {
        setVeilOpacity(TRANSITION_TIMING.veilPeakOpacity);
      }

      transitionTimerRef.current = window.setTimeout(() => {
        transitionTimerRef.current = null;
        applyTargetState();
        displayedPhaseRef.current = nextPhase;
        setDisplayedPhase(nextPhase);
        fadeInRafRef.current = window.requestAnimationFrame(() => {
          fadeInRafRef.current = null;
          pendingTargetRef.current = null;
          setScreenOpacity(1);
          setVeilOpacity(0);
          setIsTransitioning(false);
        });
      }, TRANSITION_TIMING.fadeOutMs);
    },
    [clearTransitionTimers, prefersReducedMotion],
  );

  // Sync engine-initiated phase transitions (victory/defeat gameover, keyboard Enter/Escape)
  useEffect(() => {
    if (phase === displayedPhaseRef.current) return;
    if (pendingTargetRef.current === phase) return;
    runScreenTransition(phase, () => {
      // State already updated by engine; swap displayedPhase at fade midpoint
    });
  }, [phase, runScreenTransition]);

  useEffect(() => {
    if (displayedPhase === 'playing') {
      if (lastProjectionsRef.current.length > 0) {
        applyEnemyProjections(lastProjectionsRef.current);
      }
      if (lastRadarRef.current) {
        applyRadarFrame(lastRadarRef.current);
      }
    }
  }, [displayedPhase, hud.enemies, hud.allies, applyEnemyProjections, applyRadarFrame]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialPhase = getInitialPhase();
    const initialClass = getInitialTankClass();
    const initialMissionId = getInitialMissionId();
    document.body.dataset.state = initialPhase;
    document.body.dataset.mission = String(initialMissionId);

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
        onMissionComplete: (completedId) => {
          setCampaignProgress((prev) => {
            const next = markMissionCompleted(prev, completedId);
            saveCampaignProgress(next);
            return next;
          });
        },
        onReloadBarFrame: (progress, ready) => {
          if (reloadBarRef.current) {
            reloadBarRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
            reloadBarRef.current.style.backgroundColor = ready ? '#7da052' : '#e6b85c';
          }
        },
        onSmokeBarFrame: (progress, active, ready) => {
          if (smokeBarRef.current) {
            smokeBarRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
            smokeBarRef.current.style.backgroundColor = active
              ? '#8db4c4'
              : ready
                ? '#7da052'
                : '#c89b54';
          }
        },
        onTargetsScreenFrame: applyEnemyProjections,
        onRadarFrame: applyRadarFrame,
        onHitMarkerFrame: (opacity, angleDeg, active, isKill) => {
          const containerEl = hitMarkerRef.current;
          if (!containerEl) return;
          containerEl.style.opacity = active ? opacity.toFixed(3) : '0';
          containerEl.dataset.active = active ? 'true' : 'false';
          containerEl.dataset.angleDeg = angleDeg.toFixed(1);
          containerEl.dataset.kill = isKill ? 'true' : 'false';
          if (hitMarkerGroupRef.current) {
            hitMarkerGroupRef.current.setAttribute(
              'transform',
              `rotate(${angleDeg.toFixed(2)} 80 80)`,
            );
          }
          const color = isKill ? '#ff6a38' : '#f6cf78';
          if (hitMarkerArcRef.current) {
            hitMarkerArcRef.current.setAttribute('stroke', color);
          }
          if (hitMarkerChevronRef.current) {
            hitMarkerChevronRef.current.setAttribute('stroke', color);
          }
        },
        onContextLostChange: (lost) => {
          setContextLost(lost);
        },
      },
      initialPhase,
      initialClass,
      initialMissionId,
    );

    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [applyEnemyProjections, applyRadarFrame]);

  const handleSelectClass = useCallback((cls: TankClassId) => {
    setSelectedClass(cls);
    engineRef.current?.setTankClass(cls);
  }, []);

  const handleVolumeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const volume = clampVolume(Number(e.target.value));
    tankSound.setMasterVolume(volume);
    setGameSettings((prev) => {
      const next = { ...prev, volume };
      saveGameSettings(next);
      return next;
    });
  }, []);

  const handleSensitivityChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const mouseSensitivity = clampMouseSensitivity(Number(e.target.value));
    engineRef.current?.setMouseSensitivity(mouseSensitivity);
    setGameSettings((prev) => {
      const next = { ...prev, mouseSensitivity };
      saveGameSettings(next);
      return next;
    });
  }, []);

  const handleSelectMission = useCallback(
    (missionId: MissionId) => {
      if (!isMissionUnlocked(campaignProgress, missionId)) return;
      setSelectedMissionId(missionId);
      engineRef.current?.loadMission(missionId, 'title');
    },
    [campaignProgress],
  );

  const handleOpenBriefing = useCallback(
    (e?: React.MouseEvent<HTMLButtonElement>) => {
      e?.currentTarget.blur();
      runScreenTransition('briefing', () => {
        setShowMissionSelect(false);
        document.body.dataset.state = 'briefing';
        setPhase('briefing');
        engineRef.current?.setPhase('briefing');
      });
    },
    [runScreenTransition],
  );

  const handleLaunchMission = useCallback(
    (e?: React.MouseEvent<HTMLButtonElement>) => {
      e?.currentTarget.blur();
      runScreenTransition('playing', () => {
        setShowMissionSelect(false);
        document.body.dataset.state = 'playing';
        setPhase('playing');
        engineRef.current?.setPhase('playing');
      });
    },
    [runScreenTransition],
  );

  const handleNextMission = useCallback(
    (e?: React.MouseEvent<HTMLButtonElement>) => {
      e?.currentTarget.blur();
      const nextId = getNextMissionId(hud.missionId);
      runScreenTransition('briefing', () => {
        if (!nextId) {
          setSelectedMissionId(1);
          engineRef.current?.loadMission(1, 'briefing');
          return;
        }
        setSelectedMissionId(nextId);
        engineRef.current?.loadMission(nextId, 'briefing');
      });
    },
    [hud.missionId, runScreenTransition],
  );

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

  const handleReset = useCallback(
    (e?: React.MouseEvent<HTMLButtonElement>) => {
      e?.currentTarget.blur();
      runScreenTransition('playing', () => {
        engineRef.current?.resetTank('playing');
      });
    },
    [runScreenTransition],
  );

  const handleToggleSight = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    engineRef.current?.toggleCameraMode();
  }, []);

  const handleDeploySmoke = useCallback((e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    engineRef.current?.tryDeploySmoke();
  }, []);

  const handleReturnTitle = useCallback(
    (e?: React.MouseEvent<HTMLButtonElement>) => {
      e?.currentTarget.blur();
      const targetId = isMissionUnlocked(campaignProgress, hud.missionId)
        ? hud.missionId
        : selectedMissionId;
      runScreenTransition('title', () => {
        setSelectedMissionId(targetId);
        setShowMissionSelect(false);
        engineRef.current?.resetTank('title');
        document.body.dataset.state = 'title';
        setPhase('title');
      });
    },
    [campaignProgress, hud.missionId, runScreenTransition, selectedMissionId],
  );

  const activeMission = getMissionById(hud.missionId);
  const selectedMission = getMissionById(selectedMissionId);
  const nextMissionId = getNextMissionId(hud.missionId);
  const nextMission = nextMissionId ? getMissionById(nextMissionId) : null;
  const completedCount = campaignProgress.completedIds.length;
  const missionTankCount = activeMission.enemies.filter((e) => e.unitType === 'tank').length;
  const missionArtyCount = activeMission.enemies.filter((e) => e.unitType === 'artillery').length;
  const missionHvt = activeMission.enemies.find((e) => e.isHvt);

  const isGunner = hud.cameraMode === 'gunner';
  const armorPct = Math.max(
    0,
    Math.min(100, (hud.playerHp / Math.max(1, hud.playerMaxHp)) * 100),
  );
  const armorStatus =
    armorPct <= 25 ? 'CRITICAL' : armorPct <= 60 ? 'DAMAGED' : 'INTACT';
  const armorFillColor =
    armorPct <= 25 ? '#d95836' : armorPct <= 60 ? '#e6b85c' : '#7da052';
  const enemiesDestroyed = hud.enemiesTotal - hud.enemiesRemaining;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#d7c7a9]">
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="fixed inset-0" />

      {/* Subtle scene veil to mask 3D camera cuts during cross-screen fades */}
      <div
        className="fixed inset-0 z-[5] pointer-events-none bg-[#1c1e17] transition-opacity ease-out"
        style={{
          opacity: veilOpacity,
          transitionDuration: `${veilOpacity > 0 ? TRANSITION_TIMING.fadeOutMs : TRANSITION_TIMING.fadeInMs}ms`,
        }}
        data-testid="scene-transition-veil"
        aria-hidden="true"
      />

      {/* Screen Transition Fade Layer */}
      <div
        className={`fixed inset-0 z-10 pointer-events-none transition-opacity ease-out ${
          isTransitioning ? '[&_*]:pointer-events-none' : ''
        }`}
        style={{
          opacity: screenOpacity,
          transitionDuration: `${screenOpacity === 0 ? TRANSITION_TIMING.fadeOutMs : TRANSITION_TIMING.fadeInMs}ms`,
        }}
        data-testid="screen-transition-layer"
        data-displayed-phase={displayedPhase}
        data-transitioning={isTransitioning ? 'true' : 'false'}
      >

      {/* Title / Start Screen Overlay */}
      {displayedPhase === 'title' && !showMissionSelect && (
        <div
          className="fixed inset-0 z-10 pointer-events-none flex flex-col items-center justify-between px-6 py-10 sm:py-12"
          data-testid="title-screen"
        >
          <div className="flex flex-col items-center text-center mt-2 sm:mt-4">
            <div className="flex items-center justify-center gap-3.5 sm:gap-4 mb-2">
              <svg
                viewBox="0 0 48 32"
                className="w-12 h-8 sm:w-16 sm:h-10 shrink-0 drop-shadow-[0_1px_0_rgba(255,248,232,0.55)]"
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
                className="font-display text-5xl sm:text-7xl font-bold tracking-[0.08em] uppercase text-[#21231b] leading-none"
                style={{ textShadow: '0 2px 0 rgba(255,248,232,0.65)' }}
              >
                Desert Armor
              </h1>
            </div>
            <div className="h-[2px] w-44 sm:w-64 bg-[#3d3a2d]/55 mb-2.5" aria-hidden="true" />
            <p
              className="font-display text-xs sm:text-sm font-semibold tracking-[0.26em] uppercase text-[#363428]"
              style={{ textShadow: '0 1px 0 rgba(255,248,232,0.55)' }}
            >
              {selectedMission.code} · {selectedMission.name}
            </p>
          </div>

          <div className="flex flex-col items-center gap-3 pointer-events-auto mb-1">
            <div className="flex items-center gap-3 flex-wrap justify-center">
              <button
                type="button"
                data-start="true"
                data-testid="start-game-btn"
                onClick={handleLaunchMission}
                className="px-12 py-3.5 bg-[#475234] hover:bg-[#55623f] active:bg-[#3b442b] text-[#f6f1e4] font-display font-bold text-lg sm:text-xl tracking-[0.16em] uppercase border-2 border-[#232819] shadow-[0_4px_0_#1e2315] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#23251d]"
              >
                Start
              </button>
              <button
                type="button"
                data-testid="open-mission-select-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setShowMissionSelect(true);
                }}
                className="px-5 py-3.5 bg-[#23251e]/85 hover:bg-[#2c2f26]/95 text-[#e9e1cc] font-display font-semibold text-sm tracking-[0.12em] uppercase border-2 border-[#8e8269]/75 shadow-[0_4px_0_#181a14] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#23251d]"
              >
                Mission Select
              </button>
            </div>
            <p className="text-xs sm:text-sm font-medium tracking-wide text-[#2d2c24] bg-[#ebe2cd]/78 px-3.5 py-1.5 border border-[#8e8269]/45">
              WASD Drive · Mouse Aim · LMB Fire · RMB / V Sight · E / Space Smoke · P Pause
            </p>
          </div>
        </div>
      )}

      {/* Campaign & Vehicle Selection Overlay (opened from Mission Select) */}
      {displayedPhase === 'title' && showMissionSelect && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between px-6 py-6 sm:px-9 sm:py-7">
          <div className="max-w-3xl pointer-events-auto">
            <div className="flex items-center justify-between gap-4 flex-wrap mb-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-testid="back-to-title-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setShowMissionSelect(false);
                  }}
                  className="px-2.5 py-1.5 bg-[#23251e]/85 hover:bg-[#2e3128] border border-[#96896b]/70 text-[#e6dcc4] font-display text-xs font-bold tracking-wider uppercase cursor-pointer transition-colors"
                >
                  Back
                </button>
                <h2
                  className="font-display text-2xl sm:text-3xl font-bold tracking-wider uppercase text-[#23251d]"
                  style={{ textShadow: '0 1px 0 rgba(255,248,232,0.55)' }}
                >
                  Desert Armor
                </h2>
              </div>

              <span
                className="font-display text-xs font-bold tracking-widest uppercase px-2.5 py-1 bg-[#23251e]/85 border border-[#96896b]/60 text-[#e6b85c]"
                data-testid="campaign-progress-badge"
              >
                Campaign {completedCount} / {CAMPAIGN_MISSIONS.length} Cleared
              </span>
            </div>

            <p className="text-sm font-medium text-[#343227] max-w-2xl mb-3.5 leading-snug">
              Four-operation armored campaign. Clear each sector to unlock the next — vary your vehicle class, exploit side/rear armor, and deploy smoke against enemy artillery.
            </p>

            {/* Campaign Mission Selector + Grand Battle Mode */}
            <div className="mb-3.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="font-display text-[11px] font-bold tracking-widest uppercase text-[#3b392e]">
                  Campaign Operations
                </span>
                <span className="font-display text-[10px] font-bold tracking-widest uppercase text-[#3b4e57]">
                  Or Large-Scale Skirmish
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
                {CAMPAIGN_MISSIONS.map((mission) => {
                  const unlocked = isMissionUnlocked(campaignProgress, mission.id);
                  const completed = campaignProgress.completedIds.includes(mission.id);
                  const selected = selectedMissionId === mission.id;
                  return (
                    <button
                      key={mission.id}
                      type="button"
                      disabled={!unlocked}
                      data-testid={`mission-card-${mission.id}`}
                      data-unlocked={unlocked ? 'true' : 'false'}
                      data-completed={completed ? 'true' : 'false'}
                      aria-pressed={selected}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        handleSelectMission(mission.id);
                      }}
                      className={`text-left px-3 py-2 border transition-colors ${
                        !unlocked
                          ? 'bg-[#23251e]/76 border-[#6e6653]/60 text-[#c5bba6] cursor-not-allowed'
                          : selected
                            ? 'bg-[#23251e]/92 border-[#e6b85c] text-[#f6f1e4] shadow-[0_2px_0_#1a1c16] cursor-pointer'
                            : 'bg-[#23251e]/82 hover:bg-[#2c2f26]/92 border-[#96896b]/60 text-[#dfd7c2] cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-0.5">
                        <span className="font-display text-[11px] font-bold tracking-widest uppercase text-[#e6b85c]">
                          {mission.code}
                        </span>
                        <span
                          className={`font-display text-[9px] font-bold tracking-widest uppercase ${
                            completed
                              ? 'text-[#9ec26f]'
                              : unlocked
                                ? 'text-[#d8ccb2]'
                                : 'text-[#b8ae99]'
                          }`}
                        >
                          {completed ? 'Cleared' : unlocked ? 'Open' : 'Locked'}
                        </span>
                      </div>
                      <div
                        className={`font-display text-xs font-bold tracking-wide uppercase truncate mb-1 ${
                          unlocked ? 'text-[#f6f1e4]' : 'text-[#cfc6b2]'
                        }`}
                      >
                        {mission.name}
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[10px] font-display tracking-wider uppercase text-[#c7bca5] border-t border-[#96896b]/30 pt-1">
                        <span>{shortObjectiveBadge(mission)}</span>
                        <span>{mission.sectorName.split(' ')[0]}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Always-Unlocked Large-Scale Grand Battle Card */}
              <button
                type="button"
                data-testid="grand-battle-card"
                data-unlocked="true"
                aria-pressed={selectedMissionId === GRAND_BATTLE_MISSION.id}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleSelectMission(GRAND_BATTLE_MISSION.id);
                }}
                className={`w-full text-left px-3.5 py-2 border transition-colors cursor-pointer flex items-center justify-between gap-3 flex-wrap ${
                  selectedMissionId === GRAND_BATTLE_MISSION.id
                    ? 'bg-[#1d282e]/95 border-[#6eb8e6] text-[#f4f8fa] shadow-[0_2px_0_#131b1f]'
                    : 'bg-[#1e2629]/84 hover:bg-[#243137]/92 border-[#6eb8e6]/55 text-[#dce8ee]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-display text-[11px] font-bold tracking-widest uppercase text-[#6eb8e6] px-1.5 py-0.5 bg-[#131b1f]/80 border border-[#6eb8e6]/45">
                    {GRAND_BATTLE_MISSION.code}
                  </span>
                  <div>
                    <div className="font-display text-xs font-bold tracking-wider uppercase text-[#f6f1e4]">
                      Grand Battle · {GRAND_BATTLE_MISSION.name}
                    </div>
                    <div className="text-[11px] text-[#bfd0d8] leading-tight">
                      Expanded 390m theater · 14 hostiles across 3 zones · 3 AI allied tanks
                    </div>
                  </div>
                </div>
                <span className="font-display text-[10px] font-bold tracking-widest uppercase text-[#6eb8e6]">
                  {selectedMissionId === GRAND_BATTLE_MISSION.id ? 'Selected' : 'Skirmish Ready'}
                </span>
              </button>
            </div>

            {/* Tank Class Selector */}
            <div className="mb-4">
              <div className="font-display text-[11px] font-bold tracking-widest uppercase text-[#3b392e] mb-1.5">
                Select Vehicle Class
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {CLASS_ORDER.map((clsId) => {
                  const spec = TANK_CLASSES[clsId];
                  const active = selectedClass === clsId;
                  const topSpeedKmh = Math.round(spec.maxForwardSpeed * 3.6);
                  return (
                    <button
                      key={clsId}
                      type="button"
                      data-testid={`class-select-${clsId}`}
                      aria-pressed={active}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        handleSelectClass(clsId);
                      }}
                      className={`text-left px-3 py-2 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#23251e]/92 border-[#e6b85c] text-[#f6f1e4] shadow-[0_2px_0_#1a1c16]'
                          : 'bg-[#23251e]/76 hover:bg-[#2c2f26]/88 border-[#96896b]/55 text-[#dfd7c2]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-display text-sm font-bold tracking-wider uppercase text-[#f6f1e4]">
                          {spec.name}
                        </span>
                        <span
                          className={`font-display text-[10px] font-bold tracking-widest uppercase ${
                            active ? 'text-[#e6b85c]' : 'text-[#b5a88b]'
                          }`}
                        >
                          {active ? 'Selected' : spec.role.split(' ')[0]}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#c7b896] leading-snug mb-1.5">
                        {spec.tagline}
                      </p>
                      <div className="grid grid-cols-4 gap-1 text-[10px] font-display tabular-nums border-t border-[#96896b]/30 pt-1">
                        <div>
                          <span className="text-[#a5997d] mr-1">ARM</span>
                          <span className="font-bold text-[#f3ecdc]">{spec.maxHp}</span>
                        </div>
                        <div>
                          <span className="text-[#a5997d] mr-1">SPD</span>
                          <span className="font-bold text-[#f3ecdc]">{topSpeedKmh}</span>
                        </div>
                        <div>
                          <span className="text-[#a5997d] mr-1">DMG</span>
                          <span className="font-bold text-[#f3ecdc]">{spec.shellDamage}</span>
                        </div>
                        <div>
                          <span className="text-[#a5997d] mr-1">RLD</span>
                          <span className="font-bold text-[#f3ecdc]">{spec.reloadDuration.toFixed(1)}s</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                data-start="true"
                data-testid="open-briefing-btn"
                onClick={handleOpenBriefing}
                className="px-6 py-2.5 bg-[#475234] hover:bg-[#55623f] active:bg-[#3b442b] text-[#f6f1e4] font-display font-semibold text-sm sm:text-base tracking-wider uppercase border border-[#232819] shadow-[0_3px_0_#232819] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#23251d]"
              >
                Start Briefing · {selectedMission.code}
              </button>
              <span className="text-xs font-medium text-[#2c2a21] bg-[#ebe2cd]/75 px-3 py-1.5 border border-[#8e8269]/40">
                {selectedMission.name} — {selectedMission.objectiveLabel}
              </span>
            </div>
          </div>

          <div className="flex justify-center">
            <p className="text-xs sm:text-sm font-medium tracking-wide text-[#2d2c24] bg-[#ebe2cd]/75 px-3.5 py-1.5 border border-[#8e8269]/40">
              WASD Drive · Mouse Aim · LMB Fire · RMB / V Sight · E / Space Smoke · P Pause
            </p>
          </div>
        </div>
      )}

      {/* Mission Briefing Overlay */}
      {displayedPhase === 'briefing' && (
        <div
          className="fixed inset-0 z-20 pointer-events-auto flex items-center justify-center bg-[#181914]/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="briefing-title"
          data-testid="briefing-screen"
          data-mission-id={activeMission.id}
        >
          <div className="w-full max-w-lg bg-[#23251e]/95 border border-[#96896b]/75 p-6 text-[#f3ecdc] shadow-2xl">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-display text-xs font-bold tracking-widest uppercase text-[#e6b85c]">
                {activeMission.code} · {activeMission.sectorName}
              </span>
              <span className="font-display text-[10px] font-bold tracking-widest uppercase px-2 py-0.5 bg-[#33372a] border border-[#96896b]/45 text-[#9ec26f]">
                {activeMission.objectiveLabel}
              </span>
            </div>

            <h2
              id="briefing-title"
              className="font-display text-3xl font-bold tracking-wider uppercase text-[#f6f1e4] mb-2"
            >
              {activeMission.name}
            </h2>

            <div
              className="bg-[#181a14] border-l-2 border-[#e6b85c] px-3.5 py-2.5 mb-3"
              data-testid="briefing-objective-line"
            >
              <div className="font-display text-[10px] font-bold tracking-widest uppercase text-[#c7b896] mb-0.5">
                Primary Objective
              </div>
              <p className="text-sm font-semibold text-[#f6f1e4]">
                {activeMission.objectiveLine}
              </p>
            </div>

            <p className="text-sm text-[#cfc3a9] leading-relaxed mb-4">
              {activeMission.briefingDetail}
            </p>

            <div className="grid grid-cols-3 gap-2 mb-5">
              <div className="bg-[#181a14] border border-[#96896b]/35 px-3 py-2">
                <div className="font-display text-[10px] tracking-widest uppercase text-[#a5997d]">
                  Hostiles
                </div>
                <div className="font-display text-sm font-bold tabular-nums text-[#f3ecdc]">
                  {missionTankCount} Tanks{missionArtyCount > 0 ? ` · ${missionArtyCount} Arty` : ''}
                </div>
              </div>
              <div className="bg-[#181a14] border border-[#96896b]/35 px-3 py-2">
                <div className="font-display text-[10px] tracking-widest uppercase text-[#a5997d]">
                  {activeMission.isGrandBattle ? 'Allies' : 'Priority'}
                </div>
                <div
                  className={`font-display text-sm font-bold truncate ${
                    activeMission.isGrandBattle ? 'text-[#6eb8e6]' : 'text-[#e6b85c]'
                  }`}
                >
                  {activeMission.isGrandBattle
                    ? `${activeMission.allies?.length ?? 0} Allied Tanks`
                    : missionHvt
                      ? missionHvt.label
                      : activeMission.holdZone
                        ? `${activeMission.holdZone.durationSec}s Hold`
                        : 'Sweep All'}
                </div>
              </div>
              <div className="bg-[#181a14] border border-[#96896b]/35 px-3 py-2">
                <div className="font-display text-[10px] tracking-widest uppercase text-[#a5997d]">
                  Chassis
                </div>
                <div className="font-display text-sm font-bold text-[#9ec26f] uppercase">
                  {TANK_CLASSES[selectedClass].name}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                data-start="true"
                data-testid="launch-mission-btn"
                onClick={handleLaunchMission}
                className="flex-1 py-2.5 px-5 bg-[#53603c] hover:bg-[#627147] active:bg-[#445030] text-[#f6f1e4] font-display font-semibold text-sm tracking-wider uppercase border border-[#2c331f] cursor-pointer transition-colors"
              >
                Launch Mission
              </button>
              <button
                type="button"
                data-testid="briefing-back-btn"
                onClick={handleReturnTitle}
                className="py-2.5 px-4 bg-transparent hover:bg-[#34372c] text-[#c7b896] font-display font-semibold text-sm tracking-wider uppercase border border-[#96896b]/40 cursor-pointer transition-colors"
              >
                Back to Campaign
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Combat & Tactical HUD */}
      {displayedPhase === 'playing' && (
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

          {/* Peripheral red damage flash vignette on incoming enemy armor hits */}
          <div
            className="fixed inset-0 z-10 pointer-events-none transition-opacity duration-150"
            style={{
              opacity: hud.playerHitFlash ? 0.85 : 0,
              background:
                'radial-gradient(circle at 50% 50%, rgba(180,40,20,0) 52%, rgba(190,46,24,0.48) 100%)',
            }}
            aria-hidden="true"
          />

          {/* World-Projected Enemy Tank Health & Status Bars */}
          <div className="fixed inset-0 z-10 pointer-events-none overflow-hidden">
            {hud.enemies.map((enemy) => {
              const hpPct = Math.max(
                0,
                Math.min(100, (enemy.hp / Math.max(1, enemy.maxHp)) * 100),
              );
              const arcColor =
                enemy.lastHitArc === 'rear'
                  ? 'border-[#e8673a] text-[#ff936b]'
                  : enemy.lastHitArc === 'side'
                    ? 'border-[#e6b85c] text-[#f4cf7a]'
                    : 'border-[#c7b896]/75 text-[#ebe2cd]';
              const barColor = enemy.destroyed
                ? '#5e5a4e'
                : enemy.isHvt
                  ? '#e6b85c'
                  : hpPct <= 35
                    ? '#d95836'
                    : '#c86a2f';

              return (
                <div
                  key={enemy.id}
                  ref={(el) => {
                    enemyHudRefs.current[enemy.id] = el;
                  }}
                  data-testid={`enemy-hud-${enemy.id}`}
                  data-unit-type={enemy.unitType}
                  data-hvt={enemy.isHvt ? 'true' : 'false'}
                  data-hp={enemy.hp}
                  data-destroyed={enemy.destroyed ? 'true' : 'false'}
                  data-ai-mode={enemy.aiMode}
                  data-last-arc={enemy.lastHitArc ?? ''}
                  className="absolute left-0 top-0 flex flex-col items-center will-change-transform"
                  style={{ opacity: 0 }}
                >
                  {enemy.hitCalloutVisible && enemy.lastHitArc && (
                    <div
                      data-testid={`enemy-callout-${enemy.id}`}
                      className={`mb-1 px-2 py-0.5 bg-[#191b16]/90 border font-display text-[11px] font-bold tracking-wider uppercase tabular-nums ${arcColor}`}
                    >
                      {enemy.lastHitArc.toUpperCase()} -{enemy.lastHitDamage}
                    </div>
                  )}

                  <div
                    className={`w-48 px-2.5 py-1.5 bg-[#23251e]/88 border text-[#f3ecdc] ${
                      enemy.isHvt && !enemy.destroyed
                        ? 'border-[#e6b85c]'
                        : enemy.telegraphing
                          ? 'border-[#ff5e36]'
                          : enemy.aiMode === 'engage' && !enemy.destroyed
                            ? 'border-[#d97736]/80'
                            : 'border-[#96896b]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-display text-[10px] font-semibold tracking-widest uppercase text-[#d8ccb2] truncate flex items-center gap-1">
                        {enemy.isHvt && (
                          <span className="text-[9px] font-bold px-1 bg-[#e6b85c] text-[#1a1c16] leading-tight">
                            HVT
                          </span>
                        )}
                        <span className="truncate">
                          {enemy.label.replace(/\s*\[HVT\]$/i, '')}
                        </span>
                      </span>
                      <span
                        className={`font-display text-[10px] font-bold tracking-wider uppercase tabular-nums ${
                          enemy.telegraphing
                            ? 'text-[#ffb499]'
                            : enemy.destroyed
                              ? 'text-[#a59b84]'
                              : enemy.isHvt
                                ? 'text-[#f4cf7a]'
                                : 'text-[#f3ecdc]'
                        }`}
                      >
                        {enemy.destroyed
                          ? 'DESTROYED'
                          : enemy.telegraphing
                            ? `${enemy.unitType === 'artillery' ? 'BARRAGE' : 'LOCK'} · ${enemy.hp}`
                            : `${enemy.hp}/${enemy.maxHp}`}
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
            {/* World-Projected Allied Tank Health Bars */}
            {hud.allies.map((ally) => {
              const hpPct = Math.max(
                0,
                Math.min(100, (ally.hp / Math.max(1, ally.maxHp)) * 100),
              );
              return (
                <div
                  key={ally.id}
                  ref={(el) => {
                    enemyHudRefs.current[ally.id] = el;
                  }}
                  data-testid={`ally-hud-${ally.id}`}
                  data-faction="ally"
                  data-hp={ally.hp}
                  data-destroyed={ally.destroyed ? 'true' : 'false'}
                  className="absolute left-0 top-0 flex flex-col items-center will-change-transform"
                  style={{ opacity: 0 }}
                >
                  <div className="w-36 px-2 py-1 bg-[#182226]/86 border border-[#6eb8e6]/75 text-[#e6f3fa]">
                    <div className="flex items-center justify-between gap-1.5 mb-0.5">
                      <span className="font-display text-[9px] font-bold tracking-widest uppercase text-[#8fd0f5] truncate">
                        {ally.label}
                      </span>
                      <span className="font-display text-[9px] font-bold tabular-nums text-[#d6eaf5]">
                        {ally.destroyed ? 'KO' : `${ally.hp}/${ally.maxHp}`}
                      </span>
                    </div>
                    <div className="relative w-full h-1 bg-[#0e1518] overflow-hidden">
                      <div
                        className="h-full bg-[#6eb8e6] transition-[width] duration-150"
                        style={{ width: `${ally.destroyed ? 0 : hpPct}%` }}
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

          {/* Directional Hit-Marker Flash — appears briefly when the player's shot hits an enemy */}
          <div
            ref={hitMarkerRef}
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none"
            data-testid="directional-hit-marker"
            data-active="false"
            data-angle-deg="0.0"
            data-kill="false"
            style={{ opacity: 0 }}
            aria-hidden="true"
          >
            <svg viewBox="0 0 160 160" className="w-44 h-44 overflow-visible">
              <g ref={hitMarkerGroupRef} transform="rotate(0 80 80)">
                <path
                  d="M 48 28 A 61 61 0 0 1 112 28"
                  fill="none"
                  stroke="#181a14"
                  strokeOpacity="0.65"
                  strokeWidth="5.2"
                  strokeLinecap="round"
                />
                <path
                  d="M 71 19 L 80 8 L 89 19"
                  fill="none"
                  stroke="#181a14"
                  strokeOpacity="0.7"
                  strokeWidth="5.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  ref={hitMarkerArcRef}
                  d="M 48 28 A 61 61 0 0 1 112 28"
                  fill="none"
                  stroke="#f6cf78"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <path
                  ref={hitMarkerChevronRef}
                  d="M 71 19 L 80 8 L 89 19"
                  fill="none"
                  stroke="#f6cf78"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            </svg>
          </div>

          {hud.coverCalloutVisible && hud.coverCalloutKind && (
            <div
              className="fixed left-1/2 top-[59%] -translate-x-1/2 z-10 pointer-events-none bg-[#181a14]/88 border border-[#96896b]/60 px-2.5 py-1 min-w-[126px]"
              data-testid="cover-hit-callout"
              data-cover-kind={hud.coverCalloutKind}
              data-cover-destroyed={hud.coverCalloutDestroyed ? 'true' : 'false'}
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-display font-bold tracking-wider uppercase">
                <span className={hud.coverCalloutDestroyed ? 'text-[#e8673a]' : 'text-[#e6b85c]'}>
                  {hud.coverCalloutDestroyed
                    ? `${hud.coverCalloutKind} Destroyed`
                    : `${hud.coverCalloutKind} Hit`}
                </span>
                <span className="tabular-nums text-[#f3ecdc]">
                  {hud.coverCalloutHp}/{hud.coverCalloutMaxHp}
                </span>
              </div>
              <div className="w-full h-1 bg-[#11130e] mt-0.5 overflow-hidden">
                <div
                  className="h-full origin-left transition-transform duration-150"
                  style={{
                    transform: `scaleX(${hud.coverCalloutMaxHp > 0 ? Math.max(0, hud.coverCalloutHp / hud.coverCalloutMaxHp) : 0})`,
                    backgroundColor: hud.coverCalloutDestroyed
                      ? '#d9482e'
                      : hud.coverCalloutHp / Math.max(1, hud.coverCalloutMaxHp) > 0.45
                        ? '#d9b56c'
                        : '#d9693b',
                  }}
                />
              </div>
            </div>
          )}

          {/* Tidy Perimeter HUD: Top-Right Controls & Bottom-Left Unified Tactical Cluster */}
          <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-5">
            {/* Top Row: Hostiles Alert / Incoming Hit Banner (left) + View/Reset/Pause Buttons (right) */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col items-start gap-2">
                <div
                  className="bg-[#23251e]/88 border border-[#96896b]/60 px-3.5 py-2 text-[#f3ecdc] min-w-[230px]"
                  data-testid="objective-panel"
                  aria-label="Mission Objective Status"
                >
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span className="font-display text-[10px] font-bold tracking-widest uppercase text-[#e6b85c]">
                      {hud.missionCode} · {hud.missionName}
                    </span>
                    <span
                      className="font-display text-[10px] font-semibold tracking-wider uppercase tabular-nums text-[#c7b896]"
                      data-testid="hostiles-remaining"
                    >
                      {hud.enemiesRemaining} / {hud.enemiesTotal} ACTIVE
                    </span>
                  </div>

                  {hud.objectiveType === 'hold_position' && (
                    <div data-testid="hold-zone-status" data-in-zone={hud.playerInZone ? 'true' : 'false'}>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span
                          className={`font-display text-xs font-bold tracking-wider uppercase ${
                            hud.playerInZone ? 'text-[#9ec26f]' : 'text-[#e6b85c]'
                          }`}
                        >
                          {hud.playerInZone ? 'Holding Relay Zone' : 'Enter Relay Zone'}
                        </span>
                        <span className="font-display text-xs font-bold tabular-nums text-[#f3ecdc]">
                          {hud.holdElapsedSec.toFixed(1)}s / {hud.holdTargetSec}s
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[#11130e] overflow-hidden">
                        <div
                          data-testid="hold-zone-progress"
                          className="h-full transition-[width] duration-100"
                          style={{
                            width: `${Math.min(100, (hud.holdElapsedSec / Math.max(1, hud.holdTargetSec)) * 100)}%`,
                            backgroundColor: hud.playerInZone ? '#7da052' : '#e6b85c',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {hud.objectiveType === 'eliminate_hvt' && (
                    <div data-testid="hvt-status" data-hvt-destroyed={hud.hvtDestroyed ? 'true' : 'false'}>
                      <div className="flex items-center justify-between gap-3 mb-1">
                        <span className="font-display text-xs font-bold tracking-wider uppercase text-[#f4cf7a]">
                          HVT · {hud.hvtLabel.replace(/\s*\[HVT\]$/i, '')}
                        </span>
                        <span className="font-display text-xs font-bold tabular-nums text-[#f3ecdc]">
                          {hud.hvtDestroyed ? 'NEUTRALIZED' : `${hud.hvtHp} / ${hud.hvtMaxHp}`}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[#11130e] overflow-hidden">
                        <div
                          className="h-full bg-[#e6b85c] transition-[width] duration-100"
                          style={{
                            width: `${hud.hvtDestroyed ? 0 : Math.min(100, (hud.hvtHp / Math.max(1, hud.hvtMaxHp)) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {hud.objectiveType === 'destroy_all' && hud.isGrandBattle && (
                    <div data-testid="grand-battle-hud">
                      <div className="flex items-center justify-between gap-3 mb-1.5">
                        <span
                          className="font-display text-xs font-bold tracking-wider uppercase text-[#6eb8e6]"
                          data-testid="allies-status"
                        >
                          Allies {hud.alliesRemaining} / {hud.alliesTotal}
                        </span>
                        <span className="font-display text-xs font-bold tabular-nums text-[#e6b85c]">
                          {hud.enemiesRemaining} Hostiles Left
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-[10px] font-display tabular-nums">
                        {([0, 1, 2] as const).map((zIdx) => {
                          const rem = hud.zoneRemaining[zIdx];
                          const tot = hud.zoneTotals[zIdx];
                          const cleared = tot > 0 && rem === 0;
                          return (
                            <div
                              key={zIdx}
                              data-testid={`zone-status-${zIdx + 1}`}
                              className={`px-2 py-0.5 border text-center uppercase tracking-wider ${
                                cleared
                                  ? 'bg-[#2a3322]/90 border-[#7da052]/70 text-[#9ec26f]'
                                  : 'bg-[#181a14]/90 border-[#96896b]/45 text-[#e6d9bf]'
                              }`}
                            >
                              Z{zIdx + 1}: {rem}/{tot}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {hud.objectiveType === 'destroy_all' && !hud.isGrandBattle && (
                    <div
                      className="flex items-center justify-between gap-3"
                      data-testid="hostiles-panel"
                    >
                      <span className="font-display text-xs font-bold tracking-wider uppercase text-[#f3ecdc]">
                        Eliminate All Hostiles
                      </span>
                      <span className="font-display text-xs font-bold tabular-nums text-[#e6b85c]">
                        {hud.enemiesRemaining} Left
                      </span>
                    </div>
                  )}
                </div>

                {hud.playerConcealed && (
                  <div
                    data-testid="smoke-concealed-badge"
                    className="flex items-center gap-2 px-3 py-1 bg-[#1e2629]/90 border border-[#8db4c4]/80 text-[#d7ecf5] font-display text-xs font-bold tracking-widest uppercase"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#8db4c4]" aria-hidden="true" />
                    <span>CONCEALED IN SMOKE · LOS BROKEN</span>
                  </div>
                )}

                {hud.playerHitVisible && hud.playerHitArc && (
                  <div
                    data-testid="player-hit-callout"
                    data-arc={hud.playerHitArc}
                    data-damage={hud.playerHitDamage}
                    className="px-3 py-1 bg-[#2b1410]/90 border border-[#e8673a] text-[#ff9b75] font-display text-xs font-bold tracking-widest uppercase tabular-nums"
                  >
                    {hud.playerHitIsSplash
                      ? `ARTILLERY SPLASH -${hud.playerHitDamage}`
                      : `${hud.playerHitArc.toUpperCase()} ARMOR HIT -${hud.playerHitDamage}`}
                  </div>
                )}
              </div>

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

            {/* Bottom Row: Unified Tactical Cluster (Compass/Minimap + Health + Reload + Telemetry) & Controls Hint */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              {/* Unified Bottom-Left Combat & Navigation Cluster */}
              <div
                className="flex items-stretch gap-2.5 bg-[#20221b]/88 border border-[#96896b]/60 p-2.5 text-[#f3ecdc]"
                data-testid="tactical-hud-cluster"
                aria-label="Combat Vitals and Tactical Compass"
              >
                {/* Tactical Compass & Relative Enemy Minimap */}
                <div
                  className="relative w-[144px] h-[144px] self-center shrink-0 bg-[#161812] border border-[#96896b]/45"
                  data-testid="tactical-radar"
                  aria-label="Tactical Compass and Enemy Minimap"
                >
                  <svg
                    viewBox="0 0 136 136"
                    className="w-full h-full overflow-visible"
                    aria-hidden="true"
                  >
                    <defs>
                      <clipPath id="radar-disc-clip">
                        <circle cx="68" cy="68" r="64" />
                      </clipPath>
                    </defs>
                    {/* Range Rings & Crosshairs */}
                    <circle
                      cx="68"
                      cy="68"
                      r="46"
                      fill="none"
                      stroke="#96896b"
                      strokeOpacity="0.28"
                      strokeWidth="1"
                    />
                    <circle
                      cx="68"
                      cy="68"
                      r="23"
                      fill="none"
                      stroke="#96896b"
                      strokeOpacity="0.22"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <line
                      x1="20"
                      y1="68"
                      x2="116"
                      y2="68"
                      stroke="#96896b"
                      strokeOpacity="0.16"
                      strokeWidth="1"
                    />
                    <line
                      x1="68"
                      y1="20"
                      x2="68"
                      y2="116"
                      stroke="#96896b"
                      strokeOpacity="0.16"
                      strokeWidth="1"
                    />

                    {/* Turret Sight / Aim Cone (Always Up = Turret Facing) */}
                    <polygon
                      points="68,68 47,25 89,25"
                      fill="#9ec26f"
                      fillOpacity="0.13"
                    />
                    <line
                      x1="68"
                      y1="68"
                      x2="68"
                      y2="20"
                      stroke="#9ec26f"
                      strokeOpacity="0.65"
                      strokeWidth="1.2"
                    />

                    {/* Rotating Cardinal Compass Ring (N/E/S/W) */}
                    <g ref={compassRingRef} data-testid="radar-compass-ring">
                      <line x1="68" y1="16" x2="68" y2="21" stroke="#e6b85c" strokeWidth="1.6" />
                      <text
                        x="68"
                        y="13"
                        textAnchor="middle"
                        fill="#e6b85c"
                        fontSize="9"
                        fontWeight="700"
                        fontFamily="var(--font-display)"
                      >
                        N
                      </text>
                      <text
                        x="124"
                        y="71"
                        textAnchor="middle"
                        fill="#b8ad94"
                        fontSize="8"
                        fontWeight="600"
                        fontFamily="var(--font-display)"
                      >
                        E
                      </text>
                      <text
                        x="68"
                        y="129"
                        textAnchor="middle"
                        fill="#b8ad94"
                        fontSize="8"
                        fontWeight="600"
                        fontFamily="var(--font-display)"
                      >
                        S
                      </text>
                      <text
                        x="12"
                        y="71"
                        textAnchor="middle"
                        fill="#b8ad94"
                        fontSize="8"
                        fontWeight="600"
                        fontFamily="var(--font-display)"
                      >
                        W
                      </text>
                    </g>

                    {/* Hold Position Objective Zone Footprint on Radar */}
                    <circle
                      ref={radarHoldZoneRef}
                      data-testid="radar-hold-zone"
                      cx="68"
                      cy="68"
                      r="12"
                      clipPath="url(#radar-disc-clip)"
                      fill="#e6b85c"
                      fillOpacity="0.18"
                      stroke="#e6b85c"
                      strokeWidth="1.3"
                      strokeDasharray="3 2"
                      opacity="0"
                    />

                    {/* Active Smoke Screen Cloud Footprint on Radar */}
                    <circle
                      ref={radarSmokeRef}
                      data-testid="radar-smoke-cloud"
                      cx="68"
                      cy="68"
                      r="6"
                      clipPath="url(#radar-disc-clip)"
                      fill="#cad9df"
                      fillOpacity="0.45"
                      stroke="#9cc1d0"
                      strokeWidth="1.2"
                      strokeDasharray="2.5 2"
                      opacity="0"
                    />

                    {/* Player Tank Hull Chevron (Rotates Relative to Turret) */}
                    <g ref={radarHullRef} data-testid="radar-hull-indicator">
                      <polygon
                        points="68,61 73,74 68,71 63,74"
                        fill="#8fa864"
                        stroke="#141611"
                        strokeWidth="1"
                      />
                    </g>

                    {/* Relative Enemy Tank Blips */}
                    {hud.enemies.map((enemy) => {
                      const isAlert = enemy.telegraphing || enemy.aiMode === 'engage';
                      const fill = enemy.isHvt
                        ? '#f4cf7a'
                        : enemy.telegraphing
                          ? '#ff5e36'
                          : enemy.aiMode === 'engage'
                            ? '#e87d3a'
                            : '#e6b85c';
                      return (
                        <g
                          key={enemy.id}
                          ref={(el) => {
                            radarBlipRefs.current[enemy.id] = el;
                          }}
                          data-testid={`radar-blip-${enemy.id}`}
                          data-unit-type={enemy.unitType}
                          data-blip-hvt={enemy.isHvt ? 'true' : 'false'}
                          data-blip-mode={enemy.telegraphing ? 'lock' : enemy.aiMode}
                          opacity={enemy.destroyed ? 0 : 1}
                        >
                          {enemy.isHvt && !enemy.destroyed && (
                            <circle
                              r="7.4"
                              fill="none"
                              stroke="#e6b85c"
                              strokeOpacity="0.9"
                              strokeWidth="1.2"
                              strokeDasharray="2 1.5"
                            />
                          )}
                          {isAlert && !enemy.destroyed && !enemy.isHvt && (
                            <circle
                              r="6.2"
                              fill="none"
                              stroke={fill}
                              strokeOpacity="0.65"
                              strokeWidth="1.1"
                            />
                          )}
                          {enemy.isHvt ? (
                            <polygon
                              points="0,-5.4 4.8,0 0,5.4 -4.8,0"
                              fill={fill}
                              stroke="#141611"
                              strokeWidth="1.2"
                            />
                          ) : enemy.unitType === 'artillery' ? (
                            <rect
                              x="-3.2"
                              y="-3.2"
                              width="6.4"
                              height="6.4"
                              transform="rotate(45)"
                              fill={fill}
                              stroke="#141611"
                              strokeWidth="1.1"
                            />
                          ) : (
                            <circle
                              r="3.4"
                              fill={fill}
                              stroke="#141611"
                              strokeWidth="1.1"
                            />
                          )}
                        </g>
                      );
                    })}
                    {/* Relative Allied Tank Blips */}
                    {hud.allies.map((ally) => (
                      <g
                        key={ally.id}
                        ref={(el) => {
                          radarBlipRefs.current[ally.id] = el;
                        }}
                        data-testid={`radar-ally-blip-${ally.id}`}
                        data-faction="ally"
                        opacity={ally.destroyed ? 0 : 1}
                      >
                        <rect
                          x="-2.8"
                          y="-2.8"
                          width="5.6"
                          height="5.6"
                          fill="#6eb8e6"
                          stroke="#141611"
                          strokeWidth="1"
                        />
                      </g>
                    ))}
                  </svg>
                  {hud.isGrandBattle && (
                    <span className="absolute right-1.5 bottom-1 font-display text-[9px] font-bold tracking-wider text-[#b5aa93] pointer-events-none">
                      {hud.radarRange}m
                    </span>
                  )}
                </div>

                {/* Right Stack: Health (Armor), Main Gun Reload & Driving Telemetry */}
                <div className="w-72 flex flex-col justify-between gap-2">
                  {/* Armor / Health */}
                  <div
                    className="bg-[#181a14]/90 border border-[#96896b]/35 px-3 py-2"
                    data-testid="player-armor-panel"
                    aria-label="Tank Armor Health"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 shrink-0">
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
                        <span
                          className="font-display text-[10px] font-bold tracking-widest uppercase text-[#e6b85c] bg-[#2a2c22] px-1.5 py-0.5 border border-[#96896b]/40 leading-none"
                          data-testid="hud-tank-class"
                        >
                          {hud.tankClass.toUpperCase()}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2 shrink-0 whitespace-nowrap">
                        <span
                          className="font-display text-xs font-bold tracking-wider uppercase tabular-nums text-[#f3ecdc] whitespace-nowrap"
                          data-testid="player-armor-value"
                        >
                          {hud.playerHp} / {hud.playerMaxHp}
                        </span>
                        <span
                          className="font-display text-[10px] font-bold tracking-widest uppercase whitespace-nowrap"
                          style={{ color: armorFillColor }}
                        >
                          {armorStatus}
                        </span>
                      </div>
                    </div>
                    <div className="relative w-full h-2 bg-[#11130e] overflow-hidden">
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

                  {/* Main Gun Reload */}
                  <div
                    className="bg-[#181a14]/90 border border-[#96896b]/35 px-3 py-2"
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
                    <div className="w-full h-1.5 bg-[#11130e] overflow-hidden">
                      <div
                        ref={reloadBarRef}
                        data-testid="reload-bar"
                        className="h-full origin-left"
                        style={{
                          transform: hud.reloadReady ? 'scaleX(1)' : 'scaleX(0)',
                          backgroundColor: hud.reloadReady ? '#7da052' : '#e6b85c',
                        }}
                      />
                    </div>
                  </div>

                  {/* Tactical Smoke Screen Launcher */}
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={handleDeploySmoke}
                    disabled={!hud.smokeReady}
                    data-testid="smoke-panel"
                    data-smoke-state={
                      hud.smokeActive ? 'active' : hud.smokeReady ? 'ready' : 'recharging'
                    }
                    aria-label="Deploy tactical smoke screen"
                    className={`pointer-events-auto text-left bg-[#181a14]/90 border px-3 py-1.5 transition-colors ${
                      hud.smokeActive
                        ? 'border-[#8db4c4]/80'
                        : hud.smokeReady
                          ? 'border-[#96896b]/55 hover:border-[#e6b85c]/80 hover:bg-[#23261d]/95 cursor-pointer'
                          : 'border-[#96896b]/30 opacity-90 cursor-default'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5">
                        <svg viewBox="0 0 20 14" className="w-4 h-3 shrink-0" aria-hidden="true">
                          <circle
                            cx="6.5"
                            cy="8.5"
                            r="3.8"
                            fill={hud.smokeActive ? '#9cc1d0' : hud.smokeReady ? '#8ba263' : '#b89456'}
                          />
                          <circle
                            cx="11.5"
                            cy="6.5"
                            r="4.5"
                            fill={hud.smokeActive ? '#d2e6ee' : hud.smokeReady ? '#a5bf77' : '#d2ad6c'}
                          />
                          <circle
                            cx="15"
                            cy="9"
                            r="3.2"
                            fill={hud.smokeActive ? '#9cc1d0' : hud.smokeReady ? '#8ba263' : '#b89456'}
                          />
                        </svg>
                        <span className="font-display text-[11px] font-semibold tracking-widest uppercase text-[#c7b896]">
                          Smoke [E]
                        </span>
                      </div>
                      <span
                        className={`font-display text-[11px] font-bold tracking-wider uppercase tabular-nums ${
                          hud.smokeActive
                            ? 'text-[#9cc1d0]'
                            : hud.smokeReady
                              ? 'text-[#9ec26f]'
                              : 'text-[#e6b85c]'
                        }`}
                        data-testid="smoke-status"
                      >
                        {hud.smokeActive
                          ? `ACTIVE ${hud.smokeActiveRemaining.toFixed(1)}s`
                          : hud.smokeReady
                            ? 'READY'
                            : `RECHARGING ${hud.smokeCooldownRemaining.toFixed(1)}s`}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#11130e] overflow-hidden">
                      <div
                        ref={smokeBarRef}
                        data-testid="smoke-bar"
                        className="h-full origin-left"
                        style={{
                          transform: hud.smokeReady || hud.smokeActive ? 'scaleX(1)' : 'scaleX(0)',
                          backgroundColor: hud.smokeActive
                            ? '#8db4c4'
                            : hud.smokeReady
                              ? '#7da052'
                              : '#c89b54',
                        }}
                      />
                    </div>
                  </button>

                  {/* Compact Drive & Compass Strip */}
                  <div
                    className="flex items-baseline justify-between gap-2 bg-[#181a14]/90 border border-[#96896b]/35 px-3 py-1.5"
                    aria-label="Tank Telemetry"
                  >
                    <div className="flex items-baseline gap-1">
                      <span
                        className="font-display text-base font-bold tabular-nums leading-none"
                        data-testid="hud-speed"
                      >
                        {hud.speedKmh}
                      </span>
                      <span className="font-display text-[10px] font-semibold tracking-wider uppercase text-[#c7b896]">
                        {hud.reverse ? 'REV' : 'KM/H'}
                      </span>
                    </div>

                    <div className="w-px h-3.5 bg-[#96896b]/35 self-center" aria-hidden="true" />

                    <div className="flex items-baseline gap-1">
                      <span
                        className="font-display text-sm font-semibold tabular-nums leading-none"
                        data-testid="hud-heading"
                      >
                        {String(hud.headingDeg).padStart(3, '0')}°
                      </span>
                      <span className="font-display text-[10px] font-semibold tracking-wider uppercase text-[#c7b896]">
                        HULL
                      </span>
                    </div>

                    <div className="w-px h-3.5 bg-[#96896b]/35 self-center" aria-hidden="true" />

                    <div className="flex items-baseline gap-1">
                      <span
                        className="font-display text-sm font-semibold tabular-nums leading-none text-[#e6b85c]"
                        data-testid="hud-turret"
                      >
                        {String(hud.turretHeadingDeg).padStart(3, '0')}°
                      </span>
                      <span className="font-display text-[10px] font-semibold tracking-wider uppercase text-[#c7b896]">
                        TUR
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom-Right Subtle Control Legend */}
              <p className="hidden md:block text-xs font-medium tracking-wide text-[#f3ecdc]/90 bg-[#23251e]/75 px-3 py-1.5 border border-[#96896b]/40">
                WASD Drive · Mouse Aim · LMB Fire · RMB / V Sight · E / Space Smoke · R Reset · P Pause
              </p>
            </div>
          </div>
        </>
      )}

      {/* Pause Modal */}
      {displayedPhase === 'paused' && (
        <div
          className="fixed inset-0 z-20 pointer-events-auto flex items-center justify-center bg-[#181914]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
          data-testid="pause-menu"
        >
          <div className="w-full max-w-sm bg-[#262820] border border-[#96896b]/60 p-6 text-[#f3ecdc] shadow-xl">
            <span className="font-display text-[11px] font-bold tracking-widest uppercase text-[#e6b85c]">
              {hud.missionCode} · {hud.missionName}
            </span>
            <h2
              id="pause-title"
              className="font-display text-2xl font-bold tracking-wider uppercase mt-0.5 mb-2"
            >
              Paused
            </h2>
            <p className="text-sm text-[#c7b896] mb-4">
              Armor {hud.playerHp}/{hud.playerMaxHp} · Hostiles {hud.enemiesRemaining}/{hud.enemiesTotal} · Heading {String(hud.headingDeg).padStart(3, '0')}°
            </p>

            {/* Settings Panel */}
            <div
              className="border-y border-[#96896b]/30 py-3.5 mb-5"
              data-testid="pause-settings-panel"
            >
              <div className="font-display text-[11px] font-bold tracking-widest uppercase text-[#e6b85c] mb-3">
                Settings
              </div>
              <div className="flex flex-col gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="flex items-center justify-between text-xs font-medium text-[#e6dcc4]">
                    <span>Volume</span>
                    <span
                      className="font-display font-bold tabular-nums text-[#f3ecdc]"
                      data-testid="settings-volume-value"
                    >
                      {Math.round(gameSettings.volume * 100)}%
                    </span>
                  </span>
                  <input
                    type="range"
                    data-testid="settings-volume-slider"
                    min={SETTINGS_LIMITS.minVolume}
                    max={SETTINGS_LIMITS.maxVolume}
                    step={0.01}
                    value={gameSettings.volume}
                    onChange={handleVolumeChange}
                    aria-label="Volume"
                    className="w-full h-1.5 accent-[#7da052] bg-[#161812] cursor-pointer"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="flex items-center justify-between text-xs font-medium text-[#e6dcc4]">
                    <span>Mouse Sensitivity</span>
                    <span
                      className="font-display font-bold tabular-nums text-[#f3ecdc]"
                      data-testid="settings-sensitivity-value"
                    >
                      {gameSettings.mouseSensitivity.toFixed(2)}x
                    </span>
                  </span>
                  <input
                    type="range"
                    data-testid="settings-sensitivity-slider"
                    min={SETTINGS_LIMITS.minSensitivity}
                    max={SETTINGS_LIMITS.maxSensitivity}
                    step={0.05}
                    value={gameSettings.mouseSensitivity}
                    onChange={handleSensitivityChange}
                    aria-label="Mouse sensitivity"
                    className="w-full h-1.5 accent-[#7da052] bg-[#161812] cursor-pointer"
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                data-testid="pause-resume-btn"
                onClick={handleResume}
                className="w-full py-2.5 px-4 bg-[#53603c] hover:bg-[#627147] text-[#f6f1e4] font-display font-semibold text-sm tracking-wider uppercase border border-[#2c331f] cursor-pointer transition-colors"
              >
                Resume
              </button>
              <button
                type="button"
                data-testid="pause-restart-btn"
                onClick={handleReset}
                className="w-full py-2.5 px-4 bg-[#34372c] hover:bg-[#414537] text-[#f3ecdc] font-display font-semibold text-sm tracking-wider uppercase border border-[#96896b]/40 cursor-pointer transition-colors"
              >
                Restart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mission Results Modal (Victory / Defeat) */}
      {displayedPhase === 'gameover' && (
        <div
          className="fixed inset-0 z-20 pointer-events-auto flex items-center justify-center bg-[#181914]/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gameover-title"
          data-testid="gameover-modal"
          data-outcome={hud.gameOutcome ?? ''}
          data-mission-id={hud.missionId}
        >
          <div className="w-full max-w-md bg-[#262820] border border-[#96896b]/70 p-6 text-[#f3ecdc] shadow-xl">
            <span
              className={`font-display text-xs font-bold tracking-widest uppercase ${
                hud.gameOutcome === 'victory' ? 'text-[#9ec26f]' : 'text-[#e8673a]'
              }`}
            >
              {hud.gameOutcome === 'victory'
                ? `${hud.missionCode} · ${hud.missionName}`
                : `${hud.missionCode} · Armor Breached`}
            </span>
            <h2
              id="gameover-title"
              className="font-display text-3xl font-bold tracking-wider uppercase mt-1 mb-2"
            >
              {hud.gameOutcome === 'victory'
                ? hud.isGrandBattle
                  ? 'Battlefield Secured'
                  : nextMission
                    ? 'Mission Complete'
                    : 'Campaign Complete'
                : 'Mission Failed'}
            </h2>
            <p className="text-sm text-[#c7b896] mb-5">
              {hud.gameOutcome === 'victory'
                ? hud.isGrandBattle
                  ? `All ${hud.enemiesTotal} hostiles eliminated across all three zones with ${hud.alliesRemaining}/${hud.alliesTotal} allies standing.`
                  : nextMission
                    ? `Objective achieved. ${nextMission.code} (${nextMission.name}) is now unlocked.`
                    : 'All four operations secured across the theater. Campaign complete.'
                : hud.isGrandBattle
                  ? 'Your tank hull was breached during the assault. Retry or return to the menu.'
                  : 'Your tank hull was breached. Retry this mission — your campaign unlocks are preserved.'}
            </p>

            <div className="grid grid-cols-3 gap-2 mb-6">
              <div className="bg-[#1b1d17] border border-[#96896b]/35 px-3 py-2.5">
                <div className="font-display text-[10px] tracking-widest uppercase text-[#c7b896]">
                  Hostiles KO
                </div>
                <div className="font-display text-lg font-bold tabular-nums text-[#f3ecdc]">
                  {enemiesDestroyed} / {hud.enemiesTotal}
                </div>
              </div>
              <div className="bg-[#1b1d17] border border-[#96896b]/35 px-3 py-2.5">
                <div className="font-display text-[10px] tracking-widest uppercase text-[#c7b896]">
                  Armor Left
                </div>
                <div className="font-display text-lg font-bold tabular-nums text-[#f3ecdc]">
                  {hud.playerHp} / {hud.playerMaxHp}
                </div>
              </div>
              <div className="bg-[#1b1d17] border border-[#96896b]/35 px-3 py-2.5">
                <div className="font-display text-[10px] tracking-widest uppercase text-[#c7b896]">
                  Time
                </div>
                <div className="font-display text-lg font-bold tabular-nums text-[#f3ecdc]">
                  {formatMissionTime(hud.elapsedSec)}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {hud.gameOutcome === 'victory' ? (
                <>
                  {!hud.isGrandBattle && nextMission ? (
                    <button
                      type="button"
                      data-start="true"
                      data-testid="next-mission-btn"
                      onClick={handleNextMission}
                      className="w-full py-2.5 px-4 bg-[#53603c] hover:bg-[#627147] text-[#f6f1e4] font-display font-semibold text-sm tracking-wider uppercase border border-[#2c331f] cursor-pointer transition-colors"
                    >
                      Next Mission · {nextMission.code}
                    </button>
                  ) : hud.isGrandBattle ? (
                    <button
                      type="button"
                      data-start="true"
                      data-testid="restart-btn"
                      onClick={handleReset}
                      className="w-full py-2.5 px-4 bg-[#53603c] hover:bg-[#627147] text-[#f6f1e4] font-display font-semibold text-sm tracking-wider uppercase border border-[#2c331f] cursor-pointer transition-colors"
                    >
                      Play Again
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-start="true"
                      data-testid="next-mission-btn"
                      onClick={handleNextMission}
                      className="w-full py-2.5 px-4 bg-[#53603c] hover:bg-[#627147] text-[#f6f1e4] font-display font-semibold text-sm tracking-wider uppercase border border-[#2c331f] cursor-pointer transition-colors"
                    >
                      Replay Campaign
                    </button>
                  )}
                  {!hud.isGrandBattle && (
                    <button
                      type="button"
                      data-testid="restart-btn"
                      onClick={handleReset}
                      className="w-full py-2.5 px-4 bg-[#34372c] hover:bg-[#414537] text-[#f3ecdc] font-display font-semibold text-sm tracking-wider uppercase border border-[#96896b]/40 cursor-pointer transition-colors"
                    >
                      Replay Mission
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  data-start="true"
                  data-testid="retry-mission-btn"
                  onClick={handleReset}
                  className="w-full py-2.5 px-4 bg-[#53603c] hover:bg-[#627147] text-[#f6f1e4] font-display font-semibold text-sm tracking-wider uppercase border border-[#2c331f] cursor-pointer transition-colors"
                >
                  Retry Mission
                </button>
              )}
              <button
                type="button"
                onClick={handleReturnTitle}
                className="w-full py-2.5 px-4 bg-transparent hover:bg-[#34372c] text-[#c7b896] font-display font-semibold text-sm tracking-wider uppercase border border-[#96896b]/30 cursor-pointer transition-colors"
              >
                Campaign Menu
              </button>
            </div>
          </div>
        </div>
      )}

      </div>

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
