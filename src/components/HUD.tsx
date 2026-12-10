import React, { useEffect, useRef, useState } from 'react';
import { MISSIONS } from '../game/data';
import type { LiveHudSnapshot } from '../types/game';
import type { MobileInputState } from './GameCanvas';

interface HUDProps {
  hud: LiveHudSnapshot;
  activeMissionId: number;
  muted: boolean;
  showTouchMode: 'auto' | 'always' | 'off';
  mobileInputRef: React.MutableRefObject<MobileInputState>;
  onToggleMute: () => void;
  onOpenInventory: () => void;
  onPause: () => void;
}

export const HUD: React.FC<HUDProps> = ({
  hud,
  activeMissionId,
  muted,
  showTouchMode,
  mobileInputRef,
  onToggleMute,
  onOpenInventory,
  onPause,
}) => {
  const mission = MISSIONS.find((m) => m.id === activeMissionId) ?? MISSIONS[0];
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [ghostHp, setGhostHp] = useState(hud.hp);

  // Virtual Joystick visual knob state
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });
  const joyOriginRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const lookTouchRef = useRef<{ id: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const updateTouch = () => {
      const hasTouch =
        typeof window !== 'undefined' &&
        ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 920);
      setIsTouchDevice(hasTouch);
    };
    updateTouch();
    window.addEventListener('resize', updateTouch);
    return () => window.removeEventListener('resize', updateTouch);
  }, []);

  useEffect(() => {
    if (hud.hp >= ghostHp) {
      setGhostHp(hud.hp);
      return;
    }
    const timer = window.setTimeout(() => {
      setGhostHp(hud.hp);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [hud.hp, ghostHp]);

  const showMobileControls =
    showTouchMode === 'always' || (showTouchMode === 'auto' && isTouchDevice);

  const terrorIntensity =
    hud.aiState === 'CHASE'
      ? Math.max(0.25, 1 - hud.monsterDistance / 20)
      : hud.monsterDistance < 12
      ? (1 - hud.monsterDistance / 12) * 0.45
      : 0;

  // Left virtual joystick touch handlers
  const handleJoyStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    const t = e.changedTouches[0];
    if (!t) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    joyOriginRef.current = {
      id: t.identifier,
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  };

  const handleJoyMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    const origin = joyOriginRef.current;
    if (!origin) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === origin.id) {
        const maxR = 42;
        const dx = t.clientX - origin.x;
        const dy = t.clientY - origin.y;
        const dist = Math.hypot(dx, dy);
        const clamped = dist > maxR ? maxR / dist : 1;
        const kx = dx * clamped;
        const ky = dy * clamped;
        setJoyKnob({ x: kx, y: ky });
        mobileInputRef.current.moveX = kx / maxR;
        mobileInputRef.current.moveY = ky / maxR;
        break;
      }
    }
  };

  const handleJoyEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    joyOriginRef.current = null;
    setJoyKnob({ x: 0, y: 0 });
    mobileInputRef.current.moveX = 0;
    mobileInputRef.current.moveY = 0;
  };

  // Right-side camera look pad
  const handleLookStart = (e: React.TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t) return;
    lookTouchRef.current = { id: t.identifier, x: t.clientX, y: t.clientY };
  };

  const handleLookMove = (e: React.TouchEvent) => {
    const prev = lookTouchRef.current;
    if (!prev) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === prev.id) {
        mobileInputRef.current.lookDeltaX += t.clientX - prev.x;
        mobileInputRef.current.lookDeltaY += t.clientY - prev.y;
        prev.x = t.clientX;
        prev.y = t.clientY;
        break;
      }
    }
  };

  const handleLookEnd = () => {
    lookTouchRef.current = null;
  };

  return (
    <div className="fixed inset-0 pointer-events-none z-20 flex flex-col justify-between">
      {/* Damage & Terror Vignette */}
      {(hud.damageFlash > 0.02 || terrorIntensity > 0.04) && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-100"
          style={{
            boxShadow: `inset 0 0 ${Math.round(90 + terrorIntensity * 90)}px rgba(155, 18, 24, ${Math.min(
              0.85,
              hud.damageFlash * 0.75 + terrorIntensity * 0.55,
            )})`,
          }}
        />
      )}

      {/* Wardrobe Hiding Slats Overlay */}
      {hud.isHiding && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            background:
              'repeating-linear-gradient(90deg, rgba(8,6,5,0.92) 0px, rgba(8,6,5,0.92) 44px, transparent 44px, transparent 58px)',
          }}
        />
      )}

      {/* Top Perimeter HUD Bar */}
      <div className="flex items-start justify-between p-3 sm:p-4 gap-3">
        {/* Top-Left: Survival Vitals Cluster */}
        <div className="bg-[rgba(10,12,16,0.78)] border border-[rgba(180,165,140,0.2)] rounded-md px-3 py-2 min-w-[175px] sm:min-w-[215px]">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#b7afa3] mb-1">
            <span>Vitality</span>
            <span className="tabular-nums font-bold text-[#f3ede2]">
              {hud.hp}/{hud.maxHp}
            </span>
          </div>
          <div className="relative h-2 bg-[#1a1c22] rounded-sm overflow-hidden mb-2">
            <div
              className="absolute inset-y-0 left-0 bg-[#f87171]/65 transition-all duration-500 ease-out"
              style={{ width: `${Math.max(0, Math.min(100, (ghostHp / hud.maxHp) * 100))}%` }}
            />
            <div
              className="relative h-full bg-[#b91c1c] transition-all duration-200 ease-out"
              style={{ width: `${Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100))}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#9ea6b2] mb-1">
            <span>Stamina</span>
            <span className="tabular-nums">{hud.stamina}%</span>
          </div>
          <div className="h-1.5 bg-[#1a1c22] rounded-sm overflow-hidden mb-2">
            <div
              className="h-full bg-[#d97706] transition-all duration-100"
              style={{ width: `${Math.max(0, Math.min(100, (hud.stamina / hud.maxStamina) * 100))}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#9ea6b2]">
            <span className="flex items-center gap-1.5">
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-[#eab308]" fill="currentColor">
                <path d="M9 2h6v4l2 2v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V8l2-2V2zm2 9v4h2v-4h-2z" />
              </svg>
              Torch {hud.flashlightOn ? 'ON' : 'OFF'}
            </span>
            <span className="tabular-nums text-[#facc15]">{hud.battery}%</span>
          </div>
        </div>

        {/* Top-Center: Mission Objective Tracker */}
        <div className="hidden sm:flex flex-col items-center bg-[rgba(10,12,16,0.74)] border border-[rgba(180,165,140,0.18)] rounded-md px-4 py-2 max-w-[380px]">
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#c28e50] font-semibold">
            {hud.zoneName} · Mission {mission.id}/10
          </div>
          <div className="text-xs font-semibold text-[#f3ede2] mt-0.5 text-center">
            {mission.objectives.map((o) => {
              const done = hud.completedObjectiveIds.includes(o.id);
              return (
                <div key={o.id} className={done ? 'line-through text-[#6ee7b7]/80' : 'text-[#e6e1d6]'}>
                  {done ? '✓ ' : '• '}
                  {o.label}
                </div>
              );
            })}
          </div>
        </div>

        {/* Top-Right: Utility Controls */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Open Inventory"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenInventory();
            }}
            className="h-10 px-3 bg-[rgba(12,14,19,0.82)] hover:bg-[rgba(32,36,44,0.92)] border border-[rgba(180,165,140,0.28)] rounded text-xs font-semibold tracking-wider text-[#e6e1d6]"
          >
            BAG [I]
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-10 h-10 flex items-center justify-center bg-[rgba(12,14,19,0.82)] hover:bg-[rgba(32,36,44,0.92)] border border-[rgba(180,165,140,0.28)] rounded text-xs font-bold text-[#e6e1d6]"
          >
            {muted ? 'MUTE' : 'SFX'}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause Game"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-10 h-10 flex items-center justify-center bg-[rgba(120,25,25,0.82)] hover:bg-[rgba(155,32,32,0.94)] border border-[rgba(220,120,120,0.35)] rounded text-xs font-bold text-white"
          >
            II
          </button>
        </div>
      </div>

      {/* Center Reticle & Context Interaction Prompt */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center">
        <div
          className={`w-2 h-2 rounded-full border ${
            hud.interactPrompt
              ? 'border-[#fbbf24] bg-[#fbbf24]/80 scale-125'
              : 'border-white/60 bg-white/30'
          }`}
        />
        {hud.interactPrompt && (
          <div className="mt-4 px-3 py-1 rounded bg-[rgba(10,12,16,0.86)] border border-[rgba(251,191,36,0.45)] text-xs font-semibold text-[#fde68a] hud-text-shadow whitespace-nowrap">
            {hud.interactPrompt}
          </div>
        )}
      </div>

      {/* Dynamic Status Toast Banner */}
      {hud.statusBanner && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded bg-[rgba(14,16,22,0.88)] border border-[rgba(200,150,90,0.4)] text-xs sm:text-sm font-semibold text-[#f3ede2] hud-text-shadow">
          {hud.statusBanner}
        </div>
      )}

      {/* Right-Side Touch-Look Surface (when touch controls visible) */}
      {showMobileControls && (
        <div
          onTouchStart={handleLookStart}
          onTouchMove={handleLookMove}
          onTouchEnd={handleLookEnd}
          className="fixed right-0 top-16 bottom-36 w-1/2 pointer-events-auto"
          aria-label="Camera Look Area"
        />
      )}

      {/* Bottom Area: Mobile Dual-Thumb Controls OR Desktop Flat Hint */}
      <div className="flex items-end justify-between p-3 sm:p-4">
        {showMobileControls ? (
          <>
            {/* Left Virtual Joystick */}
            <div
              onTouchStart={handleJoyStart}
              onTouchMove={handleJoyMove}
              onTouchEnd={handleJoyEnd}
              className="pointer-events-auto relative w-28 h-28 rounded-full bg-[rgba(14,17,24,0.58)] border-2 border-[rgba(220,210,190,0.28)] flex items-center justify-center"
              aria-label="Movement Joystick"
            >
              <div
                className="w-11 h-11 rounded-full bg-[rgba(210,195,165,0.65)] border border-white/60"
                style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
              />
            </div>

            {/* Right Action Cluster (Interact, Flashlight, Crouch, Run, Jump) */}
            <div className="pointer-events-auto grid grid-cols-3 gap-2">
              <button
                type="button"
                aria-label="Flashlight"
                onTouchStart={(e) => {
                  e.preventDefault();
                  mobileInputRef.current.justFlashlight = true;
                }}
                onClick={() => {
                  mobileInputRef.current.justFlashlight = true;
                }}
                className="w-14 h-12 rounded bg-[rgba(24,28,36,0.85)] border border-[#eab308]/50 text-[11px] font-bold text-[#fde047]"
              >
                LIGHT
              </button>
              <button
                type="button"
                aria-label="Crouch"
                onTouchStart={(e) => {
                  e.preventDefault();
                  mobileInputRef.current.justCrouched = true;
                }}
                onClick={() => {
                  mobileInputRef.current.justCrouched = true;
                }}
                className={`w-14 h-12 rounded border text-[11px] font-bold ${
                  hud.isCrouching
                    ? 'bg-[#9a3412]/90 border-orange-400 text-white'
                    : 'bg-[rgba(24,28,36,0.85)] border-white/25 text-[#e2e8f0]'
                }`}
              >
                CROUCH
              </button>
              <button
                type="button"
                aria-label="Interact"
                onTouchStart={(e) => {
                  e.preventDefault();
                  mobileInputRef.current.justInteract = true;
                }}
                onClick={() => {
                  mobileInputRef.current.justInteract = true;
                }}
                className="w-14 h-12 rounded bg-[rgba(160,36,36,0.88)] border border-red-400/60 text-[11px] font-bold text-white"
              >
                USE
              </button>
              <button
                type="button"
                aria-label="Run"
                onTouchStart={(e) => {
                  e.preventDefault();
                  mobileInputRef.current.isRunning = true;
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  mobileInputRef.current.isRunning = false;
                }}
                onMouseDown={() => {
                  mobileInputRef.current.isRunning = true;
                }}
                onMouseUp={() => {
                  mobileInputRef.current.isRunning = false;
                }}
                className="w-14 h-12 rounded bg-[rgba(24,28,36,0.85)] border border-amber-500/40 text-[11px] font-bold text-amber-300"
              >
                RUN
              </button>
              <button
                type="button"
                aria-label="Jump"
                onTouchStart={(e) => {
                  e.preventDefault();
                  mobileInputRef.current.justJumped = true;
                }}
                onClick={() => {
                  mobileInputRef.current.justJumped = true;
                }}
                className="col-span-2 h-12 rounded bg-[rgba(24,28,36,0.85)] border border-white/25 text-[11px] font-bold text-[#e2e8f0]"
              >
                JUMP
              </button>
            </div>
          </>
        ) : (
          <div className="w-full text-center text-[11px] tracking-wider text-[#cfc6b8]/80 hud-text-shadow">
            WASD Move · Mouse Look · Shift Run · C Crouch · Space Jump · F Flashlight · E Interact · Esc Pause
          </div>
        )}
      </div>
    </div>
  );
};
