import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Medication, ReminderSettings } from '../types/pillbox';
import { getDateKey, isMedicationScheduledOnDate } from '../utils/pillboxEngine';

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
 * Browser / OS notification for caregivers and observers on PC or mobile web
 * when a dose becomes overdue or an alarm was silenced by the patient.
 */
export async function notifyCaregiverInBrowser(title: string, body: string): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  try {
    if (Notification.permission === 'granted') {
      new Notification(title, { body, tag: `calmadosis-${title}` });
      return;
    }
    if (Notification.permission === 'default') {
      const result = await Notification.requestPermission();
      if (result === 'granted') {
        new Notification(title, { body, tag: `calmadosis-${title}` });
      }
    }
  } catch {
    // Ignore unsupported browser notification environments
  }
}

/**
 * Schedules Android local notifications for active medications, including:
 * - Critical high-priority channel (importance 5, loud alarm/vibration, bypasses quiet channels)
 * - Direct notification action buttons ("Ya la tomé" / "Posponer")
 * - Persistent repeat follow-up reminders (+repeatAlarmMinutes) if the patient forgets or dismisses the first alert
 */
export async function scheduleDailyDoseNotifications(
  medications: Medication[],
  patientName: string,
  settings?: ReminderSettings,
  takenKeysToday: Set<string> = new Set()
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

    const useCritical = settings?.criticalAlertsEnabled !== false;
    const repeatMins = settings?.repeatAlarmMinutes ?? 10;
    const channelId = useCritical ? 'calmadosis_critical' : 'calmadosis_doses';

    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: 'DOSE_ACTIONS',
          actions: [
            { id: 'TAKE_DOSE', title: 'Ya la tomé' },
            { id: 'SNOOZE_DOSE', title: 'Posponer' },
          ],
        },
      ],
    });

    if (isAndroidNative()) {
      await LocalNotifications.createChannel({
        id: 'calmadosis_doses',
        name: 'Recordatorios de tomas',
        description: 'Avisos amigables y puntuales para tomar tus medicamentos',
        importance: 4,
        visibility: 1,
        vibration: true,
      });

      await LocalNotifications.createChannel({
        id: 'calmadosis_critical',
        name: 'Alertas críticas de medicación',
        description:
          'Recordatorios prioritarios que insisten hasta confirmar la toma (pueden saltar No Molestar en Android)',
        importance: 5,
        visibility: 1,
        vibration: true,
        sound: 'beep.wav',
      });
    }

    const todayKey = getDateKey(new Date());
    const notifications: Array<{
      id: number;
      title: string;
      body: string;
      schedule: { on: { hour: number; minute: number }; repeats: boolean; allowWhileIdle: boolean };
      channelId: string;
      actionTypeId: string;
      ongoing?: boolean;
      extra: { medicationId: string; scheduleId: string; isFollowUp?: boolean };
    }> = [];

    let notifId = 1000;
    for (const med of medications) {
      if (!isMedicationScheduledOnDate(med, todayKey)) continue;

      for (const slot of med.schedules) {
        const [hourStr, minStr] = slot.time.split(':');
        const hour = Number.parseInt(hourStr ?? '8', 10);
        const minute = Number.parseInt(minStr ?? '0', 10);
        if (Number.isNaN(hour) || Number.isNaN(minute)) continue;

        const doseKey = `${med.id}::${slot.id}`;
        const alreadyTakenToday = takenKeysToday.has(doseKey);

        notifications.push({
          id: notifId++,
          title: `Es momento de tu ${med.name}`,
          body: `${patientName}, toca ${med.dosageLabel}${slot.cue ? ` · ${slot.cue}` : ''}.`,
          schedule: {
            on: { hour, minute },
            repeats: (med.frequencyType ?? 'daily') === 'daily',
            allowWhileIdle: true,
          },
          channelId,
          actionTypeId: 'DOSE_ACTIONS',
          extra: {
            medicationId: med.id,
            scheduleId: slot.id,
          },
        });

        // Persistent follow-up reminders if critical alerts are active and today's dose isn't taken yet
        if (useCritical && !alreadyTakenToday && repeatMins >= 5) {
          for (const step of [1, 2]) {
            const totalMins = hour * 60 + minute + repeatMins * step;
            if (totalMins >= 24 * 60) continue;
            notifications.push({
              id: notifId++,
              title: `Recordatorio insistente: ${med.name}`,
              body: `${patientName}, aún no confirmas tu toma de las ${slot.time}.`,
              schedule: {
                on: { hour: Math.floor(totalMins / 60), minute: totalMins % 60 },
                repeats: false,
                allowWhileIdle: true,
              },
              channelId,
              actionTypeId: 'DOSE_ACTIONS',
              extra: {
                medicationId: med.id,
                scheduleId: slot.id,
                isFollowUp: true,
              },
            });
          }
        }
      }
    }

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
    }
  } catch {
    // Do not crash UI if notification scheduling is unavailable
  }
}

/**
 * Listens for Android notification button presses ("Ya la tomé" / "Posponer").
 */
export function registerNotificationActionHandler(
  onAction: (payload: {
    actionId: 'TAKE_DOSE' | 'SNOOZE_DOSE' | 'tap';
    medicationId: string;
    scheduleId: string;
  }) => void
): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};

  let handle: { remove: () => Promise<void> } | null = null;
  LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
    const extra = event.notification?.extra as
      | { medicationId?: string; scheduleId?: string }
      | undefined;
    if (!extra?.medicationId || !extra?.scheduleId) return;
    const actionId =
      event.actionId === 'TAKE_DOSE'
        ? 'TAKE_DOSE'
        : event.actionId === 'SNOOZE_DOSE'
          ? 'SNOOZE_DOSE'
          : 'tap';
    onAction({
      actionId,
      medicationId: extra.medicationId,
      scheduleId: extra.scheduleId,
    });
  }).then((listener) => {
    handle = listener;
  });

  return () => {
    handle?.remove().catch(() => {});
  };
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

/**
 * Listens for Android deep links / App Links (QR scans and WhatsApp ?vincular= / ?aprobar= URLs),
 * including cold-start launch URLs when the app wasn't running yet.
 */
export function registerAppUrlOpenHandler(onUrlOpen: (url: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};

  let active = true;
  let handle: { remove: () => Promise<void> } | null = null;

  CapacitorApp.getLaunchUrl()
    .then((launch) => {
      if (active && launch?.url) {
        onUrlOpen(launch.url);
      }
    })
    .catch(() => {});

  CapacitorApp.addListener('appUrlOpen', ({ url }) => {
    if (active && url) {
      onUrlOpen(url);
    }
  }).then((listener) => {
    handle = listener;
  });

  return () => {
    active = false;
    handle?.remove().catch(() => {});
  };
}
