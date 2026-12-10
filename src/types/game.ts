export type GameScreenState = 'title' | 'playing' | 'paused' | 'gameover';

export type ModalTab =
  | null
  | 'missions'
  | 'inventory'
  | 'shop'
  | 'characters'
  | 'settings'
  | 'daily'
  | 'about';

export type GraphicsQuality = 'low' | 'medium' | 'high';
export type LanguageCode = 'en' | 'es' | 'ru' | 'fr' | 'de';

export type AIState =
  | 'PATROL'
  | 'INVESTIGATE'
  | 'SEARCH'
  | 'CHASE'
  | 'SEARCH_HIDING'
  | 'RETURN';

export type ItemCategory =
  | 'key'
  | 'flashlight'
  | 'battery'
  | 'medkit'
  | 'document'
  | 'special';

export interface InventoryItem {
  id: string;
  name: string;
  category: ItemCategory;
  description: string;
  quantity: number;
  inspectNote?: string;
}

export interface MissionObjective {
  id: string;
  label: string;
  type: 'collect' | 'interact' | 'reach';
  targetId: string;
}

export interface MissionDef {
  id: number;
  title: string;
  zone: string;
  briefing: string;
  objectives: MissionObjective[];
  rewardCoins: number;
  rewardXp: number;
  spawnPos: [number, number, number];
  spawnYaw: number;
}

export interface ShopItem {
  id: string;
  name: string;
  category: 'flashlight_upgrade' | 'battery_upgrade' | 'skin' | 'cosmetic' | 'consumable';
  price: number;
  description: string;
  tier?: number;
  accentColor?: string;
}

export interface CharacterSkin {
  id: string;
  name: string;
  title: string;
  description: string;
  price: number;
  sleeveColor: string;
  flashlightTint: string;
  staminaBonus: number;
  stealthBonus: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
}

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  renderScale: number; // 0.6 to 1.0
  targetFps: 30 | 60;
  sensitivity: number; // 0.3 to 2.5
  musicVolume: number; // 0 to 1
  sfxVolume: number; // 0 to 1
  muted: boolean;
  language: LanguageCode;
  showTouchControls: 'auto' | 'always' | 'off';
}

export interface PlayerSaveData {
  version: number;
  playerName: string;
  level: number;
  xp: number;
  coins: number;
  currentMissionId: number;
  completedMissions: number[];
  unlockedSkins: string[];
  equippedSkin: string;
  ownedShopItems: string[];
  flashlightTier: number; // 1..3
  batteryTier: number; // 1..3
  cosmeticCharm: string | null;
  inventory: InventoryItem[];
  unlockedAchievements: string[];
  dailyStreak: number;
  lastDailyClaimDate: string | null; // YYYY-MM-DD
  stats: {
    doorsOpened: number;
    itemsCollected: number;
    timesHidden: number;
    escapesCompleted: number;
    totalPlaySeconds: number;
  };
  settings: GameSettings;
}

export interface LiveHudSnapshot {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  battery: number;
  maxBattery: number;
  flashlightOn: boolean;
  isCrouching: boolean;
  isHiding: boolean;
  zoneName: string;
  aiState: AIState;
  monsterDistance: number;
  interactPrompt: string | null;
  completedObjectiveIds: string[];
  elapsedSeconds: number;
  damageFlash: number;
  statusBanner: string | null;
}

export interface EndRunSummary {
  outcome: 'mission_complete' | 'victory' | 'defeat';
  missionId: number;
  missionTitle: string;
  elapsedSeconds: number;
  coinsEarned: number;
  xpEarned: number;
  objectivesCompleted: number;
  objectivesTotal: number;
  damageTaken: number;
  isFinalEscape: boolean;
}
