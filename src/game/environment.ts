import * as THREE from 'three';
import {
  ARENA_PLAYABLE_RADIUS,
  CRATERS,
  TERRAIN_SEGMENTS,
  TERRAIN_SIZE,
  craterMaskAt,
  groundHeightAt,
} from './terrain';
import { ObstacleCollider, PRACTICE_TARGET_SPAWNS } from './physics';

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates procedural sandy/scrubland grit albedo + grayscale bump textures.
 */
function createDesertTextures(maxAnisotropy: number): {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const rand = mulberry32(4217);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Base neutral-warm grit (white-ish neutral so vertex colors carry palette cleanly)
  aCtx.fillStyle = '#ece6d8';
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle wind-swept sand ripple bands
  for (let y = 0; y < size; y += 4) {
    const wave = Math.sin((y / size) * Math.PI * 12) * 0.5 + 0.5;
    const alpha = 0.03 + wave * 0.04;
    aCtx.fillStyle = `rgba(145, 130, 102, ${alpha.toFixed(3)})`;
    aCtx.fillRect(0, y, size, 2);

    const bVal = Math.round(120 + wave * 24);
    bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bCtx.fillRect(0, y, size, 2);
  }

  // Scattered mineral grit and dry scrub specks
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 2.2;
    const dark = rand() > 0.45;
    aCtx.fillStyle = dark ? 'rgba(92, 82, 64, 0.22)' : 'rgba(255, 250, 238, 0.22)';
    aCtx.fillRect(x, y, r, r);

    const bTone = dark ? 75 : 185;
    bCtx.fillStyle = `rgba(${bTone},${bTone},${bTone},0.35)`;
    bCtx.fillRect(x, y, r, r);
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(44, 44);
  albedoMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(44, 44);
  bumpMap.anisotropy = maxAnisotropy;

  return { albedoMap, bumpMap };
}

/**
 * Builds the rolling desert/scrubland terrain mesh with vertex coloration
 * for ochre flats, olive scrub patches, scorched crater bowls, and rocky rim ridges.
 */
