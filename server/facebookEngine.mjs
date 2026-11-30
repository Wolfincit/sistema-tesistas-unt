/**
 * Motor de Publicación Directa de Flyers a Página de Facebook (Meta Graph API v22.0)
 * Escuela Profesional de Ingeniería Industrial — Universidad Nacional de Trujillo.
 *
 * - Cero dependencias externas (usa fetch, FormData y Blob nativos de Node 22/24).
 * - Publica ÚNICAMENTE la imagen del flyer (sin texto/caption), tal como lo usa la Escuela.
 * - Soporta conexión en 1 clic vía Facebook OAuth 2.0 (intercambia automáticamente a
 *   Long-Lived User Token → Page Access Token permanente que NO caduca nunca) y también
 *   configuración manual (Page ID + Token) o por variables de entorno.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tursoGetJson, tursoSetJson } from './tursoEngine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RUNTIME_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'unt-tesistas-runtime')
  : __dirname;
if (!fs.existsSync(RUNTIME_DIR)) fs.mkdirSync(RUNTIME_DIR, { recursive: true });

const FB_CONFIG_PATH = path.join(RUNTIME_DIR, '.facebook-config.json');
const FB_TURSO_KEY = 'unt_facebook_page_config_v1';
const GRAPH_API_BASE = 'https://graph.facebook.com/v22.0';
const FB_OAUTH_DIALOG = 'https://www.facebook.com/v22.0/dialog/oauth';
const FB_OAUTH_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];

let memoryConfig = null;

function getFacebookAppCredentials() {
  const appId = String(process.env.FACEBOOK_APP_ID || '').trim();
  const appSecret = String(process.env.FACEBOOK_APP_SECRET || '').trim();
  return {
    appId,
    appSecret,
    configured: Boolean(appId && appSecret)
  };
}

function normalizeOrigin(origin) {
  const clean = String(origin || '').trim().replace(/\/+$/, '');
  return clean || 'https://sistema-tesistas-unt.vercel.app';
}

function readLocalConfig() {
  try {
    if (fs.existsSync(FB_CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(FB_CONFIG_PATH, 'utf-8'));
    }
  } catch {
    // Silencioso
  }
  return null;
}

function writeLocalConfig(cfg) {
  try {
    if (!cfg) {
      if (fs.existsSync(FB_CONFIG_PATH)) fs.unlinkSync(FB_CONFIG_PATH);
      return;
    }
    fs.writeFileSync(FB_CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
  } catch {
    // Silencioso
  }
}

async function resolveActiveConfig() {
  const envPageId = String(process.env.FACEBOOK_PAGE_ID || '').trim();
  const envToken = String(process.env.FACEBOOK_PAGE_ACCESS_TOKEN || '').trim();

  // 1. Revisar Turso primero para permitir actualizar desde el panel
  const fromTurso = await tursoGetJson(FB_TURSO_KEY).catch(() => null);
  if (fromTurso && fromTurso.pageId && fromTurso.pageAccessToken) {
    memoryConfig = fromTurso;
    writeLocalConfig(fromTurso);
    return { ...fromTurso, source: fromTurso.source || 'turso' };
  }

  // 2. Variables de entorno (Vercel / servidor)
  if (envPageId && envToken) {
    return {
      pageId: envPageId,
      pageAccessToken: envToken,
      pageName: String(process.env.FACEBOOK_PAGE_NAME || 'Escuela de Ingeniería Industrial UNT').trim(),
      pageUrl: `https://www.facebook.com/${envPageId}`,
      availablePages: [],
      updatedAt: '',
      source: 'env'
    };
  }

  // 3. Caché local en memoria o disco
  const local = memoryConfig || readLocalConfig();
  if (local && local.pageId && local.pageAccessToken) {
    return { ...local, source: local.source || 'local' };
  }

  return null;
}

function sanitizePublicPages(pages) {
  if (!Array.isArray(pages)) return [];
  return pages
    .filter((p) => p && p.id && p.name)
    .map((p) => ({
      id: String(p.id),
      name: String(p.name),
      link: p.link ? String(p.link) : `https://www.facebook.com/${p.id}`
    }));
}

export async function getFacebookStatusHydrated() {
  const appCreds = getFacebookAppCredentials();
  const cfg = await resolveActiveConfig();
  if (!cfg) {
    return {
      connected: false,
      oauthConfigured: appCreds.configured,
      pageId: '',
      pageName: '',
      pageUrl: 'https://www.facebook.com/escueladeingenieriaindustrialunt',
      pages: [],
      source: 'none'
    };
  }
  return {
    connected: true,
    oauthConfigured: appCreds.configured,
    pageId: cfg.pageId,
    pageName: cfg.pageName || 'Página de Facebook UNT',
    pageUrl: cfg.pageUrl || `https://www.facebook.com/${cfg.pageId}`,
    pages: sanitizePublicPages(cfg.availablePages),
    source: cfg.source || 'turso'
  };
}

export function buildFacebookOAuthUrl(origin) {
  const { appId, configured } = getFacebookAppCredentials();
  if (!configured) {
    throw new Error(
      'Falta cargar FACEBOOK_APP_ID y FACEBOOK_APP_SECRET en las variables del servidor (Vercel).'
    );
  }
  const redirectUri = `${normalizeOrigin(origin)}/api/facebook/oauth-callback`;
  const state = crypto.randomBytes(12).toString('hex');
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    scope: FB_OAUTH_SCOPES.join(','),
    response_type: 'code',
    auth_type: 'rerequest',
    state
  });
  return {
    authUrl: `${FB_OAUTH_DIALOG}?${params.toString()}`,
    redirectUri
  };
}

export async function handleFacebookOAuthCallback({ code, origin }) {
  const { appId, appSecret, configured } = getFacebookAppCredentials();
  if (!configured) {
    throw new Error('Faltan credenciales FACEBOOK_APP_ID / FACEBOOK_APP_SECRET en el servidor.');
  }
  if (!code) {
    throw new Error('Facebook no devolvió código de autorización.');
  }

  const redirectUri = `${normalizeOrigin(origin)}/api/facebook/oauth-callback`;

  // 1. Intercambiar code -> User Access Token corto
  const tokenParams = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    client_secret: appSecret,
    code
  });
  const shortRes = await fetch(`${GRAPH_API_BASE}/oauth/access_token?${tokenParams.toString()}`);
  const shortJson = await shortRes.json().catch(() => ({}));
  if (!shortRes.ok || !shortJson.access_token) {
    throw new Error(shortJson?.error?.message || 'Meta rechazó el código de autorización.');
  }

  // 2. Intercambiar User Token corto -> Long-Lived User Token (60 días)
  const longParams = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortJson.access_token
  });
  const longRes = await fetch(`${GRAPH_API_BASE}/oauth/access_token?${longParams.toString()}`);
  const longJson = await longRes.json().catch(() => ({}));
  const userTokenFinal = longJson?.access_token || shortJson.access_token;

  // 3. Obtener páginas administradas (sus access_token derivados de un Long-Lived User Token NO CADUCAN NUNCA)
  const pagesUrl = `${GRAPH_API_BASE}/me/accounts?fields=id,name,link,access_token&access_token=${encodeURIComponent(
    userTokenFinal
  )}`;
  const pagesRes = await fetch(pagesUrl);
  const pagesJson = await pagesRes.json().catch(() => ({}));
  if (!pagesRes.ok || pagesJson?.error) {
    throw new Error(pagesJson?.error?.message || 'No se pudieron leer las páginas de tu cuenta de Facebook.');
  }

  const pagesList = (Array.isArray(pagesJson.data) ? pagesJson.data : [])
    .filter((p) => p && p.id && p.access_token)
    .map((p) => ({
      id: String(p.id),
      name: String(p.name || 'Página de Facebook'),
      link: p.link ? String(p.link) : `https://www.facebook.com/${p.id}`,
      accessToken: String(p.access_token)
    }));

  if (pagesList.length === 0) {
    throw new Error(
      'Tu cuenta de Facebook no devolvió ninguna Página administrada. Asegúrate de marcar la Página al aceptar los permisos.'
    );
  }

  const elegida = pagesList[0];
  const saved = {
    pageId: elegida.id,
    pageAccessToken: elegida.accessToken,
    pageName: elegida.name,
    pageUrl: elegida.link,
    availablePages: pagesList,
    updatedAt: new Date().toISOString(),
    source: 'oauth'
  };

  memoryConfig = saved;
  writeLocalConfig(saved);
  await tursoSetJson(FB_TURSO_KEY, saved).catch(() => {});

  return {
    connected: true,
    oauthConfigured: true,
    pageId: saved.pageId,
    pageName: saved.pageName,
    pageUrl: saved.pageUrl,
    pages: sanitizePublicPages(pagesList),
    source: 'oauth'
  };
}

export async function selectFacebookPage(pageId) {
  const cleanId = String(pageId || '').trim();
  const cfg = await resolveActiveConfig();
  if (!cfg || !Array.isArray(cfg.availablePages) || cfg.availablePages.length === 0) {
    throw new Error('No hay páginas adicionales guardadas para cambiar.');
  }
  const found = cfg.availablePages.find((p) => String(p.id) === cleanId);
  if (!found || !found.accessToken) {
    throw new Error('No se encontró la página seleccionada.');
  }
  const updated = {
    ...cfg,
    pageId: String(found.id),
    pageAccessToken: String(found.accessToken),
    pageName: String(found.name),
    pageUrl: found.link || `https://www.facebook.com/${found.id}`,
    updatedAt: new Date().toISOString()
  };
  memoryConfig = updated;
  writeLocalConfig(updated);
  await tursoSetJson(FB_TURSO_KEY, updated).catch(() => {});
  return getFacebookStatusHydrated();
}

export async function saveFacebookConfig({ pageId, pageAccessToken, pageName }) {
  const cleanId = String(pageId || '').trim();
  const cleanToken = String(pageAccessToken || '').trim();
  if (!cleanId) {
    throw new Error('Ingrese el ID de la Página de Facebook (Page ID).');
  }
  if (!cleanToken || cleanToken.length < 20) {
    throw new Error('Ingrese un Token de Acceso de Página válido generado en Meta Developers.');
  }

  // Verificar token y obtener el nombre real de la página directamente en Meta Graph API
  let verifiedName = String(pageName || '').trim();
  let verifiedUrl = `https://www.facebook.com/${cleanId}`;
  try {
    const checkUrl = `${GRAPH_API_BASE}/${encodeURIComponent(cleanId)}?fields=id,name,link&access_token=${encodeURIComponent(cleanToken)}`;
    const checkRes = await fetch(checkUrl);
    const checkData = await checkRes.json().catch(() => ({}));
    if (!checkRes.ok || checkData?.error) {
      const fbMsg = checkData?.error?.message || `Meta respondió con código ${checkRes.status}`;
      throw new Error(`Meta rechazó la conexión: ${fbMsg}`);
    }
    if (checkData.name) verifiedName = String(checkData.name);
    if (checkData.link) verifiedUrl = String(checkData.link);
  } catch (err) {
    throw new Error(err?.message || 'No se pudo validar el Token con Facebook Graph API.');
  }

  const saved = {
    pageId: cleanId,
    pageAccessToken: cleanToken,
    pageName: verifiedName || 'Escuela de Ingeniería Industrial UNT',
    pageUrl: verifiedUrl,
    availablePages: [
      {
        id: cleanId,
        name: verifiedName || 'Escuela de Ingeniería Industrial UNT',
        link: verifiedUrl,
        accessToken: cleanToken
      }
    ],
    updatedAt: new Date().toISOString(),
    source: 'turso'
  };

  memoryConfig = saved;
  writeLocalConfig(saved);
  await tursoSetJson(FB_TURSO_KEY, saved).catch(() => {});

  return getFacebookStatusHydrated();
}

export async function disconnectFacebook() {
  memoryConfig = null;
  writeLocalConfig(null);
  await tursoSetJson(FB_TURSO_KEY, {
    pageId: '',
    pageAccessToken: '',
    pageName: '',
    availablePages: []
  }).catch(() => {});
  return getFacebookStatusHydrated();
}

export async function publishFlyerImageToFacebook({ imageDataUrl, fileName }) {
  const cfg = await resolveActiveConfig();
  if (!cfg || !cfg.pageId || !cfg.pageAccessToken) {
    throw new Error(
      'Falta conectar la Página de Facebook en el botón de configuración (⚙️).'
    );
  }

  const rawDataUrl = String(imageDataUrl || '').trim();
  const match = rawDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('No hay una imagen de flyer válida lista para publicar.');
  }

  const mimeType = match[1] || 'image/png';
  const base64Body = match[2].replace(/\s+/g, '');
  const imgBuffer = Buffer.from(base64Body, 'base64');
  if (imgBuffer.length < 100) {
    throw new Error('La imagen del flyer está vacía o dañada.');
  }

  const safeFileName = String(fileName || 'Flyer_UNT_Industrial.png').replace(/[^a-zA-Z0-9._-]/g, '_');
  const form = new FormData();
  form.append('source', new Blob([imgBuffer], { type: mimeType }), safeFileName);
  form.append('published', 'true');
  form.append('access_token', cfg.pageAccessToken);

  const endpoint = `${GRAPH_API_BASE}/${encodeURIComponent(cfg.pageId)}/photos`;
  const fbRes = await fetch(endpoint, {
    method: 'POST',
    body: form
  });
  const fbJson = await fbRes.json().catch(() => ({}));

  if (!fbRes.ok || fbJson?.error) {
    const fbErr = fbJson?.error?.message || `Error HTTP ${fbRes.status} de Meta Graph API.`;
    throw new Error(`No se pudo publicar en Facebook: ${fbErr}`);
  }

  const photoId = String(fbJson.id || '');
  const postId = String(fbJson.post_id || fbJson.id || '');
  const postUrl = photoId
    ? `https://www.facebook.com/photo/?fbid=${encodeURIComponent(photoId)}`
    : cfg.pageUrl || `https://www.facebook.com/${cfg.pageId}`;

  return {
    ok: true,
    photoId,
    postId,
    postUrl,
    pageName: cfg.pageName || 'Facebook UNT',
    message: `Flyer publicado directamente en ${cfg.pageName || 'la Página de Facebook'}.`
  };
}
