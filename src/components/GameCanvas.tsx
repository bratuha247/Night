import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CHARACTER_SKINS, ITEM_CATALOG, MISSIONS } from '../game/data';
import { createProceduralTextures } from '../game/textures';
import { buildHorrorWorld } from '../game/worldBuilder';
import {
  ceilingHeightAt,
  clampCameraFromWalls,
  groundHeightAt,
  movePlayerCapsule,
} from '../game/physics';
import {
  createMonsterContext,
  stepMonsterAI,
  type MonsterAnimPhase,
} from '../game/aiStateMachine';
import { audioEngine } from '../game/audio';
import type {
  EndRunSummary,
  GameScreenState,
  LiveHudSnapshot,
  PlayerSaveData,
} from '../types/game';

export interface MobileInputState {
  moveX: number; // -1..1
  moveY: number; // -1..1 (forward = -1 or +1 normalized)
  lookDeltaX: number;
  lookDeltaY: number;
  isRunning: boolean;
  justJumped: boolean;
  justCrouched: boolean;
  justInteract: boolean;
  justFlashlight: boolean;
}

interface GameCanvasProps {
  screenState: GameScreenState;
  saveData: PlayerSaveData;
  activeMissionId: number;
  runNonce: number;
  mobileInputRef: React.MutableRefObject<MobileInputState>;
  consumeUseItemRef: React.MutableRefObject<((itemId: string) => void) | null>;
  reviveTrigger: number;
  onHudUpdate: (snapshot: LiveHudSnapshot) => void;
  onCollectItem: (itemId: string) => void;
  onDoorOpened: () => void;
  onHideEntered: () => void;
  onMissionEnd: (summary: EndRunSummary) => void;
}

