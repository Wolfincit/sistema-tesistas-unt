import {
  SeguimientoTesisItem,
  IngenieroJuradoItem,
  SustentacionJuevesItem,
  DespachoChatAnuncioItem,
  InstruccionPasoItem,
  DudaTesistaPendiente,
  ConfigColacion,
  ESTACIONES_LOGISTICAS,
  INITIAL_SEGUIMIENTO_LOGISTICO,
  INITIAL_DIRECTORIO_JURADO,
  INITIAL_SUSTENTACIONES_JUEVES,
  INITIAL_HISTORIAL_DESPACHOS,
  INITIAL_INSTRUCCIONES_PASOS
} from '../data/mockLogisticaSecretaria';
import { storageService } from './storageService';
import { driveApiService } from './driveApiService';
import { pushClientService } from './pushClientService';
import { diasTranscurridosDesdePeru } from '../utils/peruDateUtils';

export const SEGUIMIENTO_KEY = 'unt_industrial_seguimiento_logistico_v3';
export const JURADO_KEY = 'unt_industrial_directorio_jurado_v3';
export const SUSTENTACIONES_JUEVES_KEY = 'unt_industrial_sustentaciones_jueves_v2';
export const HISTORIAL_DESPACHOS_KEY = 'unt_industrial_historial_despachos_v1';
export const INSTRUCCIONES_PASOS_KEY = 'unt_industrial_instrucciones_pasos_v3';
export const TITULO_SUSTENTACIONES_KEY = 'unt_industrial_titulo_sustentaciones_v1';
export const DUDAS_PENDIENTES_KEY = 'unt_industrial_dudas_pendientes_v1';
export const CONFIG_COLACION_KEY = 'unt_industrial_config_colacion_v1';

const DEFAULT_CONFIG_COLACION: ConfigColacion = {
  nombreColacion: 'Colación Ordinaria — Ing. Industrial UNT',
  fechaLimiteCarpeta: '2026-12-15',
  fechaCeremonia: '2027-01-20'
};

export interface EmailConfigStatus {
  configured: boolean;
  serverTransportReady?: boolean;
  mode?: 'google-oauth' | 'cloud-https' | 'smtp' | 'unitru-prelinked';
  oauthConfigured?: boolean;
  oauthConnected?: boolean;
  oauthExpired?: boolean;
  oauthError?: string;
  oauthEmail?: string;
  senderEmail: string;
  senderName: string;
  smtpHost: string;
}

const HISTORIAL_RETENCION_DIAS = 14;
const HISTORIAL_MAX_ITEMS = 8;
const HISTORIAL_MAX_CON_IMAGEN = 0; // No guardar PNG base64 de ~1.5 MB en la BD para ahorrar >99% de tráfico
export const AGENDA_RETENCION_DIAS = 30;

/**
 * Auto-purga únicamente reservas de Agenda cuya fecha ya pasó hace más de 30 días (hora Perú).
 * Nunca elimina sustentaciones futuras ni recientes, y conserva intacto el padrón de Tesistas.
 */
export function purgarSustentacionesAntiguas(
  items: SustentacionJuevesItem[],
  diasMax = AGENDA_RETENCION_DIAS
): SustentacionJuevesItem[] {
  return (Array.isArray(items) ? items : []).filter((item) => {
    const dias = diasTranscurridosDesdePeru(item?.fecha || '');
    if (dias === null) return true;
    return dias <= diasMax;
  });
}

