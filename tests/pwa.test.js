const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTsModule(relativePath, mocks = {}, cache = new Map()) {
  const fullPath = path.resolve(ROOT, relativePath);
  if (cache.has(fullPath)) {
    return cache.get(fullPath).exports;
  }

  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });

  const moduleObj = { exports: {} };
  cache.set(fullPath, moduleObj);
  const dir = path.dirname(fullPath);

  function customRequire(specifier) {
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    if (specifier.startsWith('.')) {
      const base = path.resolve(dir, specifier);
      const candidates = [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        `${base}.js`,
        path.join(base, 'index.ts'),
        path.join(base, 'index.tsx'),
        path.join(base, 'index.js'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith('.ts') || candidate.endsWith('.tsx')) {
            return loadTsModule(path.relative(ROOT, candidate), mocks, cache);
          }
          return require(candidate);
        }
      }
    }
    return require(specifier);
  }

  const wrapper = new Function(
    'exports',
    'require',
    'module',
    '__filename',
    '__dirname',
    transpiled.outputText
  );
  wrapper(moduleObj.exports, customRequire, moduleObj, fullPath, dir);
  return moduleObj.exports;
}

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: undefined,
    ended: false,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.ended = true;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

async function runTests() {
  console.log('=== TEST SUITE: PWA STANDALONE, WEB PUSH & SECURITY INVARIANTS ===');

  // 1. Verify manifest.json
  console.log('\n[1] Checking public/manifest.json');
  const manifestRaw = fs.readFileSync(path.join(ROOT, 'public/manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  if (manifest.start_url !== '/') throw new Error('manifest start_url must be "/"');
  if (manifest.scope !== '/') throw new Error('manifest scope must be "/"');
  if (manifest.id !== '/') throw new Error('manifest id must be "/"');
  if (manifest.display !== 'standalone') throw new Error('manifest display must be "standalone"');
  if (manifest.orientation !== 'any') throw new Error('manifest orientation must be "any" (EAA / WCAG 1.3.4)');
  if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) throw new Error('manifest icons array missing');

  manifest.icons.forEach((icon) => {
    const filePath = path.join(ROOT, 'public', icon.src.replace(/^\//, ''));
    if (!fs.existsSync(filePath)) {
      throw new Error(`Icon specified in manifest does not exist: ${filePath}`);
    }
    console.log(`  ✓ Manifest icon verified: ${icon.src} (${icon.sizes})`);
  });
  console.log('✓ OK: manifest.json is 100% valid with scope, id, start_url, and verified icons.');

  // 2. Verify public/index.html
  console.log('\n[2] Checking public/index.html');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

  const requiredTags = [
    '<meta name="mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
    '<meta name="apple-mobile-web-app-title" content="ColocManager" />',
    '<link rel="manifest" href="/manifest.json" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    'var isStandalone =',
    'e.preventDefault()',
    'window.history.pushState',
    "new PopStateEvent('popstate')",
    "navigator.serviceWorker.register('/sw.js', { scope: '/' })",
  ];

  requiredTags.forEach((tag) => {
    if (!indexHtml.includes(tag)) {
      throw new Error(`index.html missing required tag or code snippet: "${tag}"`);
    }
    console.log(`  ✓ Verified tag/script present: "${tag.slice(0, 45)}..."`);
  });

  // 2b. 2026 EAA / WCAG 2.2 AA accessibility & warm-light/dark pre-paint invariants
  assert(
    !/user-scalable\s*=\s*no/i.test(indexHtml),
    'index.html must NOT disable pinch zoom with user-scalable=no (WCAG 1.4.4 / EAA)'
  );
  assert(
    !/maximum-scale\s*=\s*1(?:\.0)?\b/i.test(indexHtml),
    'index.html must NOT cap zoom with maximum-scale=1 (WCAG 1.4.4 / EAA)'
  );
  assert(
    indexHtml.includes('<html lang="fr">'),
    'index.html must declare <html lang="fr"> (WCAG 3.1.1)'
  );
  assert(
    indexHtml.includes(':focus-visible'),
    'index.html must define high-contrast :focus-visible outline styles (WCAG 2.4.7 / 2.4.13)'
  );
  console.log('✓ OK: index.html has complete iOS standalone meta tags, click interceptor, unlocked zoom, <html lang="fr">, and :focus-visible.');

  // 3. Verify public/sw.js (lifecycle + tag deduplication)
  console.log('\n[3] Checking public/sw.js');
  const swJs = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  if (!swJs.includes('self.skipWaiting()')) throw new Error('sw.js missing skipWaiting()');
  if (!swJs.includes('clients.claim()')) throw new Error('sw.js missing clients.claim()');
  if (!swJs.includes("self.addEventListener('push'")) throw new Error('sw.js missing push listener');
  if (!swJs.includes("self.addEventListener('notificationclick'")) throw new Error('sw.js missing notificationclick listener');

  assert(
    swJs.includes('parsed.tag') && swJs.includes('data.notifId') && swJs.includes("'colocmanager-'"),
    'sw.js must derive notification tag from parsed.tag or data.notifId with colocmanager- prefix'
  );
  assert(
    /tag\s*:\s*tag/.test(swJs) && swJs.includes('showNotification(title, options)'),
    'sw.js must pass derived tag into showNotification options for foreground/background deduplication'
  );
  assert(
    swJs.includes('resolveNotificationTargetUrl') &&
      swJs.includes("'/shopping/'") &&
      swJs.includes("'/cleaning/'") &&
      swJs.includes("'/members'") &&
      swJs.includes("type: 'NAVIGATE'"),
    'sw.js must resolve deep-link URLs on notificationclick and dispatch NAVIGATE postMessage'
  );

  // Execute sw.js resolveNotificationTargetUrl in an isolated sandbox to verify deep-link routing
  const swContext = {
    location: { origin: 'https://colocmanager.vercel.app' },
    addEventListener: () => {},
  };
  const resolveSwUrl = new Function(
    'self',
    `${swJs}\nreturn resolveNotificationTargetUrl;`
  )(swContext);
  assert.strictEqual(resolveSwUrl({ url: '/shopping/p42' }), '/shopping/p42');
  assert.strictEqual(resolveSwUrl({ type: 'purchase_turn', referenceId: 'prod-1' }), '/shopping/prod-1');
  assert.strictEqual(resolveSwUrl({ type: 'cleaning_turn', referenceId: 'task-9' }), '/cleaning/task-9');
  assert.strictEqual(resolveSwUrl({ type: 'member_joined', referenceId: 'grp-1' }), '/members');
  assert.strictEqual(resolveSwUrl({ type: 'inventory' }), '/inventory');
  assert.strictEqual(resolveSwUrl({ url: 'https://evil.example.com/phish' }), '/');
  console.log('✓ OK: sw.js has complete lifecycle, deep-link notificationclick routing, and tag deduplication.');

  // 4. Verify Web Push serverless handler, security & Vercel API routing
  console.log('\n[4] Checking api/send-push.js & Vercel API routing');
  const apiPath = path.join(ROOT, 'api/send-push.js');
  if (!fs.existsSync(apiPath)) throw new Error('api/send-push.js is missing!');
  const apiSource = fs.readFileSync(apiPath, 'utf8');
  const handler = require(apiPath);
  if (typeof handler !== 'function') throw new Error('api/send-push.js must export a handler function!');
  console.log('  ✓ api/send-push.js exports valid serverless handler');

  // 4a. No hardcoded VAPID_PRIVATE_KEY fallback
  assert(
    apiSource.includes('process.env.VAPID_PRIVATE_KEY'),
    'api/send-push.js must read VAPID_PRIVATE_KEY from process.env'
  );
  assert(
    !/process\.env\.VAPID_PRIVATE_KEY\s*\|\|\s*['"][^'"]+['"]/.test(apiSource),
    'api/send-push.js must NOT have a hardcoded non-empty VAPID_PRIVATE_KEY fallback!'
  );
  assert(
    !/DEFAULT_VAPID_PRIVATE_KEY/.test(apiSource),
    'api/send-push.js must NOT define DEFAULT_VAPID_PRIVATE_KEY!'
  );
  console.log('  ✓ api/send-push.js has NO hardcoded VAPID_PRIVATE_KEY fallback');

  // 4b. Restricted CORS (no wildcard) & Authorization Bearer verification
  assert(
    !/Access-Control-Allow-Origin['"]\s*,\s*['"]\*['"]/.test(apiSource),
    'api/send-push.js must NOT use wildcard Access-Control-Allow-Origin: *'
  );
  assert(
    apiSource.includes("'Vary', 'Origin'") && apiSource.includes('Authorization'),
    'api/send-push.js must set Vary: Origin and support Authorization header'
  );
  assert(
    apiSource.includes('Bearer') && apiSource.includes('RS256') && apiSource.includes('verifyIdToken'),
    'api/send-push.js must verify Authorization Bearer RS256 ID tokens'
  );
  console.log('  ✓ api/send-push.js enforces restricted CORS and Bearer RS256 auth');

  // 4c. Awaited delaySeconds BEFORE res.status(200) (no post-response fire-and-forget setTimeout)
  const delayAwaitIdx = apiSource.indexOf('await new Promise((resolve) => setTimeout(resolve,');
  const dispatchCallIdx = apiSource.indexOf('const result = await dispatchNotifications()');
  const okResponseIdx = apiSource.indexOf('return res.status(200).json(');
  assert(delayAwaitIdx !== -1, 'api/send-push.js must await delaySeconds before dispatching');
  assert(dispatchCallIdx !== -1 && okResponseIdx !== -1, 'api/send-push.js must dispatch before returning 200');
  assert(
    delayAwaitIdx < dispatchCallIdx && dispatchCallIdx < okResponseIdx,
    'api/send-push.js must await delaySeconds -> dispatchNotifications -> return res.status(200)'
  );
  assert(
    !apiSource.slice(okResponseIdx).includes('setTimeout'),
    'api/send-push.js must NOT schedule setTimeout after res.status(200)'
  );
  console.log('  ✓ api/send-push.js awaits delaySeconds before dispatching (no post-response setTimeout)');

  // 4d. Tag support & no "Firebase" in JSON error messages
  assert(
    apiSource.includes('resolveNotificationTag') && apiSource.includes('payloadObj.tag'),
    'api/send-push.js must resolve and forward notification tag in push payload'
  );
  const errorJsonMatches = apiSource.match(/json\(\s*\{\s*error\s*:[^}]+\}\s*\)/g) || [];
  assert(errorJsonMatches.length > 0, 'Expected JSON error responses in api/send-push.js');
  for (const snippet of errorJsonMatches) {
    assert(
      !/firebase/i.test(snippet),
      `api/send-push.js client error response must not mention "Firebase": ${snippet}`
    );
  }
  console.log('  ✓ api/send-push.js forwards notification tag and keeps error messages free of "Firebase"');

  // 4e. Runtime handler checks (CORS allowlist, OPTIONS, 405, 401 without/invalid Bearer)
  {
    const resForbidden = createMockRes();
    await handler(
      { method: 'POST', headers: { origin: 'https://evil.example.com' }, body: {} },
      resForbidden
    );
    assert.strictEqual(resForbidden.statusCode, 403, 'Disallowed origin must be rejected with 403');
    assert.strictEqual(resForbidden.headers['access-control-allow-origin'], undefined);

    const resOptions = createMockRes();
    await handler(
      { method: 'OPTIONS', headers: { origin: 'https://colocmanager.vercel.app' } },
      resOptions
    );
    assert.strictEqual(resOptions.statusCode, 200, 'Allowed origin OPTIONS must return 200');
    assert.strictEqual(
      resOptions.headers['access-control-allow-origin'],
      'https://colocmanager.vercel.app'
    );
    assert.strictEqual(resOptions.headers['vary'], 'Origin');
    assert(
      String(resOptions.headers['access-control-allow-headers'] || '').includes('Authorization'),
      'Access-Control-Allow-Headers must include Authorization'
    );

    const resMethod = createMockRes();
    await handler(
      { method: 'GET', headers: { origin: 'https://colocmanager.vercel.app' } },
      resMethod
    );
    assert.strictEqual(resMethod.statusCode, 405, 'Non-POST method must return 405');

    const resNoAuth = createMockRes();
    await handler(
      { method: 'POST', headers: { origin: 'https://colocmanager.vercel.app' }, body: {} },
      resNoAuth
    );
    assert.strictEqual(resNoAuth.statusCode, 401, 'Missing Authorization header must return 401');
    assert(!/firebase/i.test(JSON.stringify(resNoAuth.body)));

    const resBadToken = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: {
          origin: 'https://colocmanager.vercel.app',
          authorization: 'Bearer invalid.jwt.token',
        },
        body: {},
      },
      resBadToken
    );
    assert.strictEqual(resBadToken.statusCode, 401, 'Invalid Bearer token must return 401');
    assert(!/firebase/i.test(JSON.stringify(resBadToken.body)));
  }
  console.log('  ✓ api/send-push.js runtime CORS (403/200), method (405), and Bearer auth (401) verified');

  const vercelJsonRaw = fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8');
  const vercelConfig = JSON.parse(vercelJsonRaw);
  const rewriteRule = vercelConfig.rewrites?.[0]?.source;
  if (!rewriteRule || !rewriteRule.includes('api/')) {
    throw new Error('vercel.json must exclude api/ from SPA rewrite rule!');
  }
  console.log('  ✓ vercel.json preserves /api/ serverless function routes');

  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (!packageJson.dependencies['web-push']) {
    throw new Error('package.json must contain "web-push" dependency!');
  }
  console.log('  ✓ web-push is present in package.json dependencies');

  // 5. Verify firestore.rules security invariants
  console.log('\n[5] Checking firestore.rules security hardening');
  const rulesContent = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');

  assert(
    !rulesContent.includes('.*admin.*'),
    'firestore.rules must NOT contain permissive .*admin.* email regex bypass!'
  );

  const usersMatch = rulesContent.match(/match \/users\/\{userId\}\s*\{[\s\S]*?\n    \}/);
  assert(usersMatch, 'Could not locate match /users/{userId} block in firestore.rules');
  const usersBlock = usersMatch[0];

  assert(
    usersBlock.includes("hasAny(['isSuperAdmin', 'status'") &&
      usersBlock.includes('!request.resource.data.diff(resource.data).affectedKeys()'),
    'firestore.rules must block non-SuperAdmin self-updates to isSuperAdmin and status'
  );
  assert(
    usersBlock.includes("request.resource.data.get('isSuperAdmin', false) == false") &&
      usersBlock.includes("request.resource.data.get('status', 'active') != 'suspended'"),
    'firestore.rules must prevent self-promotion or suspended status on user creation'
  );
  assert(
    /allow list:\s*if\s*request\.auth != null && isSuperAdmin\(\);/.test(usersBlock),
    'firestore.rules must restrict users list queries to SuperAdmin'
  );

  const notifsMatch = rulesContent.match(/match \/notifications\/\{notifId\}\s*\{[\s\S]*?\n    \}/);
  assert(notifsMatch, 'Could not locate match /notifications/{notifId} block in firestore.rules');
  const notifsBlock = notifsMatch[0];
  assert(
    !/allow delete:\s*if\s*false/.test(notifsBlock),
    'firestore.rules must NOT block notification deletion with allow delete: if false'
  );
  assert(
    /allow delete:\s*if\s*request\.auth != null &&[\s\S]*resource\.data\.recipientUid == request\.auth\.uid/.test(
      notifsBlock
    ),
    'firestore.rules must allow notification recipients to delete their own notifications'
  );

  assert(
    rulesContent.includes('isMemberOfProductGroup(productId)') &&
      rulesContent.includes('isMemberOfTaskGroup(taskId)'),
    'firestore.rules must scope product and cleaning task history subcollections to group members'
  );
  console.log('✓ OK: firestore.rules blocks .*admin.*, protects isSuperAdmin/status, scopes history, and allows recipient notification delete.');

  // 6. Verify src/services/adminService.ts SuperAdmin hardening (static + real execution)
  console.log('\n[6] Checking src/services/adminService.ts SuperAdmin hardening');
  const adminServiceSource = fs.readFileSync(
    path.join(ROOT, 'src/services/adminService.ts'),
    'utf8'
  );
  assert(
    !adminServiceSource.includes("startsWith('admin@')") &&
      !adminServiceSource.includes('startsWith("admin@")'),
    'adminService.ts must NOT grant SuperAdmin via email.startsWith("admin@")!'
  );
  assert(
    !adminServiceSource.includes("includes('superadmin')") &&
      !adminServiceSource.includes('includes("superadmin")'),
    'adminService.ts must NOT grant SuperAdmin via email.includes("superadmin")!'
  );

  const noop = () => {};
  const { adminService } = loadTsModule('src/services/adminService.ts', {
    'firebase/firestore': {
      collection: noop,
      doc: noop,
      getDoc: async () => ({ exists: () => false }),
      getDocs: async () => ({ docs: [] }),
      setDoc: async () => {},
      updateDoc: async () => {},
      deleteDoc: async () => {},
      query: noop,
      where: noop,
      orderBy: noop,
      limit: noop,
      writeBatch: () => ({ delete: noop, update: noop, commit: async () => {} }),
      increment: (n) => n,
    },
    'firebase/app': { initializeApp: noop, deleteApp: async () => {} },
    'firebase/auth': {
      getAuth: noop,
      createUserWithEmailAndPassword: async () => ({ user: { uid: 'x' } }),
      updateProfile: async () => {},
      signOut: async () => {},
    },
    '../../firebase.config': { firebaseConfig: {}, auth: {}, db: {} },
    './mockStorage': { isDemoMode: () => true, mockStorage: {} },
  });

  assert.strictEqual(adminService.isSuperAdmin(null), false);
  assert.strictEqual(adminService.isSuperAdmin({ email: 'badminton@gmail.com', isSuperAdmin: false }), false);
  assert.strictEqual(adminService.isSuperAdmin({ email: 'admin@evil.com', isSuperAdmin: false }), false);
  assert.strictEqual(adminService.isSuperAdmin({ email: 'fake-superadmin@test.fr', isSuperAdmin: false }), false);
  assert.strictEqual(adminService.isSuperAdmin({ email: 'cemmil2000@gmail.com', isSuperAdmin: false }), true);
  assert.strictEqual(adminService.isSuperAdmin({ email: 'admin@colocmanager.app', isSuperAdmin: false }), true);
  assert.strictEqual(adminService.isSuperAdmin({ email: 'regular@coloc.fr', isSuperAdmin: true }), true);
  console.log('✓ OK: Real adminService.isSuperAdmin rejects spoofing emails and allows only explicit SuperAdmin accounts.');

  // 7. Verify client Web Push / tag / Bearer alignment
  console.log('\n[7] Checking client notificationService.ts alignment with push-server');
  const notifServiceSource = fs.readFileSync(
    path.join(ROOT, 'src/services/notificationService.ts'),
    'utf8'
  );
  assert(
    notifServiceSource.includes('Authorization: `Bearer ${idToken}`') &&
      notifServiceSource.includes('keepalive: true'),
    'notificationService.sendWebPush must attach Bearer ID token and keepalive: true'
  );
  assert(
    notifServiceSource.includes('colocmanager-${data.notifId}') &&
      notifServiceSource.includes('expiredEndpoints'),
    'notificationService.ts must align colocmanager- tag format and handle expiredEndpoints cleanup'
  );
  console.log('✓ OK: Client notificationService.ts aligns with /api/send-push Bearer auth, keepalive, tag, and expiredEndpoints cleanup.');

  // 8. Verify app.json 2026 EAA / Orientation / Predictive Back invariants
  console.log('\n[8] Checking app.json orientation, adaptive appearance & predictive back');
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.strictEqual(
    appJson.expo?.orientation,
    'default',
    'app.json expo.orientation must be "default" (no portrait lock, WCAG 1.3.4)'
  );
  assert.strictEqual(
    appJson.expo?.userInterfaceStyle,
    'automatic',
    'app.json expo.userInterfaceStyle must be "automatic"'
  );
  assert.strictEqual(
    appJson.expo?.android?.predictiveBackGestureEnabled,
    true,
    'app.json expo.android.predictiveBackGestureEnabled must be true'
  );
  console.log('✓ OK: app.json unlocks orientation ("default"), sets automatic theme, and enables Android predictiveBackGestureEnabled.');

  // 9. Verify src/theme/tokens.ts Liquid Glass iOS 27 & WCAG 2.2 AA / APCA contrast invariants
  console.log('\n[9] Checking src/theme/tokens.ts Liquid Glass iOS 27 & WCAG 2.2 AA contrast');
  const tokensModule = loadTsModule('src/theme/tokens.ts', {
    'react-native': { Platform: { OS: 'web' } },
    'react-native-paper': { MD3DarkTheme: { colors: {} }, MD3LightTheme: { colors: {} } },
    '@react-navigation/native': { DarkTheme: { colors: {} }, DefaultTheme: { colors: {} } },
  });

  const { LIGHT_TOKENS, DARK_TOKENS, getGlassChromeStyle } = tokensModule;

  // Decision #2 palette & solid content layer invariants
  assert.strictEqual(LIGHT_TOKENS.bg, '#F2ECE2', 'LIGHT_TOKENS.bg must be warm alabaster #F2ECE2');
  assert.strictEqual(DARK_TOKENS.bg, '#121212', 'DARK_TOKENS.bg must be anti-halation #121212');
  for (const [modeName, tok] of [
    ['LIGHT', LIGHT_TOKENS],
    ['DARK', DARK_TOKENS],
  ]) {
    assert.strictEqual(
      tok.card,
      tok.surfaceCard,
      `${modeName} tokens must enforce card === surfaceCard (solid content cards)`
    );
    assert.strictEqual(
      tok.cardSolid,
      tok.surfaceCard,
      `${modeName} tokens must enforce cardSolid === surfaceCard`
    );
    assert(
      /^#[0-9A-Fa-f]{6}$/.test(tok.surfaceCard) && /^#[0-9A-Fa-f]{6}$/.test(tok.surfaceElevated),
      `${modeName} content surfaces must be 100% opaque 6-digit hex colors`
    );
    const reducedStyle = getGlassChromeStyle(tok, true);
    assert.strictEqual(
      reducedStyle.backgroundColor,
      tok.surfaceElevated,
      `${modeName} getGlassChromeStyle with reduceTransparency=true must fall back to solid surfaceElevated`
    );
  }

  // Real WCAG 2.2 AA contrast verification on all core semantic pairs
  const hexToRgb = (hex) => {
    const clean = hex.replace('#', '');
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const relativeLuminance = (hex) => {
    const [r, g, b] = hexToRgb(hex).map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrastRatio = (fg, bg) => {
    const l1 = relativeLuminance(fg);
    const l2 = relativeLuminance(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  for (const [modeName, tok] of [
    ['LIGHT', LIGHT_TOKENS],
    ['DARK', DARK_TOKENS],
  ]) {
    const pairs = [
      ['text / bg', tok.text, tok.bg, 4.5],
      ['text / surfaceCard', tok.text, tok.surfaceCard, 4.5],
      ['textSecondary / surfaceCard', tok.textSecondary, tok.surfaceCard, 4.5],
      ['textTertiary / surfaceCard', tok.textTertiary, tok.surfaceCard, 4.5],
      ['onPrimary / primary', tok.onPrimary, tok.primary, 4.5],
      ['onSuccess / success', tok.onSuccess, tok.success, 4.5],
      ['onWarning / warning', tok.onWarning, tok.warning, 4.5],
      ['onError / error', tok.onError, tok.error, 4.5],
      ['primary / primarySoft', tok.primary, tok.primarySoft, 4.5],
      ['success / successSoft', tok.success, tok.successSoft, 4.5],
      ['warning / warningSoft', tok.warning, tok.warningSoft, 4.5],
      ['error / errorSoft', tok.error, tok.errorSoft, 4.5],
      ['adminGoldText / adminGoldBg', tok.adminGoldText, tok.adminGoldBg, 4.5],
      ['snackbarText / snackbarBg', tok.snackbarText, tok.snackbarBg, 4.5],
      ['borderInput / inputBg', tok.borderInput, tok.inputBg, 3.0],
      ['borderInput / surfaceCard', tok.borderInput, tok.surfaceCard, 3.0],
    ];
    for (const [label, fg, bg, minRatio] of pairs) {
      const ratio = contrastRatio(fg, bg);
      assert(
        ratio >= minRatio,
        `WCAG 2.2 AA contrast failure in ${modeName} (${label}: ${fg} on ${bg}) -> ${ratio.toFixed(2)}:1 < ${minRatio}:1`
      );
    }
  }
  console.log('✓ OK: tokens.ts enforces #F2ECE2/#121212, card===surfaceCard, Reduce Transparency fallback, and 32/32 WCAG 2.2 AA contrast pairs.');

  // 10. Verify 2026 Architecture Decisions (#3 4-tab Courses, #4 strict Auth/Group, UX-07 no cold OS prompt)
  console.log('\n[10] Checking 2026 Decisions (#3 4-tab Courses, #4 no demo/starter-pack, UX-07 priming)');
  const mainTabsSrc = fs.readFileSync(path.join(ROOT, 'src/navigation/MainTabs.tsx'), 'utf8');
  const registeredTabs = [...mainTabsSrc.matchAll(/<Tab\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(
    registeredTabs,
    ['Dashboard', 'Shopping', 'Cleaning', 'Profile'],
    `MainTabs must expose exactly 4 tabs (Decision #3), got: ${registeredTabs.join(', ')}`
  );

  const loginSrc = fs.readFileSync(path.join(ROOT, 'src/screens/auth/LoginScreen.tsx'), 'utf8');
  assert(
    !/essayer sans compte|mode d[ée]mo|signInDemo/i.test(loginSrc),
    'LoginScreen.tsx must NOT expose a demo/guest login button (Decision #4)'
  );

  const joinCreateSrc = fs.readFileSync(
    path.join(ROOT, 'src/screens/group/JoinCreateGroupScreen.tsx'),
    'utf8'
  );
  const groupServiceSrc = fs.readFileSync(path.join(ROOT, 'src/services/groupService.ts'), 'utf8');
  assert(
    !/starterPack|starter_pack|populateStarter/i.test(joinCreateSrc) &&
      !/starterPack|starter_pack|populateStarter/i.test(groupServiceSrc),
    'Group creation must NOT auto-populate starter products or tasks (Decision #4)'
  );

  const useNotifSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useNotifications.ts'), 'utf8');
  const effects = useNotifSrc.match(/useEffect\([\s\S]*?\n  \}, \[[^\]]*\]\);/g) || [];
  for (const effectBlock of effects) {
    assert(
      !/requestPermissions|registerForNotifications/.test(effectBlock),
      'useNotifications.ts must NOT trigger OS permission requests inside useEffect on mount (UX-07)'
    );
  }
  console.log('✓ OK: 4-tab unified Courses, Decision #4 (no demo/starter-pack), and UX-07 (no cold permission prompt) verified.');

  console.log('\nALL PWA, WEB PUSH, ACCESSIBILITY, LIQUID GLASS & SECURITY VERIFICATION TESTS PASSED WITH 100% SUCCESS!');
}

runTests().catch((err) => {
  console.error('\nTEST FAILURE:', err);
  process.exit(1);
});
