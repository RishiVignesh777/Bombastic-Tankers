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
  const flashMat = new THREE.MeshBasicMaterial({
    color: '#ffcf6e',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  disposables.push(
    oliveArmorMat,
    oliveDarkMat,
    treadMat,
    gunmetalMat,
    dustTrimMat,
    flashMat,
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

  // Muzzle flash cone + core glow at tip
  const flashGeo = new THREE.ConeGeometry(0.45, 1.35, 10);
  flashGeo.rotateX(-Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
  muzzleFlash.position.set(0, 0.02, -4.45);
  muzzleFlash.visible = false;
  barrelAssembly.add(muzzleFlash);
  disposables.push(mantletGeo, barrelGeo, evacuatorGeo, muzzleGeo, flashGeo);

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

      if (flashIntensity > 0.02) {
        muzzleFlash.visible = true;
        flashMat.opacity = Math.min(1, flashIntensity);
        const s = 0.7 + flashIntensity * 0.65;
        muzzleFlash.scale.set(s, s, 0.8 + flashIntensity * 0.6);
      } else {
        muzzleFlash.visible = false;
      }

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
