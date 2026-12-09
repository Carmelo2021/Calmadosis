import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { CaregiverView } from './components/CaregiverView';
import { MedicationModal } from './components/MedicationModal';
import { PairingModal } from './components/PairingModal';
import { PatientView } from './components/PatientView';
import { PinModal } from './components/PinModal';
import { RestockModal } from './components/RestockModal';
import { createSeedState, loadPillboxState, savePillboxState } from './data/seedData';
import type {
  ActivePairingRequestTicket,
  CaregiverSection,
  LinkedDeviceInfo,
  Medication,
  MedicationFormInput,
  PairingRole,
  PairingSession,
  PendingPairingRequest,
  PillboxState,
  ProfileSettings,
  RefillStatus,
  ReminderSettings,
  ScheduledDoseItem,
  SessionScope,
  SyncStatusSnapshot,
  ViewMode,
} from './types/pillbox';
import {
  adjustMedicationStockExact,
  buildDailySchedule,
  computeAdherenceStats,
  computeSmartAlerts,
  getDateKey,
  getFocalDose,
  markAlarmDismissed,
  markDoseSkipped,
  markDoseTaken,
  restockMedication,
  setMedicationRefillStatus,
  snoozeDose,
  toggleMedicationActive,
  undoDoseAction,
} from './utils/pillboxEngine';
import {
  canAccessCaregiverView,
  extractApprovalRequestIdFromSearch,
  extractPairingCodeFromSearch,
  getPairingRoleLabel,
} from './utils/pairingUtils';
import { playFriendlyChime } from './utils/sound';
import {
  notifyCaregiverInBrowser,
  registerAndroidBackHandler,
  registerAppResumeHandler,
  registerAppUrlOpenHandler,
  registerNotificationActionHandler,
  scheduleDailyDoseNotifications,
  syncNextDoseWidget,
  triggerGentleHaptic,
} from './services/nativeBridge';
import {
  approvePairingRequest,
  broadcastLocalTabSync,
  claimPairingCode,
  createPairingCode,
  createWebQrSession,
  fetchRemoteSnapshot,
  getCurrentDeviceAutoLabel,
  getStoredRevision,
  hasPendingSync,
  hasRemoteBackend,
  inspectPairingRequest,
  listLinkedDevices,
  listPendingPairingRequests,
  loadNativeCache,
  loadNativePairingSession,
  loadPairingSession,
  pollPairingRequestStatus,
  pushRemoteState,
  rejectPairingRequest,
  revokeLinkedDevice,
  saveNativeCache,
  savePairingSession,
  subscribeToLocalTabUpdates,
  subscribeToRemoteEvents,
} from './services/syncService';

