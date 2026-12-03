import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaregiverView } from './components/CaregiverView';
import { MedicationModal } from './components/MedicationModal';
import { PairingModal } from './components/PairingModal';
import { PatientView } from './components/PatientView';
import { PinModal } from './components/PinModal';
import { RestockModal } from './components/RestockModal';
import { createSeedState, loadPillboxState, savePillboxState } from './data/seedData';
import type {
  CaregiverSection,
  LinkedDeviceInfo,
  Medication,
  MedicationFormInput,
  PairingRole,
  PairingSession,
  PillboxState,
  ProfileSettings,
  ReminderSettings,
  ScheduledDoseItem,
  SyncStatusSnapshot,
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
import { extractPairingCodeFromSearch } from './utils/pairingUtils';
import { playFriendlyChime } from './utils/sound';
import {
  registerAndroidBackHandler,
  registerAppResumeHandler,
  scheduleDailyDoseNotifications,
  triggerGentleHaptic,
} from './services/nativeBridge';
import {
  broadcastLocalTabSync,
  claimPairingCode,
  createPairingCode,
  fetchRemoteSnapshot,
  getStoredRevision,
  hasPendingSync,
  hasRemoteBackend,
  listLinkedDevices,
  loadNativeCache,
  loadNativePairingSession,
  loadPairingSession,
  pushRemoteState,
  revokeLinkedDevice,
  saveNativeCache,
  savePairingSession,
  subscribeToLocalTabUpdates,
  subscribeToRemoteEvents,
} from './services/syncService';

export default function App() {
  const [state, setState] = useState<PillboxState>(() => loadPillboxState());
  const [pairingSession, setPairingSession] = useState<PairingSession | null>(() =>
    loadPairingSession()
  );
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const existing = loadPairingSession();
    return existing?.role === 'caregiver' ? 'caregiver' : 'patient';
  });
  const [caregiverSection, setCaregiverSection] = useState<CaregiverSection>('overview');
  const [now, setNow] = useState<Date>(() => new Date());

  // Modals & transient feedback
  const [medModalOpen, setMedModalOpen] = useState(false);
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [restockMed, setRestockMed] = useState<Medication | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);

  const [incomingPairingCode, setIncomingPairingCode] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractPairingCodeFromSearch(window.location.search) : null
  );
  const [pairingModalOpen, setPairingModalOpen] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? Boolean(extractPairingCodeFromSearch(window.location.search))
      : false
  );
  const [linkedDevices, setLinkedDevices] = useState<LinkedDeviceInfo[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>(() => ({
    connection: hasRemoteBackend() ? 'syncing' : 'local',
    revision: getStoredRevision(),
    lastSyncedAt: new Date().toISOString(),
    pendingChanges: hasPendingSync(),
    linkedDevicesCount: 0,
  }));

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
  const undoTimerRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const applyingRemoteRef = useRef(false);
  const revisionRef = useRef<number>(getStoredRevision());
  const stateRef = useRef<PillboxState>(state);
  const sseConnectedRef = useRef(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const showCaregiverFeedback = useCallback((message: string) => {
    setCaregiverFeedback(message);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setCaregiverFeedback(null);
    }, 4500);
  }, []);

  const refreshDevicesList = useCallback(async () => {
    const devices = await listLinkedDevices();
    setLinkedDevices(devices);
    setSyncStatus((prev) => ({
      ...prev,
      linkedDevicesCount: devices.length,
    }));
  }, []);

  const applyRemoteStateSafely = useCallback((nextState: PillboxState, revision?: number, updatedAt?: string) => {
    applyingRemoteRef.current = true;
    setState(nextState);
    savePillboxState(nextState);
    void saveNativeCache(nextState);
    if (typeof revision === 'number' && revision > 0) {
      revisionRef.current = revision;
    }
    setSyncStatus((prev) => ({
      ...prev,
      revision: typeof revision === 'number' && revision > 0 ? revision : prev.revision,
      lastSyncedAt: updatedAt ?? new Date().toISOString(),
      connection: hasRemoteBackend() ? (sseConnectedRef.current ? 'live' : 'local') : 'local',
      pendingChanges: hasPendingSync(),
    }));
    window.setTimeout(() => {
      applyingRemoteRef.current = false;
    }, 0);
  }, []);

  const pullLatestFromServer = useCallback(
    async (incremental = false) => {
      if (!hasRemoteBackend()) {
        await refreshDevicesList();
        setSyncStatus((prev) => ({
          ...prev,
          lastSyncedAt: new Date().toISOString(),
          connection: 'local',
        }));
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus((prev) => ({
          ...prev,
          connection: 'offline',
          pendingChanges: hasPendingSync(),
        }));
        return;
      }

      const snapshot = await fetchRemoteSnapshot(incremental ? revisionRef.current : undefined);
      if (!snapshot) {
        setSyncStatus((prev) => ({
          ...prev,
          connection: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
        }));
        return;
      }

      if (snapshot.revoked) {
        await savePairingSession(null);
        setPairingSession(null);
        setSyncStatus((prev) => ({
          ...prev,
          connection: 'revoked',
          linkedDevicesCount: 0,
        }));
        return;
      }

      revisionRef.current = snapshot.revision;
      if (snapshot.changed && snapshot.state) {
        applyRemoteStateSafely(snapshot.state, snapshot.revision, snapshot.updatedAt);
      } else {
        setSyncStatus((prev) => ({
          ...prev,
          revision: snapshot.revision,
          lastSyncedAt: snapshot.updatedAt,
          connection: sseConnectedRef.current ? 'live' : 'local',
          pendingChanges: hasPendingSync(),
        }));
      }
    },
    [applyRemoteStateSafely, refreshDevicesList]
  );

  // Hydrate from Android native cache, pairing session & MongoDB Atlas API on startup
  useEffect(() => {
    let active = true;
    (async () => {
      const [nativeCached, nativeSession] = await Promise.all([
        loadNativeCache(),
        loadNativePairingSession(),
      ]);

      if (active && nativeSession) {
        setPairingSession(nativeSession);
      }
      if (active && nativeCached) {
        applyingRemoteRef.current = true;
        setState(nativeCached);
        window.setTimeout(() => {
          applyingRemoteRef.current = false;
        }, 0);
      }

      if (active) {
        await pullLatestFromServer(false);
        await refreshDevicesList();
        hydratedRef.current = true;
      }
    })();
    return () => {
      active = false;
    };
  }, [pullLatestFromServer, refreshDevicesList]);

  // Persist locally (Web + Android Preferences), broadcast across tabs, and push to API (debounced)
  useEffect(() => {
    savePillboxState(state);
    void saveNativeCache(state);

    if (applyingRemoteRef.current) return;

    broadcastLocalTabSync(state, pairingSession?.deviceId);

    if (!hydratedRef.current) return;

    if (!hasRemoteBackend()) {
      setSyncStatus((prev) => ({
        ...prev,
        lastSyncedAt: new Date().toISOString(),
        connection: 'local',
      }));
      return;
    }

    setSyncStatus((prev) => ({ ...prev, connection: 'syncing' }));
    const timer = window.setTimeout(async () => {
      const result = await pushRemoteState(state, revisionRef.current);
      if (result.revoked) {
        await savePairingSession(null);
        setPairingSession(null);
        setSyncStatus((prev) => ({ ...prev, connection: 'revoked', linkedDevicesCount: 0 }));
        return;
      }
      if (result.ok) {
        if (result.revision) revisionRef.current = result.revision;
        if (result.mergedState) {
          applyRemoteStateSafely(result.mergedState, result.revision, result.syncedAt);
        } else {
          setSyncStatus((prev) => ({
            ...prev,
            revision: result.revision ?? prev.revision,
            lastSyncedAt: result.syncedAt ?? new Date().toISOString(),
            connection: sseConnectedRef.current ? 'live' : 'local',
            pendingChanges: false,
          }));
        }
      } else {
        setSyncStatus((prev) => ({
          ...prev,
          connection: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error',
          pendingChanges: hasPendingSync(),
        }));
      }
    }, 500);

    return () => window.clearTimeout(timer);
  }, [state, pairingSession?.deviceId, applyRemoteStateSafely]);

  // Layer 1: Real-time SSE stream (remote backend) + Layer 2: Multi-tab BroadcastChannel (local)
  useEffect(() => {
    const unsubRemote = subscribeToRemoteEvents({
      onStateUpdated: (incomingRev) => {
        if (incomingRev > revisionRef.current) {
          void pullLatestFromServer(false);
        }
      },
      onDeviceListChanged: () => {
        void refreshDevicesList();
      },
      onDeviceRevoked: async () => {
        await savePairingSession(null);
        setPairingSession(null);
        setLinkedDevices([]);
        setSyncStatus((prev) => ({
          ...prev,
          connection: 'revoked',
          linkedDevicesCount: 0,
        }));
      },
      onConnectionChange: (connected) => {
        sseConnectedRef.current = connected;
        setSyncStatus((prev) => ({
          ...prev,
          connection: connected
            ? 'live'
            : typeof navigator !== 'undefined' && !navigator.onLine
              ? 'offline'
              : prev.connection === 'revoked'
                ? 'revoked'
                : 'local',
        }));
      },
    });

    const unsubLocalTabs = subscribeToLocalTabUpdates((remoteTabState) => {
      applyRemoteStateSafely(remoteTabState);
      void refreshDevicesList();
    }, pairingSession?.deviceId);

    return () => {
      unsubRemote();
      unsubLocalTabs();
    };
  }, [
    pairingSession?.accountId,
    pairingSession?.deviceId,
    pullLatestFromServer,
    refreshDevicesList,
    applyRemoteStateSafely,
  ]);

  // Layer 3 & 4: Foreground / Focus / Android Resume / Online sync + 20s lightweight fallback check
  useEffect(() => {
    const syncOnResume = async () => {
      if (hasRemoteBackend() && hasPendingSync()) {
        const flushed = await pushRemoteState(stateRef.current, revisionRef.current);
        if (flushed.mergedState) {
          applyRemoteStateSafely(flushed.mergedState, flushed.revision, flushed.syncedAt);
          return;
        }
      }
      await pullLatestFromServer(true);
      await refreshDevicesList();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncOnResume();
      }
    };
    const handleFocus = () => {
      void syncOnResume();
    };
    const handleOnline = () => {
      void syncOnResume();
    };
    const handleOffline = () => {
      setSyncStatus((prev) => ({ ...prev, connection: 'offline' }));
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const unsubNativeResume = registerAppResumeHandler(() => {
      void syncOnResume();
    });

    const fallbackPollId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && hasRemoteBackend()) {
        void pullLatestFromServer(true);
      }
    }, 20_000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubNativeResume();
      window.clearInterval(fallbackPollId);
    };
  }, [pullLatestFromServer, refreshDevicesList, applyRemoteStateSafely]);

  // Keep Android local notifications in sync with active medications
  useEffect(() => {
    void scheduleDailyDoseNotifications(state.medications, state.profile.patientName);
  }, [state.medications, state.profile.patientName]);

  // Predictable Android hardware/gesture back button handling
  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (pairingModalOpen) {
        setPairingModalOpen(false);
        setIncomingPairingCode(null);
        return true;
      }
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
  }, [pairingModalOpen, pinModalOpen, medModalOpen, restockMed, viewMode, caregiverSection]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      if (undoTimerRef.current) {
        window.clearTimeout(undoTimerRef.current);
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

  const handleRequestCaregiverMode = () => {
    if (state.profile.caregiverPin.trim().length > 0) {
      setPinModalOpen(true);
    } else {
      setViewMode('caregiver');
    }
  };

  const handleGeneratePairingCode = async (targetRole: PairingRole) => {
    const { challenge, creatorSession } = await createPairingCode({
      targetRole,
      creatorLabel: `Teléfono de ${state.profile.caregiverName}`,
      creatorRole: 'caregiver',
      initialState: state,
    });
    if (creatorSession) {
      setPairingSession(creatorSession);
    }
    await refreshDevicesList();
    return challenge;
  };

  const handleClaimPairingCode = async (code: string, deviceLabel: string) => {
    const claimed = await claimPairingCode({
      code,
      deviceLabel,
      fallbackState: state,
    });

    setPairingSession(claimed.session);
    applyRemoteStateSafely(claimed.state, claimed.revision, claimed.updatedAt);
    await refreshDevicesList();

    // Clear ?vincular= query param cleanly from URL after pairing
    if (typeof window !== 'undefined' && window.location.search.includes('vincular')) {
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState({}, '', cleanUrl);
    }
    setIncomingPairingCode(null);

    if (claimed.session.role === 'patient') {
      setViewMode('patient');
      setPairingModalOpen(false);
    } else {
      setViewMode('caregiver');
      showCaregiverFeedback('Dispositivo vinculado y sincronizado en vivo.');
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    const ok = await revokeLinkedDevice(deviceId);
    if (ok) {
      if (pairingSession?.deviceId === deviceId) {
        setPairingSession(null);
      }
      await refreshDevicesList();
      showCaregiverFeedback('Acceso del dispositivo revocado correctamente.');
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
      if (undoTimerRef.current) {
        window.clearTimeout(undoTimerRef.current);
      }
      undoTimerRef.current = window.setTimeout(() => {
        setLastUndoable(null);
      }, 30_000);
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
    if (
      activeReminderBanner &&
      activeReminderBanner.medicationId === medicationId &&
      activeReminderBanner.scheduleId === scheduleId
    ) {
      setActiveReminderBanner(null);
    }
  };

  const handleUndoDose = (medicationId: string, scheduleId: string) => {
    setState((prev) => undoDoseAction(prev, medicationId, scheduleId, todayKey));
    if (
      lastUndoable &&
      lastUndoable.medicationId === medicationId &&
      lastUndoable.scheduleId === scheduleId
    ) {
      if (undoTimerRef.current) {
        window.clearTimeout(undoTimerRef.current);
      }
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
      showCaregiverFeedback(
        `${input.name} se agregó al botiquín y a la vista de ${state.profile.patientName}.`
      );
    }
  };

  const handleDeleteMedication = (medicationId: string) => {
    const med = state.medications.find((m) => m.id === medicationId);
    setState((prev) => ({
      ...prev,
      medications: prev.medications.filter((m) => m.id !== medicationId),
      doseLogs: prev.doseLogs.filter((l) => l.medicationId !== medicationId),
    }));
    if (lastUndoable?.medicationId === medicationId) {
      setLastUndoable(null);
    }
    if (activeReminderBanner?.medicationId === medicationId) {
      setActiveReminderBanner(null);
    }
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
          onDismissUndo={() => {
            if (undoTimerRef.current) {
              window.clearTimeout(undoTimerRef.current);
            }
            setLastUndoable(null);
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
          syncStatus={syncStatus}
          feedbackBanner={caregiverFeedback}
          onSwitchToPatient={() => setViewMode('patient')}
          onOpenPairing={() => {
            setIncomingPairingCode(null);
            setPairingModalOpen(true);
            void refreshDevicesList();
          }}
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

      <PairingModal
        open={pairingModalOpen}
        initialTab={incomingPairingCode ? 'claim' : 'generate'}
        initialCode={incomingPairingCode}
        patientName={state.profile.patientName}
        caregiverName={state.profile.caregiverName}
        session={pairingSession}
        devices={linkedDevices}
        syncStatus={syncStatus}
        hasRemoteBackend={hasRemoteBackend()}
        onClose={() => {
          setPairingModalOpen(false);
          setIncomingPairingCode(null);
        }}
        onGenerateCode={handleGeneratePairingCode}
        onClaimCode={handleClaimPairingCode}
        onRevokeDevice={handleRevokeDevice}
        onSyncNow={() => pullLatestFromServer(false)}
      />
    </>
  );
}
