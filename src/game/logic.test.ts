import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addItemToInventory,
  addXpAndLevelUp,
  claimDailyReward,
  completeMissionInSave,
  consumeItemFromInventory,
  createDefaultSave,
  purchaseOrEquipSkin,
  purchaseShopItem,
} from './saveSystem';
import {
  ceilingHeightAt,
  clampCameraFromWalls,
  groundHeightAt,
  hasLineOfSight,
  movePlayerCapsule,
  resolveCircleWallCollisions,
  type BoxCollider,
} from './physics';
import {
  createMonsterContext,
  stepMonsterAI,
} from './aiStateMachine';
import { MISSIONS } from './data';

test('save system: inventory add, consume, and shop upgrades', () => {
  let save = createDefaultSave();
  assert.equal(save.coins, 150);
  assert.equal(save.flashlightTier, 1);

  // Add and consume medkit
  save = { ...save, inventory: addItemToInventory(save.inventory, 'medkit_field', 1) };
  const med = save.inventory.find((i) => i.id === 'medkit_field');
  assert.equal(med?.quantity, 2);

  const res = consumeItemFromInventory(save.inventory, 'medkit_field', 1);
  assert.equal(res.consumed, true);
  assert.equal(res.inventory.find((i) => i.id === 'medkit_field')?.quantity, 1);

  // Cannot buy expensive upgrade without coins
  const failBuy = purchaseShopItem(save, 'flash_tier_3');
  assert.equal(failBuy.ok, false);

  // Grant coins and buy battery tier 2 (160 coins)
  save = { ...save, coins: 300 };
  const buy = purchaseShopItem(save, 'batt_tier_2');
  assert.equal(buy.ok, true);
  assert.equal(buy.save.batteryTier, 2);
  assert.equal(buy.save.coins, 140);
});

test('save system: character skin unlock & equip, daily reward, and mission progression', () => {
  let save = createDefaultSave();
  save = { ...save, coins: 400 };

  const skinRes = purchaseOrEquipSkin(save, 'skin_ranger');
  assert.equal(skinRes.ok, true);
  assert.equal(skinRes.save.equippedSkin, 'skin_ranger');
  assert.equal(skinRes.save.coins, 160);

  // Daily reward claims once per date
  const daily1 = claimDailyReward(skinRes.save, '2026-12-09');
  assert.equal(daily1.claimed, true);
  assert.equal(daily1.rewardCoins, 75);
  const dailyDup = claimDailyReward(daily1.save, '2026-12-09');
  assert.equal(dailyDup.claimed, false);

  // Complete mission 10 awards XP, levels up, unlocks achievement
  const leveled = addXpAndLevelUp(daily1.save, 350);
  assert.ok(leveled.level >= 2);

  const afterM1 = completeMissionInSave(leveled, 1, 120, 150);
  assert.ok(afterM1.completedMissions.includes(1));
  assert.equal(afterM1.currentMissionId, 2);
  assert.ok(afterM1.unlockedAchievements.includes('ach_first_escape'));
  assert.equal(MISSIONS.length, 10);
});

test('physics: AABB collision pushout, capsule sub-stepping, diagonal wall sliding, ceiling & camera clip', () => {
  const wall: BoxCollider = {
    id: 'wall_test',
    minX: -1,
    maxX: 1,
    minY: 0,
    maxY: 3,
    minZ: -1,
    maxZ: 1,
    active: true,
    blocksSight: true,
  };

  const pos = { x: 1.2, y: 0, z: 0 };
  resolveCircleWallCollisions(pos, 0.5, [wall]);
  assert.ok(pos.x >= 1.49, `expected pushout >= 1.5, got ${pos.x}`);

  // High-velocity movePlayerCapsule cannot tunnel through a 0.4m thick wall
  const thinWall: BoxCollider = {
    id: 'thin_wall',
    minX: -5,
    maxX: 5,
    minY: 0,
    maxY: 3.2,
    minZ: -0.2,
    maxZ: 0.2,
    active: true,
    blocksSight: true,
  };
  const cap = { x: 0, y: 0, z: 1.0 };
  // Attempt to move straight across wall (-3m in Z) + diagonally (+1.5m in X)
  movePlayerCapsule(cap, 1.5, -3.0, 0.42, 1.72, [thinWall]);
  assert.ok(cap.z >= 0.61, `player tunneled through thin wall: z=${cap.z}`);
  assert.ok(cap.x > 1.2, `player did not slide smoothly along wall: x=${cap.x}`);

  // Map outer bounds prevent exiting playable area
  const edge = { x: 42, y: 0, z: 42 };
  movePlayerCapsule(edge, 10, 10, 0.42, 1.72, []);
  assert.ok(edge.x <= 43.2 && edge.z <= 43.2);

  // Indoor floor & ceiling clamps (Mansion & Basement/Lab)
  assert.equal(groundHeightAt(8, -16), 0);
  assert.equal(ceilingHeightAt(8, -16), 3.12);
  assert.equal(ceilingHeightAt(0, 0), 3.12);
  assert.equal(ceilingHeightAt(0, 30), Infinity);

  const indoorJump = { x: 0, y: 2.5, z: 0 };
  movePlayerCapsule(indoorJump, 0, 0, 0.42, 1.72, []);
  assert.ok(indoorJump.y + 1.72 <= 3.1201, `player pierced ceiling: ${indoorJump.y + 1.72}`);

  // Camera anti-clipping keeps camera outside wall volume
  const cam = { x: 0, y: 1.65, z: 0.25 };
  clampCameraFromWalls(cam, [thinWall], 0.28);
  assert.ok(cam.z >= 0.47, `camera clipped inside wall: z=${cam.z}`);

  // Sight blocked by active wall and open when door opens
  assert.equal(hasLineOfSight(-3, 1.5, 0, 3, 1.5, 0, [wall]), false);
  wall.active = false;
  assert.equal(hasLineOfSight(-3, 1.5, 0, 3, 1.5, 0, [wall]), true);
});

