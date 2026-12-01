import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, ChevronDown, Check } from 'lucide-react';

interface HorarioVisualPickerProps {
  value: string;
  onChange: (nuevoHorario: string) => void;
  className?: string;
}

type PeriodoHorario = 'a.m.' | 'p.m.';
type ModoReloj = 'hora' | 'minuto';

interface ParsedHorario {
  hora: number; // 1..12
  minuto: number; // 0..59
  periodo: PeriodoHorario;
}

const DIAL_SIZE = 208;
const DIAL_CENTER = DIAL_SIZE / 2;
const DIAL_RADIUS = 78;

const HORAS_DIAL = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTOS_DIAL = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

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
  const [modo, setModo] = useState<ModoReloj>('hora');
  const [arrastrando, setArrastrando] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dialRef = useRef<HTMLDivElement | null>(null);

  const parsed = useMemo(() => parsearHorario(value), [value]);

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

  const abrirReloj = () => {
    setModo('hora');
    setAbierto((v) => !v);
  };

  const calcularDesdePuntero = (clientX: number, clientY: number) => {
    const dial = dialRef.current;
    if (!dial) return;
    const rect = dial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;

    const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    const normDeg = ((rawDeg % 360) + 360) % 360;
    const paso = Math.round(normDeg / 30) % 12;

    if (modo === 'hora') {
      const nuevaHora = paso === 0 ? 12 : paso;
      onChange(formatearHorario(nuevaHora, parsed.minuto, parsed.periodo));
    } else {
      const nuevoMin = paso * 5;
      onChange(formatearHorario(parsed.hora, nuevoMin, parsed.periodo));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setArrastrando(true);
    calcularDesdePuntero(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!arrastrando) return;
    calcularDesdePuntero(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!arrastrando) return;
    calcularDesdePuntero(e.clientX, e.clientY);
    setArrastrando(false);
    if (modo === 'hora') {
      setModo('minuto');
    } else {
      setAbierto(false);
    }
  };

  const anguloActivo = modo === 'hora' ? (parsed.hora % 12) * 30 : parsed.minuto * 6;
  const radActivo = ((anguloActivo - 90) * Math.PI) / 180;
  const handX = DIAL_CENTER + DIAL_RADIUS * Math.cos(radActivo);
  const handY = DIAL_CENTER + DIAL_RADIUS * Math.sin(radActivo);
  const valoresDial = modo === 'hora' ? HORAS_DIAL : MINUTOS_DIAL;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={abrirReloj}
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
          aria-label="Reloj selector de horario"
          className="absolute left-0 top-full mt-1.5 z-40 w-[256px] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden select-none"
        >
          {/* Cabecera digital estilo reloj */}
          <div className="bg-gradient-to-r from-[#082F64] to-[#0C4D96] px-4 py-3 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 font-black text-2xl tracking-tight leading-none">
              <button
                type="button"
                onClick={() => setModo('hora')}
                className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                  modo === 'hora'
                    ? 'bg-white/20 text-amber-300'
                    : 'text-blue-200 hover:text-white'
                }`}
              >
                {pad2(parsed.hora)}
              </button>
              <span className="text-blue-200/80">:</span>
              <button
                type="button"
                onClick={() => setModo('minuto')}
                className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                  modo === 'minuto'
                    ? 'bg-white/20 text-amber-300'
                    : 'text-blue-200 hover:text-white'
                }`}
              >
                {pad2(parsed.minuto)}
              </button>
            </div>

            {/* Selector vertical AM / PM */}
            <div className="flex flex-col gap-1">
              {(['a.m.', 'p.m.'] as PeriodoHorario[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChange(formatearHorario(parsed.hora, parsed.minuto, p))}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wide cursor-pointer transition-colors ${
                    parsed.periodo === p
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/10 text-blue-100 hover:bg-white/20'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Esfera interactiva del reloj */}
          <div className="p-4 pb-3 flex flex-col items-center">
            <div
              ref={dialRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              style={{ width: DIAL_SIZE, height: DIAL_SIZE }}
              className="relative rounded-full bg-slate-100 border border-slate-200/90 touch-none cursor-pointer"
            >
              {/* Manecilla SVG */}
              <svg
                width={DIAL_SIZE}
                height={DIAL_SIZE}
                className="absolute inset-0 pointer-events-none"
              >
                <line
                  x1={DIAL_CENTER}
                  y1={DIAL_CENTER}
                  x2={handX}
                  y2={handY}
                  stroke="#0C4D96"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle cx={DIAL_CENTER} cy={DIAL_CENTER} r="4.5" fill="#0C4D96" />
                <circle cx={handX} cy={handY} r="16" fill="#0C4D96" />
              </svg>

              {/* Números alrededor del reloj */}
              {valoresDial.map((val, idx) => {
                const rad = ((idx * 30 - 90) * Math.PI) / 180;
                const x = DIAL_CENTER + DIAL_RADIUS * Math.cos(rad);
                const y = DIAL_CENTER + DIAL_RADIUS * Math.sin(rad);
                const activo = modo === 'hora' ? parsed.hora === val : parsed.minuto === val;

                return (
                  <span
                    key={val}
                    style={{ left: x, top: y }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-xs font-black pointer-events-none transition-colors ${
                      activo ? 'text-white' : 'text-slate-700'
                    }`}
                  >
                    {modo === 'hora' ? val : pad2(val)}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Pie compacto */}
          <div className="px-3.5 pb-3 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 font-semibold">
              {modo === 'hora' ? 'Toca o arrastra la hora' : 'Toca o arrastra los minutos'}
            </span>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="px-2.5 py-1 rounded-lg bg-[#082F64] hover:bg-[#0C4D96] text-white font-black inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Check className="w-3 h-3" />
              <span>OK</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
