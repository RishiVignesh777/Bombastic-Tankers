import * as THREE from 'three';

const POOL_SIZE = 72;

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

const _dummy = new THREE.Object3D();

/**
 * Zero-GC InstancedMesh ring buffer for subtle desert tread dust puffs.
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
      color: '#cbb289',
      roughness: 0.98,
      metalness: 0.0,
      transparent: true,
      opacity: 0.42,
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

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, scale: number): void {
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
    p.life = 0.65 + (this.cursor % 5) * 0.08;
    p.baseScale = scale;
  }

  public update(
    dt: number,
    tankX: number,
    tankY: number,
    tankZ: number,
    yaw: number,
    speed: number,
    angularVel: number,
  ): void {
    const activity = Math.min(1, (Math.abs(speed) + Math.abs(angularVel) * 2.8) / 10);
    if (activity > 0.14) {
      this.emitAccum += dt * activity * 24;
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const fwdX = -sinY;
      const fwdZ = -cosY;
      const rightX = cosY;
      const rightZ = -sinY;
      const rearDir = speed >= 0 ? -1 : 1;

      while (this.emitAccum >= 1) {
        this.emitAccum -= 1;
        const side = this.cursor % 2 === 0 ? -1.32 : 1.32;
        const rearOffset = rearDir * 2.05;
        const px = tankX + fwdX * rearOffset + rightX * side;
        const pz = tankZ + fwdZ * rearOffset + rightZ * side;
        const py = tankY + 0.25;
        this.spawn(
          px,
          py,
          pz,
          -fwdX * speed * 0.12 + (Math.sin(this.cursor * 1.7) * 0.6),
          0.95 + activity * 0.65,
          -fwdZ * speed * 0.12 + (Math.cos(this.cursor * 2.3) * 0.6),
          0.55 + activity * 0.55,
        );
      }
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
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.96;
      p.vz *= 0.96;

      // Expand then shrink out at end of life
      const scale = p.baseScale * (0.65 + t * 1.35) * Math.sin((1 - t) * Math.PI * 0.5);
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

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
