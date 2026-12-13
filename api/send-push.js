const crypto = require('crypto');
const webpush = require('web-push');

const DEFAULT_VAPID_PUBLIC_KEY =
  'BN29BeOIv9Jrkh5opy8rSf2BWgRUI5Mk9-I07X_7gXT2Q1rJpZO9gKgPkSpMEgw175Sl7iT4v2lsgzi3ADPpeZs';
const DEFAULT_VAPID_SUBJECT = 'mailto:admin@colocmanager.app';

const AUTH_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'colocmanager-30703';
const AUTH_ISSUER = `https://securetoken.google.com/${AUTH_PROJECT_ID}`;
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const MAX_SUBSCRIPTIONS = 20;
const MAX_DELAY_SECONDS = 25;
const CLOCK_SKEW_SECONDS = 300;
const CERT_FETCH_TIMEOUT_MS = 5000;
const CERT_MIN_REFRESH_INTERVAL_MS = 60 * 1000;

const STATIC_ALLOWED_ORIGINS = new Set([
  'https://colocmanager.vercel.app',
  'http://localhost:8081',
  'http://localhost:19006',
  'http://localhost:3000',
]);

const PREVIEW_ORIGIN_REGEX =
  /^https:\/\/colocmanager-[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.vercel\.app$/i;

let certCache = {
  certs: null,
  expiresAt: 0,
  fetchedAt: 0,
};
let inflightCertFetch = null;

function getHeader(req, name) {
  if (!req || !req.headers || typeof req.headers !== 'object') {
    return undefined;
  }
  const target = name.toLowerCase();
  for (const key of Object.keys(req.headers)) {
    if (key.toLowerCase() === target) {
      const value = req.headers[key];
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

function isOriginAllowed(origin) {
  if (!origin || typeof origin !== 'string') {
    return false;
  }
  if (/[\r\n\s]/.test(origin)) {
    return false;
  }
  if (STATIC_ALLOWED_ORIGINS.has(origin)) {
    return true;
  }
  if (PREVIEW_ORIGIN_REGEX.test(origin)) {
    return true;
  }
  const extraRaw = process.env.ALLOWED_ORIGINS;
  if (extraRaw && typeof extraRaw === 'string') {
    const extraOrigins = extraRaw
      .split(',')
      .map((entry) => entry.trim().replace(/\/+$/, ''))
      .filter((entry) => entry.length > 0 && entry !== '*');
    if (extraOrigins.includes(origin)) {
      return true;
    }
  }
  return false;
}

function configureVapid() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || DEFAULT_VAPID_PUBLIC_KEY).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || DEFAULT_VAPID_SUBJECT).trim();

  if (!privateKey || !publicKey) {
    return false;
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    return true;
  } catch (err) {
    console.error('Failed to configure VAPID details:', err?.message || 'invalid configuration');
    return false;
  }
}

function decodeBase64UrlToBuffer(segment) {
  if (typeof segment !== 'string' || segment.length === 0 || !/^[A-Za-z0-9_-]+$/.test(segment)) {
    throw new Error('Invalid base64url segment');
  }
  return Buffer.from(segment, 'base64url');
}

function parseJsonSegment(segment) {
  const decoded = decodeBase64UrlToBuffer(segment).toString('utf8');
  const parsed = JSON.parse(decoded);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid JSON object segment');
  }
  return parsed;
}

