import React from 'react';
import { TRANSLATIONS } from '../game/data';
import { canClaimDailyReward, getTodayIsoDate, xpNeededForLevel } from '../game/saveSystem';
import type { ModalTab, PlayerSaveData } from '../types/game';

interface MainMenuProps {
  save: PlayerSaveData;
  onPlayNew: () => void;
  onContinue: () => void;
  onOpenModal: (tab: ModalTab) => void;
  onToggleMusic: () => void;
  onToggleSfx: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  save,
  onPlayNew,
  onContinue,
  onOpenModal,
  onToggleMusic,
  onToggleSfx,
}) => {
  const t = TRANSLATIONS[save.settings.language] ?? TRANSLATIONS.en;
  const dailyAvailable = canClaimDailyReward(save, getTodayIsoDate());
  const xpNeed = xpNeededForLevel(save.level);
  const xpPct = Math.min(100, Math.round((save.xp / xpNeed) * 100));

  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between p-4 sm:p-7">
      {/* Top Bar: Survivor Profile, Gold Coins & Audio Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-3 pointer-events-auto">
        <div className="flex items-center gap-3 bg-[rgba(8,10,15,0.84)] border border-[rgba(180,150,110,0.28)] rounded-md px-3.5 py-2">
          <div className="w-9 h-9 rounded bg-[#4a1618] border border-[#b91c1c]/60 flex items-center justify-center font-black text-sm text-[#fde68a]">
            {save.level}
          </div>
          <div>
            <div className="text-xs font-bold tracking-wider uppercase text-[#f3ede2]">
              {save.playerName}
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-[10px] text-[#c28e50] font-semibold">
                {t.level} {save.level}
              </span>
              <div className="w-20 h-1.5 bg-[#1b1f29] rounded-full overflow-hidden">
                <div className="h-full bg-[#c28e50]" style={{ width: `${xpPct}%` }} />
              </div>
            </div>
          </div>
          {save.cosmeticCharm && (
            <span className="ml-2 text-[10px] px-2 py-0.5 rounded bg-[#272030] border border-[#a855f7]/40 text-[#e9d5ff]">
              {save.cosmeticCharm}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {/* Gold Coins */}
          <div className="flex items-center gap-2 bg-[rgba(8,10,15,0.84)] border border-[rgba(234,179,8,0.38)] rounded-md px-3.5 py-2">
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-[#facc15]" fill="currentColor">
              <circle cx="12" cy="12" r="9" />
            </svg>
            <span className="text-sm font-bold tabular-nums text-[#fef08a]">
              {save.coins}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-[#ca8a04] font-semibold">
              {t.coins}
            </span>
          </div>

          {/* Quick Sound & Music Toggles */}
          <button
            type="button"
            onClick={onToggleMusic}
            className="px-3 py-2 rounded-md bg-[rgba(8,10,15,0.84)] hover:bg-[rgba(28,32,42,0.92)] border border-[rgba(180,165,140,0.28)] text-xs font-semibold text-[#e6e1d6]"
          >
            Music: {save.settings.musicVolume > 0 && !save.settings.muted ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={onToggleSfx}
            className="px-3 py-2 rounded-md bg-[rgba(8,10,15,0.84)] hover:bg-[rgba(28,32,42,0.92)] border border-[rgba(180,165,140,0.28)] text-xs font-semibold text-[#e6e1d6]"
          >
            Sound: {save.settings.sfxVolume > 0 && !save.settings.muted ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Left-Aligned Title Lockup & Menu Buttons (Leaves Center/Right 3D World Unobstructed) */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 my-auto">
        <div className="max-w-md pointer-events-auto">
          {/* Bespoke Inline SVG Horror Emblem & Title Lockup */}
          <svg
            viewBox="0 0 460 128"
            className="w-full max-w-[430px] mb-4 drop-shadow-[0_6px_18px_rgba(0,0,0,0.95)]"
            aria-label="DARK NIGHT: THE LAST SURVIVOR"
          >
            <path
              d="M12 18 L34 6 L56 18 L50 56 L34 72 L18 56 Z"
              fill="#3f1014"
              stroke="#b91c1c"
              strokeWidth="2.5"
            />
            <path d="M34 16 L34 60 M22 36 L46 36" stroke="#f5d0a9" strokeWidth="2.5" />
            <text
              x="72"
              y="52"
              fill="#f4ede2"
              fontSize="44"
              fontWeight="900"
              letterSpacing="4"
              fontFamily="Georgia, serif"
            >
              DARK NIGHT
            </text>
            <line x1="72" y1="68" x2="435" y2="68" stroke="#991b1b" strokeWidth="2" />
            <text
              x="74"
              y="96"
              fill="#d4a373"
              fontSize="17"
              fontWeight="700"
              letterSpacing="5.5"
            >
              THE LAST SURVIVOR
            </text>
          </svg>

          {/* Primary Play / Continue Actions */}
          <div className="flex flex-wrap gap-3 mb-4">
            <button
              type="button"
              data-start="true"
              onClick={onPlayNew}
              className="px-7 py-3.5 rounded bg-[#8b1a1a] hover:bg-[#a62121] border border-[#f87171]/40 text-white font-black tracking-[0.18em] text-sm shadow-lg transition-colors"
            >
              {t.play}
            </button>
            <button
              type="button"
              onClick={onContinue}
              className="px-6 py-3.5 rounded bg-[rgba(12,15,22,0.88)] hover:bg-[rgba(28,34,48,0.94)] border border-[rgba(212,163,115,0.45)] text-[#f3ede2] font-bold tracking-[0.14em] text-sm transition-colors"
            >
              {t.continueGame} (M{save.currentMissionId})
            </button>
          </div>

          {/* Secondary Navigation Grid (All Working Buttons) */}
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-w-[460px]">
            <button
              type="button"
              onClick={() => onOpenModal('missions')}
              className="px-2.5 py-2.5 min-h-[40px] whitespace-nowrap rounded bg-[rgba(10,12,18,0.84)] hover:bg-[rgba(28,32,42,0.94)] border border-white/15 text-[11px] font-bold tracking-wider text-[#e6e1d6]"
            >
              {t.missions}
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('inventory')}
              className="px-2.5 py-2.5 min-h-[40px] whitespace-nowrap rounded bg-[rgba(10,12,18,0.84)] hover:bg-[rgba(28,32,42,0.94)] border border-white/15 text-[11px] font-bold tracking-wider text-[#e6e1d6]"
            >
              {t.inventory}
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('shop')}
              className="px-2.5 py-2.5 min-h-[40px] whitespace-nowrap rounded bg-[rgba(10,12,18,0.84)] hover:bg-[rgba(28,32,42,0.94)] border border-white/15 text-[11px] font-bold tracking-wider text-[#fde047]"
            >
              {t.shop}
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('characters')}
              className="px-2.5 py-2.5 min-h-[40px] whitespace-nowrap rounded bg-[rgba(10,12,18,0.84)] hover:bg-[rgba(28,32,42,0.94)] border border-white/15 text-[11px] font-bold tracking-wider text-[#e6e1d6]"
            >
              {t.characters}
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('daily')}
              className={`px-2 py-2.5 min-h-[40px] whitespace-nowrap rounded bg-[rgba(10,12,18,0.84)] hover:bg-[rgba(28,32,42,0.94)] border text-[11px] font-bold tracking-wider ${
                dailyAvailable ? 'border-[#4ade80] text-[#86efac]' : 'border-white/15 text-[#e6e1d6]'
              }`}
            >
              {t.dailyReward}
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('settings')}
              className="px-2.5 py-2.5 min-h-[40px] whitespace-nowrap rounded bg-[rgba(10,12,18,0.84)] hover:bg-[rgba(28,32,42,0.94)] border border-white/15 text-[11px] font-bold tracking-wider text-[#e6e1d6]"
            >
              {t.settings}
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('about')}
              className="px-2.5 py-2.5 min-h-[40px] whitespace-nowrap rounded bg-[rgba(10,12,18,0.84)] hover:bg-[rgba(28,32,42,0.94)] border border-white/15 text-[11px] font-bold tracking-wider text-[#e6e1d6]"
            >
              {t.about}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Control Hint Line */}
      <div className="text-center text-[11px] tracking-widest uppercase text-[#b5ada0]/80 hud-text-shadow">
        Enter / Space Start · WASD Move · Mouse Look · F Flashlight · E Interact · Esc Pause
      </div>
    </div>
  );
};
