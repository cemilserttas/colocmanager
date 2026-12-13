/**
 * Semantic Tactile & Audio Feedback Service (< 100ms asymmetric vocabulary)
 *
 * Replaces repetitive click sounds with quiet, meaningful state-change feedback:
 * - `success()`: vibrate([12, 40, 18]) + warm chime when mode === 'all'
 * - `error()`: vibrate([30, 25, 30]) + low double tone when mode === 'all'
 * - `selection()`: vibrate(10) only — NEVER plays noisy sound on trivial clicks
 * - `warning()`: vibrate([20, 30]) + subtle cue when mode === 'all'
 *
 * Persisted user preference in AsyncStorage (`@coloc_feedback_mode_v1`):
 * 'all' (default) | 'haptics' | 'silent'
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, Vibration } from 'react-native';
import { create } from 'zustand';

export type FeedbackMode = 'all' | 'haptics' | 'silent';

export const FEEDBACK_STORAGE_KEY = '@coloc_feedback_mode_v1';

const VALID_MODES: readonly FeedbackMode[] = ['all', 'haptics', 'silent'];

const isFeedbackMode = (value: string | null): value is FeedbackMode =>
  value !== null && (VALID_MODES as readonly string[]).includes(value);

interface FeedbackStoreState {
  mode: FeedbackMode;
  initialized: boolean;
  initializeFeedback: () => Promise<void>;
  setFeedbackMode: (mode: FeedbackMode) => Promise<void>;
}

export const useFeedbackStore = create<FeedbackStoreState>((set) => ({
  mode: 'all',
  initialized: false,

  initializeFeedback: async () => {
    try {
      const saved = await AsyncStorage.getItem(FEEDBACK_STORAGE_KEY);
      if (isFeedbackMode(saved)) {
        set({ mode: saved, initialized: true });
        return;
      }
    } catch {
      // Fallback to default mode
    }
    set({ initialized: true });
  },

  setFeedbackMode: async (mode: FeedbackMode) => {
    set({ mode, initialized: true });
    try {
      await AsyncStorage.setItem(FEEDBACK_STORAGE_KEY, mode);
    } catch {
      // Non-blocking storage write
    }
  },
}));

class FeedbackService {
  private ctx: AudioContext | null = null;

  public async initialize(): Promise<void> {
    await useFeedbackStore.getState().initializeFeedback();
  }

  public getMode(): FeedbackMode {
    return useFeedbackStore.getState().mode;
  }

  public async setMode(mode: FeedbackMode): Promise<void> {
    await useFeedbackStore.getState().setFeedbackMode(mode);
  }

  private getAudioContext(): AudioContext | null {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return null;
    }
    if (!this.ctx) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      } catch {
        return null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private triggerHaptic(pattern: number | number[]): void {
    const mode = this.getMode();
    if (mode === 'silent') return;

    try {
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(pattern);
        }
        return;
      }

      if (typeof pattern === 'number') {
        Vibration.vibrate(pattern);
      } else if (Platform.OS === 'android') {
        // Android Vibration.vibrate patterns start with initial delay (0ms)
        Vibration.vibrate([0, ...pattern]);
      } else {
        // iOS Vibration.vibrate uses default tactile pulse
        Vibration.vibrate(pattern[0] ?? 10);
      }
    } catch {
      // Gracefully ignore when device does not support haptics
    }
  }

  private playToneSequence(
    notes: Array<{
      freq: number;
      delaySec: number;
      durationSec: number;
      gain: number;
      type: OscillatorType;
    }>
  ): void {
    if (this.getMode() !== 'all') return;
    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + note.delaySec;
        const end = start + note.durationSec;

        osc.type = note.type;
        osc.frequency.setValueAtTime(note.freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(note.gain, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(end + 0.02);
      }
    } catch {
      // Silent catch when browser autoplay policy blocks sound
    }
  }

  /**
   * Positive confirmation (purchase validated, chore completed, saved):
   * Asymmetric 70ms haptic [12, 40, 18] + warm ascending chime if mode === 'all'.
   */
  public success(): void {
    this.triggerHaptic([12, 40, 18]);
    this.playToneSequence([
      { freq: 523.25, delaySec: 0, durationSec: 0.14, gain: 0.14, type: 'sine' }, // C5
      { freq: 783.99, delaySec: 0.065, durationSec: 0.24, gain: 0.16, type: 'triangle' }, // G5
    ]);
  }

  /**
   * Purchase confirmation chime with the same crisp 70ms success haptic.
   */
  public purchase(): void {
    this.triggerHaptic([12, 40, 18]);
    this.playToneSequence([
      { freq: 739.99, delaySec: 0, durationSec: 0.16, gain: 0.14, type: 'sine' }, // F#5
      { freq: 1108.73, delaySec: 0.065, durationSec: 0.26, gain: 0.16, type: 'triangle' }, // C#6
    ]);
  }

  /**
   * Error or blocked action:
   * Distinct irregular 85ms haptic [30, 25, 30] + muted low double tone if mode === 'all'.
   */
  public error(): void {
    this.triggerHaptic([30, 25, 30]);
    this.playToneSequence([
      { freq: 220, delaySec: 0, durationSec: 0.09, gain: 0.14, type: 'triangle' },
      { freq: 185, delaySec: 0.095, durationSec: 0.14, gain: 0.14, type: 'triangle' },
    ]);
  }

  /**
   * Subtle tactile tick for meaningful selections / toggles / restock requests (10ms).
   * Intentionally plays NO audio to prevent sound fatigue.
   */
  public selection(): void {
    this.triggerHaptic(10);
  }

  /**
   * Caution / reminder cue (50ms haptic [20, 30] + gentle single tone if mode === 'all').
   */
  public warning(): void {
    this.triggerHaptic([20, 30]);
    this.playToneSequence([
      { freq: 440, delaySec: 0, durationSec: 0.14, gain: 0.11, type: 'sine' },
    ]);
  }

  /**
   * Incoming alert / push test chime (when mode === 'all').
   */
  public notification(): void {
    this.triggerHaptic([14, 30, 14]);
    this.playToneSequence([
      { freq: 880, delaySec: 0, durationSec: 0.16, gain: 0.12, type: 'sine' },
      { freq: 1174.66, delaySec: 0.08, durationSec: 0.24, gain: 0.12, type: 'sine' },
    ]);
  }
}

export const feedbackService = new FeedbackService();
export default feedbackService;
