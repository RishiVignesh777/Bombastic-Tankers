import { CraterSpec, RidgeSpec, CRATERS, RIDGELINES } from './terrain';

export type MissionId = 1 | 2 | 3 | 4 | 5;

export type MissionObjectiveType = 'destroy_all' | 'hold_position' | 'eliminate_hvt';

export type MissionEnemyUnitType = 'tank' | 'artillery';

export interface MissionEnemySpawn {
  id: string;
  label: string;
  unitType: MissionEnemyUnitType;
  x: number;
  z: number;
  yaw: number;
  waypoints: readonly { x: number; z: number }[];
  initialReload: number;
  maxHp?: number;
  shellDamage?: number;
  isHvt?: boolean;
  detectionRange?: number;
  reloadDuration?: number;
  zone?: 1 | 2 | 3;
}

export interface MissionAllySpawn {
  id: string;
  label: string;
  x: number;
  z: number;
  yaw: number;
  followOffsetX: number;
  followOffsetZ: number;
  maxHp?: number;
  shellDamage?: number;
  detectionRange?: number;
  reloadDuration?: number;
  initialReload?: number;
}

export interface MissionBunkerSpec {
  x: number;
  z: number;
  yaw: number;
  colliderR: number;
}

export interface MissionWallSpec {
  x: number;
  z: number;
  yaw: number;
  length: number;
}

export interface MissionHoldZone {
  x: number;
  z: number;
  radius: number;
  durationSec: number;
  label: string;
}

export interface MissionPalette {
  horizonHex: string;
  fogDensity: number;
  skyMid: string;
  skyZenith: string;
  sandHex: string;
  scrubHex: string;
  craterHex: string;
  ridgeHex: string;
  cliffHex: string;
  concreteHex: string;
  rockPalette: readonly string[];
  sunColor: string;
  sunIntensity: number;
}

export interface MissionSpec {
  id: MissionId;
  code: string;
  name: string;
  sectorName: string;
  objectiveType: MissionObjectiveType;
  objectiveLabel: string;
  objectiveLine: string;
  briefingDetail: string;
  playerSpawn: { x: number; z: number; yaw: number };
  craters: readonly CraterSpec[];
  ridgelines: readonly RidgeSpec[];
  bunkers: readonly MissionBunkerSpec[];
  walls: readonly MissionWallSpec[];
  rockSeed: number;
  rockCount: number;
  scrubCount: number;
  palette: MissionPalette;
  enemies: readonly MissionEnemySpawn[];
  allies?: readonly MissionAllySpawn[];
  holdZone?: MissionHoldZone;
  hvtEnemyId?: string;
  isGrandBattle?: boolean;
  playableRadius?: number;
  terrainSize?: number;
  terrainSegments?: number;
  radarRange?: number;
}

export interface CampaignProgress {
  highestUnlocked: MissionId;
  completedIds: MissionId[];
}

export interface MissionObjectiveState {
  objectiveType: MissionObjectiveType;
  holdElapsedSec: number;
  holdTargetSec: number;
  playerInZone: boolean;
  hvtDestroyed: boolean;
  hvtLabel: string;
  hvtHp: number;
  hvtMaxHp: number;
  enemiesRemaining: number;
  enemiesTotal: number;
  completed: boolean;
}

export const CAMPAIGN_STORAGE_KEY = 'desert_armor_campaign_v1';