function parseFechaHistorialMs(fechaHora: string): number {
  if (!fechaHora) return 0;
  const iso = fechaHora.trim().replace(' ', 'T');
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function purgarHistorialDespachos(items: DespachoChatAnuncioItem[]): DespachoChatAnuncioItem[] {
  const ahora = Date.now();
  const limiteMs = HISTORIAL_RETENCION_DIAS * 24 * 60 * 60 * 1000;
  return (Array.isArray(items) ? items : [])
    .filter((item) => {
      const ts = parseFechaHistorialMs(item?.fechaHora || '');
      // Si no tiene fecha válida, conservarlo brevemente; si excede 14 días, auto-purgar
      if (!ts) return true;
      return ahora - ts <= limiteMs;
    })
    .slice(0, HISTORIAL_MAX_ITEMS)
    .map((item, idx) =>
      idx < HISTORIAL_MAX_CON_IMAGEN
        ? item
        : { ...item, flyerDataUrl: undefined }
    );
}

const normalizarClavePersona = (val: string): string =>
  String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(dr|dra|ms|mg|msc|ing|lic)\.?\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const NUEVOS_OFICIALES_KEY = 'unt_dir_nuevos_oficiales_v1';

export function mergeDirectorioOficial(
  actuales: IngenieroJuradoItem[]
): { merged: IngenieroJuradoItem[]; changed: boolean } {
  const lista = Array.isArray(actuales) ? actuales : [];
  const correosExistentes = new Set(
    lista.map((i) => String(i?.correo || '').trim().toLowerCase()).filter(Boolean)
  );
  const nombresExistentes = new Set(
    lista.map((i) => normalizarClavePersona(i?.nombre || '')).filter(Boolean)
  );

  // Si ya contiene docentes oficiales del catálogo UNT (ing-unt-*), respetar cambios de Secretaría,
  // completar correos vacíos confirmados y añadir nuevos ingresos oficiales (ej. ing-unt-26) una sola vez
  const yaSembrado = lista.some((item) => String(item?.id || '').startsWith('ing-unt-'));
  if (yaSembrado) {
    const mapaOficial = new Map(INITIAL_DIRECTORIO_JURADO.map((of) => [of.id, of]));
    let changed = false;
    const corregidos = lista.map((item) => {
      let next = item;
      const nomNorm = normalizarClavePersona(item?.nombre || '');
      const corLow = String(item?.correo || '').trim().toLowerCase();
      // Corrección ortográfica oficial: Ms. José Luis González Sánchez (jgonzalez@unitru.edu.pe)
      if (
        item.id === 'ing-unt-11' ||
        nomNorm === 'jose luis gonzales sanchez' ||
        corLow === 'jgonzales@unitru.edu.pe'
      ) {
        if (
          item.nombre !== 'Ms. José Luis González Sánchez' ||
          corLow !== 'jgonzalez@unitru.edu.pe'
        ) {
          changed = true;
          next = {
            ...item,
            nombre: 'Ms. José Luis González Sánchez',
            correo: 'jgonzalez@unitru.edu.pe'
          };
        }
      }
      if (!String(next?.correo || '').trim()) {
        const oficial = mapaOficial.get(next.id);
        if (oficial?.correo) {
          changed = true;
          next = { ...next, correo: oficial.correo };
        }
      }
      return next;
    });

    // Deduplicar registros repetidos por nombre normalizado o correo (conservando el oficial si existe)
    const vistosNombre = new Set<string>();
    const vistosCorreo = new Set<string>();
    const actualizados: IngenieroJuradoItem[] = [];
    const ordenPrioridad = [...corregidos].sort((a, b) => {
      const aOf = String(a?.id || '').startsWith('ing-unt-') ? 0 : 1;
      const bOf = String(b?.id || '').startsWith('ing-unt-') ? 0 : 1;
      return aOf - bOf;
    });
    for (const item of ordenPrioridad) {
      const nKey = normalizarClavePersona(item?.nombre || '').replace(/gonzales/g, 'gonzalez');
      const cKey = String(item?.correo || '').trim().toLowerCase();
      if ((nKey && vistosNombre.has(nKey)) || (cKey && vistosCorreo.has(cKey))) {
        changed = true;
        continue;
      }
      if (nKey) vistosNombre.add(nKey);
      if (cKey) vistosCorreo.add(cKey);
      actualizados.push(item);
    }

    let yaAgregados: string[] = [];
    try {
      const rawFlags = localStorage.getItem(NUEVOS_OFICIALES_KEY);
      yaAgregados = rawFlags ? JSON.parse(rawFlags) : [];
    } catch {}

    const idsPresentes = new Set(actualizados.map((i) => i.id));
    const nuevosPendientes = INITIAL_DIRECTORIO_JURADO.filter((of) => {
      const num = parseInt(of.id.replace('ing-unt-', ''), 10);
      const esIngresoOficial = (!Number.isNaN(num) && num >= 26) || of.id === 'ing-unt-11';
      if (!esIngresoOficial) return false;
      if (yaAgregados.includes(of.id) || idsPresentes.has(of.id)) return false;
      const correoLow = of.correo.trim().toLowerCase();
      const nombreNorm = normalizarClavePersona(of.nombre);
      if (correoLow && vistosCorreo.has(correoLow)) return false;
      if (nombreNorm && vistosNombre.has(nombreNorm.replace(/gonzales/g, 'gonzalez'))) return false;
      return true;
    });

    if (nuevosPendientes.length > 0) {
      changed = true;
      actualizados.push(...nuevosPendientes);
      actualizados.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      try {
        localStorage.setItem(
          NUEVOS_OFICIALES_KEY,
          JSON.stringify(Array.from(new Set([...yaAgregados, ...nuevosPendientes.map((n) => n.id)])))
        );
      } catch {}
    }

    return { merged: actualizados, changed };
  }

  const faltantes = INITIAL_DIRECTORIO_JURADO.filter((oficial) => {
    const correo = oficial.correo.trim().toLowerCase();
    const nombreNorm = normalizarClavePersona(oficial.nombre);
    if (correo && correosExistentes.has(correo)) return false;
    if (nombreNorm && nombresExistentes.has(nombreNorm)) return false;
    return true;
  });

  if (faltantes.length === 0) {
    return { merged: lista, changed: false };
  }

  return { merged: [...lista, ...faltantes], changed: true };
}

export const logisticaSecretariaService = {
  getSeguimientos(): SeguimientoTesisItem[] {
    return storageService.get<SeguimientoTesisItem[]>(SEGUIMIENTO_KEY, INITIAL_SEGUIMIENTO_LOGISTICO);
  },

  async saveSeguimientos(items: SeguimientoTesisItem[]): Promise<void> {
    storageService.set(SEGUIMIENTO_KEY, items);
    await driveApiService.saveCollection('seguimientoLogistico', items);
  },

  getDirectorioJurado(): IngenieroJuradoItem[] {
    const raw = storageService.get<IngenieroJuradoItem[]>(JURADO_KEY, INITIAL_DIRECTORIO_JURADO);
    const { merged, changed } = mergeDirectorioOficial(raw);
    if (changed) {
      storageService.set(JURADO_KEY, merged);
    }
    return merged;
  },

  async saveDirectorioJurado(items: IngenieroJuradoItem[]): Promise<void> {
    storageService.set(JURADO_KEY, items);
    await driveApiService.saveCollection('directorioJurado', items);
  },

  getSustentacionesJueves(): SustentacionJuevesItem[] {
    const raw = storageService.get<SustentacionJuevesItem[]>(SUSTENTACIONES_JUEVES_KEY, INITIAL_SUSTENTACIONES_JUEVES);
    const purgadas = purgarSustentacionesAntiguas(raw);
    if (purgadas.length !== raw.length) {
      storageService.set(SUSTENTACIONES_JUEVES_KEY, purgadas);
    }
    return purgadas;
  },

  async saveSustentacionesJueves(items: SustentacionJuevesItem[]): Promise<void> {
    const purgadas = purgarSustentacionesAntiguas(items);
    storageService.set(SUSTENTACIONES_JUEVES_KEY, purgadas);
    await driveApiService.saveCollection('sustentacionesJueves', purgadas);
  },

  getHistorialDespachos(): DespachoChatAnuncioItem[] {
    const raw = storageService.get<DespachoChatAnuncioItem[]>(HISTORIAL_DESPACHOS_KEY, INITIAL_HISTORIAL_DESPACHOS);
    const purgado = purgarHistorialDespachos(raw);
    if (purgado.length !== raw.length) {
      storageService.set(HISTORIAL_DESPACHOS_KEY, purgado);
    }
    return purgado;
  },

  async saveHistorialDespachos(items: DespachoChatAnuncioItem[]): Promise<void> {
    const purgado = purgarHistorialDespachos(items);
    storageService.set(HISTORIAL_DESPACHOS_KEY, purgado);
    await driveApiService.saveCollection('historialDespachos', purgado);
  },

  getInstruccionesPasos(): InstruccionPasoItem[] {
    return storageService.get<InstruccionPasoItem[]>(INSTRUCCIONES_PASOS_KEY, INITIAL_INSTRUCCIONES_PASOS);
  },

  async saveInstruccionesPasos(items: InstruccionPasoItem[]): Promise<void> {
    storageService.set(INSTRUCCIONES_PASOS_KEY, items);
    await driveApiService.saveCollection('instruccionesSustentacion', items);
  },

  getTituloSustentaciones(): { titulo: string; subtitulo: string; horario: string } {
    return storageService.get(TITULO_SUSTENTACIONES_KEY, {
      titulo: 'Sustentaciones Programadas',
      subtitulo: 'Fechas agendadas por Secretaría de Escuela',
      horario: 'Jueves de 11:00 a.m. a 1:00 p.m.'
    });
  },

  saveTituloSustentaciones(datos: { titulo: string; subtitulo: string; horario: string }): void {
    storageService.set(TITULO_SUSTENTACIONES_KEY, datos);
  },

  getDudasPendientes(): DudaTesistaPendiente[] {
    return storageService.get<DudaTesistaPendiente[]>(DUDAS_PENDIENTES_KEY, []);
  },

  async saveDudasPendientes(items: DudaTesistaPendiente[]): Promise<void> {
    storageService.set(DUDAS_PENDIENTES_KEY, items);
    await driveApiService.saveCollection('dudasSinResponder', items);
  },

  async registrarDudaTesista(params: {
    codigoMatricula?: string;
    tesistaNombre?: string;
    pregunta: string;
    categoriaSugerida?: string;
  }): Promise<DudaTesistaPendiente> {
    const actuales = this.getDudasPendientes();
    const nueva: DudaTesistaPendiente = {
      id: `duda-${Date.now()}`,
      codigoMatricula: params.codigoMatricula?.replace(/\D/g, '').slice(0, 10) || undefined,
      tesistaNombre: params.tesistaNombre?.trim() || undefined,
      pregunta: params.pregunta.trim(),
      categoriaSugerida: params.categoriaSugerida?.trim() || 'Trámite',
      fechaHora: new Date().toLocaleString('es-PE', { hour12: false }),
      estado: 'pendiente'
    };
    await this.saveDudasPendientes([nueva, ...actuales]);
    pushClientService.notifySecretaria({
      title: '💬 Nueva duda de tesista sin respuesta oficial',
      body: nueva.pregunta.slice(0, 110),
      url: '/',
      tag: nueva.id
    });
    return nueva;
  },

  getConfigColacion(): ConfigColacion {
    return storageService.get<ConfigColacion>(CONFIG_COLACION_KEY, DEFAULT_CONFIG_COLACION);
  },

  async saveConfigColacion(cfg: ConfigColacion): Promise<void> {
    storageService.set(CONFIG_COLACION_KEY, cfg);
    await driveApiService.saveCollection('configColacion', cfg);
  },

  async notificarCambioEtapaAutomatico(item: SeguimientoTesisItem): Promise<number> {
    const estMeta = ESTACIONES_LOGISTICAS.find((e) => e.id === item.estacionActual);
    const nombreEtapa = estMeta ? estMeta.nombre : `Etapa ${item.estacionActual}`;
    const tituloCorto = item.tituloTesis.length > 72 ? `${item.tituloTesis.slice(0, 69)}...` : item.tituloTesis;
    const prefijo =
      item.semaforo === 'incidencia'
        ? '⚠️ Atención en tu tesis'
        : item.estacionActual === 4
        ? '🎓 ¡Tu tesis ya está lista para sustentar!'
        : item.estacionActual === 8
        ? '🎉 ¡Tu expediente está listo para Colación!'
        : `🎓 ¡Tu tesis avanzó a ${nombreEtapa}!`;

    const cuerpo =
      item.semaforo === 'incidencia' && item.notasSecretaria
        ? `${item.notasSecretaria} · "${tituloCorto}"`
        : `${estMeta?.descripcion || 'Revisa tu siguiente paso oficial en el sistema.'} · "${tituloCorto}"`;

    const matriculas = [item.codigoMatricula, item.tesista2Codigo]
      .map((m) => String(m || '').replace(/\D/g, ''))
      .filter((m) => m.length === 10);
    let totalPushed = 0;
    for (const mat of Array.from(new Set(matriculas))) {
      const res = await pushClientService.notifyThesisUpdate({
        codigoMatricula: mat,
        title: prefijo,
        body: cuerpo.slice(0, 220),
        url: '/',
        tag: `tesis-${mat}-est-${item.estacionActual}`,
        tipo: item.semaforo === 'incidencia' ? 'observacion' : 'estado',
        urgente: true
      });
      totalPushed += res.pushedCount;
    }
    return totalPushed;
  },

  async getEmailStatus(): Promise<EmailConfigStatus> {
    try {
      const res = await fetch('/api/correo/status');
      if (!res.ok) throw new Error('Error');
      return await res.json();
    } catch {
      return {
        configured: true,
        serverTransportReady: false,
        mode: 'unitru-prelinked',
        senderEmail: 'cchau@unitru.edu.pe',
        senderName: 'Srta. Celia — Secretaría Académica Ing. Industrial UNT',
        smtpHost: 'smtp.gmail.com'
      };
    }
  },

  async getMailOAuthUrl(): Promise<{ authUrl: string; redirectUri: string }> {
    const res = await fetch('/api/correo/oauth-url');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falta activar GOOGLE_CLIENT_ID en el servidor.');
    return data;
  },

  async disconnectMailOAuth(): Promise<EmailConfigStatus> {
    const res = await fetch('/api/correo/oauth-disconnect', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo desconectar la cuenta.');
    return data;
  },

  async saveEmailConfig(params: {
    senderEmail: string;
    senderName: string;
    appPassword?: string;
    appsScriptUrl?: string;
    smtpHost?: string;
  }): Promise<EmailConfigStatus> {
    const res = await fetch('/api/correo/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar la configuración de correo.');
    return data;
  },

  async enviarDespachoCorreo(params: {
    asunto: string;
    mensaje: string;
    tesistasCorreos: string[];
    juradoCorreos: string[];
    flyerDataUrl?: string;
    flyerNombre?: string;
    adjuntos?: { fileName: string; mimeType: string; base64Data: string }[];
  }): Promise<{
    ok: boolean;
    mode: 'smtp-direct' | 'registro-interno';
    recipientsCount: number;
    recipients: string[];
    message: string;
  }> {
    const res = await fetch('/api/correo/enviar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo procesar el envío.');
    return data;
  },

  async getFacebookStatus(): Promise<{
    connected: boolean;
    oauthConfigured?: boolean;
    pageId: string;
    pageName: string;
    pageUrl: string;
    pages?: { id: string; name: string; link: string }[];
    source: string;
  }> {
    try {
      const res = await fetch('/api/facebook/status');
      if (!res.ok) throw new Error('Error');
      return await res.json();
    } catch {
      return {
        connected: false,
        oauthConfigured: false,
        pageId: '',
        pageName: '',
        pageUrl: 'https://www.facebook.com/escueladeingenieriaindustrialunt',
        pages: [],
        source: 'none'
      };
    }
  },

  async getFacebookOAuthUrl(): Promise<{ authUrl: string; redirectUri: string }> {
    const res = await fetch('/api/facebook/oauth-url');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falta activar FACEBOOK_APP_ID / FACEBOOK_APP_SECRET en el servidor.');
    return data;
  },

  async selectFacebookPage(pageId: string): Promise<{
    connected: boolean;
    oauthConfigured?: boolean;
    pageId: string;
    pageName: string;
    pageUrl: string;
    pages?: { id: string; name: string; link: string }[];
    source: string;
  }> {
    const res = await fetch('/api/facebook/select-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageId })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo cambiar de página.');
    return data;
  },

  async saveFacebookConfig(params: {
    pageId: string;
    pageAccessToken: string;
    pageName?: string;
  }): Promise<{
    connected: boolean;
    oauthConfigured?: boolean;
    pageId: string;
    pageName: string;
    pageUrl: string;
    pages?: { id: string; name: string; link: string }[];
    source: string;
  }> {
    const res = await fetch('/api/facebook/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar la configuración de Facebook.');
    return data;
  },

  async disconnectFacebook(): Promise<{
    connected: boolean;
    oauthConfigured?: boolean;
    pageId: string;
    pageName: string;
    pageUrl: string;
    pages?: { id: string; name: string; link: string }[];
    source: string;
  }> {
    const res = await fetch('/api/facebook/disconnect', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo desconectar Facebook.');
    return data;
  },

  async publicarFlyerFacebook(params: {
    imageDataUrl: string;
    fileName?: string;
  }): Promise<{
    ok: boolean;
    photoId: string;
    postId: string;
    postUrl: string;
    pageName: string;
    message: string;
  }> {
    const res = await fetch('/api/facebook/publicar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo publicar en Facebook.');
    return data;
  }
};
