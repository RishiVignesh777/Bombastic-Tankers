import * as THREE from 'three';

export interface PlayerTankRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  wheels: THREE.Mesh[];
  updateFromState: (
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    roll: number,
    trackDistance: number,
    turnVelocity: number,
  ) => void;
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
 * Builds the composite geometric player tank (11 distinct sub-parts across 3 silhouette scales).
 * Local forward direction is -Z; pivot sits at bottom-center of tracks (y = 0).
 * Turret is fixed to the hull (no independent turret rotation yet).
 */
export function buildPlayerTankRig(): PlayerTankRig {
  const root = new THREE.Group();
  root.name = 'player-tank-root';

  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'player-tank-chassis';
  root.add(chassisGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const wheels: THREE.Mesh[] = [];

  // Materials (varied roughness & metalness across armor, rubber treads, and gunmetal)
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
  disposables.push(oliveArmorMat, oliveDarkMat, treadMat, gunmetalMat, dustTrimMat);

  // 1. Primary Silhouette: Sloped Lower Armor Hull (ExtrudeGeometry side profile -> centered X)
  const hullShape = new THREE.Shape();
  // Side profile in XY where +X maps to -Z (forward) after rotateY(PI/2)
  hullShape.moveTo(-2.35, 0.34); // rear lower
  hullShape.lineTo(1.95, 0.34); // front lower
  hullShape.lineTo(2.45, 0.76); // sloped lower glacis
  hullShape.lineTo(1.75, 1.18); // sloped upper glacis
  hullShape.lineTo(-2.15, 1.18); // top hull deck
  hullShape.lineTo(-2.45, 0.84); // rear angled plate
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

  // 2. Rear Engine Deck & Grille Louvers
  const engineDeckGeo = new THREE.BoxGeometry(1.75, 0.24, 1.45);
  const engineDeck = new THREE.Mesh(engineDeckGeo, oliveDarkMat);
  engineDeck.position.set(0, 1.26, 1.32);
  engineDeck.castShadow = true;
  engineDeck.receiveShadow = true;
  chassisGroup.add(engineDeck);
  disposables.push(engineDeckGeo);

  // 3. Left & Right Track Belts (beveled loop) + Sponson Side Skirts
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

    // Armored side skirt over upper track run
    const skirt = new THREE.Mesh(skirtGeo, oliveDarkMat);
    skirt.position.set(side * 1.36, 0.88, 0);
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    chassisGroup.add(skirt);

    // 6 Road Wheels recessed cleanly inside track belt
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

  // 4. Secondary Read: Fixed Geometric Turret Housing (welded straight ahead)
  const turretShape = new THREE.Shape();
  // Top-down octagonal/sloped armored turret profile
  turretShape.moveTo(-0.85, 1.05); // rear-left
  turretShape.lineTo(0.85, 1.05); // rear-right
  turretShape.lineTo(1.12, 0.15); // mid-right
  turretShape.lineTo(0.68, -1.15); // front-right
  turretShape.lineTo(-0.68, -1.15); // front-left
  turretShape.lineTo(-1.12, 0.15); // mid-left
  turretShape.closePath();

  const turretGeo = new THREE.ExtrudeGeometry(turretShape, {
    depth: 0.62,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.12,
    bevelSegments: 2,
  });
  // Extrude goes along +Z; rotate -PI/2 around X so depth goes +Y, and -Y shape goes -Z
  turretGeo.rotateX(Math.PI / 2);
  const turretMesh = new THREE.Mesh(turretGeo, oliveArmorMat);
  turretMesh.position.set(0, 1.88, -0.05);
  turretMesh.castShadow = true;
  turretMesh.receiveShadow = true;
  chassisGroup.add(turretMesh);
  disposables.push(turretGeo);

  // 5. Gun Mantlet + Main Cannon Barrel + Bore Evacuator + Muzzle Brake (fixed forward, 2.5 deg cant)
  const barrelAssembly = new THREE.Group();
  barrelAssembly.position.set(0, 1.56, -1.2);
  barrelAssembly.rotation.x = 0.045;
  chassisGroup.add(barrelAssembly);

  const mantletGeo = new THREE.BoxGeometry(0.76, 0.42, 0.55);
  const mantlet = new THREE.Mesh(mantletGeo, oliveDarkMat);
  mantlet.position.set(0, 0, -0.05);
  mantlet.castShadow = true;
  barrelAssembly.add(mantlet);

  const barrelGeo = new THREE.CylinderGeometry(0.088, 0.11, 3.65, 14);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, gunmetalMat);
  barrel.position.set(0, 0.02, -1.85);
  barrel.castShadow = true;
  barrelAssembly.add(barrel);

  const evacuatorGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.58, 14);
  evacuatorGeo.rotateX(Math.PI / 2);
  const evacuator = new THREE.Mesh(evacuatorGeo, oliveDarkMat);
  evacuator.position.set(0, 0.02, -1.42);
  evacuator.castShadow = true;
  barrelAssembly.add(evacuator);

  const muzzleGeo = new THREE.BoxGeometry(0.28, 0.22, 0.36);
  const muzzle = new THREE.Mesh(muzzleGeo, gunmetalMat);
  muzzle.position.set(0, 0.02, -3.68);
  muzzle.castShadow = true;
  barrelAssembly.add(muzzle);
  disposables.push(mantletGeo, barrelGeo, evacuatorGeo, muzzleGeo);

  // 6. Accent Details: Commander Cupola, Turret Bustle Stowage, Armored Exhaust Stacks, Mudflaps
  const cupolaGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.22, 12);
  const cupola = new THREE.Mesh(cupolaGeo, oliveDarkMat);
  cupola.position.set(-0.36, 1.98, 0.22);
  cupola.castShadow = true;
  chassisGroup.add(cupola);

  const bustleGeo = new THREE.BoxGeometry(1.42, 0.36, 0.46);
  const bustle = new THREE.Mesh(bustleGeo, oliveDarkMat);
  bustle.position.set(0, 1.56, 1.18);
  bustle.castShadow = true;
  chassisGroup.add(bustle);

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
  disposables.push(cupolaGeo, bustleGeo, exhaustGeo, mudflapGeo);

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
    wheels,
    updateFromState(x, y, z, yaw, pitch, roll, trackDistance, turnVelocity) {
      root.position.set(x, y, z);
      root.rotation.set(0, yaw, 0);
      chassisGroup.rotation.order = 'YXZ';
      chassisGroup.rotation.set(pitch, 0, roll);

      // Spin left/right road wheels from linear travel + differential turn spin
      const baseSpin = -trackDistance / 0.28;
      const diffSpin = turnVelocity * 0.55;
      for (let i = 0; i < wheels.length; i++) {
        const isLeft = i < 6;
        wheels[i].rotation.x = baseSpin + (isLeft ? diffSpin : -diffSpin);
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
