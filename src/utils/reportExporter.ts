import type { DrugInteractionWarning, PillboxState } from '../types/pillbox';
import {
  calculateStockProjection,
  computeAdherenceStatsForRange,
  formatFrequencySummary,
  getDateKey,
} from './pillboxEngine';
import { detectMedicationInteractions } from './interactionsEngine';

export interface ClinicalReportData {
  generatedAtIso: string;
  rangeDays: 7 | 30;
  patientName: string;
  caregiverName: string;
  overallAdherenceRate: number;
  takenCount: number;
  skippedCount: number;
  alarmDismissedCount: number;
  medications: Array<{
    name: string;
    strength: string;
    dosageLabel: string;
    frequencySummary: string;
    times: string;
    stock: number;
    unitName: string;
    daysRemainingLabel: string;
    expirationDate?: string;
    active: boolean;
  }>;
  missedOrSkippedLogs: Array<{
    dateKey: string;
    scheduledTime: string;
    medicationName: string;
    reason: string;
  }>;
  interactions: DrugInteractionWarning[];
}

export function buildClinicalReportData(
  state: PillboxState,
  rangeDays: 7 | 30 = 7,
  referenceDate: Date = new Date()
): ClinicalReportData {
  const adherence = computeAdherenceStatsForRange(
    state.medications,
    state.doseLogs,
    rangeDays,
    referenceDate
  );

  const cutoffDate = new Date(referenceDate);
  cutoffDate.setDate(cutoffDate.getDate() - (rangeDays - 1));
  const cutoffKey = getDateKey(cutoffDate);

  const medById = new Map(state.medications.map((m) => [m.id, m]));
  const recentLogs = state.doseLogs.filter((l) => l.dateKey >= cutoffKey);
  const takenCount = recentLogs.filter((l) => l.status === 'taken').length;
  const skippedLogs = recentLogs.filter((l) => l.status === 'skipped');
  const alarmDismissedCount = state.activity.filter(
    (e) => e.type === 'alarm_dismissed' && e.timestamp.slice(0, 10) >= cutoffKey
  ).length;

  return {
    generatedAtIso: referenceDate.toISOString(),
    rangeDays,
    patientName: state.profile.patientName,
    caregiverName: state.profile.caregiverName,
    overallAdherenceRate: adherence.overallRate,
    takenCount,
    skippedCount: skippedLogs.length,
    alarmDismissedCount,
    medications: state.medications.map((m) => {
      const proj = calculateStockProjection(m, referenceDate);
      return {
        name: m.name,
        strength: m.strength,
        dosageLabel: m.dosageLabel,
        frequencySummary: formatFrequencySummary(m),
        times: m.schedules.map((s) => s.time).join(', ') || 'Según necesidad',
        stock: m.stock,
        unitName: m.unitName,
        daysRemainingLabel: Number.isFinite(proj.daysRemaining)
          ? `${proj.daysRemaining} días (${proj.depletionDateLabel})`
          : 'Según necesidad',
        expirationDate: m.expirationDate,
        active: m.active,
      };
    }),
    missedOrSkippedLogs: skippedLogs.slice(0, 20).map((l) => {
      const med = medById.get(l.medicationId);
      return {
        dateKey: l.dateKey,
        scheduledTime: l.scheduledTime,
        medicationName: med ? `${med.name} ${med.strength}`.trim() : l.medicationId,
        reason: l.skipReason?.trim() || 'Sin motivo especificado',
      };
    }),
    interactions: detectMedicationInteractions(state.medications),
  };
}

