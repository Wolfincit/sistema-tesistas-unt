/**
 * Utilidades de formato oficial de texto para Secretaría de Escuela (Ing. Industrial UNT):
 * - Títulos de tesis y nombres de tesistas/bachilleres: SIEMPRE MAYÚSCULAS.
 * - Jurados, asesores y director: SIEMPRE Mayúsculas y Minúsculas (Title Case).
 */

const PREFIJOS_ACADEMICOS: Record<string, string> = {
  dr: 'Dr.',
  'dr.': 'Dr.',
  dra: 'Dra.',
  'dra.': 'Dra.',
  ms: 'Ms.',
  'ms.': 'Ms.',
  mg: 'Mg.',
  'mg.': 'Mg.',
  ing: 'Ing.',
  'ing.': 'Ing.',
  lic: 'Lic.',
  'lic.': 'Lic.',
  msc: 'M.Sc.',
  'msc.': 'M.Sc.',
  'm.sc': 'M.Sc.',
  'm.sc.': 'M.Sc.',
  phd: 'Ph.D.',
  'ph.d': 'Ph.D.',
  'ph.d.': 'Ph.D.',
  mba: 'MBA'
};

export function formatearMayusculas(texto: string | undefined | null): string {
  return String(texto || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function capitalizarSegmento(seg: string): string {
  if (!seg) return '';
  const match = seg.match(/^([^a-zA-ZÁÉÍÓÚÜÑáéíóúüñ0-9]*)([a-zA-ZÁÉÍÓÚÜÑáéíóúüñ0-9]+)(.*)$/);
  if (!match) return seg;
  const [, pref, core, rest] = match;
  return `${pref}${core.charAt(0).toUpperCase()}${core.slice(1).toLowerCase()}${rest ? capitalizarSegmento(rest) : ''}`;
}

export function formatearNombreDocenteTitleCase(texto: string | undefined | null): string {
  const limpio = String(texto || '').replace(/\s+/g, ' ').trim();
  if (!limpio) return '';

  return limpio
    .split(' ')
    .map((token, idx) => {
      const low = token.toLowerCase();
      if (low === '(e)') return '(e)';
      if (PREFIJOS_ACADEMICOS[low] && (idx === 0 || token.endsWith('.') || low.includes('.'))) {
        return PREFIJOS_ACADEMICOS[low];
      }
      if (token.includes('-')) {
        return token.split('-').map(capitalizarSegmento).join('-');
      }
      return capitalizarSegmento(token);
    })
    .join(' ');
}
