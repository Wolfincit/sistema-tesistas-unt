/**
 * Servidor de Producción Independiente — Sistema de Gestión de Tesistas UNT
 * Sirve la aplicación web compilada (dist/) y la API en tiempo real del
 * Repositorio Multi-Universidad de Ingeniería Industrial (/api/repositorio/*).
 * Listo para desplegar bajo cualquier dominio institucional (ej. industrial.unitru.edu.pe).
 *
 * Uso:
 *   npm run build
 *   npm start
 *   (o PORT=8080 node server/index.mjs)
 */

import './envLoader.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  UNIVERSIDADES_CONFIG,
  buscarTesisEnVivo,
  abrirStreamPdfReal
} from './repositorioEngine.mjs';
import {
  getEmailStatus,
  getEmailStatusHydrated,
  saveEmailConfig,
  dispatchAnnouncementEmail
} from './emailEngine.mjs';
import {
  getFacebookStatusHydrated,
  buildFacebookOAuthUrl,
  handleFacebookOAuthCallback,
  selectFacebookPage,
  saveFacebookConfig,
  disconnectFacebook,
  publishFlyerImageToFacebook
} from './facebookEngine.mjs';
import {
  getVapidPublicKey,
  registerPushSubscription,
  unregisterPushSubscription,
  getSubscriptionsStats,
  getNotificationsForMatricula,
  markNotificationRead,
  dispatchPushNotification,
  runThursdayRemindersCheck,
  hydratePushStateFromTurso,
  flushPushTursoWrites
} from './pushEngine.mjs';
import { getTursoConfigInfo, tursoGetJson, tursoSetJson } from './tursoEngine.mjs';
import {
  saveOAuthCredentials,
  buildOAuthAuthUrl,
  buildMailOAuthUrl,
  handleOAuthCallback,
  disconnectDrive,
  getDriveStatus,
  listDriveFolders,
  createDriveFolder,
  selectRootFolder,
  getDbState,
  saveDbCollection,
  uploadDocumentoTesista,
  uploadAudioFile,
  uploadFormatoFile,
  streamFileById,
  deleteFileById,
  deleteTesistaFolderComplete,
  autoHealDriveConnection,
  exportMigrationBundle,
  importMigrationBundle,
  getEnvMigrationSnippet
} from './googleDriveEngine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.pdf': 'application/pdf',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const MAX_REQ_PER_WINDOW = 180;
const SCRAPER_UA_RE = /(scrapy|python-requests|python-urllib|httrack|libwww-perl|go-http-client|sqlmap|nikto|nmap|masscan)/i;

// ======================================================
// UTILIDADES DE RECUPERACIÓN DE CONTRASEÑA SECRETARÍA
// ======================================================
const SALT_INSTITUCIONAL_AUTH = 'UNT::ING_INDUSTRIAL::2026::TITULACION::';
const RESET_CODES_TURSO_KEY = 'unt_auth_reset_codes_v1';
const memoryResetCodes = {};

function hashPasswordSaltedServer(rawValue) {
  const clean = String(rawValue || '').trim();
  if (clean.startsWith('sha256:')) return clean;
  const hex = crypto
    .createHash('sha256')
    .update(`${SALT_INSTITUCIONAL_AUTH}${clean}`)
    .digest('hex');
  return `sha256:${hex}`;
}

function getDefaultSecretariasSeed() {
  const defaultHash = hashPasswordSaltedServer('UNT2026*');
  return [
    {
      id: 'sec-unt-001',
      correo: 'secretaria.industrial@unitru.edu.pe',
      nombre: 'Secretaría Académica Principal',
      cargo: 'Secretaría de Escuela — Ing. Industrial',
      fechaRegistro: '2026-03-01',
      activo: true,
      password: defaultHash,
      passwordCambiada: false
    },
    {
      id: 'sec-unt-002',
      correo: 'grados.industrial@unitru.edu.pe',
      nombre: 'Asistente de Grados y Títulos',
      cargo: 'Mesa de Partes y Expedientes — Ing. Industrial',
      fechaRegistro: '2026-03-01',
      activo: true,
      password: defaultHash,
      passwordCambiada: false
    }
  ];
}

