import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, X, Check, UserPlus } from 'lucide-react';
import { IngenieroJuradoItem } from '../../data/mockLogisticaSecretaria';
import { formatearNombreDocenteTitleCase } from '../../utils/textFormatters';
import { EmailDomainInput } from './EmailDomainInput';

interface IngenieroComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: IngenieroJuradoItem[];
  placeholder?: string;
  accent?: 'default' | 'blue';
  excludeNames?: string[];
  onAgregarNuevo?: (nuevo: {
    nombre: string;
    correo: string;
    telefono?: string;
  }) => Promise<void> | void;
}

const normalizarBusqueda = (texto: string): string =>
  String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const normalizarCelularLocal = (raw: string): string => {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('51') && digits.length > 9) {
    digits = digits.slice(2);
  }
  return digits.slice(0, 9);
};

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
  const [modalNuevoAbierto, setModalNuevoAbierto] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoCorreo, setNuevoCorreo] = useState('');
  const [nuevoTelefono, setNuevoTelefono] = useState('');
  const [guardandoNuevo, setGuardandoNuevo] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAbierto(false);
        setFiltrarPorTexto(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    if (!modalNuevoAbierto) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalNuevoAbierto(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalNuevoAbierto]);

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

  const abrirModalNuevo = () => {
    setNuevoNombre(formatearNombreDocenteTitleCase(value));
    setNuevoCorreo('');
    setNuevoTelefono('');
    setAbierto(false);
    setFiltrarPorTexto(false);
    setModalNuevoAbierto(true);
  };

  const tieneAlgunDatoNuevo = Boolean(
    nuevoNombre.trim() || nuevoCorreo.trim() || nuevoTelefono.trim()
  );

  const handleGuardarNuevo = async () => {
    if (!tieneAlgunDatoNuevo || !onAgregarNuevo) return;
    const correoLimpio = nuevoCorreo.trim().toLowerCase();
    const telLimpio = normalizarCelularLocal(nuevoTelefono);
    const nombreBase =
      nuevoNombre.trim() ||
      (correoLimpio.includes('@') ? correoLimpio.split('@')[0] : telLimpio ? `Ing. +51 ${telLimpio}` : '');
    const nombreLimpio = formatearNombreDocenteTitleCase(nombreBase);
    if (!nombreLimpio) return;

    setGuardandoNuevo(true);
    try {
      await onAgregarNuevo({
        nombre: nombreLimpio,
        correo: correoLimpio,
        telefono: telLimpio || undefined
      });
      onChange(nombreLimpio);
      setModalNuevoAbierto(false);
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
      <div className={`flex items-center rounded-xl border transition-colors ${borderClass}`}>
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
              if (next) setFiltrarPorTexto(false);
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
                        {opt.telefono ? ` · +51 ${opt.telefono}` : ''}
                      </div>
                    </div>
                    {seleccionado && <Check className="w-3.5 h-3.5 text-[#082F64] shrink-0" />}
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
                abrirModalNuevo();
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
        </div>
      )}

      {/* Cuadro emergente independiente para agregar un nuevo ingeniero sin perder el avance */}
      {modalNuevoAbierto &&
        onAgregarNuevo &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in"
            onClick={() => setModalNuevoAbierto(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 bg-[#082F64] text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-amber-300" />
                  <h3 className="text-sm font-bold">Agregar nuevo ingeniero</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setModalNuevoAbierto(false)}
                  aria-label="Cerrar"
                  className="p-1 text-white/80 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3.5 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Nombres del ingeniero{' '}
                    <span className="text-[10px] font-normal text-slate-400">(opcional)</span>:
                  </label>
                  <input
                    type="text"
                    value={nuevoNombre}
                    onChange={(e) => setNuevoNombre(e.target.value)}
                    onBlur={(e) => setNuevoNombre(formatearNombreDocenteTitleCase(e.target.value))}
                    placeholder="Ej. Ms. Juan Pérez López"
                    autoFocus
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 font-semibold focus:outline-hidden focus:border-[#082F64]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Correo electrónico{' '}
                    <span className="text-[10px] font-normal text-slate-400">(opcional)</span>:
                  </label>
                  <EmailDomainInput
                    value={nuevoCorreo}
                    onChange={setNuevoCorreo}
                    placeholder="usuario"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Celular (+51){' '}
                    <span className="text-[10px] font-normal text-slate-400">(opcional)</span>:
                  </label>
                  <div className="flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden focus-within:border-[#082F64]">
                    <span className="px-2.5 py-2 bg-slate-100 border-r border-slate-200 font-mono font-bold text-slate-600 shrink-0">
                      +51
                    </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={9}
                      value={nuevoTelefono}
                      onChange={(e) => setNuevoTelefono(normalizarCelularLocal(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleGuardarNuevo();
                        }
                      }}
                      placeholder="948123456"
                      className="w-full p-2 bg-transparent font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:outline-hidden min-w-0"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setModalNuevoAbierto(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={guardandoNuevo || !tieneAlgunDatoNuevo}
                    onClick={handleGuardarNuevo}
                    className="px-4 py-2 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] disabled:opacity-50 text-white font-bold cursor-pointer"
                  >
                    {guardandoNuevo ? 'Guardando...' : 'Guardar y usar'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
