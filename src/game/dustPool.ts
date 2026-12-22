import * as THREE from 'three';

const POOL_SIZE = 144;

interface DustParticle {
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

export interface TreadDustParams {
  active: boolean;
  norm: number;
  emitRatePerSec: number;
  baseScale: number;
  liftSpeed: number;
  backSpeed: number;
  lifeSec: number;
}

/**
 * Pure speed-scaling curve for the player tank's tread dust kick-up effect.
 */
export function computeTreadDustParams(
  speed: number,
  angularVelocity: number,
  maxSpeed = 18.0,
): TreadDustParams {
  const effSpeed = Math.abs(speed) + Math.abs(angularVelocity) * 1.4;
  if (effSpeed < 0.75) {
    return {
      active: false,
      norm: 0,
      emitRatePerSec: 0,
      baseScale: 0,
      liftSpeed: 0,
      backSpeed: 0,
      lifeSec: 0,
    };
  }
  const denom = Math.max(1, maxSpeed - 0.75);
  const norm = Math.max(0, Math.min(1, (effSpeed - 0.75) / denom));
  return {
    active: true,
    norm,
    emitRatePerSec: 6 + norm * 32,
    baseScale: 0.48 + norm * 0.7,
    liftSpeed: 1.2 + norm * 2.4,
    backSpeed: 0.9 + norm * 2.5,
    lifeSec: 0.55 + norm * 0.6,
  };
}

const _dummy = new THREE.Object3D();

/**
 * Zero-GC InstancedMesh ring buffer for speed-scaled desert tread dust puffs
 * kicked up behind the player's tank tracks while driving.
 */
export class TreadDustPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly particles: DustParticle[];
  private cursor = 0;
  private emitAccum = 0;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.Material;

  constructor() {
    this.geo = new THREE.DodecahedronGeometry(0.42, 0);
    this.mat = new THREE.MeshStandardMaterial({
      color: '#9f8964',
      roughness: 0.98,
      metalness: 0.0,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, POOL_SIZE);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;

    this.particles = Array.from({ length: POOL_SIZE }, () => ({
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

    _dummy.position.set(0, -100, 0);
    _dummy.scale.setScalar(0.001);
    _dummy.updateMatrix();
    for (let i = 0; i < POOL_SIZE; i++) {
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    life: number,
  ): void {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % POOL_SIZE;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life + (this.cursor % 5) * 0.06;
    p.baseScale = scale * (0.88 + (this.cursor % 3) * 0.12);
  }

  public update(
    dt: number,
    tankX: number,
    tankY: number,
    tankZ: number,
    yaw: number,
    speed: number,
    angularVel: number,
    maxSpeed = 18.0,
  ): void {
    const params = computeTreadDustParams(speed, angularVel, maxSpeed);
    if (params.active) {
      this.emitAccum += dt * params.emitRatePerSec;
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const fwdX = -sinY;
      const fwdZ = -cosY;
      const rightX = cosY;
      const rightZ = -sinY;
      const rearDir = speed >= 0 ? -1 : 1;

      while (this.emitAccum >= 1) {
        this.emitAccum -= 1;
        const sideSign = this.cursor % 2 === 0 ? -1 : 1;
        const sideOffset = sideSign * 1.34;
        // Emit cleanly behind the outer rear (or front in reverse) edge of each track
        const rearOffset = rearDir * 2.55;
        const px = tankX + fwdX * rearOffset + rightX * sideOffset;
        const pz = tankZ + fwdZ * rearOffset + rightZ * sideOffset;
        const py = tankY + 0.34;
        const jitterLat = sideSign * 0.45 + Math.sin(this.cursor * 1.9) * 0.55;
        this.spawn(
          px,
          py,
          pz,
          fwdX * rearDir * params.backSpeed + rightX * jitterLat,
          params.liftSpeed + (this.cursor % 3) * 0.25,
          fwdZ * rearDir * params.backSpeed + rightZ * jitterLat,
          params.baseScale,
          params.lifeSec,
        );
      }
    } else {
      this.emitAccum = 0;
    }

    let anyDirty = false;
    for (let i = 0; i < POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const t = p.age / p.life;
      p.vy -= 2.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const drag = Math.pow(0.93, Math.max(0.25, dt * 60));
      p.vx *= drag;
      p.vz *= drag;

      // Swell upward behind the treads, then fade smoothly down to zero
      const scale = p.baseScale * (0.62 + t * 1.48) * Math.sin((1 - t) * Math.PI * 0.5);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(t * 1.4, i * 0.5, t * 0.9);
      _dummy.scale.setScalar(Math.max(0.001, scale));
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }

    if (anyDirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public clear(): void {
    this.emitAccum = 0;
    _dummy.position.set(0, -100, 0);
    _dummy.scale.setScalar(0.001);
    _dummy.quaternion.identity();
    _dummy.updateMatrix();
    for (let i = 0; i < POOL_SIZE; i++) {
      this.particles[i].active = false;
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
