import * as THREE from 'three';
import { PracticeTargetState } from './physics';

export interface PracticeTargetRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  syncFromState: (state: PracticeTargetState) => void;
  dispose: () => void;
}

function createTargetShadowTexture(): THREE.CanvasTexture {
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
 * Builds a stationary armored practice target dummy with clear visual cues
 * distinguishing Front (sloped glacis + dummy gun stub), Side (orange range skirt bands),
 * and Rear (recessed louver vents + fuel drum) armor arcs.
 */
export function buildPracticeTargetRig(tiltSign = 1): PracticeTargetRig {
  const root = new THREE.Group();
  root.name = 'practice-target-root';

  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'practice-target-body';
  root.add(bodyGroup);

  const disposables: Array<{ dispose: () => void }> = [];

  const hullBaseHex = new THREE.Color('#787361');
  const turretBaseHex = new THREE.Color('#8e7a53');
  const stripeBaseHex = new THREE.Color('#c2612b');
  const darkMetalBaseHex = new THREE.Color('#343630');
  const charredColor = new THREE.Color('#272522');
  const hitFlashColor = new THREE.Color('#ff6e24');

  const hullMat = new THREE.MeshStandardMaterial({
    color: hullBaseHex,
    roughness: 0.78,
    metalness: 0.18,
  });
  const turretMat = new THREE.MeshStandardMaterial({
    color: turretBaseHex,
    roughness: 0.76,
    metalness: 0.16,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: stripeBaseHex,
    roughness: 0.68,
    metalness: 0.12,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: darkMetalBaseHex,
    roughness: 0.72,
    metalness: 0.42,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    color: '#23241f',
    roughness: 0.92,
    metalness: 0.08,
  });
  disposables.push(hullMat, turretMat, stripeMat, darkMetalMat, treadMat);

  // 1. Sloped Armored Hull Silhouette (ExtrudeGeometry, forward = -Z)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.35, 0.34);
  hullShape.lineTo(1.95, 0.34);
  hullShape.lineTo(2.45, 0.78);
  hullShape.lineTo(1.75, 1.2);
  hullShape.lineTo(-2.12, 1.2);
  hullShape.lineTo(-2.45, 0.84);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 2.15,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  hullGeo.translate(0, 0, -1.075);
  hullGeo.rotateY(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);
  disposables.push(hullGeo);

  // 2. Twin Track Sponsons & High-Visibility Side Armor Range Bands
  const sponsonGeo = new THREE.BoxGeometry(0.6, 0.72, 4.75);
  const sideBandGeo = new THREE.BoxGeometry(0.1, 0.3, 3.15);
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.44, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  disposables.push(sponsonGeo, sideBandGeo, wheelGeo);

  for (const side of [-1, 1]) {
    const sponson = new THREE.Mesh(sponsonGeo, treadMat);
    sponson.position.set(side * 1.38, 0.46, 0);
    sponson.castShadow = true;
    sponson.receiveShadow = true;
    bodyGroup.add(sponson);

    const band = new THREE.Mesh(sideBandGeo, stripeMat);
    band.position.set(side * 1.7, 0.86, 0.05);
    band.castShadow = true;
    bodyGroup.add(band);

    for (let w = 0; w < 5; w++) {
      const wheel = new THREE.Mesh(wheelGeo, darkMetalMat);
      wheel.position.set(side * 1.4, 0.28, -1.6 + w * 0.8);
      bodyGroup.add(wheel);
    }
  }

  // 3. Front Glacis Reinforcement Plate (marks Front armor clearly at -Z)
  const frontPlateGeo = new THREE.BoxGeometry(1.9, 0.42, 0.24);
  const frontPlate = new THREE.Mesh(frontPlateGeo, darkMetalMat);
  frontPlate.position.set(0, 0.84, -2.26);
  frontPlate.rotation.x = 0.46;
  frontPlate.castShadow = true;
  bodyGroup.add(frontPlate);
  disposables.push(frontPlateGeo);

  // 4. Rear Engine Louvers & Twin Fuel Drums (marks Rear weak-point at +Z)
  const rearDeckGeo = new THREE.BoxGeometry(1.72, 0.22, 1.3);
  const rearDeck = new THREE.Mesh(rearDeckGeo, darkMetalMat);
  rearDeck.position.set(0, 1.24, 1.45);
  rearDeck.castShadow = true;
  bodyGroup.add(rearDeck);

  const drumGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.92, 12);
  drumGeo.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const drum = new THREE.Mesh(drumGeo, stripeMat);
    drum.position.set(side * 0.54, 0.92, 2.48);
    drum.castShadow = true;
    bodyGroup.add(drum);
  }
  disposables.push(rearDeckGeo, drumGeo);

  // 5. Practice Turret Housing + Range Orange Bullseye Stripe
  const turretGroup = new THREE.Group();
  turretGroup.position.set(0, 1.24, -0.1);
  bodyGroup.add(turretGroup);

  const turretGeo = new THREE.BoxGeometry(1.88, 0.68, 2.15);
  const turretMesh = new THREE.Mesh(turretGeo, turretMat);
  turretMesh.position.set(0, 0.34, 0);
  turretMesh.castShadow = true;
  turretMesh.receiveShadow = true;
  turretGroup.add(turretMesh);

  const turretStripeGeo = new THREE.BoxGeometry(1.94, 0.2, 1.35);
  const turretStripe = new THREE.Mesh(turretStripeGeo, stripeMat);
  turretStripe.position.set(0, 0.36, 0.12);
  turretGroup.add(turretStripe);

  const cupolaGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.22, 10);
  const cupola = new THREE.Mesh(cupolaGeo, darkMetalMat);
  cupola.position.set(-0.42, 0.78, 0.36);
  cupola.castShadow = true;
  turretGroup.add(cupola);
  disposables.push(turretGeo, turretStripeGeo, cupolaGeo);

  // 6. Front Dummy Cannon Stub + Mantlet (points toward -Z)
  const mantletGeo = new THREE.BoxGeometry(0.74, 0.38, 0.42);
  const mantlet = new THREE.Mesh(mantletGeo, darkMetalMat);
  mantlet.position.set(0, 0.34, -1.16);
  mantlet.castShadow = true;
  turretGroup.add(mantlet);

  const stubGeo = new THREE.CylinderGeometry(0.11, 0.13, 2.15, 10);
  stubGeo.rotateX(Math.PI / 2);
  const stub = new THREE.Mesh(stubGeo, darkMetalMat);
  stub.position.set(0, 0.34, -2.22);
  stub.castShadow = true;
  turretGroup.add(stub);
  disposables.push(mantletGeo, stubGeo);

  // 7. Grounding Radial Contact Shadow
  const shadowTex = createTargetShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(4.5, 6.2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.set(0, 0.03, 0);
  root.add(shadow);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  const flashableMaterials = [
    { mat: hullMat, base: hullBaseHex },
    { mat: turretMat, base: turretBaseHex },
    { mat: stripeMat, base: stripeBaseHex },
    { mat: darkMetalMat, base: darkMetalBaseHex },
  ];

  return {
    root,
    bodyGroup,
    syncFromState(state: PracticeTargetState) {
      root.position.set(state.x, state.y, state.z);
      root.rotation.set(0, state.yaw, 0);

      // Ease KO slump animation when destroyed
      const ko = state.koProgress;
      const koEase = ko * (2 - ko);
      bodyGroup.position.y = -0.22 * koEase;
      bodyGroup.rotation.z = tiltSign * 0.13 * koEase;
      bodyGroup.rotation.x = 0.07 * koEase;
      turretGroup.rotation.y = tiltSign * 0.24 * koEase;
      turretGroup.rotation.z = -tiltSign * 0.06 * koEase;

      const flashRatio = THREE.MathUtils.clamp(state.hitFlashTimer / 0.14, 0, 1);
      for (let i = 0; i < flashableMaterials.length; i++) {
        const entry = flashableMaterials[i];
        entry.mat.color.copy(entry.base).lerp(charredColor, koEase * 0.85);
        entry.mat.emissive.copy(hitFlashColor);
        entry.mat.emissiveIntensity = flashRatio * 0.95;
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
