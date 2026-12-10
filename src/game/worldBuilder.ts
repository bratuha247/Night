import * as THREE from 'three';
import type { BoxCollider } from './physics';
import { groundHeightAt } from './physics';
import type { HidingSpotRef } from './aiStateMachine';
import type { ProceduralTextureSet } from './textures';

export interface DoorEntity {
  id: string;
  label: string;
  pivot: THREE.Group;
  collider: BoxCollider;
  isOpen: boolean;
  lockedKeyId?: string;
  requiresPower?: boolean;
  targetAngle: number;
  currentAngle: number;
  interactMesh: THREE.Object3D;
}

export interface PickupEntity {
  id: string;
  itemId: string;
  name: string;
  mesh: THREE.Group;
  collected: boolean;
  baseY: number;
  x: number;
  z: number;
}

export interface InteractPropEntity {
  id: string;
  label: string;
  kind: 'breaker' | 'terminal' | 'beacon' | 'hiding';
  x: number;
  y: number;
  z: number;
  mesh: THREE.Group;
  activated: boolean;
  indicatorLight?: THREE.Mesh;
}

export interface MonsterRig {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  eyeMeshes: THREE.Mesh[];
}

export interface WorldBuildResult {
  colliders: BoxCollider[];
  doors: DoorEntity[];
  pickups: PickupEntity[];
  interactProps: InteractPropEntity[];
  hidingSpots: HidingSpotRef[];
  interactTargets: THREE.Object3D[];
  monsterRig: MonsterRig;
  rainPoints: THREE.Points;
  rainPositions: Float32Array;
  mansionCeilingLights: THREE.PointLight[];
  beaconLight: THREE.PointLight;
  dispose: () => void;
}