export const CAMPAIGN_MISSIONS: readonly MissionSpec[] = [
  {
    id: 1,
    code: 'OP-01',
    name: 'Red Dune Sweep',
    sectorName: 'Central Basin',
    objectiveType: 'destroy_all',
    objectiveLabel: 'Eliminate All Hostiles',
    objectiveLine: 'Clear all enemy armor and the rear howitzer holding the basin.',
    briefingDetail: 'Three patrol tanks and one distant artillery gun hold the dunes. Use bunker cover and smoke to flank exposed side and rear armor.',
    playerSpawn: { x: 0, z: 0, yaw: 0 },
    craters: CRATERS,
    ridgelines: RIDGELINES,
    bunkers: [
      { x: -21, z: -38, yaw: 0.42, colliderR: 4.5 },
      { x: 32, z: -26, yaw: -0.68, colliderR: 4.5 },
      { x: -16, z: 38, yaw: 2.75, colliderR: 4.5 },
    ],
    walls: [
      { x: 11, z: -27, yaw: -0.25, length: 9.0 },
      { x: -34, z: -6, yaw: 1.15, length: 10.0 },
      { x: 26, z: 22, yaw: 0.65, length: 8.5 },
    ],
    rockSeed: 1337,
    rockCount: 120,
    scrubCount: 175,
    palette: {
      horizonHex: '#d7c7a9',
      fogDensity: 0.0054,
      skyMid: '#b6c8d2',
      skyZenith: '#7fa0bd',
      sandHex: '#c6a777',
      scrubHex: '#8c8858',
      craterHex: '#6f6350',
      ridgeHex: '#8f8470',
      cliffHex: '#776e5c',
      concreteHex: '#888376',
      rockPalette: ['#8c7a62', '#736b5c', '#9d8a6b', '#646158'],
      sunColor: '#fff0d4',
      sunIntensity: 2.25,
    },
    enemies: [
      {
        id: 'enemy-1',
        label: 'Vanguard-1',
        unitType: 'tank',
        x: -6,
        z: -38,
        yaw: Math.PI,
        waypoints: [
          { x: -6, z: -38 },
          { x: 6, z: -42 },
        ],
        initialReload: 2.4,
      },
      {
        id: 'enemy-2',
        label: 'Jackal-2',
        unitType: 'tank',
        x: 34,
        z: -24,
        yaw: 1.15,
        waypoints: [
          { x: 34, z: -24 },
          { x: 44, z: -12 },
        ],
        initialReload: 3.1,
      },
      {
        id: 'enemy-3',
        label: 'Dune-3',
        unitType: 'tank',
        x: -36,
        z: -26,
        yaw: -1.1,
        waypoints: [
          { x: -36, z: -26 },
          { x: -48, z: -12 },
        ],
        initialReload: 2.7,
      },
      {
        id: 'enemy-4',
        label: 'Howitzer-4',
        unitType: 'artillery',
        x: -22,
        z: -72,
        yaw: -0.25,
        waypoints: [
          { x: -22, z: -72 },
          { x: -18, z: -73 },
        ],
        initialReload: 4.2,
      },
    ],
  },
  {
    id: 2,
    code: 'OP-02',
    name: 'Hold Blackrock',
    sectorName: 'Relay Pass',
    objectiveType: 'hold_position',
    objectiveLabel: 'Hold Relay Zone',
    objectiveLine: 'Stay inside the Blackrock relay ring for 30 seconds to lock the sector.',
    briefingDetail: 'Capture the marked relay zone ahead of you and hold against flanking patrols and indirect mortar fire. Pop smoke inside the ring to break enemy locks.',
    playerSpawn: { x: 0, z: 16, yaw: 0 },
    holdZone: {
      x: 0,
      z: -22,
      radius: 13.5,
      durationSec: 30,
      label: 'Relay Zone Alpha',
    },
    craters: [
      { x: -28, z: -18, radius: 7.5, depth: 1.7, rimHeight: 0.48 },
      { x: 30, z: -16, radius: 7.8, depth: 1.8, rimHeight: 0.5 },
      { x: 2, z: -56, radius: 9.2, depth: 1.9, rimHeight: 0.55 },
      { x: -24, z: 36, radius: 7.0, depth: 1.5, rimHeight: 0.45 },
    ],
    ridgelines: [
      { x1: -62, z1: -50, x2: -32, z2: 24, width: 14, height: 6.2 },
      { x1: 32, z1: -50, x2: 64, z2: 20, width: 14, height: 6.0 },
      { x1: -26, z1: -78, x2: 28, z2: -78, width: 15, height: 4.8 },
    ],
    bunkers: [
      { x: -16, z: -26, yaw: 1.15, colliderR: 4.5 },
      { x: 16, z: -18, yaw: -1.15, colliderR: 4.5 },
    ],
    walls: [
      { x: 0, z: -38, yaw: 0.0, length: 11.0 },
      { x: -11, z: -4, yaw: 0.55, length: 7.5 },
      { x: 12, z: -3, yaw: -0.55, length: 7.5 },
    ],
    rockSeed: 2841,
    rockCount: 135,
    scrubCount: 150,
    palette: {
      horizonHex: '#cfc3b0',
      fogDensity: 0.0058,
      skyMid: '#b0bfca',
      skyZenith: '#6d8ca8',
      sandHex: '#b89f7c',
      scrubHex: '#737952',
      craterHex: '#5c5448',
      ridgeHex: '#6c6a64',
      cliffHex: '#595854',
      concreteHex: '#7e7d75',
      rockPalette: ['#686660', '#58554f', '#827c71', '#4d4c47'],
      sunColor: '#ffeccf',
      sunIntensity: 2.15,
    },
    enemies: [
      {
        id: 'enemy-1',
        label: 'Prowler-1',
        unitType: 'tank',
        x: -24,
        z: -48,
        yaw: 2.6,
        waypoints: [
          { x: -24, z: -48 },
          { x: -8, z: -46 },
        ],
        initialReload: 2.6,
      },
      {
        id: 'enemy-2',
        label: 'Prowler-2',
        unitType: 'tank',
        x: 24,
        z: -48,
        yaw: -2.6,
        waypoints: [
          { x: 24, z: -48 },
          { x: 8, z: -46 },
        ],
        initialReload: 2.9,
      },
      {
        id: 'enemy-3',
        label: 'Outrider-3',
        unitType: 'tank',
        x: -28,
        z: 14,
        yaw: -1.45,
        waypoints: [
          { x: -28, z: 14 },
          { x: -20, z: -6 },
        ],
        initialReload: 3.3,
      },
      {
        id: 'enemy-4',
        label: 'Outrider-4',
        unitType: 'tank',
        x: 28,
        z: 16,
        yaw: 1.45,
        waypoints: [
          { x: 28, z: 16 },
          { x: 20, z: -4 },
        ],
        initialReload: 3.6,
      },
      {
        id: 'enemy-5',
        label: 'Howitzer-5',
        unitType: 'artillery',
        x: 0,
        z: -74,
        yaw: Math.PI,
        waypoints: [
          { x: -3, z: -74 },
          { x: 3, z: -74 },
        ],
        initialReload: 4.0,
      },
    ],
  },
  {
    id: 3,
    code: 'OP-03',
    name: 'Iron Spear',
    sectorName: 'Command Corridor',
    objectiveType: 'eliminate_hvt',
    objectiveLabel: 'Destroy HVT',
    objectiveLine: 'Break through the escort line and destroy Command Tank Ironclad-1.',
    briefingDetail: 'High-value Command Tank Ironclad-1 carries reinforced plating and a gold pennant beacon. Destroying the target ends the operation immediately.',
    playerSpawn: { x: 0, z: 26, yaw: 0 },
    hvtEnemyId: 'enemy-hvt',
    craters: [
      { x: 10, z: -8, radius: 7.4, depth: 1.65, rimHeight: 0.46 },
      { x: -16, z: -28, radius: 8.4, depth: 1.85, rimHeight: 0.52 },
      { x: 28, z: -44, radius: 8.0, depth: 1.75, rimHeight: 0.48 },
      { x: -34, z: 8, radius: 7.2, depth: 1.5, rimHeight: 0.42 },
    ],
    ridgelines: [
      { x1: -56, z1: -66, x2: -18, z2: -32, width: 14, height: 5.5 },
      { x1: 22, z1: -66, x2: 58, z2: -24, width: 14, height: 5.4 },
      { x1: -28, z1: -84, x2: 32, z2: -84, width: 16, height: 6.0 },
    ],
    bunkers: [
      { x: -24, z: -12, yaw: 0.72, colliderR: 4.5 },
      { x: 24, z: -18, yaw: -0.78, colliderR: 4.5 },
      { x: 0, z: -48, yaw: 0.0, colliderR: 4.5 },
    ],
    walls: [
      { x: -12, z: 4, yaw: 0.25, length: 9.0 },
      { x: 14, z: -2, yaw: -0.35, length: 9.5 },
      { x: -20, z: -56, yaw: 0.4, length: 8.5 },
      { x: 20, z: -56, yaw: -0.4, length: 8.5 },
    ],
    rockSeed: 5193,
    rockCount: 140,
    scrubCount: 165,
    palette: {
      horizonHex: '#dfc19c',
      fogDensity: 0.0052,
      skyMid: '#c4b8ab',
      skyZenith: '#8398b0',
      sandHex: '#c89b68',
      scrubHex: '#8d7d4d',
      craterHex: '#6c5844',
      ridgeHex: '#946e52',
      cliffHex: '#7d5b44',
      concreteHex: '#8a8072',
      rockPalette: ['#916d52', '#7d5e48', '#a68262', '#645448'],
      sunColor: '#ffe4bc',
      sunIntensity: 2.35,
    },
    enemies: [
      {
        id: 'enemy-hvt',
        label: 'Ironclad-1 [HVT]',
        unitType: 'tank',
        isHvt: true,
        maxHp: 180,
        shellDamage: 48,
        x: 0,
        z: -62,
        yaw: Math.PI,
        waypoints: [
          { x: -14, z: -64 },
          { x: 14, z: -64 },
        ],
        initialReload: 2.8,
      },
      {
        id: 'enemy-2',
        label: 'Escort-2',
        unitType: 'tank',
        x: -14,
        z: -24,
        yaw: Math.PI,
        waypoints: [
          { x: -14, z: -24 },
          { x: -4, z: -30 },
        ],
        initialReload: 2.3,
      },
      {
        id: 'enemy-3',
        label: 'Escort-3',
        unitType: 'tank',
        x: 16,
        z: -26,
        yaw: Math.PI,
        waypoints: [
          { x: 16, z: -26 },
          { x: 6, z: -34 },
        ],
        initialReload: 2.7,
      },
      {
        id: 'enemy-4',
        label: 'Flanker-4',
        unitType: 'tank',
        x: 34,
        z: -42,
        yaw: 1.9,
        waypoints: [
          { x: 34, z: -42 },
          { x: 26, z: -20 },
        ],
        initialReload: 3.1,
      },
      {
        id: 'enemy-5',
        label: 'Howitzer-5',
        unitType: 'artillery',
        x: -32,
        z: -70,
        yaw: -0.35,
        waypoints: [
          { x: -32, z: -70 },
          { x: -28, z: -72 },
        ],
        initialReload: 4.1,
      },
    ],
  },
  {
    id: 4,
    code: 'OP-04',
    name: 'Scorpion Citadel',
    sectorName: 'Outer Bastion',
    objectiveType: 'destroy_all',
    objectiveLabel: 'Neutralize Garrison',
    objectiveLine: 'Eliminate all four armored defenders and both howitzer batteries.',
    briefingDetail: 'Final assault on the outer fortress. Twin howitzers cover overlapping kill zones—stay mobile, chain bunker cover, and use smoke to close distance.',
    playerSpawn: { x: 0, z: 32, yaw: 0 },
    craters: [
      { x: 0, z: -8, radius: 9.4, depth: 2.1, rimHeight: 0.56 },
      { x: -30, z: -32, radius: 8.6, depth: 1.95, rimHeight: 0.52 },
      { x: 30, z: -34, radius: 8.8, depth: 1.95, rimHeight: 0.52 },
      { x: -12, z: -58, radius: 8.0, depth: 1.8, rimHeight: 0.5 },
      { x: 20, z: 12, radius: 7.4, depth: 1.65, rimHeight: 0.45 },
    ],
    ridgelines: [
      { x1: -68, z1: -60, x2: -40, z2: 24, width: 16, height: 6.4 },
      { x1: 42, z1: -62, x2: 70, z2: 22, width: 16, height: 6.2 },
      { x1: -44, z1: -84, x2: 44, z2: -84, width: 18, height: 6.8 },
    ],
    bunkers: [
      { x: -24, z: -20, yaw: 0.55, colliderR: 4.5 },
      { x: 24, z: -20, yaw: -0.55, colliderR: 4.5 },
      { x: 0, z: -42, yaw: 0.0, colliderR: 4.5 },
      { x: -38, z: -54, yaw: 0.9, colliderR: 4.5 },
    ],
    walls: [
      { x: -11, z: 6, yaw: -0.25, length: 8.5 },
      { x: 11, z: 6, yaw: 0.25, length: 8.5 },
      { x: -22, z: -38, yaw: 0.7, length: 9.0 },
      { x: 22, z: -38, yaw: -0.7, length: 9.0 },
    ],
    rockSeed: 8821,
    rockCount: 150,
    scrubCount: 140,
    palette: {
      horizonHex: '#cbb89f',
      fogDensity: 0.006,
      skyMid: '#9fabb8',
      skyZenith: '#596f8a',
      sandHex: '#ab8f6e',
      scrubHex: '#6c6a4a',
      craterHex: '#4f463c',
      ridgeHex: '#695f55',
      cliffHex: '#524b44',
      concreteHex: '#736f67',
      rockPalette: ['#695f55', '#544e47', '#827566', '#46423d'],
      sunColor: '#ffdfb0',
      sunIntensity: 2.05,
    },
    enemies: [
      {
        id: 'enemy-1',
        label: 'Citadel-1',
        unitType: 'tank',
        x: -14,
        z: -24,
        yaw: Math.PI,
        waypoints: [
          { x: -14, z: -24 },
          { x: -4, z: -30 },
        ],
        initialReload: 2.4,
      },
      {
        id: 'enemy-2',
        label: 'Citadel-2',
        unitType: 'tank',
        x: 16,
        z: -24,
        yaw: Math.PI,
        waypoints: [
          { x: 16, z: -24 },
          { x: 6, z: -32 },
        ],
        initialReload: 2.7,
      },
      {
        id: 'enemy-3',
        label: 'Warden-3',
        unitType: 'tank',
        x: -32,
        z: -42,
        yaw: -0.8,
        waypoints: [
          { x: -32, z: -42 },
          { x: -18, z: -50 },
        ],
        initialReload: 3.1,
      },
      {
        id: 'enemy-4',
        label: 'Warden-4',
        unitType: 'tank',
        x: 34,
        z: -42,
        yaw: 0.8,
        waypoints: [
          { x: 34, z: -42 },
          { x: 18, z: -50 },
        ],
        initialReload: 3.4,
      },
      {
        id: 'enemy-5',
        label: 'Howitzer-5',
        unitType: 'artillery',
        x: -26,
        z: -74,
        yaw: -0.25,
        waypoints: [
          { x: -26, z: -74 },
          { x: -22, z: -75 },
        ],
        initialReload: 3.9,
      },
      {
        id: 'enemy-6',
        label: 'Howitzer-6',
        unitType: 'artillery',
        x: 26,
        z: -74,
        yaw: 0.25,
        waypoints: [
          { x: 26, z: -74 },
          { x: 22, z: -75 },
        ],
        initialReload: 5.1,
      },
    ],
  },
];

