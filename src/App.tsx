import { useCallback, useEffect, useRef, useState } from 'react';
import { GameCanvas, type MobileInputState } from './components/GameCanvas';
import { HUD } from './components/HUD';
import { MainMenu } from './components/MainMenu';
import { EndScreenModal, GameModals, PauseModal } from './components/Modals';
import { showInterstitialAd } from './game/admobBridge';
import { audioEngine } from './game/audio';
import {
  addItemToInventory,
  claimDailyReward,
  completeMissionInSave,
  consumeItemFromInventory,
  getTodayIsoDate,
  loadSaveData,
  persistSaveData,
  purchaseOrEquipSkin,
  purchaseShopItem,
  unlockAchievement,
} from './game/saveSystem';
import type {
  EndRunSummary,
  GameScreenState,
  GameSettings,
  LiveHudSnapshot,
  ModalTab,
  PlayerSaveData,
} from './types/game';

const INITIAL_HUD: LiveHudSnapshot = {
  hp: 100,
  maxHp: 100,
  stamina: 100,
  maxStamina: 100,
  battery: 100,
  maxBattery: 100,
  flashlightOn: true,
  isCrouching: false,
  isHiding: false,
  zoneName: 'Abandoned Mansion',
  aiState: 'PATROL',
  monsterDistance: 24,
  interactPrompt: null,
  completedObjectiveIds: [],
  elapsedSeconds: 0,
  damageFlash: 0,
  statusBanner: null,
};

