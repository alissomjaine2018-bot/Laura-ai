export const BRASILIA_TZ = 'America/Sao_Paulo';

export interface BrasiliaTimeParts {
  hours: number;
  minutes: number;
  seconds: number;
  hh: string;
  mm: string;
  ss: string;
  hhmm: string;
  hhmmss: string;
}

export function getBrasiliaTimeParts(date: Date = new Date()): BrasiliaTimeParts {
  const formatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: BRASILIA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const rawH = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const hours = rawH === 24 ? 0 : rawH;
  const minutes = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const seconds = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  return {
    hours,
    minutes,
    seconds,
    hh,
    mm,
    ss,
    hhmm: `${hh}:${mm}`,
    hhmmss: `${hh}:${mm}:${ss}`,
  };
}

export function formatBrasiliaTime(date: Date = new Date(), withSeconds = true): string {
  const p = getBrasiliaTimeParts(date);
  return withSeconds ? p.hhmmss : p.hhmm;
}

export function getCurrentHourWindowBrasilia(): { start: string; end: string; hourLabel: string } {
  const br = getBrasiliaTimeParts();
  const start = br.hhmm;
  // Always prioritize the current hour (HH:MM to HH:59). If less than 4 minutes remain, extend slightly into next hour.
  if (br.minutes <= 55) {
    return {
      start,
      end: `${br.hh}:59`,
      hourLabel: `${br.hh}h`,
    };
  }
  const nextH = String((br.hours + 1) % 24).padStart(2, '0');
  return {
    start,
    end: `${nextH}:30`,
    hourLabel: `${br.hh}h`,
  };
}
