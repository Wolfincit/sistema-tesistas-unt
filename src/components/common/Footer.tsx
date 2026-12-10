import React, { useEffect, useState } from 'react';
import {
  Building2,
  MapPin,
  GraduationCap,
  ExternalLink,
  BookOpen,
  Sparkles,
  X,
  Cpu,
  MessageSquareQuote,
  ShieldCheck
} from 'lucide-react';

const PROMPTS_CLAVE_IA = [
  {
    modulo: '1. Repositorio Académico en Vivo',
    prompt:
      'Diseñar un repositorio web para Ingeniería Industrial UNT conectado al protocolo oficial OAI-PMH (tesis 2025–2026) y universidades top del Perú, con búsqueda por línea, asesor, año, verificador de originalidad y citas APA 7.'
  },
  {
    modulo: '2. Panel de Secretaría, Agenda y Flyers HD',
    prompt:
      'Implementar la gestión de tesistas con celular +51, agenda de sustentaciones de jueves con control de cupos y reloj analógico interactivo, y generación automática de flyers HD (Invitación, Reprogramación, Suficiencia y Agradecimiento).'
  },
  {
    modulo: '3. Comunicación Multicanal (OAuth y API)',
    prompt:
      'Integrar envío directo desde el Gmail institucional (@unitru.edu.pe) vía OAuth 2.0 con directorio de 26 docentes, publicación directa en Facebook (Meta Graph API), avisos para WhatsApp y base de datos en la nube (Turso).'
  },
  {
    modulo: '4. Control de Errores y Manual Operativo',
    prompt:
      'Incorporar autoguardado de borradores, Deshacer (Ctrl+Z), sincronización automática anti-duplicados al editar registros y un manual paso a paso ilustrado en PDF y HTML.'
  }
];