export function buildHorrorWorld(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  castShadows: boolean,
): WorldBuildResult {
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const colliders: BoxCollider[] = [];
  const doors: DoorEntity[] = [];
  const pickups: PickupEntity[] = [];
  const interactProps: InteractPropEntity[] = [];
  const hidingSpots: HidingSpotRef[] = [];
  const interactTargets: THREE.Object3D[] = [];
  const mansionCeilingLights: THREE.PointLight[] = [];

  // Shared PBR materials
  const mansionWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.wallPaperMap,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const mansionFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.woodMap,
      bumpMap: textures.woodBump,
      bumpScale: 0.03,
      roughness: 0.72,
      metalness: 0.05,
    }),
  );
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.05,
      roughness: 0.9,
      metalness: 0.05,
    }),
  );
  const labWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.labTileMap,
      roughness: 0.45,
      metalness: 0.25,
    }),
  );
  const metalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.metalMap,
      roughness: 0.42,
      metalness: 0.75,
    }),
  );
  const darkTimberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b2a1e,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc99c42,
      roughness: 0.25,
      metalness: 0.9,
    }),
  );
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    }),
  );

  // 1. Continuous Ground Terrain (140x140m so horizon fog blends naturally)
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(140, 140, 48, 48));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, groundHeightAt(vx, vz));
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.groundMap,
      bumpMap: textures.groundBump,
      bumpScale: 0.08,
      roughness: 0.95,
      metalness: 0.02,
    }),
  );
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  // Helper to place solid walls with AABB colliders
  const addWall = (
    id: string,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    blocksSight = true,
  ) => {
    const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;
    scene.add(mesh);
    colliders.push({
      id,
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY: cy - h / 2,
      maxY: cy + h / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      active: true,
      blocksSight,
    });
    return mesh;
  };

  // Helper to build a framed composite 3D door (solid jambs + header + hinged 4-part door leaf)
  const addDoor = (
    id: string,
    label: string,
    x: number,
    z: number,
    axis: 'x' | 'z',
    lockedKeyId?: string,
    requiresPower?: boolean,
    isSteel = false,
  ) => {
    const doorWidth = 2.0;
    const doorHeight = 2.6;
    const frameGroup = new THREE.Group();
    frameGroup.position.set(x, 0, z);
    if (axis === 'z') frameGroup.rotation.y = Math.PI / 2;

    const frameMat = isSteel ? metalMat : darkTimberMat;
    // Left & right jambs + lintel header
    const jambGeo = trackGeo(new THREE.BoxGeometry(0.18, 3.2, 0.35));
    const lintelGeo = trackGeo(new THREE.BoxGeometry(doorWidth + 0.4, 0.6, 0.35));
    const jL = new THREE.Mesh(jambGeo, frameMat);
    jL.position.set(-doorWidth / 2 - 0.09, 1.6, 0);
    const jR = new THREE.Mesh(jambGeo, frameMat);
    jR.position.set(doorWidth / 2 + 0.09, 1.6, 0);
    const lintel = new THREE.Mesh(lintelGeo, frameMat);
    lintel.position.set(0, 2.9, 0);
    frameGroup.add(jL, jR, lintel);

    // Hinged door pivot at left jamb
    const pivot = new THREE.Group();
    pivot.position.set(-doorWidth / 2, 0, 0);
    frameGroup.add(pivot);

    // 4-part door leaf: panel, recessed trim, handle, lock plate
    const leafGeo = trackGeo(new THREE.BoxGeometry(doorWidth, doorHeight, 0.12));
    const leaf = new THREE.Mesh(leafGeo, isSteel ? metalMat : darkTimberMat);
    leaf.position.set(doorWidth / 2, doorHeight / 2, 0);
    leaf.castShadow = castShadows;
    leaf.receiveShadow = true;

    const trimGeo = trackGeo(new THREE.BoxGeometry(doorWidth - 0.32, doorHeight - 0.4, 0.15));
    const trim = new THREE.Mesh(trimGeo, isSteel ? labWallMat : mansionWallMat);
    trim.position.set(doorWidth / 2, doorHeight / 2, 0);

    const handleGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.07, 0.24));
    const handle = new THREE.Mesh(handleGeo, brassMat);
    handle.position.set(doorWidth - 0.24, 1.15, 0);

    const lockPlate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.14, 0.26, 0.17)),
      brassMat,
    );
    lockPlate.position.set(doorWidth - 0.24, 1.05, 0);

    pivot.add(leaf, trim, handle, lockPlate);
    scene.add(frameGroup);

    // Tag all child meshes for raycasting
    leaf.userData.interactType = 'door';
    leaf.userData.interactId = id;
    trim.userData.interactType = 'door';
    trim.userData.interactId = id;
    interactTargets.push(leaf);

    const halfW = axis === 'x' ? doorWidth / 2 : 0.22;
    const halfD = axis === 'x' ? 0.22 : doorWidth / 2;
    const collider: BoxCollider = {
      id: `col_${id}`,
      minX: x - halfW,
      maxX: x + halfW,
      minY: 0,
      maxY: doorHeight,
      minZ: z - halfD,
      maxZ: z + halfD,
      active: true,
      blocksSight: true,
    };
    colliders.push(collider);

    // Permanent side-jamb colliders so open/closed doors have zero side gaps
    if (axis === 'x') {
      colliders.push(
        {
          id: `col_${id}_jL`,
          minX: x - doorWidth / 2 - 0.24,
          maxX: x - doorWidth / 2,
          minY: 0,
          maxY: 3.2,
          minZ: z - 0.22,
          maxZ: z + 0.22,
          active: true,
          blocksSight: true,
        },
        {
          id: `col_${id}_jR`,
          minX: x + doorWidth / 2,
          maxX: x + doorWidth / 2 + 0.24,
          minY: 0,
          maxY: 3.2,
          minZ: z - 0.22,
          maxZ: z + 0.22,
          active: true,
          blocksSight: true,
        },
      );
    } else {
      colliders.push(
        {
          id: `col_${id}_jL`,
          minX: x - 0.22,
          maxX: x + 0.22,
          minY: 0,
          maxY: 3.2,
          minZ: z - doorWidth / 2 - 0.24,
          maxZ: z - doorWidth / 2,
          active: true,
          blocksSight: true,
        },
        {
          id: `col_${id}_jR`,
          minX: x - 0.22,
          maxX: x + 0.22,
          minY: 0,
          maxY: 3.2,
          minZ: z + doorWidth / 2,
          maxZ: z + doorWidth / 2 + 0.24,
          active: true,
          blocksSight: true,
        },
      );
    }

    doors.push({
      id,
      label,
      pivot,
      collider,
      isOpen: false,
      lockedKeyId,
      requiresPower,
      targetAngle: 0,
      currentAngle: 0,
      interactMesh: leaf,
    });
  };

  // ============================================================================
  // ZONE 1: ABANDONED MANSION (-12..12 X, -12..12 Z)
  // ============================================================================
  const mansionFloor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(24, 0.14, 24)),
    mansionFloorMat,
  );
  mansionFloor.position.set(0, 0.02, 0); // +0.02 Y offset avoids coplanar Z-fighting
  mansionFloor.receiveShadow = true;
  scene.add(mansionFloor);

  // Mansion Ceiling Slab & Flush Pitched Roof + Gables (no sky gap indoors!)
  const mansionCeiling = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(24.4, 0.28, 24.4)),
    darkTimberMat,
  );
  mansionCeiling.position.set(0, 3.28, 0);
  mansionCeiling.receiveShadow = true;
  scene.add(mansionCeiling);

  const roofLeft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(25.6, 0.32, 13.8)),
    darkTimberMat,
  );
  roofLeft.position.set(0, 4.78, -6.2);
  roofLeft.rotation.x = -0.24;
  const roofRight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(25.6, 0.32, 13.8)),
    darkTimberMat,
  );
  roofRight.position.set(0, 4.78, 6.2);
  roofRight.rotation.x = 0.24;
  const roofRidge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(25.8, 0.4, 0.5)),
    stoneMat,
  );
  roofRidge.position.set(0, 6.25, 0);

  // Side gable triangles (East & West)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-12.2, 0);
  gableShape.lineTo(12.2, 0);
  gableShape.lineTo(0, 3.0);
  gableShape.closePath();
  const gableGeo = trackGeo(new THREE.ExtrudeGeometry(gableShape, { depth: 0.35, bevelEnabled: false }));
  const gableW = new THREE.Mesh(gableGeo, mansionWallMat);
  gableW.rotation.y = Math.PI / 2;
  gableW.position.set(-12.15, 3.28, 0);
  const gableE = new THREE.Mesh(gableGeo, mansionWallMat);
  gableE.rotation.y = Math.PI / 2;
  gableE.position.set(11.8, 3.28, 0);
  scene.add(roofLeft, roofRight, roofRidge, gableW, gableE);

  // Glowing Front Manor Windows + Porch Lanterns
  const windowGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xd97706,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    }),
  );
  [-6.8, -3.8, 3.8, 6.8].forEach((wx) => {
    const winFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 1.7, 0.46)), darkTimberMat);
    winFrame.position.set(wx, 1.85, 12.02);
    const winPane = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 1.35, 0.48)), windowGlowMat);
    winPane.position.set(wx, 1.85, 12.03);
    scene.add(winFrame, winPane);
  });

  // Interior Mansion Furnishings (Foyer Carpet Runner, Dining Table, Bookshelves)
  const carpetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c181d, roughness: 0.92, metalness: 0.02 }),
  );
  const foyerCarpet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.025, 14.0)), carpetMat);
  foyerCarpet.position.set(0, 0.1, 3.5);
  foyerCarpet.receiveShadow = true;
  scene.add(foyerCarpet);

  // Foyer Side Table & Candelabra
  const foyerTable = new THREE.Group();
  foyerTable.position.set(2.4, 0, 2.0);
  const tTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.1, 0.8)), darkTimberMat);
  tTop.position.y = 0.82;
  const tLeg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.8, 0.55)), darkTimberMat);
  tLeg.position.y = 0.4;
  const candle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 0.3, 8)), brassMat);
  candle.position.y = 1.02;
  const flame = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.055, 6, 6)), windowGlowMat);
  flame.position.y = 1.2;
  foyerTable.add(tTop, tLeg, candle, flame);
  scene.add(foyerTable);
  colliders.push({
    id: 'col_foyer_table',
    minX: 1.7,
    maxX: 3.1,
    minY: 0,
    maxY: 1.0,
    minZ: 1.6,
    maxZ: 2.4,
    active: true,
    blocksSight: false,
  });

  // Dining Hall Banquet Table (at X = -8.5, Z = 0)
  const diningTable = new THREE.Group();
  diningTable.position.set(-8.5, 0, 0);
  const dTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 0.12, 4.4)), darkTimberMat);
  dTop.position.y = 0.85;
  const dBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.2, 0.82, 3.6)), darkTimberMat);
  dBase.position.y = 0.41;
  diningTable.add(dTop, dBase);
  scene.add(diningTable);
  colliders.push({
    id: 'col_dining_table',
    minX: -9.4,
    maxX: -7.6,
    minY: 0,
    maxY: 0.95,
    minZ: -2.2,
    maxZ: 2.2,
    active: true,
    blocksSight: false,
  });

  // Mansion Study Bed (East Wing Bedroom corner at X: 9.8, Z: -9.6)
  const bedGroup = new THREE.Group();
  bedGroup.position.set(9.8, 0, -9.6);
  const bedFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.45, 1.5)), darkTimberMat);
  bedFrame.position.y = 0.225;
  const mattress = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.05, 0.24, 1.38)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.9 })),
  );
  mattress.position.y = 0.56;
  const headboard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 1.1, 1.5)), darkTimberMat);
  headboard.position.set(1.02, 0.55, 0);
  const pillow = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.16, 0.88)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.85 })),
  );
  pillow.position.set(0.7, 0.74, 0);
  bedGroup.add(bedFrame, mattress, headboard, pillow);
  scene.add(bedGroup);
  colliders.push({
    id: 'col_study_bed',
    minX: 8.7,
    maxX: 10.95,
    minY: 0,
    maxY: 1.1,
    minZ: -10.35,
    maxZ: -8.85,
    active: true,
    blocksSight: false,
  });

  // Mansion Study Wooden Crates / Boxes (X: 5.2, Z: 9.6)
  const addCrateCluster = (id: string, x: number, z: number) => {
    const cg = new THREE.Group();
    cg.position.set(x, 0, z);
    const box1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 1.1, 1.1)), darkTimberMat);
    box1.position.y = 0.55;
    box1.castShadow = castShadows;
    const box2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 0.75, 0.75)), mansionFloorMat);
    box2.position.set(0.1, 1.48, -0.05);
    box2.rotation.y = 0.22;
    cg.add(box1, box2);
    scene.add(cg);
    colliders.push({
      id: `col_crate_${id}`,
      minX: x - 0.58,
      maxX: x + 0.58,
      minY: 0,
      maxY: 1.85,
      minZ: z - 0.58,
      maxZ: z + 0.58,
      active: true,
      blocksSight: true,
    });
  };
  addCrateCluster('mansion_1', 5.2, 9.6);
  addCrateCluster('basement_1', 7.2, -16.8);
  addCrateCluster('basement_2', 19.5, -14.2);

  // Mansion Perimeter Walls with open doorway gaps (2.2m wide)
  // South Front Wall (Z = 12) with Main Exit Door at X = 0
  addWall('m_s_l', -6.6, 1.6, 12, 10.8, 3.2, 0.4, mansionWallMat);
  addWall('m_s_r', 6.6, 1.6, 12, 10.8, 3.2, 0.4, mansionWallMat);
  addDoor('door_mansion_front', 'Mansion Front Door', 0, 12, 'x', 'key_foyer');

  // North Rear Wall (Z = -12) with Basement Corridor Door at X = 6
  addWall('m_n_l', -3.6, 1.6, -12, 16.8, 3.2, 0.4, mansionWallMat);
  addWall('m_n_r', 9.6, 1.6, -12, 4.8, 3.2, 0.4, mansionWallMat);
  addDoor('door_basement_hatch', 'Basement Hatch Door', 6, -12, 'x', 'key_cellar', true, true);

  // West Wall (X = -12) & East Wall (X = 12)
  addWall('m_w', -12, 1.6, 0, 0.4, 3.2, 24, mansionWallMat);
  addWall('m_e', 12, 1.6, 0, 0.4, 3.2, 24, mansionWallMat);

  // Interior Mansion Partitions (wide 2.4m+ doorways so corridors are spacious)
  // Dining Hall West Wing Wall (X = -4, door at Z = 4)
  addWall('m_int_w1', -4, 1.6, -4.5, 0.35, 3.2, 15, mansionWallMat);
  addWall('m_int_w2', -4, 1.6, 8.8, 0.35, 3.2, 6.4, mansionWallMat);
  addDoor('door_dining', 'Dining Hall Door', -4, 4.3, 'z');

  // Study East Wing Wall (X = 4, locked door at Z = -2)
  addWall('m_int_e1', 4, 1.6, -7.8, 0.35, 3.2, 8.4, mansionWallMat);
  addWall('m_int_e2', 4, 1.6, 5.5, 0.35, 3.2, 13, mansionWallMat);
  addDoor('door_study', 'Locked Study Door', 4, -2.3, 'z', 'key_study');

  // Mansion Porch Pillars (composite 3-part columns outside front door)
  [-3.2, 3.2].forEach((px, idx) => {
    const col = new THREE.Group();
    col.position.set(px, 0, 14.2);
    const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.7, 0.4, 0.7)), stoneMat);
    base.position.y = 0.2;
    const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 2.8, 12)), mansionWallMat);
    shaft.position.y = 1.8;
    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 0.28, 0.65)), stoneMat);
    cap.position.y = 3.34;
    col.add(base, shaft, cap);
    scene.add(col);
    colliders.push({
      id: `porch_col_${idx}`,
      minX: px - 0.35,
      maxX: px + 0.35,
      minY: 0,
      maxY: 3.4,
      minZ: 13.85,
      maxZ: 14.55,
      active: true,
    });
  });

  // Mansion interior flickering lights (3 unshadowed PointLights)
  [
    [0, 2.9, 5],
    [-8, 2.9, -2],
    [8, 2.9, -2],
  ].forEach(([lx, ly, lz]) => {
    const pl = new THREE.PointLight(0xffb870, 2.2, 14, 1.6);
    pl.position.set(lx, ly, lz);
    scene.add(pl);
    mansionCeilingLights.push(pl);
  });

  // ============================================================================
  // ZONE 2 & 3: UNDERGROUND BASEMENT + ABANDONED LABORATORY (X: 4..26, Z: -32..-12)
  // ============================================================================
  const labFloor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(22, 0.14, 20)),
    labWallMat,
  );
  labFloor.position.set(15, 0.03, -22);
  labFloor.receiveShadow = true;
  scene.add(labFloor);

  // Basement / Lab perimeter walls
  addWall('lab_w', 4, 1.6, -22, 0.4, 3.2, 20, stoneMat);
  addWall('lab_e', 26, 1.6, -22, 0.4, 3.2, 20, labWallMat);
  addWall('lab_n', 15, 1.6, -32, 22, 3.2, 0.4, labWallMat);
  // Divider between Basement (Z: -12..-19) and Secret Lab (Z: -19..-32) with Airlock Door at X=14
  addWall('lab_mid_l', 8.3, 1.6, -19, 8.6, 3.2, 0.4, stoneMat);
  addWall('lab_mid_r', 20.6, 1.6, -19, 10.8, 3.2, 0.4, stoneMat);
  addDoor('door_lab_airlock', 'Laboratory Airlock', 14.0, -19, 'x', undefined, false, true);

  // South connector of Basement to Mansion North Wall
  addWall('lab_s_l', 4.4, 1.6, -12, 0.8, 3.2, 0.4, stoneMat);
  addWall('lab_s_r', 16.6, 1.6, -12, 18.8, 3.2, 0.4, stoneMat);

  // Lab ceiling + eerie cyan containment glow
  const labRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(22, 0.3, 20)), stoneMat);
  labRoof.position.set(15, 3.3, -22);
  scene.add(labRoof);

  const labGlowLight = new THREE.PointLight(0x38bdf8, 3.2, 18, 1.4);
  labGlowLight.position.set(20, 2.8, -26);
  scene.add(labGlowLight);

  // Composite 5-part Bio-Containment Specimen Vat 09 (Monster Origin landmark!)
  const vatGroup = new THREE.Group();
  vatGroup.position.set(21, 0, -27);
  const vatBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.1, 1.25, 0.45, 16)), metalMat);
  vatBase.position.y = 0.22;
  const vatCore = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.7, 0.7, 2.1, 16)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x16a34a,
        emissive: 0x0e7490,
        emissiveIntensity: 1.4,
        roughness: 0.2,
        transparent: true,
        opacity: 0.78,
      }),
    ),
  );
  vatCore.position.y = 1.5;
  const vatGlass = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.95, 0.95, 2.2, 16)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x99f6e4,
        roughness: 0.1,
        metalness: 0.1,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    ),
  );
  vatGlass.position.y = 1.5;
  vatGlass.renderOrder = 2;
  const vatCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.15, 1.1, 0.4, 16)), metalMat);
  vatCap.position.y = 2.75;
  vatGroup.add(vatBase, vatCore, vatGlass, vatCap);
  scene.add(vatGroup);
  colliders.push({
    id: 'col_vat_09',
    minX: 19.8,
    maxX: 22.2,
    minY: 0,
    maxY: 3.0,
    minZ: -28.2,
    maxZ: -25.8,
    active: true,
  });

  // ============================================================================
  // ZONE 4: OLD VILLAGE & FOREST GATE (North-West & North Courtyard)
  // ============================================================================
  const buildCabin = (cx: number, cz: number, rotY: number, tag: string) => {
    const cabin = new THREE.Group();
    cabin.position.set(cx, 0, cz);
    cabin.rotation.y = rotY;
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 2.8, 4.0)), darkTimberMat);
    body.position.y = 1.4;
    body.castShadow = castShadows;
    body.receiveShadow = true;
    const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.6, 1.7, 4)), stoneMat);
    roof.position.y = 3.65;
    roof.rotation.y = Math.PI / 4;
    const doorDecor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 2.0, 0.15)), mansionWallMat);
    doorDecor.position.set(0, 1.0, 2.02);
    const lantern = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.34, 0.24)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 1.5 })),
    );
    lantern.position.set(1.1, 2.1, 2.15);
    cabin.add(body, roof, doorDecor, lantern);
    scene.add(cabin);
    colliders.push({
      id: `col_cabin_${tag}`,
      minX: cx - 2.3,
      maxX: cx + 2.3,
      minY: 0,
      maxY: 3.2,
      minZ: cz - 2.2,
      maxZ: cz + 2.2,
      active: true,
    });
  };

  buildCabin(-18, 25, 0.3, 'chapel');
  buildCabin(-22, 31, -0.4, 'cottage1');
  buildCabin(-15.5, 16.5, 0.9, 'ranger_shack');

  // Forest Perimeter Stone Wall + Iron Gate (Z = 22, spans full playable width so gate must be unlocked!)
  addWall('fg_wall_l', -23.5, 1.6, 22, 41, 3.2, 0.5, stoneMat);
  addWall('fg_wall_r', 21.5, 1.6, 22, 45, 3.2, 0.5, stoneMat);
  addDoor('door_forest_gate', 'Northern Forest Gate', -2.0, 22, 'x', 'key_forest_gate', false, true);

  // Underground Exit Bunker in Old Village (-14, 34)
  addWall('bunker_l', -18.5, 1.6, 34, 7, 3.2, 0.6, stoneMat);
  addWall('bunker_r', -9.5, 1.6, 34, 7, 3.2, 0.6, stoneMat);
  addDoor('door_underground_exit', 'Underground Exit Bunker', -14.0, 34, 'x', 'key_bunker', false, true);

  // Outer Map Boundary Palisade / Rock Ridge Walls at ±43.8m so player visibly & physically stays inside map
  addWall('bound_n', 0, 1.4, -44, 88, 2.8, 0.8, stoneMat, false);
  addWall('bound_s', 0, 1.4, 44, 88, 2.8, 0.8, stoneMat, false);
  addWall('bound_w', -44, 1.4, 0, 0.8, 2.8, 88, stoneMat, false);
  addWall('bound_e', 44, 1.4, 0, 0.8, 2.8, 88, stoneMat, false);

  // ============================================================================
  // INTERACTIVE PROPS: HIDING WARDROBES, BREAKER, TERMINAL, EXTRACTION BEACON
  // ============================================================================
  const addWardrobe = (id: string, x: number, z: number, rotY = 0) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 2.3, 0.85)), darkTimberMat);
    frame.position.y = 1.15;
    frame.castShadow = castShadows;
    const crown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.44, 0.16, 0.96)), mansionWallMat);
    crown.position.y = 2.35;
    const slatL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 2.0, 0.08)), mansionFloorMat);
    slatL.position.set(-0.3, 1.1, 0.43);
    const slatR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 2.0, 0.08)), mansionFloorMat);
    slatR.position.set(0.3, 1.1, 0.43);
    const knobL = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.05, 8, 8)), brassMat);
    knobL.position.set(-0.08, 1.15, 0.5);
    const knobR = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.05, 8, 8)), brassMat);
    knobR.position.set(0.08, 1.15, 0.5);
    g.add(frame, crown, slatL, slatR, knobL, knobR);
    scene.add(g);

    frame.userData.interactType = 'prop';
    frame.userData.interactId = id;
    interactTargets.push(frame);

    const wHalfX = Math.abs(Math.sin(rotY)) > 0.5 ? 0.48 : 0.7;
    const wHalfZ = Math.abs(Math.sin(rotY)) > 0.5 ? 0.7 : 0.48;
    colliders.push({
      id: `col_${id}`,
      minX: x - wHalfX,
      maxX: x + wHalfX,
      minY: 0,
      maxY: 2.35,
      minZ: z - wHalfZ,
      maxZ: z + wHalfZ,
      active: true,
      blocksSight: true,
    });

    hidingSpots.push({ id, x, z });
    interactProps.push({
      id,
      label: 'Hide Inside Wardrobe',
      kind: 'hiding',
      x,
      y: 0,
      z,
      mesh: g,
      activated: false,
    });
  };

  addWardrobe('hide_mansion_1', -10.5, 9.5, Math.PI / 2);
  addWardrobe('hide_mansion_2', 10.5, -6.5, -Math.PI / 2);
  addWardrobe('hide_lab_1', 6.5, -26.0, Math.PI / 2);
  addWardrobe('hide_village_1', -14.0, 25.5, 0);

  // Breaker Panel (Mission 3) in Mansion Study (X: 10.6, Z: 2.0)
  {
    const g = new THREE.Group();
    g.position.set(11.4, 1.3, 2.0);
    const box = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.35, 0.95, 0.75)), metalMat);
    const lever = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.14, 0.14)), brassMat);
    lever.position.set(-0.2, 0.1, 0.22);
    const led = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.07, 8, 8)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.5 })),
    );
    led.position.set(-0.18, 0.3, 0);
    g.add(box, lever, led);
    scene.add(g);
    box.userData.interactType = 'prop';
    box.userData.interactId = 'breaker_mansion';
    interactTargets.push(box);
    interactProps.push({
      id: 'breaker_mansion',
      label: 'Mansion Breaker Panel',
      kind: 'breaker',
      x: 11.4,
      y: 1.3,
      z: 2.0,
      mesh: g,
      activated: false,
      indicatorLight: led,
    });
  }

  // Lab Origin Terminal (Mission 8) near Vat 09 (X: 17.5, Z: -27)
  {
    const g = new THREE.Group();
    g.position.set(17.5, 0, -27);
    const desk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.95, 0.85)), metalMat);
    desk.position.y = 0.48;
    const screen = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.85, 0.55, 0.12)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 1.4 })),
    );
    screen.position.set(0, 1.25, -0.15);
    g.add(desk, screen);
    scene.add(g);
    desk.userData.interactType = 'prop';
    desk.userData.interactId = 'terminal_origin';
    interactTargets.push(desk);
    colliders.push({
      id: 'col_terminal_origin',
      minX: 16.75,
      maxX: 18.25,
      minY: 0,
      maxY: 1.5,
      minZ: -27.45,
      maxZ: -26.55,
      active: true,
      blocksSight: false,
    });
    interactProps.push({
      id: 'terminal_origin',
      label: 'Bio-Core Analysis Terminal',
      kind: 'terminal',
      x: 17.5,
      y: 1.0,
      z: -27,
      mesh: g,
      activated: false,
      indicatorLight: screen,
    });
  }

  // Cliffside Extraction Beacon (Mission 10) at (-32, 38)
  const beaconLight = new THREE.PointLight(0xef4444, 2.8, 22, 1.5);
  {
    const g = new THREE.Group();
    g.position.set(-32, groundHeightAt(-32, 38), 38);
    const pad = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.6, 2.8, 0.25, 16)), stoneMat);
    pad.position.y = 0.12;
    const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 3.8, 10)), metalMat);
    mast.position.y = 2.0;
    const lamp = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.32, 12, 12)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xf87171, emissive: 0xdc2626, emissiveIntensity: 2.0 })),
    );
    lamp.position.y = 4.05;
    beaconLight.position.set(-32, groundHeightAt(-32, 38) + 4.2, 38);
    g.add(pad, mast, lamp);
    scene.add(g, beaconLight);
    pad.userData.interactType = 'prop';
    pad.userData.interactId = 'beacon_escape';
    interactTargets.push(pad);
    colliders.push({
      id: 'col_beacon_mast',
      minX: -32.35,
      maxX: -31.65,
      minY: 0,
      maxY: 4.0,
      minZ: 37.65,
      maxZ: 38.35,
      active: true,
      blocksSight: false,
    });
    interactProps.push({
      id: 'beacon_escape',
      label: 'Cliffside Extraction Beacon',
      kind: 'beacon',
      x: -32,
      y: groundHeightAt(-32, 38) + 1.0,
      z: 38,
      mesh: g,
      activated: false,
      indicatorLight: lamp,
    });
  }

  // ============================================================================
  // COLLECTIBLE PICKUPS (Keys, Batteries, Medkits, Documents, Special Items)
  // ============================================================================
  const addPickup = (id: string, itemId: string, name: string, x: number, z: number, colorHex: number, heightOffset = 0.7) => {
    const g = new THREE.Group();
    const gy = groundHeightAt(x, z);
    const baseY = gy + heightOffset;
    g.position.set(x, baseY, z);

    const glowMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.9,
        roughness: 0.28,
        metalness: 0.65,
      }),
    );

    // 3-part recognizable pickup silhouette
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 0.22, 0.34)), glowMat);
    const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.24, 0.03, 8, 16)), brassMat);
    ring.rotation.x = Math.PI / 2;
    const cap = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.14)), glowMat);
    cap.position.y = 0.22;

    // Ground contact shadow disc
    const shadowDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.45, 16)), contactShadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = -heightOffset + 0.03;

    g.add(body, ring, cap, shadowDisc);
    scene.add(g);

    body.userData.interactType = 'pickup';
    body.userData.interactId = id;
    interactTargets.push(body);

    pickups.push({
      id,
      itemId,
      name,
      mesh: g,
      collected: false,
      baseY,
      x,
      z,
    });
  };

  addPickup('pk_key_foyer', 'key_foyer', 'Tarnished Foyer Key', -8.5, 4.0, 0xfbbf24);
  addPickup('pk_key_study', 'key_study', 'Brass Study Key', 2.8, 15.2, 0xf59e0b);
  addPickup('pk_key_cellar', 'key_cellar', 'Cellar Padlock Key', 9.2, -5.8, 0xfbbf24);
  addPickup('pk_fuse', 'special_fuse', 'High-Voltage Fuse', 8.5, 7.2, 0x38bdf8);
  addPickup('pk_ledger', 'doc_ledger', 'Caretaker Ledger', 10.5, -15.5, 0xe2e8f0);
  addPickup('pk_doc1', 'doc_research_1', 'Project Umbra File #01', 11.5, -24.0, 0xf8fafc);
  addPickup('pk_doc2', 'doc_research_2', 'Bio-Containment Log #04', 23.0, -22.5, 0xf8fafc);
  addPickup('pk_serum', 'special_serum', 'Origin Specimen Vial', 21.0, -25.2, 0x22c55e);
  addPickup('pk_forest_key', 'key_forest_gate', 'Iron Forest Gate Key', -12.5, 17.0, 0xfbbf24);
  addPickup('pk_bunker_card', 'key_bunker', 'Bunker Hatch Keycard', -18.0, 26.2, 0x38bdf8);
  addPickup('pk_flare', 'special_flare', 'Rescue Signal Flare', -22.5, 34.5, 0xef4444);

  // Survival supplies scattered across zones
  addPickup('pk_batt_1', 'battery_cell', 'Lithium Battery Cell', -7.2, -6.5, 0xfacc15);
  addPickup('pk_batt_2', 'battery_cell', 'Lithium Battery Cell', 16.5, -16.0, 0xfacc15);
  addPickup('pk_batt_3', 'battery_cell', 'Lithium Battery Cell', -5.5, 24.0, 0xfacc15);
  addPickup('pk_med_1', 'medkit_field', 'Field Medical Kit', 6.5, 4.5, 0xef4444);
  addPickup('pk_med_2', 'medkit_field', 'Field Medical Kit', 15.0, -28.0, 0xef4444);
  addPickup('pk_med_3', 'medkit_field', 'Field Medical Kit', -19.0, 29.0, 0xef4444);

  // ============================================================================
  // DARK FOREST INSTANCED TREES & ROCKS (High FPS Mobile Optimization)
  // ============================================================================
  const treePositions: [number, number][] = [];
  for (let i = 0; i < 110; i++) {
    const angle = i * 2.39996;
    const rad = 19 + (i % 14) * 2.1;
    const tx = Math.cos(angle) * rad;
    const tz = Math.sin(angle) * rad;
    // Keep mansion, lab, village cabins, and road paths clear
    const inMansion = tx > -15 && tx < 15 && tz > -15 && tz < 16;
    const inLab = tx > 2 && tx < 29 && tz > -35 && tz < -10;
    const inVillage = tx > -36 && tx < -4 && tz > 18 && tz < 42;
    const onCourtyardPath = Math.abs(tx) < 11 && tz >= 11 && tz < 32;
    if (!inMansion && !inLab && !inVillage && !onCourtyardPath) {
      treePositions.push([tx, tz]);
    }
  }

  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.38, 3.6, 7));
  trunkGeo.translate(0, 1.8, 0);
  const canopyGeo = trackGeo(new THREE.ConeGeometry(1.75, 4.8, 7));
  canopyGeo.translate(0, 5.1, 0);

  const trunkInst = new THREE.InstancedMesh(trunkGeo, darkTimberMat, treePositions.length);
  const canopyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x16241b, roughness: 0.92, metalness: 0.02 }),
  );
  const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length);
  trunkInst.castShadow = castShadows;
  canopyInst.castShadow = castShadows;

  const dummy = new THREE.Object3D();
  const tintColor = new THREE.Color();
  treePositions.forEach(([tx, tz], idx) => {
    const scale = 0.85 + ((idx * 17) % 30) / 100; // ±15% scale variation
    const gy = groundHeightAt(tx, tz);
    dummy.position.set(tx, gy, tz);
    dummy.rotation.y = (idx * 1.1) % (Math.PI * 2);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);
    canopyInst.setMatrixAt(idx, dummy.matrix);

    tintColor.setHSL(0.36 + ((idx % 5) - 2) * 0.015, 0.25, 0.14 + (idx % 4) * 0.02);
    canopyInst.setColorAt(idx, tintColor);

    if (radWithinPlayable(tx, tz)) {
      colliders.push({
        id: `tree_${idx}`,
        minX: tx - 0.35,
        maxX: tx + 0.35,
        minY: gy,
        maxY: gy + 3.0,
        minZ: tz - 0.35,
        maxZ: tz + 0.35,
        active: true,
        blocksSight: true,
      });
    }
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  canopyInst.computeBoundingSphere();
  scene.add(trunkInst, canopyInst);

  // ============================================================================
  // COMPOSITE 10-PART ARTICULATED HORROR MONSTER ("THE STALKER")
  // ============================================================================
  const monsterSkinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x241d21,
      roughness: 0.78,
      metalness: 0.12,
    }),
  );
  const monsterBoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b6257,
      roughness: 0.55,
      metalness: 0.15,
    }),
  );
  const monsterEyeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff1111,
      emissiveIntensity: 3.0,
      roughness: 0.2,
    }),
  );

  const mRoot = new THREE.Group();
  const mTorso = new THREE.Group();
  mTorso.position.y = 1.25;
  mRoot.add(mTorso);

  const chest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.92, 0.38)), monsterSkinMat);
  chest.position.y = 0.35;
  chest.castShadow = castShadows;
  const rib1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.1, 0.42)), monsterBoneMat);
  rib1.position.y = 0.52;
  const rib2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.1, 0.4)), monsterBoneMat);
  rib2.position.y = 0.32;
  mTorso.add(chest, rib1, rib2);

  const mHead = new THREE.Group();
  mHead.position.set(0, 0.95, 0.08);
  const skull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.5, 0.46)), monsterBoneMat);
  const hornL = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.08, 0.45, 6)), monsterSkinMat);
  hornL.position.set(-0.18, 0.36, -0.06);
  hornL.rotation.z = 0.28;
  const hornR = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.08, 0.45, 6)), monsterSkinMat);
  hornR.position.set(0.18, 0.36, -0.06);
  hornR.rotation.z = -0.28;
  const eyeL = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.055, 8, 8)), monsterEyeMat);
  eyeL.position.set(-0.11, 0.06, 0.22);
  const eyeR = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.055, 8, 8)), monsterEyeMat);
  eyeR.position.set(0.11, 0.06, 0.22);
  mHead.add(skull, hornL, hornR, eyeL, eyeR);
  mTorso.add(mHead);

  const makeArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.42, 0.72, 0);
    const upper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.95, 0.16)), monsterSkinMat);
    upper.position.y = -0.45;
    const claw = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.09, 0.38, 5)), monsterBoneMat);
    claw.position.set(0, -1.04, 0.06);
    claw.rotation.x = Math.PI;
    arm.add(upper, claw);
    return arm;
  };
  const mLeftArm = makeArm(-1);
  const mRightArm = makeArm(1);
  mTorso.add(mLeftArm, mRightArm);

  const makeLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.2, 1.15, 0);
    const thigh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 1.15, 0.22)), monsterSkinMat);
    thigh.position.y = -0.57;
    leg.add(thigh);
    return leg;
  };
  const mLeftLeg = makeLeg(-1);
  const mRightLeg = makeLeg(1);
  mRoot.add(mLeftLeg, mRightLeg);

  const mShadow = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.75, 16)), contactShadowMat);
  mShadow.rotation.x = -Math.PI / 2;
  mShadow.position.y = 0.03;
  mRoot.add(mShadow);
  scene.add(mRoot);

  // ============================================================================
  // POOLED RAIN PARTICLE SYSTEM (Zero GC allocation inside animation loop)
  // ============================================================================
  const rainCount = 650;
  const rainPositions = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainPositions[i * 3] = (Math.random() - 0.5) * 34;
    rainPositions[i * 3 + 1] = Math.random() * 14;
    rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 34;
  }
  const rainGeo = trackGeo(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = trackMat(
    new THREE.PointsMaterial({
      color: 0x94a3b8,
      size: 0.09,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );
  const rainPoints = new THREE.Points(rainGeo, rainMat);
  rainPoints.frustumCulled = false;
  scene.add(rainPoints);

  return {
    colliders,
    doors,
    pickups,
    interactProps,
    hidingSpots,
    interactTargets,
    monsterRig: {
      root: mRoot,
      torso: mTorso,
      head: mHead,
      leftArm: mLeftArm,
      rightArm: mRightArm,
      leftLeg: mLeftLeg,
      rightLeg: mRightLeg,
      eyeMeshes: [eyeL, eyeR],
    },
    rainPoints,
    rainPositions,
    mansionCeilingLights,
    beaconLight,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function radWithinPlayable(x: number, z: number): boolean {
  return Math.abs(x) < 42 && Math.abs(z) < 42;
}
