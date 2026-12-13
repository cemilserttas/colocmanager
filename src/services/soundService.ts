/**
 * Sound Service (Backward-Compatible Facade over `feedbackService`)
 *
 * Preserves all legacy method signatures so existing screens continue working
 * while routing real state changes to the semantic 2026 `feedbackService`
 * and silencing noisy click-pop spam (`playPopSound` is now a quiet no-op).
 */

import { feedbackService, FeedbackMode } from './feedbackService';

class SoundService {
  public setSoundEnabled(enabled: boolean): void {
    const nextMode: FeedbackMode = enabled ? 'all' : 'haptics';
    void feedbackService.setMode(nextMode);
  }

  public isSoundEnabled(): boolean {
    return feedbackService.getMode() === 'all';
  }

  public playTaskCompleteSound(): void {
    feedbackService.success();
  }

  public playSuccessSound(): void {
    feedbackService.success();
  }

  public playPurchaseSound(): void {
    feedbackService.purchase();
  }

  public playErrorSound(): void {
    feedbackService.error();
  }

  public playWarningSound(): void {
    feedbackService.warning();
  }

  public playSelectionFeedback(): void {
    feedbackService.selection();
  }

  /**
   * Intentionally silent on trivial UI taps to eliminate audio fatigue.
   * Meaningful state changes should call `feedbackService.selection()` / `.success()` / `.error()`.
   */
  public playPopSound(): void {
    // Quiet no-op by design (2026 semantic feedback standard)
  }

  public playNotificationSound(): void {
    feedbackService.notification();
  }
}

export const soundService = new SoundService();
export default soundService;
