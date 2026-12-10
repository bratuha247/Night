/**
 * Google AdMob Integration Bridge (Android APK / Capacitor / Cordova ready).
 *
 * Clear integration points for Rewarded and Interstitial advertisements.
 * Does NOT simulate fake ad revenue or display fake advertisements.
 * When packaged into an Android WebView/Capacitor wrapper, bind `window.AdMob`
 * (e.g., `@capacitor-community/admob`) to route native AdMob SDK calls.
 */

export type AdPlacement =
  | 'mission_complete_interstitial'
  | 'daily_double_reward'
  | 'revive_second_chance'
  | 'bonus_supply_drop';

export interface AdResult {
  shown: boolean;
  rewarded: boolean;
  nativeBridgeAvailable: boolean;
  message: string;
}

interface NativeAdMobInterface {
  showInterstitial?: (opts: { adId: string; placement: string }) => Promise<{ shown: boolean }>;
  showRewarded?: (opts: { adId: string; placement: string }) => Promise<{ rewarded: boolean }>;
}

declare global {
  interface Window {
    AdMob?: NativeAdMobInterface;
  }
}

export const ADMOB_CONFIG = {
  // Replace with your production AdMob unit IDs inside Android native build config
  androidAppIdPlaceholder: 'ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY',
  interstitialUnitPlaceholder: 'ca-app-pub-XXXXXXXXXXXXXXXX/1111111111',
  rewardedUnitPlaceholder: 'ca-app-pub-XXXXXXXXXXXXXXXX/2222222222',
};

export function isAdMobNativeAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AdMob);
}

export async function showInterstitialAd(placement: AdPlacement): Promise<AdResult> {
  if (typeof window !== 'undefined' && window.AdMob?.showInterstitial) {
    try {
      const res = await window.AdMob.showInterstitial({
        adId: ADMOB_CONFIG.interstitialUnitPlaceholder,
        placement,
      });
      return {
        shown: res.shown,
        rewarded: false,
        nativeBridgeAvailable: true,
        message: 'Native interstitial completed.',
      };
    } catch {
      return {
        shown: false,
        rewarded: false,
        nativeBridgeAvailable: true,
        message: 'Native interstitial failed to load.',
      };
    }
  }

  return {
    shown: false,
    rewarded: false,
    nativeBridgeAvailable: false,
    message: 'AdMob Android SDK hook ready (browser mode: no fake ads shown).',
  };
}

export async function showRewardedAd(placement: AdPlacement): Promise<AdResult> {
  if (typeof window !== 'undefined' && window.AdMob?.showRewarded) {
    try {
      const res = await window.AdMob.showRewarded({
        adId: ADMOB_CONFIG.rewardedUnitPlaceholder,
        placement,
      });
      return {
        shown: res.rewarded,
        rewarded: res.rewarded,
        nativeBridgeAvailable: true,
        message: res.rewarded ? 'Reward granted via AdMob.' : 'Ad dismissed before completion.',
      };
    } catch {
      return {
        shown: false,
        rewarded: false,
        nativeBridgeAvailable: true,
        message: 'Native rewarded ad unavailable.',
      };
    }
  }

  return {
    shown: false,
    rewarded: false,
    nativeBridgeAvailable: false,
    message: 'AdMob Rewarded hook ready for Android APK native bridge.',
  };
}
