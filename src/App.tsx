import { useEffect, useMemo, useRef, useState } from 'react';
import { CaregiverView } from './components/CaregiverView';
import { MedicationModal } from './components/MedicationModal';
import { PatientView } from './components/PatientView';
import { PinModal } from './components/PinModal';
import { RestockModal } from './components/RestockModal';
import { createSeedState, loadPillboxState, savePillboxState } from './data/seedData';
import type {
  CaregiverSection,
  Medication,
  MedicationFormInput,
  PillboxState,
  ProfileSettings,
  ReminderSettings,
  ScheduledDoseItem,
  ViewMode,
} from './types/pillbox';
import {
  buildDailySchedule,
  computeAdherenceStats,
  computeSmartAlerts,
  getDateKey,
  markDoseSkipped,
  markDoseTaken,
  restockMedication,
  snoozeDose,
  undoDoseAction,
} from './utils/pillboxEngine';
import { playFriendlyChime } from './utils/sound';
import {
  registerAndroidBackHandler,
  scheduleDailyDoseNotifications,
  triggerGentleHaptic,
} from './services/nativeBridge';
import {
  fetchRemoteState,
  hasPendingSync,
  hasRemoteBackend,
  loadNativeCache,
  pushRemoteState,
  saveNativeCache,
} from './services/syncService';

