import type { AIState } from '../types/game';
import { hasLineOfSight, resolveCircleWallCollisions, type BoxCollider } from './physics';

export interface Waypoint {
  x: number;
  z: number;
}

export interface HidingSpotRef {
  id: string;
  x: number;
  z: number;
}

export type MonsterAnimPhase =
  | 'IDLE'
  | 'WALK'
  | 'RUN'
  | 'SEARCH'
  | 'ATTACK_WINDUP'
  | 'ATTACK_STRIKE'
  | 'ATTACK_RECOVERY'
  | 'VICTORY'
  | 'DEFEAT';

export interface MonsterContext {
  state: AIState;
  animPhase: MonsterAnimPhase;
  animTimer: number;
  x: number;
  z: number;
  yaw: number;
  stateTimer: number;
  patrolIndex: number;
  targetX: number;
  targetZ: number;
  lastKnownPlayerX: number;
  lastKnownPlayerZ: number;
  investigateSoundLevel: number;
  attackCooldown: number;
  windupTimer: number;
  attackPhase: 'NONE' | 'WINDUP' | 'STRIKE' | 'RECOVERY';
  attackPhaseTimer: number;
  damageDealtThisSwing: boolean;
  checkedHidingSpotId: string | null;
  waypoints: Waypoint[];
}

export interface PlayerPerceptionInput {
  x: number;
  y: number;
  z: number;
  isHiding: boolean;
  isCrouching: boolean;
  isRunning: boolean;
  flashlightOn: boolean;
  noiseLevel: number;
  stealthMultiplier: number;
  hidingSpotId: string | null;
  isDead?: boolean;
}

export interface MonsterStepOutput {
  didAttackPlayer: boolean;
  attackDamage: number;
  isWindup: boolean;
  animPhase: MonsterAnimPhase;
  animProgress: number; // 0..1 within attack phases
  stateChanged: boolean;
  speed: number;
  footstepTriggered: boolean;
}

export const MONSTER_PATROL_WAYPOINTS: Waypoint[] = [
  { x: 0, z: 16 },
  { x: 10, z: 10 },
  { x: 10, z: -8 },
  { x: 18, z: -18 },
  { x: -10, z: -8 },
  { x: -12, z: 16 },
  { x: -18, z: 26 },
  { x: -6, z: 28 },
];

