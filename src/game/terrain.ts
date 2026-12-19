export interface CraterSpec {
  x: number;
  z: number;
  radius: number;
  depth: number;
  rimHeight: number;
}

export interface RidgeSpec {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
  height: number;
}

export const ARENA_PLAYABLE_RADIUS = 104;
export const TERRAIN_SIZE = 340;
export const TERRAIN_SEGMENTS = 148;

export const CRATERS: readonly CraterSpec[] = [
  { x: -12, z: -23, radius: 7.2, depth: 1.75, rimHeight: 0.52 },
  { x: 24, z: -34, radius: 9.0, depth: 1.95, rimHeight: 0.56 },
  { x: -38, z: 18, radius: 8.2, depth: 1.7, rimHeight: 0.48 },
  { x: 18, z: 32, radius: 6.8, depth: 1.45, rimHeight: 0.42 },
  { x: -4, z: -58, radius: 10.5, depth: 2.15, rimHeight: 0.58 },
];

export const RIDGELINES: readonly RidgeSpec[] = [
  // Low tactical ridgeline ahead-right of spawn
  { x1: 14, z1: -56, x2: 58, z2: -22, width: 15, height: 4.4 },
  // Western sweeping scrub ridge
  { x1: -66, z1: -44, x2: -46, z2: 34, width: 17, height: 5.2 },
  // Southern undulating ridge
  { x1: -28, z1: 58, x2: 46, z2: 54, width: 16, height: 4.6 },
  // Northern distant rise inside playable rim
  { x1: -42, z1: -76, x2: 26, z2: -82, width: 18, height: 5.6 },
];

let activeCraters: readonly CraterSpec[] = CRATERS;
let activeRidgelines: readonly RidgeSpec[] = RIDGELINES;
let activeSpawnX = 0;
let activeSpawnZ = 0;
let activePlayableRadius = ARENA_PLAYABLE_RADIUS;
let activeTerrainSize = TERRAIN_SIZE;
let activeTerrainSegments = TERRAIN_SEGMENTS;

export function setActiveTerrainConfig(
  craters: readonly CraterSpec[] = CRATERS,
  ridgelines: readonly RidgeSpec[] = RIDGELINES,
  spawnX = 0,
  spawnZ = 0,
  playableRadius = ARENA_PLAYABLE_RADIUS,
  terrainSize = TERRAIN_SIZE,
  terrainSegments = TERRAIN_SEGMENTS,
): void {
  activeCraters = craters;
  activeRidgelines = ridgelines;
  activeSpawnX = spawnX;
  activeSpawnZ = spawnZ;
  activePlayableRadius = playableRadius;
  activeTerrainSize = terrainSize;
  activeTerrainSegments = terrainSegments;
}

export function getActiveCraters(): readonly CraterSpec[] {
  return activeCraters;
}

export function getActivePlayableRadius(): number {
  return activePlayableRadius;
}

export function getActiveTerrainSize(): number {
  return activeTerrainSize;
}

export function getActiveTerrainSegments(): number {
  return activeTerrainSegments;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  const projX = x1 + t * dx;
  const projZ = z1 + t * dz;
  return Math.hypot(px - projX, pz - projZ);
}

/**
 * Evaluates a single crater's vertical offset at distance `d` from center.
 */
export function evaluateCraterOffset(d: number, crater: CraterSpec): number {
  const r = crater.radius;
  if (d >= r * 1.45) return 0;
  const norm = d / r;
  if (norm < 0.78) {
    // Bowl depression
    const bowl = Math.cos((norm / 0.78) * (Math.PI * 0.5));
    return -crater.depth * bowl * bowl + crater.rimHeight * smoothstep(0.45, 0.78, norm);
  }
  // Outer rim tapering back to ground level
  const t = (norm - 0.78) / (1.45 - 0.78);
  const rim = Math.cos(t * Math.PI * 0.5);
  return crater.rimHeight * rim * rim;
}

/**
 * Deterministic rolling desert/scrubland heightfield in world meters.
 * Center spawn basin (0, 0) is gently leveled for clean vehicle spawn & vista.
 */
export function groundHeightAt(x: number, z: number): number {
  // Multi-octave rolling desert swells
  const swell1 = Math.sin(x * 0.036 + 0.4) * Math.cos(z * 0.032 - 0.2) * 2.1;
  const swell2 = Math.sin(x * 0.082 - z * 0.068 + 1.1) * 0.75;
  const micro = Math.cos(x * 0.19 + z * 0.15) * 0.16 + Math.sin(x * 0.31 - z * 0.27) * 0.07;

  let h = swell1 + swell2 + micro;

  // Low tactical ridgelines
  for (let i = 0; i < activeRidgelines.length; i++) {
    const r = activeRidgelines[i];
    const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2);
    if (d < r.width) {
      const k = 1 - smoothstep(0, r.width, d);
      // Slight crest variation along ridge
      const crestNoise = 0.88 + 0.12 * Math.sin(x * 0.16 + z * 0.14);
      h += r.height * k * crestNoise;
    }
  }

  // Keep player spawn clearing gently graded
  const spawnDist = Math.hypot(x - activeSpawnX, z - activeSpawnZ);
  const spawnFlatten = smoothstep(5, 16, spawnDist);
  h *= 0.12 + 0.88 * spawnFlatten;

  // Craters (applied after spawn flattening)
  for (let i = 0; i < activeCraters.length; i++) {
    const c = activeCraters[i];
    const d = Math.hypot(x - c.x, z - c.z);
    h += evaluateCraterOffset(d, c);
  }

  // Natural perimeter rim hills beyond playable arena radius
  const radial = Math.hypot(x, z);
  if (radial > activePlayableRadius) {
    const rimT = smoothstep(activePlayableRadius, activePlayableRadius + 46, radial);
    const cliffNoise =
      1.0 +
      0.28 * Math.sin(Math.atan2(z, x) * 7.0 + radial * 0.04) +
      0.16 * Math.cos(Math.atan2(z, x) * 13.0 - 0.8);
    h += rimT * rimT * 20.5 * cliffNoise;
  }

  return h;
}

/**
 * Computes unit surface normal via central finite differences.
 */
export function groundNormalAt(
  x: number,
  z: number,
  out: { x: number; y: number; z: number } = { x: 0, y: 1, z: 0 },
): { x: number; y: number; z: number } {
  const eps = 0.5;
  const hL = groundHeightAt(x - eps, z);
  const hR = groundHeightAt(x + eps, z);
  const hD = groundHeightAt(x, z - eps);
  const hU = groundHeightAt(x, z + eps);

  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const invLen = 1 / Math.hypot(nx, ny, nz);

  out.x = nx * invLen;
  out.y = ny * invLen;
  out.z = nz * invLen;
  return out;
}

/**
 * Returns crater influence [0..1] for vertex color / scorched dirt shading.
 */
export function craterMaskAt(x: number, z: number): number {
  let mask = 0;
  for (let i = 0; i < activeCraters.length; i++) {
    const c = activeCraters[i];
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.radius * 1.15) {
      const m = 1 - smoothstep(c.radius * 0.35, c.radius * 1.15, d);
      if (m > mask) mask = m;
    }
  }
  return mask;
}
