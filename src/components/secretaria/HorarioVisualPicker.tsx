import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, ChevronDown, Sun, Sunset, Check } from 'lucide-react';

interface HorarioVisualPickerProps {
  value: string;
  onChange: (nuevoHorario: string) => void;
  className?: string;
}

type PeriodoHorario = 'a.m.' | 'p.m.';

interface ParsedHorario {
  hora: number; // 1..12
  minuto: number; // 0..59
  periodo: PeriodoHorario;
}

const ATAJOS_FRECUENTES = [
  '09:00 a.m.',
  '10:00 a.m.',
  '11:00 a.m.',
  '12:00 p.m.',
  '04:00 p.m.',
  '05:00 p.m.'
];

const HORAS_AM = [7, 8, 9, 10, 11];
const HORAS_PM = [12, 1, 2, 3, 4, 5, 6, 7, 8];
const MINUTOS_RAPIDOS = [0, 15, 30, 45];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatearHorario(hora: number, minuto: number, periodo: PeriodoHorario): string {
  return `${pad2(hora)}:${pad2(minuto)} ${periodo}`;
}

function parsearHorario(raw: string): ParsedHorario {
  const limpio = String(raw || '').trim().toLowerCase();
  const match = limpio.match(/^(\d{1,2})(?::(\d{1,2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?$/i);
  if (!match) {
    return { hora: 11, minuto: 0, periodo: 'a.m.' };
  }

  let h = parseInt(match[1], 10);
  const m = Math.min(59, Math.max(0, parseInt(match[2] || '0', 10)));
  const sufijo = (match[3] || '').replace(/\s+/g, '');

  let periodo: PeriodoHorario = 'a.m.';
  if (sufijo.startsWith('p')) {
    periodo = 'p.m.';
  } else if (sufijo.startsWith('a')) {
    periodo = 'a.m.';
  } else if (h >= 12) {
    periodo = 'p.m.';
    if (h > 12) h -= 12;
  }

  if (h <= 0 || h > 12) h = 11;
  return { hora: h, minuto: m, periodo };
}

export const HorarioVisualPicker: React.FC<HorarioVisualPickerProps> = ({
  value,
  onChange,
  className = ''
}) => {
  const [abierto, setAbierto] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const parsed = useMemo(() => parsearHorario(value), [value]);
  const valorNormalizado = useMemo(
    () => formatearHorario(parsed.hora, parsed.minuto, parsed.periodo),
    [parsed]
  );

  useEffect(() => {
    if (!abierto) return;
    const handleClickFuera = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setAbierto(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setAbierto(false);
    };
    document.addEventListener('mousedown', handleClickFuera);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickFuera);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [abierto]);

  const horasDisponibles = parsed.periodo === 'a.m.' ? HORAS_AM : HORAS_PM;

  const seleccionarPeriodo = (nuevoPeriodo: PeriodoHorario) => {
    const lista = nuevoPeriodo === 'a.m.' ? HORAS_AM : HORAS_PM;
    const nuevaHora = lista.includes(parsed.hora)
      ? parsed.hora
      : nuevoPeriodo === 'a.m.'
      ? 11
      : 4;
    onChange(formatearHorario(nuevaHora, parsed.minuto, nuevoPeriodo));
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-haspopup="dialog"
        className={`w-full p-2.5 rounded-xl border bg-slate-50 font-bold text-slate-900 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
          abierto
            ? 'border-[#0C4D96] ring-2 ring-[#0C4D96]/15 bg-white'
            : 'border-slate-300 hover:border-[#0C4D96]/60'
        }`}
      >
        <span className="inline-flex items-center gap-2 truncate">
          <Clock className="w-3.5 h-3.5 text-[#0C4D96] shrink-0" />
          <span>{value.trim() || '11:00 a.m.'}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
            abierto ? 'rotate-180 text-[#0C4D96]' : ''
          }`}
        />
      </button>

      {abierto && (
        <div
          role="dialog"
          aria-label="Selector rápido de horario"
          className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-40 w-[280px] sm:w-[300px] bg-white rounded-2xl border border-slate-200 shadow-xl p-3 space-y-3 text-xs"
        >
          {/* 1. Horarios frecuentes en 1 clic */}
          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
              Horarios frecuentes (1 clic)
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {ATAJOS_FRECUENTES.map((h) => {
                const activo = valorNormalizado === h;
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => {
                      onChange(h);
                      setAbierto(false);
                    }}
                    className={`py-1.5 px-2 rounded-lg font-bold text-[11px] transition-all cursor-pointer border ${
                      activo
                        ? 'bg-[#0C4D96] text-white border-[#0C4D96] shadow-xs'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-blue-50 hover:border-blue-300'
                    }`}
                  >
                    {h}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                Ajuste exacto
              </span>
              {/* Toggle Mañana / Tarde */}
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                <button
                  type="button"
                  onClick={() => seleccionarPeriodo('a.m.')}
                  className={`px-2 py-1 rounded-md text-[10px] font-black inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    parsed.periodo === 'a.m.'
                      ? 'bg-amber-400 text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sun className="w-3 h-3" /> a.m.
                </button>
                <button
                  type="button"
                  onClick={() => seleccionarPeriodo('p.m.')}
                  className={`px-2 py-1 rounded-md text-[10px] font-black inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    parsed.periodo === 'p.m.'
                      ? 'bg-[#082F64] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sunset className="w-3 h-3" /> p.m.
                </button>
              </div>
            </div>

            {/* Hora */}
            <div>
              <div className="text-[10px] font-bold text-slate-500 mb-1">Hora:</div>
              <div className="flex flex-wrap gap-1">
                {horasDisponibles.map((h) => {
                  const activo = parsed.hora === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => onChange(formatearHorario(h, parsed.minuto, parsed.periodo))}
                      className={`w-9 py-1.5 rounded-lg font-black text-[11px] cursor-pointer border transition-colors ${
                        activo
                          ? 'bg-[#0C4D96] text-white border-[#0C4D96]'
                          : 'bg-white text-slate-800 border-slate-200 hover:bg-blue-50'
                      }`}
                    >
                      {pad2(h)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Minutos */}
            <div>
              <div className="text-[10px] font-bold text-slate-500 mb-1">Minutos:</div>
              <div className="grid grid-cols-4 gap-1.5">
                {MINUTOS_RAPIDOS.map((m) => {
                  const activo = parsed.minuto === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChange(formatearHorario(parsed.hora, m, parsed.periodo))}
                      className={`py-1.5 rounded-lg font-black text-[11px] cursor-pointer border transition-colors ${
                        activo
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-800 border-slate-200 hover:bg-emerald-50'
                      }`}
                    >
                      :{pad2(m)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Botón confirmar */}
          <button
            type="button"
            onClick={() => setAbierto(false)}
            className="w-full py-2 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] text-white font-black text-[11px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Usar {valorNormalizado}</span>
          </button>
        </div>
      )}
    </div>
  );
};