// Pre-allocated scratch vectors outside render loop (zero GC)
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _lookDir = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _centerNdc = new THREE.Vector2(0, 0);

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const GameCanvas: React.FC<GameCanvasProps> = ({
  screenState,
  saveData,
  activeMissionId,
  runNonce,
  mobileInputRef,
  consumeUseItemRef,
  reviveTrigger,
  onHudUpdate,
  onCollectItem,
  onDoorOpened,
  onHideEntered,
  onMissionEnd,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Latest props stored in refs so WebGL mount stays stable across React updates
  const screenRef = useRef(screenState);
  const saveRef = useRef(saveData);
  const missionIdRef = useRef(activeMissionId);
  const callbacksRef = useRef({
    onHudUpdate,
    onCollectItem,
    onDoorOpened,
    onHideEntered,
    onMissionEnd,
  });

  screenRef.current = screenState;
  saveRef.current = saveData;
  missionIdRef.current = activeMissionId;
  callbacksRef.current = {
    onHudUpdate,
    onCollectItem,
    onDoorOpened,
    onHideEntered,
    onMissionEnd,
  };

  // Simulation state ref accessible by reset/revive effects
  const simRef = useRef<{
    resetForMission: (missionId: number) => void;
    revivePlayer: () => void;
    applyGraphicsSettings: () => void;
  } | null>(null);

  useEffect(() => {
    simRef.current?.resetForMission(activeMissionId);
  }, [activeMissionId, runNonce]);

  useEffect(() => {
    if (reviveTrigger > 0) {
      simRef.current?.revivePlayer();
    }
  }, [reviveTrigger]);

  useEffect(() => {
    simRef.current?.applyGraphicsSettings();
  }, [
    saveData.settings.graphicsQuality,
    saveData.settings.renderScale,
    saveData.flashlightTier,
    saveData.equippedSkin,
  ]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const skyColor = 0x070b13;
    scene.background = new THREE.Color(skyColor);
    scene.fog = new THREE.FogExp2(skyColor, 0.036);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      72,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.08,
      140,
    );

    // Warm/Cool Lighting Rig (1 shadow-casting moonlight + cool hemisphere fill + lightning flash)
    const hemiLight = new THREE.HemisphereLight(0x475e88, 0x16191e, 0.72);
    scene.add(hemiLight);

    const moonLight = new THREE.DirectionalLight(0xc2d5ff, 0.95);
    moonLight.position.set(22, 34, 18);
    moonLight.castShadow = !isSoftwareGl;
    moonLight.shadow.mapSize.set(1024, 1024);
    moonLight.shadow.camera.left = -28;
    moonLight.shadow.camera.right = 28;
    moonLight.shadow.camera.top = 28;
    moonLight.shadow.camera.bottom = -28;
    moonLight.shadow.camera.near = 2;
    moonLight.shadow.camera.far = 90;
    moonLight.shadow.bias = -0.0005;
    moonLight.shadow.normalBias = 0.02;
    scene.add(moonLight);

    const lightningLight = new THREE.DirectionalLight(0xdbeafe, 0);
    lightningLight.position.set(-15, 40, -10);
    scene.add(lightningLight);

    // Player Dynamic Flashlight (SpotLight attached to camera)
    const flashlight = new THREE.SpotLight(0xfff2cc, 6.5, 32, Math.PI / 5.2, 0.45, 1.35);
    flashlight.position.set(0.18, -0.14, 0);
    flashlight.target.position.set(0, -0.14, -10);
    camera.add(flashlight);
    camera.add(flashlight.target);
    // First-person survivor arm + tactical flashlight rig attached to camera
    const fpArmGroup = new THREE.Group();
    fpArmGroup.position.set(0.25, -0.24, -0.34);
    const fpSleeveMat = new THREE.MeshStandardMaterial({ color: 0x3b4454, roughness: 0.85, metalness: 0.05 });
    const fpGloveMat = new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.75, metalness: 0.1 });
    const fpMetalMat = new THREE.MeshStandardMaterial({ color: 0x2a303a, roughness: 0.35, metalness: 0.8 });
    const fpLensMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffe484,
      emissiveIntensity: 1.6,
      roughness: 0.15,
    });
    const fpSleeveGeo = new THREE.BoxGeometry(0.1, 0.1, 0.34);
    const fpGloveGeo = new THREE.BoxGeometry(0.085, 0.085, 0.11);
    const fpTorchGeo = new THREE.CylinderGeometry(0.025, 0.021, 0.21, 10);
    fpTorchGeo.rotateX(Math.PI / 2);
    const fpLensGeo = new THREE.CylinderGeometry(0.029, 0.025, 0.028, 10);
    fpLensGeo.rotateX(Math.PI / 2);

    const fpSleeveMesh = new THREE.Mesh(fpSleeveGeo, fpSleeveMat);
    fpSleeveMesh.position.set(0.02, -0.02, 0.16);
    const fpGloveMesh = new THREE.Mesh(fpGloveGeo, fpGloveMat);
    fpGloveMesh.position.set(0, -0.01, -0.02);
    const fpTorchMesh = new THREE.Mesh(fpTorchGeo, fpMetalMat);
    fpTorchMesh.position.set(-0.01, 0.02, -0.09);
    const fpLensMesh = new THREE.Mesh(fpLensGeo, fpLensMat);
    fpLensMesh.position.set(-0.01, 0.02, -0.2);

    fpArmGroup.add(fpSleeveMesh, fpGloveMesh, fpTorchMesh, fpLensMesh);
    camera.add(fpArmGroup);
    scene.add(camera);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createProceduralTextures(maxAniso);
    const world = buildHorrorWorld(scene, textures, !isSoftwareGl);

    const applyGraphicsSettings = () => {
      const s = saveRef.current.settings;
      const baseDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      const qMult = s.graphicsQuality === 'low' ? 0.7 : s.graphicsQuality === 'medium' ? 0.88 : 1.0;
      renderer.setPixelRatio(Math.max(0.5, baseDpr * qMult * s.renderScale));
      renderer.shadowMap.enabled = !isSoftwareGl && s.graphicsQuality !== 'low';
      scene.fog = new THREE.FogExp2(skyColor, s.graphicsQuality === 'low' ? 0.042 : 0.034);

      const tier = saveRef.current.flashlightTier;
      const skin = CHARACTER_SKINS.find((sk) => sk.id === saveRef.current.equippedSkin) ?? CHARACTER_SKINS[0];
      flashlight.color.set(skin.flashlightTint);
      fpSleeveMat.color.set(skin.sleeveColor);
      fpLensMat.color.set(skin.flashlightTint);
      fpLensMat.emissive.set(skin.flashlightTint);
      flashlight.distance = tier === 1 ? 28 : tier === 2 ? 38 : 48;
      flashlight.angle = tier === 1 ? Math.PI / 5.4 : tier === 2 ? Math.PI / 4.6 : Math.PI / 4.0;
      flashlight.intensity = tier === 1 ? 6.2 : tier === 2 ? 7.8 : 9.4;
    };
    applyGraphicsSettings();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ============================================================================
    // LIVE SIMULATION STATE
    // ============================================================================
    const player = {
      x: 0,
      y: 0,
      z: 5.5,
      vy: 0,
      yaw: Math.PI,
      pitch: 0,
      eyeHeight: 1.65,
      onGround: true,
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      battery: 100,
      maxBattery: 100,
      flashlightOn: true,
      isCrouching: false,
      isHiding: false,
      hidingSpotId: null as string | null,
      preHideX: 0,
      preHideZ: 0,
      damageTaken: 0,
      damageFlash: 0,
      cameraShake: 0,
      hitstop: 0,
      stumbleVx: 0,
      stumbleVz: 0,
      hitRecoilPitch: 0,
      hitRoll: 0,
      landingDip: 0,
      interactAnim: 0,
      isDying: false,
      deathTimer: 0,
      walkDist: 0,
      lastStepDist: 0,
      powerRestored: false,
      completedObjectives: new Set<string>(),
      collectedSessionItems: new Set<string>(),
      elapsedSeconds: 0,
      statusBanner: null as string | null,
      bannerTimer: 0,
      ended: false,
    };

    const monster = createMonsterContext(-10, 18);
    let lightningTimer = 6.5;
    let lightningFlash = 0;
    let titleOrbitAngle = 0.6;
    let hudSyncTimer = 0;

    const showBanner = (msg: string, dur = 3.0) => {
      player.statusBanner = msg;
      player.bannerTimer = dur;
    };

    const setWardrobeColliderActive = (spotId: string | null, active: boolean) => {
      if (!spotId) return;
      const col = world.colliders.find((c) => c.id === `col_${spotId}`);
      if (col) col.active = active;
    };

    const resetForMission = (missionId: number) => {
      const m = MISSIONS.find((ms) => ms.id === missionId) ?? MISSIONS[0];
      const skin = CHARACTER_SKINS.find((sk) => sk.id === saveRef.current.equippedSkin) ?? CHARACTER_SKINS[0];
      player.x = m.spawnPos[0];
      player.z = m.spawnPos[2];
      player.y = groundHeightAt(player.x, player.z);
      player.vy = 0;
      player.yaw = m.spawnYaw;
      player.pitch = 0;
      player.eyeHeight = 1.65;
      player.onGround = true;
      player.hp = 100;
      player.maxHp = 100;
      player.maxStamina = 100 + skin.staminaBonus;
      player.stamina = player.maxStamina;
      player.battery = 100;
      player.flashlightOn = true;
      player.isCrouching = false;
      player.isHiding = false;
      player.hidingSpotId = null;
      player.damageTaken = 0;
      player.damageFlash = 0;
      player.cameraShake = 0;
      player.hitstop = 0;
      player.stumbleVx = 0;
      player.stumbleVz = 0;
      player.hitRecoilPitch = 0;
      player.hitRoll = 0;
      player.landingDip = 0;
      player.interactAnim = 0;
      player.isDying = false;
      player.deathTimer = 0;
      player.powerRestored = missionId >= 4;
      player.completedObjectives.clear();
      player.collectedSessionItems.clear();
      player.elapsedSeconds = 0;
      player.ended = false;
      camera.rotation.z = 0;
      camera.fov = 72;
      camera.updateProjectionMatrix();
      showBanner(`MISSION ${m.id}: ${m.title}`, 3.5);

      // Re-enable all wardrobe colliders
      world.colliders.forEach((c) => {
        if (c.id.startsWith('col_hide_')) c.active = true;
      });

      // Reset doors & pickups for clean mission run
      world.doors.forEach((d) => {
        const shouldStartOpen =
          (missionId >= 2 && d.id === 'door_mansion_front') ||
          (missionId >= 3 && d.id === 'door_study') ||
          (missionId >= 5 && d.id === 'door_basement_hatch') ||
          (missionId >= 6 && d.id === 'door_lab_airlock') ||
          (missionId >= 8 && d.id === 'door_forest_gate');
        d.isOpen = shouldStartOpen;
        d.targetAngle = shouldStartOpen ? Math.PI * 0.48 : 0;
        d.currentAngle = d.targetAngle;
        d.pivot.rotation.y = d.currentAngle;
        d.collider.active = !shouldStartOpen;
      });

      world.pickups.forEach((pk) => {
        pk.collected = false;
        pk.mesh.visible = true;
      });

      world.interactProps.forEach((pr) => {
        pr.activated = missionId >= 4 && pr.kind === 'breaker';
        if (pr.kind === 'breaker' && pr.indicatorLight) {
          const mat = pr.indicatorLight.material as THREE.MeshStandardMaterial;
          const col = pr.activated ? 0x22c55e : 0xef4444;
          mat.color.setHex(col);
          mat.emissive.setHex(col);
        }
      });

      // Place monster at a safe distance (>= 16m) from spawn so opening seconds are fair
      const spawnOffsetX = m.spawnPos[0] > 0 ? -16 : 16;
      const spawnOffsetZ = m.spawnPos[2] > 0 ? -14 : 14;
      monster.x = THREE.MathUtils.clamp(m.spawnPos[0] + spawnOffsetX, -36, 36);
      monster.z = THREE.MathUtils.clamp(m.spawnPos[2] + spawnOffsetZ, -30, 36);
      monster.state = 'PATROL';
      monster.animPhase = 'WALK';
      monster.attackPhase = 'NONE';
      monster.attackPhaseTimer = 0;
      monster.damageDealtThisSwing = false;
      monster.stateTimer = 0;
      monster.attackCooldown = 1.0;
    };

    const revivePlayer = () => {
      player.hp = 65;
      player.stamina = player.maxStamina;
      player.ended = false;
      player.isDying = false;
      player.deathTimer = 0;
      player.eyeHeight = 1.65;
      player.damageFlash = 0;
      player.stumbleVx = 0;
      player.stumbleVz = 0;
      player.hitRecoilPitch = 0;
      player.hitRoll = 0;
      camera.rotation.z = 0;
      monster.x = -monster.x * 0.7;
      monster.z = -monster.z * 0.7;
      monster.state = 'PATROL';
      monster.animPhase = 'WALK';
      monster.attackPhase = 'NONE';
      showBanner('Second Chance! Get to safety!', 3.0);
    };

    simRef.current = { resetForMission, revivePlayer, applyGraphicsSettings };
    resetForMission(missionIdRef.current);

    // Item consumption hook from Inventory modal
    consumeUseItemRef.current = (itemId: string) => {
      if (itemId === 'medkit_field') {
        player.hp = Math.min(player.maxHp, player.hp + 45);
        showBanner('Used Medical Kit (+45 HP)', 2.2);
      } else if (itemId === 'battery_cell') {
        player.battery = Math.min(player.maxBattery, player.battery + 45);
        showBanner('Loaded Battery Cell (+45% Charge)', 2.2);
      }
    };

    // ============================================================================
    // INPUT LISTENERS (Keyboard + PointerLock + Drag-Look Fallback)
    // ============================================================================
    const keysHeld = new Set<string>();
    let pointerDragging = false;
    let lastDragX = 0;
    let lastDragY = 0;

    const triggerFlashlight = () => {
      if (player.battery <= 0 && !player.flashlightOn) {
        showBanner('Battery depleted! Use a Battery Cell or recharge.', 2.2);
        return;
      }
      player.flashlightOn = !player.flashlightOn;
      audioEngine.playUiClick();
    };

    const completeObjective = (objId: string) => {
      const m = MISSIONS.find((ms) => ms.id === missionIdRef.current);
      if (!m) return;
      if (m.objectives.some((o) => o.id === objId)) {
        player.completedObjectives.add(objId);
      }
      // Check mission completion
      if (!player.ended && m.objectives.every((o) => player.completedObjectives.has(o.id))) {
        player.ended = true;
        audioEngine.playMissionComplete();
        if (document.pointerLockElement === renderer.domElement) {
          document.exitPointerLock?.();
        }
        callbacksRef.current.onMissionEnd({
          outcome: m.id === 10 ? 'victory' : 'mission_complete',
          missionId: m.id,
          missionTitle: m.title,
          elapsedSeconds: Math.round(player.elapsedSeconds),
          coinsEarned: m.rewardCoins,
          xpEarned: m.rewardXp,
          objectivesCompleted: m.objectives.length,
          objectivesTotal: m.objectives.length,
          damageTaken: Math.round(player.damageTaken),
          isFinalEscape: m.id === 10,
        });
      }
    };

    const tryInteract = () => {
      if (screenRef.current !== 'playing' || player.ended || player.isDying) return;

      // If currently hiding, exit hiding spot
      if (player.isHiding) {
        setWardrobeColliderActive(player.hidingSpotId, true);
        player.isHiding = false;
        player.hidingSpotId = null;
        player.x = player.preHideX;
        player.z = player.preHideZ;
        player.interactAnim = 1.0;
        audioEngine.playDoorSound(false);
        showBanner('Exited hiding spot.', 1.6);
        return;
      }

      // Check raycast target first, fallback to nearest interactable within 2.9m
      _raycaster.setFromCamera(_centerNdc, camera);
      const hits = _raycaster.intersectObjects(world.interactTargets, false);
      let hitType: string | null = null;
      let hitId: string | null = null;

      if (hits.length > 0 && hits[0].distance <= 3.3) {
        hitType = hits[0].object.userData.interactType;
        hitId = hits[0].object.userData.interactId;
      } else {
        // Proximity fallback for mobile comfort
        let bestDist = 2.75;
        for (const pk of world.pickups) {
          if (pk.collected) continue;
          const d = Math.hypot(pk.x - player.x, pk.z - player.z);
          if (d < bestDist) {
            bestDist = d;
            hitType = 'pickup';
            hitId = pk.id;
          }
        }
        for (const pr of world.interactProps) {
          const d = Math.hypot(pr.x - player.x, pr.z - player.z);
          if (d < bestDist) {
            bestDist = d;
            hitType = 'prop';
            hitId = pr.id;
          }
        }
        for (const dr of world.doors) {
          const d = Math.hypot(dr.collider.minX + 0.5 - player.x, dr.collider.minZ + 0.5 - player.z);
          if (d < bestDist + 0.6) {
            bestDist = d;
            hitType = 'door';
            hitId = dr.id;
          }
        }
      }

      if (!hitType || !hitId) return;

      if (hitType === 'pickup') {
        const pk = world.pickups.find((p) => p.id === hitId && !p.collected);
        if (!pk) return;
        player.interactAnim = 1.0;
        pk.collected = true;
        pk.mesh.visible = false;
        player.collectedSessionItems.add(pk.itemId);
        audioEngine.playPickup();
        callbacksRef.current.onCollectItem(pk.itemId);
        showBanner(`Collected: ${pk.name}`, 2.5);

        const m = MISSIONS.find((ms) => ms.id === missionIdRef.current);
        if (m) {
          m.objectives.forEach((o) => {
            if (o.type === 'collect' && o.targetId === pk.itemId) {
              completeObjective(o.id);
            }
          });
        }
      } else if (hitType === 'door') {
        const dr = world.doors.find((d) => d.id === hitId);
        if (!dr) return;
        if (!dr.isOpen && dr.requiresPower && !player.powerRestored) {
          audioEngine.playDoorSound(true);
          showBanner('Power required! Restore electricity at the Breaker Panel.', 2.6);
          return;
        }
        if (!dr.isOpen && dr.lockedKeyId) {
          const hasKey =
            player.collectedSessionItems.has(dr.lockedKeyId) ||
            saveRef.current.inventory.some((i) => i.id === dr.lockedKeyId);
          if (!hasKey) {
            const keyName = ITEM_CATALOG[dr.lockedKeyId]?.name ?? 'Required Key';
            audioEngine.playDoorSound(true);
            showBanner(`Locked! Needs ${keyName}.`, 2.6);
            return;
          }
        }
        player.interactAnim = 1.0;
        dr.isOpen = !dr.isOpen;
        dr.targetAngle = dr.isOpen ? Math.PI * 0.48 : 0;
        dr.collider.active = !dr.isOpen;
        audioEngine.playDoorSound(false);
        callbacksRef.current.onDoorOpened();
        if (dr.isOpen) {
          const m = MISSIONS.find((ms) => ms.id === missionIdRef.current);
          m?.objectives.forEach((o) => {
            if (o.type === 'interact' && o.targetId === dr.id) {
              completeObjective(o.id);
            }
          });
        }
      } else if (hitType === 'prop') {
        const pr = world.interactProps.find((p) => p.id === hitId);
        if (!pr) return;
        if (pr.kind === 'hiding') {
          player.interactAnim = 1.0;
          player.preHideX = player.x;
          player.preHideZ = player.z;
          setWardrobeColliderActive(pr.id, false);
          player.x = pr.x;
          player.z = pr.z;
          player.isHiding = true;
          player.hidingSpotId = pr.id;
          player.flashlightOn = false;
          audioEngine.playDoorSound(false);
          callbacksRef.current.onHideEntered();
          showBanner('Hiding inside wardrobe. Press [E] to exit.', 2.8);
        } else if (pr.kind === 'breaker') {
          if (pr.activated) return;
          const hasFuse =
            player.collectedSessionItems.has('special_fuse') ||
            saveRef.current.inventory.some((i) => i.id === 'special_fuse');
          if (!hasFuse && missionIdRef.current === 3) {
            audioEngine.playDoorSound(true);
            showBanner('Missing High-Voltage Fuse!', 2.5);
            return;
          }
          player.interactAnim = 1.0;
          pr.activated = true;
          player.powerRestored = true;
          if (pr.indicatorLight) {
            const mat = pr.indicatorLight.material as THREE.MeshStandardMaterial;
            mat.color.setHex(0x22c55e);
            mat.emissive.setHex(0x22c55e);
          }
          audioEngine.playPickup();
          showBanner('Electricity Restored! Basement Hatch unlocked.', 3.0);
          const m = MISSIONS.find((ms) => ms.id === missionIdRef.current);
          m?.objectives.forEach((o) => {
            if (o.type === 'interact' && o.targetId === pr.id) completeObjective(o.id);
          });
        } else if (pr.kind === 'terminal') {
          const hasSerum =
            player.collectedSessionItems.has('special_serum') ||
            saveRef.current.inventory.some((i) => i.id === 'special_serum');
          if (!hasSerum && missionIdRef.current === 8) {
            audioEngine.playDoorSound(true);
            showBanner('Extract the Origin Specimen Vial from Vat 09 first!', 2.6);
            return;
          }
          pr.activated = true;
          audioEngine.playPickup();
          showBanner('Origin Data Uploaded: Subject-09 mutation confirmed.', 3.0);
          const m = MISSIONS.find((ms) => ms.id === missionIdRef.current);
          m?.objectives.forEach((o) => {
            if (o.type === 'interact' && o.targetId === pr.id) completeObjective(o.id);
          });
        } else if (pr.kind === 'beacon') {
          const hasFlare =
            player.collectedSessionItems.has('special_flare') ||
            saveRef.current.inventory.some((i) => i.id === 'special_flare');
          if (!hasFlare && missionIdRef.current === 10) {
            audioEngine.playDoorSound(true);
            showBanner('Find the Rescue Signal Flare at the Cliff Outpost!', 2.6);
            return;
          }
          pr.activated = true;
          world.beaconLight.color.setHex(0x22c55e);
          world.beaconLight.intensity = 6.5;
          audioEngine.playMissionComplete();
          const m = MISSIONS.find((ms) => ms.id === missionIdRef.current);
          m?.objectives.forEach((o) => {
            if (o.type === 'interact' && o.targetId === pr.id) completeObjective(o.id);
          });
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      keysHeld.add(e.code);
      if (screenRef.current !== 'playing' || player.isDying || player.ended) return;
      if (e.code === 'KeyF') triggerFlashlight();
      if (e.code === 'KeyE') tryInteract();
      if (e.code === 'KeyC') {
        player.isCrouching = !player.isCrouching;
      }
      if (e.code === 'Space' && player.onGround && !player.isHiding) {
        player.vy = 5.4;
        player.onGround = false;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeld.delete(e.code);
    };

    const clearInputs = () => {
      keysHeld.clear();
      pointerDragging = false;
    };

    const onMouseDown = (e: MouseEvent) => {
      if (screenRef.current !== 'playing') return;
      audioEngine.unlock();
      pointerDragging = true;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      if (document.pointerLockElement !== renderer.domElement && renderer.domElement.requestPointerLock) {
        try {
          renderer.domElement.requestPointerLock();
        } catch {
          // Ignore pointer lock rejection in headless/sandboxed iframes
        }
      }
    };

    const onMouseUp = () => {
      pointerDragging = false;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (screenRef.current !== 'playing') return;
      const sens = 0.0022 * saveRef.current.settings.sensitivity;
      if (document.pointerLockElement === renderer.domElement) {
        player.yaw -= e.movementX * sens;
        player.pitch = THREE.MathUtils.clamp(player.pitch - e.movementY * sens, -1.35, 1.35);
      } else if (pointerDragging) {
        const dx = e.clientX - lastDragX;
        const dy = e.clientY - lastDragY;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        player.yaw -= dx * sens * 1.4;
        player.pitch = THREE.MathUtils.clamp(player.pitch - dy * sens * 1.4, -1.35, 1.35);
      }
    };

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    window.addEventListener('resize', onResize);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);

    // ============================================================================
    // MAIN GAME LOOP (Software WebGL Safe via afterDraw)
    // ============================================================================
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const detectZoneName = (x: number, z: number): string => {
      if (x >= -12 && x <= 12 && z >= -12 && z <= 12) return 'Abandoned Mansion';
      if (x >= 4 && x <= 26 && z >= -19 && z < -12) return 'Underground Basement';
      if (x >= 4 && x <= 26 && z >= -32 && z < -19) return 'Abandoned Laboratory';
      if (x <= -4 && z >= 20) return 'Old Village';
      if (x <= -26 && z >= 32) return 'Cliffside Extraction';
      return 'Dark Forest';
    };

    const tick = (now: number) => {
      if (disposed) return;
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      const state = screenRef.current;

      // Rain particle pooling update (always active outdoors; hide drops inside mansion/lab roofs)
      if (state !== 'paused') {
        const rPos = world.rainPositions;
        const centerX = state === 'title' ? 0 : player.x;
        const centerZ = state === 'title' ? 20 : player.z;
        for (let i = 0; i < rPos.length; i += 3) {
          rPos[i + 1] -= dt * 16.5;
          const rx = rPos[i];
          const rz = rPos[i + 2];
          const underRoof =
            (rx >= -12.4 && rx <= 12.4 && rz >= -12.4 && rz <= 12.4) ||
            (rx >= 4 && rx <= 26 && rz >= -32 && rz <= -12);
          if (rPos[i + 1] < 0 || (underRoof && rPos[i + 1] < 3.6)) {
            rPos[i] = centerX + (Math.random() - 0.5) * 34;
            rPos[i + 1] = 12 + Math.random() * 3;
            rPos[i + 2] = centerZ + (Math.random() - 0.5) * 34;
          }
        }
        world.rainPoints.geometry.attributes.position.needsUpdate = true;

        // Lightning & thunder storm cadence
        lightningTimer -= dt;
        if (lightningTimer <= 0) {
          lightningTimer = 11 + Math.random() * 14;
          lightningFlash = 4.2;
          if (state === 'playing') audioEngine.playThunder();
        }
        if (lightningFlash > 0) {
          lightningFlash = Math.max(0, lightningFlash - dt * 12);
          lightningLight.intensity = lightningFlash;
        }
      }

      // Smoothly animate doors
      for (const dr of world.doors) {
        dr.currentAngle = THREE.MathUtils.damp(dr.currentAngle, dr.targetAngle, 8, dt);
        dr.pivot.rotation.y = dr.currentAngle;
      }

      // Spin & hover pickups
      const pulseTime = now * 0.0025;
      for (const pk of world.pickups) {
        if (!pk.collected) {
          pk.mesh.rotation.y = pulseTime;
          pk.mesh.position.y = pk.baseY + Math.sin(pulseTime * 1.4) * 0.08;
        }
      }

      // Mansion power lights flicker
      world.mansionCeilingLights.forEach((pl, idx) => {
        if (!player.powerRestored) {
          pl.intensity = idx === 0 ? 0.45 + Math.sin(now * 0.02) * 0.25 : 0.15;
        } else {
          pl.intensity = 2.4;
        }
      });

      const animateMonsterRig = (phase: MonsterAnimPhase, progress: number, speed: number) => {
        const mFloor = groundHeightAt(monster.x, monster.z);
        const rig = world.monsterRig;
        rig.root.position.set(monster.x, mFloor, monster.z);
        rig.root.rotation.y = monster.yaw;

        const eyeMat = rig.eyeMeshes[0]?.material as THREE.MeshStandardMaterial | undefined;
        let eyeGlow = 3.0;

        if (phase === 'VICTORY') {
          const roar = Math.sin(now * 0.012) * 0.16;
          rig.torso.rotation.x = -0.22 + roar;
          rig.head.rotation.set(-0.35, Math.sin(now * 0.008) * 0.25, 0);
          rig.leftArm.rotation.x = -2.35 + roar;
          rig.rightArm.rotation.x = -2.35 - roar;
          rig.leftLeg.rotation.x = 0.12;
          rig.rightLeg.rotation.x = -0.12;
          eyeGlow = 5.8;
        } else if (phase === 'DEFEAT') {
          rig.root.position.y = mFloor - 0.35;
          rig.torso.rotation.x = 0.72;
          rig.head.rotation.set(0.4, 0, 0);
          rig.leftArm.rotation.x = 0.25;
          rig.rightArm.rotation.x = 0.25;
          eyeGlow = 0.6;
        } else if (phase === 'ATTACK_WINDUP') {
          const lift = -0.7 - 1.35 * progress;
          rig.torso.rotation.x = -0.18 * progress;
          rig.head.rotation.set(-0.2 * progress, 0, 0);
          rig.leftArm.rotation.x = lift;
          rig.rightArm.rotation.x = lift;
          const stride = Math.sin(now * 0.01) * 0.3;
          rig.leftLeg.rotation.x = stride;
          rig.rightLeg.rotation.x = -stride;
          eyeGlow = 3.2 + progress * 2.6;
        } else if (phase === 'ATTACK_STRIKE') {
          const slash = -2.05 + progress * 2.9; // Fast downward claw swipe
          rig.torso.rotation.x = -0.18 + progress * 0.64;
          rig.head.rotation.set(0.18 * progress, 0, 0);
          rig.leftArm.rotation.x = slash;
          rig.rightArm.rotation.x = slash * 0.92;
          rig.leftLeg.rotation.x = 0.4;
          rig.rightLeg.rotation.x = -0.4;
          eyeGlow = 6.2;
        } else if (phase === 'ATTACK_RECOVERY') {
          const settle = 0.85 * (1 - progress) - 0.25 * progress;
          rig.torso.rotation.x = 0.46 * (1 - progress) + 0.08 * progress;
          rig.head.rotation.set(0.1 * (1 - progress), 0, 0);
          rig.leftArm.rotation.x = settle;
          rig.rightArm.rotation.x = settle;
          rig.leftLeg.rotation.x = 0.15 * (1 - progress);
          rig.rightLeg.rotation.x = -0.15 * (1 - progress);
          eyeGlow = 4.2 - progress * 1.2;
        } else if (phase === 'SEARCH') {
          const scan = Math.sin(now * 0.0045) * 0.52;
          rig.torso.rotation.x = 0.14;
          rig.head.rotation.set(0.08, scan, Math.sin(now * 0.003) * 0.14);
          rig.leftArm.rotation.x = -0.45 + Math.sin(now * 0.004) * 0.18;
          rig.rightArm.rotation.x = -0.45 - Math.sin(now * 0.004) * 0.18;
          rig.leftLeg.rotation.x = 0.08;
          rig.rightLeg.rotation.x = -0.08;
          eyeGlow = 3.6;
        } else if (phase === 'RUN') {
          const stride = Math.sin(now * 0.015) * 0.82;
          rig.torso.rotation.x = 0.26;
          rig.head.rotation.set(-0.1, 0, 0);
          rig.leftLeg.rotation.x = stride;
          rig.rightLeg.rotation.x = -stride;
          rig.leftArm.rotation.x = -0.65 - stride * 0.7;
          rig.rightArm.rotation.x = -0.65 + stride * 0.7;
          eyeGlow = 4.8;
        } else if (phase === 'WALK' && speed > 0.1) {
          const stride = Math.sin(now * 0.0085) * 0.55;
          rig.torso.rotation.x = 0.07;
          rig.head.rotation.set(0, Math.sin(now * 0.002) * 0.12, 0);
          rig.leftLeg.rotation.x = stride;
          rig.rightLeg.rotation.x = -stride;
          rig.leftArm.rotation.x = -stride * 0.65;
          rig.rightArm.rotation.x = stride * 0.65;
        } else {
          // IDLE breathing
          const breath = Math.sin(now * 0.003) * 0.05;
          rig.torso.rotation.x = 0.04 + breath;
          rig.head.rotation.set(breath, Math.sin(now * 0.0018) * 0.15, 0);
          rig.leftLeg.rotation.x = 0;
          rig.rightLeg.rotation.x = 0;
          rig.leftArm.rotation.x = -0.1 + breath;
          rig.rightArm.rotation.x = -0.1 - breath;
        }
        if (eyeMat) eyeMat.emissiveIntensity = eyeGlow;
      };

      if (state === 'title') {
        // Live World Camera Tour framing the Abandoned Mansion facade & Stalker silhouette
        titleOrbitAngle += dt * 0.16;
        const camX = 3.2 + Math.sin(titleOrbitAngle) * 6.5;
        const camZ = 20.2 + Math.cos(titleOrbitAngle) * 1.2;
        camera.position.set(camX, 3.2 + Math.sin(titleOrbitAngle * 1.4) * 0.3, camZ);
        camera.rotation.z = 0;
        camera.lookAt(-1.2, 2.3, 10.5);
        flashlight.intensity = 0;
        fpArmGroup.visible = false;

        // Ambient monster patrol on title screen
        monster.x = Math.sin(titleOrbitAngle * 2.1) * 7;
        monster.z = 16.5;
        monster.yaw = Math.cos(titleOrbitAngle * 2.1) > 0 ? Math.PI / 2 : -Math.PI / 2;
        animateMonsterRig('WALK', 0, 2.2);
      } else if (state === 'playing' && !player.ended) {
        let wantsRun = false;

        if (player.isDying) {
          // Smooth player collapse / fall death animation before showing defeat screen
          player.deathTimer += dt;
          const t = Math.min(1, player.deathTimer / 0.85);
          const easeOut = 1 - Math.pow(1 - t, 3);
          const floorY = groundHeightAt(player.x, player.z);
          player.eyeHeight = THREE.MathUtils.lerp(1.5, 0.24, easeOut);
          player.damageFlash = Math.max(0.65, player.damageFlash - dt * 0.4);
          player.cameraShake = Math.max(0, player.cameraShake - dt * 1.8);
          player.flashlightOn = false;

          // Keep stumbling slightly on the first 0.2s while collapsing
          if (Math.hypot(player.stumbleVx, player.stumbleVz) > 0.05) {
            const stumblePos = { x: player.x, y: player.y, z: player.z };
            movePlayerCapsule(
              stumblePos,
              player.stumbleVx * dt,
              player.stumbleVz * dt,
              0.42,
              0.9,
              world.colliders,
            );
            player.x = stumblePos.x;
            player.z = stumblePos.z;
            player.y = Math.max(floorY, stumblePos.y);
            const damp = Math.exp(-8 * dt);
            player.stumbleVx *= damp;
            player.stumbleVz *= damp;
          }

          // Monster celebrates victory
          const aiOut = stepMonsterAI(
            monster,
            dt,
            {
              x: player.x,
              y: player.y,
              z: player.z,
              isHiding: false,
              isCrouching: false,
              isRunning: false,
              flashlightOn: false,
              noiseLevel: 0,
              stealthMultiplier: 1,
              hidingSpotId: null,
              isDead: true,
            },
            world.colliders,
            world.hidingSpots,
            missionIdRef.current,
          );
          animateMonsterRig(aiOut.animPhase, aiOut.animProgress, 0);

          if (player.deathTimer >= 0.85) {
            player.ended = true;
            const m = MISSIONS.find((ms) => ms.id === missionIdRef.current) ?? MISSIONS[0];
            if (document.pointerLockElement === renderer.domElement) {
              document.exitPointerLock?.();
            }
            callbacksRef.current.onMissionEnd({
              outcome: 'defeat',
              missionId: m.id,
              missionTitle: m.title,
              elapsedSeconds: Math.round(player.elapsedSeconds),
              coinsEarned: Math.round(player.completedObjectives.size * 25),
              xpEarned: Math.round(player.completedObjectives.size * 30),
              objectivesCompleted: player.completedObjectives.size,
              objectivesTotal: m.objectives.length,
              damageTaken: Math.round(player.damageTaken),
              isFinalEscape: false,
            });
          }
        } else if (player.hitstop > 0) {
          // Hitstop freeze for heavy hits while camera shake decays
          player.hitstop = Math.max(0, player.hitstop - dt);
        } else {
          player.elapsedSeconds += dt;
          if (player.bannerTimer > 0) {
            player.bannerTimer -= dt;
            if (player.bannerTimer <= 0) player.statusBanner = null;
          }

          // Consume mobile edge triggers
          const mob = mobileInputRef.current;
          if (mob.justFlashlight) {
            mob.justFlashlight = false;
            triggerFlashlight();
          }
          if (mob.justCrouched) {
            mob.justCrouched = false;
            player.isCrouching = !player.isCrouching;
          }
          if (mob.justJumped) {
            mob.justJumped = false;
            if (player.onGround && !player.isHiding) {
              player.vy = 5.4;
              player.onGround = false;
            }
          }
          if (mob.justInteract) {
            mob.justInteract = false;
            tryInteract();
          }

          // Apply mobile look deltas
          if (mob.lookDeltaX !== 0 || mob.lookDeltaY !== 0) {
            const sens = 0.0035 * saveRef.current.settings.sensitivity;
            player.yaw -= mob.lookDeltaX * sens;
            player.pitch = THREE.MathUtils.clamp(player.pitch - mob.lookDeltaY * sens, -1.35, 1.35);
            mob.lookDeltaX = 0;
            mob.lookDeltaY = 0;
          }

          // Movement Intent
          let moveForward = 0;
          let moveStrafe = 0;
          if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) moveForward += 1;
          if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) moveForward -= 1;
          if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) moveStrafe += 1;
          if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) moveStrafe -= 1;

          moveForward += -mob.moveY;
          moveStrafe += mob.moveX;

          const inputMag = Math.hypot(moveForward, moveStrafe);
          if (inputMag > 1) {
            moveForward /= inputMag;
            moveStrafe /= inputMag;
          }

          wantsRun =
            (keysHeld.has('ShiftLeft') || keysHeld.has('ShiftRight') || mob.isRunning) &&
            !player.isCrouching &&
            inputMag > 0.15 &&
            player.stamina > 2;

          const moveSpeed = player.isHiding
            ? 0
            : player.isCrouching
            ? 2.35
            : wantsRun
            ? 6.1
            : 3.85;

          if (wantsRun) {
            player.stamina = Math.max(0, player.stamina - dt * 22);
          } else {
            player.stamina = Math.min(player.maxStamina, player.stamina + dt * 15);
          }

          let moveDeltaX = 0;
          let moveDeltaZ = 0;
          let currentNoise = 0;
          if (!player.isHiding && inputMag > 0.05) {
            _forward.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
            _right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
            const vx = (_forward.x * moveForward + _right.x * moveStrafe) * moveSpeed;
            const vz = (_forward.z * moveForward + _right.z * moveStrafe) * moveSpeed;
            moveDeltaX = vx * dt;
            moveDeltaZ = vz * dt;

            const stepLen = Math.hypot(moveDeltaX, moveDeltaZ);
            player.walkDist += stepLen;
            if (player.walkDist - player.lastStepDist >= (wantsRun ? 1.75 : 2.1)) {
              player.lastStepDist = player.walkDist;
              const indoor = detectZoneName(player.x, player.z) !== 'Dark Forest';
              audioEngine.playFootstep(wantsRun, indoor);
            }
            currentNoise = wantsRun ? 0.85 : player.isCrouching ? 0.08 : 0.35;
          }

          // Combine player input + hit stumble velocity through capsule physics
          const totalDx = moveDeltaX + player.stumbleVx * dt;
          const totalDz = moveDeltaZ + player.stumbleVz * dt;
          const capsuleH = player.isCrouching ? 1.12 : 1.72;
          if (!player.isHiding && (Math.abs(totalDx) > 1e-5 || Math.abs(totalDz) > 1e-5)) {
            const capsulePos = { x: player.x, y: player.y, z: player.z };
            movePlayerCapsule(capsulePos, totalDx, totalDz, 0.42, capsuleH, world.colliders);
            player.x = capsulePos.x;
            player.y = capsulePos.y;
            player.z = capsulePos.z;
          }
          const stumbleDamp = Math.exp(-8.5 * dt);
          player.stumbleVx *= stumbleDamp;
          player.stumbleVz *= stumbleDamp;

          // Vertical gravity, ceiling clamp & landing dip animation
          const prevOnGround = player.onGround;
          const prevVy = player.vy;
          const floorY = groundHeightAt(player.x, player.z);
          const ceilY = ceilingHeightAt(player.x, player.z);
          if (!player.onGround || player.y > floorY) {
            player.vy -= 14.5 * dt;
            player.y += player.vy * dt;
            if (player.y + capsuleH > ceilY) {
              player.y = Math.max(floorY, ceilY - capsuleH);
              if (player.vy > 0) player.vy = 0;
            }
            if (player.y <= floorY) {
              player.y = floorY;
              player.vy = 0;
              player.onGround = true;
              if (!prevOnGround && prevVy < -1.5) {
                player.landingDip = Math.min(0.22, Math.abs(prevVy) * 0.032);
                const indoor = detectZoneName(player.x, player.z) !== 'Dark Forest';
                audioEngine.playFootstep(false, indoor);
              }
            }
          } else {
            player.y = floorY;
          }

          // Smooth crouch height, landing dip & interaction reach decay
          const targetBaseEye = player.isCrouching ? 1.05 : 1.65;
          player.eyeHeight = THREE.MathUtils.damp(player.eyeHeight, targetBaseEye, 11, dt);
          player.landingDip = THREE.MathUtils.damp(player.landingDip, 0, 12, dt);
          player.interactAnim = Math.max(0, player.interactAnim - dt * 3.6);

          // Subtle sprinting FOV kick
          const targetFov = wantsRun ? 76.5 : player.isCrouching ? 69.5 : 72;
          if (Math.abs(camera.fov - targetFov) > 0.05) {
            camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 9, dt);
            camera.updateProjectionMatrix();
          }

          // Flashlight battery management
          const battTier = saveRef.current.batteryTier;
          const drainRate = battTier === 1 ? 1.85 : battTier === 2 ? 1.25 : 0.8;
          if (player.flashlightOn) {
            player.battery = Math.max(0, player.battery - dt * drainRate);
            if (player.battery <= 0) {
              player.flashlightOn = false;
              showBanner('Flashlight battery died!', 2.2);
            }
          } else if (battTier >= 3) {
            player.battery = Math.min(player.maxBattery, player.battery + dt * 2.2);
          }

          // Mission 5 zone reach check
          if (missionIdRef.current === 5 && player.x > 10 && player.x < 26 && player.z < -21 && player.z > -32) {
            completeObjective('m5_enter');
          }

          // Monster AI State Machine
          const skin = CHARACTER_SKINS.find((sk) => sk.id === saveRef.current.equippedSkin) ?? CHARACTER_SKINS[0];
          const prevMonsterState = monster.state;
          const aiOut = stepMonsterAI(
            monster,
            dt,
            {
              x: player.x,
              y: player.y,
              z: player.z,
              isHiding: player.isHiding,
              isCrouching: player.isCrouching,
              isRunning: wantsRun,
              flashlightOn: player.flashlightOn,
              noiseLevel: currentNoise,
              stealthMultiplier: 1 - skin.stealthBonus,
              hidingSpotId: player.hidingSpotId,
              isDead: false,
            },
            world.colliders,
            world.hidingSpots,
            missionIdRef.current,
          );

          const mDist = Math.hypot(player.x - monster.x, player.z - monster.z);
          if (aiOut.stateChanged && monster.state === 'CHASE' && prevMonsterState !== 'CHASE') {
            audioEngine.playMonsterGrowl(mDist);
            showBanner('THE STALKER SPOTTED YOU! Run or hide!', 2.4);
          }
          if (aiOut.footstepTriggered) {
            audioEngine.playMonsterFootstep(mDist);
          }
          if (aiOut.didAttackPlayer) {
            player.hp = Math.max(0, player.hp - aiOut.attackDamage);
            player.damageTaken += aiOut.attackDamage;
            player.damageFlash = 1.0;
            player.cameraShake = 0.95;
            player.hitstop = 0.055;
            audioEngine.playPlayerHurt();

            // Stumble backward impulse away from monster + hit camera tilt
            const kDx = player.x - monster.x;
            const kDz = player.z - monster.z;
            const kLen = Math.hypot(kDx, kDz) || 1;
            player.stumbleVx = (kDx / kLen) * 5.6;
            player.stumbleVz = (kDz / kLen) * 5.6;
            player.hitRecoilPitch = 0.22;
            player.hitRoll = (Math.random() > 0.5 ? 1 : -1) * 0.24;

            if (player.hp <= 0 && !player.isDying && !player.ended) {
              if (player.isHiding) {
                setWardrobeColliderActive(player.hidingSpotId, true);
                player.isHiding = false;
                player.hidingSpotId = null;
              }
              player.isDying = true;
              player.deathTimer = 0;
              player.isCrouching = false;
              player.flashlightOn = false;
              showBanner('FATAL WOUND!', 1.5);
            }
          }

          animateMonsterRig(aiOut.animPhase, aiOut.animProgress, aiOut.speed);
        }

        // Camera & Flashlight placement (always updates smoothly even during hitstop/dying)
        if (!player.isDying) {
          player.damageFlash = Math.max(0, player.damageFlash - dt * 2.2);
          player.cameraShake = Math.max(0, player.cameraShake - dt * 2.4);
        }
        player.hitRecoilPitch = THREE.MathUtils.damp(player.hitRecoilPitch, 0, 9, dt);
        player.hitRoll = THREE.MathUtils.damp(player.hitRoll, 0, 9, dt);

        const bobAmp = player.isHiding || player.isDying ? 0 : wantsRun ? 0.068 : 0.04;
        const bob = Math.sin(player.walkDist * 2.6) * bobAmp;
        const shakeX = (Math.random() - 0.5) * player.cameraShake * player.cameraShake * 0.17;
        const shakeY = (Math.random() - 0.5) * player.cameraShake * player.cameraShake * 0.17;

        const camPos = {
          x: player.x + shakeX,
          y: player.y + player.eyeHeight - player.landingDip + bob + shakeY,
          z: player.z,
        };
        if (!player.isHiding) {
          clampCameraFromWalls(camPos, world.colliders, 0.28);
        }
        camera.position.set(camPos.x, camPos.y, camPos.z);

        const deathProgress = player.isDying ? 1 - Math.pow(1 - Math.min(1, player.deathTimer / 0.85), 3) : 0;
        const effPitch = THREE.MathUtils.clamp(
          player.pitch + player.hitRecoilPitch + deathProgress * 0.28,
          -1.38,
          1.38,
        );
        _lookDir.set(
          -Math.sin(player.yaw) * Math.cos(effPitch),
          Math.sin(effPitch),
          -Math.cos(player.yaw) * Math.cos(effPitch),
        );
        camera.lookAt(
          camera.position.x + _lookDir.x,
          camera.position.y + _lookDir.y,
          camera.position.z + _lookDir.z,
        );
        camera.rotateZ(player.hitRoll + deathProgress * 0.92);

        // Animate First-Person Survivor Arm & Flashlight Prop
        fpArmGroup.visible = !player.isHiding && !player.isDying;
        if (fpArmGroup.visible) {
          const swingX = Math.cos(player.walkDist * 1.3) * (wantsRun ? 0.022 : 0.011);
          const swingY = Math.abs(Math.sin(player.walkDist * 1.3)) * (wantsRun ? 0.022 : 0.01);
          const interactReach = Math.sin(player.interactAnim * Math.PI);
          fpArmGroup.position.set(
            0.25 + swingX - interactReach * 0.05,
            -0.24 - swingY - player.landingDip * 0.45 + interactReach * 0.03,
            -0.34 - interactReach * 0.14,
          );
          fpArmGroup.rotation.set(
            interactReach * 0.25 + (player.isCrouching ? -0.06 : 0) - player.hitRecoilPitch * 0.5,
            interactReach * 0.14,
            player.hitRoll * 0.4,
          );
        }

        const tier = saveRef.current.flashlightTier;
        const baseIntensity = tier === 1 ? 6.2 : tier === 2 ? 7.8 : 9.4;
        const flicker = player.battery < 18 && Math.sin(now * 0.05) > 0.6 ? 0.35 : 1;
        flashlight.intensity = player.flashlightOn && !player.isDying ? baseIntensity * flicker : 0;
        fpLensMat.emissiveIntensity = player.flashlightOn && !player.isDying ? 1.8 * flicker : 0.04;

        // Context prompt check & HUD throttled sync (~10Hz)
        hudSyncTimer += dt;
        if (hudSyncTimer >= 0.08) {
          hudSyncTimer = 0;
          let interactPrompt: string | null = null;
          if (player.isHiding) {
            interactPrompt = 'Press [E] / Interact to Exit Wardrobe';
          } else if (!player.isDying) {
            _raycaster.setFromCamera(_centerNdc, camera);
            const hits = _raycaster.intersectObjects(world.interactTargets, false);
            if (hits.length > 0 && hits[0].distance <= 3.3) {
              const t = hits[0].object.userData.interactType;
              const id = hits[0].object.userData.interactId;
              if (t === 'pickup') {
                const pk = world.pickups.find((p) => p.id === id && !p.collected);
                if (pk) interactPrompt = `[E] Pick up ${pk.name}`;
              } else if (t === 'door') {
                const dr = world.doors.find((d) => d.id === id);
                if (dr) interactPrompt = `[E] ${dr.isOpen ? 'Close' : 'Open'} ${dr.label}`;
              } else if (t === 'prop') {
                const pr = world.interactProps.find((p) => p.id === id);
                if (pr) interactPrompt = `[E] ${pr.label}`;
              }
            } else {
              // Check close pickup proximity
              for (const pk of world.pickups) {
                if (!pk.collected && Math.hypot(pk.x - player.x, pk.z - player.z) < 2.4) {
                  interactPrompt = `[E] Pick up ${pk.name}`;
                  break;
                }
              }
            }
          }

          callbacksRef.current.onHudUpdate({
            hp: Math.round(player.hp),
            maxHp: player.maxHp,
            stamina: Math.round(player.stamina),
            maxStamina: Math.round(player.maxStamina),
            battery: Math.round(player.battery),
            maxBattery: player.maxBattery,
            flashlightOn: player.flashlightOn,
            isCrouching: player.isCrouching,
            isHiding: player.isHiding,
            zoneName: detectZoneName(player.x, player.z),
            aiState: monster.state,
            monsterDistance: Math.round(Math.hypot(player.x - monster.x, player.z - monster.z)),
            interactPrompt,
            completedObjectiveIds: Array.from(player.completedObjectives),
            elapsedSeconds: Math.round(player.elapsedSeconds),
            damageFlash: player.damageFlash,
            statusBanner: player.statusBanner,
          });
        }
      } else if (state === 'gameover' && player.ended) {
        if (player.hp > 0) {
          animateMonsterRig('DEFEAT', 1, 0);
        } else {
          animateMonsterRig('VICTORY', 1, 0);
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(() => tick(performance.now()));
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      tick(performance.now());
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      world.dispose();
      textures.dispose();
      fpSleeveGeo.dispose();
      fpGloveGeo.dispose();
      fpTorchGeo.dispose();
      fpLensGeo.dispose();
      fpSleeveMat.dispose();
      fpGloveMat.dispose();
      fpMetalMat.dispose();
      fpLensMat.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="game-canvas-container"
      className="fixed inset-0 w-full h-full bg-[#06080e]"
    />
  );
};
