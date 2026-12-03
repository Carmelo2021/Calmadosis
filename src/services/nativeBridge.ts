import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Medication } from '../types/pillbox';

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * Gentle tactile feedback for senior-friendly confirmation on Android (and supported web browsers).
 */
export async function triggerGentleHaptic(): Promise<void> {
  try {
    if (Capacitor.isNativePlatform()) {
      await Haptics.impact({ style: ImpactStyle.Light });
    } else if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(25);
    }
  } catch {
    // Ignore unsupported haptic environments
  }
}

/**
 * Reads a friendly medication instruction aloud in Spanish for low-vision / elderly users.
 */
export function speakFriendlyText(text: string): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-ES';
    utterance.rate = 0.92; // Slightly slower and clearer for older adults
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors
  }
}

/**
 * Schedules daily Android local notifications for active medications.
 * Safe no-op on Web.
 */
export async function scheduleDailyDoseNotifications(
  medications: Medication[],
  patientName: string
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  try {
    const permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') {
      const requested = await LocalNotifications.requestPermissions();
      if (requested.display !== 'granted') return;
    }

    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications });
    }

    const notifications: Array<{
      id: number;
      title: string;
      body: string;
      schedule: { on: { hour: number; minute: number }; repeats: boolean; allowWhileIdle: boolean };
      channelId: string;
      extra: { medicationId: string; scheduleId: string };
    }> = [];

    let notifId = 1000;
    for (const med of medications) {
      if (!med.active) continue;
      for (const slot of med.schedules) {
        const [hourStr, minStr] = slot.time.split(':');
        const hour = Number.parseInt(hourStr ?? '8', 10);
        const minute = Number.parseInt(minStr ?? '0', 10);
        if (Number.isNaN(hour) || Number.isNaN(minute)) continue;

        notifications.push({
          id: notifId++,
          title: `Es momento de tu ${med.name}`,
          body: `${patientName}, toca ${med.dosageLabel}${slot.cue ? ` · ${slot.cue}` : ''}.`,
          schedule: {
            on: { hour, minute },
            repeats: true,
            allowWhileIdle: true,
          },
          channelId: 'calmadosis_doses',
          extra: {
            medicationId: med.id,
            scheduleId: slot.id,
          },
        });
      }
    }

    if (isAndroidNative()) {
      await LocalNotifications.createChannel({
        id: 'calmadosis_doses',
        name: 'Recordatorios de tomas',
        description: 'Avisos amigables y puntuales para tomar tus medicamentos',
        importance: 4,
        visibility: 1,
        vibration: true,
      });
    }

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
    }
  } catch {
    // Do not crash UI if notification scheduling is unavailable
  }
}

/**
 * Registers predictable Android hardware/gesture back button behavior.
 * Returns an unsubscribe function.
 */
export function registerAndroidBackHandler(onBack: () => boolean): () => void {
  if (!isAndroidNative()) return () => {};

  let handle: { remove: () => Promise<void> } | null = null;
  CapacitorApp.addListener('backButton', ({ canGoBack }) => {
    const handled = onBack();
    if (!handled && !canGoBack) {
      CapacitorApp.minimizeApp().catch(() => {});
    }
  }).then((listener) => {
    handle = listener;
  });

  return () => {
    handle?.remove().catch(() => {});
  };
}

/**
 * Fires whenever the native Android app returns to the foreground so caregiver
 * and patient views immediately pull fresh state after background/Doze periods.
 */
export function registerAppResumeHandler(onResume: () => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};

  let handle: { remove: () => Promise<void> } | null = null;
  CapacitorApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      onResume();
    }
  }).then((listener) => {
    handle = listener;
  });

  return () => {
    handle?.remove().catch(() => {});
  };
}
