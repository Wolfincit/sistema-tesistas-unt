import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, X, Check, UserPlus } from 'lucide-react';
import { IngenieroJuradoItem } from '../../data/mockLogisticaSecretaria';
import { formatearNombreDocenteTitleCase } from '../../utils/textFormatters';

interface IngenieroComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: IngenieroJuradoItem[];
  placeholder?: string;
  accent?: 'default' | 'blue';
  excludeNames?: string[];
  onAgregarNuevo?: (nuevo: { nombre: string; correo: string }) => Promise<void> | void;
}

const normalizarBusqueda = (texto: string): string =>
  String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const IngenieroCombobox: React.FC<IngenieroComboboxProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Seleccionar o escribir ingeniero...',
  accent = 'default',
  excludeNames = [],
  onAgregarNuevo
}) => {
  const [abierto, setAbierto] = useState(false);
  const [filtrarPorTexto, setFiltrarPorTexto] = useState(false);
  const [modoNuevo, setModoNuevo] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoCorreo, setNuevoCorreo] = useState('');
  const [guardandoNuevo, setGuardandoNuevo] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAbierto(false);
        setFiltrarPorTexto(false);
        setModoNuevo(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const excluidosNorm = useMemo(
    () => new Set(excludeNames.map(normalizarBusqueda).filter(Boolean)),
    [excludeNames]
  );

  const valorNorm = normalizarBusqueda(value);

  const opcionesFiltradas = useMemo(() => {
    if (!filtrarPorTexto || !valorNorm) return options;
    return options.filter(
      (opt) =>
        normalizarBusqueda(opt.nombre).includes(valorNorm) ||
        normalizarBusqueda(opt.correo).includes(valorNorm)
    );
  }, [options, filtrarPorTexto, valorNorm]);

  const abrirFormularioNuevo = () => {
    setNuevoNombre(formatearNombreDocenteTitleCase(value));
    setNuevoCorreo('');
    setModoNuevo(true);
  };

  const handleGuardarNuevo = async () => {
    const nombreLimpio = formatearNombreDocenteTitleCase(nuevoNombre);
    if (!nombreLimpio || !onAgregarNuevo) return;
    setGuardandoNuevo(true);
    try {
      await onAgregarNuevo({
        nombre: nombreLimpio,
        correo: nuevoCorreo.trim().toLowerCase()
      });
      onChange(nombreLimpio);
      setModoNuevo(false);
      setAbierto(false);
      setFiltrarPorTexto(false);
    } finally {
      setGuardandoNuevo(false);
    }
  };

  const borderClass =
    accent === 'blue'
      ? 'border-blue-200 bg-blue-50/20 focus-within:border-[#082F64]'
      : 'border-slate-300 bg-white focus-within:border-[#082F64]';

  return (
    <div ref={containerRef} className="relative">
      <div
        className={`flex items-center rounded-xl border transition-colors ${borderClass}`}
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          onFocus={() => {
            setAbierto(true);
            setFiltrarPorTexto(false);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setAbierto(true);
            setFiltrarPorTexto(true);
            setModoNuevo(false);
          }}
          onBlur={() => {
            if (!value.trim()) return;
            const exacto = options.find(
              (o) => normalizarBusqueda(o.nombre) === normalizarBusqueda(value)
            );
            const formateado = exacto ? exacto.nombre : formatearNombreDocenteTitleCase(value);
            if (formateado && formateado !== value) {
              onChange(formateado);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setAbierto(false);
              setFiltrarPorTexto(false);
              setModoNuevo(false);
            } else if (e.key === 'ArrowDown' && !abierto) {
              setAbierto(true);
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full px-2.5 py-2 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden min-w-0"
        />

        {value && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              onChange('');
              setFiltrarPorTexto(false);
              setModoNuevo(false);
              setAbierto(true);
              inputRef.current?.focus();
            }}
            aria-label="Limpiar"
            className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            setAbierto((prev) => {
              const next = !prev;
              if (next) {
                setFiltrarPorTexto(false);
                setModoNuevo(false);
              }
              return next;
            });
          }}
          aria-label="Desplegar lista"
          className="px-2 py-2 text-slate-500 hover:text-[#082F64] cursor-pointer shrink-0 border-l border-slate-200/80"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${abierto ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {abierto && (
        <div className="absolute left-0 right-0 mt-1 z-50 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
          {modoNuevo && onAgregarNuevo ? (
            <div className="p-2.5 bg-blue-50/70 space-y-2 text-xs">
              <div className="font-extrabold text-[#082F64] flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5" />
                <span>Agregar nuevo ingeniero a la lista</span>
              </div>
              <input
                type="text"
                value={nuevoNombre}
                onChange={(e) => setNuevoNombre(e.target.value)}
                placeholder="Ej. Ing. Juan Pérez López"
                autoFocus
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs font-semibold focus:outline-hidden focus:border-[#082F64]"
              />
              <input
                type="email"
                value={nuevoCorreo}
                onChange={(e) => setNuevoCorreo(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleGuardarNuevo();
                  }
                }}
                placeholder="correo@unitru.edu.pe (opcional)"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 font-mono text-[11px] focus:outline-hidden focus:border-[#082F64]"
              />
              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setModoNuevo(false)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                >
                  Volver
                </button>
                <button
                  type="button"
                  disabled={guardandoNuevo || !nuevoNombre.trim()}
                  onClick={handleGuardarNuevo}
                  className="px-3 py-1 rounded-lg bg-[#082F64] hover:bg-[#0C4D96] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                >
                  {guardandoNuevo ? 'Guardando...' : 'Guardar y usar'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                {opcionesFiltradas.length === 0 ? (
                  <div className="px-3 py-2.5 text-[11px] text-slate-500">
                    No figura en la lista actual.
                  </div>
                ) : (
                  opcionesFiltradas.map((opt) => {
                    const optNorm = normalizarBusqueda(opt.nombre);
                    const seleccionado = optNorm === valorNorm;
                    const yaEnOtroCargo = !seleccionado && excluidosNorm.has(optNorm);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          onChange(opt.nombre);
                          setAbierto(false);
                          setFiltrarPorTexto(false);
                        }}
                        className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                          seleccionado
                            ? 'bg-blue-50 text-[#082F64]'
                            : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold truncate flex items-center gap-1.5">
                            <span className="truncate">{opt.nombre}</span>
                            {yaEnOtroCargo && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[9px] font-semibold shrink-0">
                                Asignado
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-[10px] font-mono truncate ${
                              opt.correo ? 'text-emerald-700' : 'text-amber-600'
                            }`}
                          >
                            {opt.correo || 'Sin correo registrado'}
                          </div>
                        </div>
                        {seleccionado && (
                          <Check className="w-3.5 h-3.5 text-[#082F64] shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {onAgregarNuevo && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    abrirFormularioNuevo();
                  }}
                  className="w-full px-3 py-2 bg-blue-50/80 hover:bg-blue-100 text-[#082F64] border-t border-blue-200/80 text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {value.trim() && opcionesFiltradas.length === 0
                      ? `Agregar «${value.trim()}» a la lista`
                      : 'Agregar nuevo ingeniero a la lista'}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
