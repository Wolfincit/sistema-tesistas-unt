import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  EstacionLogisticaId,
  ResultadoSustentacionId,
  ModalidadTrabajoId,
  SeguimientoTesisItem,
  IngenieroJuradoItem,
  SustentacionJuevesItem,
  DespachoChatAnuncioItem,
  ConfigColacion
} from '../data/mockLogisticaSecretaria';
import {
  logisticaSecretariaService,
  EmailConfigStatus,
  purgarHistorialDespachos
} from '../services/logisticaSecretariaService';
import { pushClientService, PushStatsInfo } from '../services/pushClientService';
import {
  generarFlyerOficialPng,
  FlyerSustentacionInput,
  TipoFlyerInvitacion,
  GeneroBachiller
} from '../utils/flyerGenerator';
import {
  generarCorreoJuradosOficial,
  generarCorreoTesistasOficial,
  generarWhatsappDocentesOficial,
  PlantillaMensajeInput
} from '../utils/officialMessageTemplates';
import {
  formatearMayusculas,
  formatearNombreDocenteTitleCase
} from '../utils/textFormatters';
import { detectarGeneroPorNombre } from '../utils/genderDetector';
import { SecretariaHoyTab } from '../components/secretaria/SecretariaHoyTab';
import { IngenieroCombobox } from '../components/secretaria/IngenieroCombobox';
import { HorarioVisualPicker } from '../components/secretaria/HorarioVisualPicker';
import { EmailDomainInput } from '../components/secretaria/EmailDomainInput';
import {
  obtenerPartesFechaPeru,
  obtenerHoyPeruIso,
  obtenerProximoJuevesPeruIso,
  obtenerFechaHoraPeruLabel,
  normalizarClaveHorario,
  esCorreoValidoEstricto
} from '../utils/peruDateUtils';
import { InstruccionesSustentacionPage } from './InstruccionesSustentacionPage';
import { PreguntasFrecuentesPage } from './PreguntasFrecuentesPage';
import { useApp } from '../context/AppContext';
import {
  ClipboardList,
  Send,
  Calendar,
  Check,
  CheckCircle2,
  Plus,
  Trash2,
  Edit3,
  Mail,
  Image as ImageIcon,
  Users,
  UserCheck,
  Search,
  ChevronLeft,
  ChevronRight,
  Settings,
  X,
  AlertTriangle,
  Sparkles,
  Download,
  MessageCircle,
  BellRing,
  Undo2,
  Paperclip,
  FileText,
  ExternalLink,
  Upload,
  Award,
  Globe,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Phone,
  MoreVertical
} from 'lucide-react';

const DOC_COLACION_FIJO_URL = '/docs/Procedimiento_Colacion_Ordinaria_Titulo_UNT.pdf';
const DOC_COLACION_FIJO_NOMBRE = 'Procedimiento_Colacion_Ordinaria_Titulo_UNT.pdf';
const BORRADOR_TESISTA_KEY = 'unt_borrador_tesista_modal_v1';
const TAB_ACTIVA_KEY = 'unt_secretaria_tab_activa_v1';

const normalizarCelularPeru = (raw: string): string => {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('51') && digits.length > 9) {
    digits = digits.slice(2);
  }
  return digits.slice(0, 9);
};

