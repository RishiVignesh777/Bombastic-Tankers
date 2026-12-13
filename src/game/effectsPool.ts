import * as THREE from 'three';
import { ShellImpact, ShellState } from './physics';

const MAX_SHELLS = 16;
const IMPACT_POOL_SIZE = 48;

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

const _dummy = new THREE.Object3D();
const _velDir = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

/**
 * Zero-GC pooled renderer for visible flying cannon tracer shells and
 * terrain/rock impact dust bursts.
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

  constructor() {
    this.shells = Array.from({ length: MAX_SHELLS }, () => ({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      maxAge: 4,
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

    // Impact dust & debris puffs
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
  }

  public spawnImpactBurst(impact: ShellImpact): void {
    const count = impact.hitType === 'obstacle' ? 12 : 14;
    for (let i = 0; i < count; i++) {
      const p = this.impactParticles[this.impactCursor];
      this.impactCursor = (this.impactCursor + 1) % IMPACT_POOL_SIZE;
      const angle = (i / count) * Math.PI * 2 + (this.impactCursor % 5) * 0.25;
      const horiz = 2.5 + ((i * 7) % 5) * 1.1;
      p.active = true;
      p.x = impact.x + Math.cos(angle) * 0.35;
      p.y = impact.y + 0.25;
      p.z = impact.z + Math.sin(angle) * 0.35;
      p.vx = Math.cos(angle) * horiz;
      p.vy = 4.2 + ((i * 3) % 4) * 1.4;
      p.vz = Math.sin(angle) * horiz;
      p.age = 0;
      p.life = 0.55 + (i % 4) * 0.14;
      p.baseScale = 0.75 + (i % 3) * 0.42;
    }
  }

  public syncVisuals(dt: number): void {
    // 1. Update active tracer shells
    for (let i = 0; i < MAX_SHELLS; i++) {
      const s = this.shells[i];
      if (!s.active) {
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
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.shellMesh.setMatrixAt(i, _dummy.matrix);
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
  }

  public clearAll(): void {
    for (const s of this.shells) s.active = false;
    for (const p of this.impactParticles) p.active = false;
    this.syncVisuals(0);
  }

  public dispose(): void {
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.impactGeo.dispose();
    this.impactMat.dispose();
  }
}