export default function App() {
  const isNativeMobile = Capacitor.isNativePlatform();
  const [state, setState] = useState<PillboxState>(() => loadPillboxState());
  const [pairingSession, setPairingSession] = useState<PairingSession | null>(() =>
    loadPairingSession()
  );
  const canOpenCaregiver = canAccessCaregiverView(isNativeMobile, pairingSession?.role);
  const isPatientLocked = !canOpenCaregiver;
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const existing = loadPairingSession();
    if (!canAccessCaregiverView(Capacitor.isNativePlatform(), existing?.role)) {
      return 'patient';
    }
    return existing?.role === 'caregiver' || existing?.role === 'observer'
      ? 'caregiver'
      : 'patient';
  });
  const isObserver = pairingSession?.role === 'observer';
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
  const [incomingApprovalId, setIncomingApprovalId] = useState<string | null>(() =>
    !Capacitor.isNativePlatform() && typeof window !== 'undefined'
      ? extractApprovalRequestIdFromSearch(window.location.search)
      : null
  );
  const [incomingApprovalRequest, setIncomingApprovalRequest] =
    useState<PendingPairingRequest | null>(null);
  const [pairingModalInitialTab, setPairingModalInitialTab] = useState<
    'generate' | 'claim' | 'web-qr'
  >(() =>
    typeof window !== 'undefined' && extractPairingCodeFromSearch(window.location.search)
      ? 'claim'
      : 'generate'
  );
  const [pairingModalOpen, setPairingModalOpen] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? Boolean(
          extractPairingCodeFromSearch(window.location.search) ||
            extractApprovalRequestIdFromSearch(window.location.search)
        )
      : false
  );
  const [linkedDevices, setLinkedDevices] = useState<LinkedDeviceInfo[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingPairingRequest[]>([]);
  const [activeTicket, setActiveTicket] = useState<ActivePairingRequestTicket | null>(null);
  const [ticketNotice, setTicketNotice] = useState<string | null>(null);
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
  const notifiedAlertIdsRef = useRef<Set<string>>(new Set());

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
    const [devices, pending] = await Promise.all([
      listLinkedDevices(),
      listPendingPairingRequests(),
    ]);
    setLinkedDevices(devices);
    setPendingRequests(pending);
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
        if (
          canAccessCaregiverView(isNativeMobile, nativeSession.role) &&
          (nativeSession.role === 'observer' || nativeSession.role === 'caregiver')
        ) {
          setViewMode('caregiver');
        }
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
  }, [isNativeMobile, pullLatestFromServer, refreshDevicesList]);

  // Never allow mobile native app or patient-role sessions to remain in Caregiver view
  useEffect(() => {
    if (!isPatientLocked) return;
    if (viewMode !== 'patient') {
      setViewMode('patient');
    }
    if (pinModalOpen) {
      setPinModalOpen(false);
    }
  }, [isPatientLocked, viewMode, pinModalOpen]);

  // Persist locally (Web + Android Preferences), broadcast across tabs, and push to API (debounced)
  useEffect(() => {
    savePillboxState(state);
    void saveNativeCache(state);

    if (applyingRemoteRef.current || isObserver) return;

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
  }, [state, pairingSession?.deviceId, isObserver, applyRemoteStateSafely]);

  // Inspect scanned reverse-QR approval link (?aprobar=req-...) on caregiver's device
  useEffect(() => {
    if (!incomingApprovalId || isObserver || isPatientLocked) return;
    let active = true;
    (async () => {
      const req = await inspectPairingRequest(incomingApprovalId);
      if (!active) return;
      if (req) {
        setIncomingApprovalRequest(req);
        setViewMode('caregiver');
        setPairingModalOpen(true);
      } else {
        setTicketNotice('La solicitud QR escaneada ya caducó o fue atendida.');
        setIncomingApprovalId(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [incomingApprovalId, isObserver, isPatientLocked]);

  // Poll active 2-step handshake ticket (code claim or PC reverse-QR) until approved/rejected/expired
  useEffect(() => {
    if (!activeTicket) return;
    let cancelled = false;

    const checkOnce = async () => {
      const result = await pollPairingRequestStatus(activeTicket, stateRef.current);
      if (cancelled) return;

      if (result.status === 'approved') {
        setActiveTicket(null);
        setTicketNotice(null);
        setPairingSession(result.session);
        applyRemoteStateSafely(result.state, result.revision, result.updatedAt);
        await refreshDevicesList();

        if (
          typeof window !== 'undefined' &&
          (window.location.search.includes('vincular') || window.location.search.includes('code'))
        ) {
          const cleanUrl = `${window.location.origin}${window.location.pathname}`;
          window.history.replaceState({}, '', cleanUrl);
        }
        setIncomingPairingCode(null);

        if (!canAccessCaregiverView(isNativeMobile, result.session.role)) {
          setViewMode('patient');
          setPairingModalOpen(false);
        } else if (result.session.role === 'observer') {
          setViewMode('caregiver');
          setCaregiverSection('overview');
          setPairingModalOpen(false);
          showCaregiverFeedback('Aprobado en modo observador (solo lectura) con seguimiento en vivo.');
        } else {
          setViewMode('caregiver');
          setPairingModalOpen(false);
          showCaregiverFeedback('Dispositivo aprobado y sincronizado en vivo.');
        }
      } else if (result.status === 'rejected') {
        setActiveTicket(null);
        setTicketNotice(
          'El cuidador rechazó la solicitud de vinculación. Pide un nuevo código si fue un error.'
        );
      } else if (result.status === 'expired') {
        setActiveTicket(null);
        setTicketNotice(
          result.message ?? 'La solicitud caducó sin aprobación. Genera un nuevo código o QR.'
        );
      }
    };

    void checkOnce();
    const intervalId = window.setInterval(() => {
      void checkOnce();
    }, 2_000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [activeTicket, isNativeMobile, applyRemoteStateSafely, refreshDevicesList, showCaregiverFeedback]);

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
      onPairingRequestsChanged: () => {
        void refreshDevicesList();
      },
      onDeviceRevoked: async () => {
        await savePairingSession(null);
        setPairingSession(null);
        setLinkedDevices([]);
        setPendingRequests([]);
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

    const unsubLocalTabs = subscribeToLocalTabUpdates(
      (remoteTabState) => {
        applyRemoteStateSafely(remoteTabState);
        void refreshDevicesList();
      },
      pairingSession?.deviceId,
      () => {
        void refreshDevicesList();
      }
    );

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
      if (!isObserver && hasRemoteBackend() && hasPendingSync()) {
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
  }, [isObserver, pullLatestFromServer, refreshDevicesList, applyRemoteStateSafely]);

  // Handle Android deep links / QR scans (e.g. https://calmadosis.onrender.com/?vincular=... or ?aprobar=...)
  useEffect(() => {
    return registerAppUrlOpenHandler((incomingUrl) => {
      try {
        const parsed = new URL(incomingUrl);
        const pairingCode = extractPairingCodeFromSearch(parsed.search);
        if (pairingCode) {
          setIncomingPairingCode(pairingCode);
          setPairingModalInitialTab('claim');
          setPairingModalOpen(true);
          return;
        }
        if (!isNativeMobile) {
          const approvalId = extractApprovalRequestIdFromSearch(parsed.search);
          if (approvalId) {
            setIncomingApprovalId(approvalId);
          }
        }
      } catch {
        // Ignore malformed deep link
      }
    });
  }, [isNativeMobile]);

  // Keep Android local dose notifications in sync on patient devices only (with critical follow-ups)
  useEffect(() => {
    if (pairingSession && pairingSession.role !== 'patient') return;
    const today = getDateKey(new Date());
    const takenKeysToday = new Set(
      state.doseLogs
        .filter((l) => l.dateKey === today && l.status === 'taken')
        .map((l) => `${l.medicationId}::${l.scheduleId}`)
    );
    void scheduleDailyDoseNotifications(
      state.medications,
      state.profile.patientName,
      state.reminderSettings,
      takenKeysToday
    );
  }, [state.medications, state.doseLogs, state.profile.patientName, state.reminderSettings, pairingSession]);

  // Handle Android notification direct actions ("Ya la tomé" / "Posponer")
  useEffect(() => {
    return registerNotificationActionHandler(({ actionId, medicationId, scheduleId }) => {
      if (isObserver) return;
      const nowDate = new Date();
      const dateKey = getDateKey(nowDate);
      const mins = nowDate.getHours() * 60 + nowDate.getMinutes();
      if (actionId === 'TAKE_DOSE') {
        setState((prev) => markDoseTaken(prev, medicationId, scheduleId, dateKey, 'patient', nowDate));
      } else if (actionId === 'SNOOZE_DOSE') {
        setState((prev) =>
          snoozeDose(
            prev,
            medicationId,
            scheduleId,
            dateKey,
            mins,
            prev.reminderSettings.snoozeMinutes,
            nowDate
          )
        );
      }
    });
  }, [isObserver]);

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
          return true;
        }
        if (!isObserver) {
          setViewMode('patient');
          return true;
        }
        return false;
      }
      return false;
    });
  }, [pairingModalOpen, pinModalOpen, medModalOpen, restockMed, viewMode, caregiverSection, isObserver]);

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
    () =>
      computeSmartAlerts(
        state.medications,
        todaySchedule,
        state.profile.patientName,
        now,
        state.reminderSettings,
        state.activity
      ),
    [
      state.medications,
      todaySchedule,
      state.profile.patientName,
      now,
      state.reminderSettings,
      state.activity,
    ]
  );

  // Actively alert caregivers and observers in browser/OS when a dose is overdue or alarm was silenced
  useEffect(() => {
    if (viewMode !== 'caregiver') return;
    for (const alert of smartAlerts) {
      const isUrgentDoseAlert =
        alert.category === 'overdue' || alert.category === 'alarm_dismissed';
      if (!isUrgentDoseAlert) continue;
      if (isObserver && !alert.escalateToObservers) continue;
      if (notifiedAlertIdsRef.current.has(alert.id)) continue;

      notifiedAlertIdsRef.current.add(alert.id);
      if (state.reminderSettings.soundEnabled) {
        playFriendlyChime();
      }
      void notifyCaregiverInBrowser(alert.title, alert.description);
    }
  }, [smartAlerts, viewMode, isObserver, state.reminderSettings.soundEnabled]);

  const adherenceStats = useMemo(
    () => computeAdherenceStats(state.medications, state.doseLogs, now),
    [state.medications, state.doseLogs, now]
  );

  // Keep the 2x2 Android Home Screen Widget synced with the patient's focal next dose
  useEffect(() => {
    const focal = getFocalDose(todaySchedule);
    void syncNextDoseWidget(
      focal,
      todaySchedule.length,
      state.profile.patientName,
      state.reminderSettings.tone
    );
  }, [todaySchedule, state.profile.patientName, state.reminderSettings.tone]);

  const handleRequestCaregiverMode = () => {
    if (isPatientLocked) return;
    if (state.profile.caregiverPin.trim().length > 0) {
      setPinModalOpen(true);
    } else {
      setViewMode('caregiver');
    }
  };

  const handleGeneratePairingCode = async (targetRole: PairingRole) => {
    const { challenge, creatorSession } = await createPairingCode({
      targetRole,
      creatorLabel: `${state.profile.caregiverName} (${getCurrentDeviceAutoLabel()})`,
      creatorRole: 'caregiver',
      initialState: state,
    });
    if (creatorSession) {
      setPairingSession(creatorSession);
    }
    await refreshDevicesList();
    return challenge;
  };

  const handleClaimPairingCode = async (
    code: string,
    deviceLabel: string,
    sessionScope: SessionScope
  ) => {
    setTicketNotice(null);
    const ticket = await claimPairingCode({
      code,
      deviceLabel,
      sessionScope,
    });
    setActiveTicket(ticket);
    await refreshDevicesList();
  };

  const handleStartWebQrSession = async (
    requestedRole: PairingRole,
    deviceLabel: string,
    sessionScope: SessionScope
  ) => {
    setTicketNotice(null);
    const ticket = await createWebQrSession({
      requestedRole,
      deviceLabel,
      sessionScope,
    });
    setActiveTicket(ticket);
    await refreshDevicesList();
  };

  const handleApprovePairingRequest = async (requestId: string, role: PairingRole) => {
    const res = await approvePairingRequest(requestId, {
      role,
      creatorLabel: `${state.profile.caregiverName} (${getCurrentDeviceAutoLabel()})`,
      initialState: state,
    });
    if (!res.ok) {
      throw new Error(res.error ?? 'No se pudo aprobar el dispositivo.');
    }
    if (res.creatorSession) {
      setPairingSession(res.creatorSession);
    }
    if (incomingApprovalRequest?.requestId === requestId) {
      setIncomingApprovalRequest(null);
      setIncomingApprovalId(null);
      if (typeof window !== 'undefined' && window.location.search.includes('aprobar')) {
        const cleanUrl = `${window.location.origin}${window.location.pathname}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    }
    await refreshDevicesList();
    showCaregiverFeedback(
      `Dispositivo aprobado como ${getPairingRoleLabel(role)} y sincronizado en vivo.`
    );
  };

  const handleRejectPairingRequest = async (requestId: string) => {
    const ok = await rejectPairingRequest(requestId);
    if (incomingApprovalRequest?.requestId === requestId) {
      setIncomingApprovalRequest(null);
      setIncomingApprovalId(null);
      if (typeof window !== 'undefined' && window.location.search.includes('aprobar')) {
        const cleanUrl = `${window.location.origin}${window.location.pathname}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    }
    if (ok) {
      await refreshDevicesList();
      showCaregiverFeedback('Solicitud de vinculación rechazada.');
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
    if (isObserver) return;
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
    if (isObserver) return;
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
    if (isObserver) return;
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

  const handleSkipDose = (medicationId: string, scheduleId: string, reason?: string) => {
    if (isObserver) return;
    setState((prev) => markDoseSkipped(prev, medicationId, scheduleId, todayKey, new Date(), reason));
  };

  const handleDismissAlarmBanner = () => {
    if (activeReminderBanner && !isObserver) {
      setState((prev) =>
        markAlarmDismissed(
          prev,
          activeReminderBanner.medicationId,
          activeReminderBanner.scheduleId,
          todayKey,
          new Date()
        )
      );
    }
    setActiveReminderBanner(null);
  };

  const handleSendFriendlyReminder = (item: ScheduledDoseItem, switchToPatient = false) => {
    if (isObserver) return;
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
    if (isObserver) return;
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
    if (isObserver) return;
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

  const handleConfirmRestock = (
    medicationId: string,
    amount: number,
    meta?: { expirationDate?: string; batchNumber?: string }
  ) => {
    if (isObserver) return;
    const med = state.medications.find((m) => m.id === medicationId);
    setState((prev) => restockMedication(prev, medicationId, amount, new Date(), meta));
    if (med) {
      showCaregiverFeedback(`Se sumaron +${amount} ${med.unitName} a ${med.name}.`);
    }
  };

  const handleConfirmExactCount = (medicationId: string, exactStock: number) => {
    if (isObserver) return;
    const med = state.medications.find((m) => m.id === medicationId);
    setState((prev) => adjustMedicationStockExact(prev, medicationId, exactStock, new Date()));
    if (med) {
      showCaregiverFeedback(`Conteo físico de ${med.name} ajustado a ${exactStock} ${med.unitName}.`);
    }
  };

  const handleToggleMedicationActive = (medicationId: string) => {
    if (isObserver) return;
    const med = state.medications.find((m) => m.id === medicationId);
    setState((prev) => toggleMedicationActive(prev, medicationId));
    if (med) {
      showCaregiverFeedback(
        med.active ? `${med.name} fue pausado.` : `${med.name} fue reactivado en la pauta.`
      );
    }
  };

  const handleToggleRefillStatus = (medicationId: string, nextStatus: RefillStatus) => {
    if (isObserver) return;
    const med = state.medications.find((m) => m.id === medicationId);
    setState((prev) => setMedicationRefillStatus(prev, medicationId, nextStatus, new Date()));
    if (med) {
      showCaregiverFeedback(
        nextStatus === 'ordered'
          ? `${med.name} marcado como pedido en farmacia.`
          : `Se quitó la marca de pedido de ${med.name}.`
      );
    }
  };

  const handleUpdateReminderSettings = (reminderSettings: ReminderSettings) => {
    if (isObserver) return;
    setState((prev) => ({ ...prev, reminderSettings }));
  };

  const handleUpdateProfile = (profile: ProfileSettings) => {
    if (isObserver) return;
    setState((prev) => ({ ...prev, profile }));
  };

  const handleResetDemoData = () => {
    if (isObserver) return;
    const fresh = createSeedState(new Date());
    setState(fresh);
    setLastUndoable(null);
    setActiveReminderBanner(null);
    showCaregiverFeedback('Se restablecieron los datos de ejemplo.');
  };

  return (
    <>
      {viewMode === 'patient' || isPatientLocked ? (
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
          onDismissBanner={handleDismissAlarmBanner}
          onSwitchToCaregiver={isPatientLocked ? undefined : handleRequestCaregiverMode}
          onOpenQuickConnect={
            !pairingSession
              ? () => {
                  setIncomingPairingCode(null);
                  setTicketNotice(null);
                  setPairingModalInitialTab('claim');
                  setPairingModalOpen(true);
                  void refreshDevicesList();
                }
              : undefined
          }
        />
      ) : (
        <CaregiverView
          activeSection={caregiverSection}
          onSelectSection={setCaregiverSection}
          isObserver={isObserver}
          profile={state.profile}
          medications={state.medications}
          doseLogs={state.doseLogs}
          fullState={state}
          todaySchedule={todaySchedule}
          alerts={smartAlerts}
          adherenceDays={adherenceStats.days}
          overallAdherenceRate={adherenceStats.overallRate}
          activity={state.activity}
          reminderSettings={state.reminderSettings}
          syncStatus={syncStatus}
          pendingRequests={pendingRequests}
          feedbackBanner={caregiverFeedback}
          onSwitchToPatient={() => setViewMode('patient')}
          onOpenPairing={() => {
            setIncomingPairingCode(null);
            setTicketNotice(null);
            setPairingModalInitialTab(isObserver ? 'claim' : 'generate');
            setPairingModalOpen(true);
            void refreshDevicesList();
          }}
          onApprovePairingRequest={handleApprovePairingRequest}
          onRejectPairingRequest={handleRejectPairingRequest}
          onAddMedication={() => {
            setEditingMed(null);
            setMedModalOpen(true);
          }}
          onEditMedication={(med) => {
            setEditingMed(med);
            setMedModalOpen(true);
          }}
          onDeleteMedication={handleDeleteMedication}
          onToggleMedicationActive={handleToggleMedicationActive}
          onToggleRefillStatus={handleToggleRefillStatus}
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
        existingMedications={state.medications}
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
        onConfirmExactCount={handleConfirmExactCount}
      />

      <PinModal
        open={pinModalOpen && !isPatientLocked}
        expectedPin={state.profile.caregiverPin}
        onSuccess={() => {
          if (!isPatientLocked) {
            setViewMode('caregiver');
          }
        }}
        onClose={() => setPinModalOpen(false)}
      />

      <PairingModal
        open={pairingModalOpen}
        initialTab={
          isPatientLocked || incomingPairingCode || isObserver ? 'claim' : pairingModalInitialTab
        }
        initialCode={incomingPairingCode}
        incomingApprovalRequest={isPatientLocked ? null : incomingApprovalRequest}
        isObserver={isObserver}
        patientOnly={isPatientLocked}
        patientName={state.profile.patientName}
        caregiverName={state.profile.caregiverName}
        session={pairingSession}
        devices={linkedDevices}
        pendingRequests={pendingRequests}
        activeTicket={activeTicket}
        ticketNotice={ticketNotice}
        syncStatus={syncStatus}
        hasRemoteBackend={hasRemoteBackend()}
        onClose={() => {
          setPairingModalOpen(false);
          setIncomingPairingCode(null);
          setIncomingApprovalRequest(null);
          setIncomingApprovalId(null);
        }}
        onGenerateCode={handleGeneratePairingCode}
        onClaimCode={handleClaimPairingCode}
        onStartWebQrSession={handleStartWebQrSession}
        onCancelActiveTicket={() => {
          setActiveTicket(null);
          setTicketNotice(null);
        }}
        onApproveRequest={handleApprovePairingRequest}
        onRejectRequest={handleRejectPairingRequest}
        onRevokeDevice={handleRevokeDevice}
        onSyncNow={() => pullLatestFromServer(false)}
      />
    </>
  );
}
