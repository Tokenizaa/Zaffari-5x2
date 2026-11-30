/**
 * Shared employee shift-restriction rules used by both schedule engines and validators.
 * Times are represented as minutes from midnight; end times may cross midnight.
 */
function parseMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function getShiftRestrictionViolation(
  restriction: string | null | undefined,
  maxEndTime: string | null | undefined,
  shiftStart: string | null | undefined,
  shiftEnd: string | null | undefined
): string | null {
  if (!restriction || restriction === 'none' || restriction === 'no_sundays') return null;
  const start = parseMinutes(shiftStart);
  const rawEnd = parseMinutes(shiftEnd);
  if (start === null || rawEnd === null) return 'Horário de entrada ou saída inválido para a restrição individual.';
  const end = rawEnd <= start ? rawEnd + 1440 : rawEnd;

  if (restriction === 'morning_only') {
    if (start > 9 * 60 + 30) return 'A restrição somente manhã exige entrada até 09:30.';
    if (end > 17 * 60 + 30) return 'A restrição somente manhã exige saída até 17:30.';
  }
  if (restriction === 'afternoon_only' && start < 11 * 60) {
    return 'A restrição somente tarde exige entrada a partir das 11:00.';
  }
  if (restriction === 'custom_max_end' && maxEndTime) {
    const maxEnd = parseMinutes(maxEndTime);
    if (maxEnd === null) return 'O horário máximo de saída configurado é inválido.';
    if (end > maxEnd) return `A saída excede o limite individual de ${maxEndTime}.`;
  }
  return null;
}

/**
 * Returns the nearest start time that satisfies both the store window and the
 * employee's hard shift restriction. Returns null when no valid shift fits.
 */
export function getConstrainedShiftStart(params: {
  requestedStart: number;
  totalSpan: number;
  operatingOpen: number;
  operatingClose: number;
  restriction: string | null | undefined;
  maxEndTime?: string | null;
}): number | null {
  const { requestedStart, totalSpan, operatingOpen, operatingClose, restriction, maxEndTime } = params;
  let earliestStart = operatingOpen;
  let latestStart = operatingClose - totalSpan;

  if (restriction === 'morning_only') {
    latestStart = Math.min(latestStart, 9 * 60 + 30, 17 * 60 + 30 - totalSpan);
  } else if (restriction === 'afternoon_only') {
    earliestStart = Math.max(earliestStart, 11 * 60);
  } else if (restriction === 'custom_max_end' && maxEndTime) {
    const maxEnd = parseMinutes(maxEndTime);
    if (maxEnd === null) return null;
    latestStart = Math.min(latestStart, maxEnd - totalSpan);
  }

  if (!Number.isFinite(requestedStart) || !Number.isFinite(totalSpan) || totalSpan <= 0) return null;
  if (earliestStart > latestStart) return null;
  return Math.max(earliestStart, Math.min(requestedStart, latestStart));
}