test('monster AI state machine: patrol -> investigate -> chase -> windup -> strike damage -> recovery -> search hiding', () => {
  const ctx = createMonsterContext(0, 0, [{ x: 10, z: 0 }, { x: 10, z: 10 }]);
  assert.equal(ctx.state, 'PATROL');

  // Loud noise at (5, 0) triggers INVESTIGATE
  stepMonsterAI(
    ctx,
    0.1,
    {
      x: 5,
      y: 0,
      z: 0,
      isHiding: false,
      isCrouching: false,
      isRunning: true,
      flashlightOn: false,
      noiseLevel: 0.9,
      stealthMultiplier: 1,
      hidingSpotId: null,
    },
    [],
    [],
  );
  assert.equal(ctx.state, 'INVESTIGATE');

  // Direct sight triggers CHASE
  ctx.yaw = Math.PI / 2; // Facing +X toward (5, 0)
  stepMonsterAI(
    ctx,
    0.1,
    {
      x: 5,
      y: 0,
      z: 0,
      isHiding: false,
      isCrouching: false,
      isRunning: false,
      flashlightOn: true,
      noiseLevel: 0.1,
      stealthMultiplier: 1,
      hidingSpotId: null,
    },
    [],
    [],
  );
  assert.equal(ctx.state, 'CHASE');

  // Close range attack sequence: MUST play ATTACK_WINDUP before ATTACK_STRIKE can damage
  ctx.x = 3.5;
  ctx.z = 0;
  const closePlayer = {
    x: 4.8,
    y: 0,
    z: 0,
    isHiding: false,
    isCrouching: false,
    isRunning: false,
    flashlightOn: true,
    noiseLevel: 0,
    stealthMultiplier: 1,
    hidingSpotId: null,
  };
  const startAttack = stepMonsterAI(ctx, 0.05, closePlayer, [], []);
  assert.equal(startAttack.animPhase, 'ATTACK_WINDUP');
  assert.equal(startAttack.didAttackPlayer, false, 'Monster must never deal damage during windup');

  // Step through windup and strike climax
  let hitCount = 0;
  let sawStrike = false;
  let sawRecovery = false;
  for (let i = 0; i < 20; i++) {
    const out = stepMonsterAI(ctx, 0.06, closePlayer, [], []);
    if (out.animPhase === 'ATTACK_STRIKE') sawStrike = true;
    if (out.animPhase === 'ATTACK_RECOVERY') sawRecovery = true;
    if (out.didAttackPlayer) {
      assert.equal(out.animPhase, 'ATTACK_STRIKE', 'Damage must only occur during ATTACK_STRIKE');
      hitCount++;
    }
  }
  assert.equal(sawStrike, true);
  assert.equal(sawRecovery, true);
  assert.equal(hitCount, 1, 'Each swing must deal damage exactly once');

  // Player enters nearby hiding wardrobe -> monster transitions to SEARCH_HIDING
  ctx.attackPhase = 'NONE';
  ctx.state = 'CHASE';
  stepMonsterAI(
    ctx,
    0.1,
    {
      x: 5,
      y: 0,
      z: 0,
      isHiding: true,
      isCrouching: false,
      isRunning: false,
      flashlightOn: false,
      noiseLevel: 0,
      stealthMultiplier: 1,
      hidingSpotId: 'wardrobe_1',
    },
    [],
    [{ id: 'wardrobe_1', x: 5.5, z: 0 }],
  );
  assert.equal(ctx.state, 'SEARCH_HIDING');
});