export default function App() {
  const [save, setSave] = useState<PlayerSaveData>(() => loadSaveData());
  const [screenState, setScreenState] = useState<GameScreenState>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return 'playing';
    }
    return 'title';
  });
  const [activeModal, setActiveModal] = useState<ModalTab>(null);
  const [activeMissionId, setActiveMissionId] = useState<number>(() => loadSaveData().currentMissionId);
  const [runNonce, setRunNonce] = useState(1);
  const [reviveTrigger, setReviveTrigger] = useState(0);
  const [hud, setHud] = useState<LiveHudSnapshot>(INITIAL_HUD);
  const [endSummary, setEndSummary] = useState<EndRunSummary | null>(null);

  const mobileInputRef = useRef<MobileInputState>({
    moveX: 0,
    moveY: 0,
    lookDeltaX: 0,
    lookDeltaY: 0,
    isRunning: false,
    justJumped: false,
    justCrouched: false,
    justInteract: false,
    justFlashlight: false,
  });

  const consumeUseItemRef = useRef<((itemId: string) => void) | null>(null);

  // Sync document.body.dataset.state & audio volumes
  useEffect(() => {
    document.body.dataset.state = screenState;
  }, [screenState]);

  useEffect(() => {
    persistSaveData(save);
    audioEngine.setVolumes(save.settings.musicVolume, save.settings.sfxVolume, save.settings.muted);
  }, [save]);

  const startMission = useCallback((missionId: number) => {
    audioEngine.unlock();
    audioEngine.startAmbience(true);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setActiveMissionId(missionId);
    setRunNonce((n) => n + 1);
    setActiveModal(null);
    setEndSummary(null);
    document.body.dataset.state = 'playing';
    setScreenState('playing');
  }, []);

  const handlePlayNew = useCallback(() => {
    startMission(1);
  }, [startMission]);

  const handleContinue = useCallback(() => {
    startMission(save.currentMissionId);
  }, [save.currentMissionId, startMission]);

  // Global keyboard shortcuts (Title Enter/Space, Playing Esc/P/I/M)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (screenState === 'title' && !activeModal && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleContinue();
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (activeModal) {
          setActiveModal(null);
          return;
        }
        if (screenState === 'playing') {
          document.exitPointerLock?.();
          setScreenState('paused');
        } else if (screenState === 'paused') {
          setScreenState('playing');
        }
      } else if (e.code === 'KeyI' && (screenState === 'playing' || screenState === 'paused')) {
        if (activeModal === 'inventory') {
          setActiveModal(null);
        } else {
          document.exitPointerLock?.();
          setActiveModal('inventory');
        }
      } else if (e.code === 'KeyM') {
        setSave((prev) => ({
          ...prev,
          settings: { ...prev.settings, muted: !prev.settings.muted },
        }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screenState, activeModal, handleContinue]);

  const handleCollectItem = useCallback((itemId: string) => {
    setSave((prev) => {
      const inv = addItemToInventory(prev.inventory, itemId, 1);
      const totalCollected = prev.stats.itemsCollected + 1;
      let next: PlayerSaveData = {
        ...prev,
        inventory: inv,
        stats: { ...prev.stats, itemsCollected: totalCollected },
      };
      if (totalCollected >= 10) {
        next = unlockAchievement(next, 'ach_collector').save;
      }
      return next;
    });
  }, []);

  const handleDoorOpened = useCallback(() => {
    setSave((prev) => ({
      ...prev,
      stats: { ...prev.stats, doorsOpened: prev.stats.doorsOpened + 1 },
    }));
  }, []);

  const handleHideEntered = useCallback(() => {
    setSave((prev) => {
      let next: PlayerSaveData = {
        ...prev,
        stats: { ...prev.stats, timesHidden: prev.stats.timesHidden + 1 },
      };
      next = unlockAchievement(next, 'ach_ghost').save;
      return next;
    });
  }, []);

  const handleMissionEnd = useCallback((summary: EndRunSummary) => {
    setEndSummary(summary);
    setScreenState('gameover');
    if (summary.outcome !== 'defeat') {
      setSave((prev) =>
        completeMissionInSave(prev, summary.missionId, summary.coinsEarned, summary.xpEarned),
      );
      showInterstitialAd('mission_complete_interstitial').catch(() => {});
    } else if (summary.coinsEarned > 0) {
      setSave((prev) => ({ ...prev, coins: prev.coins + summary.coinsEarned }));
    }
  }, []);

  const handleUseItem = useCallback((itemId: string) => {
    setSave((prev) => {
      const res = consumeItemFromInventory(prev.inventory, itemId, 1);
      if (!res.consumed) return prev;
      consumeUseItemRef.current?.(itemId);
      audioEngine.playPickup();
      return { ...prev, inventory: res.inventory };
    });
  }, []);

  const handleBuyShopItem = useCallback((shopItemId: string) => {
    audioEngine.playUiClick();
    setSave((prev) => purchaseShopItem(prev, shopItemId).save);
  }, []);

  const handleSelectSkin = useCallback((skinId: string) => {
    audioEngine.playUiClick();
    setSave((prev) => purchaseOrEquipSkin(prev, skinId).save);
  }, []);

  const handleClaimDaily = useCallback(() => {
    audioEngine.playPickup();
    setSave((prev) => claimDailyReward(prev, getTodayIsoDate()).save);
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSave((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#06070a]">
      {/* Isolated 3D WebGL Game Viewport */}
      <GameCanvas
        screenState={activeModal ? 'paused' : screenState}
        saveData={save}
        activeMissionId={activeMissionId}
        runNonce={runNonce}
        mobileInputRef={mobileInputRef}
        consumeUseItemRef={consumeUseItemRef}
        reviveTrigger={reviveTrigger}
        onHudUpdate={setHud}
        onCollectItem={handleCollectItem}
        onDoorOpened={handleDoorOpened}
        onHideEntered={handleHideEntered}
        onMissionEnd={handleMissionEnd}
      />

      {/* Main Menu Overlay */}
      {screenState === 'title' && !activeModal && (
        <MainMenu
          save={save}
          onPlayNew={handlePlayNew}
          onContinue={handleContinue}
          onOpenModal={(tab) => {
            audioEngine.playUiClick();
            setActiveModal(tab);
          }}
          onToggleMusic={() => {
            audioEngine.playUiClick();
            handleUpdateSettings({
              musicVolume: save.settings.musicVolume > 0 ? 0 : 0.55,
              muted: false,
            });
          }}
          onToggleSfx={() => {
            audioEngine.playUiClick();
            handleUpdateSettings({
              sfxVolume: save.settings.sfxVolume > 0 ? 0 : 0.75,
              muted: false,
            });
          }}
        />
      )}

      {/* Active Gameplay HUD */}
      {screenState === 'playing' && !activeModal && (
        <HUD
          hud={hud}
          activeMissionId={activeMissionId}
          muted={save.settings.muted}
          showTouchMode={save.settings.showTouchControls}
          mobileInputRef={mobileInputRef}
          onToggleMute={() => handleUpdateSettings({ muted: !save.settings.muted })}
          onOpenInventory={() => {
            document.exitPointerLock?.();
            setActiveModal('inventory');
          }}
          onPause={() => {
            document.exitPointerLock?.();
            setScreenState('paused');
          }}
        />
      )}

      {/* Pause Modal */}
      {screenState === 'paused' && !activeModal && (
        <PauseModal
          save={save}
          onResume={() => setScreenState('playing')}
          onRestart={() => startMission(activeMissionId)}
          onOpenInventory={() => setActiveModal('inventory')}
          onOpenSettings={() => setActiveModal('settings')}
          onMainMenu={() => {
            setActiveModal(null);
            setScreenState('title');
          }}
        />
      )}

      {/* Mission Complete / Victory / Game Over Modal */}
      {screenState === 'gameover' && endSummary && !activeModal && (
        <EndScreenModal
          summary={endSummary}
          save={save}
          onNextMission={() => startMission(Math.min(10, endSummary.missionId + 1))}
          onRetry={() => startMission(activeMissionId)}
          onReviveWithAd={() => {
            setReviveTrigger((r) => r + 1);
            setEndSummary(null);
            setScreenState('playing');
          }}
          onMainMenu={() => {
            setEndSummary(null);
            setScreenState('title');
          }}
        />
      )}

      {/* Shared Navigation Modals */}
      <GameModals
        activeModal={activeModal}
        save={save}
        isPlaying={screenState === 'playing' || screenState === 'paused'}
        onClose={() => setActiveModal(null)}
        onStartMission={startMission}
        onUseItem={handleUseItem}
        onBuyShopItem={handleBuyShopItem}
        onSelectSkin={handleSelectSkin}
        onClaimDaily={handleClaimDaily}
        onUpdateSettings={handleUpdateSettings}
        onToggleFullscreen={handleToggleFullscreen}
      />
    </div>
  );
}
