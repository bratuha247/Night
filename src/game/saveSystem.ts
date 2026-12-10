import {
  ACHIEVEMENTS,
  CHARACTER_SKINS,
  DAILY_REWARDS,
  ITEM_CATALOG,
  SHOP_ITEMS,
} from './data';
import type { GameSettings, InventoryItem, PlayerSaveData } from '../types/game';

const STORAGE_KEY = 'dark_night_last_survivor_save_v1';

export function getDefaultSettings(): GameSettings {
  return {
    graphicsQuality: 'medium',
    renderScale: 1.0,
    targetFps: 60,
    sensitivity: 1.0,
    musicVolume: 0.55,
    sfxVolume: 0.75,
    muted: false,
    language: 'en',
    showTouchControls: 'auto',
  };
}

export function createDefaultSave(): PlayerSaveData {
  return {
    version: 1,
    playerName: 'Survivor #09',
    level: 1,
    xp: 0,
    coins: 150,
    currentMissionId: 1,
    completedMissions: [],
    unlockedSkins: ['skin_survivor'],
    equippedSkin: 'skin_survivor',
    ownedShopItems: [],
    flashlightTier: 1,
    batteryTier: 1,
    cosmeticCharm: null,
    inventory: [
      { ...ITEM_CATALOG.flashlight_std, quantity: 1 },
      { ...ITEM_CATALOG.battery_cell, quantity: 2 },
      { ...ITEM_CATALOG.medkit_field, quantity: 1 },
    ],
    unlockedAchievements: [],
    dailyStreak: 0,
    lastDailyClaimDate: null,
    stats: {
      doorsOpened: 0,
      itemsCollected: 0,
      timesHidden: 0,
      escapesCompleted: 0,
      totalPlaySeconds: 0,
    },
    settings: getDefaultSettings(),
  };
}

export function xpNeededForLevel(level: number): number {
  return 150 + (level - 1) * 110;
}

export function addXpAndLevelUp(save: PlayerSaveData, xpGain: number): PlayerSaveData {
  let xp = save.xp + Math.max(0, Math.round(xpGain));
  let level = save.level;
  while (xp >= xpNeededForLevel(level)) {
    xp -= xpNeededForLevel(level);
    level += 1;
  }
  return { ...save, xp, level };
}

export function addItemToInventory(
  inventory: InventoryItem[],
  itemId: string,
  amount = 1,
): InventoryItem[] {
  const def = ITEM_CATALOG[itemId];
  if (!def) return inventory;
  const idx = inventory.findIndex((item) => item.id === itemId);
  if (idx >= 0) {
    const next = inventory.slice();
    next[idx] = { ...next[idx], quantity: next[idx].quantity + amount };
    return next;
  }
  return [...inventory, { ...def, quantity: amount }];
}

export function consumeItemFromInventory(
  inventory: InventoryItem[],
  itemId: string,
  amount = 1,
): { inventory: InventoryItem[]; consumed: boolean } {
  const idx = inventory.findIndex((item) => item.id === itemId);
  if (idx < 0 || inventory[idx].quantity < amount) {
    return { inventory, consumed: false };
  }
  const next = inventory.slice();
  const rem = next[idx].quantity - amount;
  if (rem <= 0 && next[idx].category !== 'flashlight') {
    next.splice(idx, 1);
  } else {
    next[idx] = { ...next[idx], quantity: Math.max(0, rem) };
  }
  return { inventory: next, consumed: true };
}

export function purchaseShopItem(
  save: PlayerSaveData,
  shopItemId: string,
): { save: PlayerSaveData; ok: boolean; reason?: string } {
  const item = SHOP_ITEMS.find((s) => s.id === shopItemId);
  if (!item) return { save, ok: false, reason: 'Item not found' };
  if (item.category !== 'consumable' && save.ownedShopItems.includes(shopItemId)) {
    return { save, ok: false, reason: 'Already owned' };
  }
  if (save.coins < item.price) {
    return { save, ok: false, reason: 'Not enough coins' };
  }

  let next: PlayerSaveData = {
    ...save,
    coins: save.coins - item.price,
    ownedShopItems:
      item.category === 'consumable'
        ? save.ownedShopItems
        : [...save.ownedShopItems, shopItemId],
  };

  if (item.category === 'flashlight_upgrade' && item.tier) {
    next.flashlightTier = Math.max(next.flashlightTier, item.tier);
  } else if (item.category === 'battery_upgrade' && item.tier) {
    next.batteryTier = Math.max(next.batteryTier, item.tier);
  } else if (item.category === 'cosmetic') {
    next.cosmeticCharm = item.name;
  } else if (item.id === 'consumable_medkit') {
    next.inventory = addItemToInventory(next.inventory, 'medkit_field', 1);
  } else if (item.id === 'consumable_battery') {
    next.inventory = addItemToInventory(next.inventory, 'battery_cell', 1);
  }

  return { save: next, ok: true };
}

