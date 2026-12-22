import * as THREE from 'three';
import { ShellImpact, ShellState } from './physics';

const MAX_SHELLS = 44;
const IMPACT_POOL_SIZE = 128;
const BLAST_POOL_SIZE = 96;
const TRAIL_POOL_SIZE = 420;
const ARTY_RING_POOL_SIZE = 8;

interface ImpactParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  baseScale: number;
}

interface ShellTrailTracker {
  hasPrev: boolean;
  prevX: number;
  prevY: number;
  prevZ: number;
  accumDist: number;
}

/**
 * Pure scale curve for a shell smoke/dust trail puff over normalized age t in [0, 1].
 * Swells quickly behind the shell tail, then tapers cleanly to zero as it dissipates.
 */
export function computeTrailPuffScale(baseScale: number, ageNorm: number): number {
  const t = Math.max(0, Math.min(1, ageNorm));
  if (t >= 1) return 0;
  const swell = 0.55 + t * 1.45;
  const fade = Math.sin((1 - t) * Math.PI * 0.5);
  return Math.max(0, baseScale * swell * fade);
}

/**
 * Pure distance-step calculator so fast shells leave continuous evenly-spaced trail puffs
 * across variable frame rates without spawning gaps.
 */
export function computeTrailEmitDistances(
  accumDist: number,
  segmentLength: number,
  spacing: number,
  maxSteps = 12,
): { distances: number[]; nextAccum: number } {
  const safeSpacing = Math.max(0.25, spacing);
  const seg = Math.max(0, segmentLength);
  const total = accumDist + seg;
  const distances: number[] = [];
  if (seg <= 0.0001) {
    return { distances, nextAccum: accumDist };
  }
  let cursor = safeSpacing - accumDist;
  while (cursor <= seg && distances.length < maxSteps) {
    if (cursor >= 0) {
      distances.push(cursor);
    }
    cursor += safeSpacing;
  }
  const remainder = total % safeSpacing;
  return { distances, nextAccum: remainder };
}

export const TANK_EXPLOSION_COUNTS = {
  core: 6,
  fire: 24,
  smoke: 18,
} as const;

const EXPLOSION_POOL_SIZE = 192;

interface ExplosionParticle {
  active: boolean;
  isSmoke: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  baseScale: number;
  drag: number;
  gravity: number;
}

/**
 * Pure expanding/fading scale curve for tank destruction explosion particles.
 */
export function computeExplosionParticleScale(
  baseScale: number,
  ageNorm: number,
  isSmoke: boolean,
): number {
  const t = Math.max(0, Math.min(1, ageNorm));
  if (t >= 1) return 0;
  if (isSmoke) {
    const expand = 0.65 + t * 1.65;
    const fade = Math.sin((1 - t) * Math.PI * 0.5);
    return Math.max(0, baseScale * expand * fade);
  }
  const expand = 0.55 + Math.sin(Math.min(1, t * 1.45) * Math.PI * 0.5) * 1.15;
  const fade = 1 - t * t;
  return Math.max(0, baseScale * expand * fade);
}

const _dummy = new THREE.Object3D();
const _velDir = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _trailColorDirect = new THREE.Color('#a89c87');
const _trailColorArty = new THREE.Color('#7c7366');
const _expCoreColors = [
  new THREE.Color('#fff5bf'),
  new THREE.Color('#ffd347'),
];
const _expFireColors = [
  new THREE.Color('#ff8414'),
  new THREE.Color('#f04a16'),
  new THREE.Color('#ffaa2b'),
];
const _expSmokeColors = [
  new THREE.Color('#2c2924'),
  new THREE.Color('#474139'),
  new THREE.Color('#635a4e'),
];

/**
 * Zero-GC pooled renderer for visible flying cannon tracer shells,
 * artillery ground danger zone rings, terrain/rock impact dust bursts,
 * and armor hit / target destruction blasts.
 */
export class BallisticEffectsPool {
  public readonly group = new THREE.Group();
  public readonly shells: ShellState[];
  private readonly shellMesh: THREE.InstancedMesh;
  private readonly shellGeo: THREE.BufferGeometry;
  private readonly shellMat: THREE.Material;

  private readonly impactParticles: ImpactParticle[];
  private readonly impactMesh: THREE.InstancedMesh;
  private readonly impactGeo: THREE.BufferGeometry;
  private readonly impactMat: THREE.Material;
  private impactCursor = 0;