export const Footer: React.FC = () => {
  const [modalIaAbierto, setModalIaAbierto] = useState(false);

  useEffect(() => {
    if (!modalIaAbierto) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalIaAbierto(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalIaAbierto]);

  return (
    <>
      <footer className="mt-auto bg-white border-t border-[#DBE4EF] text-slate-600 text-xs select-none">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {/* Fila Principal de Información Institucional */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center pb-6 border-b border-slate-100">
            {/* Escuela de Ingeniería Industrial */}
            <div className="md:col-span-5 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#082F64] flex items-center justify-center shrink-0 border border-blue-100">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <div className="font-bold text-slate-900 text-xs">
                  Escuela de Ingeniería Industrial
                </div>
                <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                  Gestión académica orientada a la mejora continua, la eficiencia de procesos y la formación profesional de calidad.
                </p>
              </div>
            </div>

            {/* Ubicación Física */}
            <div className="md:col-span-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#082F64] flex items-center justify-center shrink-0 border border-blue-100">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <div className="font-semibold text-slate-800 text-xs">
                  Ciudad Universitaria
                </div>
                <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                  Av. Juan Pablo II s/n, Trujillo, La Libertad, Perú.
                </p>
              </div>
            </div>

            {/* Facultad e Institución */}
            <div className="md:col-span-3 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#082F64] flex items-center justify-center shrink-0 border border-blue-100">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <div className="font-semibold text-slate-800 text-xs">
                  Universidad Nacional de Trujillo
                </div>
                <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                  Facultad de Ingeniería
                </p>
              </div>
            </div>
          </div>

          {/* Fila Inferior de Derechos, Créditos y Declaración de IA */}
          <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400">
            <div>
              © 2026 Universidad Nacional de Trujillo – Escuela de Ingeniería Industrial. Todos los derechos reservados.
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-slate-500">
              <div className="flex items-center gap-1.5 hover:text-[#082F64] transition-colors">
                <span>Metadatos y Registro Oficial:</span>
                <a
                  href="https://repositorio.unitru.edu.pe/home"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[#1765B5] hover:underline flex items-center gap-1"
                >
                  repositorio.unitru.edu.pe
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <span className="text-slate-300 hidden sm:inline">·</span>

              <a
                href="/docs/manual-secretaria/index.html"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#1765B5] hover:text-[#082F64] hover:underline transition-colors"
              >
                <BookOpen className="w-3 h-3" />
                <span>Manual de uso</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>

              <button
                type="button"
                onClick={() => setModalIaAbierto(true)}
                title="Declaración de uso de IA"
                aria-label="Declaración de uso de IA"
                className="inline-flex items-center justify-center p-1 rounded-md text-slate-300 hover:text-amber-500 hover:bg-slate-100 cursor-pointer transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Fila Discreta de Soporte Técnico */}
          <div className="mt-3 pt-2.5 border-t border-slate-100/90 flex flex-wrap items-center justify-center sm:justify-between gap-x-4 gap-y-1 text-[10.5px] text-slate-400">
            <span className="font-semibold text-slate-500">Soporte técnico y mejoras:</span>
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <a
                href="https://wa.me/51916205353?text=Hola%20Carlos%2C%20te%20escribo%20por%20soporte%20del%20Sistema%20de%20Tesistas%20UNT."
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#082F64] transition-colors"
              >
                1.º Carlos Daniel Chávez Asunción (<span className="font-medium">+51 916 205 353</span>)
              </a>
              <span className="text-slate-300 hidden sm:inline">·</span>
              <a
                href="https://wa.me/51944947765?text=Hola%20Juan%20Pablo%2C%20te%20escribo%20por%20soporte%20del%20Sistema%20de%20Tesistas%20UNT."
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#082F64] transition-colors"
              >
                2.º Juan Pablo Miranda Varas (<span className="font-medium">+51 944 947 765</span>)
              </a>
              <span className="text-slate-300 hidden sm:inline">·</span>
              <a
                href="https://wa.me/51956630791?text=Hola%20Gian%2C%20te%20escribo%20por%20soporte%20del%20Sistema%20de%20Tesistas%20UNT."
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#082F64] transition-colors"
              >
                3.º Gian Casas Asto (<span className="font-medium">+51 956 630 791</span>)
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Modal Conciso de Declaración de Uso de Inteligencia Artificial */}
      {modalIaAbierto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setModalIaAbierto(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="titulo-declaracion-ia"
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden text-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera */}
            <div className="bg-gradient-to-r from-[#082F64] to-[#0C4D96] px-5 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-amber-300" />
                </div>
                <div>
                  <h3 id="titulo-declaracion-ia" className="text-sm font-black tracking-tight">
                    Declaración de Uso de Inteligencia Artificial
                  </h3>
                  <p className="text-[11px] text-blue-100">
                    Transparencia académica · Grupo 2 — Curso de Logística (EP Ingeniería Industrial UNT)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalIaAbierto(false)}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
                aria-label="Cerrar declaración de IA"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Contenido */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs leading-relaxed">
              <p className="text-slate-600">
                En el desarrollo de esta plataforma web se emplearon herramientas de inteligencia artificial como{' '}
                <strong className="text-slate-900">apoyo técnico de programación, integración y documentación</strong>.
                El levantamiento de requerimientos con Secretaría, la lógica del proceso logístico, las pruebas en
                producción y la validación final fueron dirigidos y revisados íntegramente por los autores del proyecto.
              </p>

              {/* Herramienta y Modelo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#082F64]">
                    <Cpu className="w-3.5 h-3.5 text-[#1765B5]" />
                    <span>Herramienta IA utilizada</span>
                  </div>
                  <div className="font-bold text-slate-900">Google Antigravity</div>
                  <p className="text-[11px] text-slate-500">
                    Asistente agéntico de ingeniería de software (React, TypeScript, Node.js, Canvas HTML5 y APIs).
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#082F64]">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>Modelo utilizado</span>
                  </div>
                  <div className="font-bold text-slate-900">Gemini (Google DeepMind)</div>
                  <p className="text-[11px] text-slate-500">
                    Modelo generativo principal para código, validaciones técnicas y limpieza de plantillas gráficas.
                  </p>
                </div>
              </div>

              {/* Prompts clave */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#082F64]">
                  <MessageSquareQuote className="w-3.5 h-3.5 text-[#1765B5]" />
                  <span>Prompts principales empleados en la creación del sistema</span>
                </div>
                <div className="space-y-2">
                  {PROMPTS_CLAVE_IA.map((item) => (
                    <div
                      key={item.modulo}
                      className="p-2.5 rounded-xl border border-slate-200 bg-white space-y-0.5"
                    >
                      <div className="font-bold text-slate-900 text-[11.5px]">{item.modulo}</div>
                      <p className="text-[11px] text-slate-600 italic">“{item.prompt}”</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Responsabilidad */}
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 flex items-start gap-2.5 text-[11px] text-[#082F64]">
                <ShieldCheck className="w-4 h-4 text-[#0C4D96] shrink-0 mt-0.5" />
                <div>
                  <strong>Responsabilidad académica:</strong> Toda la arquitectura funcional, los datos reales del
                  repositorio, las integraciones institucionales y la verificación operativa en Secretaría fueron
                  supervisados y aprobados por los integrantes del <strong>Grupo 2 (EP Ingeniería Industrial – UNT)</strong>.
                </div>
              </div>
            </div>

            {/* Pie del modal */}
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setModalIaAbierto(false)}
                className="px-4 py-1.5 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
