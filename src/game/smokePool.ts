import * as THREE from 'three';
import { SmokeCloudState } from './physics';

const SMOKE_PUFF_COUNT = 84;

interface SmokePuff {
  localX: number;
  localZ: number;
  heightOffset: number;
  phase: number;
  orbitSpeed: number;
  baseScale: number;
  swirlRadius: number;
}

const _dummy = new THREE.Object3D();

/**
 * Zero-GC InstancedMesh billowing tactical smoke screen.
 * Forms a dense, low-lying swirling screen across the cloud's tactical radius
 * while keeping the player tank readable from the elevated third-person chase camera.
 */
export class SmokeScreenPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly puffs: SmokePuff[];
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.MeshStandardMaterial;
  private burstClock = 0;
  private activeVisual = false;

  constructor() {
    this.geo = new THREE.DodecahedronGeometry(1.0, 1);
    this.mat = new THREE.MeshStandardMaterial({
      color: '#cfc8b6',
      roughness: 1.0,
      metalness: 0.0,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, SMOKE_PUFF_COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;

    this.puffs = Array.from({ length: SMOKE_PUFF_COUNT }, (_, i) => {
      // Concentrate smoke into an inner shroud + thick outer screen ring
      // so the tank sits visibly inside a swirling concealment wall.
      const ring = i % 3;
      const goldenAngle = i * 2.3999632;
      const frac =
        ring === 0
          ? 0.36 + ((i % 7) / 7) * 0.18
          : ring === 1
            ? 0.58 + ((i % 5) / 5) * 0.2
            : 0.8 + ((i % 6) / 6) * 0.18;
      const baseScale = ring === 0 ? 1.25 : ring === 1 ? 1.48 : 1.32;
      return {
        localX: Math.cos(goldenAngle) * frac,
        localZ: Math.sin(goldenAngle) * frac,
        heightOffset: ring === 0 ? 0.55 + (i % 4) * 0.22 : 0.72 + (i % 5) * 0.25,
        phase: goldenAngle,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.28 + (i % 5) * 0.06),
        baseScale,
        swirlRadius: 0.55 + (i % 4) * 0.24,
      };
    });

    this.hideAllMatrices();
  }

  private hideAllMatrices(): void {
    _dummy.position.set(0, -100, 0);
    _dummy.scale.setScalar(0.001);
    _dummy.updateMatrix();
    for (let i = 0; i < SMOKE_PUFF_COUNT; i++) {
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public triggerBurst(x: number, y: number, z: number, yaw: number): void {
    this.burstClock = 0;
    this.activeVisual = true;
    this.mesh.visible = true;
    for (let i = 0; i < SMOKE_PUFF_COUNT; i++) {
      this.puffs[i].phase = i * 2.3999632 + yaw * 0.7;
    }
    this.update(
      0.016,
      {
        active: true,
        x,
        y,
        z,
        radius: 9.5,
        age: 0.02,
        duration: 8.0,
      },
      () => y,
    );
  }

  public clear(): void {
    if (!this.activeVisual) return;
    this.activeVisual = false;
    this.burstClock = 0;
    this.mesh.visible = false;
    this.hideAllMatrices();
  }

  public update(
    dt: number,
    cloud: SmokeCloudState,
    getHeight: (x: number, z: number) => number,
  ): void {
    if (!cloud.active) {
      if (this.activeVisual) {
        this.clear();
      }
      return;
    }

    this.activeVisual = true;
    this.mesh.visible = true;
    this.burstClock += dt;

    const lifeNorm = Math.min(1, Math.max(0, cloud.age / Math.max(0.1, cloud.duration)));
    const bloomEnv = Math.min(1, this.burstClock / 0.45);
    const tailFade = lifeNorm > 0.75 ? Math.max(0, 1 - (lifeNorm - 0.75) / 0.25) : 1.0;
    this.mat.opacity = 0.38 * tailFade;

    const spreadScale = cloud.radius * (0.28 + 0.72 * Math.sin(bloomEnv * Math.PI * 0.5));

    for (let i = 0; i < SMOKE_PUFF_COUNT; i++) {
      const p = this.puffs[i];
      const swirlAngle = p.phase + this.burstClock * p.orbitSpeed;
      const px =
        cloud.x +
        p.localX * spreadScale +
        Math.cos(swirlAngle) * p.swirlRadius * bloomEnv;
      const pz =
        cloud.z +
        p.localZ * spreadScale +
        Math.sin(swirlAngle) * p.swirlRadius * bloomEnv;
      const groundY = getHeight(px, pz);
      const lift =
        Math.sin(Math.min(1, this.burstClock * 1.9) * Math.PI * 0.5) * p.heightOffset +
        Math.sin(this.burstClock * 1.4 + p.phase) * 0.22 +
        lifeNorm * 0.45;
      const py = Math.max(cloud.y, groundY) + 0.38 + lift;

      const puffScale =
        p.baseScale *
        (0.5 + 0.5 * bloomEnv) *
        (0.9 + 0.14 * Math.sin(this.burstClock * 2.1 + i)) *
        (0.4 + 0.6 * tailFade);

      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(
        this.burstClock * 0.35 + i * 0.4,
        swirlAngle * 0.6,
        this.burstClock * 0.22 + i * 0.2,
      );
      _dummy.scale.set(puffScale * 1.24, puffScale * 0.76, puffScale * 1.24);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