  private readonly blastParticles: ImpactParticle[];
  private readonly blastMesh: THREE.InstancedMesh;
  private readonly blastGeo: THREE.BufferGeometry;
  private readonly blastMat: THREE.Material;
  private blastCursor = 0;

  private readonly trailParticles: ImpactParticle[];
  private readonly trailMesh: THREE.InstancedMesh;
  private readonly trailGeo: THREE.BufferGeometry;
  private readonly trailMat: THREE.Material;
  private readonly trailTrackers: ShellTrailTracker[];
  private trailCursor = 0;

  private readonly explosionParticles: ExplosionParticle[];
  private readonly explosionMesh: THREE.InstancedMesh;
  private readonly explosionGeo: THREE.BufferGeometry;
  private readonly explosionMat: THREE.Material;
  private explosionCursor = 0;

  private readonly artyOuterGeo: THREE.RingGeometry;
  private readonly artyInnerGeo: THREE.RingGeometry;
  private readonly artyRingMeshes: Array<{
    group: THREE.Group;
    outerMat: THREE.MeshBasicMaterial;
    innerMesh: THREE.Mesh;
    innerMat: THREE.MeshBasicMaterial;
  }> = [];

  constructor() {
    this.shells = Array.from({ length: MAX_SHELLS }, () => ({
      active: false,
      owner: 'player',
      shooterId: 'player',
      shellKind: 'direct',
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      maxAge: 4,
      damage: 40,
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      splashRadius: 0,
      splashMaxDamage: 0,
    }));

    // Elongated AP tracer shell oriented along local +Y (nose = +Y, tracer flare = -Y)
    this.shellGeo = new THREE.CylinderGeometry(0.08, 0.23, 2.35, 8);
    const pos = this.shellGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const noseColor = new THREE.Color('#2c2e30');
    const midColor = new THREE.Color('#ff7315');
    const tailColor = new THREE.Color('#ffe58f');
    const tmpColor = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i); // [-1.175 .. +1.175]
      if (y > 0.35) {
        tmpColor.copy(noseColor);
      } else if (y > -0.35) {
        tmpColor.copy(midColor);
      } else {
        tmpColor.copy(tailColor);
      }
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    this.shellGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.shellMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
    });
    this.shellMesh = new THREE.InstancedMesh(this.shellGeo, this.shellMat, MAX_SHELLS);
    this.shellMesh.frustumCulled = false;
    this.shellMesh.castShadow = false;
    this.shellMesh.receiveShadow = false;

    _dummy.position.set(0, -100, 0);
    _dummy.scale.setScalar(0.001);
    _dummy.updateMatrix();
    for (let i = 0; i < MAX_SHELLS; i++) {
      this.shellMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.shellMesh);

    // Impact dust & smoke puffs
    this.impactGeo = new THREE.DodecahedronGeometry(0.72, 0);
    this.impactMat = new THREE.MeshStandardMaterial({
      color: '#9e845f',
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    this.impactMesh = new THREE.InstancedMesh(
      this.impactGeo,
      this.impactMat,
      IMPACT_POOL_SIZE,
    );
    this.impactMesh.frustumCulled = false;
    this.impactMesh.castShadow = false;
    this.impactMesh.receiveShadow = false;

    this.impactParticles = Array.from({ length: IMPACT_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      baseScale: 1,
    }));

    for (let i = 0; i < IMPACT_POOL_SIZE; i++) {
      this.impactMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.impactMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.impactMesh);

    // Hot orange/amber armor spark & explosion fireball puffs
    this.blastGeo = new THREE.DodecahedronGeometry(0.55, 0);
    this.blastMat = new THREE.MeshBasicMaterial({
      color: '#ff8f2b',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.blastMesh = new THREE.InstancedMesh(this.blastGeo, this.blastMat, BLAST_POOL_SIZE);
    this.blastMesh.frustumCulled = false;
    this.blastMesh.castShadow = false;
    this.blastMesh.receiveShadow = false;

    this.blastParticles = Array.from({ length: BLAST_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      baseScale: 1,
    }));

    for (let i = 0; i < BLAST_POOL_SIZE; i++) {
      this.blastMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.blastMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.blastMesh);

    // Smoke/dust flight trail puffs trailing behind every flying shell
    this.trailGeo = new THREE.DodecahedronGeometry(0.32, 0);
    this.trailMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.trailMesh = new THREE.InstancedMesh(this.trailGeo, this.trailMat, TRAIL_POOL_SIZE);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.castShadow = false;
    this.trailMesh.receiveShadow = false;

    this.trailParticles = Array.from({ length: TRAIL_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      baseScale: 1,
    }));
    this.trailTrackers = Array.from({ length: MAX_SHELLS }, () => ({
      hasPrev: false,
      prevX: 0,
      prevY: 0,
      prevZ: 0,
      accumDist: 0,
    }));

    for (let i = 0; i < TRAIL_POOL_SIZE; i++) {
      this.trailMesh.setMatrixAt(i, _dummy.matrix);
      this.trailMesh.setColorAt(i, _trailColorDirect);
    }
    this.trailMesh.instanceMatrix.needsUpdate = true;
    if (this.trailMesh.instanceColor) {
      this.trailMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.trailMesh);

    // Expanding multi-tone particle burst strictly for tank destruction
    this.explosionGeo = new THREE.DodecahedronGeometry(0.62, 0);
    this.explosionMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    this.explosionMesh = new THREE.InstancedMesh(
      this.explosionGeo,
      this.explosionMat,
      EXPLOSION_POOL_SIZE,
    );
    this.explosionMesh.frustumCulled = false;
    this.explosionMesh.castShadow = false;
    this.explosionMesh.receiveShadow = false;

    this.explosionParticles = Array.from({ length: EXPLOSION_POOL_SIZE }, () => ({
      active: false,
      isSmoke: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      baseScale: 1,
      drag: 0.92,
      gravity: 10,
    }));

    for (let i = 0; i < EXPLOSION_POOL_SIZE; i++) {
      this.explosionMesh.setMatrixAt(i, _dummy.matrix);
      this.explosionMesh.setColorAt(i, _expFireColors[0]);
    }
    this.explosionMesh.instanceMatrix.needsUpdate = true;
    if (this.explosionMesh.instanceColor) {
      this.explosionMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.explosionMesh);

    // Artillery ground danger zone rings (outer boundary + shrinking pulse ring)
    this.artyOuterGeo = new THREE.RingGeometry(0.91, 1.0, 32);
    this.artyOuterGeo.rotateX(-Math.PI / 2);
    this.artyInnerGeo = new THREE.RingGeometry(0.18, 0.91, 32);
    this.artyInnerGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < ARTY_RING_POOL_SIZE; i++) {
      const ringGroup = new THREE.Group();
      ringGroup.visible = false;
      const outerMat = new THREE.MeshBasicMaterial({
        color: '#ff5226',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const outerMesh = new THREE.Mesh(this.artyOuterGeo, outerMat);
      ringGroup.add(outerMesh);

      const innerMat = new THREE.MeshBasicMaterial({
        color: '#ff9642',
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const innerMesh = new THREE.Mesh(this.artyInnerGeo, innerMat);
      innerMesh.position.y = 0.02;
      ringGroup.add(innerMesh);

      this.group.add(ringGroup);
      this.artyRingMeshes.push({
        group: ringGroup,
        outerMat,
        innerMesh,
        innerMat,
      });
    }
  }

  public spawnImpactBurst(impact: ShellImpact): void {
    const isArmorHit = impact.hitType === 'enemy' || impact.hitType === 'player';
    const isArtyBlast = impact.shellKind === 'artillery' && !isArmorHit;
    const count = isArtyBlast ? 18 : isArmorHit ? 10 : impact.hitType === 'obstacle' ? 12 : 14;
    for (let i = 0; i < count; i++) {
      const p = this.impactParticles[this.impactCursor];
      this.impactCursor = (this.impactCursor + 1) % IMPACT_POOL_SIZE;
      const angle = (i / count) * Math.PI * 2 + (this.impactCursor % 5) * 0.25;
      const horiz = (isArtyBlast ? 3.8 : 2.5) + ((i * 7) % 5) * (isArtyBlast ? 1.4 : 1.1);
      p.active = true;
      p.x = impact.x + Math.cos(angle) * (isArtyBlast ? 0.75 : 0.35);
      p.y = impact.y + 0.25;
      p.z = impact.z + Math.sin(angle) * (isArtyBlast ? 0.75 : 0.35);
      p.vx = Math.cos(angle) * horiz;
      p.vy = (isArtyBlast ? 6.2 : 4.2) + ((i * 3) % 4) * 1.5;
      p.vz = Math.sin(angle) * horiz;
      p.age = 0;
      p.life = (isArtyBlast ? 0.75 : 0.55) + (i % 4) * 0.14;
      p.baseScale = (isArtyBlast ? 1.1 : 0.75) + (i % 3) * 0.45;
    }

    if (isArmorHit || isArtyBlast) {
      const sparkCount = isArtyBlast
        ? 12
        : impact.hitArc === 'rear'
          ? 10
          : impact.hitArc === 'side'
            ? 8
            : 6;
      for (let i = 0; i < sparkCount; i++) {
        const b = this.blastParticles[this.blastCursor];
        this.blastCursor = (this.blastCursor + 1) % BLAST_POOL_SIZE;
        const angle = (i / sparkCount) * Math.PI * 2 + 0.3;
        const horiz = (isArtyBlast ? 4.4 : 3.8) + ((i * 5) % 4) * 1.4;
        b.active = true;
        b.x = impact.x;
        b.y = impact.y + 0.2;
        b.z = impact.z;
        b.vx = Math.cos(angle) * horiz;
        b.vy = (isArtyBlast ? 5.2 : 3.5) + (i % 3) * 1.8;
        b.vz = Math.sin(angle) * horiz;
        b.age = 0;
        b.life = (isArtyBlast ? 0.42 : 0.26) + (i % 3) * 0.08;
        b.baseScale = (isArtyBlast ? 1.25 : 0.55) + (i % 2) * 0.38;
      }
    }
  }

  public spawnDestroyBurst(x: number, y: number, z: number): void {
    // Heavy dark smoke plume
    for (let i = 0; i < 20; i++) {
      const p = this.impactParticles[this.impactCursor];
      this.impactCursor = (this.impactCursor + 1) % IMPACT_POOL_SIZE;
      const angle = (i / 20) * Math.PI * 2 + (i % 3) * 0.4;
      const horiz = 2.8 + ((i * 7) % 6) * 1.25;
      p.active = true;
      p.x = x + Math.cos(angle) * 0.9;
      p.y = y + 0.9 + (i % 3) * 0.35;
      p.z = z + Math.sin(angle) * 0.9;
      p.vx = Math.cos(angle) * horiz;
      p.vy = 5.5 + (i % 4) * 2.1;
      p.vz = Math.sin(angle) * horiz;
      p.age = 0;
      p.life = 0.9 + (i % 4) * 0.2;
      p.baseScale = 1.15 + (i % 3) * 0.55;
    }

    // Bright orange fireball core + flying sparks
    for (let i = 0; i < 16; i++) {
      const b = this.blastParticles[this.blastCursor];
      this.blastCursor = (this.blastCursor + 1) % BLAST_POOL_SIZE;
      const angle = (i / 16) * Math.PI * 2;
      const horiz = i < 5 ? 1.2 : 4.2 + ((i * 3) % 5) * 1.4;
      b.active = true;
      b.x = x + Math.cos(angle) * (i < 5 ? 0.3 : 0.7);
      b.y = y + 1.05 + (i % 3) * 0.3;
      b.z = z + Math.sin(angle) * (i < 5 ? 0.3 : 0.7);
      b.vx = Math.cos(angle) * horiz;
      b.vy = i < 5 ? 4.0 : 5.2 + (i % 4) * 1.9;
      b.vz = Math.sin(angle) * horiz;
      b.age = 0;
      b.life = i < 5 ? 0.52 : 0.42 + (i % 3) * 0.11;
      b.baseScale = i < 5 ? 2.1 : 1.05 + (i % 3) * 0.4;
    }
  }

  public syncVisuals(
    dt: number,
    getHeight?: (x: number, z: number) => number,
  ): void {
    // 1. Update active tracer shells + artillery target warning rings
    let artyCursor = 0;
    let trailSpawned = false;
    for (let i = 0; i < MAX_SHELLS; i++) {
      const s = this.shells[i];
      const tracker = this.trailTrackers[i];
      if (!s.active) {
        tracker.hasPrev = false;
        tracker.accumDist = 0;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.quaternion.identity();
        _dummy.updateMatrix();
        this.shellMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      _velDir.set(s.vx, s.vy, s.vz).normalize();
      _quat.setFromUnitVectors(_upAxis, _velDir);
      _dummy.position.set(s.x, s.y, s.z);
      _dummy.quaternion.copy(_quat);
      const shellScale = s.shellKind === 'artillery' ? 1.35 : 1.0;
      _dummy.scale.setScalar(shellScale);
      _dummy.updateMatrix();
      this.shellMesh.setMatrixAt(i, _dummy.matrix);

      // Emit continuous smoke/dust trail puffs behind the shell tail from barrel to impact
      const isArty = s.shellKind === 'artillery';
      const tailOffset = isArty ? 1.5 : 1.1;
      const spacing = isArty ? 1.7 : 1.15;
      const tailX = s.x - _velDir.x * tailOffset;
      const tailY = s.y - _velDir.y * tailOffset;
      const tailZ = s.z - _velDir.z * tailOffset;

      if (!tracker.hasPrev) {
        tracker.hasPrev = true;
        tracker.prevX = tailX;
        tracker.prevY = tailY;
        tracker.prevZ = tailZ;
        tracker.accumDist = 0;
        this.emitTrailPuff(tailX, tailY, tailZ, isArty);
        trailSpawned = true;
      } else {
        const dx = tailX - tracker.prevX;
        const dy = tailY - tracker.prevY;
        const dz = tailZ - tracker.prevZ;
        const segLen = Math.hypot(dx, dy, dz);
        if (segLen > 0.001) {
          const { distances, nextAccum } = computeTrailEmitDistances(
            tracker.accumDist,
            segLen,
            spacing,
          );
          for (let dIdx = 0; dIdx < distances.length; dIdx++) {
            const frac = distances[dIdx] / segLen;
            this.emitTrailPuff(
              tracker.prevX + dx * frac,
              tracker.prevY + dy * frac,
              tracker.prevZ + dz * frac,
              isArty,
            );
            trailSpawned = true;
          }
          tracker.prevX = tailX;
          tracker.prevY = tailY;
          tracker.prevZ = tailZ;
          tracker.accumDist = nextAccum;
        }
      }

      if (s.shellKind === 'artillery' && artyCursor < ARTY_RING_POOL_SIZE) {
        const ring = this.artyRingMeshes[artyCursor++];
        const groundY = getHeight ? getHeight(s.targetX, s.targetZ) : s.targetY;
        const r = Math.max(1.5, s.splashRadius);
        const pulse = 0.5 + 0.5 * Math.sin(s.age * 11);
        const progress = Math.min(1, s.age / Math.max(1.8, s.maxAge - 1.4));
        ring.group.visible = true;
        ring.group.position.set(s.targetX, groundY + 0.16, s.targetZ);
        ring.group.scale.setScalar(r);
        ring.outerMat.opacity = 0.55 + 0.35 * pulse;
        ring.innerMesh.scale.setScalar(0.25 + 0.75 * progress);
        ring.innerMat.opacity = 0.18 + 0.28 * progress;
      }
    }
    for (let r = artyCursor; r < ARTY_RING_POOL_SIZE; r++) {
      this.artyRingMeshes[r].group.visible = false;
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;

    // 2. Update impact dust puffs
    let impactDirty = false;
    for (let i = 0; i < IMPACT_POOL_SIZE; i++) {
      const p = this.impactParticles[i];
      if (!p.active) continue;
      impactDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.quaternion.identity();
        _dummy.updateMatrix();
        this.impactMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const t = p.age / p.life;
      p.vy -= 11.0 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.94;
      p.vz *= 0.94;

      const scale = p.baseScale * (0.7 + t * 1.45) * Math.sin((1 - t) * Math.PI * 0.5);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(t * 2.1, i * 0.6, t * 1.3);
      _dummy.scale.setScalar(Math.max(0.001, scale));
      _dummy.updateMatrix();
      this.impactMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (impactDirty) {
      this.impactMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. Update fireball & armor spark bursts
    let blastDirty = false;
    for (let i = 0; i < BLAST_POOL_SIZE; i++) {
      const b = this.blastParticles[i];
      if (!b.active) continue;
      blastDirty = true;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.quaternion.identity();
        _dummy.updateMatrix();
        this.blastMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const t = b.age / b.life;
      b.vy -= 8.0 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.vx *= 0.92;
      b.vz *= 0.92;

      const scale = b.baseScale * (0.65 + t * 1.15) * (1 - t * t);
      _dummy.position.set(b.x, b.y, b.z);
      _dummy.rotation.set(t * 3.2, i * 0.8, t * 2.1);
      _dummy.scale.setScalar(Math.max(0.001, scale));
      _dummy.updateMatrix();
      this.blastMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (blastDirty) {
      this.blastMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Update in-flight shell smoke/dust trail puffs
    let trailDirty = trailSpawned;
    for (let i = 0; i < TRAIL_POOL_SIZE; i++) {
      const p = this.trailParticles[i];
      if (!p.active) continue;
      trailDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.quaternion.identity();
        _dummy.updateMatrix();
        this.trailMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const t = p.age / p.life;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.94;
      p.vz *= 0.94;

      const scale = computeTrailPuffScale(p.baseScale, t);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(t * 1.4, i * 0.7, t * 0.9);
      _dummy.scale.setScalar(Math.max(0.001, scale));
      _dummy.updateMatrix();
      this.trailMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (trailDirty) {
      this.trailMesh.instanceMatrix.needsUpdate = true;
      if (trailSpawned && this.trailMesh.instanceColor) {
        this.trailMesh.instanceColor.needsUpdate = true;
      }
    }

    // 5. Update expanding tank-destruction explosion burst particles
    let expDirty = false;
    for (let i = 0; i < EXPLOSION_POOL_SIZE; i++) {
      const p = this.explosionParticles[i];
      if (!p.active) continue;
      expDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.quaternion.identity();
        _dummy.updateMatrix();
        this.explosionMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const t = p.age / p.life;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const dragStep = Math.pow(p.drag, Math.max(0.25, dt * 60));
      p.vx *= dragStep;
      p.vz *= dragStep;
      if (p.isSmoke) {
        p.vy *= Math.pow(0.96, Math.max(0.25, dt * 60));
      }

      const scale = computeExplosionParticleScale(p.baseScale, t, p.isSmoke);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(t * (p.isSmoke ? 1.5 : 3.8), i * 0.9, t * 2.4);
      _dummy.scale.setScalar(Math.max(0.001, scale));
      _dummy.updateMatrix();
      this.explosionMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (expDirty) {
      this.explosionMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Spawns a dedicated expanding explosion particle burst (incandescent core,
   * outward fiery chunks, and billowing dark soot) at a destroyed tank's position.
   */
  public spawnTankExplosion(x: number, y: number, z: number): void {
    // 1. Bright white-gold core flash puffs expanding right out of the hull
    for (let i = 0; i < TANK_EXPLOSION_COUNTS.core; i++) {
      const idx = this.explosionCursor;
      this.explosionCursor = (this.explosionCursor + 1) % EXPLOSION_POOL_SIZE;
      const p = this.explosionParticles[idx];
      const angle = (i / TANK_EXPLOSION_COUNTS.core) * Math.PI * 2;
      p.active = true;
      p.isSmoke = false;
      p.x = x + Math.cos(angle) * 0.35;
      p.y = y + 1.15 + (i % 2) * 0.4;
      p.z = z + Math.sin(angle) * 0.35;
      p.vx = Math.cos(angle) * 2.4;
      p.vy = 2.8 + (i % 3) * 1.1;
      p.vz = Math.sin(angle) * 2.4;
      p.age = 0;
      p.life = 0.42 + (i % 3) * 0.06;
      p.baseScale = 1.95 + (i % 2) * 0.55;
      p.drag = 0.9;
      p.gravity = 2.5;
      this.explosionMesh.setColorAt(idx, _expCoreColors[i % _expCoreColors.length]);
    }

    // 2. Radial fiery expanding orange/crimson blast particles
    for (let i = 0; i < TANK_EXPLOSION_COUNTS.fire; i++) {
      const idx = this.explosionCursor;
      this.explosionCursor = (this.explosionCursor + 1) % EXPLOSION_POOL_SIZE;
      const p = this.explosionParticles[idx];
      const angle = (i / TANK_EXPLOSION_COUNTS.fire) * Math.PI * 2 + (i % 3) * 0.21;
      const elev = 0.35 + ((i * 7) % 5) * 0.16;
      const speed = 9.5 + ((i * 5) % 6) * 2.1;
      p.active = true;
      p.isSmoke = false;
      p.x = x + Math.cos(angle) * 0.65;
      p.y = y + 0.95 + (i % 3) * 0.35;
      p.z = z + Math.sin(angle) * 0.65;
      p.vx = Math.cos(angle) * speed * Math.cos(elev);
      p.vy = 3.2 + speed * Math.sin(elev);
      p.vz = Math.sin(angle) * speed * Math.cos(elev);
      p.age = 0;
      p.life = 0.58 + (i % 4) * 0.09;
      p.baseScale = 0.92 + (i % 3) * 0.42;
      p.drag = 0.935;
      p.gravity = 14.5;
      this.explosionMesh.setColorAt(idx, _expFireColors[i % _expFireColors.length]);
    }

    // 3. Expanding dark charcoal smoke/soot puffs billowing above the wreck
    for (let i = 0; i < TANK_EXPLOSION_COUNTS.smoke; i++) {
      const idx = this.explosionCursor;
      this.explosionCursor = (this.explosionCursor + 1) % EXPLOSION_POOL_SIZE;
      const p = this.explosionParticles[idx];
      const angle = (i / TANK_EXPLOSION_COUNTS.smoke) * Math.PI * 2 + 0.18;
      const speed = 3.2 + ((i * 7) % 5) * 1.45;
      p.active = true;
      p.isSmoke = true;
      p.x = x + Math.cos(angle) * 0.85;
      p.y = y + 1.05 + (i % 3) * 0.45;
      p.z = z + Math.sin(angle) * 0.85;
      p.vx = Math.cos(angle) * speed;
      p.vy = 6.2 + (i % 4) * 2.2;
      p.vz = Math.sin(angle) * speed;
      p.age = 0;
      p.life = 1.05 + (i % 4) * 0.18;
      p.baseScale = 1.15 + (i % 3) * 0.48;
      p.drag = 0.945;
      p.gravity = 1.2;
      this.explosionMesh.setColorAt(idx, _expSmokeColors[i % _expSmokeColors.length]);
    }

    if (this.explosionMesh.instanceColor) {
      this.explosionMesh.instanceColor.needsUpdate = true;
    }
  }

  private emitTrailPuff(x: number, y: number, z: number, isArty: boolean): void {
    const idx = this.trailCursor;
    this.trailCursor = (this.trailCursor + 1) % TRAIL_POOL_SIZE;
    const p = this.trailParticles[idx];
    const angle = idx * 2.39996;
    const drift = isArty ? 0.55 : 0.32;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = Math.cos(angle) * drift;
    p.vy = (isArty ? 1.15 : 0.55) + (idx % 3) * 0.16;
    p.vz = Math.sin(angle) * drift;
    p.age = 0;
    p.life = (isArty ? 0.85 : 0.56) + (idx % 3) * 0.08;
    p.baseScale = (isArty ? 1.15 : 0.78) + (idx % 3) * 0.14;
    this.trailMesh.setColorAt(idx, isArty ? _trailColorArty : _trailColorDirect);
  }

  public clearAll(): void {
    _dummy.position.set(0, -100, 0);
    _dummy.scale.setScalar(0.001);
    _dummy.quaternion.identity();
    _dummy.updateMatrix();
    for (let i = 0; i < MAX_SHELLS; i++) {
      this.shells[i].active = false;
      this.trailTrackers[i].hasPrev = false;
      this.trailTrackers[i].accumDist = 0;
      this.shellMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < IMPACT_POOL_SIZE; i++) {
      this.impactParticles[i].active = false;
      this.impactMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.impactMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < BLAST_POOL_SIZE; i++) {
      this.blastParticles[i].active = false;
      this.blastMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.blastMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < TRAIL_POOL_SIZE; i++) {
      this.trailParticles[i].active = false;
      this.trailMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.trailMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < EXPLOSION_POOL_SIZE; i++) {
      this.explosionParticles[i].active = false;
      this.explosionMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.explosionMesh.instanceMatrix.needsUpdate = true;
    for (const r of this.artyRingMeshes) r.group.visible = false;
  }

  public dispose(): void {
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.impactGeo.dispose();
    this.impactMat.dispose();
    this.blastGeo.dispose();
    this.blastMat.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
    this.explosionGeo.dispose();
    this.explosionMat.dispose();
    this.artyOuterGeo.dispose();
    this.artyInnerGeo.dispose();
    for (const r of this.artyRingMeshes) {
      r.outerMat.dispose();
      r.innerMat.dispose();
    }
  }
}