export function formatClinicalReportText(report: ClinicalReportData): string {
  const dateStr = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(report.generatedAtIso));

  const lines: string[] = [
    `*Reporte CalmaDosis (${report.rangeDays} días)* — ${dateStr}`,
    `Paciente: ${report.patientName} · Cuidador: ${report.caregiverName}`,
    `Adherencia: *${report.overallAdherenceRate}%* (${report.takenCount} confirmadas · ${report.skippedCount} omitidas${
      report.alarmDismissedCount > 0
        ? ` · ${report.alarmDismissedCount} alarmas silenciadas`
        : ''
    })`,
    '',
    '*Tratamiento actual:*',
    ...report.medications.map(
      (m) =>
        `• ${m.name} ${m.strength} (${m.dosageLabel}) — ${m.frequencySummary} [${m.times}] · Botiquín: ${m.stock} ${m.unitName} (${m.daysRemainingLabel})${
          !m.active ? ' [PAUSADO]' : ''
        }`
    ),
  ];

  if (report.missedOrSkippedLogs.length > 0) {
    lines.push('', '*Dosis omitidas recientes:*');
    for (const item of report.missedOrSkippedLogs.slice(0, 8)) {
      lines.push(
        `• ${item.dateKey} ${item.scheduledTime} — ${item.medicationName} (${item.reason})`
      );
    }
  }

  if (report.interactions.length > 0) {
    lines.push('', '*Precauciones / interacciones detectadas (revisar con médico):*');
    for (const w of report.interactions) {
      lines.push(`• ${w.title}: ${w.recommendation}`);
    }
  }

  return lines.join('\n');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPrintableClinicalReportHtml(report: ClinicalReportData): string {
  const dateStr = new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(report.generatedAtIso));

  const medRows = report.medications
    .map(
      (m) => `
      <tr>
        <td><strong>${escapeHtml(m.name)}</strong> ${escapeHtml(m.strength)}${
          !m.active ? ' <span class="badge">Pausado</span>' : ''
        }</td>
        <td>${escapeHtml(m.dosageLabel)}</td>
        <td>${escapeHtml(m.frequencySummary)}<br/><small>${escapeHtml(m.times)}</small></td>
        <td>${m.stock} ${escapeHtml(m.unitName)}<br/><small>${escapeHtml(
          m.daysRemainingLabel
        )}</small></td>
        <td>${m.expirationDate ? escapeHtml(m.expirationDate) : '—'}</td>
      </tr>`
    )
    .join('');

  const skippedSection =
    report.missedOrSkippedLogs.length === 0
      ? '<p class="muted">No se registraron dosis omitidas en este periodo.</p>'
      : `<ul>${report.missedOrSkippedLogs
          .map(
            (l) =>
              `<li><strong>${escapeHtml(l.dateKey)} ${escapeHtml(l.scheduledTime)}</strong> — ${escapeHtml(
                l.medicationName
              )} (${escapeHtml(l.reason)})</li>`
          )
          .join('')}</ul>`;

  const interactionSection =
    report.interactions.length === 0
      ? '<p class="muted">Sin interacciones conocidas detectadas en el catálogo de referencia.</p>'
      : `<ul>${report.interactions
          .map(
            (w) =>
              `<li><strong>${escapeHtml(w.title)}</strong> (${escapeHtml(
                w.medications.join(' + ')
              )}): ${escapeHtml(w.recommendation)}</li>`
          )
          .join('')}</ul>`;

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Reporte CalmaDosis — ${escapeHtml(report.patientName)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; max-width: 820px; margin: 24px auto; padding: 0 20px; line-height: 1.5; }
    header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #0f766e; padding-bottom: 12px; margin-bottom: 20px; }
    h1 { margin: 0; font-size: 22px; color: #0f766e; }
    h2 { font-size: 16px; margin-top: 24px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 16px 0; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px; }
    .kpi span { display: block; font-size: 11px; color: #64748b; }
    .kpi strong { font-size: 20px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 10px; }
    th, td { border-bottom: 1px solid #e2e8f0; text-align: left; padding: 8px; vertical-align: top; }
    th { background: #f8fafc; font-weight: 600; color: #475569; }
    .badge { display: inline-block; background: #e2e8f0; color: #334155; font-size: 11px; padding: 2px 6px; border-radius: 6px; }
    .muted { color: #64748b; font-size: 13px; }
    .disclaimer { margin-top: 28px; padding: 12px; background: #f8fafc; border-left: 3px solid #0f766e; font-size: 12px; color: #475569; }
    @media print { .no-print { display: none; } body { margin: 0; } }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>CalmaDosis · Reporte de Adherencia (${report.rangeDays} días)</h1>
      <div>Paciente: <strong>${escapeHtml(report.patientName)}</strong> · Cuidador: ${escapeHtml(
        report.caregiverName
      )}</div>
    </div>
    <small>${escapeHtml(dateStr)}</small>
  </header>

  <div class="kpis">
    <div class="kpi"><span>Adherencia</span><strong>${report.overallAdherenceRate}%</strong></div>
    <div class="kpi"><span>Tomas confirmadas</span><strong>${report.takenCount}</strong></div>
    <div class="kpi"><span>Tomas omitidas</span><strong>${report.skippedCount}</strong></div>
    <div class="kpi"><span>Alarmas silenciadas</span><strong>${report.alarmDismissedCount}</strong></div>
  </div>

  <h2>Pauta de medicamentos y botiquín</h2>
  <table>
    <thead><tr><th>Medicamento</th><th>Dosis</th><th>Frecuencia y horarios</th><th>Botiquín</th><th>Vencimiento</th></tr></thead>
    <tbody>${medRows}</tbody>
  </table>

  <h2>Dosis omitidas en el periodo</h2>
  ${skippedSection}

  <h2>Interacciones y precauciones</h2>
  ${interactionSection}

  <p class="disclaimer">
    Nota clínica: este reporte resume los registros ingresados en CalmaDosis. Las alertas de interacciones son informativas y no sustituyen la valoración de un médico o farmacéutico.
  </p>
  <p class="no-print"><button onclick="window.print()" style="padding:10px 16px;background:#0f766e;color:#fff;border:none;border-radius:8px;font-weight:600;cursor:pointer;">Imprimir / Guardar como PDF</button></p>
</body>
</html>`;
}

export function openPrintableClinicalReport(report: ClinicalReportData): boolean {
  if (typeof window === 'undefined') return false;
  const popup = window.open('', '_blank', 'noopener,noreferrer');
  if (!popup) return false;
  popup.document.open();
  popup.document.write(buildPrintableClinicalReportHtml(report));
  popup.document.close();
  return true;
}
