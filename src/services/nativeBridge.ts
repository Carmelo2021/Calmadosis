import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import type {
  Medication,
  ReminderSettings,
  ScheduledDoseItem,
} from '../types/pillbox';
import {
  buildFriendlyReminderCopy,
  getDateKey,
  isMedicationScheduledOnDate,
} from '../utils/pillboxEngine';
import { playFriendlyChime } from '../utils/sound';

interface NextDoseWidgetPluginInterface {
  updateWidget(options: {
    hasDose: boolean;
    totalCount: number;
    medicationName?: string;
    dosageLabel?: string;
    time?: string;
    eyebrow?: string;
    status?: string;
    shape?: string;
    color?: string;
  }): Promise<void>;
}

const NextDoseWidget = registerPlugin<NextDoseWidgetPluginInterface>('NextDoseWidget');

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
 * Selects the warmest, most natural Spanish voice available on the device.
 */
function pickWarmSpanishVoice(): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;
    const spanish = voices.filter((v) => v.lang.toLowerCase().startsWith('es'));
    if (spanish.length === 0) return null;

    const preferredPatterns = [
      /natural|neural|google español|google spanish/i,
      /paulina|monica|mónica|sabina|helena|lucia|lucía|sofia|sofía|paloma|dalia|salome|salomé|ximena/i,
      /es-419|es-co|es-mx|es-us|es-es/i,
    ];
    for (const pattern of preferredPatterns) {
      const match = spanish.find(
        (v) => pattern.test(v.name) || pattern.test(v.lang)
      );
      if (match) return match;
    }
    return spanish[0];
  } catch {
    return null;
  }
}

/**
 * Converts "08:30" or "21:00" into warm, natural spoken Spanish
 * (e.g. "ocho y media de la mañana", "nueve de la noche").
 */
export function formatTimeForSpeech(time24: string): string {
  const [hStr, mStr] = time24.split(':');
  const h24 = Number.parseInt(hStr ?? '8', 10);
  const m = Number.parseInt(mStr ?? '0', 10);
  if (Number.isNaN(h24) || Number.isNaN(m)) return time24;

  const period =
    h24 < 6
      ? 'de la madrugada'
      : h24 < 12
        ? 'de la mañana'
        : h24 < 19
          ? 'de la tarde'
          : 'de la noche';

  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const hourWord = h12 === 1 ? 'la una' : `las ${h12}`;

  if (m === 0) return `${hourWord} en punto ${period}`;
  if (m === 15) return `${hourWord} y cuarto ${period}`;
  if (m === 30) return `${hourWord} y media ${period}`;
  return `${hourWord} y ${m} ${period}`;
}

/**
 * Reads a warm, calm, friendly medication instruction aloud in Spanish for seniors,
 * preceded by a soft chime so the voice enters smoothly without startling.
 */
export function speakFriendlyText(text: string, playIntroChime = true): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();

    const speakNow = () => {
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = pickWarmSpanishVoice();
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = 'es-419';
      }
      utterance.rate = 0.87; // Calm, unhurried, clear cadence
      utterance.pitch = 1.03; // Slightly warm, approachable inflection
      utterance.volume = 0.95;
      window.speechSynthesis.speak(utterance);
    };

    if (playIntroChime) {
      playFriendlyChime();
      window.setTimeout(speakNow, 480);
    } else {
      speakNow();
    }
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
        sound: 'calma_chime.wav',
      });

      await LocalNotifications.createChannel({
        id: 'calmadosis_critical',
        name: 'Alertas críticas de medicación',
        description:
          'Recordatorios prioritarios y cálidos que insisten hasta confirmar la toma',
        importance: 5,
        visibility: 1,
        vibration: true,
        sound: 'calma_chime.wav',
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

/**
 * Updates the 2x2 Android Home Screen Widget with the patient's next medication reminder
 * and pill shape/color. Safe no-op on Web.
 */
export async function syncNextDoseWidget(
  focalDose: ScheduledDoseItem | null,
  totalCount: number,
  patientName: string,
  tone: ReminderSettings['tone']
): Promise<void> {
  if (!isAndroidNative()) return;
  try {
    if (!focalDose) {
      await NextDoseWidget.updateWidget({
        hasDose: false,
        totalCount,
      });
      return;
    }

    const copy = buildFriendlyReminderCopy(focalDose, tone, patientName);
    await NextDoseWidget.updateWidget({
      hasDose: true,
      totalCount,
      medicationName: focalDose.medication.name,
      dosageLabel: focalDose.medication.dosageLabel,
      time: focalDose.status === 'snoozed' && focalDose.snoozedUntilLabel
        ? focalDose.snoozedUntilLabel
        : focalDose.slot.time,
      eyebrow: copy.eyebrow,
      status: focalDose.status,
      shape: focalDose.medication.shape,
      color: focalDose.medication.color,
    });
  } catch {
    // Ignore if widget plugin is unavailable
  }
}
