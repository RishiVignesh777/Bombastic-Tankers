import * as THREE from 'three';
import { EnemyTankState } from './physics';

const _muzzlePos = new THREE.Vector3();
const _muzzleQuat = new THREE.Quaternion();

export interface EnemyTankRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  turretGroup: THREE.Group;
  barrelAssembly: THREE.Group;
  syncFromState: (state: EnemyTankState) => void;
  getMuzzlePose: (outPos: THREE.Vector3, outDir: THREE.Vector3) => void;
  dispose: () => void;
}

function createEnemyShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.14,
    size * 0.5,
    size * 0.5,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(20, 17, 11, 0.72)');
  grad.addColorStop(0.55, 'rgba(20, 17, 11, 0.34)');
  grad.addColorStop(1, 'rgba(20, 17, 11, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds an AI enemy tank rig with independent rotating turret, elevating/recoiling barrel,
 * rotating road wheels, muzzle flash, firing telegraph optic, and hit/destruction feedback.
 * Styled in desert tan-ochre + umber + crimson-orange recognition trim to contrast with the
 * player's olive tank and clearly telegraph Front / Side / Rear armor arcs.
 */
export function buildEnemyTankRig(
  tiltSign = 1,
  isHvt = false,
  faction: 'enemy' | 'ally' = 'enemy',
): EnemyTankRig {
  const isAlly = faction === 'ally';
  const root = new THREE.Group();
  root.name = isAlly
    ? 'ally-tank-root'
    : isHvt
      ? 'enemy-hvt-tank-root'
      : 'enemy-tank-root';

  const chassisGroup = new THREE.Group();
  chassisGroup.name = isAlly ? 'ally-tank-chassis' : 'enemy-tank-chassis';
  root.add(chassisGroup);

  const turretGroup = new THREE.Group();
  turretGroup.name = isAlly ? 'ally-tank-turret' : 'enemy-tank-turret';
  turretGroup.position.set(0, 0, -0.05);
  chassisGroup.add(turretGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const wheels: THREE.Mesh[] = [];

  const hullBaseHex = new THREE.Color(
    isAlly ? '#4c6770' : isHvt ? '#4c463e' : '#8d6e4e',
  );
  const trimBaseHex = new THREE.Color(
    isAlly ? '#2e4147' : isHvt ? '#2e2b26' : '#6b4c35',
  );
  const insigniaBaseHex = new THREE.Color(
    isAlly ? '#6eb8e6' : isHvt ? '#e6b85c' : '#c75428',
  );
  const gunmetalBaseHex = new THREE.Color('#343531');
  const charredColor = new THREE.Color('#252320');
  const hitFlashColor = new THREE.Color(isAlly ? '#9be0ff' : '#ff6e24');

  const hullMat = new THREE.MeshStandardMaterial({
    color: hullBaseHex,
    roughness: 0.78,
    metalness: 0.16,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimBaseHex,
    roughness: 0.82,
    metalness: 0.14,
  });
  const insigniaMat = new THREE.MeshStandardMaterial({
    color: insigniaBaseHex,
    roughness: 0.66,
    metalness: 0.12,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: gunmetalBaseHex,
    roughness: 0.42,
    metalness: 0.66,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    color: '#252620',
    roughness: 0.92,
    metalness: 0.08,
  });
  const flashMat = new THREE.MeshBasicMaterial({
    color: '#ffcf6e',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const telegraphMat = new THREE.MeshStandardMaterial({
    color: '#4f1e14',
    emissive: '#ff4824',
    emissiveIntensity: 0,
    roughness: 0.35,
    metalness: 0.25,
  });

  disposables.push(
    hullMat,
    trimMat,
    insigniaMat,
    gunmetalMat,
    treadMat,
    flashMat,
    telegraphMat,
  );

  // 1. Sloped Armored Hull (forward = -Z)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.32, 0.34);
  hullShape.lineTo(1.92, 0.34);
  hullShape.lineTo(2.44, 0.78);
  hullShape.lineTo(1.72, 1.2);
  hullShape.lineTo(-2.1, 1.2);
  hullShape.lineTo(-2.44, 0.84);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 2.1,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  hullGeo.translate(0, 0, -1.05);
  hullGeo.rotateY(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  chassisGroup.add(hullMesh);
  disposables.push(hullGeo);

  // 2. Front Glacis Plate & Rear Fuel Drums + Engine Louvers
  const glacisGeo = new THREE.BoxGeometry(1.86, 0.38, 0.22);
  const glacis = new THREE.Mesh(glacisGeo, gunmetalMat);
  glacis.position.set(0, 0.82, -2.22);
  glacis.rotation.x = 0.48;
  glacis.castShadow = true;
  chassisGroup.add(glacis);

  const engineDeckGeo = new THREE.BoxGeometry(1.74, 0.24, 1.4);
  const engineDeck = new THREE.Mesh(engineDeckGeo, trimMat);
  engineDeck.position.set(0, 1.26, 1.32);
  engineDeck.castShadow = true;
  chassisGroup.add(engineDeck);

  const drumGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.88, 12);
  drumGeo.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const drum = new THREE.Mesh(drumGeo, insigniaMat);
    drum.position.set(side * 0.54, 0.92, 2.46);
    drum.castShadow = true;
    chassisGroup.add(drum);
  }
  disposables.push(glacisGeo, engineDeckGeo, drumGeo);

  // 3. Track Sponsons, Side Skirts & Rotating Road Wheels
  const trackShape = new THREE.Shape();
  trackShape.moveTo(-2.2, 0.04);
  trackShape.lineTo(2.2, 0.04);
  trackShape.lineTo(2.52, 0.56);
  trackShape.lineTo(2.22, 0.88);
  trackShape.lineTo(-2.22, 0.88);
  trackShape.lineTo(-2.52, 0.56);
  trackShape.closePath();

  const trackGeo = new THREE.ExtrudeGeometry(trackShape, {
    depth: 0.56,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  trackGeo.translate(0, 0, -0.28);
  trackGeo.rotateY(Math.PI / 2);

  const skirtGeo = new THREE.BoxGeometry(0.68, 0.34, 4.68);
  const sideStripeGeo = new THREE.BoxGeometry(0.08, 0.16, 2.8);
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.44, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.48, 10);
  hubGeo.rotateZ(Math.PI / 2);
  disposables.push(trackGeo, skirtGeo, sideStripeGeo, wheelGeo, hubGeo);

  for (const side of [-1, 1]) {
    const trackX = side * 1.34;
    const trackMesh = new THREE.Mesh(trackGeo, treadMat);
    trackMesh.position.set(trackX, 0, 0);
    trackMesh.castShadow = true;
    trackMesh.receiveShadow = true;
    chassisGroup.add(trackMesh);

    const skirt = new THREE.Mesh(skirtGeo, trimMat);
    skirt.position.set(side * 1.36, 0.88, 0);
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    chassisGroup.add(skirt);

    const sideStripe = new THREE.Mesh(sideStripeGeo, insigniaMat);
    sideStripe.position.set(side * 1.69, 0.89, 0.05);
    chassisGroup.add(sideStripe);

    for (let w = 0; w < 6; w++) {
      const wz = -1.65 + w * 0.66;
      const wheel = new THREE.Mesh(wheelGeo, trimMat);
      wheel.position.set(trackX, 0.32, wz);
      const hub = new THREE.Mesh(hubGeo, gunmetalMat);
      wheel.add(hub);
      chassisGroup.add(wheel);
      wheels.push(wheel);
    }
  }

  // 4. Independent Turret Ring & Angular Combat Turret
  const ringGeo = new THREE.CylinderGeometry(1.04, 1.1, 0.14, 18);
  const turretRing = new THREE.Mesh(ringGeo, gunmetalMat);
  turretRing.position.set(0, 1.24, -0.05);
  chassisGroup.add(turretRing);

  const turretShape = new THREE.Shape();
  turretShape.moveTo(-0.78, 1.02);
  turretShape.lineTo(0.78, 1.02);
  turretShape.lineTo(1.1, 0.12);
  turretShape.lineTo(0.72, -1.08);
  turretShape.lineTo(-0.72, -1.08);
  turretShape.lineTo(-1.1, 0.12);
  turretShape.closePath();

  const turretGeo = new THREE.ExtrudeGeometry(turretShape, {
    depth: 0.64,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  turretGeo.rotateX(Math.PI / 2);
  const turretMesh = new THREE.Mesh(turretGeo, hullMat);
  turretMesh.position.set(0, 1.9, 0);
  turretMesh.castShadow = true;
  turretMesh.receiveShadow = true;
  turretGroup.add(turretMesh);

  const cupolaGeo = new THREE.CylinderGeometry(0.3, 0.35, 0.24, 12);
  const cupola = new THREE.Mesh(cupolaGeo, trimMat);
  cupola.position.set(0.36, 1.98, 0.28);
  cupola.castShadow = true;
  turretGroup.add(cupola);

  const bustleGeo = new THREE.BoxGeometry(1.48, 0.38, 0.44);
  const bustle = new THREE.Mesh(bustleGeo, trimMat);
  bustle.position.set(0, 1.58, 1.18);
  bustle.castShadow = true;
  turretGroup.add(bustle);

  const turretChevronGeo = new THREE.BoxGeometry(1.94, 0.18, 0.95);
  const turretChevron = new THREE.Mesh(turretChevronGeo, insigniaMat);
  turretChevron.position.set(0, 1.6, 0.22);
  turretGroup.add(turretChevron);

  // Aiming telegraph optic on front-left of turret roof
  const opticGeo = new THREE.BoxGeometry(0.28, 0.22, 0.3);
  const optic = new THREE.Mesh(opticGeo, telegraphMat);
  optic.position.set(-0.38, 1.96, -0.78);
  turretGroup.add(optic);

  if (isHvt) {
    // Tall command antenna & gold-amber pennant beacon for immediate silhouette readability
    const mastGeo = new THREE.CylinderGeometry(0.032, 0.045, 2.35, 8);
    const mast = new THREE.Mesh(mastGeo, gunmetalMat);
    mast.position.set(0.62, 3.0, 0.85);
    turretGroup.add(mast);

    const pennantGeo = new THREE.BoxGeometry(0.06, 0.42, 0.88);
    const pennant = new THREE.Mesh(pennantGeo, insigniaMat);
    pennant.position.set(0.62, 3.85, 1.28);
    turretGroup.add(pennant);

    const beaconCapGeo = new THREE.OctahedronGeometry(0.22, 0);
    const beaconCap = new THREE.Mesh(beaconCapGeo, telegraphMat);
    beaconCap.position.set(0.62, 4.25, 0.85);
    turretGroup.add(beaconCap);
    disposables.push(mastGeo, pennantGeo, beaconCapGeo);
  }

  disposables.push(ringGeo, turretGeo, cupolaGeo, bustleGeo, turretChevronGeo, opticGeo);

  // 5. Elevating Barrel Assembly + Recoil Slide + Muzzle Flash
  const barrelAssembly = new THREE.Group();
  barrelAssembly.name = 'enemy-tank-barrel';
  barrelAssembly.position.set(0, 1.56, -1.12);
  turretGroup.add(barrelAssembly);

  const mantletGeo = new THREE.BoxGeometry(0.76, 0.42, 0.52);
  const mantlet = new THREE.Mesh(mantletGeo, trimMat);
  mantlet.position.set(0, 0, -0.04);
  mantlet.castShadow = true;
  barrelAssembly.add(mantlet);

  const recoilGroup = new THREE.Group();
  barrelAssembly.add(recoilGroup);

  const barrelGeo = new THREE.CylinderGeometry(0.088, 0.112, 3.45, 14);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, gunmetalMat);
  barrel.position.set(0, 0.02, -1.75);
  barrel.castShadow = true;
  recoilGroup.add(barrel);

  const muzzleGeo = new THREE.BoxGeometry(0.27, 0.22, 0.34);
  const muzzle = new THREE.Mesh(muzzleGeo, gunmetalMat);
  muzzle.position.set(0, 0.02, -3.48);
  muzzle.castShadow = true;
  recoilGroup.add(muzzle);

  const flashGeo = new THREE.ConeGeometry(0.45, 1.3, 10);
  flashGeo.rotateX(-Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
  muzzleFlash.position.set(0, 0.02, -4.25);
  muzzleFlash.visible = false;
  barrelAssembly.add(muzzleFlash);
  disposables.push(mantletGeo, barrelGeo, muzzleGeo, flashGeo);

  const muzzleTipAnchor = new THREE.Object3D();
  muzzleTipAnchor.position.set(0, 0.02, -3.75);
  barrelAssembly.add(muzzleTipAnchor);

  // 6. Grounding Radial Contact Shadow
  const shadowTex = createEnemyShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(4.4, 6.2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.set(0, 0.03, 0);
  root.add(shadow);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  const flashableMaterials = [
    { mat: hullMat, base: hullBaseHex },
    { mat: trimMat, base: trimBaseHex },
    { mat: insigniaMat, base: insigniaBaseHex },
    { mat: gunmetalMat, base: gunmetalBaseHex },
  ];

  return {
    root,
    chassisGroup,
    turretGroup,
    barrelAssembly,
    syncFromState(state: EnemyTankState) {
      root.position.set(state.x, state.y, state.z);
      root.rotation.set(0, state.yaw, 0);

      const ko = state.koProgress;
      const koEase = ko * (2 - ko);

      chassisGroup.rotation.order = 'YXZ';
      chassisGroup.position.y = -0.22 * koEase;
      chassisGroup.rotation.set(
        state.pitch + 0.06 * koEase,
        0,
        state.roll + tiltSign * 0.12 * koEase,
      );

      turretGroup.rotation.y = state.turretWorldYaw - state.yaw + tiltSign * 0.2 * koEase;
      turretGroup.rotation.z = -tiltSign * 0.05 * koEase;
      barrelAssembly.rotation.x = state.barrelPitch;
      recoilGroup.position.z = state.recoilOffset;

      if (state.flashIntensity > 0.02 && !state.destroyed) {
        muzzleFlash.visible = true;
        flashMat.opacity = Math.min(1, state.flashIntensity);
        const s = 0.7 + state.flashIntensity * 0.6;
        muzzleFlash.scale.set(s, s, 0.8 + state.flashIntensity * 0.55);
      } else {
        muzzleFlash.visible = false;
      }

      if (!state.destroyed && state.telegraphTimer > 0) {
        const pulse = 0.65 + 0.35 * Math.sin(state.telegraphTimer * 28);
        telegraphMat.emissiveIntensity = 1.6 * pulse;
      } else {
        telegraphMat.emissiveIntensity = state.aiMode === 'engage' && !state.destroyed ? 0.35 : 0;
      }

      const baseSpin = -state.trackDistance / 0.24;
      const diffSpin = state.angularVelocity * 0.55;
      for (let i = 0; i < wheels.length; i++) {
        const isLeft = i < 6;
        wheels[i].rotation.x = baseSpin + (isLeft ? diffSpin : -diffSpin);
      }

      const flashRatio = THREE.MathUtils.clamp(state.hitFlashTimer / 0.14, 0, 1);
      for (let i = 0; i < flashableMaterials.length; i++) {
        const entry = flashableMaterials[i];
        entry.mat.color.copy(entry.base).lerp(charredColor, koEase * 0.85);
        entry.mat.emissive.copy(hitFlashColor);
        entry.mat.emissiveIntensity = flashRatio * 0.95;
      }
    },
    getMuzzlePose(outPos: THREE.Vector3, outDir: THREE.Vector3) {
      root.updateMatrixWorld(true);
      muzzleTipAnchor.getWorldPosition(_muzzlePos);
      barrelAssembly.getWorldQuaternion(_muzzleQuat);
      outPos.copy(_muzzlePos);
      outDir.set(0, 0, -1).applyQuaternion(_muzzleQuat).normalize();
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * Builds an enemy self-propelled howitzer / artillery rig with rear recoil spades,
 * open-top armored gun shield, heavy elevated howitzer barrel, and barrage telegraph beacon.
 */
export function buildArtilleryRig(tiltSign = 1): EnemyTankRig {
  const root = new THREE.Group();
  root.name = 'enemy-artillery-root';

  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'enemy-artillery-chassis';
  root.add(chassisGroup);

  const turretGroup = new THREE.Group();
  turretGroup.name = 'enemy-artillery-turret';
  turretGroup.position.set(0, 0, 0.25);
  chassisGroup.add(turretGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const wheels: THREE.Mesh[] = [];

  const hullBaseHex = new THREE.Color('#7a6246');
  const trimBaseHex = new THREE.Color('#5a4230');
  const insigniaBaseHex = new THREE.Color('#d44d24');
  const gunmetalBaseHex = new THREE.Color('#30322e');
  const charredColor = new THREE.Color('#252320');
  const hitFlashColor = new THREE.Color('#ff6e24');

  const hullMat = new THREE.MeshStandardMaterial({
    color: hullBaseHex,
    roughness: 0.8,
    metalness: 0.16,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimBaseHex,
    roughness: 0.84,
    metalness: 0.14,
  });
  const insigniaMat = new THREE.MeshStandardMaterial({
    color: insigniaBaseHex,
    roughness: 0.65,
    metalness: 0.12,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: gunmetalBaseHex,
    roughness: 0.44,
    metalness: 0.65,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    color: '#252620',
    roughness: 0.92,
    metalness: 0.08,
  });
  const flashMat = new THREE.MeshBasicMaterial({
    color: '#ffcf6e',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const telegraphMat = new THREE.MeshStandardMaterial({
    color: '#4f1b10',
    emissive: '#ff4824',
    emissiveIntensity: 0,
    roughness: 0.3,
    metalness: 0.25,
  });

  disposables.push(
    hullMat,
    trimMat,
    insigniaMat,
    gunmetalMat,
    treadMat,
    flashMat,
    telegraphMat,
  );

  // 1. Wide Artillery Carriage Hull + Front Engine Deck
  const hullGeo = new THREE.BoxGeometry(2.3, 0.78, 4.7);
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.position.set(0, 0.78, 0);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  chassisGroup.add(hullMesh);

  const hoodGeo = new THREE.BoxGeometry(1.9, 0.34, 1.55);
  const hoodMesh = new THREE.Mesh(hoodGeo, trimMat);
  hoodMesh.position.set(0, 1.24, -1.45);
  hoodMesh.castShadow = true;
  chassisGroup.add(hoodMesh);

  // Twin rear stabilizing recoil spades anchored behind carriage
  const spadeArmGeo = new THREE.BoxGeometry(0.24, 0.22, 1.1);
  const spadeBladeGeo = new THREE.BoxGeometry(0.56, 0.42, 0.14);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(spadeArmGeo, gunmetalMat);
    arm.position.set(side * 0.72, 0.48, 2.55);
    arm.rotation.x = 0.45;
    arm.castShadow = true;
    chassisGroup.add(arm);

    const blade = new THREE.Mesh(spadeBladeGeo, trimMat);
    blade.position.set(side * 0.72, 0.24, 2.98);
    blade.rotation.x = -0.35;
    blade.castShadow = true;
    chassisGroup.add(blade);
  }
  disposables.push(hullGeo, hoodGeo, spadeArmGeo, spadeBladeGeo);

  // 2. Tracks & Road Wheels
  const trackGeo = new THREE.BoxGeometry(0.54, 0.72, 4.85);
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.46, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.5, 10);
  hubGeo.rotateZ(Math.PI / 2);
  disposables.push(trackGeo, wheelGeo, hubGeo);

  for (const side of [-1, 1]) {
    const trackX = side * 1.36;
    const trackMesh = new THREE.Mesh(trackGeo, treadMat);
    trackMesh.position.set(trackX, 0.44, 0);
    trackMesh.castShadow = true;
    trackMesh.receiveShadow = true;
    chassisGroup.add(trackMesh);

    for (let w = 0; w < 6; w++) {
      const wz = -1.7 + w * 0.68;
      const wheel = new THREE.Mesh(wheelGeo, trimMat);
      wheel.position.set(trackX, 0.32, wz);
      const hub = new THREE.Mesh(hubGeo, gunmetalMat);
      wheel.add(hub);
      chassisGroup.add(wheel);
      wheels.push(wheel);
    }
  }

  // 3. Open-Top Casemate Gun Shield & Traverse Platform
  const pedGeo = new THREE.CylinderGeometry(0.88, 0.98, 0.28, 16);
  const ped = new THREE.Mesh(pedGeo, gunmetalMat);
  ped.position.set(0, 1.28, 0);
  turretGroup.add(ped);

  const shieldFrontGeo = new THREE.BoxGeometry(2.15, 0.98, 0.18);
  const shieldFront = new THREE.Mesh(shieldFrontGeo, hullMat);
  shieldFront.position.set(0, 1.76, -0.78);
  shieldFront.rotation.x = -0.22;
  shieldFront.castShadow = true;
  shieldFront.receiveShadow = true;
  turretGroup.add(shieldFront);

  const shieldSideGeo = new THREE.BoxGeometry(0.16, 0.88, 1.65);
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(shieldSideGeo, trimMat);
    wing.position.set(side * 1.0, 1.72, -0.02);
    wing.castShadow = true;
    turretGroup.add(wing);
  }

  const stripeGeo = new THREE.BoxGeometry(2.18, 0.2, 0.22);
  const stripe = new THREE.Mesh(stripeGeo, insigniaMat);
  stripe.position.set(0, 1.98, -0.82);
  stripe.rotation.x = -0.22;
  turretGroup.add(stripe);

  const beaconGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.26, 10);
  const beacon = new THREE.Mesh(beaconGeo, telegraphMat);
  beacon.position.set(-0.78, 2.26, -0.68);
  turretGroup.add(beacon);

  disposables.push(pedGeo, shieldFrontGeo, shieldSideGeo, stripeGeo, beaconGeo);

  // 4. High-Angle Long Howitzer Assembly
  const barrelAssembly = new THREE.Group();
  barrelAssembly.name = 'enemy-artillery-barrel';
  barrelAssembly.position.set(0, 1.68, -0.25);
  turretGroup.add(barrelAssembly);

  const cradleGeo = new THREE.BoxGeometry(0.68, 0.44, 1.15);
  const cradle = new THREE.Mesh(cradleGeo, trimMat);
  cradle.position.set(0, 0, -0.18);
  cradle.castShadow = true;
  barrelAssembly.add(cradle);

  const recoilGroup = new THREE.Group();
  barrelAssembly.add(recoilGroup);

  const barrelGeo = new THREE.CylinderGeometry(0.125, 0.16, 4.15, 14);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, gunmetalMat);
  barrel.position.set(0, 0.04, -2.15);
  barrel.castShadow = true;
  recoilGroup.add(barrel);

  const muzzleGeo = new THREE.CylinderGeometry(0.21, 0.16, 0.42, 12);
  muzzleGeo.rotateX(Math.PI / 2);
  const muzzle = new THREE.Mesh(muzzleGeo, gunmetalMat);
  muzzle.position.set(0, 0.04, -4.25);
  muzzle.castShadow = true;
  recoilGroup.add(muzzle);

  const flashGeo = new THREE.ConeGeometry(0.62, 1.65, 10);
  flashGeo.rotateX(-Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
  muzzleFlash.position.set(0, 0.04, -5.15);
  muzzleFlash.visible = false;
  barrelAssembly.add(muzzleFlash);
  disposables.push(cradleGeo, barrelGeo, muzzleGeo, flashGeo);

  const muzzleTipAnchor = new THREE.Object3D();
  muzzleTipAnchor.position.set(0, 0.04, -4.5);
  barrelAssembly.add(muzzleTipAnchor);

  // 5. Contact Shadow
  const shadowTex = createEnemyShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(4.6, 6.4);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.set(0, 0.03, 0.15);
  root.add(shadow);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  const flashableMaterials = [
    { mat: hullMat, base: hullBaseHex },
    { mat: trimMat, base: trimBaseHex },
    { mat: insigniaMat, base: insigniaBaseHex },
    { mat: gunmetalMat, base: gunmetalBaseHex },
  ];

  return {
    root,
    chassisGroup,
    turretGroup,
    barrelAssembly,
    syncFromState(state: EnemyTankState) {
      root.position.set(state.x, state.y, state.z);
      root.rotation.set(0, state.yaw, 0);

      const ko = state.koProgress;
      const koEase = ko * (2 - ko);

      chassisGroup.rotation.order = 'YXZ';
      chassisGroup.position.y = -0.22 * koEase;
      chassisGroup.rotation.set(
        state.pitch + 0.05 * koEase,
        0,
        state.roll + tiltSign * 0.1 * koEase,
      );

      turretGroup.rotation.y = state.turretWorldYaw - state.yaw + tiltSign * 0.15 * koEase;
      turretGroup.rotation.z = -tiltSign * 0.04 * koEase;
      barrelAssembly.rotation.x = state.barrelPitch * (1 - koEase * 0.65);
      recoilGroup.position.z = state.recoilOffset;

      if (state.flashIntensity > 0.02 && !state.destroyed) {
        muzzleFlash.visible = true;
        flashMat.opacity = Math.min(1, state.flashIntensity);
        const s = 0.8 + state.flashIntensity * 0.7;
        muzzleFlash.scale.set(s, s, 0.9 + state.flashIntensity * 0.6);
      } else {
        muzzleFlash.visible = false;
      }

      if (!state.destroyed && state.telegraphTimer > 0) {
        const pulse = 0.6 + 0.4 * Math.sin(state.telegraphTimer * 26);
        telegraphMat.emissiveIntensity = 1.85 * pulse;
      } else {
        telegraphMat.emissiveIntensity = state.aiMode === 'engage' && !state.destroyed ? 0.45 : 0;
      }

      const baseSpin = -state.trackDistance / 0.24;
      const diffSpin = state.angularVelocity * 0.55;
      for (let i = 0; i < wheels.length; i++) {
        const isLeft = i < 6;
        wheels[i].rotation.x = baseSpin + (isLeft ? diffSpin : -diffSpin);
      }

      const flashRatio = THREE.MathUtils.clamp(state.hitFlashTimer / 0.14, 0, 1);
      for (let i = 0; i < flashableMaterials.length; i++) {
        const entry = flashableMaterials[i];
        entry.mat.color.copy(entry.base).lerp(charredColor, koEase * 0.85);
        entry.mat.emissive.copy(hitFlashColor);
        entry.mat.emissiveIntensity = flashRatio * 0.95;
      }
    },
    getMuzzlePose(outPos: THREE.Vector3, outDir: THREE.Vector3) {
      root.updateMatrixWorld(true);
      muzzleTipAnchor.getWorldPosition(_muzzlePos);
      barrelAssembly.getWorldQuaternion(_muzzleQuat);
      outPos.copy(_muzzlePos);
      outDir.set(0, 0, -1).applyQuaternion(_muzzleQuat).normalize();
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