export const GRAND_BATTLE_MISSION: MissionSpec = {
  id: 5,
  code: 'GB-01',
  name: 'Grand Assault',
  sectorName: 'Great Basin',
  objectiveType: 'destroy_all',
  objectiveLabel: 'Large-Scale Battle',
  objectiveLine: 'Advance with your 3 allied tanks and clear 14 hostiles across three defensive zones.',
  briefingDetail:
    'An expanded 390m theater held by three spaced defensive waves: Southern Outpost (4 tanks), Central Trench (4 tanks + artillery), and Northern Citadel (4 defenders incl. command tank + artillery). Detection and reload pacing are tuned for sustained armored pushes.',
  isGrandBattle: true,
  playableRadius: 195,
  terrainSize: 540,
  terrainSegments: 164,
  radarRange: 130,
  playerSpawn: { x: 0, z: 142, yaw: 0 },
  craters: [
    { x: -18, z: 108, radius: 8.5, depth: 1.7, rimHeight: 0.48 },
    { x: 32, z: 96, radius: 9.2, depth: 1.9, rimHeight: 0.52 },
    { x: -46, z: 46, radius: 10.0, depth: 2.0, rimHeight: 0.55 },
    { x: 22, z: 32, radius: 11.2, depth: 2.1, rimHeight: 0.58 },
    { x: -12, z: 4, radius: 9.5, depth: 1.85, rimHeight: 0.5 },
    { x: 54, z: -22, radius: 10.5, depth: 2.0, rimHeight: 0.55 },
    { x: -62, z: -56, radius: 9.0, depth: 1.8, rimHeight: 0.5 },
    { x: 8, z: -68, radius: 12.0, depth: 2.25, rimHeight: 0.62 },
    { x: -24, z: -98, radius: 8.6, depth: 1.75, rimHeight: 0.48 },
    { x: 26, z: -122, radius: 9.8, depth: 1.95, rimHeight: 0.54 },
  ],
  ridgelines: [
    // Flank ridges separating Zone 1 Outpost
    { x1: -96, z1: 92, x2: -48, z2: 72, width: 17, height: 5.2 },
    { x1: 54, z1: 88, x2: 108, z2: 64, width: 17, height: 5.0 },
    // Ridge shield between Zone 1 and Zone 2
    { x1: -78, z1: 24, x2: -24, z2: 18, width: 16, height: 4.8 },
    { x1: 30, z1: 22, x2: 90, z2: 12, width: 16, height: 4.9 },
    // Central Trench flanking rises
    { x1: -116, z1: -32, x2: -68, z2: -6, width: 18, height: 5.6 },
    { x1: 68, z1: -36, x2: 118, z2: -8, width: 18, height: 5.5 },
    // Citadel northern approach shoulders
    { x1: -96, z1: -86, x2: -38, z2: -76, width: 17, height: 5.4 },
    { x1: 42, z1: -78, x2: 102, z2: -94, width: 17, height: 5.6 },
  ],
  bunkers: [
    // Zone 1
    { x: -42, z: 86, yaw: 0.3, colliderR: 4.5 },
    { x: 40, z: 88, yaw: -0.35, colliderR: 4.5 },
    { x: 2, z: 68, yaw: 0.05, colliderR: 4.5 },
    // Zone 2
    { x: -52, z: -2, yaw: 0.45, colliderR: 4.5 },
    { x: 48, z: -4, yaw: -0.45, colliderR: 4.5 },
    { x: -6, z: -36, yaw: 0.1, colliderR: 4.5 },
    // Zone 3
    { x: -48, z: -102, yaw: 0.28, colliderR: 4.5 },
    { x: 48, z: -102, yaw: -0.28, colliderR: 4.5 },
    { x: 0, z: -138, yaw: 0, colliderR: 4.5 },
  ],
  walls: [
    // Spawn & Zone 1 approach cover
    { x: -20, z: 118, yaw: 0.15, length: 9.0 },
    { x: 22, z: 116, yaw: -0.18, length: 9.0 },
    { x: -16, z: 78, yaw: -0.22, length: 9.5 },
    { x: 18, z: 76, yaw: 0.22, length: 9.5 },
    // Zone 2 Central Trench cover
    { x: -26, z: -14, yaw: 0.18, length: 10.5 },
    { x: 26, z: -16, yaw: -0.18, length: 10.5 },
    { x: 0, z: 6, yaw: 0.0, length: 11.0 },
    // Zone 3 Citadel breastworks
    { x: -24, z: -96, yaw: -0.15, length: 10.0 },
    { x: 24, z: -96, yaw: 0.15, length: 10.0 },
    { x: -22, z: -124, yaw: 0.25, length: 9.0 },
    { x: 22, z: -124, yaw: -0.25, length: 9.0 },
  ],
  rockSeed: 9042,
  rockCount: 220,
  scrubCount: 320,
  palette: {
    horizonHex: '#d9c6a3',
    fogDensity: 0.0028,
    skyMid: '#adc2ce',
    skyZenith: '#7194b4',
    sandHex: '#c4a26e',
    scrubHex: '#7f7d4f',
    craterHex: '#635643',
    ridgeHex: '#8a7e68',
    cliffHex: '#6c6352',
    concreteHex: '#858074',
    rockPalette: ['#8b785f', '#72695b', '#9d8868', '#605b51'],
    sunColor: '#ffefd0',
    sunIntensity: 2.35,
  },
  allies: [
    {
      id: 'ally-1',
      label: 'Sabre-1',
      x: -16,
      z: 138,
      yaw: 0,
      followOffsetX: -17,
      followOffsetZ: 2,
      maxHp: 115,
      shellDamage: 30,
      detectionRange: 54,
      reloadDuration: 5.4,
      initialReload: 1.8,
    },
    {
      id: 'ally-2',
      label: 'Sabre-2',
      x: 16,
      z: 138,
      yaw: 0,
      followOffsetX: 17,
      followOffsetZ: 2,
      maxHp: 115,
      shellDamage: 30,
      detectionRange: 54,
      reloadDuration: 5.4,
      initialReload: 2.3,
    },
    {
      id: 'ally-3',
      label: 'Sabre-3',
      x: 0,
      z: 158,
      yaw: 0,
      followOffsetX: 0,
      followOffsetZ: 18,
      maxHp: 125,
      shellDamage: 32,
      detectionRange: 58,
      reloadDuration: 5.8,
      initialReload: 2.8,
    },
  ],
  enemies: [
    // Zone 1: Southern Outpost (4 tanks)
    {
      id: 'gb-z1-1',
      label: 'Outpost-1',
      unitType: 'tank',
      zone: 1,
      x: -28,
      z: 82,
      yaw: Math.PI,
      waypoints: [
        { x: -28, z: 82 },
        { x: -16, z: 74 },
      ],
      initialReload: 2.6,
      maxHp: 90,
      shellDamage: 32,
      detectionRange: 34,
      reloadDuration: 6.0,
    },
    {
      id: 'gb-z1-2',
      label: 'Outpost-2',
      unitType: 'tank',
      zone: 1,
      x: 26,
      z: 82,
      yaw: Math.PI,
      waypoints: [
        { x: 26, z: 82 },
        { x: 14, z: 74 },
      ],
      initialReload: 3.2,
      maxHp: 90,
      shellDamage: 32,
      detectionRange: 34,
      reloadDuration: 6.0,
    },
    {
      id: 'gb-z1-3',
      label: 'Outpost-3',
      unitType: 'tank',
      zone: 1,
      x: -6,
      z: 60,
      yaw: Math.PI,
      waypoints: [
        { x: -6, z: 60 },
        { x: 8, z: 64 },
      ],
      initialReload: 3.8,
      maxHp: 95,
      shellDamage: 32,
      detectionRange: 35,
      reloadDuration: 6.1,
    },
    {
      id: 'gb-z1-4',
      label: 'Outpost-4',
      unitType: 'tank',
      zone: 1,
      x: 48,
      z: 62,
      yaw: Math.PI + 0.3,
      waypoints: [
        { x: 48, z: 62 },
        { x: 34, z: 54 },
      ],
      initialReload: 4.1,
      maxHp: 90,
      shellDamage: 32,
      detectionRange: 34,
      reloadDuration: 6.2,
    },

    // Zone 2: Central Trench (4 tanks + 1 artillery = 5 units)
    {
      id: 'gb-z2-1',
      label: 'Trench-1',
      unitType: 'tank',
      zone: 2,
      x: -40,
      z: -10,
      yaw: Math.PI,
      waypoints: [
        { x: -40, z: -10 },
        { x: -24, z: -18 },
      ],
      initialReload: 3.1,
      maxHp: 100,
      shellDamage: 34,
      detectionRange: 35,
      reloadDuration: 6.0,
    },
    {
      id: 'gb-z2-2',
      label: 'Trench-2',
      unitType: 'tank',
      zone: 2,
      x: 40,
      z: -12,
      yaw: Math.PI,
      waypoints: [
        { x: 40, z: -12 },
        { x: 24, z: -20 },
      ],
      initialReload: 3.6,
      maxHp: 100,
      shellDamage: 34,
      detectionRange: 35,
      reloadDuration: 6.0,
    },
    {
      id: 'gb-z2-3',
      label: 'Trench-3',
      unitType: 'tank',
      zone: 2,
      x: -8,
      z: -28,
      yaw: Math.PI,
      waypoints: [
        { x: -8, z: -28 },
        { x: 10, z: -32 },
      ],
      initialReload: 4.0,
      maxHp: 100,
      shellDamage: 34,
      detectionRange: 35,
      reloadDuration: 6.2,
    },
    {
      id: 'gb-z2-4',
      label: 'Trench-4',
      unitType: 'tank',
      zone: 2,
      x: 16,
      z: -4,
      yaw: Math.PI,
      waypoints: [
        { x: 16, z: -4 },
        { x: 2, z: -14 },
      ],
      initialReload: 2.9,
      maxHp: 95,
      shellDamage: 32,
      detectionRange: 34,
      reloadDuration: 6.0,
    },
    {
      id: 'gb-z2-arty',
      label: 'Battery-1',
      unitType: 'artillery',
      zone: 2,
      x: -58,
      z: -36,
      yaw: Math.PI - 0.3,
      waypoints: [
        { x: -58, z: -36 },
        { x: -54, z: -38 },
      ],
      initialReload: 5.5,
      maxHp: 80,
      detectionRange: 80,
      reloadDuration: 8.6,
    },

    // Zone 3: Northern Citadel (4 tanks incl. Command + 1 artillery = 5 units)
    {
      id: 'gb-z3-1',
      label: 'Citadel-1',
      unitType: 'tank',
      zone: 3,
      x: -36,
      z: -108,
      yaw: Math.PI,
      waypoints: [
        { x: -36, z: -108 },
        { x: -18, z: -112 },
      ],
      initialReload: 3.4,
      maxHp: 105,
      shellDamage: 34,
      detectionRange: 36,
      reloadDuration: 6.0,
    },
    {
      id: 'gb-z3-2',
      label: 'Citadel-2',
      unitType: 'tank',
      zone: 3,
      x: 36,
      z: -108,
      yaw: Math.PI,
      waypoints: [
        { x: 36, z: -108 },
        { x: 18, z: -112 },
      ],
      initialReload: 3.9,
      maxHp: 105,
      shellDamage: 34,
      detectionRange: 36,
      reloadDuration: 6.0,
    },
    {
      id: 'gb-z3-3',
      label: 'Overlord-1',
      unitType: 'tank',
      zone: 3,
      isHvt: true,
      x: 0,
      z: -124,
      yaw: Math.PI,
      waypoints: [
        { x: -10, z: -124 },
        { x: 10, z: -124 },
      ],
      initialReload: 3.0,
      maxHp: 150,
      shellDamage: 38,
      detectionRange: 40,
      reloadDuration: 5.6,
    },
    {
      id: 'gb-z3-4',
      label: 'Citadel-4',
      unitType: 'tank',
      zone: 3,
      x: -60,
      z: -122,
      yaw: Math.PI - 0.25,
      waypoints: [
        { x: -60, z: -122 },
        { x: -42, z: -128 },
      ],
      initialReload: 4.3,
      maxHp: 105,
      shellDamage: 34,
      detectionRange: 36,
      reloadDuration: 6.2,
    },
    {
      id: 'gb-z3-arty',
      label: 'Battery-2',
      unitType: 'artillery',
      zone: 3,
      x: 52,
      z: -138,
      yaw: Math.PI + 0.28,
      waypoints: [
        { x: 52, z: -138 },
        { x: 48, z: -140 },
      ],
      initialReload: 6.2,
      maxHp: 85,
      detectionRange: 84,
      reloadDuration: 8.8,
    },
  ],
};