export function createMonsterContext(
  startX = -10,
  startZ = 18,
  waypoints: Waypoint[] = MONSTER_PATROL_WAYPOINTS,
): MonsterContext {
  const first = waypoints[0] ?? { x: 0, z: 16 };
  return {
    state: 'PATROL',
    animPhase: 'WALK',
    animTimer: 0,
    x: startX,
    z: startZ,
    yaw: 0,
    stateTimer: 0,
    patrolIndex: 0,
    targetX: first.x,
    targetZ: first.z,
    lastKnownPlayerX: startX,
    lastKnownPlayerZ: startZ,
    investigateSoundLevel: 0,
    attackCooldown: 0,
    windupTimer: 0,
    attackPhase: 'NONE',
    attackPhaseTimer: 0,
    damageDealtThisSwing: false,
    checkedHidingSpotId: null,
    waypoints,
  };
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function canMonsterSeePlayer(
  ctx: MonsterContext,
  player: PlayerPerceptionInput,
  colliders: BoxCollider[],
): boolean {
  if (player.isHiding || player.isDead) return false;

  const dx = player.x - ctx.x;
  const dz = player.z - ctx.z;
  const dist = Math.hypot(dx, dz);

  let maxSight = player.flashlightOn ? 22 : 11.5;
  if (player.isCrouching) maxSight *= 0.72;
  if (player.isRunning) maxSight *= 1.2;
  maxSight *= player.stealthMultiplier;

  if (dist > maxSight) return false;

  if (dist > 2.8) {
    const angleToPlayer = Math.atan2(dx, dz);
    const diff = Math.abs(normalizeAngle(angleToPlayer - ctx.yaw));
    const halfFov = player.flashlightOn ? Math.PI * 0.44 : Math.PI * 0.34;
    if (diff > halfFov) return false;
  }

  return hasLineOfSight(ctx.x, 1.5, ctx.z, player.x, 1.35, player.z, colliders);
}

const WINDUP_DURATION = 0.38;
const STRIKE_DURATION = 0.24;
const RECOVERY_DURATION = 0.55;

export function stepMonsterAI(
  ctx: MonsterContext,
  dt: number,
  player: PlayerPerceptionInput,
  colliders: BoxCollider[],
  hidingSpots: HidingSpotRef[],
  missionDifficulty = 1,
): MonsterStepOutput {
  const prevState = ctx.state;
  ctx.stateTimer += dt;
  ctx.animTimer += dt;
  if (ctx.attackCooldown > 0) ctx.attackCooldown = Math.max(0, ctx.attackCooldown - dt);

  if (player.isDead) {
    ctx.animPhase = 'VICTORY';
    ctx.attackPhase = 'NONE';
    return {
      didAttackPlayer: false,
      attackDamage: 0,
      isWindup: false,
      animPhase: 'VICTORY',
      animProgress: 0,
      stateChanged: false,
      speed: 0,
      footstepTriggered: false,
    };
  }

  const distToPlayer = Math.hypot(player.x - ctx.x, player.z - ctx.z);
  const canSee = canMonsterSeePlayer(ctx, player, colliders);

  const hearRadius = (6 + player.noiseLevel * 18) * player.stealthMultiplier;
  const hearsPlayer = !player.isHiding && player.noiseLevel > 0.12 && distToPlayer <= hearRadius;

  // 1. State transitions (locked during active attack strike/recovery so animation finishes cleanly)
  if (ctx.attackPhase === 'NONE') {
    if (canSee) {
      ctx.lastKnownPlayerX = player.x;
      ctx.lastKnownPlayerZ = player.z;
      ctx.targetX = player.x;
      ctx.targetZ = player.z;
      if (ctx.state !== 'CHASE') {
        ctx.state = 'CHASE';
        ctx.stateTimer = 0;
        ctx.windupTimer = 0;
      }
    } else if (hearsPlayer) {
      ctx.lastKnownPlayerX = player.x;
      ctx.lastKnownPlayerZ = player.z;
      if (ctx.state === 'PATROL' || ctx.state === 'RETURN' || ctx.state === 'SEARCH') {
        ctx.state = 'INVESTIGATE';
        ctx.targetX = player.x;
        ctx.targetZ = player.z;
        ctx.stateTimer = 0;
      } else if (ctx.state === 'INVESTIGATE') {
        ctx.targetX = player.x;
        ctx.targetZ = player.z;
      }
    }
  }

  let speed = 2.4;
  let didAttackPlayer = false;
  let attackDamage = 0;
  let animProgress = 0;

  if (ctx.attackPhase !== 'NONE') {
    // Synchronized Attack State Machine: WINDUP -> STRIKE -> RECOVERY
    ctx.attackPhaseTimer += dt;
    ctx.targetX = player.x;
    ctx.targetZ = player.z;

    if (ctx.attackPhase === 'WINDUP') {
      speed = 1.3;
      ctx.animPhase = 'ATTACK_WINDUP';
      animProgress = Math.min(1, ctx.attackPhaseTimer / WINDUP_DURATION);
      if (ctx.attackPhaseTimer >= WINDUP_DURATION) {
        ctx.attackPhase = 'STRIKE';
        ctx.attackPhaseTimer = 0;
        ctx.damageDealtThisSwing = false;
      }
    } else if (ctx.attackPhase === 'STRIKE') {
      speed = 2.8; // Forward lunge during claw swipe
      ctx.animPhase = 'ATTACK_STRIKE';
      animProgress = Math.min(1, ctx.attackPhaseTimer / STRIKE_DURATION);
      // Damage only hits at strike climax AND only if player is still in reach and not hiding
      if (
        !ctx.damageDealtThisSwing &&
        animProgress >= 0.45 &&
        !player.isHiding &&
        distToPlayer <= 2.45 &&
        hasLineOfSight(ctx.x, 1.4, ctx.z, player.x, 1.2, player.z, colliders)
      ) {
        ctx.damageDealtThisSwing = true;
        didAttackPlayer = true;
        attackDamage = 26 + Math.min(14, missionDifficulty * 2);
      }
      if (ctx.attackPhaseTimer >= STRIKE_DURATION) {
        ctx.attackPhase = 'RECOVERY';
        ctx.attackPhaseTimer = 0;
        ctx.attackCooldown = 1.15;
      }
    } else if (ctx.attackPhase === 'RECOVERY') {
      speed = 0.35; // Brief recovery pause after swing
      ctx.animPhase = 'ATTACK_RECOVERY';
      animProgress = Math.min(1, ctx.attackPhaseTimer / RECOVERY_DURATION);
      if (ctx.attackPhaseTimer >= RECOVERY_DURATION) {
        ctx.attackPhase = 'NONE';
        ctx.attackPhaseTimer = 0;
      }
    }
  } else if (ctx.state === 'PATROL') {
    speed = 2.35 + missionDifficulty * 0.08;
    ctx.animPhase = 'WALK';
    const wp = ctx.waypoints[ctx.patrolIndex % ctx.waypoints.length];
    ctx.targetX = wp.x;
    ctx.targetZ = wp.z;
    const dWp = Math.hypot(wp.x - ctx.x, wp.z - ctx.z);
    if (dWp < 1.3) {
      ctx.patrolIndex = (ctx.patrolIndex + 1) % ctx.waypoints.length;
    }
  } else if (ctx.state === 'INVESTIGATE') {
    speed = 3.3 + missionDifficulty * 0.1;
    ctx.animPhase = 'WALK';
    const dTarget = Math.hypot(ctx.targetX - ctx.x, ctx.targetZ - ctx.z);
    if (dTarget < 1.2 || ctx.stateTimer > 6.5) {
      ctx.state = 'SEARCH';
      ctx.stateTimer = 0;
    }
  } else if (ctx.state === 'CHASE') {
    speed = 4.65 + missionDifficulty * 0.14;
    ctx.animPhase = 'RUN';
    if (canSee) {
      ctx.targetX = player.x;
      ctx.targetZ = player.z;
      ctx.stateTimer = 0;
    } else {
      ctx.targetX = ctx.lastKnownPlayerX;
      ctx.targetZ = ctx.lastKnownPlayerZ;
      const dLast = Math.hypot(ctx.targetX - ctx.x, ctx.targetZ - ctx.z);

      if (player.isHiding && distToPlayer < 10) {
        const nearestSpot = hidingSpots.find(
          (h) => Math.hypot(h.x - ctx.lastKnownPlayerX, h.z - ctx.lastKnownPlayerZ) < 6,
        );
        if (nearestSpot) {
          ctx.state = 'SEARCH_HIDING';
          ctx.checkedHidingSpotId = nearestSpot.id;
          ctx.targetX = nearestSpot.x;
          ctx.targetZ = nearestSpot.z;
          ctx.stateTimer = 0;
        }
      } else if (dLast < 1.3 || ctx.stateTimer > 4.5) {
        ctx.state = 'SEARCH';
        ctx.stateTimer = 0;
      }
    }

    // Begin attack animation sequence when in reach
    if (!player.isHiding && distToPlayer < 2.15 && ctx.attackCooldown <= 0) {
      ctx.attackPhase = 'WINDUP';
      ctx.attackPhaseTimer = 0;
      ctx.damageDealtThisSwing = false;
      ctx.animPhase = 'ATTACK_WINDUP';
    }
  } else if (ctx.state === 'SEARCH_HIDING') {
    speed = 3.1;
    const dSpot = Math.hypot(ctx.targetX - ctx.x, ctx.targetZ - ctx.z);
    if (dSpot < 1.8) {
      ctx.animPhase = 'SEARCH';
      if (ctx.stateTimer > 3.8) {
        ctx.state = 'SEARCH';
        ctx.stateTimer = 0;
        ctx.checkedHidingSpotId = null;
      }
    } else {
      ctx.animPhase = 'WALK';
      if (ctx.stateTimer > 6.5) {
        ctx.state = 'RETURN';
        ctx.stateTimer = 0;
      }
    }
  } else if (ctx.state === 'SEARCH') {
    speed = 0;
    ctx.animPhase = 'SEARCH';
    ctx.yaw += Math.sin(ctx.stateTimer * 2.4) * dt * 1.4;
    if (ctx.stateTimer > 4.2) {
      ctx.state = 'RETURN';
      ctx.stateTimer = 0;
    }
  } else if (ctx.state === 'RETURN') {
    speed = 2.55;
    ctx.animPhase = 'WALK';
    const wp = ctx.waypoints[ctx.patrolIndex % ctx.waypoints.length];
    ctx.targetX = wp.x;
    ctx.targetZ = wp.z;
    if (Math.hypot(wp.x - ctx.x, wp.z - ctx.z) < 1.6 || ctx.stateTimer > 8.0) {
      ctx.state = 'PATROL';
      ctx.stateTimer = 0;
    }
  }

  // 2. Locomotion towards target with sub-stepped collision
  const moveDx = ctx.targetX - ctx.x;
  const moveDz = ctx.targetZ - ctx.z;
  const moveDist = Math.hypot(moveDx, moveDz);
  let moved = 0;

  if (moveDist > 0.22 && ctx.state !== 'SEARCH' && speed > 0.05) {
    const desiredYaw = Math.atan2(moveDx, moveDz);
    const yawDiff = normalizeAngle(desiredYaw - ctx.yaw);
    ctx.yaw = normalizeAngle(ctx.yaw + yawDiff * Math.min(1, dt * 7));

    const totalStep = Math.min(moveDist, speed * dt);
    const subSteps = Math.max(1, Math.ceil(totalStep / 0.15));
    const prevX = ctx.x;
    const prevZ = ctx.z;
    for (let s = 0; s < subSteps; s++) {
      ctx.x += (moveDx / moveDist) * (totalStep / subSteps);
      ctx.z += (moveDz / moveDist) * (totalStep / subSteps);
      resolveCircleWallCollisions({ x: ctx.x, y: 0, z: ctx.z }, 0.55, colliders, 0, 2.1);
    }
    moved = Math.hypot(ctx.x - prevX, ctx.z - prevZ);
  } else if (ctx.attackPhase === 'NONE' && ctx.state !== 'SEARCH') {
    ctx.animPhase = 'IDLE';
  }

  return {
    didAttackPlayer,
    attackDamage,
    isWindup: ctx.attackPhase === 'WINDUP',
    animPhase: ctx.animPhase,
    animProgress,
    stateChanged: prevState !== ctx.state,
    speed: moved / Math.max(dt, 0.001),
    footstepTriggered:
      moved > 0.01 &&
      Math.floor((ctx.stateTimer - dt) * (ctx.state === 'CHASE' ? 3.2 : 2.2)) !==
        Math.floor(ctx.stateTimer * (ctx.state === 'CHASE' ? 3.2 : 2.2)),
  };
}