export default function App() {
  const [state, setState] = useState<PillboxState>(() => loadPillboxState());
  const [viewMode, setViewMode] = useState<ViewMode>('patient');
  const [caregiverSection, setCaregiverSection] = useState<CaregiverSection>('overview');
  const [now, setNow] = useState<Date>(() => new Date());

  // Modals & transient feedback
  const [medModalOpen, setMedModalOpen] = useState(false);
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [restockMed, setRestockMed] = useState<Medication | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);

  const [lastUndoable, setLastUndoable] = useState<{
    medicationId: string;
    scheduleId: string;
    medicationName: string;
  } | null>(null);

  const [activeReminderBanner, setActiveReminderBanner] = useState<{
    medicationId: string;
    scheduleId: string;
    medicationName: string;
    dosageLabel: string;
    cue: string;
    time: string;
  } | null>(null);

  const [caregiverFeedback, setCaregiverFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);

  // Hydrate from Android native cache & MongoDB Atlas API on startup
  useEffect(() => {
    let active = true;
    (async () => {
      const nativeCached = await loadNativeCache();
      if (active && nativeCached) {
        setState(nativeCached);
      }
      if (hasRemoteBackend()) {
        const remote = await fetchRemoteState();
        if (active && remote) {
          setState(remote);
          savePillboxState(remote);
          void saveNativeCache(remote);
        }
      }
      if (active) {
        hydratedRef.current = true;
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist locally (Web + Android Preferences) and sync to MongoDB Atlas API (debounced)
  useEffect(() => {
    savePillboxState(state);
    void saveNativeCache(state);

    if (!hydratedRef.current || !hasRemoteBackend()) return;
    const timer = window.setTimeout(() => {
      void pushRemoteState(state);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Retry offline-queued sync when Android/Web regains connectivity
  useEffect(() => {
    const handleOnline = () => {
      if (hasRemoteBackend() && hasPendingSync()) {
        void pushRemoteState(state);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [state]);

  // Keep Android local notifications in sync with active medications
  useEffect(() => {
    void scheduleDailyDoseNotifications(state.medications, state.profile.patientName);
  }, [state.medications, state.profile.patientName]);

  // Predictable Android hardware/gesture back button handling
  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (pinModalOpen) {
        setPinModalOpen(false);
        return true;
      }
      if (medModalOpen) {
        setMedModalOpen(false);
        setEditingMed(null);
        return true;
      }
      if (restockMed) {
        setRestockMed(null);
        return true;
      }
      if (viewMode === 'caregiver') {
        if (caregiverSection !== 'overview') {
          setCaregiverSection('overview');
        } else {
          setViewMode('patient');
        }
        return true;
      }
      return false;
    });
  }, [pinModalOpen, medModalOpen, restockMed, viewMode, caregiverSection]);

  // Clean up feedback timer on unmount
  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Keep clock updated every 30 seconds
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const todayKey = getDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const todaySchedule = useMemo(
    () =>
      buildDailySchedule(
        state.medications,
        state.doseLogs,
        todayKey,
        nowMinutes,
        state.reminderSettings
      ),
    [state.medications, state.doseLogs, todayKey, nowMinutes, state.reminderSettings]
  );

  const smartAlerts = useMemo(
    () => computeSmartAlerts(state.medications, todaySchedule, state.profile.patientName, now),
    [state.medications, todaySchedule, state.profile.patientName, now]
  );

  const adherenceStats = useMemo(
    () => computeAdherenceStats(state.medications, state.doseLogs, now),
    [state.medications, state.doseLogs, now]
  );

  const showCaregiverFeedback = (message: string) => {
    setCaregiverFeedback(message);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setCaregiverFeedback(null);
    }, 4000);
  };

  const handleRequestCaregiverMode = () => {
    if (state.profile.caregiverPin.trim().length > 0) {
      setPinModalOpen(true);
    } else {
      setViewMode('caregiver');
    }
  };

  const handleTakeDose = (
    medicationId: string,
    scheduleId: string,
    actor: 'patient' | 'caregiver'
  ) => {
    void triggerGentleHaptic();
    const med = state.medications.find((m) => m.id === medicationId);
    setState((prev) => markDoseTaken(prev, medicationId, scheduleId, todayKey, actor, new Date()));

    if (actor === 'patient' && med) {
      setLastUndoable({
        medicationId,
        scheduleId,
        medicationName: med.name,
      });
    }
    if (
      activeReminderBanner &&
      activeReminderBanner.medicationId === medicationId &&
      activeReminderBanner.scheduleId === scheduleId
    ) {
      setActiveReminderBanner(null);
    }
  };

  const handleSnoozeDose = (medicationId: string, scheduleId: string) => {
    void triggerGentleHaptic();
    setState((prev) =>
      snoozeDose(
        prev,
        medicationId,
        scheduleId,
        todayKey,
        nowMinutes,
        prev.reminderSettings.snoozeMinutes,
        new Date()
      )
    );
  };

  const handleUndoDose = (medicationId: string, scheduleId: string) => {
    setState((prev) => undoDoseAction(prev, medicationId, scheduleId, todayKey));
    if (
      lastUndoable &&
      lastUndoable.medicationId === medicationId &&
      lastUndoable.scheduleId === scheduleId
    ) {
      setLastUndoable(null);
    }
  };

  const handleSkipDose = (medicationId: string, scheduleId: string) => {
    setState((prev) => markDoseSkipped(prev, medicationId, scheduleId, todayKey, new Date()));
  };

  const handleSendFriendlyReminder = (item: ScheduledDoseItem, switchToPatient = false) => {
    if (state.reminderSettings.soundEnabled) {
      playFriendlyChime();
    }
    setActiveReminderBanner({
      medicationId: item.medication.id,
      scheduleId: item.slot.id,
      medicationName: item.medication.name,
      dosageLabel: item.medication.dosageLabel,
      cue: item.slot.cue,
      time: item.slot.time,
    });
    setState((prev) => ({
      ...prev,
      activity: [
        {
          id: `evt-rem-${Date.now()}`,
          timestamp: new Date().toISOString(),
          type: 'reminder_sent' as const,
          medicationId: item.medication.id,
          medicationName: `${item.medication.name} ${item.medication.strength}`.trim(),
          detail: `Recordatorio amigable enviado a ${prev.profile.patientName} (${item.slot.time})`,
          actor: 'caregiver' as const,
        },
        ...prev.activity,
      ].slice(0, 80),
    }));

    if (switchToPatient) {
      setViewMode('patient');
    } else {
      showCaregiverFeedback(
        `Recordatorio amigable preparado para ${state.profile.patientName} (${item.medication.name}).`
      );
    }
  };

  const handleTestFriendlyReminder = () => {
    const candidate =
      todaySchedule.find((i) => i.status !== 'taken' && i.status !== 'skipped') ?? todaySchedule[0];
    if (!candidate) {
      showCaregiverFeedback('Agrega al menos un medicamento para probar el recordatorio.');
      return;
    }
    handleSendFriendlyReminder(candidate, true);
  };

  const handleSaveMedication = (input: MedicationFormInput, existingId?: string) => {
    if (existingId) {
      setState((prev) => ({
        ...prev,
        medications: prev.medications.map((m) =>
          m.id === existingId ? { ...m, ...input } : m
        ),
      }));
      showCaregiverFeedback(`Se actualizó ${input.name}.`);
    } else {
      const newMed: Medication = {
        ...input,
        id: `med-${Date.now()}`,
        active: true,
      };
      setState((prev) => ({
        ...prev,
        medications: [...prev.medications, newMed],
      }));
      showCaregiverFeedback(`${input.name} se agregó al botiquín y a la vista de ${state.profile.patientName}.`);
    }
  };

  const handleDeleteMedication = (medicationId: string) => {
    const med = state.medications.find((m) => m.id === medicationId);
    setState((prev) => ({
      ...prev,
      medications: prev.medications.filter((m) => m.id !== medicationId),
      doseLogs: prev.doseLogs.filter((l) => l.medicationId !== medicationId),
    }));
    if (med) {
      showCaregiverFeedback(`${med.name} fue eliminado del pastillero.`);
    }
  };

  const handleConfirmRestock = (medicationId: string, amount: number) => {
    const med = state.medications.find((m) => m.id === medicationId);
    setState((prev) => restockMedication(prev, medicationId, amount, new Date()));
    if (med) {
      showCaregiverFeedback(`Se sumaron +${amount} ${med.unitName} a ${med.name}.`);
    }
  };

  const handleUpdateReminderSettings = (reminderSettings: ReminderSettings) => {
    setState((prev) => ({ ...prev, reminderSettings }));
  };

  const handleUpdateProfile = (profile: ProfileSettings) => {
    setState((prev) => ({ ...prev, profile }));
  };

  const handleResetDemoData = () => {
    const fresh = createSeedState(new Date());
    setState(fresh);
    setLastUndoable(null);
    setActiveReminderBanner(null);
    showCaregiverFeedback('Se restablecieron los datos de ejemplo.');
  };

  return (
    <>
      {viewMode === 'patient' ? (
        <PatientView
          now={now}
          schedule={todaySchedule}
          profile={state.profile}
          reminderSettings={state.reminderSettings}
          activeReminderBanner={activeReminderBanner}
          lastUndoable={lastUndoable}
          onTakeDose={(medId, slotId) => handleTakeDose(medId, slotId, 'patient')}
          onSnoozeDose={handleSnoozeDose}
          onUndoLastTake={() => {
            if (lastUndoable) {
              handleUndoDose(lastUndoable.medicationId, lastUndoable.scheduleId);
            }
          }}
          onDismissBanner={() => setActiveReminderBanner(null)}
          onSwitchToCaregiver={handleRequestCaregiverMode}
        />
      ) : (
        <CaregiverView
          activeSection={caregiverSection}
          onSelectSection={setCaregiverSection}
          profile={state.profile}
          medications={state.medications}
          todaySchedule={todaySchedule}
          alerts={smartAlerts}
          adherenceDays={adherenceStats.days}
          overallAdherenceRate={adherenceStats.overallRate}
          activity={state.activity}
          reminderSettings={state.reminderSettings}
          feedbackBanner={caregiverFeedback}
          onSwitchToPatient={() => setViewMode('patient')}
          onAddMedication={() => {
            setEditingMed(null);
            setMedModalOpen(true);
          }}
          onEditMedication={(med) => {
            setEditingMed(med);
            setMedModalOpen(true);
          }}
          onDeleteMedication={handleDeleteMedication}
          onOpenRestock={(med) => setRestockMed(med)}
          onTakeDoseAsCaregiver={(medId, slotId) => handleTakeDose(medId, slotId, 'caregiver')}
          onSkipDose={handleSkipDose}
          onUndoDose={handleUndoDose}
          onSendFriendlyReminder={(item) => handleSendFriendlyReminder(item, false)}
          onUpdateReminderSettings={handleUpdateReminderSettings}
          onTestFriendlyReminder={handleTestFriendlyReminder}
          onUpdateProfile={handleUpdateProfile}
          onResetDemoData={handleResetDemoData}
        />
      )}

      <MedicationModal
        open={medModalOpen}
        editingMedication={editingMed}
        onClose={() => {
          setMedModalOpen(false);
          setEditingMed(null);
        }}
        onSave={handleSaveMedication}
      />

      <RestockModal
        medication={restockMed}
        onClose={() => setRestockMed(null)}
        onConfirmRestock={handleConfirmRestock}
      />

      <PinModal
        open={pinModalOpen}
        expectedPin={state.profile.caregiverPin}
        onSuccess={() => setViewMode('caregiver')}
        onClose={() => setPinModalOpen(false)}
      />
    </>
  );
}