export function getMissionById(id: number): MissionSpec {
  if (id === GRAND_BATTLE_MISSION.id) return GRAND_BATTLE_MISSION;
  const found = CAMPAIGN_MISSIONS.find((m) => m.id === id);
  return found ?? CAMPAIGN_MISSIONS[0];
}

export function getNextMissionId(id: MissionId): MissionId | null {
  if (id >= 4) return null;
  return (id + 1) as MissionId;
}

export function createInitialCampaignProgress(): CampaignProgress {
  return {
    highestUnlocked: 1,
    completedIds: [],
  };
}

export function isMissionUnlocked(progress: CampaignProgress, missionId: MissionId): boolean {
  if (missionId === GRAND_BATTLE_MISSION.id) return true;
  return missionId <= progress.highestUnlocked;
}

export function markMissionCompleted(
  progress: CampaignProgress,
  missionId: MissionId,
): CampaignProgress {
  if (missionId === GRAND_BATTLE_MISSION.id) return progress;
  const completedSet = new Set<MissionId>(progress.completedIds);
  completedSet.add(missionId);
  const nextId = getNextMissionId(missionId);
  const highestUnlocked = nextId
    ? (Math.max(progress.highestUnlocked, nextId) as MissionId)
    : progress.highestUnlocked;
  return {
    highestUnlocked,
    completedIds: Array.from(completedSet).sort((a, b) => a - b),
  };
}

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export function loadCampaignProgress(storage?: StorageLike | null): CampaignProgress {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return createInitialCampaignProgress();
  try {
    const raw = target.getItem(CAMPAIGN_STORAGE_KEY);
    if (!raw) return createInitialCampaignProgress();
    const parsed = JSON.parse(raw) as Partial<CampaignProgress>;
    const rawHighest = Number(parsed?.highestUnlocked);
    const highestUnlocked = (
      rawHighest >= 1 && rawHighest <= 4 ? Math.floor(rawHighest) : 1
    ) as MissionId;
    const completedIds: MissionId[] = Array.isArray(parsed?.completedIds)
      ? Array.from(
          new Set(
            parsed.completedIds
              .map((v) => Number(v))
              .filter((v): v is MissionId => v === 1 || v === 2 || v === 3 || v === 4),
          ),
        ).sort((a, b) => a - b)
      : [];
    return { highestUnlocked, completedIds };
  } catch {
    return createInitialCampaignProgress();
  }
}