async function fetchGooglePublicCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && certCache.certs && now < certCache.expiresAt) {
    return certCache.certs;
  }

  if (inflightCertFetch) {
    return inflightCertFetch;
  }

  inflightCertFetch = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CERT_FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(GOOGLE_CERTS_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Certificate fetch failed with status ${response.status}`);
      }

      const certs = await response.json();
      if (!certs || typeof certs !== 'object' || Array.isArray(certs)) {
        throw new Error('Invalid certificate response format');
      }

      const cacheControl = response.headers.get('cache-control') || '';
      const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
      const maxAgeSeconds = maxAgeMatch
        ? Math.min(86400, Math.max(0, parseInt(maxAgeMatch[1], 10)))
        : 3600;

      const fetchedAt = Date.now();
      certCache = {
        certs,
        fetchedAt,
        expiresAt: fetchedAt + maxAgeSeconds * 1000,
      };

      return certs;
    } finally {
      clearTimeout(timeoutId);
      inflightCertFetch = null;
    }
  })();

  return inflightCertFetch;
}

async function verifyIdToken(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 8192) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;

  let header;
  let payload;
  let signatureBuffer;
  try {
    header = parseJsonSegment(encodedHeader);
    payload = parseJsonSegment(encodedPayload);
    signatureBuffer = decodeBase64UrlToBuffer(encodedSignature);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256') {
    return null;
  }

  if (typeof header.kid !== 'string' || header.kid.trim().length === 0) {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== AUTH_PROJECT_ID ||
    payload.iss !== AUTH_ISSUER ||
    typeof payload.sub !== 'string' ||
    payload.sub.trim().length === 0 ||
    payload.sub.length > 128 ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= nowSeconds ||
    typeof payload.iat !== 'number' ||
    !Number.isFinite(payload.iat) ||
    payload.iat > nowSeconds + CLOCK_SKEW_SECONDS ||
    typeof payload.auth_time !== 'number' ||
    !Number.isFinite(payload.auth_time) ||
    payload.auth_time > nowSeconds + CLOCK_SKEW_SECONDS
  ) {
    return null;
  }

  let certs;
  try {
    certs = await fetchGooglePublicCerts(false);
    if (
      !Object.prototype.hasOwnProperty.call(certs, header.kid) &&
      Date.now() - certCache.fetchedAt > CERT_MIN_REFRESH_INTERVAL_MS
    ) {
      certs = await fetchGooglePublicCerts(true);
    }
  } catch (err) {
    console.error('Error fetching auth verification certificates:', err?.message || 'fetch error');
    return null;
  }

  if (!Object.prototype.hasOwnProperty.call(certs, header.kid)) {
    return null;
  }

  const certPem = certs[header.kid];
  if (typeof certPem !== 'string' || !certPem.includes('BEGIN CERTIFICATE')) {
    return null;
  }

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${encodedHeader}.${encodedPayload}`);
    verifier.end();
    const isValidSignature = verifier.verify(certPem, signatureBuffer);
    if (!isValidSignature) {
      return null;
    }
  } catch {
    return null;
  }

  return payload;
}

function isValidPushSubscription(sub) {
  if (!sub || typeof sub !== 'object' || Array.isArray(sub)) {
    return false;
  }
  if (typeof sub.endpoint !== 'string' || !sub.endpoint.startsWith('https://') || sub.endpoint.length > 2048) {
    return false;
  }
  try {
    const parsedUrl = new URL(sub.endpoint);
    return parsedUrl.protocol === 'https:' && Boolean(parsedUrl.hostname);
  } catch {
    return false;
  }
}

function sanitizeTag(rawTag) {
  if (typeof rawTag !== 'string') {
    return undefined;
  }
  const cleaned = rawTag.trim().replace(/[^\w.:-]/g, '').slice(0, 128);
  return cleaned.length > 0 ? cleaned : undefined;
}

function resolveNotificationTag(tag, data) {
  const explicitTag = sanitizeTag(tag);
  if (explicitTag) {
    return explicitTag;
  }
  if (data && typeof data.notifId === 'string' && data.notifId.trim().length > 0) {
    return sanitizeTag(`colocmanager-${data.notifId.trim()}`);
  }
  return undefined;
}

