import React, { useState } from 'react';
import {
  ACHIEVEMENTS,
  CHARACTER_SKINS,
  DAILY_REWARDS,
  MISSIONS,
  SHOP_ITEMS,
  TRANSLATIONS,
} from '../game/data';
import { canClaimDailyReward, getTodayIsoDate } from '../game/saveSystem';
import { showInterstitialAd, showRewardedAd } from '../game/admobBridge';
import type {
  EndRunSummary,
  GameSettings,
  InventoryItem,
  LanguageCode,
  ModalTab,
  PlayerSaveData,
} from '../types/game';

interface ModalsProps {
  activeModal: ModalTab;
  save: PlayerSaveData;
  isPlaying: boolean;
  onClose: () => void;
  onStartMission: (missionId: number) => void;
  onUseItem: (itemId: string) => void;
  onBuyShopItem: (shopItemId: string) => void;
  onSelectSkin: (skinId: string) => void;
  onClaimDaily: () => void;
  onUpdateSettings: (next: Partial<GameSettings>) => void;
  onToggleFullscreen: () => void;
}

export const GameModals: React.FC<ModalsProps> = ({
  activeModal,
  save,
  isPlaying,
  onClose,
  onStartMission,
  onUseItem,
  onBuyShopItem,
  onSelectSkin,
  onClaimDaily,
  onUpdateSettings,
  onToggleFullscreen,
}) => {
  const [inspectedItem, setInspectedItem] = useState<InventoryItem | null>(null);
  const [adStatusMsg, setAdStatusMsg] = useState<string | null>(null);

  if (!activeModal) return null;

  const today = getTodayIsoDate();
  const dailyReady = canClaimDailyReward(save, today);

  const renderHeader = (title: string) => (
    <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
      <h2 className="text-lg font-black tracking-[0.14em] uppercase text-[#f3ede2]">
        {title}
      </h2>
      <div className="flex items-center gap-3">
        <span className="text-xs font-bold tabular-nums text-[#facc15]">
          {save.coins} COINS
        </span>
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1 rounded bg-[#272b36] hover:bg-[#383e4d] text-xs font-bold text-white"
        >
          CLOSE
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-[rgba(4,5,8,0.86)] flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto horror-scroll bg-[#0e1117] border border-[rgba(196,158,108,0.3)] rounded-lg p-4 sm:p-6 shadow-2xl">
        {activeModal === 'missions' && (
          <>
            {renderHeader('10 Survival Missions')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {MISSIONS.map((m) => {
                const completed = save.completedMissions.includes(m.id);
                const unlocked = m.id <= save.currentMissionId || completed;
                return (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded border ${
                      unlocked
                        ? 'bg-[#151922] border-white/15'
                        : 'bg-[#0b0d12] border-white/5 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#c28e50] font-bold">
                      <span>Mission {m.id} · {m.zone}</span>
                      <span>
                        {completed ? 'COMPLETED' : unlocked ? 'READY' : 'LOCKED'}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-[#f3ede2] mt-1">{m.title}</div>
                    <p className="text-xs text-[#a1a8b5] mt-1 leading-relaxed">{m.briefing}</p>
                    <div className="flex items-center justify-between mt-3">
                      <span className="text-[11px] tabular-nums text-[#facc15]">
                        +{m.rewardCoins} Coins · +{m.rewardXp} XP
                      </span>
                      <button
                        type="button"
                        disabled={!unlocked}
                        onClick={() => onStartMission(m.id)}
                        className={`px-3 py-1.5 rounded text-xs font-bold ${
                          unlocked
                            ? 'bg-[#8b1a1a] hover:bg-[#a62121] text-white'
                            : 'bg-[#1d2028] text-gray-500 cursor-not-allowed'
                        }`}
                      >
                        DEPLOY
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeModal === 'inventory' && (
          <>
            {renderHeader('Survival Inventory')}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {save.inventory.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded bg-[#151922] border border-white/15 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wider text-[#c28e50] font-bold">
                          {item.category}
                        </span>
                        <span className="text-xs font-bold tabular-nums text-[#facc15]">
                          x{item.quantity}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-[#f3ede2] mt-1">{item.name}</div>
                      <p className="text-xs text-[#9ca3af] mt-1">{item.description}</p>
                    </div>
                    <div className="flex gap-2 mt-3">
                      <button
                        type="button"
                        onClick={() => setInspectedItem(item)}
                        className="flex-1 py-1.5 rounded bg-[#232834] hover:bg-[#313849] text-xs font-semibold text-[#e6e1d6]"
                      >
                        INSPECT
                      </button>
                      {(item.category === 'medkit' || item.category === 'battery') && (
                        <button
                          type="button"
                          disabled={!isPlaying || item.quantity <= 0}
                          onClick={() => onUseItem(item.id)}
                          className={`flex-1 py-1.5 rounded text-xs font-bold ${
                            isPlaying && item.quantity > 0
                              ? 'bg-[#15803d] hover:bg-[#16a34a] text-white'
                              : 'bg-[#1f242d] text-gray-500 cursor-not-allowed'
                          }`}
                        >
                          USE
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-4 rounded bg-[#12151d] border border-[rgba(196,158,108,0.25)]">
                <div className="text-[11px] uppercase tracking-wider text-[#c28e50] font-bold mb-2">
                  Item Inspection
                </div>
                {inspectedItem ? (
                  <div>
                    <div className="text-base font-bold text-white">{inspectedItem.name}</div>
                    <div className="text-xs text-[#a1a8b5] mt-2">{inspectedItem.description}</div>
                    {inspectedItem.inspectNote && (
                      <div className="mt-3 p-2.5 rounded bg-[#0a0c10] border border-white/10 text-xs italic text-[#e2d8c5]">
                        {inspectedItem.inspectNote}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-[#7c8493]">
                    Select any key, flashlight, battery, medical kit, document, or artifact to inspect its details.
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {activeModal === 'shop' && (
          <>
            {renderHeader('Survivor Supply Shop')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SHOP_ITEMS.map((item) => {
                const owned = item.category !== 'consumable' && save.ownedShopItems.includes(item.id);
                const canAfford = save.coins >= item.price;
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded bg-[#151922] border border-white/15 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wider text-[#c28e50] font-bold">
                          {item.category.replace('_', ' ')}
                        </span>
                        <span className="text-xs font-bold tabular-nums text-[#facc15]">
                          {item.price} COINS
                        </span>
                      </div>
                      <div className="text-sm font-bold text-[#f3ede2] mt-1">{item.name}</div>
                      <p className="text-xs text-[#9ca3af] mt-1">{item.description}</p>
                    </div>
                    <button
                      type="button"
                      disabled={owned || !canAfford}
                      onClick={() => onBuyShopItem(item.id)}
                      className={`mt-3 w-full py-2 rounded text-xs font-bold ${
                        owned
                          ? 'bg-[#1e293b] text-[#94a3b8] cursor-default'
                          : canAfford
                          ? 'bg-[#b45309] hover:bg-[#d97706] text-white'
                          : 'bg-[#1d2028] text-gray-500 cursor-not-allowed'
                      }`}
                    >
                      {owned ? 'OWNED' : canAfford ? `PURCHASE (${item.price})` : 'INSUFFICIENT COINS'}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeModal === 'characters' && (
          <>
            {renderHeader('Survivor Outfits & Characters')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {CHARACTER_SKINS.map((skin) => {
                const unlocked = save.unlockedSkins.includes(skin.id);
                const equipped = save.equippedSkin === skin.id;
                const canAfford = save.coins >= skin.price;
                return (
                  <div
                    key={skin.id}
                    className={`p-4 rounded border ${
                      equipped ? 'bg-[#1c212e] border-[#c28e50]' : 'bg-[#151922] border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="w-8 h-8 rounded border border-white/25"
                          style={{ backgroundColor: skin.sleeveColor }}
                        />
                        <div>
                          <div className="text-sm font-bold text-white">{skin.name}</div>
                          <div className="text-[11px] text-[#c28e50]">{skin.title}</div>
                        </div>
                      </div>
                      {!unlocked && (
                        <span className="text-xs font-bold tabular-nums text-[#facc15]">
                          {skin.price} COINS
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#9ca3af] mt-2">{skin.description}</p>
                    <div className="text-[11px] text-[#86efac] mt-2">
                      +{skin.staminaBonus} Max Stamina · +{Math.round(skin.stealthBonus * 100)}% Stealth
                    </div>
                    <button
                      type="button"
                      disabled={!unlocked && !canAfford}
                      onClick={() => onSelectSkin(skin.id)}
                      className={`mt-3 w-full py-2 rounded text-xs font-bold ${
                        equipped
                          ? 'bg-[#15803d] text-white'
                          : unlocked
                          ? 'bg-[#283142] hover:bg-[#37435a] text-white'
                          : canAfford
                          ? 'bg-[#8b1a1a] hover:bg-[#a62121] text-white'
                          : 'bg-[#1d2028] text-gray-500 cursor-not-allowed'
                      }`}
                    >
                      {equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : `UNLOCK (${skin.price})`}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeModal === 'daily' && (
          <>
            {renderHeader('Daily Rewards & Achievements')}
            <div className="mb-6">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#c28e50]">
                  7-Day Survival Streak (Day {(save.dailyStreak % 7) + 1})
                </span>
                <button
                  type="button"
                  disabled={!dailyReady}
                  onClick={onClaimDaily}
                  className={`px-4 py-1.5 rounded text-xs font-bold ${
                    dailyReady
                      ? 'bg-[#15803d] hover:bg-[#16a34a] text-white'
                      : 'bg-[#1f242d] text-gray-500 cursor-not-allowed'
                  }`}
                >
                  {dailyReady ? 'CLAIM TODAY REWARD' : 'CLAIMED TODAY'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
                {DAILY_REWARDS.map((d, idx) => {
                  const currentIdx = save.dailyStreak % 7;
                  const claimedBefore = idx < currentIdx;
                  const isToday = idx === currentIdx;
                  return (
                    <div
                      key={d.day}
                      className={`p-2 rounded border text-center ${
                        isToday && dailyReady
                          ? 'bg-[#192c22] border-[#4ade80]'
                          : claimedBefore
                          ? 'bg-[#12161e] border-white/10 opacity-60'
                          : 'bg-[#151922] border-white/10'
                      }`}
                    >
                      <div className="text-[10px] font-bold text-[#9ca3af]">DAY {d.day}</div>
                      <div className="text-xs font-black text-[#facc15] mt-1">{d.coins}c</div>
                      <div className="text-[10px] text-[#e2e8f0] mt-0.5">{d.bonus}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#c28e50] mb-2">
                Achievements ({save.unlockedAchievements.length}/{ACHIEVEMENTS.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ACHIEVEMENTS.map((ach) => {
                  const unlocked = save.unlockedAchievements.includes(ach.id);
                  return (
                    <div
                      key={ach.id}
                      className={`p-3 rounded border ${
                        unlocked ? 'bg-[#17221c] border-[#22c55e]/50' : 'bg-[#12151d] border-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">{ach.title}</span>
                        <span className="text-[11px] font-bold text-[#facc15]">+{ach.rewardCoins}c</span>
                      </div>
                      <p className="text-[11px] text-[#9ca3af] mt-1">{ach.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {activeModal === 'settings' && (
          <>
            {renderHeader('Settings & Mobile Optimization')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="flex flex-col gap-1.5">
                <span className="font-bold text-[#c28e50] uppercase">Graphics Quality</span>
                <select
                  value={save.settings.graphicsQuality}
                  onChange={(e) =>
                    onUpdateSettings({
                      graphicsQuality: e.target.value as GameSettings['graphicsQuality'],
                    })
                  }
                  className="bg-[#151922] border border-white/20 rounded px-3 py-2 text-white"
                >
                  <option value="low">Low (Budget Android Max FPS)</option>
                  <option value="medium">Medium (Balanced)</option>
                  <option value="high">High (Full Shadows)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-bold text-[#c28e50] uppercase">Language</span>
                <select
                  value={save.settings.language}
                  onChange={(e) =>
                    onUpdateSettings({ language: e.target.value as LanguageCode })
                  }
                  className="bg-[#151922] border border-white/20 rounded px-3 py-2 text-white"
                >
                  <option value="en">English</option>
                  <option value="es">Español</option>
                  <option value="ru">Русский</option>
                  <option value="fr">Français</option>
                  <option value="de">Deutsch</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-bold text-[#c28e50] uppercase">
                  Render Resolution Scale ({Math.round(save.settings.renderScale * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.6}
                  max={1.0}
                  step={0.1}
                  value={save.settings.renderScale}
                  onChange={(e) =>
                    onUpdateSettings({ renderScale: parseFloat(e.target.value) })
                  }
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-bold text-[#c28e50] uppercase">
                  Look Sensitivity ({save.settings.sensitivity.toFixed(1)}x)
                </span>
                <input
                  type="range"
                  min={0.4}
                  max={2.4}
                  step={0.1}
                  value={save.settings.sensitivity}
                  onChange={(e) =>
                    onUpdateSettings({ sensitivity: parseFloat(e.target.value) })
                  }
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-bold text-[#c28e50] uppercase">
                  Music Volume ({Math.round(save.settings.musicVolume * 100)}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={save.settings.musicVolume}
                  onChange={(e) =>
                    onUpdateSettings({ musicVolume: parseFloat(e.target.value) })
                  }
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-bold text-[#c28e50] uppercase">
                  Sound Effects Volume ({Math.round(save.settings.sfxVolume * 100)}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={save.settings.sfxVolume}
                  onChange={(e) =>
                    onUpdateSettings({ sfxVolume: parseFloat(e.target.value) })
                  }
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-bold text-[#c28e50] uppercase">Mobile Touch Controls</span>
                <select
                  value={save.settings.showTouchControls}
                  onChange={(e) =>
                    onUpdateSettings({
                      showTouchControls: e.target.value as GameSettings['showTouchControls'],
                    })
                  }
                  className="bg-[#151922] border border-white/20 rounded px-3 py-2 text-white"
                >
                  <option value="auto">Auto-Detect Touch / Mobile</option>
                  <option value="always">Always On</option>
                  <option value="off">Off (Desktop Only)</option>
                </select>
              </label>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="w-full py-2.5 rounded bg-[#262c3a] hover:bg-[#343c4e] font-bold text-white"
                >
                  TOGGLE FULLSCREEN MODE
                </button>
              </div>
            </div>
          </>
        )}

        {activeModal === 'about' && (
          <>
            {renderHeader('About Dark Night: The Last Survivor')}
            <div className="space-y-3 text-xs text-[#b5bcc9] leading-relaxed">
              <p>
                <strong className="text-white">DARK NIGHT: THE LAST SURVIVOR</strong> is a full 3D
                first-person horror survival experience engineered with Three.js, procedural PBR
                materials, Web Audio synthesis, and LocalStorage persistence for both desktop and
                Android APK packaging.
              </p>
              <div className="p-3 rounded bg-[#141822] border border-white/10">
                <div className="font-bold text-[#c28e50] uppercase mb-1">
                  Zones & Gameplay Tips
                </div>
                <ul className="list-disc pl-4 space-y-1">
                  <li>Explore the Abandoned Mansion, Underground Basement, Secret Lab, Old Village, and Dark Forest.</li>
                  <li>Sprint sparingly—footsteps and flashlight beams alert the Stalker AI.</li>
                  <li>Hide inside wooden wardrobes when chased, and wait until the monster returns to patrol.</li>
                </ul>
              </div>
              <div className="p-3 rounded bg-[#141822] border border-white/10">
                <div className="font-bold text-[#c28e50] uppercase mb-1">
                  Android AdMob Integration Hooks
                </div>
                <p>
                  Rewarded and Interstitial placement bridges are wired cleanly in{' '}
                  <code>admobBridge.ts</code> for native Android Capacitor/Cordova WebView SDKs.
                </p>
                <div className="flex flex-wrap gap-2 mt-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await showInterstitialAd('mission_complete_interstitial');
                      setAdStatusMsg(res.message);
                    }}
                    className="px-3 py-1.5 rounded bg-[#252b38] hover:bg-[#323a4b] font-semibold text-white"
                  >
                    Test Interstitial Hook
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await showRewardedAd('bonus_supply_drop');
                      setAdStatusMsg(res.message);
                    }}
                    className="px-3 py-1.5 rounded bg-[#252b38] hover:bg-[#323a4b] font-semibold text-white"
                  >
                    Test Rewarded Hook
                  </button>
                </div>
                {adStatusMsg && <div className="mt-2 text-[11px] text-[#93c5fd]">{adStatusMsg}</div>}
              </div>

              <div className="p-3 rounded bg-[#141822] border border-[#c28e50]/40">
                <div className="font-bold text-[#c28e50] uppercase mb-1">
                  Export Complete Source & Android Studio Project (.ZIP)
                </div>
                <p>
                  Download the full updated project archive including HTML/CSS/TypeScript source,
                  procedural 3D world & audio modules, offline <code>dist/</code> bundle,{' '}
                  <code>capacitor.config.json</code>, and the ready-to-compile{' '}
                  <code>android/</code> Android Studio project.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <a
                    href="./dark-night-last-survivor-project.zip"
                    download="dark-night-last-survivor-project.zip"
                    className="inline-flex items-center px-3.5 py-2 rounded bg-[#8b1a1a] hover:bg-[#a62121] font-bold text-white"
                  >
                    DOWNLOAD PROJECT ZIP
                  </a>
                  <span className="text-[11px] text-[#9ca3af]">
                    Build APK in Android Studio or via <code>cd android && ./gradlew assembleDebug</code>
                  </span>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

interface PauseModalProps {
  save: PlayerSaveData;
  onResume: () => void;
  onRestart: () => void;
  onOpenInventory: () => void;
  onOpenSettings: () => void;
  onMainMenu: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  save,
  onResume,
  onRestart,
  onOpenInventory,
  onOpenSettings,
  onMainMenu,
}) => {
  const t = TRANSLATIONS[save.settings.language] ?? TRANSLATIONS.en;
  return (
    <div className="fixed inset-0 z-40 bg-[rgba(4,5,8,0.82)] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#0e1117] border border-[rgba(196,158,108,0.35)] rounded-lg p-6 text-center shadow-2xl">
        <h2 className="text-2xl font-black tracking-[0.2em] text-[#f3ede2] mb-5">
          {t.paused}
        </h2>
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 rounded bg-[#8b1a1a] hover:bg-[#a62121] font-bold tracking-wider text-sm text-white"
          >
            {t.resume}
          </button>
          <button
            type="button"
            onClick={onOpenInventory}
            className="w-full py-2.5 rounded bg-[#1b202b] hover:bg-[#262d3d] font-semibold text-sm text-[#e6e1d6]"
          >
            {t.inventory}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full py-2.5 rounded bg-[#1b202b] hover:bg-[#262d3d] font-semibold text-sm text-[#e6e1d6]"
          >
            {t.settings}
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-2.5 rounded bg-[#1b202b] hover:bg-[#262d3d] font-semibold text-sm text-[#e6e1d6]"
          >
            {t.restart}
          </button>
          <button
            type="button"
            onClick={onMainMenu}
            className="w-full py-2.5 rounded bg-[#12151c] hover:bg-[#1c202b] border border-white/15 font-semibold text-sm text-[#a1a8b5]"
          >
            {t.mainMenu}
          </button>
        </div>
      </div>
    </div>
  );
};

interface EndScreenProps {
  summary: EndRunSummary;
  save: PlayerSaveData;
  onNextMission: () => void;
  onRetry: () => void;
  onReviveWithAd: () => void;
  onMainMenu: () => void;
}

export const EndScreenModal: React.FC<EndScreenProps> = ({
  summary,
  save,
  onNextMission,
  onRetry,
  onReviveWithAd,
  onMainMenu,
}) => {
  const t = TRANSLATIONS[save.settings.language] ?? TRANSLATIONS.en;
  const isWin = summary.outcome !== 'defeat';
  const [adNote, setAdNote] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-40 bg-[rgba(4,5,8,0.88)] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#0e1117] border border-[rgba(196,158,108,0.38)] rounded-lg p-6 text-center shadow-2xl">
        <div
          className={`text-xs font-bold uppercase tracking-[0.22em] ${
            isWin ? 'text-[#4ade80]' : 'text-[#f87171]'
          }`}
        >
          Mission {summary.missionId} · {summary.missionTitle}
        </div>
        <h2 className="text-2xl sm:text-3xl font-black tracking-[0.12em] text-[#f3ede2] mt-1 mb-5">
          {summary.outcome === 'victory'
            ? t.victory
            : summary.outcome === 'mission_complete'
            ? t.missionComplete
            : t.gameOver}
        </h2>

        <div className="grid grid-cols-3 gap-2.5 mb-5">
          <div className="p-3 rounded bg-[#151922] border border-white/10">
            <div className="text-[10px] uppercase text-[#9ca3af]">Time</div>
            <div className="text-base font-black tabular-nums text-white mt-0.5">
              {summary.elapsedSeconds}s
            </div>
          </div>
          <div className="p-3 rounded bg-[#151922] border border-white/10">
            <div className="text-[10px] uppercase text-[#9ca3af]">Coins</div>
            <div className="text-base font-black tabular-nums text-[#facc15] mt-0.5">
              +{summary.coinsEarned}
            </div>
          </div>
          <div className="p-3 rounded bg-[#151922] border border-white/10">
            <div className="text-[10px] uppercase text-[#9ca3af]">Objectives</div>
            <div className="text-base font-black tabular-nums text-[#86efac] mt-0.5">
              {summary.objectivesCompleted}/{summary.objectivesTotal}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          {isWin && summary.missionId < 10 ? (
            <button
              type="button"
              data-start="true"
              onClick={onNextMission}
              className="w-full py-3 rounded bg-[#15803d] hover:bg-[#16a34a] font-black tracking-wider text-sm text-white"
            >
              NEXT MISSION (M{summary.missionId + 1})
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRetry}
              className="w-full py-3 rounded bg-[#8b1a1a] hover:bg-[#a62121] font-black tracking-wider text-sm text-white"
            >
              {isWin ? 'PLAY AGAIN' : 'TRY AGAIN'}
            </button>
          )}

          {!isWin && (
            <button
              type="button"
              onClick={async () => {
                const res = await showRewardedAd('revive_second_chance');
                if (res.rewarded) {
                  onReviveWithAd();
                } else {
                  setAdNote(res.message);
                }
              }}
              className="w-full py-2.5 rounded bg-[#1d2432] hover:bg-[#293346] border border-[#38bdf8]/40 font-semibold text-xs text-[#bae6fd]"
            >
              WATCH REWARDED AD TO REVIVE (ADMOB HOOK)
            </button>
          )}

          <button
            type="button"
            onClick={onMainMenu}
            className="w-full py-2.5 rounded bg-[#141820] hover:bg-[#1e2430] border border-white/15 font-semibold text-sm text-[#cbd5e1]"
          >
            {t.mainMenu}
          </button>
          {adNote && <div className="text-[11px] text-[#93c5fd] mt-1">{adNote}</div>}
        </div>
      </div>
    </div>
  );
};