export function purchaseOrEquipSkin(
  save: PlayerSaveData,
  skinId: string,
): { save: PlayerSaveData; ok: boolean; reason?: string } {
  const skin = CHARACTER_SKINS.find((s) => s.id === skinId);
  if (!skin) return { save, ok: false, reason: 'Skin not found' };

  if (save.unlockedSkins.includes(skinId)) {
    return { save: { ...save, equippedSkin: skinId }, ok: true };
  }
  if (save.coins < skin.price) {
    return { save, ok: false, reason: 'Not enough coins' };
  }
  return {
    save: {
      ...save,
      coins: save.coins - skin.price,
      unlockedSkins: [...save.unlockedSkins, skinId],
      equippedSkin: skinId,
    },
    ok: true,
  };
}

export function canClaimDailyReward(save: PlayerSaveData, todayIso: string): boolean {
  return save.lastDailyClaimDate !== todayIso;
}

export function claimDailyReward(
  save: PlayerSaveData,
  todayIso: string,
): { save: PlayerSaveData; claimed: boolean; rewardCoins: number } {
  if (!canClaimDailyReward(save, todayIso)) {
    return { save, claimed: false, rewardCoins: 0 };
  }
  const dayIndex = save.dailyStreak % DAILY_REWARDS.length;
  const reward = DAILY_REWARDS[dayIndex];
  let inv = save.inventory;
  if (dayIndex === 0 || dayIndex === 2) inv = addItemToInventory(inv, 'battery_cell', 1);
  else if (dayIndex === 1) inv = addItemToInventory(inv, 'medkit_field', 1);
  else if (dayIndex === 3 || dayIndex === 5) inv = addItemToInventory(inv, 'medkit_field', 2);
  else if (dayIndex === 4) inv = addItemToInventory(inv, 'battery_cell', 2);
  else {
    inv = addItemToInventory(inv, 'medkit_field', 2);
    inv = addItemToInventory(inv, 'battery_cell', 2);
  }

  return {
    save: {
      ...save,
      coins: save.coins + reward.coins,
      dailyStreak: save.dailyStreak + 1,
      lastDailyClaimDate: todayIso,
      inventory: inv,
    },
    claimed: true,
    rewardCoins: reward.coins,
  };
}

export function unlockAchievement(
  save: PlayerSaveData,
  achievementId: string,
): { save: PlayerSaveData; newlyUnlocked: boolean } {
  if (save.unlockedAchievements.includes(achievementId)) {
    return { save, newlyUnlocked: false };
  }
  const def = ACHIEVEMENTS.find((a) => a.id === achievementId);
  if (!def) return { save, newlyUnlocked: false };
  return {
    save: {
      ...save,
      coins: save.coins + def.rewardCoins,
      unlockedAchievements: [...save.unlockedAchievements, achievementId],
    },
    newlyUnlocked: true,
  };
}

export function completeMissionInSave(
  save: PlayerSaveData,
  missionId: number,
  rewardCoins: number,
  rewardXp: number,
): PlayerSaveData {
  const completedMissions = save.completedMissions.includes(missionId)
    ? save.completedMissions
    : [...save.completedMissions, missionId];
  const nextMission = Math.min(10, Math.max(save.currentMissionId, missionId + 1));
  let updated: PlayerSaveData = {
    ...save,
    coins: save.coins + rewardCoins,
    completedMissions,
    currentMissionId: nextMission,
    stats: {
      ...save.stats,
      escapesCompleted: save.stats.escapesCompleted + (missionId === 10 ? 1 : 0),
    },
  };
  updated = addXpAndLevelUp(updated, rewardXp);

  if (missionId === 1) updated = unlockAchievement(updated, 'ach_first_escape').save;
  if (missionId === 3) updated = unlockAchievement(updated, 'ach_lights_on').save;
  if (missionId === 8) updated = unlockAchievement(updated, 'ach_lab_truth').save;
  if (missionId === 10) updated = unlockAchievement(updated, 'ach_last_survivor').save;

  return updated;
}

export function loadSaveData(): PlayerSaveData {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultSave();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSave();
    const parsed = JSON.parse(raw) as Partial<PlayerSaveData>;
    const base = createDefaultSave();
    return {
      ...base,
      ...parsed,
      stats: { ...base.stats, ...(parsed.stats ?? {}) },
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      inventory: Array.isArray(parsed.inventory) && parsed.inventory.length > 0
        ? parsed.inventory
        : base.inventory,
      unlockedSkins: Array.isArray(parsed.unlockedSkins) && parsed.unlockedSkins.length > 0
        ? parsed.unlockedSkins
        : base.unlockedSkins,
      completedMissions: Array.isArray(parsed.completedMissions)
        ? parsed.completedMissions
        : [],
      ownedShopItems: Array.isArray(parsed.ownedShopItems) ? parsed.ownedShopItems : [],
      unlockedAchievements: Array.isArray(parsed.unlockedAchievements)
        ? parsed.unlockedAchievements
        : [],
    };
  } catch {
    return createDefaultSave();
  }
}

export function persistSaveData(save: PlayerSaveData): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function getTodayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