async function loadResetCodesStore() {
  const fromTurso = await tursoGetJson(RESET_CODES_TURSO_KEY).catch(() => null);
  if (fromTurso && typeof fromTurso === 'object') {
    return { ...memoryResetCodes, ...fromTurso };
  }
  return { ...memoryResetCodes };
}

async function saveResetCodesStore(store) {
  Object.keys(memoryResetCodes).forEach((k) => delete memoryResetCodes[k]);
  Object.assign(memoryResetCodes, store);
  await tursoSetJson(RESET_CODES_TURSO_KEY, store).catch(() => {});
}

async function loadSecretariasForAuth(origin) {
  const db = await getDbState({ forceDrivePull: false, origin });
  const raw = db?.collections?.cuentasSecretaria;
  if (Array.isArray(raw) && raw.length > 0) return raw;
  return getDefaultSecretariasSeed();
}

function getRequestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

function readRawBody(req, maxBytes = 27 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('El archivo excede el tamaño máximo permitido (25 MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  const raw = await readRawBody(req, maxBytes);
  if (!raw.length) return {};
  return JSON.parse(raw.toString('utf-8'));
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function decodeHeaderVal(val, fallback = '') {
  if (!val) return fallback;
  try {
    return decodeURIComponent(String(val));
  } catch {
    return String(val);
  }
}

export async function handleApiRequest(req, res) {
  // Cabeceras de blindaje y seguridad Anti-Scraping / Anti-XSS
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  const ua = String(req.headers['user-agent'] || '');
  if (SCRAPER_UA_RE.test(ua)) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Acceso denegado: Herramienta de scraping automatizado bloqueada.' }));
    return true;
  }

  const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
  const now = Date.now();
  const entry = rateLimitMap.get(clientIp) || { count: 0, start: now };
  if (now - entry.start > RATE_LIMIT_WINDOW_MS) {
    entry.count = 1;
    entry.start = now;
  } else {
    entry.count += 1;
  }
  rateLimitMap.set(clientIp, entry);

  if (entry.count > MAX_REQ_PER_WINDOW) {
    res.statusCode = 429;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Demasiadas peticiones. Protección anti-scraping activada temporalmente.' }));
    return true;
  }

  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (urlObj.pathname === '/api/repositorio/universidades') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.end(
      JSON.stringify({
        universidades: UNIVERSIDADES_CONFIG.map(({ id, sigla, nombre, rankingLabel, fija, base, coleccionNombre }) => ({
          id,
          sigla,
          nombre,
          rankingLabel,
          fija,
          base,
          coleccionNombre
        }))
      })
    );
    return true;
  }

  if (urlObj.pathname === '/api/repositorio/buscar') {
    const query = urlObj.searchParams.get('q') || '';
    const unisRaw = urlObj.searchParams.get('universidades') || 'UNT';
    const universidades = unisRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const limitePorUni = Math.min(60, Math.max(4, parseInt(urlObj.searchParams.get('limit') || '12', 10) || 12));
    const force = urlObj.searchParams.get('force') === '1';

    try {
      const data = await buscarTesisEnVivo({ query, universidades, limitePorUni, force });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(data));
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Error consultando repositorios externos', detalle: err.message }));
    }
    return true;
  }

  if (urlObj.pathname === '/api/repositorio/pdf') {
    const mode = urlObj.searchParams.get('mode') === 'download' ? 'download' : 'inline';
    const uni = urlObj.searchParams.get('uni') || 'UNT';
    const uuid = urlObj.searchParams.get('uuid') || '';
    const url = urlObj.searchParams.get('url') || '';
    const autor = urlObj.searchParams.get('autor') || 'Tesista';
    const anio = urlObj.searchParams.get('anio') || '2025';
    const handle = urlObj.searchParams.get('handle') || 'https://repositorio.unitru.edu.pe';

    const slugAutor =
      autor
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32) || 'Autor';
    const fileName = `Tesis_${uni}_${anio}_${slugAutor}.pdf`;
    const directBitstream = url && url.startsWith('http') ? url : handle;

    try {
      const streamInfo = await abrirStreamPdfReal({ uni, uuid, url });
      if (streamInfo && streamInfo.body) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/pdf');
        if (streamInfo.contentLength) {
          res.setHeader('Content-Length', String(streamInfo.contentLength));
        }
        res.setHeader(
          'Content-Disposition',
          `${mode === 'download' ? 'attachment' : 'inline'}; filename="${fileName}"`
        );
        res.setHeader('Cache-Control', 'public, max-age=1800');
        Readable.fromWeb(streamInfo.body).pipe(res);
        return true;
      }
    } catch {
      // Fallback below
    }

    // Redirigir directamente al bitstream oficial (para que el navegador del usuario lo abra con su sesión)
    res.statusCode = 302;
    res.setHeader('Location', directBitstream);
    res.end();
    return true;
  }

  // ======================================================
  // API GOOGLE DRIVE (OAUTH 2.0 + EXPLORADOR DE CARPETAS)
  // ======================================================
  if (urlObj.pathname === '/api/drive/status' && req.method === 'GET') {
    try {
      const status = await getDriveStatus(getRequestOrigin(req));
      sendJson(res, 200, status);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/credentials' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = saveOAuthCredentials(body);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/auth-url' && req.method === 'GET') {
    try {
      const out = buildOAuthAuthUrl(getRequestOrigin(req));
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/callback' && req.method === 'GET') {
    const code = urlObj.searchParams.get('code') || '';
    const state = urlObj.searchParams.get('state') || '';
    const errParam = urlObj.searchParams.get('error') || '';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (errParam || !code) {
      res.statusCode = 200;
      res.end(`<!doctype html><html lang="es"><body style="font-family:system-ui;padding:32px;text-align:center;background:#f8fafc;color:#0f172a">
        <h2>Autorización cancelada</h2>
        <p>${errParam || 'No se recibió código de Google.'}</p>
        <script>
          if (window.opener) window.opener.postMessage({ type: 'UNT_DRIVE_ERROR', error: ${JSON.stringify(errParam || 'Autorización cancelada')} }, '*');
          setTimeout(() => window.close(), 1500);
        </script>
      </body></html>`);
      return true;
    }

    try {
      const info = await handleOAuthCallback({ code, state, origin: getRequestOrigin(req) });
      res.statusCode = 200;
      res.end(`<!doctype html><html lang="es"><body style="font-family:system-ui;padding:32px;text-align:center;background:#082F64;color:#fff">
        <h2 style="margin-bottom:8px;">✅ Correo institucional conectado correctamente</h2>
        <p style="color:#bfdbfe;font-size:14px;">Cuenta: <strong>${info.accountEmail || 'Cuenta Google'}</strong></p>
        <p style="font-size:12px;color:#fde68a;">Esta ventana se cerrará automáticamente...</p>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'UNT_DRIVE_CONNECTED', email: ${JSON.stringify(info.accountEmail || '')}, name: ${JSON.stringify(info.accountName || '')} }, '*');
            window.opener.postMessage({ type: 'UNT_MAIL_CONNECTED', email: ${JSON.stringify(info.accountEmail || '')}, name: ${JSON.stringify(info.accountName || '')} }, '*');
          }
          setTimeout(() => window.close(), 900);
        </script>
      </body></html>`);
    } catch (err) {
      res.statusCode = 200;
      res.end(`<!doctype html><html lang="es"><body style="font-family:system-ui;padding:32px;text-align:center;background:#fff1f2;color:#881337">
        <h2>No se pudo conectar Google Drive</h2>
        <p>${err.message}</p>
        <script>
          if (window.opener) window.opener.postMessage({ type: 'UNT_DRIVE_ERROR', error: ${JSON.stringify(err.message)} }, '*');
        </script>
      </body></html>`);
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/disconnect' && req.method === 'POST') {
    try {
      const out = await disconnectDrive();
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/folders' && req.method === 'GET') {
    try {
      const parentId = urlObj.searchParams.get('parentId') || 'root';
      const q = urlObj.searchParams.get('q') || '';
      const out = await listDriveFolders(parentId, q);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/folders' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = await createDriveFolder(body.name || 'Expedientes_Ing_Industrial_UNT', body.parentId || 'root');
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/select-root' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = await selectRootFolder(body.folderIdOrLink || body.folderId || '');
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/migration-export' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const bundle = exportMigrationBundle(body.passphrase);
      sendJson(res, 200, bundle);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/migration-import' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const status = await importMigrationBundle(body.bundle, body.passphrase);
      sendJson(res, 200, status);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/drive/env-template' && req.method === 'GET') {
    try {
      sendJson(res, 200, getEnvMigrationSnippet());
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // ======================================================
  // API BASE DE DATOS COMPARTIDA (GOOGLE DRIVE / LOCAL)
  // ======================================================
  if (urlObj.pathname === '/api/db/state' && req.method === 'GET') {
    try {
      const force = urlObj.searchParams.get('force') === '1';
      const state = await getDbState({ forceDrivePull: force, origin: getRequestOrigin(req) });
      // Aligerar historialDespachos legados que contenían PNGs base64 (>20 KB) para evitar consumo excesivo de ancho de banda
      const compactState =
        state?.collections && Array.isArray(state.collections.historialDespachos)
          ? {
              ...state,
              collections: {
                ...state.collections,
                historialDespachos: state.collections.historialDespachos.map((item) =>
                  item && typeof item.flyerDataUrl === 'string' && item.flyerDataUrl.length > 20000
                    ? { ...item, flyerDataUrl: undefined }
                    : item
                )
              }
            }
          : state;
      const bodyStr = JSON.stringify(compactState);
      const etag = `"${crypto.createHash('sha1').update(bodyStr).digest('hex')}"`;
      if (!force && req.headers['if-none-match'] === etag) {
        res.writeHead(304, {
          ETag: etag,
          'Cache-Control': 'no-cache',
          'Access-Control-Allow-Origin': '*'
        });
        res.end();
        return true;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        ETag: etag,
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(bodyStr);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname.startsWith('/api/db/collection/') && req.method === 'PUT') {
    try {
      const name = decodeURIComponent(urlObj.pathname.slice('/api/db/collection/'.length));
      const body = await readJsonBody(req, 10 * 1024 * 1024);
      const out = await saveDbCollection(name, body.data);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  // ======================================================
  // API SUBIDA, VISOR Y BORRADO REAL DE ARCHIVOS (PDF / AUDIOS / FORMATOS)
  // ======================================================
  if (urlObj.pathname === '/api/files/upload-documento' && req.method === 'POST') {
    try {
      const buffer = await readRawBody(req, 26 * 1024 * 1024);
      const out = await uploadDocumentoTesista({
        tesistaId: decodeHeaderVal(req.headers['x-tesista-id'], 'tesista'),
        tesistaNombre: decodeHeaderVal(req.headers['x-tesista-nombre'], 'Tesista UNT'),
        tesistaCodigo: decodeHeaderVal(req.headers['x-tesista-codigo'], ''),
        tipoId: decodeHeaderVal(req.headers['x-tipo-id'], 'documento'),
        fileName: decodeHeaderVal(req.headers['x-file-name'], 'documento.pdf'),
        mimeType: String(req.headers['content-type'] || 'application/pdf'),
        anteriorFileId: decodeHeaderVal(req.headers['x-anterior-file-id'], ''),
        buffer
      });
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/files/upload-audio' && req.method === 'POST') {
    try {
      const buffer = await readRawBody(req, 13 * 1024 * 1024);
      const out = await uploadAudioFile({
        fileName: decodeHeaderVal(req.headers['x-file-name'], `nota_voz_${Date.now()}.webm`),
        mimeType: String(req.headers['content-type'] || 'audio/webm'),
        buffer
      });
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/files/upload-formato' && req.method === 'POST') {
    try {
      const buffer = await readRawBody(req, 26 * 1024 * 1024);
      const out = await uploadFormatoFile({
        fileName: decodeHeaderVal(req.headers['x-file-name'], 'formato_unt.pdf'),
        mimeType: String(req.headers['content-type'] || 'application/pdf'),
        buffer
      });
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/files/delete-tesista-folder' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = await deleteTesistaFolderComplete(body);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname.startsWith('/api/files/') && req.method === 'GET') {
    try {
      const fileId = urlObj.pathname.slice('/api/files/'.length);
      const download = urlObj.searchParams.get('download') === '1';
      const customName = urlObj.searchParams.get('name') || '';
      await streamFileById(fileId, res, { download, customName });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname.startsWith('/api/files/') && req.method === 'DELETE') {
    try {
      const fileId = urlObj.pathname.slice('/api/files/'.length);
      const out = await deleteFileById(fileId);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // ======================================================
  // API DESPACHO DE CORREOS Y FLYERS (TESISTAS Y JURADO)
  // ======================================================
  if (urlObj.pathname === '/api/correo/status' && req.method === 'GET') {
    try {
      sendJson(res, 200, await getEmailStatusHydrated());
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/correo/oauth-url' && req.method === 'GET') {
    try {
      sendJson(res, 200, buildMailOAuthUrl(getRequestOrigin(req)));
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/correo/oauth-disconnect' && req.method === 'POST') {
    try {
      await disconnectDrive();
      sendJson(res, 200, await getEmailStatusHydrated());
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/correo/config' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = saveEmailConfig(body);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/correo/enviar' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req, 18 * 1024 * 1024);
      const out = await dispatchAnnouncementEmail(body);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'No se pudo procesar el envío de correo.' });
    }
    return true;
  }

  // ======================================================
  // API PUBLICACIÓN DIRECTA DE FLYERS EN FACEBOOK (SOLO IMAGEN)
  // ======================================================
  if (urlObj.pathname === '/api/facebook/status' && req.method === 'GET') {
    try {
      sendJson(res, 200, await getFacebookStatusHydrated());
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/facebook/oauth-url' && req.method === 'GET') {
    try {
      sendJson(res, 200, buildFacebookOAuthUrl(getRequestOrigin(req)));
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'Falta configurar la app de Facebook en el servidor.' });
    }
    return true;
  }

  if (urlObj.pathname === '/api/facebook/oauth-callback' && req.method === 'GET') {
    const code = urlObj.searchParams.get('code') || '';
    const errParam =
      urlObj.searchParams.get('error_description') ||
      urlObj.searchParams.get('error_message') ||
      urlObj.searchParams.get('error') ||
      '';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (errParam || !code) {
      res.statusCode = 200;
      res.end(`<!doctype html><html lang="es"><body style="font-family:system-ui;padding:32px;text-align:center;background:#f8fafc;color:#0f172a">
        <h2>Conexión con Facebook cancelada</h2>
        <p>${errParam || 'No se recibió autorización de Facebook.'}</p>
        <script>
          if (window.opener) window.opener.postMessage({ type: 'UNT_FB_ERROR', error: ${JSON.stringify(errParam || 'Autorización cancelada')} }, '*');
          setTimeout(() => window.close(), 1500);
        </script>
      </body></html>`);
      return true;
    }

    try {
      const info = await handleFacebookOAuthCallback({ code, origin: getRequestOrigin(req) });
      res.statusCode = 200;
      res.end(`<!doctype html><html lang="es"><body style="font-family:system-ui;padding:32px;text-align:center;background:#1877F2;color:#fff">
        <h2 style="margin-bottom:8px;">✅ Página de Facebook conectada</h2>
        <p style="font-size:15px;">Página: <strong>${info.pageName}</strong></p>
        <p style="font-size:12px;opacity:0.9;">Token permanente guardado. Esta ventana se cerrará sola...</p>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'UNT_FB_CONNECTED', pageName: ${JSON.stringify(info.pageName)}, pageId: ${JSON.stringify(info.pageId)} }, '*');
          }
          setTimeout(() => window.close(), 900);
        </script>
      </body></html>`);
    } catch (err) {
      res.statusCode = 200;
      res.end(`<!doctype html><html lang="es"><body style="font-family:system-ui;padding:32px;text-align:center;background:#fff1f2;color:#881337">
        <h2>No se pudo conectar Facebook</h2>
        <p>${err.message}</p>
        <script>
          if (window.opener) window.opener.postMessage({ type: 'UNT_FB_ERROR', error: ${JSON.stringify(err.message)} }, '*');
        </script>
      </body></html>`);
    }
    return true;
  }

  if (urlObj.pathname === '/api/facebook/select-page' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = await selectFacebookPage(body?.pageId);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'No se pudo cambiar la página de Facebook.' });
    }
    return true;
  }

  if (urlObj.pathname === '/api/facebook/config' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = await saveFacebookConfig(body);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'No se pudo guardar la conexión de Facebook.' });
    }
    return true;
  }

  if (urlObj.pathname === '/api/facebook/disconnect' && req.method === 'POST') {
    try {
      const out = await disconnectFacebook();
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/facebook/publicar' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req, 12 * 1024 * 1024);
      const out = await publishFlyerImageToFacebook(body);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'No se pudo publicar el flyer en Facebook.' });
    }
    return true;
  }

  // ======================================================
  // API NOTIFICACIONES WEB PUSH (PWA CELULARES + BANDEJA)
  // ======================================================
  if (urlObj.pathname.startsWith('/api/push/')) {
    await hydratePushStateFromTurso(false);
  }

  if (urlObj.pathname === '/api/push/public-key' && req.method === 'GET') {
    try {
      const out = getVapidPublicKey();
      await flushPushTursoWrites();
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/push/stats' && req.method === 'GET') {
    try {
      sendJson(res, 200, getSubscriptionsStats());
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/push/subscribe' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = registerPushSubscription(body);
      await flushPushTursoWrites();
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/push/unsubscribe' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = unregisterPushSubscription(body?.endpoint);
      await flushPushTursoWrites();
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/push/notify' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = await dispatchPushNotification(body || {});
      await flushPushTursoWrites();
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/push/notifications' && req.method === 'GET') {
    try {
      const matricula = urlObj.searchParams.get('matricula') || '';
      sendJson(res, 200, { items: getNotificationsForMatricula(matricula) });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/push/notifications/read' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = markNotificationRead(body?.id);
      await flushPushTursoWrites();
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return true;
  }

  if (urlObj.pathname === '/api/push/check-reminders' && (req.method === 'POST' || req.method === 'GET')) {
    try {
      const db = await getDbState({ forceDrivePull: false });
      const susts = db?.collections?.sustentacionesJueves || [];
      const out = await runThursdayRemindersCheck(susts);
      await flushPushTursoWrites();
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return true;
  }

  // ======================================================
  // API RECUPERACIÓN SEGURA DE CONTRASEÑA (SECRETARÍA)
  // ======================================================
  if (urlObj.pathname === '/api/auth/recovery-options' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cleanEmail = String(body?.email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.endsWith('@unitru.edu.pe')) {
        sendJson(res, 400, { error: 'Ingrese un correo institucional válido (@unitru.edu.pe).' });
        return true;
      }

      const origin = getRequestOrigin(req);
      const cuentas = await loadSecretariasForAuth(origin);
      const mailSt = await getEmailStatusHydrated();
      const cuenta = cuentas.find((s) => String(s.correo || '').toLowerCase() === cleanEmail);
      const esCorreoOAuth = mailSt.oauthEmail && mailSt.oauthEmail.toLowerCase() === cleanEmail;

      if (!cuenta && !esCorreoOAuth) {
        sendJson(res, 404, {
          error: 'No encontramos una cuenta de Secretaría registrada con ese correo @unitru.edu.pe.'
        });
        return true;
      }
      if (cuenta && cuenta.activo === false) {
        sendJson(res, 403, { error: 'Esta cuenta de Secretaría se encuentra suspendida.' });
        return true;
      }

      sendJson(res, 200, {
        ok: true,
        email: cleanEmail,
        emailReady: Boolean(mailSt.serverTransportReady),
        hasSecurityQuestion: Boolean(cuenta?.respuestaRecuperacionHash && cuenta?.preguntaRecuperacion),
        securityQuestion: cuenta?.preguntaRecuperacion || ''
      });
    } catch (err) {
      sendJson(res, 500, { error: err.message || 'No se pudieron verificar las opciones de recuperación.' });
    }
    return true;
  }

  if (urlObj.pathname === '/api/auth/request-reset-code' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cleanEmail = String(body?.email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.endsWith('@unitru.edu.pe')) {
        sendJson(res, 400, { error: 'Ingrese un correo institucional válido (@unitru.edu.pe).' });
        return true;
      }

      const origin = getRequestOrigin(req);
      const cuentas = await loadSecretariasForAuth(origin);
      const mailSt = await getEmailStatusHydrated();
      const cuenta = cuentas.find((s) => String(s.correo || '').toLowerCase() === cleanEmail);
      const esCorreoOAuth = mailSt.oauthEmail && mailSt.oauthEmail.toLowerCase() === cleanEmail;

      if (!cuenta && !esCorreoOAuth) {
        sendJson(res, 404, { error: 'Cuenta de Secretaría no encontrada.' });
        return true;
      }
      if (cuenta && cuenta.activo === false) {
        sendJson(res, 403, { error: 'Esta cuenta se encuentra suspendida.' });
        return true;
      }
      if (!mailSt.serverTransportReady) {
        sendJson(res, 400, {
          error:
            'El envío automático por correo aún no está vinculado. Usa tu pregunta/palabra secreta de recuperación o vincula tu cuenta Google desde el panel.'
        });
        return true;
      }

      const code = String(crypto.randomInt(100000, 1000000));
      const store = await loadResetCodesStore();
      store[cleanEmail] = {
        codeHash: hashPasswordSaltedServer(code),
        expiresAt: Date.now() + 15 * 60 * 1000,
        attempts: 0
      };
      await saveResetCodesStore(store);

      await dispatchAnnouncementEmail({
        tesistasCorreos: [cleanEmail],
        juradoCorreos: [],
        asunto: '🔐 Código de recuperación de contraseña — Sistema Tesistas UNT',
        mensaje: `Hola${cuenta?.nombre ? ` ${cuenta.nombre}` : ''},\n\nSolicitaste restablecer la contraseña de acceso al Sistema de Gestión de Tesistas (Escuela de Ingeniería Industrial UNT).\n\nTu código de verificación es:\n\n${code}\n\nEste código vence en 15 minutos y es de un solo uso.\nSi no solicitaste este cambio, puedes ignorar este mensaje.`
      });

      sendJson(res, 200, {
        ok: true,
        expiresInMinutes: 15,
        sentTo: cleanEmail
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'No se pudo enviar el código de recuperación.' });
    }
    return true;
  }

  if (urlObj.pathname === '/api/auth/reset-password' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cleanEmail = String(body?.email || '').trim().toLowerCase();
      const method = String(body?.method || 'email_code');
      const codeOrAnswer = String(body?.codeOrAnswer || '').trim();
      const newPassword = String(body?.newPassword || '').trim();

      if (!cleanEmail || !cleanEmail.endsWith('@unitru.edu.pe')) {
        sendJson(res, 400, { error: 'Correo institucional inválido.' });
        return true;
      }
      if (newPassword.length < 6) {
        sendJson(res, 400, { error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
        return true;
      }
      if (!codeOrAnswer) {
        sendJson(res, 400, { error: 'Ingrese el código o respuesta de recuperación.' });
        return true;
      }

      const origin = getRequestOrigin(req);
      const cuentas = [...(await loadSecretariasForAuth(origin))];
      const idx = cuentas.findIndex((s) => String(s.correo || '').toLowerCase() === cleanEmail);

      if (method === 'security_question') {
        if (idx === -1 || !cuentas[idx].respuestaRecuperacionHash) {
          sendJson(res, 400, { error: 'Esta cuenta no tiene configurada una palabra secreta de recuperación.' });
          return true;
        }
        const hashIngresado = hashPasswordSaltedServer(codeOrAnswer.toLowerCase());
        if (hashIngresado !== cuentas[idx].respuestaRecuperacionHash) {
          sendJson(res, 400, { error: 'La respuesta de recuperación no coincide. Verifique e intente nuevamente.' });
          return true;
        }
      } else {
        const store = await loadResetCodesStore();
        const rec = store[cleanEmail];
        if (!rec) {
          sendJson(res, 400, { error: 'No hay un código activo para este correo. Solicita uno nuevo.' });
          return true;
        }
        if (Date.now() > Number(rec.expiresAt || 0)) {
          delete store[cleanEmail];
          await saveResetCodesStore(store);
          sendJson(res, 400, { error: 'El código expiró (15 minutos). Solicita un código nuevo.' });
          return true;
        }
        if (Number(rec.attempts || 0) >= 5) {
          delete store[cleanEmail];
          await saveResetCodesStore(store);
          sendJson(res, 429, { error: 'Demasiados intentos fallidos. Solicita un nuevo código.' });
          return true;
        }
        if (hashPasswordSaltedServer(codeOrAnswer) !== rec.codeHash) {
          rec.attempts = Number(rec.attempts || 0) + 1;
          store[cleanEmail] = rec;
          await saveResetCodesStore(store);
          sendJson(res, 400, {
            error: `Código incorrecto (intento ${rec.attempts} de 5). Revisa el correo recibido.`
          });
          return true;
        }
        delete store[cleanEmail];
        await saveResetCodesStore(store);
      }

      const newHash = hashPasswordSaltedServer(newPassword);
      if (idx !== -1) {
        cuentas[idx] = {
          ...cuentas[idx],
          password: newHash,
          passwordCambiada: true
        };
      } else {
        cuentas.unshift({
          id: `sec-${Date.now()}`,
          correo: cleanEmail,
          nombre: 'Secretaría Académica',
          cargo: 'Secretaría de Escuela — Ing. Industrial',
          fechaRegistro: new Date().toISOString().split('T')[0],
          activo: true,
          password: newHash,
          passwordCambiada: true
        });
      }

      await saveDbCollection('cuentasSecretaria', cuentas);
      sendJson(res, 200, {
        ok: true,
        message: 'Contraseña restablecida correctamente. Ya puedes ingresar con tu nueva clave.'
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'No se pudo restablecer la contraseña.' });
    }
    return true;
  }

  return false;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const server = http.createServer(async (req, res) => {
    if (req.url === '/healthz') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'sistema-tesistas-unt',
          turso: getTursoConfigInfo(),
          emailReady: Boolean(getEmailStatus().serverTransportReady)
        })
      );
      return;
    }

    if (
      req.url &&
      (req.url.startsWith('/api/repositorio/') ||
        req.url.startsWith('/api/drive/') ||
        req.url.startsWith('/api/db/') ||
        req.url.startsWith('/api/files/') ||
        req.url.startsWith('/api/correo/') ||
        req.url.startsWith('/api/facebook/') ||
        req.url.startsWith('/api/push/') ||
        req.url.startsWith('/api/auth/'))
    ) {
      const handled = await handleApiRequest(req, res);
      if (handled) return;
    }

    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    let safePath = path.normalize(decodeURIComponent(urlObj.pathname)).replace(/^(\.\.[/\\])+/, '');
    if (safePath === '/' || safePath === '\\') safePath = 'index.html';

    let filePath = path.join(DIST_DIR, safePath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }

    if (!fs.existsSync(filePath)) {
      res.statusCode = 404;
      res.end('Build no encontrado. Ejecute "npm run build" primero.');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    if (safePath.includes('assets')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (ext === '.html' || safePath.endsWith('sw.js') || ext === '.webmanifest') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    fs.createReadStream(filePath).pipe(res);
  });

  server.listen(PORT, HOST, () => {
    console.log(`✅ Sistema de Gestión de Tesistas UNT listo en http://${HOST}:${PORT}`);
    // Activar Seguro Automático al arrancar: auto-recupera llaves/Drive y sincroniza estado desde Turso
    autoHealDriveConnection().catch(() => {});
    hydratePushStateFromTurso().catch(() => {});
    // Revisión periódica automática de recordatorios de víspera de jueves (cada 6h en servidor 24/7)
    const runReminders = async () => {
      try {
        const db = await getDbState(false);
        const susts = db?.collections?.sustentacionesJueves || [];
        await runThursdayRemindersCheck(susts);
      } catch {
        // Silencioso
      }
    };
    setTimeout(runReminders, 15000);
    setInterval(runReminders, 6 * 3600 * 1000);
  });
}
