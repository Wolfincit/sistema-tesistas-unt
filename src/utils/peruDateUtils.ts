/**
 * Utilidades de fecha y hora siempre en zona horaria oficial de Perú (Trujillo — America/Lima, UTC-5).
 * Evita desfases de fecha UTC después de las 7:00 p. m. y fechas fijas antiguas en el calendario.
 */

const PERU_TZ = 'America/Lima';

export function obtenerPartesFechaPeru(baseDate: Date = new Date()): {
  anio: number;
  mes: number; // 1..12
  dia: number; // 1..31
  hora: number; // 0..23
  minuto: number; // 0..59
  diaSemana: number; // 0=Dom .. 6=Sab
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: PERU_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const parts = formatter.formatToParts(baseDate);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || '0');
  const anio = get('year') || baseDate.getFullYear();
  const mes = get('month') || baseDate.getMonth() + 1;
  const dia = get('day') || baseDate.getDate();
  const hora = get('hour') % 24;
  const minuto = get('minute');
  const diaSemana = new Date(Date.UTC(anio, mes - 1, dia, 12, 0, 0)).getUTCDay();
  return { anio, mes, dia, hora, minuto, diaSemana };
}

export function obtenerHoyPeruIso(baseDate: Date = new Date()): string {
  const { anio, mes, dia } = obtenerPartesFechaPeru(baseDate);
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

export function obtenerFechaHoraPeruLabel(baseDate: Date = new Date()): string {
  const { anio, mes, dia, hora, minuto } = obtenerPartesFechaPeru(baseDate);
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')} ${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`;
}

/**
 * Devuelve el jueves actual (si hoy es jueves en Perú) o el próximo jueves en formato YYYY-MM-DD.
 */
export function obtenerProximoJuevesPeruIso(baseDate: Date = new Date()): string {
  const { anio, mes, dia, diaSemana } = obtenerPartesFechaPeru(baseDate);
  // Jueves = 4
  const diasHastaJueves = (4 - diaSemana + 7) % 7;
  const target = new Date(Date.UTC(anio, mes - 1, dia + diasHastaJueves, 12, 0, 0));
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Calcula cuántos días calendario han pasado desde `fechaIso` hasta hoy en Perú.
 * Retorna número negativo si `fechaIso` es futura.
 */
export function diasTranscurridosDesdePeru(fechaIso: string, baseDate: Date = new Date()): number | null {
  if (!fechaIso || !/^\d{4}-\d{2}-\d{2}$/.test(fechaIso.trim())) return null;
  const [y, m, d] = fechaIso.trim().split('-').map(Number);
  const hoy = obtenerPartesFechaPeru(baseDate);
  const fechaMs = Date.UTC(y, m - 1, d, 12, 0, 0);
  const hoyMs = Date.UTC(hoy.anio, hoy.mes - 1, hoy.dia, 12, 0, 0);
  return Math.floor((hoyMs - fechaMs) / (24 * 60 * 60 * 1000));
}

/**
 * Normaliza un texto de hora (ej. "11:00 a. m.", "11:00 a.m.", "11:00am") a una clave comparable "11:00 am".
 */
export function normalizarClaveHorario(horarioRaw?: string | null): string {
  const raw = String(horarioRaw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
  const m = raw.match(/^(\d{1,2})(?::(\d{1,2}))?(a\.?m\.?|p\.?m\.?)?$/);
  if (!m) return raw;
  const h = String(parseInt(m[1], 10)).padStart(2, '0');
  const min = String(parseInt(m[2] || '0', 10)).padStart(2, '0');
  const per = m[3] ? (m[3].startsWith('p') ? 'pm' : 'am') : '';
  return `${h}:${min}${per ? ` ${per}` : ''}`;
}

/**
 * Validación estricta de correo electrónico (evita espacios, dobles puntos o dominios incompletos).
 */
export function esCorreoValidoEstricto(correoRaw?: string | null): boolean {
  const c = String(correoRaw || '').trim().toLowerCase();
  if (!c || c.length > 160) return false;
  if (c.includes('..') || /\s/.test(c)) return false;
  return /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(c);
}