const formatearCelularPeru = (raw?: string): string => {
  const d = normalizarCelularPeru(raw || '');
  if (!d) return '';
  if (d.length === 9) return `+51 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  return `+51 ${d}`;
};

interface BorradorTesistaModal {
  abierto: boolean;
  editId?: string;
  nombre: string;
  genero?: GeneroBachiller;
  telefono: string;
  correo: string;
  enPareja: boolean;
  nombre2: string;
  genero2?: GeneroBachiller;
  telefono2: string;
  correo2: string;
  titulo: string;
  asesor: string;
  presidente: string;
  secretario: string;
  vocal: string;
  modalidad: ModalidadTrabajoId;
  notas: string;
}

const leerBorradorTesista = (): BorradorTesistaModal | null => {
  try {
    const raw = localStorage.getItem(BORRADOR_TESISTA_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as BorradorTesistaModal;
  } catch {
    return null;
  }
};

const borradorTieneContenido = (b: Partial<BorradorTesistaModal> | null | undefined): boolean => {
  if (!b) return false;
  return Boolean(
    b.nombre?.trim() ||
      b.telefono?.trim() ||
      b.correo?.trim() ||
      b.nombre2?.trim() ||
      b.telefono2?.trim() ||
      b.correo2?.trim() ||
      b.titulo?.trim() ||
      b.asesor?.trim() ||
      b.presidente?.trim() ||
      b.secretario?.trim() ||
      b.vocal?.trim() ||
      b.notas?.trim()
  );
};

const sanitizeText = (val: string): string =>
  val.replace(/<[^>]*>?/gm, '').replace(/[<>]/g, '');

const normalizarClaveNombre = (val?: string): string =>
  String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const normalizarNombreDocente = (val: string): string =>
  String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(dr|dra|ms|mg|msc|ing|lic)\.?\s*/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const coincideDocente = (nombreIng: string, nombreBuscado: string): boolean => {
  const a = normalizarNombreDocente(nombreIng);
  const b = normalizarNombreDocente(nombreBuscado);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const tokensA = a.split(' ').filter((t) => t.length >= 3);
  const tokensB = b.split(' ').filter((t) => t.length >= 3);
  if (tokensA.length < 2 || tokensB.length < 2) return false;
  const [corto, largo] = tokensA.length <= tokensB.length ? [tokensA, new Set(tokensB)] : [tokensB, new Set(tokensA)];
  const hits = corto.filter((t) => largo.has(t)).length;
  return hits >= Math.min(2, corto.length) && hits >= corto.length - 1;
};

const nombreCortoTesista = (nombre: string): string => {
  const partes = String(nombre || '').trim().split(/\s+/).filter(Boolean);
  if (partes.length <= 2) return partes.join(' ');
  return `${partes[0]} ${partes[1]}`;
};

const CONTROL_ENVIOS_LOCAL_KEY = 'unt_control_envios_local_v1';
const CONTROL_ENVIOS_MAX_ITEMS = 30;

interface ControlEnvioTesistaItem {
  id: string;
  tesistaNombre: string;
  tesista2Nombre?: string;
  ultimaActualizacion: string;
  updatedAtMs: number;
  juradosEnviado: boolean;
  juradosFecha?: string;
  juradosLista: string[];
  tesistaEnviado: boolean;
  tesistaFecha?: string;
  tesistaCorreos: string[];
  facebookPublicado: boolean;
  facebookFecha?: string;
  facebookUrl?: string;
  facebookTipo?: 'invitacion' | 'agradecimiento';
}

const leerControlEnviosLocal = (): ControlEnvioTesistaItem[] => {
  try {
    const raw = localStorage.getItem(CONTROL_ENVIOS_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const limiteMs = 30 * 24 * 60 * 60 * 1000;
    const ahora = Date.now();
    return parsed
      .filter((it: any) => it && typeof it.tesistaNombre === 'string' && (!it.updatedAtMs || ahora - it.updatedAtMs <= limiteMs))
      .slice(0, CONTROL_ENVIOS_MAX_ITEMS);
  } catch {
    return [];
  }
};

const guardarControlEnviosLocal = (items: ControlEnvioTesistaItem[]) => {
  try {
    localStorage.setItem(
      CONTROL_ENVIOS_LOCAL_KEY,
      JSON.stringify(items.slice(0, CONTROL_ENVIOS_MAX_ITEMS))
    );
  } catch {}
};

export const SecretariaLogisticsPage: React.FC = () => {
  const { usuario, agregarToast, cargando } = useApp();
  const [tab, setTab] = useState<'hoy' | 'seguimiento' | 'instrucciones' | 'despacho' | 'calendario'>(() => {
    try {
      const borrador = leerBorradorTesista();
      if (borrador?.abierto && borradorTieneContenido(borrador)) return 'seguimiento';
      const saved = localStorage.getItem(TAB_ACTIVA_KEY);
      if (saved === 'hoy' || saved === 'seguimiento' || saved === 'instrucciones' || saved === 'despacho' || saved === 'calendario') {
        return saved;
      }
    } catch {}
    return 'hoy';
  });

  useEffect(() => {
    try {
      localStorage.setItem(TAB_ACTIVA_KEY, tab);
    } catch {}
  }, [tab]);

  // Estados sincronizados en todo el sistema
  const [seguimientos, setSeguimientos] = useState<SeguimientoTesisItem[]>(() =>
    logisticaSecretariaService.getSeguimientos()
  );
  const [configColacion, setConfigColacion] = useState<ConfigColacion>(() =>
    logisticaSecretariaService.getConfigColacion()
  );
  const [pushStats, setPushStats] = useState<PushStatsInfo>({
    totalDispositivos: 0,
    tesistasSuscritos: 0,
    matriculasActivas: [],
    secretariaSuscrita: false
  });

  useEffect(() => {
    pushClientService.getStats().then(setPushStats).catch(() => { });
    logisticaSecretariaService
      .getFacebookStatus()
      .then((st) => {
        setFbStatus(st);
        if (st.pageId) setCfgFbPageId(st.pageId);
      })
      .catch(() => { });
  }, []);
  const [directorioJurado, setDirectorioJurado] = useState<IngenieroJuradoItem[]>(() =>
    logisticaSecretariaService.getDirectorioJurado()
  );
  const docentesJuradoOpciones = useMemo(
    () => directorioJurado.filter((ing) => ing.categoria !== 'Copia Martes'),
    [directorioJurado]
  );
  const [sustentaciones, setSustentaciones] = useState<SustentacionJuevesItem[]>(() =>
    logisticaSecretariaService.getSustentacionesJueves()
  );
  const [historialChat, setHistorialChat] = useState<DespachoChatAnuncioItem[]>(() =>
    logisticaSecretariaService.getHistorialDespachos()
  );
  const [controlEnvios, setControlEnvios] = useState<ControlEnvioTesistaItem[]>(() =>
    leerControlEnviosLocal()
  );

  const actualizarControlEnvioLocal = (params: {
    tesistaId?: string;
    tesistaNombre: string;
    tesista2Nombre?: string;
    juradosLista?: string[];
    tesistaCorreos?: string[];
    facebookUrl?: string;
    facebookTipo?: 'invitacion' | 'agradecimiento';
  }) => {
    const nombreLimpio = String(params.tesistaNombre || '').trim();
    if (!nombreLimpio) return;
    const claveId =
      params.tesistaId?.trim() || normalizarClaveNombre(nombreLimpio) || `env-${Date.now()}`;
    const ahoraLabel = obtenerFechaHoraPeruLabel();
    const ahoraMs = Date.now();
    setControlEnvios((prev) => {
      const idx = prev.findIndex(
        (it) =>
          it.id === claveId ||
          normalizarClaveNombre(it.tesistaNombre) === normalizarClaveNombre(nombreLimpio)
      );
      const base: ControlEnvioTesistaItem =
        idx >= 0
          ? prev[idx]
          : {
              id: claveId,
              tesistaNombre: nombreLimpio,
              tesista2Nombre: params.tesista2Nombre?.trim() || undefined,
              ultimaActualizacion: ahoraLabel,
              updatedAtMs: ahoraMs,
              juradosEnviado: false,
              juradosLista: [],
              tesistaEnviado: false,
              tesistaCorreos: [],
              facebookPublicado: false
            };

      const juradosNuevos = (params.juradosLista || []).filter(Boolean);
      const tesistaNuevos = (params.tesistaCorreos || []).filter(Boolean);

      const actualizado: ControlEnvioTesistaItem = {
        ...base,
        tesistaNombre: nombreLimpio,
        tesista2Nombre: params.tesista2Nombre?.trim() || base.tesista2Nombre,
        ultimaActualizacion: ahoraLabel,
        updatedAtMs: ahoraMs,
        ...(juradosNuevos.length > 0
          ? {
              juradosEnviado: true,
              juradosFecha: ahoraLabel,
              juradosLista: Array.from(new Set([...base.juradosLista, ...juradosNuevos]))
            }
          : {}),
        ...(tesistaNuevos.length > 0
          ? {
              tesistaEnviado: true,
              tesistaFecha: ahoraLabel,
              tesistaCorreos: Array.from(new Set([...base.tesistaCorreos, ...tesistaNuevos]))
            }
          : {}),
        ...(params.facebookUrl !== undefined
          ? {
              facebookPublicado: true,
              facebookFecha: ahoraLabel,
              facebookUrl: params.facebookUrl || base.facebookUrl,
              facebookTipo: params.facebookTipo || base.facebookTipo
            }
          : {})
      };

      const resto = prev.filter((_, i) => i !== idx);
      const next = [actualizado, ...resto].slice(0, CONTROL_ENVIOS_MAX_ITEMS);
      guardarControlEnviosLocal(next);
      return next;
    });
  };

  // Sincronizar con los datos frescos de la nube en cuanto AppContext termine de hidratar localStorage
  useEffect(() => {
    if (!cargando) {
      setSeguimientos(logisticaSecretariaService.getSeguimientos());
      setDirectorioJurado(logisticaSecretariaService.getDirectorioJurado());
      setSustentaciones(logisticaSecretariaService.getSustentacionesJueves());
      setHistorialChat(logisticaSecretariaService.getHistorialDespachos());
      const cfgFresca = logisticaSecretariaService.getConfigColacion();
      setConfigColacion(cfgFresca);
      if (cfgFresca.directorNombre?.trim()) {
        setDirectorFlyerNombre(cfgFresca.directorNombre.trim());
        try {
          localStorage.setItem('unt_flyer_director_nombre', cfgFresca.directorNombre.trim());
        } catch {}
      }
      if (cfgFresca.directorCargo?.trim()) {
        setDirectorFlyerCargo(cfgFresca.directorCargo.trim());
        try {
          localStorage.setItem('unt_flyer_director_cargo', cfgFresca.directorCargo.trim());
        } catch {}
      }
    }
  }, [cargando]);

  // Monitoreo de sincronización en nube (evita guardados silenciosos fallidos)
  const [cloudSyncError, setCloudSyncError] = useState<string>('');
  useEffect(() => {
    const onSyncErr = (ev: Event) => {
      const detail = (ev as CustomEvent<{ collectionName?: string; error?: string }>).detail;
      setCloudSyncError(
        detail?.error || 'No se pudo guardar en la nube. Verifica tu conexión a internet.'
      );
    };
    const onSyncOk = () => {
      setCloudSyncError('');
    };
    window.addEventListener('unt-cloud-sync-error', onSyncErr);
    window.addEventListener('unt-cloud-sync-ok', onSyncOk);
    return () => {
      window.removeEventListener('unt-cloud-sync-error', onSyncErr);
      window.removeEventListener('unt-cloud-sync-ok', onSyncOk);
    };
  }, []);

  // Correo institucional pre-vinculado de la Srta. Celia (@unitru.edu.pe)
  const [emailStatus, setEmailStatus] = useState<EmailConfigStatus>({
    configured: true,
    senderEmail: 'cchau@unitru.edu.pe',
    senderName: 'Srta. Celia — Secretaría Académica Ing. Industrial UNT',
    smtpHost: 'smtp.gmail.com'
  });
  const [modalCorreoAbierto, setModalCorreoAbierto] = useState<boolean>(false);
  const [cfgEmailInput, setCfgEmailInput] = useState<string>('cchau@unitru.edu.pe');
  const [cfgWhatsappInput, setCfgWhatsappInput] = useState<string>(() =>
    logisticaSecretariaService.getConfigColacion().whatsappSecretaria || ''
  );
  useEffect(() => {
    setCfgWhatsappInput(configColacion.whatsappSecretaria || '');
  }, [configColacion.whatsappSecretaria]);
  const [conectandoGoogleMail, setConectandoGoogleMail] = useState<boolean>(false);
  const [conectandoFb, setConectandoFb] = useState<boolean>(false);

  const handleAutorizarCorreoGoogle = async () => {
    setConectandoGoogleMail(true);
    try {
      const { authUrl } = await logisticaSecretariaService.getMailOAuthUrl();
      const popup = window.open(
        authUrl,
        'unt_mail_oauth',
        'width=520,height=640,noopener=false'
      );
      if (!popup) {
        window.location.href = authUrl;
      }
    } catch (err: any) {
      agregarToast('warning', 'Falta activar acceso en servidor', err?.message || 'No se pudo iniciar la autorización.');
    } finally {
      setConectandoGoogleMail(false);
    }
  };

  const handleConectarFacebookOAuth = async () => {
    setConectandoFb(true);
    try {
      const { authUrl } = await logisticaSecretariaService.getFacebookOAuthUrl();
      const popup = window.open(
        authUrl,
        'unt_fb_oauth',
        'width=560,height=680,noopener=false'
      );
      if (!popup) {
        window.location.href = authUrl;
      }
    } catch (err: any) {
      agregarToast('warning', 'Falta activar Facebook en servidor', err?.message || 'No se pudo abrir la conexión con Facebook.');
    } finally {
      setConectandoFb(false);
    }
  };

  useEffect(() => {
    const onMsg = async (ev: MessageEvent) => {
      if (ev.data?.type === 'UNT_MAIL_CONNECTED' || ev.data?.type === 'UNT_DRIVE_CONNECTED') {
        const st = await logisticaSecretariaService.getEmailStatus();
        setEmailStatus(st);
        setCfgEmailInput(st.senderEmail);
        setModalCorreoAbierto(false);
        agregarToast(
          'success',
          'Correo autorizado para siempre',
          `Listo: ya puedes enviar directamente desde ${st.senderEmail} sin abrir Gmail.`
        );
      } else if (ev.data?.type === 'UNT_DRIVE_ERROR') {
        agregarToast('error', 'No se pudo autorizar', ev.data?.error || 'Google canceló o bloqueó el permiso.');
      } else if (ev.data?.type === 'UNT_FB_CONNECTED') {
        const st = await logisticaSecretariaService.getFacebookStatus();
        setFbStatus(st);
        if (st.pageId) setCfgFbPageId(st.pageId);
        agregarToast(
          'success',
          'Facebook conectado',
          `Página vinculada: ${st.pageName || ev.data?.pageName || 'Facebook'}`
        );
      } else if (ev.data?.type === 'UNT_FB_ERROR') {
        agregarToast('error', 'No se pudo conectar Facebook', ev.data?.error || 'Facebook canceló o bloqueó el permiso.');
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);
  const [cfgNameInput, setCfgNameInput] = useState<string>('Srta. Celia — Secretaría Ing. Industrial UNT');

  useEffect(() => {
    logisticaSecretariaService.getEmailStatus().then((st) => {
      setEmailStatus(st);
      if (st.senderEmail) setCfgEmailInput(st.senderEmail);
      if (st.senderName) setCfgNameInput(st.senderName);
    });
  }, []);

  // =========================================================
  // AVISO TEMPORAL DE DESHACER (SOLO AL ELIMINAR · 8 SEGUNDOS)
  // =========================================================
  interface UndoSnapshot {
    label: string;
    esEliminacion?: boolean;
    seguimientos?: SeguimientoTesisItem[];
    directorioJurado?: IngenieroJuradoItem[];
    sustentaciones?: SustentacionJuevesItem[];
    historialChat?: DespachoChatAnuncioItem[];
    asuntoChat?: string;
    mensajeChat?: string;
    flyerPreview?: string;
    flyerNombre?: string;
    tesistasChecks?: string[];
    juradoChecks?: string[];
  }

  const [undoTemporal, setUndoTemporal] = useState<UndoSnapshot | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const registrarPuntoRetroceso = (snap: UndoSnapshot) => {
    if (!snap.esEliminacion) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoTemporal(snap);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoTemporal(null);
      undoTimerRef.current = null;
    }, 8000);
  };

  const handleDeshacer = async () => {
    if (!undoTemporal) return;
    const ultimo = undoTemporal;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoTemporal(null);

    if (ultimo.seguimientos) {
      setSeguimientos(ultimo.seguimientos);
      await logisticaSecretariaService.saveSeguimientos(ultimo.seguimientos);
    }
    if (ultimo.directorioJurado) {
      setDirectorioJurado(ultimo.directorioJurado);
      await logisticaSecretariaService.saveDirectorioJurado(ultimo.directorioJurado);
    }
    if (ultimo.sustentaciones) {
      setSustentaciones(ultimo.sustentaciones);
      await logisticaSecretariaService.saveSustentacionesJueves(ultimo.sustentaciones);
    }
    if (ultimo.historialChat) {
      setHistorialChat(ultimo.historialChat);
      await logisticaSecretariaService.saveHistorialDespachos(ultimo.historialChat);
    }
    if (typeof ultimo.asuntoChat === 'string') setAsuntoChat(ultimo.asuntoChat);
    if (typeof ultimo.mensajeChat === 'string') setMensajeChat(ultimo.mensajeChat);
    if (typeof ultimo.flyerPreview === 'string') setFlyerPreview(ultimo.flyerPreview);
    if (typeof ultimo.flyerNombre === 'string') setFlyerNombre(ultimo.flyerNombre);
    if (ultimo.tesistasChecks) setTesistasChecks(ultimo.tesistasChecks);
    if (ultimo.juradoChecks) setJuradoChecks(ultimo.juradoChecks);

    agregarToast('info', 'Eliminación deshecha', `Se restauró: ${ultimo.label}.`);
  };

  // =========================================================
  // ELIMINACIÓN SINCRONIZADA CON ADVERTENCIA CORTA
  // =========================================================
  const [confirmarEliminar, setConfirmarEliminar] = useState<{
    tipo: 'tesista' | 'jurado';
    id: string;
    nombre: string;
    correo: string;
  } | null>(null);

  const ejecutarEliminacionSincronizada = async () => {
    if (!confirmarEliminar) return;
    if (confirmarEliminar.tipo === 'tesista') {
      registrarPuntoRetroceso({
        esEliminacion: true,
        label: `Eliminar a ${confirmarEliminar.nombre}`,
        seguimientos: [...seguimientos],
        sustentaciones: [...sustentaciones],
        tesistasChecks: [...tesistasChecks]
      });
      const nuevosSeg = seguimientos.filter((s) => s.id !== confirmarEliminar.id);
      setSeguimientos(nuevosSeg);
      await logisticaSecretariaService.saveSeguimientos(nuevosSeg);

      const nuevasSust = sustentaciones.filter(
        (s) =>
          s.tesistaId !== confirmarEliminar.id &&
          (!confirmarEliminar.correo ||
            s.tesistaCorreo.toLowerCase() !== confirmarEliminar.correo.toLowerCase())
      );
      setSustentaciones(nuevasSust);
      await logisticaSecretariaService.saveSustentacionesJueves(nuevasSust);

      setTesistasChecks((prev) =>
        prev.filter((c) => c !== confirmarEliminar.correo.toLowerCase())
      );
      agregarToast('info', 'Tesista eliminado', `Se quitó a ${confirmarEliminar.nombre}.`);
    } else {
      registrarPuntoRetroceso({
        esEliminacion: true,
        label: `Eliminar docente ${confirmarEliminar.nombre}`,
        directorioJurado: [...directorioJurado],
        juradoChecks: [...juradoChecks]
      });
      const nuevosJur = directorioJurado.filter((j) => j.id !== confirmarEliminar.id);
      setDirectorioJurado(nuevosJur);
      await logisticaSecretariaService.saveDirectorioJurado(nuevosJur);
      setJuradoChecks((prev) =>
        prev.filter((c) => c !== confirmarEliminar.correo.toLowerCase())
      );
      agregarToast('info', 'Docente eliminado', `Se quitó a ${confirmarEliminar.nombre}.`);
    }
    setConfirmarEliminar(null);
  };

  // =========================================================
  // 1. MATRIZ DE TRABAJO INTERACTIVA (ZERO-LEARNING CURVE)
  // =========================================================
  const [busquedaSeg, setBusquedaSeg] = useState<string>('');
  const [filtroResultado, setFiltroResultado] = useState<'todos' | ResultadoSustentacionId>('todos');
  const [subTabTesistas, setSubTabTesistas] = useState<'padron' | 'docentes'>('padron');
  const [busquedaDocentesDir, setBusquedaDocentesDir] = useState<string>('');
  const [editIngTelefono, setEditIngTelefono] = useState<string>('');
  const [subTabGuias, setSubTabGuias] = useState<'pasos' | 'faqs'>('pasos');
  const [guardadoRecienteId, setGuardadoRecienteId] = useState<string>('');
  const borradorInicial = useMemo(() => leerBorradorTesista(), []);
  const [modalSeguimientoAbierto, setModalSeguimientoAbierto] = useState<boolean>(() =>
    Boolean(borradorInicial?.abierto && borradorTieneContenido(borradorInicial))
  );
  const [editandoSeg, setEditandoSeg] = useState<SeguimientoTesisItem | null>(() => {
    if (borradorInicial?.abierto && borradorInicial.editId) {
      return (
        logisticaSecretariaService
          .getSeguimientos()
          .find((s) => s.id === borradorInicial.editId) || null
      );
    }
    return null;
  });

  const [formNombre, setFormNombre] = useState<string>(() => borradorInicial?.nombre || '');
  const [formGenero, setFormGenero] = useState<GeneroBachiller>(() =>
    borradorInicial?.genero || detectarGeneroPorNombre(borradorInicial?.nombre || '')
  );
  const [formTelefono, setFormTelefono] = useState<string>(() => borradorInicial?.telefono || '');
  const [formCorreo, setFormCorreo] = useState<string>(() => borradorInicial?.correo || '');
  const [formEnPareja, setFormEnPareja] = useState<boolean>(() => Boolean(borradorInicial?.enPareja));
  const [formNombre2, setFormNombre2] = useState<string>(() => borradorInicial?.nombre2 || '');
  const [formGenero2, setFormGenero2] = useState<GeneroBachiller>(() =>
    borradorInicial?.genero2 || detectarGeneroPorNombre(borradorInicial?.nombre2 || '')
  );
  const formGeneroManualRef = useRef<boolean>(Boolean(borradorInicial?.genero));
  const formGenero2ManualRef = useRef<boolean>(Boolean(borradorInicial?.genero2));
  const [formTelefono2, setFormTelefono2] = useState<string>(() => borradorInicial?.telefono2 || '');
  const [formCorreo2, setFormCorreo2] = useState<string>(() => borradorInicial?.correo2 || '');
  const [formTitulo, setFormTitulo] = useState<string>(() => borradorInicial?.titulo || '');
  const [formAsesor, setFormAsesor] = useState<string>(() => borradorInicial?.asesor || '');
  const [formPresidente, setFormPresidente] = useState<string>(() => borradorInicial?.presidente || '');
  const [formSecretario, setFormSecretario] = useState<string>(() => borradorInicial?.secretario || '');
  const [formVocal, setFormVocal] = useState<string>(() => borradorInicial?.vocal || '');
  const [formModalidad, setFormModalidad] = useState<ModalidadTrabajoId>(
    () => borradorInicial?.modalidad || 'tesis'
  );
  const [formNotas, setFormNotas] = useState<string>(() => borradorInicial?.notas || '');
  const [hayBorradorGuardado, setHayBorradorGuardado] = useState<boolean>(() =>
    Boolean(!borradorInicial?.editId && borradorTieneContenido(borradorInicial))
  );

  // Autoguardar borrador en cada tecla para nunca perder el avance si se recarga o cierra por accidente
  useEffect(() => {
    if (!modalSeguimientoAbierto) return;
    const payload: BorradorTesistaModal = {
      abierto: true,
      editId: editandoSeg?.id,
      nombre: formNombre,
      genero: formGenero,
      telefono: formTelefono,
      correo: formCorreo,
      enPareja: formEnPareja,
      nombre2: formNombre2,
      genero2: formGenero2,
      telefono2: formTelefono2,
      correo2: formCorreo2,
      titulo: formTitulo,
      asesor: formAsesor,
      presidente: formPresidente,
      secretario: formSecretario,
      vocal: formVocal,
      modalidad: formModalidad,
      notas: formNotas
    };
    const tieneDatos = borradorTieneContenido(payload);
    try {
      if (tieneDatos) {
        localStorage.setItem(BORRADOR_TESISTA_KEY, JSON.stringify(payload));
      } else {
        localStorage.removeItem(BORRADOR_TESISTA_KEY);
      }
    } catch {}
    setHayBorradorGuardado(!editandoSeg && tieneDatos);
  }, [
    modalSeguimientoAbierto,
    editandoSeg,
    formNombre,
    formGenero,
    formTelefono,
    formCorreo,
    formEnPareja,
    formNombre2,
    formGenero2,
    formTelefono2,
    formCorreo2,
    formTitulo,
    formAsesor,
    formPresidente,
    formSecretario,
    formVocal,
    formModalidad,
    formNotas
  ]);

  // Aviso del navegador si intenta recargar/cerrar pestaña con datos sin guardar
  useEffect(() => {
    if (!modalSeguimientoAbierto) return;
    const tieneDatos = borradorTieneContenido({
      nombre: formNombre,
      telefono: formTelefono,
      correo: formCorreo,
      nombre2: formNombre2,
      telefono2: formTelefono2,
      correo2: formCorreo2,
      titulo: formTitulo,
      asesor: formAsesor,
      presidente: formPresidente,
      secretario: formSecretario,
      vocal: formVocal,
      notas: formNotas
    });
    if (!tieneDatos) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [
    modalSeguimientoAbierto,
    formNombre,
    formTelefono,
    formCorreo,
    formNombre2,
    formTelefono2,
    formCorreo2,
    formTitulo,
    formAsesor,
    formPresidente,
    formSecretario,
    formVocal,
    formNotas
  ]);

  const limpiarFormularioTesista = () => {
    setFormNombre('');
    setFormGenero('masculino');
    formGeneroManualRef.current = false;
    setFormTelefono('');
    setFormCorreo('');
    setFormEnPareja(false);
    setFormNombre2('');
    setFormGenero2('masculino');
    formGenero2ManualRef.current = false;
    setFormTelefono2('');
    setFormCorreo2('');
    setFormTitulo('');
    setFormAsesor('');
    setFormPresidente('');
    setFormSecretario('');
    setFormVocal('');
    setFormModalidad('tesis');
    setFormNotas('');
    setHayBorradorGuardado(false);
    try {
      localStorage.removeItem(BORRADOR_TESISTA_KEY);
    } catch {}
  };

  const cerrarModalSeguimiento = () => {
    setModalSeguimientoAbierto(false);
    try {
      if (editandoSeg) {
        localStorage.removeItem(BORRADOR_TESISTA_KEY);
        setHayBorradorGuardado(false);
      } else {
        const actual = leerBorradorTesista();
        if (actual && borradorTieneContenido(actual)) {
          localStorage.setItem(BORRADOR_TESISTA_KEY, JSON.stringify({ ...actual, abierto: false }));
          setHayBorradorGuardado(true);
        } else {
          localStorage.removeItem(BORRADOR_TESISTA_KEY);
          setHayBorradorGuardado(false);
        }
      }
    } catch {}
  };

  const handleAgregarIngenieroDesdeSelector = async (nuevo: {
    nombre: string;
    correo: string;
    telefono?: string;
  }) => {
    const correoLimpio = sanitizeText(nuevo.correo.trim().toLowerCase());
    const telLimpio = normalizarCelularPeru(nuevo.telefono || '');
    const nombreBase =
      nuevo.nombre.trim() ||
      (correoLimpio.includes('@') ? correoLimpio.split('@')[0] : telLimpio ? `Ing. +51 ${telLimpio}` : '');
    const nombreLimpio = formatearNombreDocenteTitleCase(sanitizeText(nombreBase));
    if (!nombreLimpio) return;

    const existente = directorioJurado.find(
      (ing) =>
        coincideDocente(ing.nombre, nombreLimpio) ||
        (correoLimpio && correoLimpio.includes('@') && ing.correo.toLowerCase() === correoLimpio)
    );

    let actualizados: IngenieroJuradoItem[];
    if (existente) {
      actualizados = directorioJurado.map((ing) =>
        ing.id === existente.id
          ? {
              ...ing,
              nombre: nombreLimpio,
              correo: correoLimpio || ing.correo,
              telefono: telLimpio || ing.telefono
            }
          : ing
      );
    } else {
      const nuevoItem: IngenieroJuradoItem = {
        id: `ing-${Date.now()}`,
        nombre: nombreLimpio,
        correo: correoLimpio,
        telefono: telLimpio || undefined,
        especialidad: 'Ingeniería Industrial',
        categoria: 'Docente UNT',
        activo: true
      };
      actualizados = [nuevoItem, ...directorioJurado];
    }

    setDirectorioJurado(actualizados);
    await logisticaSecretariaService.saveDirectorioJurado(actualizados);
    const detalle = [correoLimpio, telLimpio ? `+51 ${telLimpio}` : ''].filter(Boolean).join(' · ');
    agregarToast(
      'success',
      existente ? 'Docente actualizado' : 'Ingeniero agregado a la lista',
      detalle ? `${nombreLimpio} (${detalle})` : nombreLimpio
    );
  };

  const handleGuardarEdicionDocenteGlobal = async (ing: IngenieroJuradoItem) => {
    const nombreAnterior = ing.nombre;
    const correoAnterior = (ing.correo || '').trim().toLowerCase();
    const nuevoNombre = formatearNombreDocenteTitleCase(editIngNombre) || ing.nombre;
    const nuevoCorreo = editIngCorreo.trim().toLowerCase();
    const nuevoTel = normalizarCelularPeru(editIngTelefono);

    if (nuevoCorreo && !esCorreoValidoEstricto(nuevoCorreo)) {
      agregarToast('warning', 'Correo inválido', 'Revisa el formato del correo antes de guardar.');
      return;
    }

    const actualizados = directorioJurado.map((item) =>
      item.id === ing.id
        ? {
            ...item,
            nombre: nuevoNombre,
            correo: nuevoCorreo,
            telefono: nuevoTel || undefined
          }
        : item
    );
    setDirectorioJurado(actualizados);
    await logisticaSecretariaService.saveDirectorioJurado(actualizados);
    setEditIngId('');

    // Propagar el nuevo nombre en todo el sistema (Tesistas, Agenda y Flyer activo)
    if (nuevoNombre !== nombreAnterior) {
      const reemplazarSiCoincide = (actual: string) =>
        coincideDocente(actual, nombreAnterior) ? nuevoNombre : actual;

      let segCambio = false;
      const segSync = seguimientos.map((s) => {
        const nAsesor = reemplazarSiCoincide(s.asesor);
        const nPres = reemplazarSiCoincide(s.juradoPresidente);
        const nSec = reemplazarSiCoincide(s.juradoSecretario);
        const nVoc = reemplazarSiCoincide(s.juradoVocal);
        if (
          nAsesor !== s.asesor ||
          nPres !== s.juradoPresidente ||
          nSec !== s.juradoSecretario ||
          nVoc !== s.juradoVocal
        ) {
          segCambio = true;
          return {
            ...s,
            asesor: nAsesor,
            juradoPresidente: nPres,
            juradoSecretario: nSec,
            juradoVocal: nVoc
          };
        }
        return s;
      });
      if (segCambio) {
        setSeguimientos(segSync);
        await logisticaSecretariaService.saveSeguimientos(segSync);
      }

      let sustCambio = false;
      const sustSync = sustentaciones.map((su) => {
        const nAsesor = reemplazarSiCoincide(su.asesor);
        const nPres = reemplazarSiCoincide(su.juradoPresidente);
        const nSec = reemplazarSiCoincide(su.juradoSecretario);
        const nVoc = reemplazarSiCoincide(su.juradoVocal);
        if (
          nAsesor !== su.asesor ||
          nPres !== su.juradoPresidente ||
          nSec !== su.juradoSecretario ||
          nVoc !== su.juradoVocal
        ) {
          sustCambio = true;
          return {
            ...su,
            asesor: nAsesor,
            juradoPresidente: nPres,
            juradoSecretario: nSec,
            juradoVocal: nVoc
          };
        }
        return su;
      });
      if (sustCambio) {
        setSustentaciones(sustSync);
        await logisticaSecretariaService.saveSustentacionesJueves(sustSync);
      }

      if (flyerDatosActivos) {
        const fAsesor = reemplazarSiCoincide(flyerDatosActivos.asesor || '');
        const fPres = reemplazarSiCoincide(flyerDatosActivos.juradoPresidente);
        const fSec = reemplazarSiCoincide(flyerDatosActivos.juradoSecretario);
        const fVoc = reemplazarSiCoincide(flyerDatosActivos.juradoVocal);
        if (
          fAsesor !== (flyerDatosActivos.asesor || '') ||
          fPres !== flyerDatosActivos.juradoPresidente ||
          fSec !== flyerDatosActivos.juradoSecretario ||
          fVoc !== flyerDatosActivos.juradoVocal
        ) {
          await regenerarFlyerDesdeDatos(
            {
              ...flyerDatosActivos,
              asesor: fAsesor,
              juradoPresidente: fPres,
              juradoSecretario: fSec,
              juradoVocal: fVoc
            },
            true
          );
        }
      }
    }

    if (plantillaCorreoActiva === 'jurados') {
      seleccionarDestinatariosPorPlantilla('jurados', null, actualizados);
    } else if (correoAnterior && nuevoCorreo && juradoChecks.includes(correoAnterior)) {
      setJuradoChecks((prev) =>
        Array.from(new Set(prev.map((c) => (c === correoAnterior ? nuevoCorreo : c))))
      );
    }
    agregarToast(
      'success',
      'Docente actualizado en todo el sistema',
      `${nuevoNombre}${nuevoCorreo ? ` (${nuevoCorreo})` : ''}`
    );
  };

  const marcarFeedbackGuardado = (id: string) => {
    setGuardadoRecienteId(id);
    setTimeout(() => {
      setGuardadoRecienteId((prev) => (prev === id ? '' : prev));
    }, 1500);
  };

  const abrirModalSeguimiento = (item?: SeguimientoTesisItem) => {
    if (item) {
      setEditandoSeg(item);
      setFormNombre(item.tesistaNombre);
      setFormGenero(item.tesistaGenero || detectarGeneroPorNombre(item.tesistaNombre));
      formGeneroManualRef.current = Boolean(item.tesistaGenero);
      setFormTelefono(normalizarCelularPeru(item.tesistaTelefono || ''));
      setFormCorreo(item.tesistaCorreo);
      setFormEnPareja(Boolean(item.tesista2Nombre || item.tesista2Telefono || item.tesista2Correo));
      setFormNombre2(item.tesista2Nombre || '');
      setFormGenero2(
        item.tesista2Genero ||
          (item.tesista2Nombre ? detectarGeneroPorNombre(item.tesista2Nombre) : 'masculino')
      );
      formGenero2ManualRef.current = Boolean(item.tesista2Genero);
      setFormTelefono2(normalizarCelularPeru(item.tesista2Telefono || ''));
      setFormCorreo2(item.tesista2Correo || '');
      setFormTitulo(item.tituloTesis);
      setFormAsesor(item.asesor);
      setFormPresidente(item.juradoPresidente);
      setFormSecretario(item.juradoSecretario);
      setFormVocal(item.juradoVocal);
      setFormModalidad(item.modalidadTrabajo || 'tesis');
      setFormNotas(item.notasSecretaria);
    } else {
      setEditandoSeg(null);
      const borrador = leerBorradorTesista();
      if (borrador && !borrador.editId && borradorTieneContenido(borrador)) {
        setFormNombre(borrador.nombre || '');
        setFormGenero(borrador.genero || detectarGeneroPorNombre(borrador.nombre || ''));
        formGeneroManualRef.current = Boolean(borrador.genero);
        setFormTelefono(borrador.telefono || '');
        setFormCorreo(borrador.correo || '');
        setFormEnPareja(Boolean(borrador.enPareja));
        setFormNombre2(borrador.nombre2 || '');
        setFormGenero2(borrador.genero2 || detectarGeneroPorNombre(borrador.nombre2 || ''));
        formGenero2ManualRef.current = Boolean(borrador.genero2);
        setFormTelefono2(borrador.telefono2 || '');
        setFormCorreo2(borrador.correo2 || '');
        setFormTitulo(borrador.titulo || '');
        setFormAsesor(borrador.asesor || '');
        setFormPresidente(borrador.presidente || '');
        setFormSecretario(borrador.secretario || '');
        setFormVocal(borrador.vocal || '');
        setFormModalidad(borrador.modalidad || 'tesis');
        setFormNotas(borrador.notas || '');
      } else {
        limpiarFormularioTesista();
      }
    }
    setModalSeguimientoAbierto(true);
  };

  const handleGuardarSeguimiento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formNombre.trim()) {
      agregarToast('warning', 'Falta el nombre', 'Ingresa el nombre del tesista para guardar.');
      return;
    }

    // Aviso suave solo al crear un nuevo tesista si ya existe exactamente el mismo nombre completo (sin tildes)
    if (!editandoSeg) {
      const claveNueva = normalizarClaveNombre(formNombre);
      const duplicado = seguimientos.find(
        (s) => normalizarClaveNombre(s.tesistaNombre) === claveNueva
      );
      if (duplicado) {
        const confirmar = window.confirm(
          `Ya existe un tesista registrado con el nombre completo "${duplicado.tesistaNombre}".\n\n¿Deseas registrarlo de todas formas (por ejemplo, si es otra tesis o un homónimo)?`
        );
        if (!confirmar) return;
      }
    }

    const tel1 = normalizarCelularPeru(formTelefono);
    const tel2 = formEnPareja ? normalizarCelularPeru(formTelefono2) : '';

    const nuevo: SeguimientoTesisItem = {
      id: editandoSeg ? editandoSeg.id : `seg-${Date.now()}`,
      codigoMatricula: editandoSeg?.codigoMatricula || '',
      tesistaNombre: formatearMayusculas(sanitizeText(formNombre)),
      tesistaGenero: formGenero,
      tesistaCorreo: sanitizeText(formCorreo.trim().toLowerCase()),
      tesistaTelefono: tel1 || undefined,
      tesista2Nombre: formEnPareja && formNombre2.trim() ? formatearMayusculas(sanitizeText(formNombre2)) : undefined,
      tesista2Genero: formEnPareja && formNombre2.trim() ? formGenero2 : undefined,
      tesista2Codigo: editandoSeg?.tesista2Codigo,
      tesista2Correo: formEnPareja && formCorreo2.trim() ? sanitizeText(formCorreo2.trim().toLowerCase()) : undefined,
      tesista2Telefono: formEnPareja && tel2 ? tel2 : undefined,
      modalidadTrabajo: formModalidad,
      tituloTesis: formatearMayusculas(sanitizeText(formTitulo)) || 'TRABAJO DE TESIS',
      lineaInvestigacion: editandoSeg?.lineaInvestigacion || 'Ingeniería Industrial',
      asesor: formatearNombreDocenteTitleCase(sanitizeText(formAsesor)),
      juradoPresidente: formatearNombreDocenteTitleCase(sanitizeText(formPresidente)),
      juradoSecretario: formatearNombreDocenteTitleCase(sanitizeText(formSecretario)),
      juradoVocal: formatearNombreDocenteTitleCase(sanitizeText(formVocal)),
      estacionActual: editandoSeg?.estacionActual || 4,
      resultadoTesista1: editandoSeg?.resultadoTesista1 || 'pendiente',
      resultadoTesista2:
        formEnPareja && formNombre2.trim()
          ? editandoSeg?.resultadoTesista2 || 'pendiente'
          : undefined,
      fechaIngresoEstacion: new Date().toISOString().slice(0, 10),
      fechaInicioTramite: editandoSeg?.fechaInicioTramite || new Date().toISOString().slice(0, 10),
      ubicacionFisica: 'Escuela de Ingeniería Industrial',
      esCuelloBotellaExterno: false,
      notasSecretaria: sanitizeText(formNotas.trim()),
      fechaSustentacionProgramada: editandoSeg?.fechaSustentacionProgramada,
      flyerEnviado: editandoSeg?.flyerEnviado,
      desaprobadoFecha: editandoSeg?.desaprobadoFecha,
      requisitosFisicos: editandoSeg?.requisitosFisicos || {
        futFisico: true,
        voucherTupa: true,
        reporteTurnitin: true,
        constanciaPracticas: true,
        resolucionProyecto: true,
        tresBorradoresJurado: true
      }
    };

    registrarPuntoRetroceso({
      label: editandoSeg ? `Editar a ${editandoSeg.tesistaNombre}` : `Agregar a ${nuevo.tesistaNombre}`,
      seguimientos: [...seguimientos]
    });
    const actualizados = editandoSeg
      ? seguimientos.map((s) => (s.id === editandoSeg.id ? nuevo : s))
      : [nuevo, ...seguimientos];

    setSeguimientos(actualizados);
    await logisticaSecretariaService.saveSeguimientos(actualizados);

    // Sincronizar también si este tesista ya tiene un Jueves agendado (por ID o nombre previo si no tenía ID)
    const claveNombreAnterior = editandoSeg ? normalizarClaveNombre(editandoSeg.tesistaNombre) : '';
    const claveNombreNuevo = normalizarClaveNombre(nuevo.tesistaNombre);
    const coincideReserva = (su: SustentacionJuevesItem) =>
      su.tesistaId === nuevo.id ||
      (!su.tesistaId &&
        Boolean(claveNombreAnterior) &&
        normalizarClaveNombre(su.tesistaNombre) === claveNombreAnterior) ||
      (!su.tesistaId &&
        Boolean(claveNombreNuevo) &&
        normalizarClaveNombre(su.tesistaNombre) === claveNombreNuevo);

    const sustIdsSincronizados = new Set<string>();
    const tieneSust = sustentaciones.some(coincideReserva);
    if (tieneSust) {
      const sustSync = sustentaciones.map((su) => {
        if (!coincideReserva(su)) return su;
        sustIdsSincronizados.add(su.id);
        return {
          ...su,
          tesistaId: nuevo.id,
          tesistaNombre: nuevo.tesistaNombre,
          tesistaCodigo: nuevo.codigoMatricula,
          tesistaCorreo: nuevo.tesistaCorreo,
          tesista2Nombre: nuevo.tesista2Nombre,
          tesista2Codigo: nuevo.tesista2Codigo,
          tesista2Correo: nuevo.tesista2Correo,
          modalidadTrabajo: nuevo.modalidadTrabajo || su.modalidadTrabajo || 'tesis',
          tituloTesis: nuevo.tituloTesis,
          asesor: nuevo.asesor,
          juradoPresidente: nuevo.juradoPresidente,
          juradoSecretario: nuevo.juradoSecretario,
          juradoVocal: nuevo.juradoVocal
        };
      });
      setSustentaciones(sustSync);
      await logisticaSecretariaService.saveSustentacionesJueves(sustSync);
    }

    // Si este tesista está abierto en el formulario de Agenda Jueves, refrescar sus campos al instante
    if (
      calTesistaId === nuevo.id ||
      (calSustEditId && sustIdsSincronizados.has(calSustEditId)) ||
      (claveNombreAnterior && normalizarClaveNombre(calTesistaNombre) === claveNombreAnterior)
    ) {
      setCalTesistaId(nuevo.id);
      setCalTesistaNombre(nuevo.tesistaNombre);
      setCalTesistaCorreo(nuevo.tesistaCorreo || '');
      setCalTesista2Nombre(nuevo.tesista2Nombre || '');
      setCalTesista2Correo(nuevo.tesista2Correo || '');
      setCalModalidad(nuevo.modalidadTrabajo || 'tesis');
      setCalTituloTesis(nuevo.tituloTesis || '');
      setCalAsesor(nuevo.asesor || '');
      setCalPresidente(nuevo.juradoPresidente || '');
      setCalSecretario(nuevo.juradoSecretario || '');
      setCalVocal(nuevo.juradoVocal || '');
    }

    // Si este tesista es el que está cargado en el flyer, regenerar el flyer y sincronizar correos al instante
    const coincideFlyerActivo =
      Boolean(flyerDatosActivos) &&
      (tesistaDespachoActivoId === nuevo.id ||
        (claveNombreAnterior &&
          normalizarClaveNombre(flyerDatosActivos?.tesistaNombre) === claveNombreAnterior) ||
        (claveNombreNuevo &&
          normalizarClaveNombre(flyerDatosActivos?.tesistaNombre) === claveNombreNuevo));

    if (flyerDatosActivos && coincideFlyerActivo) {
      const modNuevo = nuevo.modalidadTrabajo || 'tesis';
      const gen1Nuevo = nuevo.tesistaGenero || detectarGeneroPorNombre(nuevo.tesistaNombre);
      const gen2Nuevo = nuevo.tesista2Nombre
        ? nuevo.tesista2Genero || detectarGeneroPorNombre(nuevo.tesista2Nombre)
        : undefined;
      setTesistaDespachoActivoId(nuevo.id);
      setModalidadDespacho(modNuevo);
      setGeneroBachiller(gen1Nuevo);
      if (gen2Nuevo) setGeneroSegundoBachiller(gen2Nuevo);
      seleccionarDestinatariosPorPlantilla(plantillaCorreoActiva, nuevo);
      regenerarFlyerDesdeDatos(
        {
          ...flyerDatosActivos,
          modalidad: modNuevo,
          generoBachiller: gen1Nuevo,
          generoSegundoBachiller: gen2Nuevo,
          tesistaNombre: nuevo.tesistaNombre,
          segundoBachiller: nuevo.tesista2Nombre || '',
          tituloTesis: nuevo.tituloTesis,
          asesor: nuevo.asesor,
          juradoPresidente: nuevo.juradoPresidente,
          juradoSecretario: nuevo.juradoSecretario,
          juradoVocal: nuevo.juradoVocal
        },
        true,
        modNuevo
      ).catch(() => {});
    }

    limpiarFormularioTesista();
    setModalSeguimientoAbierto(false);
    marcarFeedbackGuardado(nuevo.id);
    logisticaSecretariaService.notificarCambioEtapaAutomatico(nuevo).catch(() => { });
    agregarToast(
      'success',
      editandoSeg ? 'Guardado y notificado' : 'Tesista Agregado',
      `${nuevo.tesistaNombre} quedó actualizado en el sistema.`
    );
  };

  const handleCambiarResultadoSustentacion = async (
    id: string,
    cual: 1 | 2,
    nuevoResultado: ResultadoSustentacionId
  ) => {
    registrarPuntoRetroceso({
      label: 'Cambio de resultado de sustentación',
      seguimientos: [...seguimientos]
    });
    const hoyIso = new Date().toISOString().slice(0, 10);
    const actualizados = seguimientos.map((s) => {
      if (s.id !== id) return s;
      const r1 = cual === 1 ? nuevoResultado : s.resultadoTesista1 || 'pendiente';
      const r2 = s.tesista2Nombre
        ? cual === 2
          ? nuevoResultado
          : s.resultadoTesista2 || 'pendiente'
        : undefined;
      const hayDesaprobado = r1 === 'desaprobado' || r2 === 'desaprobado';
      return {
        ...s,
        resultadoTesista1: r1,
        resultadoTesista2: r2,
        desaprobadoFecha: hayDesaprobado ? s.desaprobadoFecha || hoyIso : undefined
      };
    });
    setSeguimientos(actualizados);
    marcarFeedbackGuardado(id);
    await logisticaSecretariaService.saveSeguimientos(actualizados);
  };

  const handleActivarPushSecretaria = async () => {
    const res = await pushClientService.subscribeDevice({
      rol: 'secretaria',
      nombre: usuario?.nombre || 'Srta. Celia'
    });
    if (res.ok) {
      const stats = await pushClientService.getStats();
      setPushStats(stats);
      if (res.localOnly) {
        agregarToast('info', 'Notificación probada en PC', res.reason || 'Avisos de escritorio activos.');
      } else {
        agregarToast('success', 'Alertas activadas en esta PC', 'Deberías ver ahora mismo el aviso de prueba en Windows.');
      }
    } else {
      agregarToast('warning', 'No se pudo activar', res.reason || 'Verifica los permisos de notificación del navegador.');
    }
  };

  // =========================================================
  // 2. ENVÍO DE FLYERS Y CORREOS (FLUJO 1 -> 2 -> 3)
  // =========================================================
  const [asuntoChat, setAsuntoChat] = useState<string>(
    'Sustentación de Tesis — Escuela de Ingeniería Industrial UNT'
  );
  const [mensajeChat, setMensajeChat] = useState<string>('');
  const [adjuntosCorreo, setAdjuntosCorreo] = useState<
    { id: string; fileName: string; mimeType: string; sizeBytes: number; base64Data: string }[]
  >([]);
  const adjuntoInputRef = useRef<HTMLInputElement | null>(null);

  const MAX_ADJUNTOS_BYTES = 3 * 1024 * 1024; // 3.0 MB máx. para asegurar envío rápido en servidor
  const PESO_COLACION_FIJO_BYTES = 550 * 1024; // ~537 KB

  const handleAdjuntarDocumentos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    let totalActual =
      adjuntosCorreo.reduce((acc, a) => acc + a.sizeBytes, 0) +
      (adjuntarColacionFijo ? PESO_COLACION_FIJO_BYTES : 0);
    const nuevos: { id: string; fileName: string; mimeType: string; sizeBytes: number; base64Data: string }[] = [];

    for (const file of files) {
      if (adjuntosCorreo.length + nuevos.length >= 6) {
        agregarToast('warning', 'Máximo 6 archivos', 'Puedes adjuntar hasta 6 documentos por correo.');
        break;
      }
      if (totalActual + file.size > MAX_ADJUNTOS_BYTES) {
        agregarToast(
          'warning',
          'Peso máximo: 3 MB por correo',
          `"${file.name}" supera el límite de 3 MB en total. Si es un archivo muy pesado, súbelo a Drive y pega el enlace en el mensaje.`
        );
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsDataURL(file);
      }).catch(() => '');
      if (!dataUrl) continue;
      totalActual += file.size;
      nuevos.push({
        id: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        base64Data: dataUrl
      });
    }

    if (nuevos.length > 0) {
      setAdjuntosCorreo((prev) => [...prev, ...nuevos]);
    }
  };
  const [flyerPreview, setFlyerPreview] = useState<string>('');
  const [flyerNombre, setFlyerNombre] = useState<string>('');
  const [tesistasChecks, setTesistasChecks] = useState<string[]>([]);
  const [juradoChecks, setJuradoChecks] = useState<string[]>(() =>
    logisticaSecretariaService
      .getDirectorioJurado()
      .filter((ing) => ing.categoria === 'Copia Martes' && ing.correo.includes('@'))
      .map((ing) => ing.correo.trim().toLowerCase())
  );
  const [busquedaTesistaCheck, setBusquedaTesistaCheck] = useState<string>('');
  const [mostrarTodosTesistasCheck, setMostrarTodosTesistasCheck] = useState<boolean>(false);
  const [editCorreoTesista, setEditCorreoTesista] = useState<{
    segId: string;
    cual: 1 | 2;
    correo: string;
  } | null>(null);
  const [busquedaJuradoCheck, setBusquedaJuradoCheck] = useState<string>('');
  const [enviandoCorreo, setEnviandoCorreo] = useState<boolean>(false);
  const [confirmacionEnvio, setConfirmacionEnvio] = useState<{
    destinatarios: string[];
    fechaHora: string;
  } | null>(null);

  // Inputs rápidos para añadir tesista o jurado desde las listas de checks
  const [nuevoTesistaNombre, setNuevoTesistaNombre] = useState<string>('');
  const [nuevoTesistaCorreo, setNuevoTesistaCorreo] = useState<string>('');
  const [nuevoIngNombre, setNuevoIngNombre] = useState<string>('');
  const [nuevoIngCorreo, setNuevoIngCorreo] = useState<string>('');
  const [editIngId, setEditIngId] = useState<string>('');
  const [editIngNombre, setEditIngNombre] = useState<string>('');
  const [editIngCorreo, setEditIngCorreo] = useState<string>('');
  const [correosManuales, setCorreosManuales] = useState<string[]>([]);
  const [inputCorreoManual, setInputCorreoManual] = useState<string>('');
  const [whatsappDocentesTexto, setWhatsappDocentesTexto] = useState<string>('');
  const [modalidadDespacho, setModalidadDespacho] = useState<ModalidadTrabajoId>('tesis');
  const [plantillaCorreoActiva, setPlantillaCorreoActiva] = useState<'jurados' | 'tesistas'>('jurados');
  const [adjuntarColacionFijo, setAdjuntarColacionFijo] = useState<boolean>(false);
  const colacionPdfBase64Ref = useRef<string>('');
  const [fotoAgradecimientoUrl, setFotoAgradecimientoUrl] = useState<string>('');
  const [fotoOffsetX, setFotoOffsetX] = useState<number>(0);
  const [fotoOffsetY, setFotoOffsetY] = useState<number>(0);
  const [fotoZoom, setFotoZoom] = useState<number>(1);
  const [arrastrandoFoto, setArrastrandoFoto] = useState<boolean>(false);
  const dragEncuadreRef = useRef<{
    activo: boolean;
    startX: number;
    startY: number;
    origOx: number;
    origOy: number;
    scaleCanvas: number;
  }>({ activo: false, startX: 0, startY: 0, origOx: 0, origOy: 0, scaleCanvas: 1 });
  const encuadreRafRef = useRef<number | null>(null);
  const [generoBachiller, setGeneroBachiller] = useState<GeneroBachiller>('masculino');
  const [generoSegundoBachiller, setGeneroSegundoBachiller] = useState<GeneroBachiller>('masculino');
  const fotoAgradecimientoInputRef = useRef<HTMLInputElement | null>(null);
  const [fbStatus, setFbStatus] = useState<{
    connected: boolean;
    oauthConfigured?: boolean;
    pageId: string;
    pageName: string;
    pageUrl: string;
    pages?: { id: string; name: string; link: string }[];
    source: string;
  }>({
    connected: false,
    oauthConfigured: false,
    pageId: '',
    pageName: '',
    pageUrl: 'https://www.facebook.com/escueladeingenieriaindustrialunt',
    pages: [],
    source: 'none'
  });
  const [cfgFbPageId, setCfgFbPageId] = useState<string>('');
  const [cfgFbToken, setCfgFbToken] = useState<string>('');
  const [guardandoFb, setGuardandoFb] = useState<boolean>(false);
  const [publicandoFb, setPublicandoFb] = useState<boolean>(false);
  const [ultimaPublicacionFb, setUltimaPublicacionFb] = useState<{
    postUrl: string;
    pageName: string;
  } | null>(null);
  const [generandoFlyer, setGenerandoFlyer] = useState<boolean>(false);
  const [tesistaDespachoActivoId, setTesistaDespachoActivoId] = useState<string>('');
  const [flyerDatosActivos, setFlyerDatosActivos] = useState<FlyerSustentacionInput | null>(null);
  const [mostrarAjustesFlyer, setMostrarAjustesFlyer] = useState<boolean>(false);
  const [directorFlyerNombre, setDirectorFlyerNombre] = useState<string>(() => {
    try {
      const cfg = logisticaSecretariaService.getConfigColacion();
      return (
        cfg.directorNombre?.trim() ||
        localStorage.getItem('unt_flyer_director_nombre') ||
        'Ms. Angel Hernández Molina'
      );
    } catch {
      return 'Ms. Angel Hernández Molina';
    }
  });
  const [directorFlyerCargo, setDirectorFlyerCargo] = useState<string>(() => {
    try {
      const cfg = logisticaSecretariaService.getConfigColacion();
      return (
        cfg.directorCargo?.trim() ||
        localStorage.getItem('unt_flyer_director_cargo') ||
        'Director (e) de Escuela de Ingeniería Industrial'
      );
    } catch {
      return 'Director (e) de Escuela de Ingeniería Industrial';
    }
  });
  const directorCloudTimerRef = useRef<number | null>(null);
  const [guardandoDirectorNube, setGuardandoDirectorNube] = useState<boolean>(false);
  const [editandoDirector, setEditandoDirector] = useState<boolean>(false);

  useEffect(() => {
    return () => {
      if (directorCloudTimerRef.current !== null) {
        window.clearTimeout(directorCloudTimerRef.current);
      }
    };
  }, []);

  const persistirDirectorEnNube = (nombre: string, cargo: string, inmediato = false) => {
    if (directorCloudTimerRef.current !== null) {
      window.clearTimeout(directorCloudTimerRef.current);
      directorCloudTimerRef.current = null;
    }
    const ejecutar = () => {
      const nombreLimpio = nombre.trim() || 'Ms. Angel Hernández Molina';
      const cargoLimpio = cargo.trim() || 'Director (e) de Escuela de Ingeniería Industrial';
      const cfgActual = logisticaSecretariaService.getConfigColacion();
      if (
        cfgActual.directorNombre === nombreLimpio &&
        cfgActual.directorCargo === cargoLimpio
      ) {
        return;
      }
      const nextCfg: ConfigColacion = {
        ...cfgActual,
        directorNombre: nombreLimpio,
        directorCargo: cargoLimpio
      };
      setConfigColacion(nextCfg);
      setGuardandoDirectorNube(true);
      logisticaSecretariaService
        .saveConfigColacion(nextCfg)
        .finally(() => setGuardandoDirectorNube(false));
    };
    if (inmediato) {
      ejecutar();
    } else {
      directorCloudTimerRef.current = window.setTimeout(ejecutar, 700);
    }
  };

  const agregarCorreoManual = () => {
    const candidatos = inputCorreoManual
      .split(/[,;\s]+/)
      .map((c) => c.trim().toLowerCase())
      .filter((c) => esCorreoValidoEstricto(c));
    if (candidatos.length === 0) {
      if (inputCorreoManual.trim()) {
        agregarToast('warning', 'Correo inválido', 'Verifica el formato (sin espacios ni dobles puntos).');
      }
      return;
    }
    setCorreosManuales((prev) => Array.from(new Set([...prev, ...candidatos])));
    setInputCorreoManual('');
  };

  const construirInputPlantilla = (
    datos: FlyerSustentacionInput,
    modalidadOverride?: ModalidadTrabajoId
  ): PlantillaMensajeInput => ({
    modalidad: modalidadOverride || datos.modalidad || modalidadDespacho,
    esReprogramacion: datos.tipo === 'reprogramacion',
    tesistaNombre: datos.tesistaNombre,
    tesistaGenero: datos.generoBachiller,
    tesista2Nombre: datos.segundoBachiller,
    tesista2Genero: datos.generoSegundoBachiller,
    tituloTesis: datos.tituloTesis,
    fechaIso: datos.fechaJueves,
    horaTexto: datos.horario,
    lugar: datos.lugar,
    jurado1: datos.juradoPresidente,
    jurado2: datos.juradoSecretario,
    jurado3: datos.juradoVocal,
    asesor: datos.asesor || '',
    directorNombre: datos.directorNombre ?? directorFlyerNombre,
    directorCargo: datos.directorCargo ?? directorFlyerCargo,
    secretariaNombre: 'Celia Chau Muñoz'
  });

  const seleccionarDestinatariosPorPlantilla = (
    tipo: 'jurados' | 'tesistas',
    seg?: SeguimientoTesisItem | null,
    directorioOverride?: IngenieroJuradoItem[]
  ) => {
    const activo = seg || seguimientos.find((s) => s.id === tesistaDespachoActivoId);
    const directorioActual = directorioOverride || directorioJurado;
    const nombresJurado = activo
      ? [activo.juradoPresidente, activo.juradoSecretario, activo.juradoVocal, activo.asesor]
      : flyerDatosActivos
      ? [
          flyerDatosActivos.juradoPresidente,
          flyerDatosActivos.juradoSecretario,
          flyerDatosActivos.juradoVocal,
          flyerDatosActivos.asesor || ''
        ]
      : [];
    const nombresLimpios = nombresJurado.map((n) => String(n || '').trim()).filter(Boolean);

    const correosTesista = activo
      ? [activo.tesistaCorreo, activo.tesista2Correo]
          .map((c) => String(c || '').trim().toLowerCase())
          .filter((c) => c.includes('@'))
      : [];

    const correosCopiaFija = directorioActual
      .filter((ing) => ing.correo.includes('@') && ing.categoria === 'Copia Martes')
      .map((ing) => ing.correo.trim().toLowerCase());

    const correosJuradoMatch = directorioActual
      .filter(
        (ing) =>
          ing.correo.includes('@') &&
          (ing.categoria === 'Copia Martes' ||
            nombresLimpios.some((nj) => coincideDocente(ing.nombre, nj)))
      )
      .map((ing) => ing.correo.trim().toLowerCase());

    if (tipo === 'jurados') {
      setTesistasChecks([]);
      setJuradoChecks(Array.from(new Set([...correosCopiaFija, ...correosJuradoMatch])));
    } else {
      setTesistasChecks(Array.from(new Set(correosTesista)));
      setJuradoChecks([]);
    }
  };

  const aplicarPlantillaCorreo = (
    tipo: 'jurados' | 'tesistas',
    datosOverride?: FlyerSustentacionInput | null,
    modalidadOverride?: ModalidadTrabajoId,
    segOverride?: SeguimientoTesisItem | null
  ) => {
    setPlantillaCorreoActiva(tipo);
    const datos = datosOverride || flyerDatosActivos;
    if (datos) {
      const tplInput = construirInputPlantilla(datos, modalidadOverride);
      const generado =
        tipo === 'jurados'
          ? generarCorreoJuradosOficial(tplInput)
          : generarCorreoTesistasOficial(tplInput);
      setAsuntoChat(generado.asunto);
      setMensajeChat(generado.mensaje);
      setWhatsappDocentesTexto(generarWhatsappDocentesOficial(tplInput));
    }
    seleccionarDestinatariosPorPlantilla(tipo, segOverride);
    if (tipo === 'jurados') {
      setAdjuntarColacionFijo(false);
    }
  };

  const regenerarFlyerDesdeDatos = async (
    datos: FlyerSustentacionInput,
    actualizarTextoCorreo = true,
    modalidadOverride?: ModalidadTrabajoId,
    tipoPlantillaOverride?: 'jurados' | 'tesistas',
    silencioso = false
  ) => {
    setFlyerDatosActivos(datos);
    const mod = modalidadOverride || modalidadDespacho;
    const tplInput = construirInputPlantilla(datos, mod);
    setWhatsappDocentesTexto(generarWhatsappDocentesOficial(tplInput));
    if (actualizarTextoCorreo) {
      const modo = tipoPlantillaOverride || plantillaCorreoActiva;
      const generado =
        modo === 'tesistas'
          ? generarCorreoTesistasOficial(tplInput)
          : generarCorreoJuradosOficial(tplInput);
      setAsuntoChat(generado.asunto);
      setMensajeChat(generado.mensaje);
    }
    if (!silencioso) setGenerandoFlyer(true);
    try {
      const generado = await generarFlyerOficialPng(datos);
      setFlyerPreview(generado.dataUrl);
      setFlyerNombre(generado.fileName);
    } catch {
      // Puede subir uno manual si falla canvas
    } finally {
      if (!silencioso) setGenerandoFlyer(false);
    }
  };

  const obtenerColacionPdfBase64 = async (): Promise<string> => {
    if (colacionPdfBase64Ref.current) return colacionPdfBase64Ref.current;
    const res = await fetch(DOC_COLACION_FIJO_URL);
    if (!res.ok) throw new Error('No se pudo cargar el PDF fijo de Procedimiento de Colación.');
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Error leyendo PDF fijo.'));
      reader.readAsDataURL(blob);
    });
    colacionPdfBase64Ref.current = dataUrl;
    return dataUrl;
  };

  const handleSubirFlyerImagen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setFlyerPreview(String(reader.result || ''));
      setFlyerNombre(file.name);
    };
    reader.readAsDataURL(file);
  };

  const actualizarEncuadreFoto = (nextOx: number, nextOy: number, nextZoom: number) => {
    const zClamped = Math.max(1, Math.min(2.6, Number(nextZoom.toFixed(2))));
    const oxClamped = Math.max(-520, Math.min(520, Math.round(nextOx)));
    const oyClamped = Math.max(-520, Math.min(520, Math.round(nextOy)));
    setFotoOffsetX(oxClamped);
    setFotoOffsetY(oyClamped);
    setFotoZoom(zClamped);
    if (!flyerDatosActivos || flyerDatosActivos.tipo !== 'agradecimiento' || !fotoAgradecimientoUrl) return;
    if (encuadreRafRef.current) cancelAnimationFrame(encuadreRafRef.current);
    encuadreRafRef.current = requestAnimationFrame(() => {
      regenerarFlyerDesdeDatos(
        {
          ...flyerDatosActivos,
          tipo: 'agradecimiento',
          generoBachiller,
          generoSegundoBachiller: flyerDatosActivos.segundoBachiller ? generoSegundoBachiller : undefined,
          fotoAgradecimientoDataUrl: fotoAgradecimientoUrl,
          fotoOffsetX: oxClamped,
          fotoOffsetY: oyClamped,
          fotoZoom: zClamped
        },
        false,
        undefined,
        undefined,
        true
      ).catch(() => {});
    });
  };

  const procesarArchivoFotoAgradecimiento = (file: File | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setFotoAgradecimientoUrl(dataUrl);
      setFotoOffsetX(0);
      setFotoOffsetY(0);
      setFotoZoom(1);
      if (flyerDatosActivos) {
        regenerarFlyerDesdeDatos(
          {
            ...flyerDatosActivos,
            tipo: 'agradecimiento',
            generoBachiller,
            generoSegundoBachiller: flyerDatosActivos.segundoBachiller ? generoSegundoBachiller : undefined,
            fotoAgradecimientoDataUrl: dataUrl,
            fotoOffsetX: 0,
            fotoOffsetY: 0,
            fotoZoom: 1
          },
          false
        ).catch(() => {});
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubirFotoAgradecimiento = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    procesarArchivoFotoAgradecimiento(file);
  };

  // Permitir pegar imagen directamente con Ctrl + V cuando está activo el Flyer de Agradecimiento
  useEffect(() => {
    if (tab !== 'despacho' || flyerDatosActivos?.tipo !== 'agradecimiento') return;
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (!file) return;
      e.preventDefault();
      procesarArchivoFotoAgradecimiento(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [tab, flyerDatosActivos, generoBachiller]);

  const handlePublicarEnFacebook = async () => {
    if (!flyerPreview) {
      agregarToast('warning', 'Sin imagen', 'Primero genera o sube un flyer para publicar.');
      return;
    }
    if (!fbStatus.connected) {
      if (fbStatus.oauthConfigured) {
        await handleConectarFacebookOAuth();
        return;
      }
      setModalCorreoAbierto(true);
      agregarToast(
        'info',
        'Falta vincular Facebook',
        'Conecta tu Página de Facebook en la sección inferior para activar la subida directa.'
      );
      return;
    }
    setPublicandoFb(true);
    setUltimaPublicacionFb(null);
    try {
      const res = await logisticaSecretariaService.publicarFlyerFacebook({
        imageDataUrl: flyerPreview,
        fileName: flyerNombre || 'Flyer_UNT_Industrial.png'
      });
      setUltimaPublicacionFb({ postUrl: res.postUrl, pageName: res.pageName });
      if (flyerDatosActivos?.tesistaNombre) {
        actualizarControlEnvioLocal({
          tesistaId: tesistaDespachoActivoId || undefined,
          tesistaNombre: flyerDatosActivos.tesistaNombre,
          tesista2Nombre: flyerDatosActivos.segundoBachiller,
          facebookUrl: res.postUrl || '',
          facebookTipo: flyerDatosActivos.tipo === 'agradecimiento' ? 'agradecimiento' : 'invitacion'
        });
      }
      agregarToast('success', 'Publicado en Facebook', res.message);
    } catch (err: any) {
      agregarToast('error', 'Error al publicar en Facebook', err?.message || 'No se pudo subir la imagen.');
    } finally {
      setPublicandoFb(false);
    }
  };

  const AULAS_DISPONIBLES = ['Aula II-6', 'Aula II-4'] as const;

  const sincronizarCambioFlyerConAgenda = async (
    baseDatos: FlyerSustentacionInput,
    parcial: { lugar?: string; fechaJueves?: string; horario?: string },
    actualizarTextos = true
  ) => {
    const actualizado: FlyerSustentacionInput = { ...baseDatos, ...parcial };
    await regenerarFlyerDesdeDatos(actualizado, actualizarTextos);

    const claveActiva = normalizarClaveNombre(actualizado.tesistaNombre);
    const idxSust = sustentaciones.findIndex(
      (s) =>
        (Boolean(tesistaDespachoActivoId) && s.tesistaId === tesistaDespachoActivoId) ||
        (Boolean(claveActiva) && normalizarClaveNombre(s.tesistaNombre) === claveActiva)
    );
    if (idxSust >= 0) {
      const prevSust = sustentaciones[idxSust];
      const sustActualizada: SustentacionJuevesItem = {
        ...prevSust,
        ...(parcial.lugar !== undefined ? { aulaOAuditorio: parcial.lugar } : {}),
        ...(parcial.fechaJueves !== undefined ? { fecha: parcial.fechaJueves } : {}),
        ...(parcial.horario !== undefined ? { horario: parcial.horario } : {})
      };
      const nuevasSust = sustentaciones.map((s, i) => (i === idxSust ? sustActualizada : s));
      setSustentaciones(nuevasSust);
      await logisticaSecretariaService.saveSustentacionesJueves(nuevasSust);

      // Si esa misma reserva está abierta en el formulario de Agenda, reflejarla
      if (calSustEditId === prevSust.id) {
        if (parcial.lugar !== undefined) setCalLugar(parcial.lugar);
        if (parcial.fechaJueves !== undefined) setFechaJuevesActiva(parcial.fechaJueves);
        if (parcial.horario !== undefined) setCalHorario(parcial.horario);
      }
    }

    if (parcial.fechaJueves || parcial.lugar !== undefined) {
      const idxSeg = seguimientos.findIndex(
        (s) =>
          (Boolean(tesistaDespachoActivoId) && s.id === tesistaDespachoActivoId) ||
          (Boolean(claveActiva) && normalizarClaveNombre(s.tesistaNombre) === claveActiva)
      );
      if (idxSeg >= 0) {
        const prevSeg = seguimientos[idxSeg];
        const nextFecha = parcial.fechaJueves || prevSeg.fechaSustentacionProgramada;
        const nextLugar =
          parcial.lugar !== undefined ? parcial.lugar : prevSeg.ubicacionFisica;
        if (
          nextFecha !== prevSeg.fechaSustentacionProgramada ||
          nextLugar !== prevSeg.ubicacionFisica
        ) {
          const segActualizados = seguimientos.map((s, i) =>
            i === idxSeg
              ? {
                  ...s,
                  fechaSustentacionProgramada: nextFecha,
                  ubicacionFisica: nextLugar
                }
              : s
          );
          setSeguimientos(segActualizados);
          await logisticaSecretariaService.saveSeguimientos(segActualizados);
        }
      }
    }
  };

  const sincronizarGeneroOModalidadFlyer = async (parcial: {
    tesistaGenero?: GeneroBachiller;
    tesista2Genero?: GeneroBachiller;
    modalidadTrabajo?: ModalidadTrabajoId;
  }) => {
    const claveActiva = normalizarClaveNombre(flyerDatosActivos?.tesistaNombre);
    const idxSeg = seguimientos.findIndex(
      (s) =>
        (Boolean(tesistaDespachoActivoId) && s.id === tesistaDespachoActivoId) ||
        (Boolean(claveActiva) && normalizarClaveNombre(s.tesistaNombre) === claveActiva)
    );
    if (idxSeg >= 0) {
      const segActualizados = seguimientos.map((s, i) =>
        i === idxSeg
          ? {
              ...s,
              ...(parcial.tesistaGenero ? { tesistaGenero: parcial.tesistaGenero } : {}),
              ...(parcial.tesista2Genero ? { tesista2Genero: parcial.tesista2Genero } : {}),
              ...(parcial.modalidadTrabajo ? { modalidadTrabajo: parcial.modalidadTrabajo } : {})
            }
          : s
      );
      setSeguimientos(segActualizados);
      await logisticaSecretariaService.saveSeguimientos(segActualizados);
    }

    if (parcial.modalidadTrabajo) {
      const idxSust = sustentaciones.findIndex(
        (s) =>
          (Boolean(tesistaDespachoActivoId) && s.tesistaId === tesistaDespachoActivoId) ||
          (Boolean(claveActiva) && normalizarClaveNombre(s.tesistaNombre) === claveActiva)
      );
      if (idxSust >= 0) {
        const sustActualizadas = sustentaciones.map((s, i) =>
          i === idxSust ? { ...s, modalidadTrabajo: parcial.modalidadTrabajo } : s
        );
        setSustentaciones(sustActualizadas);
        await logisticaSecretariaService.saveSustentacionesJueves(sustActualizadas);
      }
    }
  };

  const [menuTesistaAbiertoId, setMenuTesistaAbiertoId] = useState<string | null>(null);
  const [confirmarLimpiarPadron, setConfirmarLimpiarPadron] = useState<boolean>(false);

  useEffect(() => {
    if (!menuTesistaAbiertoId) return;
    const cerrarMenu = () => setMenuTesistaAbiertoId(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuTesistaAbiertoId(null);
    };
    window.addEventListener('click', cerrarMenu);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', cerrarMenu);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuTesistaAbiertoId]);

  const handleExportarPadronExcel = () => {
    const escHtml = (val: unknown) =>
      String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/\r?\n/g, ' ')
        .trim();

    const encabezados = [
      { label: 'N.°', width: 42 },
      { label: 'Tesista 1', width: 210 },
      { label: 'Género 1', width: 68 },
      { label: 'Celular 1', width: 118 },
      { label: 'Correo 1', width: 195 },
      { label: 'Tesista 2', width: 210 },
      { label: 'Género 2', width: 68 },
      { label: 'Celular 2', width: 118 },
      { label: 'Correo 2', width: 195 },
      { label: 'Modalidad', width: 135 },
      { label: 'Título de Tesis / Trabajo', width: 340 },
      { label: 'Jurado 1', width: 190 },
      { label: 'Jurado 2', width: 190 },
      { label: 'Jurado 3', width: 190 },
      { label: 'Asesor', width: 190 },
      { label: 'Fecha Sust.', width: 95 },
      { label: 'Resultado 1', width: 98 },
      { label: 'Resultado 2', width: 98 },
      { label: 'Apuntes', width: 200 }
    ];

    const estiloResultado = (res: string) => {
      const low = res.toLowerCase();
      if (low === 'aprobado') return 'background:#DCFCE7;color:#166534;font-weight:bold;text-align:center;';
      if (low === 'desaprobado') return 'background:#FEE2E2;color:#991B1B;font-weight:bold;text-align:center;';
      if (low === 'pendiente') return 'background:#F1F5F9;color:#475569;text-align:center;';
      return 'text-align:center;';
    };

    const filasHtml = seguimientos
      .map((s, idx) => {
        const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        const res1 = s.resultadoTesista1 || 'pendiente';
        const res2 = s.tesista2Nombre ? s.resultadoTesista2 || 'pendiente' : '';
        const gen1 =
          (s.tesistaGenero || detectarGeneroPorNombre(s.tesistaNombre)) === 'femenino' ? 'Ella' : 'Él';
        const gen2 = s.tesista2Nombre
          ? (s.tesista2Genero || detectarGeneroPorNombre(s.tesista2Nombre)) === 'femenino'
            ? 'Ella'
            : 'Él'
          : '';
        const cel1 = s.tesistaTelefono ? formatearCelularPeru(s.tesistaTelefono) : '';
        const cel2 = s.tesista2Telefono ? formatearCelularPeru(s.tesista2Telefono) : '';
        const modalidad =
          s.modalidadTrabajo === 'suficiencia' ? 'Suficiencia Profesional' : 'Trabajo de Tesis';

        const tdBase = `border:1px solid #CBD5E1;padding:6px 8px;vertical-align:top;background:${bg};font-size:11px;`;
        const tdTexto = `${tdBase}mso-number-format:"\\@";`;

        return `<tr>
          <td style="${tdBase}text-align:center;font-weight:bold;color:#082F64;">${idx + 1}</td>
          <td style="${tdTexto}font-weight:bold;color:#0F172A;">${escHtml(s.tesistaNombre)}</td>
          <td style="${tdTexto}text-align:center;">${escHtml(gen1)}</td>
          <td style="${tdTexto}">${escHtml(cel1)}</td>
          <td style="${tdTexto}">${escHtml(s.tesistaCorreo || '')}</td>
          <td style="${tdTexto}font-weight:bold;color:#0F172A;">${escHtml(s.tesista2Nombre || '')}</td>
          <td style="${tdTexto}text-align:center;">${escHtml(gen2)}</td>
          <td style="${tdTexto}">${escHtml(cel2)}</td>
          <td style="${tdTexto}">${escHtml(s.tesista2Correo || '')}</td>
          <td style="${tdTexto}">${escHtml(modalidad)}</td>
          <td style="${tdTexto}white-space:normal;">${escHtml(s.tituloTesis)}</td>
          <td style="${tdTexto}">${escHtml(s.juradoPresidente)}</td>
          <td style="${tdTexto}">${escHtml(s.juradoSecretario)}</td>
          <td style="${tdTexto}">${escHtml(s.juradoVocal)}</td>
          <td style="${tdTexto}">${escHtml(s.asesor)}</td>
          <td style="${tdTexto}text-align:center;">${escHtml(s.fechaSustentacionProgramada || '')}</td>
          <td style="${tdTexto}${estiloResultado(res1)}">${escHtml(res1.toUpperCase())}</td>
          <td style="${tdTexto}${estiloResultado(res2)}">${escHtml(res2 ? res2.toUpperCase() : '')}</td>
          <td style="${tdTexto}white-space:normal;">${escHtml(s.notasSecretaria || '')}</td>
        </tr>`;
      })
      .join('\n');

    const fechaHoy = obtenerHoyPeruIso();
    const htmlExcel = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="UTF-8" />
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Padrón Tesistas UNT</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>
  body { font-family: Calibri, Arial, sans-serif; }
  table { border-collapse: collapse; }