function buildTerrainMesh(maxAnisotropy: number): {
  mesh: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
} {
  const geo = new THREE.PlaneGeometry(
    TERRAIN_SIZE,
    TERRAIN_SIZE,
    TERRAIN_SEGMENTS,
    TERRAIN_SEGMENTS,
  );
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  const ochreSand = new THREE.Color('#c6a777');
  const oliveScrub = new THREE.Color('#8c8858');
  const craterDirt = new THREE.Color('#6f6350');
  const ridgeRock = new THREE.Color('#8f8470');
  const rimCliff = new THREE.Color('#776e5c');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = groundHeightAt(x, z);
    pos.setY(i, y);

    const radial = Math.hypot(x, z);
    const scrubNoise =
      Math.sin(x * 0.055 + 0.7) * Math.cos(z * 0.051 - 0.5) * 0.5 + 0.5;
    const detailNoise = Math.sin(x * 0.14 - z * 0.11) * 0.5 + 0.5;

    // Blend ochre sand and muted olive scrubland
    tmpColor.copy(ochreSand).lerp(oliveScrub, scrubNoise * 0.78);

    // Ridgelines get dry stone / dustier ochre tint
    const elevFactor = THREE.MathUtils.clamp((y - 1.0) / 4.2, 0, 1);
    tmpColor.lerp(ridgeRock, elevFactor * 0.72);

    // Crater bowls get darker compacted earth
    const craterMask = craterMaskAt(x, z);
    if (craterMask > 0.01) {
      tmpColor.lerp(craterDirt, craterMask * 0.88);
    }

    // Outer perimeter cliffs shift toward weathered gray-ochre rock
    if (radial > ARENA_PLAYABLE_RADIUS) {
      const rimT = THREE.MathUtils.clamp((radial - ARENA_PLAYABLE_RADIUS) / 36, 0, 1);
      tmpColor.lerp(rimCliff, rimT * (0.55 + detailNoise * 0.25));
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const { albedoMap, bumpMap } = createDesertTextures(maxAnisotropy);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: albedoMap,
    bumpMap,
    bumpScale: 0.22,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'battlefield-terrain';

  return { mesh, disposables: [geo, mat, albedoMap, bumpMap] };
}

/**
 * Creates a displaced faceted boulder geometry for instanced rocks.
 */
function createRockGeometry(seed: number, detail = 1): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.attributes.position;

  // Perturb identical vertices consistently by rounded spatial key so seams stay watertight
  const offsets = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const key = `${vx.toFixed(3)}_${vy.toFixed(3)}_${vz.toFixed(3)}`;
    let factor = offsets.get(key);
    if (factor === undefined) {
      factor = 0.72 + rand() * 0.48;
      offsets.set(key, factor);
    }
    // Slightly flatten bottom and widen base
    const yScale = vy < 0 ? 0.65 : 0.88;
    pos.setXYZ(i, vx * factor * 1.15, vy * factor * yScale, vz * factor * 1.08);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a composite concrete military bunker / pillbox (6 distinct parts).
 */
function createBunkerGroup(
  x: number,
  z: number,
  yaw: number,
  concreteMat: THREE.Material,
  darkConcreteMat: THREE.Material,
  slitMat: THREE.Material,
  bermMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  const baseY = groundHeightAt(x, z);
  group.position.set(x, baseY, z);
  group.rotation.y = yaw;

  // 1. Deep concrete foundation plinth (extends well below y=0 so sloped terrain never exposes bottom)
  const plinthGeo = new THREE.BoxGeometry(8.5, 3.0, 6.5);
  const plinth = new THREE.Mesh(plinthGeo, darkConcreteMat);
  plinth.position.set(0, -0.75, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // 2. Main armored casemate body
  const bodyGeo = new THREE.BoxGeometry(7.2, 1.85, 5.2);
  const body = new THREE.Mesh(bodyGeo, concreteMat);
  body.position.set(0, 1.35, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 3. Recessed observation / firing embrasure slit (dark interior shadow)
  const slitGeo = new THREE.BoxGeometry(4.4, 0.42, 0.55);
  const slit = new THREE.Mesh(slitGeo, slitMat);
  slit.position.set(0, 1.62, 2.42);
  group.add(slit);

  // 4. Overhanging sloped concrete roof slab
  const roofGeo = new THREE.BoxGeometry(8.0, 0.55, 6.0);
  const roof = new THREE.Mesh(roofGeo, concreteMat);
  roof.position.set(0, 2.48, 0.1);
  roof.rotation.x = 0.04;
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  // 5. Left & right angled corner buttresses
  const buttressGeo = new THREE.BoxGeometry(1.1, 2.1, 1.4);
  for (const side of [-1, 1]) {
    const buttress = new THREE.Mesh(buttressGeo, darkConcreteMat);
    buttress.position.set(side * 3.65, 1.05, 2.25);
    buttress.rotation.y = side * -0.35;
    buttress.castShadow = true;
    buttress.receiveShadow = true;
    group.add(buttress);
  }

  // 6. Earthen sandbag/berm skirt wrapping sides
  const bermGeo = new THREE.CylinderGeometry(4.6, 5.6, 1.15, 7);
  const berm = new THREE.Mesh(bermGeo, bermMat);
  berm.scale.set(1.1, 1, 0.85);
  berm.position.set(0, 0.25, -0.3);
  berm.castShadow = true;
  berm.receiveShadow = true;
  group.add(berm);

  return group;
}

/**
 * Builds a composite defensive concrete barrier wall segment (4 parts).
 */
function createWallBarrierGroup(
  x: number,
  z: number,
  yaw: number,
  length: number,
  concreteMat: THREE.Material,
  darkConcreteMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  const baseY = groundHeightAt(x, z);
  group.position.set(x, baseY, z);
  group.rotation.y = yaw;

  // 1. Sloped Jersey-style concrete wall profile via ExtrudeGeometry
  const shape = new THREE.Shape();
  shape.moveTo(-0.75, -0.9);
  shape.lineTo(0.75, -0.9);
  shape.lineTo(0.65, 0.35);
  shape.lineTo(0.32, 1.75);
  shape.lineTo(-0.32, 1.75);
  shape.lineTo(-0.65, 0.35);
  shape.closePath();

  const wallGeo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  wallGeo.center();
  wallGeo.rotateY(Math.PI / 2);

  const wall = new THREE.Mesh(wallGeo, concreteMat);
  wall.position.set(0, 0.55, 0);
  wall.castShadow = true;
  wall.receiveShadow = true;
  group.add(wall);

  // 2. End anchor piers
  const pierGeo = new THREE.BoxGeometry(1.35, 2.3, 1.65);
  for (const side of [-1, 1]) {
    const pier = new THREE.Mesh(pierGeo, darkConcreteMat);
    pier.position.set(side * (length * 0.5 + 0.35), 0.72, 0);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);
  }

  return group;
}

export interface BattlefieldEnvironment {
  group: THREE.Group;
  obstacles: ObstacleCollider[];
  dispose: () => void;
}

/**
 * Constructs the full open battlefield arena:
 * - Rolling desert/scrubland terrain with craters and low ridgelines
 * - Instanced scattered sandstone/granite rocks & dry scrub tufts
 * - Composite military bunkers and defensive wall barriers
 */
export function buildBattlefieldEnvironment(maxAnisotropy: number): BattlefieldEnvironment {
  const group = new THREE.Group();
  const obstacles: ObstacleCollider[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Terrain mesh
  const terrain = buildTerrainMesh(maxAnisotropy);
  group.add(terrain.mesh);
  disposables.push(...terrain.disposables);

  // 2. Shared earth-tone military materials for bunkers & walls
  const concreteMat = new THREE.MeshStandardMaterial({
    color: '#888376',
    roughness: 0.86,
    metalness: 0.05,
  });
  const darkConcreteMat = new THREE.MeshStandardMaterial({
    color: '#5f5d53',
    roughness: 0.9,
    metalness: 0.08,
  });
  const slitMat = new THREE.MeshStandardMaterial({
    color: '#20211e',
    roughness: 0.95,
    metalness: 0.05,
  });
  const bermMat = new THREE.MeshStandardMaterial({
    color: '#9b8662',
    roughness: 0.95,
    metalness: 0.02,
  });
  disposables.push(concreteMat, darkConcreteMat, slitMat, bermMat);

  // 3. Bunkers & Defensive Walls (visible in spawn vista & flanking sectors)
  const bunkerPlacements = [
    { x: -21, z: -38, yaw: 0.42, colliderR: 4.5 },
    { x: 32, z: -26, yaw: -0.68, colliderR: 4.5 },
    { x: -16, z: 38, yaw: 2.75, colliderR: 4.5 },
  ];
  for (const b of bunkerPlacements) {
    const bunker = createBunkerGroup(
      b.x,
      b.z,
      b.yaw,
      concreteMat,
      darkConcreteMat,
      slitMat,
      bermMat,
    );
    group.add(bunker);
    obstacles.push({ x: b.x, z: b.z, radius: b.colliderR, height: 2.85 });
  }

  const wallPlacements = [
    { x: 11, z: -27, yaw: -0.25, length: 9.0 },
    { x: -34, z: -6, yaw: 1.15, length: 10.0 },
    { x: 26, z: 22, yaw: 0.65, length: 8.5 },
  ];
  for (const w of wallPlacements) {
    const wall = createWallBarrierGroup(
      w.x,
      w.z,
      w.yaw,
      w.length,
      concreteMat,
      darkConcreteMat,
    );
    group.add(wall);
    // Approximate elongated barrier with 2 overlapping circle colliders for smooth sliding
    const cosY = Math.cos(w.yaw);
    const sinY = Math.sin(w.yaw);
    const offset = w.length * 0.27;
    obstacles.push(
      { x: w.x - cosY * offset, z: w.z + sinY * offset, radius: 2.3, height: 2.35 },
      { x: w.x + cosY * offset, z: w.z - sinY * offset, radius: 2.3, height: 2.35 },
    );
  }

  // 4. Instanced Scattered Rocks
  const rockGeo = createRockGeometry(9001, 1);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
  });
  disposables.push(rockGeo, rockMat);

  const rockCount = 135;
  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rocksMesh.castShadow = true;
  rocksMesh.receiveShadow = true;

  const rand = mulberry32(1337);
  const dummy = new THREE.Object3D();
  const rockPalette = [
    new THREE.Color('#8c7a62'),
    new THREE.Color('#736b5c'),
    new THREE.Color('#9d8a6b'),
    new THREE.Color('#646158'),
  ];

  let placedRocks = 0;
  let attempts = 0;
  while (placedRocks < rockCount && attempts < 1200) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const radius = 15 + Math.pow(rand(), 0.72) * (ARENA_PLAYABLE_RADIUS - 12);
    const rx = Math.cos(angle) * radius;
    const rz = Math.sin(angle) * radius;

    // Keep clear of crater interiors and bunkers/walls
    let blocked = false;
    for (const c of CRATERS) {
      if (Math.hypot(rx - c.x, rz - c.z) < c.radius * 0.9) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      for (const sp of PRACTICE_TARGET_SPAWNS) {
        if (Math.hypot(rx - sp.x, rz - sp.z) < 6.0) {
          blocked = true;
          break;
        }
      }
    }
    if (!blocked) {
      for (const obs of obstacles) {
        if (Math.hypot(rx - obs.x, rz - obs.z) < obs.radius + 3.2) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) continue;

    // Mix of medium drive-around boulders and smaller scattered stones
    const isBoulder = placedRocks < 34;
    const scaleBase = isBoulder ? 1.55 + rand() * 1.45 : 0.45 + rand() * 0.72;
    const sx = scaleBase * (0.85 + rand() * 0.3);
    const sy = scaleBase * (0.62 + rand() * 0.32);
    const sz = scaleBase * (0.85 + rand() * 0.3);

    const gy = groundHeightAt(rx, rz);
    dummy.position.set(rx, gy + sy * 0.28, rz);
    dummy.rotation.set(rand() * 0.25, rand() * Math.PI * 2, rand() * 0.25);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();

    rocksMesh.setMatrixAt(placedRocks, dummy.matrix);
    rocksMesh.setColorAt(placedRocks, rockPalette[placedRocks % rockPalette.length]);

    if (isBoulder) {
      obstacles.push({ x: rx, z: rz, radius: Math.max(sx, sz) * 0.95, height: sy * 1.25 });
    }
    placedRocks++;
  }
  rocksMesh.count = placedRocks;
  rocksMesh.instanceMatrix.needsUpdate = true;
  if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;
  rocksMesh.computeBoundingSphere();
  group.add(rocksMesh);

  // 5. Instanced Dry Desert Scrub Tufts (non-colliding scale & speed reference)
  const scrubGeo = new THREE.DodecahedronGeometry(0.65, 0);
  scrubGeo.scale(1.15, 0.65, 1.15);
  const scrubMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
  });
  disposables.push(scrubGeo, scrubMat);

  const scrubCount = 190;
  const scrubMesh = new THREE.InstancedMesh(scrubGeo, scrubMat, scrubCount);
  scrubMesh.castShadow = false;
  scrubMesh.receiveShadow = true;

  const scrubPalette = [
    new THREE.Color('#6a7046'),
    new THREE.Color('#7c7e4e'),
    new THREE.Color('#8e8556'),
    new THREE.Color('#5a6240'),
  ];

  let placedScrub = 0;
  for (let i = 0; i < scrubCount; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 12 + Math.pow(rand(), 0.78) * (ARENA_PLAYABLE_RADIUS - 6);
    const sx = Math.cos(angle) * radius;
    const sz = Math.sin(angle) * radius;

    let nearObstacle = false;
    for (const sp of PRACTICE_TARGET_SPAWNS) {
      if (Math.hypot(sx - sp.x, sz - sp.z) < 4.5) {
        nearObstacle = true;
        break;
      }
    }
    if (!nearObstacle) {
      for (const obs of obstacles) {
        if (Math.hypot(sx - obs.x, sz - obs.z) < obs.radius + 1.2) {
          nearObstacle = true;
          break;
        }
      }
    }
    if (nearObstacle) continue;

    const sc = 0.65 + rand() * 0.85;
    dummy.position.set(sx, groundHeightAt(sx, sz) + sc * 0.22, sz);
    dummy.rotation.set(rand() * 0.2, rand() * Math.PI * 2, rand() * 0.2);
    dummy.scale.set(sc * (0.9 + rand() * 0.25), sc * (0.75 + rand() * 0.35), sc * (0.9 + rand() * 0.25));
    dummy.updateMatrix();
    scrubMesh.setMatrixAt(placedScrub, dummy.matrix);
    scrubMesh.setColorAt(placedScrub, scrubPalette[placedScrub % scrubPalette.length]);
    placedScrub++;
  }
  scrubMesh.count = placedScrub;
  scrubMesh.instanceMatrix.needsUpdate = true;
  if (scrubMesh.instanceColor) scrubMesh.instanceColor.needsUpdate = true;
  scrubMesh.computeBoundingSphere();
  group.add(scrubMesh);

  return {
    group,
    obstacles,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