export function saveCampaignProgress(
  progress: CampaignProgress,
  storage?: StorageLike | null,
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota/access errors cleanly
  }
}

export function createInitialObjectiveState(mission: MissionSpec): MissionObjectiveState {
  const hvtSpawn = mission.hvtEnemyId
    ? mission.enemies.find((e) => e.id === mission.hvtEnemyId)
    : undefined;
  return {
    objectiveType: mission.objectiveType,
    holdElapsedSec: 0,
    holdTargetSec: mission.holdZone?.durationSec ?? 0,
    playerInZone: false,
    hvtDestroyed: false,
    hvtLabel: hvtSpawn?.label ?? '',
    hvtHp: hvtSpawn?.maxHp ?? 100,
    hvtMaxHp: hvtSpawn?.maxHp ?? 100,
    enemiesRemaining: mission.enemies.length,
    enemiesTotal: mission.enemies.length,
    completed: false,
  };
}

export function stepMissionObjective(
  obj: MissionObjectiveState,
  mission: MissionSpec,
  player: { x: number; z: number; destroyed: boolean },
  enemies: readonly { id: string; hp: number; maxHp: number; destroyed: boolean }[],
  rawDt: number,
): MissionObjectiveState {
  const dt = Math.min(Math.max(rawDt, 0), 0.1);
  let enemiesRemaining = 0;
  let hvtDestroyed = false;
  let hvtHp = obj.hvtHp;
  let hvtMaxHp = obj.hvtMaxHp;

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.destroyed) enemiesRemaining++;
    if (mission.hvtEnemyId && e.id === mission.hvtEnemyId) {
      hvtDestroyed = e.destroyed;
      hvtHp = e.hp;
      hvtMaxHp = e.maxHp;
    }
  }

  obj.enemiesRemaining = enemiesRemaining;
  obj.enemiesTotal = enemies.length;
  obj.hvtDestroyed = hvtDestroyed;
  obj.hvtHp = hvtHp;
  obj.hvtMaxHp = hvtMaxHp;

  if (mission.objectiveType === 'hold_position' && mission.holdZone) {
    const dist = Math.hypot(
      player.x - mission.holdZone.x,
      player.z - mission.holdZone.z,
    );
    const inZone = !player.destroyed && dist <= mission.holdZone.radius;
    obj.playerInZone = inZone;
    if (inZone && !obj.completed) {
      obj.holdElapsedSec = Math.min(
        mission.holdZone.durationSec,
        obj.holdElapsedSec + dt,
      );
    }
    obj.completed = obj.holdElapsedSec >= mission.holdZone.durationSec - 0.0001;
  } else if (mission.objectiveType === 'eliminate_hvt') {
    obj.playerInZone = false;
    obj.completed = Boolean(mission.hvtEnemyId) && hvtDestroyed;
  } else {
    obj.playerInZone = false;
    obj.completed = enemies.length > 0 && enemiesRemaining === 0;
  }

  return obj;
}