module.exports = async function handler(req, res) {
  // Restricted CORS allowlist
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept, X-Requested-With'
  );

  const origin = getHeader(req, 'origin');
  if (origin) {
    if (!isOriginAllowed(origin)) {
      return res.status(403).json({ error: 'Origine non autorisée.' });
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  }

  // Authenticate caller with Bearer ID Token
  const authHeader = getHeader(req, 'authorization');
  if (!authHeader || typeof authHeader !== 'string') {
    return res.status(401).json({ error: 'Authentification requise.' });
  }

  const bearerMatch = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim());
  if (!bearerMatch || !bearerMatch[1]) {
    return res.status(401).json({ error: 'Authentification invalide ou expirée.' });
  }

  const verifiedToken = await verifyIdToken(bearerMatch[1]);
  if (!verifiedToken) {
    return res.status(401).json({ error: 'Authentification invalide ou expirée.' });
  }

  // Ensure VAPID keys are configured strictly via environment variable for the private key
  if (!configureVapid()) {
    return res.status(500).json({
      error: 'Service de notifications push non configuré sur le serveur.',
    });
  }

  try {
    let parsedBody = req.body;
    if (typeof parsedBody === 'string') {
      try {
        parsedBody = JSON.parse(parsedBody);
      } catch {
        return res.status(400).json({ error: 'Corps de requête JSON invalide.' });
      }
    }

    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      return res.status(400).json({ error: 'Corps de requête JSON invalide.' });
    }

    const { subscriptions, subscription, title, body, data, delaySeconds, tag } = parsedBody;

    let rawTargets = [];
    if (Array.isArray(subscriptions)) {
      rawTargets = subscriptions;
    } else if (subscription && typeof subscription === 'object') {
      rawTargets = [subscription];
    } else if (subscriptions && typeof subscriptions === 'object') {
      rawTargets = [subscriptions];
    }

    const seenEndpoints = new Set();
    const targets = [];
    const maxInspect = Math.min(rawTargets.length, MAX_SUBSCRIPTIONS * 5);
    for (let i = 0; i < maxInspect; i++) {
      if (targets.length >= MAX_SUBSCRIPTIONS) {
        break;
      }
      const sub = rawTargets[i];
      if (!isValidPushSubscription(sub)) {
        continue;
      }
      if (seenEndpoints.has(sub.endpoint)) {
        continue;
      }
      seenEndpoints.add(sub.endpoint);
      targets.push(sub);
    }

    if (targets.length === 0) {
      return res.status(400).json({ error: 'Aucune souscription Web Push valide fournie.' });
    }

    const safeTitle =
      typeof title === 'string' && title.trim().length > 0
        ? title.trim().slice(0, 200)
        : 'ColocManager';
    const safeBody = typeof body === 'string' ? body.slice(0, 1000) : '';
    const safeData = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    const resolvedTag = resolveNotificationTag(tag, safeData);

    const payloadObj = {
      title: safeTitle,
      body: safeBody,
      data: safeData,
      icon: '/icon.png',
      badge: '/icon.png',
    };
    if (resolvedTag) {
      payloadObj.tag = resolvedTag;
    }

    const payload = JSON.stringify(payloadObj);

    const dispatchNotifications = async () => {
      let delivered = 0;
      let failed = 0;
      const expiredEndpoints = [];

      await Promise.all(
        targets.map(async (sub) => {
          try {
            await webpush.sendNotification(sub, payload);
            delivered++;
          } catch (error) {
            failed++;
            console.error(
              'Error dispatching web push:',
              error?.statusCode || 'unknown',
              error?.message || 'dispatch error'
            );
            if (error?.statusCode === 404 || error?.statusCode === 410) {
              expiredEndpoints.push(sub.endpoint);
            }
          }
        })
      );

      return { delivered, failed, expiredEndpoints };
    };

    const parsedDelay = Number(delaySeconds);
    const clampedDelaySeconds =
      Number.isFinite(parsedDelay) && parsedDelay > 0
        ? Math.min(parsedDelay, MAX_DELAY_SECONDS)
        : 0;

    if (clampedDelaySeconds > 0) {
      await new Promise((resolve) => setTimeout(resolve, clampedDelaySeconds * 1000));
    }

    const result = await dispatchNotifications();
    return res.status(200).json({
      success: true,
      delivered: result.delivered,
      failed: result.failed,
      expiredEndpoints: result.expiredEndpoints,
    });
  } catch (error) {
    console.error('send-push handler error:', error?.message || 'unexpected error');
    return res.status(500).json({ error: 'Erreur interne du serveur.' });
  }
};
