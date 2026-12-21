import * as THREE from 'three';

const _eyePos = new THREE.Vector3();
const _lookPos = new THREE.Vector3();
const _muzzlePos = new THREE.Vector3();
const _muzzleQuat = new THREE.Quaternion();

export interface PlayerTankRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  turretGroup: THREE.Group;
  barrelAssembly: THREE.Group;
  wheels: THREE.Mesh[];
  updateFromState: (
    x: number,
    y: number,
    z: number,
    yaw: number,
    turretWorldYaw: number,
    barrelPitch: number,
    pitch: number,
    roll: number,
    trackDistance: number,
    turnVelocity: number,
    recoilOffset?: number,
    flashIntensity?: number,
  ) => void;
  getGunnerSightPose: (outEye: THREE.Vector3, outLook: THREE.Vector3) => void;
  getMuzzlePose: (outPos: THREE.Vector3, outDir: THREE.Vector3) => void;
  dispose: () => void;
}

function createContactShadowTexture(): THREE.CanvasTexture {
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
  grad.addColorStop(0, 'rgba(22, 18, 12, 0.72)');
  grad.addColorStop(0.55, 'rgba(22, 18, 12, 0.34)');
  grad.addColorStop(1, 'rgba(22, 18, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface MuzzleFlashEnvelope {
  visible: boolean;
  coreOpacity: number;
  outerOpacity: number;
  sideScale: number;
  forwardScale: number;
  discScale: number;
}

/**
 * Pure intensity-to-geometry envelope for the main gun muzzle flash.
 */
export function computeMuzzleFlashEnvelope(intensity: number): MuzzleFlashEnvelope {
  const peak = Math.max(0, Math.min(1, intensity));
  if (peak <= 0.02) {
    return {
      visible: false,
      coreOpacity: 0,
      outerOpacity: 0,
      sideScale: 0,
      forwardScale: 0,
      discScale: 0,
    };
  }
  return {
    visible: true,
    coreOpacity: Math.pow(peak, 0.65),
    outerOpacity: Math.pow(peak, 0.92),
    sideScale: 0.72 + peak * 0.58,
    forwardScale: 0.76 + peak * 0.64,
    discScale: 0.78 + peak * 0.52,
  };
}

function createMuzzleStarburstTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Soft incandescent radial core
  const baseGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.48);
  baseGrad.addColorStop(0, 'rgba(255, 252, 232, 1)');
  baseGrad.addColorStop(0.22, 'rgba(255, 214, 102, 0.92)');
  baseGrad.addColorStop(0.5, 'rgba(255, 130, 32, 0.42)');
  baseGrad.addColorStop(1, 'rgba(255, 92, 12, 0)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle tapered directional spikes for a crisp starburst silhouette
  ctx.save();
  ctx.translate(cx, cy);
  const spikeCount = 8;
  for (let i = 0; i < spikeCount; i++) {
    const angle = (i / spikeCount) * Math.PI * 2 + (i % 2 === 0 ? 0 : 0.14);
    const len = i % 2 === 0 ? size * 0.47 : size * 0.34;
    const width = i % 2 === 0 ? 18 : 12;
    ctx.save();
    ctx.rotate(angle);
    const spikeGrad = ctx.createLinearGradient(0, 0, len, 0);
    spikeGrad.addColorStop(0, 'rgba(255, 248, 210, 0.9)');
    spikeGrad.addColorStop(0.45, 'rgba(255, 185, 68, 0.52)');
    spikeGrad.addColorStop(1, 'rgba(255, 105, 18, 0)');
    ctx.fillStyle = spikeGrad;
    ctx.beginPath();
    ctx.moveTo(0, -width * 0.5);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, width * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMuzzlePlumeTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const cy = height * 0.5;

  // Soft outer amber-orange flame envelope tapering rightward away from muzzle tip (x=0)
  const bodyGrad = ctx.createRadialGradient(
    width * 0.14,
    cy,
    4,
    width * 0.42,
    cy,
    width * 0.56,
  );
  bodyGrad.addColorStop(0, 'rgba(255, 250, 224, 1)');
  bodyGrad.addColorStop(0.22, 'rgba(255, 212, 82, 0.96)');
  bodyGrad.addColorStop(0.52, 'rgba(255, 118, 18, 0.78)');
  bodyGrad.addColorStop(0.82, 'rgba(218, 62, 10, 0.25)');
  bodyGrad.addColorStop(1, 'rgba(180, 38, 6, 0)');

  ctx.save();
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(0, cy - height * 0.16);
  ctx.quadraticCurveTo(width * 0.28, cy - height * 0.44, width * 0.96, cy);
  ctx.quadraticCurveTo(width * 0.28, cy + height * 0.44, 0, cy + height * 0.16);
  ctx.closePath();
  ctx.fill();

  // Inner bright golden-white core tongue
  const coreGrad = ctx.createLinearGradient(0, cy, width * 0.62, cy);
  coreGrad.addColorStop(0, 'rgba(255, 255, 240, 0.98)');
  coreGrad.addColorStop(0.35, 'rgba(255, 234, 132, 0.85)');
  coreGrad.addColorStop(0.75, 'rgba(255, 154, 34, 0.35)');
  coreGrad.addColorStop(1, 'rgba(255, 120, 20, 0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.moveTo(0, cy - height * 0.1);
  ctx.quadraticCurveTo(width * 0.22, cy - height * 0.24, width * 0.64, cy);
  ctx.quadraticCurveTo(width * 0.22, cy + height * 0.24, 0, cy + height * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the composite geometric player tank with an independently rotating
 * turret + elevating/recoiling barrel assembly, muzzle flash, and sight anchors.
 */
export function buildPlayerTankRig(): PlayerTankRig {
  const root = new THREE.Group();
  root.name = 'player-tank-root';

  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'player-tank-chassis';
  root.add(chassisGroup);

  const turretGroup = new THREE.Group();
  turretGroup.name = 'player-tank-turret';
  turretGroup.position.set(0, 0, -0.05);
  chassisGroup.add(turretGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const wheels: THREE.Mesh[] = [];

  const oliveArmorMat = new THREE.MeshStandardMaterial({
    color: '#5a6643',
    roughness: 0.76,
    metalness: 0.18,
  });
  const oliveDarkMat = new THREE.MeshStandardMaterial({
    color: '#465035',
    roughness: 0.82,
    metalness: 0.14,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    color: '#282924',
    roughness: 0.92,
    metalness: 0.08,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: '#393d37',
    roughness: 0.36,
    metalness: 0.75,
  });
  const dustTrimMat = new THREE.MeshStandardMaterial({
    color: '#8e7c5a',
    roughness: 0.88,
    metalness: 0.08,
  });
  const flashCoreMat = new THREE.MeshBasicMaterial({
    color: '#fff9df',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flashPlumeTex = createMuzzlePlumeTexture();
  const flashPlumeMat = new THREE.MeshBasicMaterial({
    map: flashPlumeTex,
    transparent: true,
    opacity: 0,
    blending: THREE.NormalBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flashStarTex = createMuzzleStarburstTexture();
  const flashDiscMat = new THREE.MeshBasicMaterial({
    map: flashStarTex,
    transparent: true,
    opacity: 0,
    blending: THREE.NormalBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  disposables.push(
    oliveArmorMat,
    oliveDarkMat,
    treadMat,
    gunmetalMat,
    dustTrimMat,
    flashCoreMat,
    flashPlumeTex,
    flashPlumeMat,
    flashStarTex,
    flashDiscMat,
  );

  // 1. Primary Silhouette: Sloped Lower Armor Hull
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.35, 0.34);
  hullShape.lineTo(1.95, 0.34);
  hullShape.lineTo(2.45, 0.76);
  hullShape.lineTo(1.75, 1.18);
  hullShape.lineTo(-2.15, 1.18);
  hullShape.lineTo(-2.45, 0.84);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 2.1,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  hullGeo.translate(0, 0, -1.05);
  hullGeo.rotateY(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, oliveArmorMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  chassisGroup.add(hullMesh);
  disposables.push(hullGeo);

  // 2. Rear Engine Deck & Turret Ring Collar
  const engineDeckGeo = new THREE.BoxGeometry(1.75, 0.24, 1.45);
  const engineDeck = new THREE.Mesh(engineDeckGeo, oliveDarkMat);
  engineDeck.position.set(0, 1.26, 1.32);
  engineDeck.castShadow = true;
  engineDeck.receiveShadow = true;
  chassisGroup.add(engineDeck);

  const ringGeo = new THREE.CylinderGeometry(1.06, 1.12, 0.14, 18);
  const turretRing = new THREE.Mesh(ringGeo, gunmetalMat);
  turretRing.position.set(0, 1.24, -0.05);
  chassisGroup.add(turretRing);
  disposables.push(engineDeckGeo, ringGeo);

  // 3. Left & Right Track Belts + Sponson Side Skirts + Road Wheels
  const trackShape = new THREE.Shape();
  trackShape.moveTo(-2.22, 0.04);
  trackShape.lineTo(2.22, 0.04);
  trackShape.lineTo(2.55, 0.56);
  trackShape.lineTo(2.25, 0.88);
  trackShape.lineTo(-2.25, 0.88);
  trackShape.lineTo(-2.55, 0.56);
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

  const skirtGeo = new THREE.BoxGeometry(0.68, 0.36, 4.75);
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.44, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.49, 10);
  hubGeo.rotateZ(Math.PI / 2);
  disposables.push(trackGeo, skirtGeo, wheelGeo, hubGeo);

  for (const side of [-1, 1]) {
    const trackX = side * 1.34;
    const trackMesh = new THREE.Mesh(trackGeo, treadMat);
    trackMesh.position.set(trackX, 0, 0);
    trackMesh.castShadow = true;
    trackMesh.receiveShadow = true;
    chassisGroup.add(trackMesh);

    const skirt = new THREE.Mesh(skirtGeo, oliveDarkMat);
    skirt.position.set(side * 1.36, 0.88, 0);
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    chassisGroup.add(skirt);

    for (let w = 0; w < 6; w++) {
      const wz = -1.65 + w * 0.66;
      const wheel = new THREE.Mesh(wheelGeo, oliveDarkMat);
      wheel.position.set(trackX, 0.32, wz);
      const hub = new THREE.Mesh(hubGeo, dustTrimMat);
      wheel.add(hub);
      chassisGroup.add(wheel);
      wheels.push(wheel);
    }
  }

  // Hull exhausts & front mudflaps
  const exhaustGeo = new THREE.BoxGeometry(0.22, 0.34, 0.22);
  for (const side of [-1, 1]) {
    const exhaust = new THREE.Mesh(exhaustGeo, gunmetalMat);
    exhaust.position.set(side * 0.68, 1.12, 2.26);
    exhaust.rotation.x = -0.22;
    chassisGroup.add(exhaust);
  }

  const mudflapGeo = new THREE.BoxGeometry(0.56, 0.18, 0.22);
  for (const side of [-1, 1]) {
    const mudflap = new THREE.Mesh(mudflapGeo, dustTrimMat);
    mudflap.position.set(side * 1.34, 0.68, -2.48);
    mudflap.rotation.x = 0.35;
    chassisGroup.add(mudflap);
  }
  disposables.push(exhaustGeo, mudflapGeo);

  // 4. Independent Turret Housing
  const turretShape = new THREE.Shape();
  turretShape.moveTo(-0.85, 1.05);
  turretShape.lineTo(0.85, 1.05);
  turretShape.lineTo(1.12, 0.15);
  turretShape.lineTo(0.68, -1.15);
  turretShape.lineTo(-0.68, -1.15);
  turretShape.lineTo(-1.12, 0.15);
  turretShape.closePath();

  const turretGeo = new THREE.ExtrudeGeometry(turretShape, {
    depth: 0.62,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.12,
    bevelSegments: 2,
  });
  turretGeo.rotateX(Math.PI / 2);
  const turretMesh = new THREE.Mesh(turretGeo, oliveArmorMat);
  turretMesh.position.set(0, 1.88, 0);
  turretMesh.castShadow = true;
  turretMesh.receiveShadow = true;
  turretGroup.add(turretMesh);
  disposables.push(turretGeo);

  const cupolaGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.22, 12);
  const cupola = new THREE.Mesh(cupolaGeo, oliveDarkMat);
  cupola.position.set(-0.36, 1.98, 0.27);
  cupola.castShadow = true;
  turretGroup.add(cupola);

  const bustleGeo = new THREE.BoxGeometry(1.42, 0.36, 0.46);
  const bustle = new THREE.Mesh(bustleGeo, oliveDarkMat);
  bustle.position.set(0, 1.56, 1.23);
  bustle.castShadow = true;
  turretGroup.add(bustle);

  const sightBoxGeo = new THREE.BoxGeometry(0.24, 0.18, 0.32);
  const sightBox = new THREE.Mesh(sightBoxGeo, gunmetalMat);
  sightBox.position.set(0.32, 1.98, -0.78);
  sightBox.castShadow = true;
  turretGroup.add(sightBox);

  // Triple-tube tactical smoke discharger banks on turret cheeks
  const smokeBracketGeo = new THREE.BoxGeometry(0.14, 0.16, 0.26);
  const smokeTubeGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.26, 8);
  smokeTubeGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const rack = new THREE.Group();
    rack.position.set(side * 1.08, 1.62, -0.34);
    rack.rotation.set(0.28, side * -0.42, 0);
    const bracket = new THREE.Mesh(smokeBracketGeo, oliveDarkMat);
    rack.add(bracket);
    for (let t = -1; t <= 1; t++) {
      const tube = new THREE.Mesh(smokeTubeGeo, gunmetalMat);
      tube.position.set(side * 0.06, t * 0.055, -0.1);
      tube.rotation.y = side * (t * 0.14);
      tube.rotation.x = 0.16 + Math.abs(t) * 0.08;
      rack.add(tube);
    }
    turretGroup.add(rack);
  }
  disposables.push(cupolaGeo, bustleGeo, sightBoxGeo, smokeBracketGeo, smokeTubeGeo);

  // 5. Elevating Barrel Assembly + Recoil Slide Group
  const barrelAssembly = new THREE.Group();
  barrelAssembly.name = 'player-tank-barrel';
  barrelAssembly.position.set(0, 1.56, -1.15);
  turretGroup.add(barrelAssembly);

  const mantletGeo = new THREE.BoxGeometry(0.76, 0.42, 0.55);
  const mantlet = new THREE.Mesh(mantletGeo, oliveDarkMat);
  mantlet.position.set(0, 0, -0.05);
  mantlet.castShadow = true;
  barrelAssembly.add(mantlet);

  const recoilGroup = new THREE.Group();
  barrelAssembly.add(recoilGroup);

  const barrelGeo = new THREE.CylinderGeometry(0.088, 0.11, 3.65, 14);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, gunmetalMat);
  barrel.position.set(0, 0.02, -1.85);
  barrel.castShadow = true;
  recoilGroup.add(barrel);

  const evacuatorGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.58, 14);
  evacuatorGeo.rotateX(Math.PI / 2);
  const evacuator = new THREE.Mesh(evacuatorGeo, oliveDarkMat);
  evacuator.position.set(0, 0.02, -1.42);
  evacuator.castShadow = true;
  recoilGroup.add(evacuator);

  const muzzleGeo = new THREE.BoxGeometry(0.28, 0.22, 0.36);
  const muzzle = new THREE.Mesh(muzzleGeo, gunmetalMat);
  muzzle.position.set(0, 0.02, -3.68);
  muzzle.castShadow = true;
  recoilGroup.add(muzzle);

  // Multi-layered soft fiery muzzle flash anchored right at the barrel tip
  const muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.name = 'player-muzzle-flash';
  muzzleFlashGroup.position.set(0, 0.02, -3.88);
  muzzleFlashGroup.visible = false;
  barrelAssembly.add(muzzleFlashGroup);

  // Small incandescent core right at the bore exit
  const flashCoreGeo = new THREE.SphereGeometry(0.18, 12, 10);
  const flashCore = new THREE.Mesh(flashCoreGeo, flashCoreMat);
  flashCore.position.set(0, 0, -0.16);
  flashCore.scale.set(1.0, 1.0, 1.8);
  muzzleFlashGroup.add(flashCore);

  // Three crossed longitudinal soft flame plumes pointing along -Z
  const flashFwdGeo = new THREE.PlaneGeometry(1.75, 0.72);
  flashFwdGeo.translate(1.75 * 0.5, 0, 0);
  flashFwdGeo.rotateY(Math.PI / 2);
  const flashFwdGroup = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(flashFwdGeo, flashPlumeMat);
    fin.rotation.z = (i * Math.PI) / 3;
    flashFwdGroup.add(fin);
  }
  muzzleFlashGroup.add(flashFwdGroup);

  // Compact crossed side muzzle-brake vent plumes along -X and +X
  const flashSideGeo = new THREE.PlaneGeometry(1.05, 0.44);
  flashSideGeo.translate(1.05 * 0.5, 0, 0);
  const flashSideGroup = new THREE.Group();
  flashSideGroup.position.set(0, 0, -0.05);
  for (const dir of [-1, 1]) {
    for (const roll of [0, Math.PI / 2]) {
      const vent = new THREE.Mesh(flashSideGeo, flashPlumeMat);
      vent.rotation.order = 'YXZ';
      vent.rotation.y = dir === 1 ? 0 : Math.PI;
      vent.rotation.x = roll;
      flashSideGroup.add(vent);
    }
  }
  muzzleFlashGroup.add(flashSideGroup);

  // Compact feathered starburst disc facing back/forward so Chase & Gunner views read crisply
  const flashDiscGeo = new THREE.PlaneGeometry(1.18, 1.18);
  const flashDisc = new THREE.Mesh(flashDiscGeo, flashDiscMat);
  flashDisc.position.set(0, 0, -0.08);
  muzzleFlashGroup.add(flashDisc);

  let prevFlashIntensity = 0;

  disposables.push(
    mantletGeo,
    barrelGeo,
    evacuatorGeo,
    muzzleGeo,
    flashCoreGeo,
    flashFwdGeo,
    flashSideGeo,
    flashDiscGeo,
  );

  // Muzzle spawn anchor (unchanged by recoil kick so shells fire straight from bore)
  const muzzleTipAnchor = new THREE.Object3D();
  muzzleTipAnchor.position.set(0, 0.02, -3.95);
  barrelAssembly.add(muzzleTipAnchor);

  // 6. Coaxial Gunner Sight Anchors
  const gunnerEyeAnchor = new THREE.Object3D();
  gunnerEyeAnchor.position.set(0.28, 0.42, -0.65);
  barrelAssembly.add(gunnerEyeAnchor);

  const gunnerLookAnchor = new THREE.Object3D();
  gunnerLookAnchor.position.set(0.0, 0.02, -110.0);
  barrelAssembly.add(gunnerLookAnchor);

  // 7. Grounding Radial Contact Shadow Disc beneath chassis
  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(4.4, 6.2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.03, 0);
  root.add(contactShadow);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  return {
    root,
    chassisGroup,
    turretGroup,
    barrelAssembly,
    wheels,
    updateFromState(
      x,
      y,
      z,
      yaw,
      turretWorldYaw,
      barrelPitch,
      pitch,
      roll,
      trackDistance,
      turnVelocity,
      recoilOffset = 0,
      flashIntensity = 0,
    ) {
      root.position.set(x, y, z);
      root.rotation.set(0, yaw, 0);
      chassisGroup.rotation.order = 'YXZ';
      chassisGroup.rotation.set(pitch, 0, roll);

      turretGroup.rotation.y = turretWorldYaw - yaw;
      barrelAssembly.rotation.x = barrelPitch;
      recoilGroup.position.z = recoilOffset;

      const env = computeMuzzleFlashEnvelope(flashIntensity);
      if (env.visible) {
        if (flashIntensity > prevFlashIntensity + 0.15) {
          const jitter = Math.random() * Math.PI * 2;
          flashDisc.rotation.z = jitter;
          flashFwdGroup.rotation.z = jitter * 0.5;
        }
        muzzleFlashGroup.visible = true;
        flashCoreMat.opacity = env.coreOpacity * 0.92;
        flashPlumeMat.opacity = env.outerOpacity * 0.96;
        flashDiscMat.opacity = env.outerOpacity * 0.9;

        flashCore.scale.set(env.sideScale * 0.9, env.sideScale * 0.9, env.forwardScale * 1.65);
        flashFwdGroup.scale.set(env.sideScale, env.sideScale, env.forwardScale);
        flashSideGroup.scale.set(env.sideScale, env.sideScale, env.sideScale);
        flashDisc.scale.set(env.discScale, env.discScale, 1);
      } else {
        muzzleFlashGroup.visible = false;
      }
      prevFlashIntensity = flashIntensity;

      const baseSpin = -trackDistance / 0.24;
      const diffSpin = turnVelocity * 0.55;
      for (let i = 0; i < wheels.length; i++) {
        const isLeft = i < 6;
        wheels[i].rotation.x = baseSpin + (isLeft ? diffSpin : -diffSpin);
      }
    },
    getGunnerSightPose(outEye: THREE.Vector3, outLook: THREE.Vector3) {
      root.updateMatrixWorld(true);
      gunnerEyeAnchor.getWorldPosition(_eyePos);
      gunnerLookAnchor.getWorldPosition(_lookPos);
      outEye.copy(_eyePos);
      outLook.copy(_lookPos);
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