</style>
</head>
<body>
  <table>
    <colgroup>${encabezados.map((c) => `<col style="width:${c.width}px;" />`).join('')}</colgroup>
    <thead>
      <tr>
        <th colspan="${encabezados.length}" style="background:#082F64;color:#FFFFFF;font-size:14px;font-weight:bold;padding:10px 12px;text-align:left;border:1px solid #082F64;">
          UNIVERSIDAD NACIONAL DE TRUJILLO — ESCUELA PROFESIONAL DE INGENIERÍA INDUSTRIAL · PADRÓN DE TESISTAS (${fechaHoy})
        </th>
      </tr>
      <tr>
        ${encabezados
          .map(
            (c) =>
              `<th style="background:#1E40AF;color:#FFFFFF;font-size:11px;font-weight:bold;padding:8px;border:1px solid #1E3A8A;text-align:left;white-space:nowrap;">${escHtml(c.label)}</th>`
          )
          .join('')}
      </tr>
    </thead>
    <tbody>
      ${filasHtml}
    </tbody>
  </table>
</body>
</html>`;

    const blob = new Blob(['\uFEFF', htmlExcel], {
      type: 'application/vnd.ms-excel;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Padron_Tesistas_UNT_Industrial_${fechaHoy}.xls`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    agregarToast(
      'success',
      'Padrón exportado para Excel',
      `Se descargaron ${seguimientos.length} registros con formato oficial para Microsoft Excel.`
    );
  };

  const handleConfirmarLimpiarPadron = async () => {
    if (seguimientos.length === 0) {
      setConfirmarLimpiarPadron(false);
      return;
    }
    registrarPuntoRetroceso({
      esEliminacion: true,
      label: `Limpiar padrón (${seguimientos.length} tesistas)`,
      seguimientos: [...seguimientos]
    });
    setSeguimientos([]);
    await logisticaSecretariaService.saveSeguimientos([]);
    setConfirmarLimpiarPadron(false);
    agregarToast('info', 'Padrón vaciado', 'Se limpiaron los registros del padrón.');
  };

  const prepararDespachoParaTesistaYJurado = async (
    seg: SeguimientoTesisItem,
    fechaJueves?: string,
    horarioJueves?: string,
    lugarJueves?: string,
    tipoFlyer: TipoFlyerInvitacion = 'normal'
  ) => {
    const claveSeg = normalizarClaveNombre(seg.tesistaNombre);
    const sustMatch = sustentaciones.find(
      (s) =>
        (Boolean(seg.id) && s.tesistaId === seg.id) ||
        (Boolean(claveSeg) && normalizarClaveNombre(s.tesistaNombre) === claveSeg)
    );
    const lugarGuardadoSeg =
      seg.ubicacionFisica && seg.ubicacionFisica !== 'Escuela de Ingeniería Industrial'
        ? seg.ubicacionFisica
        : '';

    const fechaStr =
      fechaJueves ||
      sustMatch?.fecha ||
      seg.fechaSustentacionProgramada ||
      obtenerProximoJuevesPeruIso();
    const horarioStr = horarioJueves || sustMatch?.horario || '11:00 a.m.';
    const lugarStr =
      lugarJueves ||
      sustMatch?.aulaOAuditorio ||
      lugarGuardadoSeg ||
      'Auditorio de la Escuela de Ingeniería Industrial';
    const modSeg: ModalidadTrabajoId = seg.modalidadTrabajo || sustMatch?.modalidadTrabajo || 'tesis';
    const gen1Auto: GeneroBachiller =
      seg.tesistaGenero || detectarGeneroPorNombre(seg.tesistaNombre);
    const gen2Auto: GeneroBachiller | undefined = seg.tesista2Nombre
      ? seg.tesista2Genero || detectarGeneroPorNombre(seg.tesista2Nombre)
      : undefined;

    setTesistaDespachoActivoId(seg.id);
    setGeneroBachiller(gen1Auto);
    if (gen2Auto) setGeneroSegundoBachiller(gen2Auto);
    setMostrarTodosTesistasCheck(false);
    setEditCorreoTesista(null);
    setBusquedaTesistaCheck('');
    setModalidadDespacho(modSeg);
    setPlantillaCorreoActiva('jurados');
    setAdjuntarColacionFijo(false);
    setUltimaPublicacionFb(null);
    if (tipoFlyer !== 'agradecimiento') {
      seleccionarDestinatariosPorPlantilla('jurados', seg);
    }

    const flyerInput: FlyerSustentacionInput = {
      tipo: tipoFlyer,
      modalidad: modSeg,
      generoBachiller: gen1Auto,
      generoSegundoBachiller: gen2Auto,
      fotoAgradecimientoDataUrl: tipoFlyer === 'agradecimiento' ? fotoAgradecimientoUrl : undefined,
      tesistaNombre: seg.tesistaNombre,
      segundoBachiller: seg.tesista2Nombre || '',
      tituloTesis: seg.tituloTesis,
      fechaJueves: fechaStr,
      horario: horarioStr,
      lugar: lugarStr,
      juradoPresidente: seg.juradoPresidente,
      juradoSecretario: seg.juradoSecretario,
      juradoVocal: seg.juradoVocal,
      asesor: seg.asesor,
      directorNombre: directorFlyerNombre,
      directorCargo: directorFlyerCargo
    };
    setTab('despacho');
    await regenerarFlyerDesdeDatos(flyerInput, tipoFlyer !== 'agradecimiento', modSeg, 'jurados');
  };

  const handleEnviarAnuncioYFlyer = async (e: React.FormEvent) => {
    e.preventDefault();

    const extraTesista = nuevoTesistaCorreo.trim().toLowerCase();
    const extraIng = nuevoIngCorreo.trim().toLowerCase();
    const manualesTyped = inputCorreoManual
      .split(/[,;\s]+/)
      .map((c) => c.trim().toLowerCase())
      .filter((c) => esCorreoValidoEstricto(c));
    const listaTesistasFinal = Array.from(
      new Set([
        ...tesistasChecks,
        ...(esCorreoValidoEstricto(extraTesista) ? [extraTesista] : []),
        ...correosManuales.filter((c) => esCorreoValidoEstricto(c)),
        ...manualesTyped
      ])
    );
    const listaJuradoFinal = Array.from(
      new Set([
        ...juradoChecks,
        ...(esCorreoValidoEstricto(extraIng) ? [extraIng] : [])
      ])
    );
    const todosDestinatarios = Array.from(new Set([...listaTesistasFinal, ...listaJuradoFinal]));

    if (todosDestinatarios.length === 0) {
      agregarToast('warning', 'Falta seleccionar correos', 'Marca al menos un correo a la derecha o añade un correo manual.');
      return;
    }

    const textoMensajeFinal =
      mensajeChat.trim() ||
      `Estimado(a):\n\nSe remite comunicado y flyer oficial de la Escuela Profesional de Ingeniería Industrial — Universidad Nacional de Trujillo.\n\nAtentamente,\n${emailStatus.senderName || 'Secretaría de Escuela de Ingeniería Industrial UNT'}`;

    setConfirmacionEnvio(null);
    setEnviandoCorreo(true);
    try {
      const adjuntosFinales = adjuntosCorreo.map(({ fileName, mimeType, base64Data }) => ({
        fileName,
        mimeType,
        base64Data
      }));
      if (adjuntarColacionFijo) {
        const pdfColacionDataUrl = await obtenerColacionPdfBase64();
        adjuntosFinales.unshift({
          fileName: DOC_COLACION_FIJO_NOMBRE,
          mimeType: 'application/pdf',
          base64Data: pdfColacionDataUrl
        });
      }

      const res = await logisticaSecretariaService.enviarDespachoCorreo({
        asunto: asuntoChat,
        mensaje: textoMensajeFinal,
        tesistasCorreos: listaTesistasFinal,
        juradoCorreos: listaJuradoFinal,
        flyerDataUrl: flyerPreview || undefined,
        flyerNombre: flyerNombre || undefined,
        adjuntos: adjuntosFinales
      });

      const tesistasInfo = seguimientos
        .filter((s) => listaTesistasFinal.includes(s.tesistaCorreo.toLowerCase()))
        .map((s) => ({ nombre: s.tesistaNombre, correo: s.tesistaCorreo }));
      const juradoInfo = directorioJurado
        .filter((j) => listaJuradoFinal.includes(j.correo.toLowerCase()))
        .map((j) => ({ nombre: j.nombre, correo: j.correo }));

      const fechaHora = obtenerFechaHoraPeruLabel();

      // Registrar en el Control de Envíos local (0 KB en la nube / Vercel)
      const segObjetivo =
        seguimientos.find((s) => s.id === tesistaDespachoActivoId) ||
        seguimientos.find(
          (s) =>
            listaTesistasFinal.includes(s.tesistaCorreo.toLowerCase()) ||
            (s.tesista2Correo && listaTesistasFinal.includes(s.tesista2Correo.toLowerCase()))
        );
      const nombreControl =
        flyerDatosActivos?.tesistaNombre ||
        segObjetivo?.tesistaNombre ||
        tesistasInfo[0]?.nombre ||
        asuntoChat.slice(0, 70);
      const nombre2Control =
        flyerDatosActivos?.segundoBachiller || segObjetivo?.tesista2Nombre || undefined;

      const nombresJuradosEnviados = listaJuradoFinal.map((cor) => {
        const found = directorioJurado.find((j) => j.correo.toLowerCase() === cor.toLowerCase());
        return found ? found.nombre : cor;
      });
      actualizarControlEnvioLocal({
        tesistaId: segObjetivo?.id || tesistaDespachoActivoId || undefined,
        tesistaNombre: nombreControl,
        tesista2Nombre: nombre2Control,
        juradosLista: nombresJuradosEnviados,
        tesistaCorreos: listaTesistasFinal
      });

      // Marcar flyerEnviado y notificar automáticamente al celular de cada tesista destinatario (1 o 2 en pareja)
      const tesistasNotif = seguimientos.filter(
        (s) =>
          listaTesistasFinal.includes(s.tesistaCorreo.toLowerCase()) ||
          (s.tesista2Correo && listaTesistasFinal.includes(s.tesista2Correo.toLowerCase())) ||
          (tesistaDespachoActivoId && s.id === tesistaDespachoActivoId)
      );
      if (tesistasNotif.length > 0) {
        const idsMarcados = new Set(tesistasNotif.map((t) => t.id));
        const segActualizados = seguimientos.map((s) =>
          idsMarcados.has(s.id) ? { ...s, flyerEnviado: true } : s
        );
        setSeguimientos(segActualizados);
        await logisticaSecretariaService.saveSeguimientos(segActualizados);

        const matriculasANotificar = Array.from(
          new Set(
            tesistasNotif.flatMap((t) =>
              [t.codigoMatricula, t.tesista2Codigo].filter(
                (m): m is string => Boolean(m && m.replace(/\D/g, '').length === 10)
              )
            )
          )
        );
        await Promise.all(
          matriculasANotificar.map((mat) =>
            pushClientService.notifyThesisUpdate({
              codigoMatricula: mat,
              title: '📢 ¡Tu sustentación ya tiene citación y flyer oficial!',
              body: `${asuntoChat}. Recuerda llegar 1 hora antes con vestimenta formal y tus diapositivas.`,
              url: '/',
              tag: `flyer-${mat}`,
              tipo: 'sustentacion',
              urgente: true
            })
          )
        );
      }

      setConfirmacionEnvio({
        destinatarios: todosDestinatarios,
        fechaHora
      });
      setCorreosManuales([]);
      setAdjuntosCorreo([]);
      setInputCorreoManual('');
      agregarToast('success', 'Despacho y Aviso Completados', res.message);
    } catch (err: any) {
      logisticaSecretariaService
        .getEmailStatus()
        .then((st) => setEmailStatus(st))
        .catch(() => {});
      agregarToast('error', 'No se pudo enviar desde el servidor', err?.message || 'Error de envío.');
    } finally {
      setEnviandoCorreo(false);
    }
  };

  // =========================================================
  // 3. CALENDARIO COMPACTO (HASTA 3 SUSTENTACIONES POR DÍA — HORA PERÚ)
  // =========================================================
  const MAX_SUSTENTACIONES_POR_DIA = 3;
  const hoyPeruInicial = useMemo(() => obtenerPartesFechaPeru(), []);
  const [mesCalendario, setMesCalendario] = useState<number>(() => hoyPeruInicial.mes - 1);
  const [anioCalendario, setAnioCalendario] = useState<number>(() => hoyPeruInicial.anio);
  const [fechaJuevesActiva, setFechaJuevesActiva] = useState<string>(() =>
    obtenerProximoJuevesPeruIso()
  );
  const [calSustEditId, setCalSustEditId] = useState<string>('');

  const [calTesistaId, setCalTesistaId] = useState<string>('');
  const [calTesistaNombre, setCalTesistaNombre] = useState<string>('');
  const [calTesistaCodigo, setCalTesistaCodigo] = useState<string>('');
  const [calTesistaCorreo, setCalTesistaCorreo] = useState<string>('');
  const [calTesista2Nombre, setCalTesista2Nombre] = useState<string>('');
  const [calTesista2Codigo, setCalTesista2Codigo] = useState<string>('');
  const [calTesista2Correo, setCalTesista2Correo] = useState<string>('');
  const [calTituloTesis, setCalTituloTesis] = useState<string>('');
  const [calAsesor, setCalAsesor] = useState<string>('');
  const [calPresidente, setCalPresidente] = useState<string>('');
  const [calSecretario, setCalSecretario] = useState<string>('');
  const [calVocal, setCalVocal] = useState<string>('');
  const [calModalidad, setCalModalidad] = useState<ModalidadTrabajoId>('tesis');
  const [calHorario, setCalHorario] = useState<string>('11:00 a.m.');
  const [calLugar, setCalLugar] = useState<string>('Auditorio de la Escuela de Ingeniería Industrial');

  const cargarSustentacionEnFormulario = (item: SustentacionJuevesItem) => {
    setCalSustEditId(item.id);
    setCalTesistaId(item.tesistaId || '');
    setCalTesistaNombre(item.tesistaNombre);
    setCalTesistaCodigo(item.tesistaCodigo);
    setCalTesistaCorreo(item.tesistaCorreo);
    setCalTesista2Nombre(item.tesista2Nombre || '');
    setCalTesista2Codigo(item.tesista2Codigo || '');
    setCalTesista2Correo(item.tesista2Correo || '');
    setCalTituloTesis(item.tituloTesis);
    setCalAsesor(item.asesor);
    setCalPresidente(item.juradoPresidente);
    setCalSecretario(item.juradoSecretario);
    setCalVocal(item.juradoVocal);
    setCalModalidad(item.modalidadTrabajo || 'tesis');
    setCalHorario(item.horario || '11:00 a.m.');
    setCalLugar(item.aulaOAuditorio || 'Auditorio de la Escuela de Ingeniería Industrial');
  };

  const iniciarNuevaSustentacionEnFecha = (fechaIso: string) => {
    const delDia = sustentaciones.filter((s) => s.fecha === fechaIso);
    if (delDia.length >= MAX_SUSTENTACIONES_POR_DIA) {
      agregarToast('warning', 'Cupo completo (3/3)', `Ya hay ${MAX_SUSTENTACIONES_POR_DIA} sustentaciones agendadas el ${fechaIso}.`);
      return;
    }
    setFechaJuevesActiva(fechaIso);
    setCalSustEditId('');
    setCalTesistaId('');
    setCalTesistaNombre('');
    setCalTesistaCodigo('');
    setCalTesistaCorreo('');
    setCalTesista2Nombre('');
    setCalTesista2Codigo('');
    setCalTesista2Correo('');
    setCalTituloTesis('');
    setCalAsesor('');
    setCalPresidente('');
    setCalSecretario('');
    setCalVocal('');
    setCalModalidad('tesis');
    setCalHorario('11:00 a.m.');
    setCalLugar(
      delDia.length === 0
        ? 'Auditorio de la Escuela de Ingeniería Industrial'
        : delDia.length === 1
        ? 'Aula II-6'
        : 'Aula II-4'
    );
  };

  const seleccionarFechaCalendario = (fechaIso: string, sustId?: string) => {
    setFechaJuevesActiva(fechaIso);
    const delDia = sustentaciones.filter((s) => s.fecha === fechaIso);
    const existente = sustId ? delDia.find((s) => s.id === sustId) : delDia[0];
    if (existente) {
      cargarSustentacionEnFormulario(existente);
    } else {
      setCalSustEditId('');
      setCalLugar('Auditorio de la Escuela de Ingeniería Industrial');
      setCalHorario('11:00 a.m.');
      if (seguimientos[0]) {
        cargarTesistaEnCalendario(seguimientos[0].id);
      } else {
        iniciarNuevaSustentacionEnFecha(fechaIso);
      }
    }
  };

  const cargarTesistaEnCalendario = (segId: string) => {
    setCalTesistaId(segId);
    const found = seguimientos.find((s) => s.id === segId);
    if (found) {
      setCalTesistaNombre(found.tesistaNombre);
      setCalTesistaCodigo(found.codigoMatricula);
      setCalTesistaCorreo(found.tesistaCorreo);
      setCalTesista2Nombre(found.tesista2Nombre || '');
      setCalTesista2Codigo(found.tesista2Codigo || '');
      setCalTesista2Correo(found.tesista2Correo || '');
      setCalTituloTesis(found.tituloTesis);
      setCalAsesor(found.asesor);
      setCalPresidente(found.juradoPresidente);
      setCalSecretario(found.juradoSecretario);
      setCalVocal(found.juradoVocal);
      setCalModalidad(found.modalidadTrabajo || 'tesis');
      const sustExist = sustentaciones.find(
        (s) =>
          s.tesistaId === found.id ||
          normalizarClaveNombre(s.tesistaNombre) === normalizarClaveNombre(found.tesistaNombre)
      );
      if (sustExist?.aulaOAuditorio) {
        setCalLugar(sustExist.aulaOAuditorio);
      } else if (found.ubicacionFisica && found.ubicacionFisica !== 'Escuela de Ingeniería Industrial') {
        setCalLugar(found.ubicacionFisica);
      }
      if (sustExist?.horario) {
        setCalHorario(sustExist.horario);
      }
    }
  };

  const handleGuardarSustentacionJueves = async (e: React.FormEvent): Promise<boolean> => {
    e.preventDefault();
    if (!calTesistaNombre.trim()) return false;

    const t1Mayus = formatearMayusculas(sanitizeText(calTesistaNombre));
    const t2Mayus = calTesista2Nombre.trim() ? formatearMayusculas(sanitizeText(calTesista2Nombre)) : undefined;
    const tituloMayus = formatearMayusculas(sanitizeText(calTituloTesis));
    const asesorFmt = formatearNombreDocenteTitleCase(sanitizeText(calAsesor));
    const presFmt = formatearNombreDocenteTitleCase(sanitizeText(calPresidente));
    const secFmt = formatearNombreDocenteTitleCase(sanitizeText(calSecretario));
    const vocFmt = formatearNombreDocenteTitleCase(sanitizeText(calVocal));
    const claveT1 = normalizarClaveNombre(t1Mayus);

    const esMismoTesista = (s: SustentacionJuevesItem) =>
      (Boolean(calTesistaId) && s.tesistaId === calTesistaId) ||
      (Boolean(claveT1) && normalizarClaveNombre(s.tesistaNombre) === claveT1);

    let existenteIdx = calSustEditId
      ? sustentaciones.findIndex((s) => s.id === calSustEditId)
      : -1;
    let fueReprogramacionSinDuplicar = false;
    let fueActualizacionSinDuplicar = false;

    // Evitar duplicados: si el mismo tesista ya tiene reserva ese día (o en otra fecha previa), reutilizar esa reserva
    if (existenteIdx < 0) {
      const idxMismoDia = sustentaciones.findIndex(
        (s) => s.fecha === fechaJuevesActiva && esMismoTesista(s)
      );
      if (idxMismoDia >= 0) {
        existenteIdx = idxMismoDia;
        fueActualizacionSinDuplicar = true;
      } else {
        const idxOtraFecha = sustentaciones.findIndex((s) => esMismoTesista(s));
        if (idxOtraFecha >= 0) {
          existenteIdx = idxOtraFecha;
          fueReprogramacionSinDuplicar = true;
        }
      }
    }

    const delDiaActual = sustentaciones.filter(
      (s, idx) => s.fecha === fechaJuevesActiva && idx !== existenteIdx
    );

    if (delDiaActual.length >= MAX_SUSTENTACIONES_POR_DIA) {
      agregarToast(
        'warning',
        'Límite alcanzado (máx. 3 por día)',
        `El ${fechaJuevesActiva} ya tiene ${MAX_SUSTENTACIONES_POR_DIA} sustentaciones agendadas. Elige otra fecha o edita una existente.`
      );
      return false;
    }

    // Validación de cruce real: mismo ambiente a la misma hora
    const claveHoraNueva = normalizarClaveHorario(calHorario || '11:00 a.m.');
    const claveLugarNuevo = normalizarClaveNombre(
      calLugar.trim() || 'Auditorio de la Escuela de Ingeniería Industrial'
    );
    const choqueAmbiente = delDiaActual.find(
      (s) =>
        normalizarClaveHorario(s.horario || '11:00 a.m.') === claveHoraNueva &&
        normalizarClaveNombre(s.aulaOAuditorio || 'Auditorio de la Escuela de Ingeniería Industrial') ===
          claveLugarNuevo
    );
    if (choqueAmbiente) {
      agregarToast(
        'warning',
        'Cruce de ambiente y hora',
        `${calLugar.trim() || 'Auditorio'} ya está ocupado a las ${calHorario || '11:00 a.m.'} por ${choqueAmbiente.tesistaNombre}. Cambia el aula o la hora.`
      );
      return false;
    }

    // Validación de cruce de jurado/asesor simultáneo a la misma hora
    const docentesNuevos = [presFmt, secFmt, vocFmt, asesorFmt].filter(Boolean);
    const mismaHoraOtras = delDiaActual.filter(
      (s) => normalizarClaveHorario(s.horario || '11:00 a.m.') === claveHoraNueva
    );
    for (const otra of mismaHoraOtras) {
      const docentesOtra = [
        otra.juradoPresidente,
        otra.juradoSecretario,
        otra.juradoVocal,
        otra.asesor
      ].filter(Boolean);
      const repetido = docentesNuevos.find((dn) =>
        docentesOtra.some((do_) => coincideDocente(dn, do_))
      );
      if (repetido) {
        agregarToast(
          'warning',
          'Cruce de docente a la misma hora',
          `${repetido} ya está programado el ${fechaJuevesActiva} a las ${calHorario || '11:00 a.m.'} con ${otra.tesistaNombre}. Ajusta la hora para evitar cruces.`
        );
        return false;
      }
    }

    const registro: SustentacionJuevesItem = {
      id: existenteIdx >= 0 ? sustentaciones[existenteIdx].id : `jue-${Date.now()}`,
      fecha: fechaJuevesActiva,
      horario: calHorario || '11:00 a.m.',
      tesistaId: calTesistaId || (existenteIdx >= 0 ? sustentaciones[existenteIdx].tesistaId : undefined),
      tesistaNombre: t1Mayus,
      tesistaCodigo: calTesistaCodigo.trim(),
      tesistaCorreo: calTesistaCorreo.trim(),
      tesista2Nombre: t2Mayus,
      tesista2Codigo: calTesista2Codigo.trim() || undefined,
      tesista2Correo: calTesista2Correo.trim() || undefined,
      modalidadTrabajo: calModalidad,
      tituloTesis: tituloMayus,
      asesor: asesorFmt,
      juradoPresidente: presFmt,
      juradoSecretario: secFmt,
      juradoVocal: vocFmt,
      aulaOAuditorio: calLugar.trim() || 'Auditorio de la Escuela de Ingeniería Industrial',
      estado: 'Programada'
    };

    const nuevas = (
      existenteIdx >= 0
        ? sustentaciones.map((s, i) => (i === existenteIdx ? registro : s))
        : [...sustentaciones, registro]
    ).sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.id || '').localeCompare(a.id || ''));

    setSustentaciones(nuevas);
    setCalSustEditId(registro.id);
    await logisticaSecretariaService.saveSustentacionesJueves(nuevas);

    const tesistaIdSync = registro.tesistaId;
    if (tesistaIdSync) {
      const segActualizados = seguimientos.map((s) =>
        s.id === tesistaIdSync
          ? {
              ...s,
              tesistaNombre: t1Mayus || s.tesistaNombre,
              tesistaCorreo: calTesistaCorreo.trim() || s.tesistaCorreo,
              tesista2Nombre: t2Mayus,
              tesista2Codigo: calTesista2Codigo.trim() || s.tesista2Codigo,
              tesista2Correo: calTesista2Correo.trim() || undefined,
              modalidadTrabajo: calModalidad,
              tituloTesis: tituloMayus || s.tituloTesis,
              fechaSustentacionProgramada: fechaJuevesActiva,
              ubicacionFisica: registro.aulaOAuditorio,
              estacionActual: 4 as EstacionLogisticaId,
              asesor: asesorFmt,
              juradoPresidente: presFmt,
              juradoSecretario: secFmt,
              juradoVocal: vocFmt
            }
          : s
      );
      setSeguimientos(segActualizados);
      await logisticaSecretariaService.saveSeguimientos(segActualizados);
    }

    // Si el flyer activo corresponde a esta misma sustentación/tesista, actualizarlo y sincronizar correos al instante
    const coincideFlyerActual =
      Boolean(flyerDatosActivos) &&
      ((Boolean(registro.tesistaId) && tesistaDespachoActivoId === registro.tesistaId) ||
        tesistaDespachoActivoId === registro.id ||
        normalizarClaveNombre(flyerDatosActivos?.tesistaNombre) === claveT1);

    if (flyerDatosActivos && coincideFlyerActual) {
      setModalidadDespacho(calModalidad);
      if (plantillaCorreoActiva === 'jurados') {
        const nombresAct = [registro.juradoPresidente, registro.juradoSecretario, registro.juradoVocal, registro.asesor]
          .map((n) => String(n || '').trim())
          .filter(Boolean);
        const correosSync = directorioJurado
          .filter(
            (ing) =>
              ing.correo.includes('@') &&
              (ing.categoria === 'Copia Martes' ||
                nombresAct.some((nj) => coincideDocente(ing.nombre, nj)))
          )
          .map((ing) => ing.correo.trim().toLowerCase());
        setJuradoChecks(Array.from(new Set(correosSync)));
      }
      await regenerarFlyerDesdeDatos(
        {
          ...flyerDatosActivos,
          modalidad: calModalidad,
          tesistaNombre: registro.tesistaNombre,
          segundoBachiller: registro.tesista2Nombre || '',
          tituloTesis: registro.tituloTesis,
          fechaJueves: registro.fecha,
          horario: registro.horario,
          lugar: registro.aulaOAuditorio,
          asesor: registro.asesor,
          juradoPresidente: registro.juradoPresidente,
          juradoSecretario: registro.juradoSecretario,
          juradoVocal: registro.juradoVocal
        },
        true,
        calModalidad
      );
    }

    const totalDia = nuevas.filter((s) => s.fecha === fechaJuevesActiva).length;
    agregarToast(
      'success',
      fueReprogramacionSinDuplicar
        ? 'Fecha Reprogramada (sin duplicar)'
        : fueActualizacionSinDuplicar
        ? 'Reserva Actualizada (sin duplicar)'
        : 'Fecha Guardada',
      fueReprogramacionSinDuplicar
        ? `Se movió la reserva de ${registro.tesistaNombre} al ${fechaJuevesActiva} (${totalDia}/${MAX_SUSTENTACIONES_POR_DIA} cupos usados).`
        : `Sustentación agendada para el ${fechaJuevesActiva} (${totalDia}/${MAX_SUSTENTACIONES_POR_DIA} cupos usados).`
    );
    return true;
  };

  const handleEliminarSustentacionPorId = async (sustId: string, fechaIso: string) => {
    registrarPuntoRetroceso({
      esEliminacion: true,
      label: `Quitar sustentación del ${fechaIso}`,
      sustentaciones: [...sustentaciones]
    });
    const nuevas = sustentaciones.filter((s) => s.id !== sustId);
    setSustentaciones(nuevas);
    if (calSustEditId === sustId) {
      const restante = nuevas.find((s) => s.fecha === fechaIso);
      if (restante) cargarSustentacionEnFormulario(restante);
      else setCalSustEditId('');
    }
    await logisticaSecretariaService.saveSustentacionesJueves(nuevas);
    agregarToast('info', 'Sustentación quitada', `Se liberó un cupo del ${fechaIso}.`);
  };

  const conteosResultado = useMemo(() => {
    const c = { todos: seguimientos.length, pendiente: 0, aprobado: 0, desaprobado: 0 };
    seguimientos.forEach((s) => {
      const r1 = s.resultadoTesista1 || 'pendiente';
      const r2 = s.tesista2Nombre ? s.resultadoTesista2 || 'pendiente' : null;
      if (r1 === 'desaprobado' || r2 === 'desaprobado') c.desaprobado += 1;
      else if (r1 === 'aprobado' && (!r2 || r2 === 'aprobado')) c.aprobado += 1;
      else c.pendiente += 1;
    });
    return c;
  }, [seguimientos]);

  const seguimientosFiltrados = useMemo(() => {
    return seguimientos.filter((s) => {
      if (filtroResultado !== 'todos') {
        const r1 = s.resultadoTesista1 || 'pendiente';
        const r2 = s.tesista2Nombre ? s.resultadoTesista2 || 'pendiente' : null;
        if (filtroResultado === 'desaprobado' && r1 !== 'desaprobado' && r2 !== 'desaprobado') return false;
        if (filtroResultado === 'aprobado' && !(r1 === 'aprobado' && (!r2 || r2 === 'aprobado'))) return false;
        if (
          filtroResultado === 'pendiente' &&
          (r1 === 'desaprobado' || r2 === 'desaprobado' || (r1 === 'aprobado' && (!r2 || r2 === 'aprobado')))
        ) {
          return false;
        }
      }
      if (!busquedaSeg.trim()) return true;
      const q = busquedaSeg.toLowerCase();
      return (
        s.tesistaNombre.toLowerCase().includes(q) ||
        (s.tesista2Nombre || '').toLowerCase().includes(q) ||
        (s.tesistaTelefono || '').toLowerCase().includes(q) ||
        (s.tesista2Telefono || '').toLowerCase().includes(q) ||
        s.tesistaCorreo.toLowerCase().includes(q) ||
        (s.tesista2Correo || '').toLowerCase().includes(q) ||
        s.tituloTesis.toLowerCase().includes(q) ||
        s.asesor.toLowerCase().includes(q)
      );
    });
  }, [seguimientos, busquedaSeg, filtroResultado]);

  const nombresMeses = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const diasDelMes = useMemo(() => {
    const primerDiaSemana = new Date(anioCalendario, mesCalendario, 1).getDay();
    const totalDias = new Date(anioCalendario, mesCalendario + 1, 0).getDate();
    const celdas: { dia: number | null; fechaIso: string; esJueves: boolean }[] = [];
    for (let i = 0; i < primerDiaSemana; i++) {
      celdas.push({ dia: null, fechaIso: '', esJueves: false });
    }
    for (let d = 1; d <= totalDias; d++) {
      const dt = new Date(anioCalendario, mesCalendario, d);
      const iso = `${anioCalendario}-${String(mesCalendario + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      celdas.push({ dia: d, fechaIso: iso, esJueves: dt.getDay() === 4 });
    }
    return celdas;
  }, [anioCalendario, mesCalendario]);

  const correoYaVinculado = Boolean(emailStatus.senderEmail);

  return (
    <div className="space-y-5">
      {cloudSyncError && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Sin respaldo en la nube:</strong> {cloudSyncError} Tus cambios siguen en este navegador.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCloudSyncError('')}
            className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-[11px] font-bold cursor-pointer"
          >
            Entendido
          </button>
        </div>
      )}

      {/* Navegación Limpia: 4 Apartados Esenciales */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-2.5 shadow-sm space-y-2.5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            {
              id: 'hoy' as const,
              titulo: 'Hoy',
              subtitulo: 'Resumen del día',
              activo: tab === 'hoy',
              icon: <Sparkles className="w-4 h-4 shrink-0" />
            },
            {
              id: 'seguimiento' as const,
              titulo: `Tesistas (${seguimientos.length})`,
              subtitulo: 'Datos y resultados',
              activo: tab === 'seguimiento',
              icon: <ClipboardList className="w-4 h-4 shrink-0" />
            },
            {
              id: 'calendario' as const,
              titulo: 'Jueves y Flyers',
              subtitulo: 'Agendar y flyers',
              activo: tab === 'despacho' || tab === 'calendario',
              icon: <Calendar className="w-4 h-4 shrink-0" />
            },
            {
              id: 'instrucciones' as const,
              titulo: 'Guías y FAQ',
              subtitulo: 'Pasos y respuestas',
              activo: tab === 'instrucciones',
              icon: <Edit3 className="w-4 h-4 shrink-0" />
            }
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`group flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-left transition-all cursor-pointer border ${
                item.activo
                  ? 'bg-[#082F64] text-white border-[#082F64] shadow-sm'
                  : 'bg-slate-50/70 text-slate-700 border-transparent hover:bg-blue-50/70 hover:border-blue-200'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  item.activo
                    ? 'bg-white/15 text-amber-300'
                    : 'bg-white text-[#082F64] shadow-2xs group-hover:bg-blue-100/70'
                }`}
              >
                {item.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold truncate">{item.titulo}</span>
                </div>
                <div
                  className={`text-[10px] truncate mt-0.5 ${
                    item.activo ? 'text-blue-200' : 'text-slate-500'
                  }`}
                >
                  {item.subtitulo}
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Barra de ubicación actual: siempre sabes exactamente dónde estás y qué hacer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-slate-50 via-blue-50/40 to-slate-50 border border-slate-200/70 text-xs">
          <div className="text-slate-600">
            {tab === 'hoy' && (
              <span>
                <strong className="text-slate-900">Vista Hoy:</strong> Sustentaciones próximas y resumen rápido del día.
              </span>
            )}
            {tab === 'seguimiento' && (
              <span>
                <strong className="text-slate-900">
                  {subTabTesistas === 'docentes'
                    ? 'Docentes y Jurados:'
                    : 'Padrón de Tesistas:'}
                </strong>{' '}
                {subTabTesistas === 'docentes'
                  ? 'Edita nombres, correos o celulares de ingenieros y se actualizarán automáticamente en todo el sistema.'
                  : 'Registra datos del tesista (1 o 2 en pareja), jurados y marca quién aprobó o desaprobó.'}
              </span>
            )}
            {(tab === 'despacho' || tab === 'calendario') && (
              <span>
                <strong className="text-slate-900">
                  {tab === 'despacho' ? 'Jueves y Flyers → Flyer y Correos:' : 'Jueves y Flyers → Agenda de Jueves:'}
                </strong>{' '}
                {tab === 'despacho'
                  ? 'Genera el flyer oficial y envía los correos pre-redactados para Jurados, Tesistas y WhatsApp.'
                  : 'Elige un jueves del calendario para programar una sustentación (hasta 3 por día).'}
              </span>
            )}
            {tab === 'instrucciones' && (
              <span>
                <strong className="text-slate-900">Guías y Preguntas Oficiales:</strong> Edita los pasos del trámite y preguntas frecuentes que ven los alumnos.
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'seguimiento' && (
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setSubTabTesistas('padron')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                    subTabTesistas === 'padron'
                      ? 'bg-[#082F64] text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>1. Padrón de Tesistas</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTabTesistas('docentes')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                    subTabTesistas === 'docentes'
                      ? 'bg-[#082F64] text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>2. Docentes y Jurados ({directorioJurado.length})</span>
                </button>
              </div>
            )}

            {(tab === 'despacho' || tab === 'calendario') && (
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setTab('calendario')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                    tab === 'calendario'
                      ? 'bg-[#082F64] text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>1. Agenda Jueves</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('despacho')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                    tab === 'despacho'
                      ? 'bg-[#082F64] text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>2. Flyer y Correos</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Aviso flotante temporal (8 s) solo cuando realmente se elimina algo */}
      {undoTemporal && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-700 text-xs animate-in fade-in">
          <span className="font-medium text-slate-200 max-w-xs truncate">
            {undoTemporal.label}
          </span>
          <button
            type="button"
            onClick={handleDeshacer}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold cursor-pointer transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Deshacer</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (undoTimerRef.current !== null) {
                window.clearTimeout(undoTimerRef.current);
                undoTimerRef.current = null;
              }
              setUndoTemporal(null);
            }}
            aria-label="Cerrar aviso"
            className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* =====================================================================
          0. PORTADA "HOY": RESUMEN LIMPIO DEL DÍA
         ===================================================================== */}
      {tab === 'hoy' && (
        <SecretariaHoyTab
          seguimientos={seguimientos}
          sustentaciones={sustentaciones}
          pushStats={pushStats}
          onPrepararJueves={(seg, sust) => {
            if (seg) {
              prepararDespachoParaTesistaYJurado(seg, sust?.fecha, sust?.horario, sust?.aulaOAuditorio);
            } else if (sust) {
              prepararDespachoParaTesistaYJurado(
                {
                  id: sust.tesistaId || sust.id,
                  codigoMatricula: sust.tesistaCodigo || '',
                  tesistaNombre: sust.tesistaNombre,
                  tesistaCorreo: sust.tesistaCorreo || '',
                  tesista2Nombre: sust.tesista2Nombre,
                  tesista2Codigo: sust.tesista2Codigo,
                  tesista2Correo: sust.tesista2Correo,
                  modalidadTrabajo: sust.modalidadTrabajo || 'tesis',
                  tituloTesis: sust.tituloTesis,
                  lineaInvestigacion: 'Ingeniería Industrial',
                  asesor: sust.asesor || '',
                  juradoPresidente: sust.juradoPresidente,
                  juradoSecretario: sust.juradoSecretario,
                  juradoVocal: sust.juradoVocal,
                  estacionActual: 4,
                  fechaIngresoEstacion: sust.fecha,
                  fechaInicioTramite: sust.fecha,
                  ubicacionFisica: sust.aulaOAuditorio,
                  esCuelloBotellaExterno: false,
                  notasSecretaria: '',
                  fechaSustentacionProgramada: sust.fecha,
                  requisitosFisicos: {
                    futFisico: true,
                    voucherTupa: true,
                    reporteTurnitin: true,
                    constanciaPracticas: true,
                    resolucionProyecto: true,
                    tresBorradoresJurado: true
                  }
                },
                sust.fecha,
                sust.horario,
                sust.aulaOAuditorio
              );
            } else {
              setTab('despacho');
            }
          }}
          onIrATramitesConFiltro={(f) => {
            setFiltroResultado(f);
            setTab('seguimiento');
          }}
          onIrAAgenda={() => setTab('calendario')}
          onActivarPushSecretaria={handleActivarPushSecretaria}
        />
      )}

      {/* =====================================================================
          2. GUÍAS Y PREGUNTAS FRECUENTES UNIFICADAS (SIN SALIR DEL PANEL)
         ===================================================================== */}
      {tab === 'instrucciones' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/80 p-1.5 rounded-xl border border-slate-200 w-fit">
            <button
              type="button"
              onClick={() => setSubTabGuias('pasos')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${subTabGuias === 'pasos' ? 'bg-white text-[#082F64] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              Pasos del Trámite
            </button>
            <button
              type="button"
              onClick={() => setSubTabGuias('faqs')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${subTabGuias === 'faqs' ? 'bg-white text-[#082F64] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              Preguntas Frecuentes (Respuestas Oficiales)
            </button>
          </div>

          {subTabGuias === 'pasos' ? (
            <InstruccionesSustentacionPage
              modoEdicionSecretaria={true}
              onIrAJuevesSecretaria={() => setTab('calendario')}
            />
          ) : (
            <PreguntasFrecuentesPage />
          )}
        </div>
      )}

      {/* =====================================================================
          1. TESISTAS (PADRÓN + ESPACIO DEDICADO PARA DOCENTES Y JURADOS)
         ===================================================================== */}
      {tab === 'seguimiento' && subTabTesistas === 'docentes' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Directorio de Docentes y Jurados ({directorioJurado.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Cualquier cambio en el nombre o correo se actualiza automáticamente en Tesistas, Agenda, Flyers y Correos.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busquedaDocentesDir}
                  onChange={(e) => setBusquedaDocentesDir(e.target.value)}
                  placeholder="Buscar ingeniero o correo..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs focus:bg-white focus:outline-hidden focus:border-[#082F64]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t border-slate-100 items-end">
              <div className="md:col-span-5">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Agregar nuevo ingeniero (Nombres):
                </label>
                <input
                  type="text"
                  value={nuevoIngNombre}
                  onChange={(e) => setNuevoIngNombre(e.target.value)}
                  onBlur={(e) => setNuevoIngNombre(formatearNombreDocenteTitleCase(e.target.value))}
                  placeholder="Ej. Ms. Juan Pérez López"
                  className="w-full p-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                />
              </div>
              <div className="md:col-span-5">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Correo (opcional):
                </label>
                <EmailDomainInput
                  value={nuevoIngCorreo}
                  onChange={setNuevoIngCorreo}
                  placeholder="usuario"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="button"
                  disabled={!nuevoIngNombre.trim() && !nuevoIngCorreo.trim()}
                  onClick={async () => {
                    await handleAgregarIngenieroDesdeSelector({
                      nombre: nuevoIngNombre,
                      correo: nuevoIngCorreo
                    });
                    setNuevoIngNombre('');
                    setNuevoIngCorreo('');
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-amber-300" />
                  <span>Agregar</span>
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#082F64] text-white text-[11px] uppercase tracking-wider">
                    <th className="py-3 px-4 font-extrabold">Docente / Personal</th>
                    <th className="py-3 px-4 font-extrabold">Correo Institucional / Personal</th>
                    <th className="py-3 px-4 font-extrabold text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {[...directorioJurado]
                    .sort((a, b) => {
                      const aFija = a.categoria === 'Copia Martes' ? 0 : 1;
                      const bFija = b.categoria === 'Copia Martes' ? 0 : 1;
                      if (aFija !== bFija) return aFija - bFija;
                      return a.nombre.localeCompare(b.nombre, 'es');
                    })
                    .filter((ing) => {
                      const q = normalizarNombreDocente(busquedaDocentesDir);
                      if (!q) return true;
                      return (
                        normalizarNombreDocente(ing.nombre).includes(q) ||
                        (ing.correo || '').toLowerCase().includes(q)
                      );
                    })
                    .map((ing) => {
                      const enEdicion = editIngId === ing.id;
                      return (
                        <tr key={ing.id} className={enEdicion ? 'bg-blue-50/60' : 'hover:bg-slate-50/70'}>
                          <td className="py-3 px-4 align-middle">
                            {enEdicion ? (
                              <input
                                type="text"
                                value={editIngNombre}
                                onChange={(e) => setEditIngNombre(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white font-bold text-slate-900 text-xs"
                              />
                            ) : (
                              <div className="font-bold text-slate-900">{ing.nombre}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 align-middle">
                            {enEdicion ? (
                              <EmailDomainInput
                                value={editIngCorreo}
                                onChange={setEditIngCorreo}
                                placeholder="usuario"
                              />
                            ) : ing.correo ? (
                              <span className="font-mono text-emerald-700 font-semibold">
                                {ing.correo}
                              </span>
                            ) : (
                              <span className="text-amber-600 italic">Sin correo</span>
                            )}
                          </td>
                          <td className="py-3 px-4 align-middle text-right">
                            {enEdicion ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleGuardarEdicionDocenteGlobal(ing)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Guardar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditIngId('')}
                                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 font-semibold text-xs cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditIngId(ing.id);
                                    setEditIngNombre(ing.nombre);
                                    setEditIngCorreo(ing.correo || '');
                                    setEditIngTelefono(normalizarCelularPeru(ing.telefono || ''));
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-[#082F64] font-bold text-xs cursor-pointer"
                                  title="Editar docente en todo el sistema"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmarEliminar({
                                      tipo: 'jurado',
                                      id: ing.id,
                                      nombre: ing.nombre,
                                      correo: ing.correo
                                    })
                                  }
                                  className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                                  title="Eliminar docente"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          1. MATRIZ DE TRABAJO INTERACTIVA (ZERO-LEARNING CURVE · SEMÁFORO + 1 CLIC)
         ===================================================================== */}
      {tab === 'seguimiento' && subTabTesistas === 'padron' && (
        <div className="space-y-4">
          {/* Barra de Control Rápido: Buscador + Semáforos de Estado + Selector Matriz/Tarjetas + Nuevo */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[240px] flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busquedaSeg}
                  onChange={(e) => setBusquedaSeg(e.target.value)}
                  placeholder="Buscar tesista, celular, correo o título..."
                  className="w-full pl-10 pr-8 py-2.5 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#082F64] focus:outline-hidden font-medium"
                />
                {busquedaSeg && (
                  <button
                    type="button"
                    onClick={() => setBusquedaSeg('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Filtros rápidos por Resultado de Sustentación */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFiltroResultado('todos')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${filtroResultado === 'todos'
                    ? 'bg-[#082F64] text-white border-[#082F64]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                >
                  Todos ({conteosResultado.todos})
                </button>
                <button
                  type="button"
                  onClick={() => setFiltroResultado('pendiente')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${filtroResultado === 'pendiente'
                    ? 'bg-slate-800 text-white border-slate-800 shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                >
                  Pendiente ({conteosResultado.pendiente})
                </button>
                <button
                  type="button"
                  onClick={() => setFiltroResultado('aprobado')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${filtroResultado === 'aprobado'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                    : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                    }`}
                >
                  ✓ Aprobados ({conteosResultado.aprobado})
                </button>
                <button
                  type="button"
                  onClick={() => setFiltroResultado('desaprobado')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${filtroResultado === 'desaprobado'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                    : 'bg-rose-50 text-rose-900 border-rose-200 hover:bg-rose-100'
                    }`}
                >
                  ✕ Desaprobados ({conteosResultado.desaprobado})
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => abrirModalSeguimiento()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] text-white text-xs font-bold shadow-xs cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4 text-amber-300" />
                <span>{hayBorradorGuardado ? 'Continuar borrador' : 'Nuevo Tesista'}</span>
              </button>
            </div>
          </div>

          {/* TABLA ÚNICA Y LIMPIA DE TRÁMITES (SIN VISTAS DUPLICADAS) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#082F64] text-white text-[11px] uppercase tracking-wider">
                    <th className="py-3 px-3.5 font-extrabold">Tesista / Celular</th>
                    <th className="py-3 px-3.5 font-extrabold min-w-[240px]">Trabajo y Jurado</th>
                    <th className="py-3 px-3.5 font-extrabold min-w-[250px]">Resultado Sustentación</th>
                    <th className="py-3 px-3.5 font-extrabold text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {seguimientosFiltrados.map((item, idxFila) => {
                    const guardadoAhora = guardadoRecienteId === item.id;
                    const tienePareja = Boolean(item.tesista2Nombre?.trim());
                    const res1: ResultadoSustentacionId = item.resultadoTesista1 || 'pendiente';
                    const res2: ResultadoSustentacionId = item.resultadoTesista2 || 'pendiente';
                    const hayDesaprobado = res1 === 'desaprobado' || (tienePareja && res2 === 'desaprobado');
                    const todosAprobados = tienePareja
                      ? res1 === 'aprobado' && res2 === 'aprobado'
                      : res1 === 'aprobado';
                    const rowAccent = hayDesaprobado
                      ? 'border-l-4 border-l-rose-500'
                      : todosAprobados
                        ? 'border-l-4 border-l-emerald-500'
                        : 'border-l-4 border-l-transparent';

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-blue-50/30 transition-colors ${rowAccent}`}
                      >
                        {/* Columna 1: Tesista(s) + Celular +51 y Correo (soporta 1 o 2 tesistas en pareja) */}
                        <td className="py-3.5 px-3.5 align-top">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-slate-900 text-xs leading-snug">
                              {item.tesistaNombre}
                            </span>
                            {item.tesista2Nombre && (
                              <span className="px-1.5 py-0.5 rounded-md bg-sky-100 text-sky-900 text-[9px] font-black uppercase">
                                2 Tesistas
                              </span>
                            )}
                          </div>
                          {item.tesistaTelefono && (
                            <a
                              href={`https://wa.me/51${normalizarCelularPeru(item.tesistaTelefono)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir WhatsApp"
                              className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 font-mono font-bold text-[11px] text-emerald-800 transition-colors"
                            >
                              <Phone className="w-3 h-3 shrink-0" />
                              <span>{formatearCelularPeru(item.tesistaTelefono)}</span>
                            </a>
                          )}
                          <div className="text-[11px] font-mono text-slate-500 truncate max-w-[180px] mt-0.5">
                            {item.tesistaCorreo}
                          </div>

                          {item.tesista2Nombre && (
                            <div className="mt-2 pt-2 border-t border-slate-100">
                              <div className="font-bold text-slate-800 text-xs leading-snug">
                                {item.tesista2Nombre}
                              </div>
                              {item.tesista2Telefono && (
                                <a
                                  href={`https://wa.me/51${normalizarCelularPeru(item.tesista2Telefono)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Abrir WhatsApp"
                                  className="mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 font-mono font-bold text-[10px] text-emerald-800 transition-colors"
                                >
                                  <Phone className="w-2.5 h-2.5 shrink-0" />
                                  <span>{formatearCelularPeru(item.tesista2Telefono)}</span>
                                </a>
                              )}
                              {item.tesista2Correo && (
                                <div className="text-[11px] font-mono text-slate-500 truncate max-w-[180px] mt-0.5">
                                  {item.tesista2Correo}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Columna 2: Título + Modalidad + Jurado compacto */}
                        <td className="py-3.5 px-3.5 align-top max-w-sm">
                          <div className="mb-1">
                            <span
                              className={`inline-flex px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide ${
                                item.modalidadTrabajo === 'suficiencia'
                                  ? 'bg-violet-100 text-violet-900'
                                  : 'bg-blue-50 text-[#082F64]'
                              }`}
                            >
                              {item.modalidadTrabajo === 'suficiencia'
                                ? 'Suficiencia Profesional'
                                : 'Trabajo de Tesis'}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate-800 line-clamp-2 leading-snug">
                            {item.tituloTesis}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1 text-[10px] text-slate-600">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 truncate max-w-[140px]">
                              <strong>J1:</strong> {item.juradoPresidente}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 truncate max-w-[140px]">
                              <strong>J2:</strong> {item.juradoSecretario}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 truncate max-w-[140px]">
                              <strong>J3:</strong> {item.juradoVocal}
                            </span>
                            {item.asesor && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#082F64] truncate max-w-[160px]">
                                <strong>Asesor:</strong> {item.asesor}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Columna 4: Resultado de Sustentación por Tesista (1 o 2 tesistas) */}
                        <td className="py-3.5 px-3.5 align-top">
                          <div className="space-y-2">
                            {/* Tesista 1 */}
                            <div className="space-y-1">
                              {tienePareja && (
                                <div className="text-[10px] font-bold text-slate-600 truncate max-w-[235px]">
                                  1. {nombreCortoTesista(item.tesistaNombre)}
                                </div>
                              )}
                              <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                                {(
                                  [
                                    { id: 'pendiente', label: 'Pendiente', active: 'bg-white text-slate-800 shadow-2xs ring-1 ring-slate-300' },
                                    { id: 'aprobado', label: '✓ Aprobó', active: 'bg-emerald-600 text-white shadow-2xs' },
                                    { id: 'desaprobado', label: '✕ Desaprobó', active: 'bg-rose-600 text-white shadow-2xs' }
                                  ] as { id: ResultadoSustentacionId; label: string; active: string }[]
                                ).map((op) => (
                                  <button
                                    key={op.id}
                                    type="button"
                                    onClick={() => handleCambiarResultadoSustentacion(item.id, 1, op.id)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer ${
                                      res1 === op.id
                                        ? op.active
                                        : 'text-slate-500 hover:text-slate-800 hover:bg-white/60'
                                    }`}
                                  >
                                    {op.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* Tesista 2 (cuando la tesis es en pareja) */}
                            {tienePareja && (
                              <div className="space-y-1 pt-1.5 border-t border-slate-100">
                                <div className="text-[10px] font-bold text-sky-900 truncate max-w-[235px]">
                                  2. {nombreCortoTesista(item.tesista2Nombre || '')}
                                </div>
                                <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                                  {(
                                    [
                                      { id: 'pendiente', label: 'Pendiente', active: 'bg-white text-slate-800 shadow-2xs ring-1 ring-slate-300' },
                                      { id: 'aprobado', label: '✓ Aprobó', active: 'bg-emerald-600 text-white shadow-2xs' },
                                      { id: 'desaprobado', label: '✕ Desaprobó', active: 'bg-rose-600 text-white shadow-2xs' }
                                    ] as { id: ResultadoSustentacionId; label: string; active: string }[]
                                  ).map((op) => (
                                    <button
                                      key={op.id}
                                      type="button"
                                      onClick={() => handleCambiarResultadoSustentacion(item.id, 2, op.id)}
                                      className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer ${
                                        res2 === op.id
                                          ? op.active
                                          : 'text-slate-500 hover:text-slate-800 hover:bg-white/60'
                                      }`}
                                    >
                                      {op.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Resumen automático en pareja + confirmación de guardado */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              {tienePareja && (res1 !== 'pendiente' || res2 !== 'pendiente') && (
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                                    res1 === 'aprobado' && res2 === 'aprobado'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : res1 === 'desaprobado' && res2 === 'desaprobado'
                                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                                        : 'bg-amber-50 text-amber-900 border-amber-200'
                                  }`}
                                >
                                  {res1 === 'aprobado' && res2 === 'aprobado'
                                    ? '✓ Ambos aprobaron'
                                    : res1 === 'desaprobado' && res2 === 'desaprobado'
                                      ? '✕ Ambos desaprobaron'
                                      : (res1 === 'aprobado' && res2 === 'desaprobado') ||
                                          (res1 === 'desaprobado' && res2 === 'aprobado')
                                        ? '⚠ Solo 1 aprobó'
                                        : 'Resultado parcial'}
                                </span>
                              )}
                              {guardadoAhora && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold">
                                  ✓ Guardado
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Columna 6: Botones Grandes de Acción Rápida */}
                        <td className="py-3.5 px-3.5 align-top text-right">
                          <div className="flex flex-col gap-1.5 items-end">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  cargarTesistaEnCalendario(item.id);
                                  setTab('calendario');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold cursor-pointer"
                                title="Programar Jueves 11:00 - 1:00"
                              >
                                <Calendar className="w-3.5 h-3.5 text-[#082F64]" />
                                <span>{item.fechaSustentacionProgramada || 'Jueves'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => prepararDespachoParaTesistaYJurado(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold cursor-pointer"
                                title="Preparar Flyer y Correos"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Flyer</span>
                              </button>

                              {(res1 === 'aprobado' || res2 === 'aprobado') && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    prepararDespachoParaTesistaYJurado(
                                      item,
                                      undefined,
                                      undefined,
                                      undefined,
                                      'agradecimiento'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer"
                                  title="Crear Flyer de Agradecimiento para Facebook (con foto)"
                                >
                                  <Award className="w-3.5 h-3.5 text-amber-300" />
                                  <span>Felicitación</span>
                                </button>
                              )}

                              <div
                                className="relative"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMenuTesistaAbiertoId((prev) =>
                                      prev === item.id ? null : item.id
                                    )
                                  }
                                  className={`p-1.5 rounded-xl border cursor-pointer transition-colors ${
                                    menuTesistaAbiertoId === item.id
                                      ? 'bg-slate-100 border-slate-300 text-slate-900'
                                      : 'border-slate-200 hover:bg-slate-100 text-slate-500'
                                  }`}
                                  title="Más opciones (Editar / Eliminar)"
                                  aria-label="Más opciones"
                                >
                                  <MoreVertical className="w-4 h-4" />
                                </button>

                                {menuTesistaAbiertoId === item.id && (
                                  <div
                                    className={`absolute right-0 z-30 w-36 rounded-xl bg-white border border-slate-200 shadow-lg py-1 text-left ${
                                      idxFila >= seguimientosFiltrados.length - 2 &&
                                      seguimientosFiltrados.length > 2
                                        ? 'bottom-full mb-1.5'
                                        : 'top-full mt-1.5'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMenuTesistaAbiertoId(null);
                                        abrirModalSeguimiento(item);
                                      }}
                                      className="w-full px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                                    >
                                      <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                                      <span>Editar</span>
                                    </button>
                                    <div className="my-1 border-t border-slate-100" />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMenuTesistaAbiertoId(null);
                                        setConfirmarEliminar({
                                          tipo: 'tesista',
                                          id: item.id,
                                          nombre: item.tesistaNombre,
                                          correo: item.tesistaCorreo
                                        });
                                      }}
                                      className="w-full px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Eliminar</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pie discreto del padrón: Exportar a Excel + Limpiar padrón */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-400">
              Total registrado en el padrón: <strong className="text-slate-600">{seguimientos.length}</strong>{' '}
              {seguimientos.length === 1 ? 'expediente' : 'expedientes'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportarPadronExcel}
                disabled={seguimientos.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-emerald-900 border border-emerald-200 text-xs font-bold cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700" />
                <span>Exportar padrón a Excel</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmarLimpiarPadron(true)}
                disabled={seguimientos.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-rose-50 disabled:opacity-40 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpiar padrón</span>
              </button>
            </div>
          </div>

          {/* Modal de confirmación segura para limpiar todo el padrón */}
          {confirmarLimpiarPadron && (
            <div
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
              onClick={() => setConfirmarLimpiarPadron(false)}
            >
              <div
                className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4 text-left"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-extrabold text-slate-900">
                      ⚠️ ¿Estás seguro(a) de limpiar todo el padrón?
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Se eliminarán los <strong>{seguimientos.length} expedientes</strong> del padrón actual. Te recomendamos descargar el respaldo en Excel antes de vaciarlo.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleExportarPadronExcel}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exportar Excel primero</span>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmarLimpiarPadron(false)}
                      className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmarLimpiarPadron}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
                    >
                      Sí, limpiar todo
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          2. ENVIAR FLYERS Y CORREOS (SECUENCIA SIMPLE 1 -> 2 -> 3 + TUERCA ⚙️)
         ===================================================================== */}
      {tab === 'despacho' && (
        <div className="space-y-4">
          {/* Guía de Flujo Visual 1 -> 2 -> 3 + Tuerca Discreta de Correo */}
          {/* UNA SOLA CABECERA LIMPIA: Selector desplegable de sustentación + ajuste discreto de correo */}
          <div className="bg-gradient-to-r from-[#082F64] to-[#0C4D96] rounded-2xl p-4 text-white shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black text-amber-300 uppercase tracking-wider">
                  Preparar Jueves en 1 Clic
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-bold text-blue-100">
                  {sustentaciones.length} {sustentaciones.length === 1 ? 'agendada' : 'agendadas'}
                </span>
              </div>
              <div className="text-xs text-blue-100 mt-0.5">
                Elige un tesista agendado para armar su flyer oficial, marcar jurados y copias automáticamente y dejar listo WhatsApp.
              </div>
            </div>

            <div className="flex items-center gap-2 w-full lg:w-auto lg:min-w-[360px]">
              {(() => {
                const sustentacionesOrdenadas = [...sustentaciones].sort((a, b) =>
                  b.fecha.localeCompare(a.fecha)
                );
                const sustActivaId =
                  sustentacionesOrdenadas.find(
                    (su) =>
                      (Boolean(tesistaDespachoActivoId) &&
                        (su.tesistaId === tesistaDespachoActivoId || su.id === tesistaDespachoActivoId)) ||
                      (Boolean(flyerDatosActivos?.tesistaNombre) &&
                        normalizarClaveNombre(su.tesistaNombre) ===
                          normalizarClaveNombre(flyerDatosActivos?.tesistaNombre))
                  )?.id || '';

                const cargarSustentacionEnDespacho = (sustId: string) => {
                  const sust = sustentacionesOrdenadas.find((s) => s.id === sustId);
                  if (!sust) return;
                  const seg = seguimientos.find(
                    (s) =>
                      (Boolean(sust.tesistaId) && s.id === sust.tesistaId) ||
                      (Boolean(sust.tesistaCodigo) && s.codigoMatricula === sust.tesistaCodigo) ||
                      normalizarClaveNombre(s.tesistaNombre) === normalizarClaveNombre(sust.tesistaNombre)
                  );
                  prepararDespachoParaTesistaYJurado(
                    {
                      ...(seg || {
                        id: sust.tesistaId || sust.id,
                        codigoMatricula: sust.tesistaCodigo || '',
                        lineaInvestigacion: 'Ingeniería Industrial',
                        estacionActual: 4 as EstacionLogisticaId,
                        fechaIngresoEstacion: sust.fecha,
                        fechaInicioTramite: sust.fecha,
                        ubicacionFisica: sust.aulaOAuditorio,
                        esCuelloBotellaExterno: false,
                        notasSecretaria: '',
                        requisitosFisicos: {
                          futFisico: true,
                          voucherTupa: true,
                          reporteTurnitin: true,
                          constanciaPracticas: true,
                          resolucionProyecto: true,
                          tresBorradoresJurado: true
                        }
                      }),
                      tesistaNombre: seg?.tesistaNombre || sust.tesistaNombre || '',
                      tesistaCorreo: seg?.tesistaCorreo ?? sust.tesistaCorreo ?? '',
                      tesista2Nombre: seg ? seg.tesista2Nombre : sust.tesista2Nombre,
                      tesista2Codigo: seg ? seg.tesista2Codigo : sust.tesista2Codigo,
                      tesista2Correo: seg ? seg.tesista2Correo : sust.tesista2Correo,
                      modalidadTrabajo: seg?.modalidadTrabajo || sust.modalidadTrabajo || 'tesis',
                      tituloTesis: seg?.tituloTesis || sust.tituloTesis || '',
                      asesor: seg?.asesor || sust.asesor || '',
                      juradoPresidente: seg?.juradoPresidente || sust.juradoPresidente || '',
                      juradoSecretario: seg?.juradoSecretario || sust.juradoSecretario || '',
                      juradoVocal: seg?.juradoVocal || sust.juradoVocal || '',
                      fechaSustentacionProgramada: sust.fecha
                    },
                    sust.fecha,
                    sust.horario,
                    sust.aulaOAuditorio
                  );
                };

                return (
                  <div className="relative flex-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      aria-label="Seleccionar sustentación agendada"
                      value={sustActivaId}
                      onChange={(e) => {
                        if (e.target.value) cargarSustentacionEnDespacho(e.target.value);
                      }}
                      disabled={sustentacionesOrdenadas.length === 0}
                      className="w-full pl-8 pr-8 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black border border-amber-300 shadow-xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-white/60 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <option value="" className="bg-white text-slate-700 font-semibold">
                        {sustentacionesOrdenadas.length === 0
                          ? '— Aún no hay sustentaciones agendadas —'
                          : '— Elegir tesista agendado para armar flyer —'}
                      </option>
                      {sustentacionesOrdenadas.map((sust) => {
                        const segMatch = seguimientos.find(
                          (s) =>
                            (Boolean(sust.tesistaId) && s.id === sust.tesistaId) ||
                            normalizarClaveNombre(s.tesistaNombre) ===
                              normalizarClaveNombre(sust.tesistaNombre)
                        );
                        const nombreMostrar = (segMatch?.tesistaNombre || sust.tesistaNombre)
                          .split(' ')
                          .slice(0, 3)
                          .join(' ');
                        const parejaTag = segMatch?.tesista2Nombre || sust.tesista2Nombre ? ' (2 tesistas)' : '';
                        return (
                          <option
                            key={sust.id}
                            value={sust.id}
                            className="bg-white text-slate-900 font-semibold"
                          >
                            {sust.fecha} · {sust.horario} — {nombreMostrar}
                            {parejaTag}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                );
              })()}

              <button
                type="button"
                onClick={() => setModalCorreoAbierto(true)}
                title={`Remitente: ${emailStatus.senderEmail}`}
                className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!emailStatus.oauthConnected && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
              <div>
                <strong>
                  {emailStatus.oauthExpired
                    ? `El permiso de Google para ${emailStatus.oauthEmail || emailStatus.senderEmail} caducó:`
                    : emailStatus.serverTransportReady
                    ? `Envío listo (respaldo activo) · Remitente institucional: ${emailStatus.senderEmail}`
                    : 'Activa tu correo @unitru.edu.pe una sola vez:'}
                </strong>{' '}
                <span>
                  {emailStatus.oauthExpired
                    ? 'Pulsa el botón para renovar el permiso de tu cuenta @unitru.edu.pe en 1 clic y seguir enviando directo.'
                    : emailStatus.oauthConfigured
                    ? 'Pulsa el botón para dar permiso a tu cuenta @unitru.edu.pe y enviar directo desde aquí sin abrir Gmail.'
                    : 'Los avisos al celular ya funcionan; para enviar directo desde @unitru.edu.pe, falta cargar las credenciales de Google en el servidor.'}
                </span>
              </div>
              {emailStatus.oauthConfigured && (
                <button
                  type="button"
                  disabled={conectandoGoogleMail}
                  onClick={handleAutorizarCorreoGoogle}
                  className="px-3.5 py-2 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Mail className="w-3.5 h-3.5 text-amber-300" />
                  <span>
                    {conectandoGoogleMail
                      ? 'Abriendo...'
                      : emailStatus.oauthExpired
                      ? 'Reconectar mi @unitru.edu.pe (1 clic)'
                      : 'Autorizar mi @unitru.edu.pe (1 clic)'}
                  </span>
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* IZQUIERDA (8 cols): PASO 1 (SUBIR FLYER / ANUNCIO) Y PASO 3 (ENVIAR) */}
            <div className="lg:col-span-8 space-y-4">
              <form
                onSubmit={handleEnviarAnuncioYFlyer}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4 text-xs"
              >
                {/* Configuración global del Director de Escuela (plegable para evitar ediciones accidentales) */}
                <div className="px-3 py-2 rounded-2xl bg-slate-50 border border-slate-200 text-left space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 min-w-0">
                      <span className="font-bold text-slate-500">Director:</span>
                      <span className="font-extrabold text-slate-900 truncate">
                        {directorFlyerNombre || 'Ms. Angel Hernández Molina'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-500 truncate">
                        {directorFlyerCargo || 'Director (e) de Escuela de Ingeniería Industrial'}
                      </span>
                      {guardandoDirectorNube && (
                        <span className="text-[10px] font-semibold text-emerald-700">
                          (guardando…)
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (editandoDirector) {
                          persistirDirectorEnNube(directorFlyerNombre, directorFlyerCargo, true);
                          setEditandoDirector(false);
                        } else {
                          setEditandoDirector(true);
                        }
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-all shrink-0 ${
                        editandoDirector
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {editandoDirector ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Listo</span>
                        </>
                      ) : (
                        <>
                          <Edit3 className="w-3 h-3" />
                          <span>Cambiar Director</span>
                        </>
                      )}
                    </button>
                  </div>

                  {editandoDirector && (
                    <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-in fade-in">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">
                          Director de Escuela{' '}
                          <span className="font-normal text-emerald-700">
                            (se aplica a todos los flyers)
                          </span>
                        </label>
                        <input
                          type="text"
                          value={directorFlyerNombre}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDirectorFlyerNombre(val);
                            try {
                              localStorage.setItem('unt_flyer_director_nombre', val);
                            } catch {}
                            persistirDirectorEnNube(val, directorFlyerCargo, false);
                            if (flyerDatosActivos) {
                              regenerarFlyerDesdeDatos(
                                { ...flyerDatosActivos, directorNombre: val },
                                false
                              );
                            }
                          }}
                          onBlur={(e) => {
                            persistirDirectorEnNube(e.target.value, directorFlyerCargo, true);
                          }}
                          placeholder="Ej. Ms. Angel Hernández Molina"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#004AAD]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">
                          Cargo del Director
                        </label>
                        <input
                          type="text"
                          value={directorFlyerCargo}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDirectorFlyerCargo(val);
                            try {
                              localStorage.setItem('unt_flyer_director_cargo', val);
                            } catch {}
                            persistirDirectorEnNube(directorFlyerNombre, val, false);
                            if (flyerDatosActivos) {
                              regenerarFlyerDesdeDatos(
                                { ...flyerDatosActivos, directorCargo: val },
                                false
                              );
                            }
                          }}
                          onBlur={(e) => {
                            persistirDirectorEnNube(directorFlyerNombre, e.target.value, true);
                          }}
                          placeholder="Ej. Director (e) de Escuela de Ingeniería Industrial"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-[#004AAD]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Barra limpia de modos de Flyer: Invitación Normal · Reprogramación · Agradecimiento (Facebook) */}
                {flyerDatosActivos && (
                  <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-left">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setUltimaPublicacionFb(null);
                            regenerarFlyerDesdeDatos({ ...flyerDatosActivos, tipo: 'normal' }, true);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                            (flyerDatosActivos.tipo || 'normal') === 'normal'
                              ? 'bg-[#004AAD] text-white shadow-2xs'
                              : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          Invitación Normal
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUltimaPublicacionFb(null);
                            regenerarFlyerDesdeDatos({ ...flyerDatosActivos, tipo: 'reprogramacion' }, true);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                            flyerDatosActivos.tipo === 'reprogramacion'
                              ? 'bg-amber-500 text-slate-950 shadow-2xs'
                              : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          Reprogramación
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUltimaPublicacionFb(null);
                            regenerarFlyerDesdeDatos(
                              {
                                ...flyerDatosActivos,
                                tipo: 'agradecimiento',
                                generoBachiller:
                                  flyerDatosActivos.generoBachiller ||
                                  detectarGeneroPorNombre(flyerDatosActivos.tesistaNombre),
                                generoSegundoBachiller: flyerDatosActivos.segundoBachiller
                                  ? flyerDatosActivos.generoSegundoBachiller ||
                                    detectarGeneroPorNombre(flyerDatosActivos.segundoBachiller)
                                  : undefined,
                                fotoAgradecimientoDataUrl: fotoAgradecimientoUrl || undefined
                              },
                              false
                            );
                          }}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                            flyerDatosActivos.tipo === 'agradecimiento'
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                          }`}
                        >
                          <Award className="w-3.5 h-3.5" />
                          <span>Agradecimiento (Facebook)</span>
                        </button>

                        {flyerDatosActivos.tipo !== 'agradecimiento' && (
                          <>
                            <span className="text-slate-300 px-0.5">|</span>
                            <button
                              type="button"
                              onClick={() =>
                                sincronizarCambioFlyerConAgenda(
                                  flyerDatosActivos,
                                  { lugar: 'Auditorio de la Escuela de Ingeniería Industrial' },
                                  true
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border ${
                                flyerDatosActivos.lugar.toLowerCase().includes('auditorio')
                                  ? 'bg-blue-50 border-blue-300 text-[#082F64]'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              Auditorio
                            </button>
                            <select
                              aria-label="Seleccionar aula"
                              value={
                                AULAS_DISPONIBLES.includes(flyerDatosActivos.lugar as any)
                                  ? flyerDatosActivos.lugar
                                  : ''
                              }
                              onChange={(e) => {
                                if (!e.target.value) return;
                                sincronizarCambioFlyerConAgenda(
                                  flyerDatosActivos,
                                  { lugar: e.target.value },
                                  true
                                );
                              }}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border focus:outline-hidden ${
                                AULAS_DISPONIBLES.includes(flyerDatosActivos.lugar as any)
                                  ? 'bg-blue-50 border-blue-300 text-[#082F64]'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              <option value="">Aula ▾</option>
                              {AULAS_DISPONIBLES.map((aula) => (
                                <option key={aula} value={aula}>
                                  {aula}
                                </option>
                              ))}
                            </select>
                          </>
                        )}
                      </div>

                      {flyerDatosActivos.tipo !== 'agradecimiento' && (
                        <button
                          type="button"
                          onClick={() => setMostrarAjustesFlyer((v) => !v)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-600 cursor-pointer"
                        >
                          <Settings className="w-3 h-3" />
                          <span>{mostrarAjustesFlyer ? 'Ocultar' : 'Editar Fecha / Hora / Lugar'}</span>
                        </button>
                      )}
                    </div>

                    {/* Controles exclusivos del Flyer de Agradecimiento (foto circular + modalidad + género + fecha) */}
                    {flyerDatosActivos.tipo === 'agradecimiento' && (
                      <div className="pt-2.5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={fotoAgradecimientoInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleSubirFotoAgradecimiento}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => fotoAgradecimientoInputRef.current?.click()}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setArrastrandoFoto(true);
                            }}
                            onDragLeave={() => setArrastrandoFoto(false)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setArrastrandoFoto(false);
                              procesarArchivoFotoAgradecimiento(e.dataTransfer.files?.[0]);
                            }}
                            title="Subir, arrastrar o pegar foto (Ctrl + V)"
                            aria-label="Subir foto"
                            className={`w-12 h-11 rounded-xl border-2 border-dashed flex items-center justify-center cursor-pointer transition-all shrink-0 ${
                              arrastrandoFoto
                                ? 'bg-[#082F64] text-amber-300 border-[#082F64] scale-105 shadow-md'
                                : fotoAgradecimientoUrl
                                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-400'
                                  : 'bg-blue-50 hover:bg-[#082F64] text-[#082F64] hover:text-amber-300 border-[#082F64]/50'
                            }`}
                          >
                            <Upload className="w-6 h-6" />
                          </button>

                          <div className="flex items-center gap-1 bg-white px-1.5 py-0.5 rounded-lg border border-slate-200">
                            <span className="text-[10px] font-semibold text-slate-400 pr-0.5">Género:</span>
                            {!flyerDatosActivos.segundoBachiller ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGeneroBachiller('masculino');
                                    regenerarFlyerDesdeDatos(
                                      { ...flyerDatosActivos, tipo: 'agradecimiento', generoBachiller: 'masculino' },
                                      false
                                    );
                                    sincronizarGeneroOModalidadFlyer({ tesistaGenero: 'masculino' }).catch(() => {});
                                  }}
                                  className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer ${
                                    generoBachiller === 'masculino'
                                      ? 'bg-[#082F64] text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  Él
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGeneroBachiller('femenino');
                                    regenerarFlyerDesdeDatos(
                                      { ...flyerDatosActivos, tipo: 'agradecimiento', generoBachiller: 'femenino' },
                                      false
                                    );
                                    sincronizarGeneroOModalidadFlyer({ tesistaGenero: 'femenino' }).catch(() => {});
                                  }}
                                  className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer ${
                                    generoBachiller === 'femenino'
                                      ? 'bg-[#082F64] text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  Ella
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGeneroBachiller('masculino');
                                    setGeneroSegundoBachiller('masculino');
                                    regenerarFlyerDesdeDatos(
                                      {
                                        ...flyerDatosActivos,
                                        tipo: 'agradecimiento',
                                        generoBachiller: 'masculino',
                                        generoSegundoBachiller: 'masculino'
                                      },
                                      false
                                    );
                                    sincronizarGeneroOModalidadFlyer({
                                      tesistaGenero: 'masculino',
                                      tesista2Genero: 'masculino'
                                    }).catch(() => {});
                                  }}
                                  className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer ${
                                    !(generoBachiller === 'femenino' && generoSegundoBachiller === 'femenino')
                                      ? 'bg-[#082F64] text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  Los
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGeneroBachiller('femenino');
                                    setGeneroSegundoBachiller('femenino');
                                    regenerarFlyerDesdeDatos(
                                      {
                                        ...flyerDatosActivos,
                                        tipo: 'agradecimiento',
                                        generoBachiller: 'femenino',
                                        generoSegundoBachiller: 'femenino'
                                      },
                                      false
                                    );
                                    sincronizarGeneroOModalidadFlyer({
                                      tesistaGenero: 'femenino',
                                      tesista2Genero: 'femenino'
                                    }).catch(() => {});
                                  }}
                                  className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer ${
                                    generoBachiller === 'femenino' && generoSegundoBachiller === 'femenino'
                                      ? 'bg-[#082F64] text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  Las
                                </button>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-200">
                            <button
                              type="button"
                              onClick={() => {
                                setModalidadDespacho('tesis');
                                regenerarFlyerDesdeDatos(
                                  { ...flyerDatosActivos, tipo: 'agradecimiento', modalidad: 'tesis' },
                                  false,
                                  'tesis'
                                );
                                sincronizarGeneroOModalidadFlyer({ modalidadTrabajo: 'tesis' }).catch(() => {});
                              }}
                              className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer ${
                                modalidadDespacho === 'tesis'
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              Tesis
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setModalidadDespacho('suficiencia');
                                regenerarFlyerDesdeDatos(
                                  { ...flyerDatosActivos, tipo: 'agradecimiento', modalidad: 'suficiencia' },
                                  false,
                                  'suficiencia'
                                );
                                sincronizarGeneroOModalidadFlyer({ modalidadTrabajo: 'suficiencia' }).catch(() => {});
                              }}
                              className={`px-2 py-1 rounded-md text-[10px] font-extrabold cursor-pointer ${
                                modalidadDespacho === 'suficiencia'
                                  ? 'bg-violet-600 text-white'
                                  : 'text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              Suficiencia Prof.
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-slate-500">Fecha:</span>
                          <input
                            type="date"
                            value={flyerDatosActivos.fechaJueves}
                            onChange={(e) =>
                              regenerarFlyerDesdeDatos(
                                { ...flyerDatosActivos, tipo: 'agradecimiento', fechaJueves: e.target.value },
                                false
                              )
                            }
                            className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold"
                          />
                        </div>
                      </div>
                    )}

                    {mostrarAjustesFlyer && flyerDatosActivos.tipo !== 'agradecimiento' && (
                      <div className="pt-2.5 border-t border-slate-200/80 space-y-2 animate-in fade-in">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Día</label>
                            <input
                              type="date"
                              value={flyerDatosActivos.fechaJueves}
                              onChange={(e) =>
                                sincronizarCambioFlyerConAgenda(
                                  flyerDatosActivos,
                                  { fechaJueves: e.target.value },
                                  true
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Hora</label>
                            <input
                              type="text"
                              value={flyerDatosActivos.horario}
                              onChange={(e) =>
                                sincronizarCambioFlyerConAgenda(
                                  flyerDatosActivos,
                                  { horario: e.target.value },
                                  true
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Otro Lugar</label>
                            <input
                              type="text"
                              value={flyerDatosActivos.lugar}
                              onChange={(e) =>
                                sincronizarCambioFlyerConAgenda(
                                  flyerDatosActivos,
                                  { lugar: e.target.value },
                                  true
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Caja Grande y Amigable para Subir/Arrastrar el Flyer o Foto */}
                <div
                  onDragOver={(e) => {
                    if (flyerDatosActivos?.tipo === 'agradecimiento') {
                      e.preventDefault();
                      setArrastrandoFoto(true);
                    }
                  }}
                  onDragLeave={() => {
                    if (arrastrandoFoto) setArrastrandoFoto(false);
                  }}
                  onDrop={(e) => {
                    if (flyerDatosActivos?.tipo === 'agradecimiento') {
                      e.preventDefault();
                      setArrastrandoFoto(false);
                      procesarArchivoFotoAgradecimiento(e.dataTransfer.files?.[0]);
                    }
                  }}
                  className={`p-4 rounded-2xl border-2 border-dashed text-center space-y-3 transition-colors ${
                    arrastrandoFoto
                      ? 'border-[#082F64] bg-blue-100/60'
                      : 'border-blue-200 bg-blue-50/30'
                  }`}
                >
                  {!flyerPreview ? (
                    <label className="cursor-pointer block py-4 space-y-2">
                      <div className="w-12 h-12 rounded-2xl bg-[#082F64] text-amber-300 flex items-center justify-center mx-auto shadow-xs">
                        <ImageIcon className="w-6 h-6" />
                      </div>
                      <div className="text-sm font-bold text-slate-900">
                        Haz clic aquí para subir tu Flyer (Imagen PNG o JPG)
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleSubirFlyerImagen}
                        className="hidden"
                      />
                    </label>
                  ) : (
                    <div className="space-y-2">
                      <img
                        src={flyerPreview}
                        alt="Flyer cargado"
                        draggable={false}
                        onPointerDown={(e) => {
                          if (flyerDatosActivos?.tipo !== 'agradecimiento' || !fotoAgradecimientoUrl) return;
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const scaleCanvas = rect.width > 0 ? 1376 / rect.width : 2;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          dragEncuadreRef.current = {
                            activo: true,
                            startX: e.clientX,
                            startY: e.clientY,
                            origOx: fotoOffsetX,
                            origOy: fotoOffsetY,
                            scaleCanvas
                          };
                        }}
                        onPointerMove={(e) => {
                          if (!dragEncuadreRef.current.activo) return;
                          const { startX, startY, origOx, origOy, scaleCanvas } = dragEncuadreRef.current;
                          const nextOx = origOx + (e.clientX - startX) * scaleCanvas;
                          const nextOy = origOy + (e.clientY - startY) * scaleCanvas;
                          actualizarEncuadreFoto(nextOx, nextOy, fotoZoom);
                        }}
                        onPointerUp={() => {
                          dragEncuadreRef.current.activo = false;
                        }}
                        onPointerCancel={() => {
                          dragEncuadreRef.current.activo = false;
                        }}
                        onWheel={(e) => {
                          if (flyerDatosActivos?.tipo !== 'agradecimiento' || !fotoAgradecimientoUrl) return;
                          e.preventDefault();
                          const delta = e.deltaY < 0 ? 0.1 : -0.1;
                          actualizarEncuadreFoto(fotoOffsetX, fotoOffsetY, fotoZoom + delta);
                        }}
                        className={`w-full max-w-[780px] max-h-[600px] h-auto object-contain mx-auto rounded-xl border border-slate-200 shadow-sm select-none ${
                          flyerDatosActivos?.tipo === 'agradecimiento' && fotoAgradecimientoUrl
                            ? 'cursor-grab active:cursor-grabbing touch-none'
                            : ''
                        }`}
                      />
                      {flyerDatosActivos?.tipo === 'agradecimiento' && fotoAgradecimientoUrl && (
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-white border border-slate-200 shadow-2xs">
                          <button
                            type="button"
                            onClick={() => actualizarEncuadreFoto(fotoOffsetX, fotoOffsetY, fotoZoom - 0.15)}
                            title="Alejar"
                            aria-label="Alejar"
                            className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                          >
                            <ZoomOut className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="range"
                            min={1}
                            max={2.6}
                            step={0.05}
                            value={fotoZoom}
                            onChange={(e) =>
                              actualizarEncuadreFoto(fotoOffsetX, fotoOffsetY, parseFloat(e.target.value))
                            }
                            aria-label="Zoom"
                            className="w-28 sm:w-36 accent-[#082F64] cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => actualizarEncuadreFoto(fotoOffsetX, fotoOffsetY, fotoZoom + 0.15)}
                            title="Acercar"
                            aria-label="Acercar"
                            className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => actualizarEncuadreFoto(0, 0, 1)}
                            title="Restablecer encuadre"
                            aria-label="Restablecer encuadre"
                            className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-[#082F64] cursor-pointer border-l border-slate-200 pl-2"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <span className="font-mono text-[11px] text-slate-600">{flyerNombre}</span>
                        <a
                          href={flyerPreview}
                          download={flyerNombre || 'Flyer_Sustentacion_UNT.png'}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#082F64] hover:bg-[#0C4D96] text-white font-bold cursor-pointer"
                        >
                          <Download className="w-3 h-3 text-amber-300" />
                          <span>Descargar imagen</span>
                        </a>
                        <button
                          type="button"
                          disabled={publicandoFb}
                          onClick={handlePublicarEnFacebook}
                          title={
                            fbStatus.connected
                              ? `Publicar solo esta imagen en ${fbStatus.pageName}`
                              : 'Configura Page ID y Token en ⚙️ para subir directo a Facebook'
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1877F2] hover:bg-[#1565D8] disabled:opacity-50 text-white font-extrabold cursor-pointer shadow-2xs"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>
                            {publicandoFb
                              ? 'Subiendo a Facebook...'
                              : fbStatus.connected
                                ? 'Publicar en Facebook'
                                : 'Publicar en Facebook (API)'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            registrarPuntoRetroceso({
                              label: 'Quitar imagen del flyer',
                              flyerPreview,
                              flyerNombre
                            });
                            setFlyerPreview('');
                            setFlyerNombre('');
                            setUltimaPublicacionFb(null);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-100 text-rose-700 font-bold cursor-pointer"
                        >
                          Cambiar imagen
                        </button>
                      </div>
                      {ultimaPublicacionFb && (
                        <div className="mt-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Imagen publicada en {ultimaPublicacionFb.pageName}</span>
                          <a
                            href={ultimaPublicacionFb.postUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-[#1877F2] hover:underline"
                          >
                            <span>Ver publicación</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                  {generandoFlyer && (
                    <div className="text-xs font-bold text-[#082F64]">
                      Generando Flyer oficial de Ingeniería Industrial UNT...
                    </div>
                  )}
                </div>

                {flyerDatosActivos?.tipo === 'agradecimiento' ? (
                  <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-[#082F64] font-semibold">
                    Flyer exclusivo para Facebook (no se envía por correo).
                  </div>
                ) : (
                  <>
                {(whatsappDocentesTexto || mensajeChat.trim()) && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-900">
                      <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="font-bold">WhatsApp Docentes (formato oficial)</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const textoFinal = whatsappDocentesTexto || mensajeChat.trim();
                          navigator.clipboard?.writeText(textoFinal);
                          agregarToast('success', 'Texto copiado', 'Mensaje de WhatsApp Docentes copiado al portapapeles.');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-bold cursor-pointer"
                      >
                        Copiar texto
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const textoFinal = whatsappDocentesTexto || mensajeChat.trim();
                          navigator.clipboard?.writeText(textoFinal).catch(() => {});
                          window.open(
                            `https://web.whatsapp.com/send?text=${encodeURIComponent(textoFinal)}`,
                            '_blank',
                            'noopener,noreferrer'
                          );
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Abrir WhatsApp Web</span>
                      </button>
                      <a
                        href={`whatsapp://send?text=${encodeURIComponent(whatsappDocentesTexto || mensajeChat.trim())}`}
                        onClick={() => {
                          const textoFinal = whatsappDocentesTexto || mensajeChat.trim();
                          navigator.clipboard?.writeText(textoFinal).catch(() => {});
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#082F64] hover:bg-[#0C4D96] text-white font-bold inline-flex items-center gap-1"
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-amber-300" />
                        <span>Abrir WhatsApp Aplicación</span>
                      </a>
                    </div>
                  </div>
                )}

                {/* Selector de Plantilla Oficial según destinatario (Jurados vs Tesistas) y Modalidad */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-extrabold text-slate-600 mr-1">Mensaje para:</span>
                    <button
                      type="button"
                      onClick={() => aplicarPlantillaCorreo('jurados')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                        plantillaCorreoActiva === 'jurados'
                          ? 'bg-[#082F64] text-white shadow-2xs'
                          : 'bg-white text-slate-700 border border-slate-200 hover:bg-blue-50'
                      }`}
                    >
                      Correo a Jurados
                    </button>
                    <button
                      type="button"
                      onClick={() => aplicarPlantillaCorreo('tesistas')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                        plantillaCorreoActiva === 'tesistas'
                          ? 'bg-[#082F64] text-white shadow-2xs'
                          : 'bg-white text-slate-700 border border-slate-200 hover:bg-blue-50'
                      }`}
                    >
                      Correo a Tesista(s)
                    </button>
                  </div>

                  <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-200">
                    <button
                      type="button"
                      onClick={() => {
                        setModalidadDespacho('tesis');
                        if (flyerDatosActivos) {
                          regenerarFlyerDesdeDatos(
                            { ...flyerDatosActivos, modalidad: 'tesis' },
                            true,
                            'tesis',
                            plantillaCorreoActiva
                          );
                        } else {
                          aplicarPlantillaCorreo(plantillaCorreoActiva, flyerDatosActivos, 'tesis');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition-colors ${
                        modalidadDespacho === 'tesis'
                          ? 'bg-amber-400 text-slate-950'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Trabajo de Tesis
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModalidadDespacho('suficiencia');
                        if (flyerDatosActivos) {
                          regenerarFlyerDesdeDatos(
                            { ...flyerDatosActivos, modalidad: 'suficiencia' },
                            true,
                            'suficiencia',
                            plantillaCorreoActiva
                          );
                        } else {
                          aplicarPlantillaCorreo(plantillaCorreoActiva, flyerDatosActivos, 'suficiencia');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition-colors ${
                        modalidadDespacho === 'suficiencia'
                          ? 'bg-violet-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Suficiencia Prof.
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Asunto:</label>
                  <input
                    type="text"
                    required
                    value={asuntoChat}
                    onChange={(e) => setAsuntoChat(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white font-semibold"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="font-bold text-slate-700">Mensaje o Anuncio:</label>
                    <input
                      ref={adjuntoInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp"
                      onChange={handleAdjuntarDocumentos}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => adjuntoInputRef.current?.click()}
                      title="Adjuntar documento(s)"
                      aria-label="Adjuntar documento"
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-[#082F64] border border-slate-200 transition-colors cursor-pointer"
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>
                  </div>
                  <textarea
                    rows={8}
                    value={mensajeChat}
                    onChange={(e) => setMensajeChat(e.target.value)}
                    placeholder="Escribe o pega aquí el mensaje o anuncio..."
                    className="w-full p-3 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white leading-relaxed"
                  />

                  {/* Casilla Check [✓] para Documento Fijo Oficial de Colación (para Tesista) */}
                  <div
                    className={`mt-2.5 p-3 rounded-xl border transition-all flex flex-wrap items-center justify-between gap-2 ${
                      adjuntarColacionFijo
                        ? 'bg-emerald-50 border-emerald-300'
                        : 'bg-slate-50 border-slate-200 hover:border-blue-200'
                    }`}
                  >
                    <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={adjuntarColacionFijo}
                        onChange={(e) => setAdjuntarColacionFijo(e.target.checked)}
                        className="w-4 h-4 accent-emerald-600 rounded cursor-pointer shrink-0"
                      />
                      <FileText
                        className={`w-4 h-4 shrink-0 ${
                          adjuntarColacionFijo ? 'text-emerald-700' : 'text-[#082F64]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 truncate">
                          Adjuntar «Procedimiento de Colación Ordinaria – Título» (PDF fijo)
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Documento oficial + 4 anexos para enviar al tesista cuando corresponda.
                        </div>
                      </div>
                    </label>
                    <a
                      href={DOC_COLACION_FIJO_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-blue-50 text-[#082F64] text-[11px] font-bold shrink-0"
                    >
                      <span>Ver PDF</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  {adjuntosCorreo.length > 0 && (() => {
                    const bytesAdjuntos =
                      adjuntosCorreo.reduce((acc, a) => acc + a.sizeBytes, 0) +
                      (adjuntarColacionFijo ? PESO_COLACION_FIJO_BYTES : 0);
                    const pct = Math.min(100, Math.round((bytesAdjuntos / MAX_ADJUNTOS_BYTES) * 100));
                    const excedido = bytesAdjuntos > MAX_ADJUNTOS_BYTES;
                    return (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          {adjuntosCorreo.map((adj) => (
                            <span
                              key={adj.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-[#082F64] text-[11px] font-semibold max-w-full"
                            >
                              <Paperclip className="w-3 h-3 shrink-0" />
                              <span className="truncate max-w-[200px]">{adj.fileName}</span>
                              <span className="text-[10px] text-slate-500 shrink-0">
                                ({adj.sizeBytes >= 1024 * 1024
                                  ? `${(adj.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                                  : `${Math.max(1, Math.round(adj.sizeBytes / 1024))} KB`})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setAdjuntosCorreo((prev) => prev.filter((item) => item.id !== adj.id))
                                }
                                title="Quitar archivo"
                                className="p-0.5 rounded hover:bg-blue-200/70 text-slate-500 hover:text-rose-600 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-2 text-[10px]">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                excedido
                                  ? 'bg-rose-500'
                                  : pct >= 80
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span
                            className={`font-mono font-bold shrink-0 ${
                              excedido ? 'text-rose-600' : 'text-slate-500'
                            }`}
                          >
                            {(bytesAdjuntos / (1024 * 1024)).toFixed(2)} / 3.0 MB máx.
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Destinatario adicional por correo manual */}
                <div className="p-3 rounded-xl bg-blue-50/40 border border-blue-200/80 space-y-2">
                  <label className="block text-[11px] font-bold text-[#082F64]">
                    Destinatario adicional (correo manual):
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={inputCorreoManual}
                      onChange={(e) => setInputCorreoManual(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          agregarCorreoManual();
                        }
                      }}
                      placeholder="Escribe correo@unitru.edu.pe y pulsa Añadir..."
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono focus:border-[#082F64] focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={agregarCorreoManual}
                      className="px-3.5 py-2 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] text-white text-xs font-bold cursor-pointer shrink-0 inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5 text-amber-300" />
                      <span>Añadir</span>
                    </button>
                  </div>
                  {correosManuales.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {correosManuales.map((correo) => (
                        <span
                          key={correo}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-blue-300 text-[#082F64] font-mono text-[11px] font-bold shadow-2xs"
                        >
                          <span>{correo}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setCorreosManuales((prev) => prev.filter((c) => c !== correo))
                            }
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Quitar correo manual"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {(() => {
                  const manualesEnInput = inputCorreoManual
                    .split(/[,;\s]+/)
                    .map((c) => c.trim().toLowerCase())
                    .filter((c) => c.includes('@') && c.includes('.'));
                  const previewDestinatarios = Array.from(
                    new Set([
                      ...tesistasChecks,
                      ...(nuevoTesistaCorreo.trim().includes('@') ? [nuevoTesistaCorreo.trim().toLowerCase()] : []),
                      ...juradoChecks,
                      ...(nuevoIngCorreo.trim().includes('@') ? [nuevoIngCorreo.trim().toLowerCase()] : []),
                      ...correosManuales,
                      ...manualesEnInput
                    ])
                  );
                  return (
                    <>
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1">
                        <div>
                          <span className="font-bold text-slate-900">
                            Destinatarios exactos ({previewDestinatarios.length}):{' '}
                          </span>
                          {previewDestinatarios.length > 0 ? (
                            <span className="font-mono text-unt-blue break-all">
                              {previewDestinatarios.join(', ')}
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              Ninguno seleccionado aún (marca checks a la derecha o añade un correo manual arriba).
                            </span>
                          )}
                        </div>
                        {(() => {
                          if (plantillaCorreoActiva !== 'jurados' || !flyerDatosActivos) return null;
                          const asignados = [
                            flyerDatosActivos.juradoPresidente,
                            flyerDatosActivos.juradoSecretario,
                            flyerDatosActivos.juradoVocal,
                            flyerDatosActivos.asesor || ''
                          ]
                            .map((n) => n.trim())
                            .filter(Boolean);
                          const sinCorreo = asignados.filter((nombre) => {
                            const match = directorioJurado.find((ing) => coincideDocente(ing.nombre, nombre));
                            return !match || !match.correo.includes('@');
                          });
                          if (sinCorreo.length === 0) return null;
                          return (
                            <div className="text-amber-700 font-semibold pt-0.5">
                              Sin correo registrado: {Array.from(new Set(sinCorreo)).join(', ')}
                            </div>
                          );
                        })()}
                        {adjuntarColacionFijo && (
                          <div className="text-emerald-800 font-bold">
                            📎 Incluye documento fijo: {DOC_COLACION_FIJO_NOMBRE}
                          </div>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={enviandoCorreo || previewDestinatarios.length === 0}
                        className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-sm cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 transition-all"
                      >
                        <Send className="w-4 h-4" />
                        <span>
                          {enviandoCorreo
                            ? 'Enviando desde el sistema...'
                            : `Enviar Ahora (${previewDestinatarios.length})`}
                        </span>
                      </button>
                    </>
                  );
                })()}

                {confirmacionEnvio && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-xs font-bold text-emerald-950 flex items-center justify-between gap-2 animate-in fade-in">
                    <span>
                      ✓ Enviado directamente a: <span className="font-mono">{confirmacionEnvio.destinatarios.join(', ')}</span>
                    </span>
                    <span className="text-[10px] font-mono text-emerald-700 shrink-0">
                      {confirmacionEnvio.fechaHora}
                    </span>
                  </div>
                )}
                  </>
                )}
              </form>

              {/* Historial de Envíos Tipo Chat (con Auto-purga cada 14 días / máx. 8 para evitar saturación) */}
              {/* Control de Envíos por Tesista (100% localStorage) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Control de Envíos ({controlEnvios.length})
                  </h4>
                  {controlEnvios.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setControlEnvios([]);
                        guardarControlEnviosLocal([]);
                        agregarToast('info', 'Control de envíos limpiado', 'Se vació la lista de envíos.');
                      }}
                      className="text-[11px] font-bold text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      Limpiar lista
                    </button>
                  )}
                </div>

                {controlEnvios.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    Aún no hay envíos registrados.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-0.5">
                    {controlEnvios.map((item) => {
                      const todoCompleto =
                        item.juradosEnviado && item.tesistaEnviado && item.facebookPublicado;
                      return (
                        <div
                          key={item.id}
                          className={`p-3.5 rounded-xl border space-y-2 text-xs transition-colors ${
                            todoCompleto
                              ? 'bg-emerald-50/40 border-emerald-200'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-extrabold text-slate-900">
                                  {item.tesistaNombre}
                                  {item.tesista2Nombre ? ` / ${item.tesista2Nombre}` : ''}
                                </span>
                                {todoCompleto && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[9px] font-extrabold uppercase">
                                    Completo
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-mono text-slate-400">
                                Última acción: {item.ultimaActualizacion}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const next = controlEnvios.filter((c) => c.id !== item.id);
                                setControlEnvios(next);
                                guardarControlEnviosLocal(next);
                              }}
                              title="Quitar de la lista"
                              aria-label="Quitar de la lista"
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* 3 estados claros: Jurados · Tesista · Facebook */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border ${
                                item.juradosEnviado
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-white text-slate-500 border-slate-200'
                              }`}
                            >
                              {item.juradosEnviado ? '✓' : '○'} Jurados{' '}
                              {item.juradosEnviado ? `(${item.juradosLista.length})` : 'pendiente'}
                            </span>

                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border ${
                                item.tesistaEnviado
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-white text-slate-500 border-slate-200'
                              }`}
                            >
                              {item.tesistaEnviado ? '✓' : '○'} Tesista{' '}
                              {item.tesistaEnviado ? 'enviado' : 'pendiente'}
                            </span>

                            {item.facebookPublicado && item.facebookUrl ? (
                              <a
                                href={item.facebookUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100"
                              >
                                ✓ Subido a Facebook ↗
                              </a>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border ${
                                  item.facebookPublicado
                                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                                    : 'bg-white text-slate-500 border-slate-200'
                                }`}
                              >
                                {item.facebookPublicado ? '✓' : '○'} Facebook{' '}
                                {item.facebookPublicado ? 'publicado' : 'pendiente'}
                              </span>
                            )}
                          </div>

                          {/* Detalle de jurados y correo de tesista enviados */}
                          {(item.juradosLista.length > 0 || item.tesistaCorreos.length > 0) && (
                            <div className="pt-1.5 border-t border-slate-200/70 space-y-0.5 text-[11px] text-slate-600">
                              {item.juradosLista.length > 0 && (
                                <p className="leading-snug">
                                  <span className="font-bold text-slate-700">Jurados/Copias:</span>{' '}
                                  {item.juradosLista.join(', ')}
                                </p>
                              )}
                              {item.tesistaCorreos.length > 0 && (
                                <p className="leading-snug">
                                  <span className="font-bold text-slate-700">Correo tesista:</span>{' '}
                                  {item.tesistaCorreos.join(', ')}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* DERECHA (4 cols): PASO 2 — SELECCIONAR CORREOS (TESISTAS Y JURADO SINCRONIZADOS) */}
            <div className="lg:col-span-4 space-y-4">
              {/* LISTA 1: TESISTAS (FILTRADA AUTOMÁTICAMENTE AL FLYER ACTIVO PARA EVITAR ENVÍOS CRUZADOS) */}
              {(() => {
                const segActivoDespacho =
                  seguimientos.find((s) => s.id === tesistaDespachoActivoId) ||
                  (flyerDatosActivos?.tesistaNombre
                    ? seguimientos.find(
                        (s) =>
                          normalizarClaveNombre(s.tesistaNombre) ===
                          normalizarClaveNombre(flyerDatosActivos.tesistaNombre)
                      )
                    : undefined);

                const tieneFlyerActivo = Boolean(segActivoDespacho || flyerDatosActivos?.tesistaNombre);
                const modoSoloFlyer = tieneFlyerActivo && !mostrarTodosTesistasCheck;

                type TesistaFilaDespacho = {
                  key: string;
                  segId?: string;
                  cual: 1 | 2;
                  nombre: string;
                  correo: string;
                  pareja: boolean;
                };

                let filasTesistas: TesistaFilaDespacho[] = [];
                if (modoSoloFlyer) {
                  if (segActivoDespacho) {
                    filasTesistas.push({
                      key: `${segActivoDespacho.id}-1`,
                      segId: segActivoDespacho.id,
                      cual: 1,
                      nombre: segActivoDespacho.tesistaNombre,
                      correo: segActivoDespacho.tesistaCorreo || '',
                      pareja: Boolean(segActivoDespacho.tesista2Nombre)
                    });
                    if (segActivoDespacho.tesista2Nombre) {
                      filasTesistas.push({
                        key: `${segActivoDespacho.id}-2`,
                        segId: segActivoDespacho.id,
                        cual: 2,
                        nombre: segActivoDespacho.tesista2Nombre,
                        correo: segActivoDespacho.tesista2Correo || '',
                        pareja: true
                      });
                    }
                  } else if (flyerDatosActivos?.tesistaNombre) {
                    const sustMatch = sustentaciones.find(
                      (su) =>
                        normalizarClaveNombre(su.tesistaNombre) ===
                        normalizarClaveNombre(flyerDatosActivos.tesistaNombre)
                    );
                    filasTesistas.push({
                      key: 'flyer-activo-1',
                      cual: 1,
                      nombre: flyerDatosActivos.tesistaNombre,
                      correo: sustMatch?.tesistaCorreo || '',
                      pareja: Boolean(flyerDatosActivos.segundoBachiller)
                    });
                    if (flyerDatosActivos.segundoBachiller) {
                      filasTesistas.push({
                        key: 'flyer-activo-2',
                        cual: 2,
                        nombre: flyerDatosActivos.segundoBachiller,
                        correo: sustMatch?.tesista2Correo || '',
                        pareja: true
                      });
                    }
                  }
                } else {
                  filasTesistas = seguimientos
                    .flatMap((s) => {
                      const items: TesistaFilaDespacho[] = [
                        {
                          key: `${s.id}-1`,
                          segId: s.id,
                          cual: 1,
                          nombre: s.tesistaNombre,
                          correo: s.tesistaCorreo || '',
                          pareja: Boolean(s.tesista2Nombre)
                        }
                      ];
                      if (s.tesista2Nombre) {
                        items.push({
                          key: `${s.id}-2`,
                          segId: s.id,
                          cual: 2,
                          nombre: s.tesista2Nombre,
                          correo: s.tesista2Correo || '',
                          pareja: true
                        });
                      }
                      return items;
                    })
                    .filter(
                      (t) =>
                        !busquedaTesistaCheck.trim() ||
                        t.nombre.toLowerCase().includes(busquedaTesistaCheck.toLowerCase()) ||
                        t.correo.toLowerCase().includes(busquedaTesistaCheck.toLowerCase())
                    );
                }

                const correosValidosVisibles = Array.from(
                  new Set(
                    filasTesistas
                      .map((t) => t.correo.trim().toLowerCase())
                      .filter((c) => c.includes('@'))
                  )
                );

                const guardarCorreoRapido = async (segId: string, cual: 1 | 2, rawCorreo: string) => {
                  const limpio = rawCorreo.trim().toLowerCase();
                  if (limpio && !esCorreoValidoEstricto(limpio)) {
                    agregarToast('warning', 'Correo inválido', 'Revisa el formato del correo (sin espacios ni dobles puntos).');
                    return;
                  }
                  const segAnterior = seguimientos.find((s) => s.id === segId);
                  const correoAnterior =
                    cual === 1
                      ? (segAnterior?.tesistaCorreo || '').trim().toLowerCase()
                      : (segAnterior?.tesista2Correo || '').trim().toLowerCase();

                  const segActualizados = seguimientos.map((s) =>
                    s.id === segId
                      ? cual === 1
                        ? { ...s, tesistaCorreo: limpio }
                        : { ...s, tesista2Correo: limpio || undefined }
                      : s
                  );
                  setSeguimientos(segActualizados);
                  await logisticaSecretariaService.saveSeguimientos(segActualizados);

                  if (sustentaciones.some((su) => su.tesistaId === segId)) {
                    const sustActualizadas = sustentaciones.map((su) =>
                      su.tesistaId === segId
                        ? cual === 1
                          ? { ...su, tesistaCorreo: limpio }
                          : { ...su, tesista2Correo: limpio || undefined }
                        : su
                    );
                    setSustentaciones(sustActualizadas);
                    await logisticaSecretariaService.saveSustentacionesJueves(sustActualizadas);
                  }

                  setTesistasChecks((prev) => {
                    const sinAnterior = correoAnterior ? prev.filter((c) => c !== correoAnterior) : prev;
                    if (limpio && (plantillaCorreoActiva === 'tesistas' || prev.includes(correoAnterior))) {
                      return Array.from(new Set([...sinAnterior, limpio]));
                    }
                    return sinAnterior;
                  });

                  setEditCorreoTesista(null);
                  agregarToast(
                    'success',
                    'Correo guardado',
                    limpio ? `Se actualizó el correo a ${limpio}.` : 'Se limpió el correo del tesista.'
                  );
                };

                return (
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 min-w-0">
                        <Users className="w-4 h-4 text-unt-blue shrink-0" />
                        <span className="truncate">Correos de Tesistas</span>
                      </h4>
                      <div className="flex items-center gap-1 text-[11px] shrink-0">
                        <button
                          type="button"
                          disabled={correosValidosVisibles.length === 0}
                          onClick={() => setTesistasChecks(correosValidosVisibles)}
                          className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Todos
                        </button>
                        <button
                          type="button"
                          onClick={() => setTesistasChecks([])}
                          className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer"
                        >
                          Limpiar
                        </button>
                      </div>
                    </div>

                    {!modoSoloFlyer && (
                      <input
                        type="text"
                        value={busquedaTesistaCheck}
                        onChange={(e) => setBusquedaTesistaCheck(e.target.value)}
                        placeholder="Buscar tesista..."
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                      />
                    )}

                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                      {filasTesistas.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500 text-center">
                          Elige un tesista arriba en <strong>Preparar Jueves en 1 Clic</strong> para ver sus correos.
                        </div>
                      ) : (
                        filasTesistas.map((t) => {
                          const correoLow = t.correo.trim().toLowerCase();
                          const tieneCorreo = correoLow.includes('@');
                          const marcado = tieneCorreo && tesistasChecks.includes(correoLow);
                          const editandoEstaFila =
                            Boolean(t.segId) &&
                            editCorreoTesista?.segId === t.segId &&
                            editCorreoTesista?.cual === t.cual;

                          return (
                            <div
                              key={t.key}
                              className={`p-2.5 text-xs ${marcado ? 'bg-blue-50/80' : 'hover:bg-slate-50'}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <label
                                  className={`flex items-center gap-2.5 min-w-0 flex-1 ${
                                    tieneCorreo ? 'cursor-pointer' : 'cursor-default'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={!tieneCorreo}
                                    checked={marcado}
                                    onChange={(e) => {
                                      if (!tieneCorreo) return;
                                      if (e.target.checked) {
                                        setTesistasChecks((prev) =>
                                          Array.from(new Set([...prev, correoLow]))
                                        );
                                      } else {
                                        setTesistasChecks((prev) => prev.filter((c) => c !== correoLow));
                                      }
                                    }}
                                    className="w-4 h-4 rounded text-unt-blue cursor-pointer disabled:opacity-40"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                                      <span className="truncate">{t.nombre}</span>
                                      {t.pareja && (
                                        <span className="px-1 py-0.5 rounded bg-sky-100 text-sky-900 text-[9px] font-black shrink-0">
                                          Pareja
                                        </span>
                                      )}
                                    </div>
                                    {!editandoEstaFila && (
                                      <div
                                        className={`font-mono text-[11px] truncate ${
                                          tieneCorreo ? 'text-unt-blue' : 'text-amber-600'
                                        }`}
                                      >
                                        {tieneCorreo ? t.correo : 'Sin correo registrado'}
                                      </div>
                                    )}
                                  </div>
                                </label>

                                {t.segId && !editandoEstaFila && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditCorreoTesista({
                                        segId: t.segId!,
                                        cual: t.cual,
                                        correo: t.correo
                                      })
                                    }
                                    title={tieneCorreo ? 'Editar correo del tesista' : 'Agregar correo del tesista'}
                                    aria-label={tieneCorreo ? 'Editar correo del tesista' : 'Agregar correo del tesista'}
                                    className={`p-1.5 rounded-lg shrink-0 cursor-pointer transition-colors ${
                                      tieneCorreo
                                        ? 'text-slate-400 hover:text-[#0C4D96] hover:bg-blue-50'
                                        : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                                    }`}
                                  >
                                    {tieneCorreo ? <Edit3 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                                  </button>
                                )}
                              </div>

                              {editandoEstaFila && editCorreoTesista && (
                                <div className="mt-2 pl-6 flex items-start gap-1.5">
                                  <EmailDomainInput
                                    value={editCorreoTesista.correo}
                                    onChange={(fullEmail) =>
                                      setEditCorreoTesista({ ...editCorreoTesista, correo: fullEmail })
                                    }
                                    placeholder="usuario"
                                    className="flex-1 min-w-0"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      guardarCorreoRapido(
                                        editCorreoTesista.segId,
                                        editCorreoTesista.cual,
                                        editCorreoTesista.correo
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-[#082F64] hover:bg-[#0C4D96] text-white text-[10px] font-bold cursor-pointer shrink-0"
                                  >
                                    Guardar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditCorreoTesista(null)}
                                    className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0"
                                    title="Cancelar"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Correo puntual adicional + enlace discreto para ver todo el padrón si alguna vez hace falta */}
                    <div className="pt-1 space-y-1.5">
                      <input
                        type="email"
                        value={nuevoTesistaCorreo}
                        onChange={(e) => setNuevoTesistaCorreo(e.target.value)}
                        placeholder="Otro correo puntual opcional (ej. trabajo@empresa.com)..."
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono"
                      />
                      {tieneFlyerActivo && seguimientos.length > 1 && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setMostrarTodosTesistasCheck((v) => !v);
                              setBusquedaTesistaCheck('');
                            }}
                            className="text-[10.5px] font-semibold text-slate-400 hover:text-[#0C4D96] hover:underline cursor-pointer"
                          >
                            {mostrarTodosTesistasCheck
                              ? '← Mostrar solo tesistas de este flyer'
                              : `Ver todos los tesistas del padrón (${seguimientos.length})`}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* LISTA 2: JURADO (INGENIEROS) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-emerald-700" />
                    <span>Correos del Jurado (Ingenieros)</span>
                  </h4>
                  <div className="flex items-center gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setJuradoChecks(
                          directorioJurado
                            .map((j) => j.correo.trim().toLowerCase())
                            .filter((c) => c.includes('@'))
                        )
                      }
                      className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 font-semibold cursor-pointer"
                    >
                      Todos
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setJuradoChecks(
                          plantillaCorreoActiva === 'jurados'
                            ? directorioJurado
                                .filter((j) => j.categoria === 'Copia Martes' && j.correo.includes('@'))
                                .map((j) => j.correo.trim().toLowerCase())
                            : []
                        )
                      }
                      className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer"
                    >
                      Limpiar
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={busquedaJuradoCheck}
                  onChange={(e) => setBusquedaJuradoCheck(e.target.value)}
                  placeholder="Buscar ingeniero..."
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                />

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {[...directorioJurado]
                    .sort((a, b) => {
                      const aFija = a.categoria === 'Copia Martes' ? 0 : 1;
                      const bFija = b.categoria === 'Copia Martes' ? 0 : 1;
                      if (aFija !== bFija) return aFija - bFija;
                      return a.nombre.localeCompare(b.nombre, 'es');
                    })
                    .filter((ing) => {
                      const q = normalizarNombreDocente(busquedaJuradoCheck);
                      if (!q) return true;
                      return (
                        normalizarNombreDocente(ing.nombre).includes(q) ||
                        ing.correo.toLowerCase().includes(q)
                      );
                    })
                    .map((ing) => {
                      const correoLow = ing.correo.trim().toLowerCase();
                      const tieneCorreo = correoLow.includes('@');
                      const marcado = tieneCorreo && juradoChecks.includes(correoLow);

                      return (
                        <div
                          key={ing.id}
                          className={`flex items-center justify-between gap-1.5 p-2.5 text-xs ${
                            marcado ? 'bg-emerald-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <label
                            className={`flex items-center gap-2.5 min-w-0 flex-1 ${
                              tieneCorreo ? 'cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={!tieneCorreo}
                              checked={marcado}
                              onChange={(e) => {
                                if (!tieneCorreo) return;
                                if (e.target.checked) {
                                  setJuradoChecks((prev) =>
                                    Array.from(new Set([...prev, correoLow]))
                                  );
                                } else {
                                  setJuradoChecks((prev) => prev.filter((c) => c !== correoLow));
                                }
                              }}
                              className="w-4 h-4 rounded text-emerald-600 cursor-pointer disabled:opacity-40"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">{ing.nombre}</div>
                              {tieneCorreo ? (
                                <div className="font-mono text-[11px] text-emerald-700 truncate">
                                  {ing.correo}
                                </div>
                              ) : (
                                <div className="text-[10px] text-amber-600 italic">
                                  Sin correo registrado
                                </div>
                              )}
                            </div>
                          </label>
                        </div>
                      );
                    })}
                </div>

                <div className="flex justify-end pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSubTabTesistas('docentes');
                      setTab('seguimiento');
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#082F64] hover:underline cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Gestionar o editar docentes y jurados ↗</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          3. CALENDARIO COMPACTO (JUEVES 11:00 A.M. - 1:00 P.M.)
         ===================================================================== */}
      {tab === 'calendario' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Calendario Mensual Compacto */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">
                Calendario (Jueves 11:00 – 1:00)
              </h3>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (mesCalendario === 0) {
                      setMesCalendario(11);
                      setAnioCalendario((a) => a - 1);
                    } else {
                      setMesCalendario((m) => m - 1);
                    }
                  }}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-slate-800 px-2 min-w-[110px] text-center">
                  {nombresMeses[mesCalendario]} {anioCalendario}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (mesCalendario === 11) {
                      setMesCalendario(0);
                      setAnioCalendario((a) => a + 1);
                    } else {
                      setMesCalendario((m) => m + 1);
                    }
                  }}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
              {['Dom', 'Lun', 'Mar', 'Mié', 'JUE', 'Vie', 'Sáb'].map((d) => (
                <div
                  key={d}
                  className={`py-1.5 font-bold rounded-md ${d === 'JUE' ? 'bg-[#082F64] text-amber-300' : 'text-slate-400'
                    }`}
                >
                  {d}
                </div>
              ))}

              {diasDelMes.map((celda, idx) => {
                if (!celda.dia) return <div key={`empty-${idx}`} className="h-10" />;
                const delDia = sustentaciones.filter((s) => s.fecha === celda.fechaIso);
                const programada = delDia[0];
                const seleccionada = fechaJuevesActiva === celda.fechaIso;

                return (
                  <button
                    key={celda.fechaIso}
                    type="button"
                    onClick={() => seleccionarFechaCalendario(celda.fechaIso)}
                    className={`h-10 rounded-xl border flex flex-col items-center justify-center transition-all cursor-pointer ${seleccionada
                      ? 'bg-[#082F64] text-white border-[#082F64] ring-2 ring-amber-400 font-black'
                      : delDia.length > 0
                        ? 'bg-amber-100 border-amber-400 text-amber-950 font-bold'
                        : celda.esJueves
                          ? 'bg-blue-50/80 border-blue-200 text-unt-blue font-bold hover:bg-blue-100'
                          : 'bg-slate-50/40 border-slate-100 text-slate-400 hover:bg-slate-100'
                      }`}
                  >
                    <span className="text-xs leading-none">{celda.dia}</span>
                    {delDia.length > 0 && (
                      <span
                        className={`text-[8px] font-bold truncate max-w-[42px] mt-0.5 px-1 rounded text-white ${
                          delDia.length >= MAX_SUSTENTACIONES_POR_DIA ? 'bg-rose-600' : 'bg-emerald-600'
                        }`}
                      >
                        {delDia.length === 1
                          ? programada.tesistaNombre.split(' ')[0]
                          : `${delDia.length}/${MAX_SUSTENTACIONES_POR_DIA}`}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Jueves Agendados (más recientes primero) */}
            <div className="space-y-1.5 pt-2 border-t border-slate-100 max-h-56 overflow-y-auto">
              {[...sustentaciones]
                .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.id || '').localeCompare(a.id || ''))
                .map((s) => (
                <div
                  key={s.id}
                  onClick={() => seleccionarFechaCalendario(s.fecha, s.id)}
                  className={`p-2.5 rounded-xl border text-xs cursor-pointer flex items-center justify-between gap-2 ${
                    calSustEditId === s.id
                      ? 'border-[#082F64] bg-blue-50/80 ring-1 ring-[#082F64]/20'
                      : s.fecha === fechaJuevesActiva
                      ? 'border-blue-200 bg-blue-50/30'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">
                      {s.tesistaNombre}
                      {s.tesista2Nombre ? ` / ${s.tesista2Nombre}` : ''}
                    </div>
                    <div className="text-[10px] font-mono text-unt-blue truncate">
                      {s.fecha} · {s.horario} · {s.aulaOAuditorio || 'Auditorio'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleEliminarSustentacionPorId(s.id, s.fecha);
                    }}
                    className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer shrink-0"
                    title="Quitar esta sustentación"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-slate-400 pt-1 text-center">
              Auto-purga a los 30 días para reservas pasadas (el historial permanece en Tesistas).
            </p>
          </div>

          {/* Formulario del Día Seleccionado (hasta 3 sustentaciones el mismo día) */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-2xs space-y-4">
            {(() => {
              const delDia = sustentaciones.filter((s) => s.fecha === fechaJuevesActiva);
              const lleno = delDia.length >= MAX_SUSTENTACIONES_POR_DIA;
              return (
                <div className="space-y-3 pb-3 border-b border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-black text-slate-900">
                      Sustentaciones del {fechaJuevesActiva}
                    </h3>
                    <span
                      className={`px-3 py-1 rounded-full font-bold text-xs ${
                        lleno
                          ? 'bg-rose-100 text-rose-900'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      Cupos del día: {delDia.length} / {MAX_SUSTENTACIONES_POR_DIA}
                    </span>
                  </div>

                  {/* Pestañas rápidas de las sustentaciones agendadas en ese mismo día + botón Agregar otra */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {delDia.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => cargarSustentacionEnFormulario(s)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                          calSustEditId === s.id
                            ? 'bg-[#082F64] text-white border-[#082F64] shadow-2xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50'
                        }`}
                      >
                        {idx + 1}. {s.tesistaNombre.split(' ')[0]} ({s.horario})
                      </button>
                    ))}

                    {!lleno ? (
                      <button
                        type="button"
                        onClick={() => iniciarNuevaSustentacionEnFecha(fechaJuevesActiva)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                          !calSustEditId
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                            : 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>
                          {delDia.length === 0 ? 'Nueva sustentación' : `Agendar otra (${delDia.length + 1}/3)`}
                        </span>
                      </button>
                    ) : (
                      <span className="text-[11px] font-semibold text-rose-700 px-2">
                        Día completo (máx. 3 sustentaciones)
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}

            <form onSubmit={handleGuardarSustentacionJueves} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Seleccionar Tesista:</label>
                  <select
                    value={calTesistaId}
                    onChange={(e) => cargarTesistaEnCalendario(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-semibold"
                  >
                    <option value="">-- O escribir abajo --</option>
                    {seguimientos.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.tesistaNombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Modalidad:</label>
                  <select
                    value={calModalidad}
                    onChange={(e) => setCalModalidad(e.target.value as ModalidadTrabajoId)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
                  >
                    <option value="tesis">Trabajo de Tesis</option>
                    <option value="suficiencia">Suficiencia Profesional</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Horario:</label>
                  <HorarioVisualPicker value={calHorario} onChange={setCalHorario} />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Lugar (Auditorio / Aula):</label>
                  <select
                    value={calLugar || 'Auditorio de la Escuela de Ingeniería Industrial'}
                    onChange={(e) => setCalLugar(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-slate-50 font-semibold cursor-pointer"
                  >
                    <option value="Auditorio de la Escuela de Ingeniería Industrial">Auditorio</option>
                    <option value="Aula II-6">Aula II-6</option>
                    <option value="Aula II-4">Aula II-4</option>
                    {calLugar &&
                      calLugar !== 'Auditorio de la Escuela de Ingeniería Industrial' &&
                      calLugar !== 'Aula II-6' &&
                      calLugar !== 'Aula II-4' && (
                        <option value={calLugar}>{calLugar}</option>
                      )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tesista 1:</label>
                  <input
                    type="text"
                    required
                    value={calTesistaNombre}
                    onChange={(e) => setCalTesistaNombre(e.target.value)}
                    onBlur={(e) => setCalTesistaNombre(formatearMayusculas(e.target.value))}
                    className="w-full p-2.5 rounded-xl border border-slate-300 uppercase placeholder:normal-case"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Correo Tesista 1:</label>
                  <EmailDomainInput
                    value={calTesistaCorreo}
                    onChange={setCalTesistaCorreo}
                    placeholder="usuario"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-sky-50/50 border border-sky-200/70">
                <div>
                  <label className="block font-bold text-sky-900 mb-1">Tesista 2 (opcional si es en pareja):</label>
                  <input
                    type="text"
                    value={calTesista2Nombre}
                    onChange={(e) => setCalTesista2Nombre(e.target.value)}
                    onBlur={(e) => setCalTesista2Nombre(formatearMayusculas(e.target.value))}
                    placeholder="Dejar vacío si es tesista individual"
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white uppercase placeholder:normal-case"
                  />
                </div>
                <div>
                  <label className="block font-bold text-sky-900 mb-1">Correo Tesista 2 (opcional):</label>
                  <EmailDomainInput
                    value={calTesista2Correo}
                    onChange={setCalTesista2Correo}
                    placeholder="usuario"
                    accent="sky"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Título de Tesis:</label>
                <textarea
                  rows={2}
                  required
                  value={calTituloTesis}
                  onChange={(e) => setCalTituloTesis(e.target.value)}
                  onBlur={(e) => setCalTituloTesis(formatearMayusculas(e.target.value))}
                  className="w-full p-2.5 rounded-xl border border-slate-300 uppercase placeholder:normal-case"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jurado 1:</label>
                  <IngenieroCombobox
                    value={calPresidente}
                    onChange={setCalPresidente}
                    options={docentesJuradoOpciones}
                    excludeNames={[calSecretario, calVocal, calAsesor]}
                    onAgregarNuevo={handleAgregarIngenieroDesdeSelector}
                    placeholder="Elegir o escribir Jurado 1..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jurado 2:</label>
                  <IngenieroCombobox
                    value={calSecretario}
                    onChange={setCalSecretario}
                    options={docentesJuradoOpciones}
                    excludeNames={[calPresidente, calVocal, calAsesor]}
                    onAgregarNuevo={handleAgregarIngenieroDesdeSelector}
                    placeholder="Elegir o escribir Jurado 2..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jurado 3:</label>
                  <IngenieroCombobox
                    value={calVocal}
                    onChange={setCalVocal}
                    options={docentesJuradoOpciones}
                    excludeNames={[calPresidente, calSecretario, calAsesor]}
                    onAgregarNuevo={handleAgregarIngenieroDesdeSelector}
                    placeholder="Elegir o escribir Jurado 3..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#082F64] mb-1">Asesor:</label>
                  <IngenieroCombobox
                    value={calAsesor}
                    onChange={setCalAsesor}
                    options={docentesJuradoOpciones}
                    excludeNames={[calPresidente, calSecretario, calVocal]}
                    onAgregarNuevo={handleAgregarIngenieroDesdeSelector}
                    accent="blue"
                    placeholder="Elegir o escribir Asesor..."
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#082F64]" />
                  <span>Solo Guardar Fecha</span>
                </button>
                <button
                  type="button"
                  onClick={async (e) => {
                    const guardadoOk = await handleGuardarSustentacionJueves(e as unknown as React.FormEvent);
                    if (!guardadoOk) return;
                    const segExistente = seguimientos.find((s) => s.id === calTesistaId);
                    await prepararDespachoParaTesistaYJurado(
                      {
                        ...(segExistente || {
                          id: calTesistaId || `seg-${Date.now()}`,
                          codigoMatricula: calTesistaCodigo,
                          lineaInvestigacion: 'Ingeniería Industrial',
                          estacionActual: 4 as EstacionLogisticaId,
                          fechaIngresoEstacion: fechaJuevesActiva,
                          fechaInicioTramite: fechaJuevesActiva,
                          ubicacionFisica: calLugar || 'Auditorio de la Escuela de Ingeniería Industrial',
                          esCuelloBotellaExterno: false,
                          notasSecretaria: '',
                          requisitosFisicos: {
                            futFisico: true,
                            voucherTupa: true,
                            reporteTurnitin: true,
                            constanciaPracticas: true,
                            resolucionProyecto: true,
                            tresBorradoresJurado: true
                          }
                        }),
                        tesistaNombre: calTesistaNombre.trim(),
                        tesistaCorreo: calTesistaCorreo.trim(),
                        tesista2Nombre: calTesista2Nombre.trim() || undefined,
                        tesista2Codigo: calTesista2Codigo.trim() || segExistente?.tesista2Codigo,
                        tesista2Correo: calTesista2Correo.trim() || undefined,
                        modalidadTrabajo: calModalidad,
                        tituloTesis: calTituloTesis.trim(),
                        asesor: calAsesor.trim(),
                        juradoPresidente: calPresidente.trim(),
                        juradoSecretario: calSecretario.trim(),
                        juradoVocal: calVocal.trim(),
                        fechaSustentacionProgramada: fechaJuevesActiva
                      },
                      fechaJuevesActiva,
                      calHorario,
                      calLugar
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] text-white font-bold shadow-xs cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>Guardar y Preparar Flyer →</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE ADVERTENCIA CORTA AL ELIMINAR TESISTA O INGENIERO */}
      {confirmarEliminar && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
          onClick={() => setConfirmarEliminar(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden p-5 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-rose-700 font-bold text-sm">
              <span className="text-lg leading-none" aria-hidden="true">⚠️</span>
              <span>¿Estás seguro(a) de eliminar a {confirmarEliminar.nombre}?</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              {confirmarEliminar.tipo === 'tesista'
                ? 'Esta acción quitará al tesista del Padrón, de la lista de Correos y de la Agenda.'
                : 'Esta acción quitará al docente del Directorio y de la lista de Correos.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmarEliminar(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={ejecutarEliminacionSincronizada}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PARA AGREGAR / EDITAR TESISTA (protegido contra cierre accidental + autoguardado) */}
      {modalSeguimientoAbierto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] overflow-y-auto"
          >
            <div className="p-4 bg-[#082F64] text-white flex items-center justify-between rounded-t-2xl sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold">
                  {editandoSeg ? 'Editar Tesista' : 'Nuevo Tesista'}
                </h3>
                {!editandoSeg && hayBorradorGuardado && (
                  <button
                    type="button"
                    onClick={limpiarFormularioTesista}
                    className="px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 text-[10px] font-bold text-amber-200 cursor-pointer"
                  >
                    Limpiar
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={cerrarModalSeguimiento}
                className="p-1 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGuardarSeguimiento} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block font-bold text-slate-700 mb-1">Nombre del Tesista:</label>
                  <input
                    type="text"
                    required
                    value={formNombre}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormNombre(val);
                      if (!formGeneroManualRef.current && val.trim()) {
                        setFormGenero(detectarGeneroPorNombre(val));
                      }
                    }}
                    onBlur={(e) => {
                      const fmt = formatearMayusculas(e.target.value);
                      setFormNombre(fmt);
                      if (!formGeneroManualRef.current && fmt) {
                        setFormGenero(detectarGeneroPorNombre(fmt));
                      }
                    }}
                    placeholder="Apellidos y nombres"
                    className="w-full p-2 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 uppercase placeholder:normal-case"
                  />
                  <div className="mt-1.5 flex items-center gap-1">
                    <span className="text-[10px] font-semibold text-slate-500 mr-0.5">Género:</span>
                    <button
                      type="button"
                      onClick={() => {
                        formGeneroManualRef.current = true;
                        setFormGenero('masculino');
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border transition-all ${
                        formGenero === 'masculino'
                          ? 'bg-[#082F64] text-white border-[#082F64]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Él
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        formGeneroManualRef.current = true;
                        setFormGenero('femenino');
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border transition-all ${
                        formGenero === 'femenino'
                          ? 'bg-[#082F64] text-white border-[#082F64]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Ella
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">
                    Celular (+51) <span className="text-[10px] font-normal text-slate-400">(opcional)</span>:
                  </label>
                  <div className="flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden focus-within:border-[#082F64]">
                    <span className="px-2 py-2 bg-slate-100 border-r border-slate-200 font-mono font-bold text-slate-600 shrink-0">
                      +51
                    </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={9}
                      value={formTelefono}
                      onChange={(e) => setFormTelefono(normalizarCelularPeru(e.target.value))}
                      placeholder="948123456"
                      className="w-full p-2 bg-transparent font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:outline-hidden min-w-0"
                    />
                  </div>
                </div>
                <div className="sm:col-span-4">
                  <label className="block font-bold text-slate-700 mb-1">
                    Correo <span className="text-[10px] font-normal text-slate-400">(opcional)</span>:
                  </label>
                  <EmailDomainInput
                    value={formCorreo}
                    onChange={setFormCorreo}
                    placeholder="usuario"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] font-bold text-slate-600">
                  ¿Esta tesis es en pareja (2 bachilleres)?
                </span>
                <button
                  type="button"
                  onClick={() => setFormEnPareja((v) => !v)}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer border transition-all ${
                    formEnPareja
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{formEnPareja ? 'Sí · 2 Tesistas (Activo)' : '+ Agregar 2.º Tesista'}</span>
                </button>
              </div>

              {formEnPareja && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 animate-in fade-in">
                  <div className="sm:col-span-5">
                    <label className="block font-bold text-sky-950 mb-1">Nombre Tesista 2:</label>
                    <input
                      type="text"
                      value={formNombre2}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormNombre2(val);
                        if (!formGenero2ManualRef.current && val.trim()) {
                          setFormGenero2(detectarGeneroPorNombre(val));
                        }
                      }}
                      onBlur={(e) => {
                        const fmt = formatearMayusculas(e.target.value);
                        setFormNombre2(fmt);
                        if (!formGenero2ManualRef.current && fmt) {
                          setFormGenero2(detectarGeneroPorNombre(fmt));
                        }
                      }}
                      placeholder="Apellidos y nombres"
                      className="w-full p-2 rounded-xl border border-sky-200 bg-white text-slate-900 placeholder:text-slate-400 uppercase placeholder:normal-case"
                    />
                    <div className="mt-1.5 flex items-center gap-1">
                      <span className="text-[10px] font-semibold text-sky-900/70 mr-0.5">Género:</span>
                      <button
                        type="button"
                        onClick={() => {
                          formGenero2ManualRef.current = true;
                          setFormGenero2('masculino');
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border transition-all ${
                          formGenero2 === 'masculino'
                            ? 'bg-sky-700 text-white border-sky-700'
                            : 'bg-white text-slate-600 border-sky-200 hover:bg-sky-50'
                        }`}
                      >
                        Él
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          formGenero2ManualRef.current = true;
                          setFormGenero2('femenino');
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border transition-all ${
                          formGenero2 === 'femenino'
                            ? 'bg-sky-700 text-white border-sky-700'
                            : 'bg-white text-slate-600 border-sky-200 hover:bg-sky-50'
                        }`}
                      >
                        Ella
                      </button>
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-sky-950 mb-1">Celular 2 (+51):</label>
                    <div className="flex items-center rounded-xl border border-sky-200 bg-white overflow-hidden focus-within:border-[#082F64]">
                      <span className="px-2 py-2 bg-sky-100/70 border-r border-sky-200 font-mono font-bold text-sky-900 shrink-0">
                        +51
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={9}
                        value={formTelefono2}
                        onChange={(e) => setFormTelefono2(normalizarCelularPeru(e.target.value))}
                        placeholder="948123456"
                        className="w-full p-2 bg-transparent font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:outline-hidden min-w-0"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block font-bold text-sky-950 mb-1">Correo Tesista 2:</label>
                    <EmailDomainInput
                      value={formCorreo2}
                      onChange={setFormCorreo2}
                      placeholder="usuario"
                      accent="sky"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Modalidad:</label>
                  <select
                    value={formModalidad}
                    onChange={(e) => setFormModalidad(e.target.value as ModalidadTrabajoId)}
                    className="w-full p-2 rounded-xl border border-slate-300 bg-white text-slate-900 font-semibold"
                  >
                    <option value="tesis">Trabajo de Tesis</option>
                    <option value="suficiencia">Suficiencia Profesional</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    {formModalidad === 'suficiencia' ? 'Título del Trabajo de Suficiencia:' : 'Título de Tesis:'}
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitulo}
                    onChange={(e) => setFormTitulo(e.target.value)}
                    onBlur={(e) => setFormTitulo(formatearMayusculas(e.target.value))}
                    className="w-full p-2 rounded-xl border border-slate-300 bg-white text-slate-900 uppercase placeholder:normal-case"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jurado 1:</label>
                  <IngenieroCombobox
                    value={formPresidente}
                    onChange={setFormPresidente}
                    options={docentesJuradoOpciones}
                    excludeNames={[formSecretario, formVocal, formAsesor]}
                    onAgregarNuevo={handleAgregarIngenieroDesdeSelector}
                    placeholder="Elegir o escribir Jurado 1..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jurado 2:</label>
                  <IngenieroCombobox
                    value={formSecretario}
                    onChange={setFormSecretario}
                    options={docentesJuradoOpciones}
                    excludeNames={[formPresidente, formVocal, formAsesor]}
                    onAgregarNuevo={handleAgregarIngenieroDesdeSelector}
                    placeholder="Elegir o escribir Jurado 2..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jurado 3:</label>
                  <IngenieroCombobox
                    value={formVocal}
                    onChange={setFormVocal}
                    options={docentesJuradoOpciones}
                    excludeNames={[formPresidente, formSecretario, formAsesor]}
                    onAgregarNuevo={handleAgregarIngenieroDesdeSelector}
                    placeholder="Elegir o escribir Jurado 3..."
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#082F64] mb-1">Asesor:</label>
                  <IngenieroCombobox
                    value={formAsesor}
                    onChange={setFormAsesor}
                    options={docentesJuradoOpciones}
                    excludeNames={[formPresidente, formSecretario, formVocal]}
                    onAgregarNuevo={handleAgregarIngenieroDesdeSelector}
                    accent="blue"
                    placeholder="Elegir o escribir Asesor..."
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Apuntes:</label>
                <textarea
                  rows={2}
                  value={formNotas}
                  onChange={(e) => setFormNotas(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={cerrarModalSeguimiento}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#082F64] text-white font-bold cursor-pointer"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SIMPLE EN 1 CLIC PARA VINCULAR CORREO DE SECRETARÍA */}
      {modalCorreoAbierto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
          onClick={() => setModalCorreoAbierto(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 bg-[#082F64] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Correo, WhatsApp y Facebook</h3>
              <button
                type="button"
                onClick={() => setModalCorreoAbierto(false)}
                className="p-1 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const st = await logisticaSecretariaService.saveEmailConfig({
                    senderEmail: cfgEmailInput,
                    senderName: cfgNameInput
                  });
                  setEmailStatus(st);
                  const waLimpio = cfgWhatsappInput.trim();
                  const nuevaConfigColacion: ConfigColacion = {
                    ...configColacion,
                    whatsappSecretaria: waLimpio
                  };
                  setConfigColacion(nuevaConfigColacion);
                  await logisticaSecretariaService.saveConfigColacion(nuevaConfigColacion);
                  setModalCorreoAbierto(false);
                  agregarToast(
                    'success',
                    'Configuración guardada',
                    waLimpio
                      ? `Correo (${st.senderEmail}) y WhatsApp de Secretaría actualizados.`
                      : `Remitente activo: ${st.senderEmail}`
                  );
                } catch (err: any) {
                  agregarToast('error', 'Error', err.message);
                }
              }}
              className="p-5 space-y-4 text-xs"
            >
              {/* Autorización oficial en 1 clic con cuenta @unitru.edu.pe */}
              <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2.5">
                <div className="font-bold text-[#082F64]">
                  {emailStatus.oauthConnected
                    ? `✓ Autorizado directo con ${emailStatus.oauthEmail || emailStatus.senderEmail}`
                    : emailStatus.oauthExpired
                    ? `⚠ Permiso caducado para ${emailStatus.oauthEmail || emailStatus.senderEmail}`
                    : 'Autorización directa sin contraseñas'}
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {emailStatus.oauthConnected
                    ? 'Tus correos salen directamente desde tu cuenta institucional sin abrir Gmail.'
                    : emailStatus.oauthExpired
                    ? 'El permiso anterior de Google caducó. Pulsa el botón para renovarlo en 1 clic y seguir enviando directo.'
                    : 'Pulsa el botón para dar permiso una única vez con tu cuenta @unitru.edu.pe. Después todo saldrá directo desde aquí.'}
                </p>
                {emailStatus.oauthConnected ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const st = await logisticaSecretariaService.disconnectMailOAuth();
                      setEmailStatus(st);
                      agregarToast('info', 'Cuenta desconectada', 'Puedes autorizar otra cuenta @unitru.edu.pe cuando desees.');
                    }}
                    className="w-full py-2 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 font-bold cursor-pointer"
                  >
                    Cambiar cuenta autorizada
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={conectandoGoogleMail}
                    onClick={handleAutorizarCorreoGoogle}
                    className="w-full py-2.5 rounded-xl bg-[#082F64] hover:bg-[#0C4D96] disabled:opacity-50 text-white font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Mail className="w-4 h-4 text-amber-300" />
                    <span>
                      {conectandoGoogleMail
                        ? 'Abriendo Google...'
                        : emailStatus.oauthExpired
                        ? 'Reconectar mi @unitru.edu.pe (1 clic)'
                        : 'Autorizar mi @unitru.edu.pe (1 clic)'}
                    </span>
                  </button>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Correo Institucional (@unitru.edu.pe):
                </label>
                <input
                  type="email"
                  required
                  value={cfgEmailInput}
                  onChange={(e) => setCfgEmailInput(e.target.value)}
                  placeholder="cchau@unitru.edu.pe"
                  className="w-full p-2.5 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div className="pt-2 border-t border-slate-100">
                <label className="block font-bold text-emerald-800 mb-1 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                  <span>WhatsApp de Atención al Tesista (opcional):</span>
                </label>
                <input
                  type="text"
                  value={cfgWhatsappInput}
                  onChange={(e) => setCfgWhatsappInput(e.target.value)}
                  placeholder="Ej. 948123456 o https://wa.me/51948123456"
                  className="w-full p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/30 font-mono"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Aparecerá en el Asistente de Dudas junto a la advertencia de leer primero todos los pasos antes de escribir.
                </p>
              </div>

              {/* Vinculación de Página de Facebook (1 clic OAuth o manual — subida directa de flyers sin texto) */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="block font-bold text-[#1877F2] flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  <span>Página de Facebook — Subida directa de Flyers:</span>
                </label>

                {fbStatus.connected ? (
                  <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
                    <div className="font-bold text-[#082F64]">
                      ✓ Conectado a {fbStatus.pageName}
                    </div>
                    <div className="text-[10px] font-mono text-slate-600">
                      Page ID: {fbStatus.pageId}
                    </div>
                    {fbStatus.pages && fbStatus.pages.length > 1 && (
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">
                          Cambiar página administrada:
                        </label>
                        <select
                          value={fbStatus.pageId}
                          onChange={async (e) => {
                            try {
                              const st = await logisticaSecretariaService.selectFacebookPage(e.target.value);
                              setFbStatus(st);
                              setCfgFbPageId(st.pageId);
                              agregarToast('success', 'Página cambiada', `Ahora publicarás en ${st.pageName}.`);
                            } catch (err: any) {
                              agregarToast('error', 'Error', err?.message || 'No se pudo cambiar de página.');
                            }
                          }}
                          className="w-full p-2 rounded-lg border border-blue-200 bg-white text-slate-900 text-xs font-semibold"
                        >
                          {fbStatus.pages.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const st = await logisticaSecretariaService.disconnectFacebook();
                        setFbStatus(st);
                        setCfgFbToken('');
                        agregarToast('info', 'Facebook desconectado', 'Puedes volver a vincular la página cuando desees.');
                      }}
                      className="w-full py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 font-bold cursor-pointer"
                    >
                      Desconectar Página de Facebook
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-200 space-y-2.5">
                    <button
                      type="button"
                      disabled={conectandoFb || !fbStatus.oauthConfigured}
                      onClick={handleConectarFacebookOAuth}
                      className="w-full py-2.5 rounded-xl bg-[#1877F2] hover:bg-[#1565D8] disabled:opacity-50 text-white font-bold inline-flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
                    >
                      <Globe className="w-4 h-4" />
                      <span>
                        {conectandoFb
                          ? 'Abriendo Facebook...'
                          : fbStatus.oauthConfigured
                            ? 'Conectar con Facebook (1 clic)'
                            : 'Conectar con Facebook (pendiente App Secret)'}
                      </span>
                    </button>

                    <details className="text-[11px] text-slate-600">
                      <summary className="cursor-pointer font-semibold text-slate-500 hover:text-[#082F64]">
                        Conexión manual (Page ID / Token)
                      </summary>
                      <div className="mt-2 space-y-2">
                        <input
                          type="text"
                          value={cfgFbPageId}
                          onChange={(e) => setCfgFbPageId(e.target.value)}
                          placeholder="Facebook Page ID (ej. 104829384712345)"
                          className="w-full p-2 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 font-mono text-[11px]"
                        />
                        <input
                          type="password"
                          value={cfgFbToken}
                          onChange={(e) => setCfgFbToken(e.target.value)}
                          placeholder="Page Access Token (Meta Developers)"
                          className="w-full p-2 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          disabled={guardandoFb || !cfgFbPageId.trim() || !cfgFbToken.trim()}
                          onClick={async () => {
                            setGuardandoFb(true);
                            try {
                              const st = await logisticaSecretariaService.saveFacebookConfig({
                                pageId: cfgFbPageId,
                                pageAccessToken: cfgFbToken
                              });
                              setFbStatus(st);
                              setCfgFbToken('');
                              agregarToast('success', 'Facebook conectado', `Página vinculada: ${st.pageName}`);
                            } catch (err: any) {
                              agregarToast('error', 'No se pudo conectar Facebook', err?.message || 'Verifica el Page ID y Token.');
                            } finally {
                              setGuardandoFb(false);
                            }
                          }}
                          className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-bold cursor-pointer"
                        >
                          {guardandoFb ? 'Validando con Meta...' : 'Guardar conexión manual'}
                        </button>
                      </div>
                    </details>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalCorreoAbierto(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer"
                >
                  Guardar cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
