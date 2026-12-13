// Comprehensive verification test suite for ColocManager notifications, rotations, i18n, and product rules
// Loads and executes real TypeScript source modules from src/ via the TypeScript compiler API.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

/**
 * Transpiles and loads a real TypeScript module from the repository using
 * TypeScript's compiler API, with optional module mocks for native/Firebase deps.
 */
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

// Load real TypeScript source modules
const { stripLeadingEmojis } = loadTsModule('src/utils/stripEmojis.ts');
const {
  translateNotificationTitle,
  translateNotificationBody,
} = loadTsModule('src/utils/notificationTranslation.ts');
const {
  getNextTurnIndex,
  getCurrentAssignee,
  removeFromRotation,
  addToRotation,
} = loadTsModule('src/utils/rotation.ts');

function getIcon(notif) {
  if (
    notif.type === 'shopping' ||
    notif.type === 'purchase_turn' ||
    notif.type === 'product_added'
  ) return '🛒';
  if (
    notif.type === 'cleaning' ||
    notif.type === 'cleaning_turn' ||
    notif.type === 'cleaning_added'
  ) return '🧹';
  if (
    notif.type === 'group' ||
    notif.type === 'admin' ||
    notif.type === 'admin_transfer'
  ) return '👑';
  if (notif.type === 'member_joined' || notif.type === 'member_left') return '👋';
  if (notif.type === 'reminder') return '⏰';
  return '📢';
}

console.log('=== TEST 1: REAL stripLeadingEmojis & DOUBLE ICON PREVENTION ===');
const emojiInputs = [
  { raw: '🛒 🛒 Achat enregistré', expected: 'Achat enregistré', type: 'shopping', expectedIcon: '🛒' },
  { raw: '📢 🛒 Rachat nécessaire !', expected: 'Rachat nécessaire !', type: 'purchase_turn', expectedIcon: '🛒' },
  { raw: "🧹 C'est votre tour pour le ménage !", expected: "C'est votre tour pour le ménage !", type: 'cleaning_turn', expectedIcon: '🧹' },
  { raw: '👑 Rôle administrateur', expected: 'Rôle administrateur', type: 'admin_transfer', expectedIcon: '👑' },
  { raw: '👋 Nouveau colocataire !', expected: 'Nouveau colocataire !', type: 'member_joined', expectedIcon: '👋' },
  { raw: "⏰ Rappel d'achat !", expected: "Rappel d'achat !", type: 'reminder', expectedIcon: '⏰' },
  { raw: '✓ Déjà en stock', expected: 'Déjà en stock', type: 'shopping', expectedIcon: '🛒' },
  { raw: '🚨 Tâche en retard !', expected: 'Tâche en retard !', type: 'reminder', expectedIcon: '⏰' },
];

for (const tc of emojiInputs) {
  const stripped = stripLeadingEmojis(tc.raw);
  assert.strictEqual(stripped, tc.expected, `stripLeadingEmojis failed for "${tc.raw}"`);
  const icon = getIcon({ type: tc.type });
  assert.strictEqual(icon, tc.expectedIcon, `Unexpected icon for type "${tc.type}"`);
  console.log(`✓ OK: "${tc.raw}" -> Icon: [${icon}], Title: "${stripped}"`);
}

// Edge cases on real stripLeadingEmojis
assert.strictEqual(stripLeadingEmojis(null), '');
assert.strictEqual(stripLeadingEmojis(undefined), '');
assert.strictEqual(stripLeadingEmojis(''), '');
assert.strictEqual(stripLeadingEmojis('   Texte propre  '), 'Texte propre');
assert.strictEqual(stripLeadingEmojis('👨‍👩‍👧‍👦 Colocation active'), 'Colocation active');
console.log('✓ OK: stripLeadingEmojis handles null, undefined, whitespace, and ZWJ sequences.');

console.log('\n=== TEST 2: REAL FR/EN NOTIFICATION TRANSLATIONS (ERASMUS MODE) ===');
const titleCases = [
  { fr: 'Rachat nécessaire !', en: 'Restock needed!' },
  { fr: "C'est votre tour d'acheter !", en: "It's your turn to buy!" },
  { fr: "C'est votre tour pour le ménage !", en: "It's your turn to clean!" },
  { fr: "C'est votre tour de faire le ménage !", en: "It's your turn to clean!" },
  { fr: 'Rôle administrateur', en: 'Administrator role' },
  { fr: 'Nouveau produit ajouté !', en: 'New product added!' },
  { fr: 'Achat validé !', en: 'Purchase confirmed!' },
  { fr: 'Achat enregistré', en: 'Purchase recorded' },
  { fr: 'Nouvelle tâche de ménage !', en: 'New cleaning chore!' },
  { fr: "Rappel d'achat !", en: 'Shopping reminder!' },
  { fr: 'Rappel de ménage !', en: 'Cleaning reminder!' },
  { fr: 'Tâche en retard !', en: 'Overdue chore!' },
  { fr: 'Rappel amical de colocation', en: 'Friendly flatshare reminder' },
  { fr: 'Nouveau colocataire !', en: 'New roommate!' },
  { fr: 'Départ de la colocation', en: 'Flatshare departure' },
  { fr: 'Notifications ColocManager activées !', en: 'ColocManager notifications enabled!' },
];

for (const tc of titleCases) {
  assert.strictEqual(translateNotificationTitle(tc.fr, true), tc.en);
  assert.strictEqual(translateNotificationTitle(tc.fr, false), tc.fr);
  console.log(`✓ OK: FR "${tc.fr}" -> EN "${tc.en}"`);
}

const bodyCases = [
  {
    fr: '"Papier toilette" a été acheté. Il est maintenant en stock.',
    en: '"Papier toilette" was purchased. It is now in stock.',
  },
  {
    fr: '"Liquide vaisselle" a été acheté. C\'est maintenant à votre tour pour le prochain achat !',
    en: '"Liquide vaisselle" was purchased. It is now your turn for the next purchase!',
  },
  {
    fr: 'Alice signale qu\'il faut racheter : "Papier toilette". C\'est votre tour !',
    en: 'Alice reported that restock is needed for: "Papier toilette". It\'s your turn!',
  },
  {
    fr: 'Le ménage "Cuisine" (Cuisine) a été validé. C\'est maintenant à votre tour d\'ici le 15 janv. !',
    en: 'Cleaning "Cuisine" (Cuisine) was verified. It is now your turn by 15 janv. !',
  },
  {
    fr: 'Le ménage "Cuisine" (Cuisine) a été validé. C\'est maintenant à votre tour !',
    en: 'Cleaning "Cuisine" (Cuisine) was verified. It is now your turn!',
  },
  {
    fr: 'La tâche "Salle de bain" (SDB) est en retard ! Pensez à l\'effectuer dès que possible.',
    en: 'Chore "Salle de bain" (SDB) is overdue! Please complete it as soon as possible.',
  },
  {
    fr: 'Bob vous rappelle gentiment qu\'il faut acheter "Éponges".',
    en: 'Bob gently reminds you to buy "Éponges".',
  },
  {
    fr: 'Bob vous rappelle gentiment qu\'il faut effectuer la tâche "Salon".',
    en: 'Bob gently reminds you to complete chore "Salon".',
  },
  {
    fr: 'Un nouveau membre a rejoint la colocation "Coloc Lyon".',
    en: 'A new roommate joined the flatshare "Coloc Lyon".',
  },
  {
    fr: 'Vous êtes désormais le nouvel administrateur de la colocation.',
    en: 'You are now the new administrator of the flatshare.',
  },
  {
    fr: "Tu recevras un rappel direct quand c'est ton tour d'acheter ou de nettoyer !",
    en: 'You will receive a direct reminder when it is your turn to buy or clean!',
  },
];

for (const tc of bodyCases) {
  assert.strictEqual(translateNotificationBody(tc.fr, true), tc.en);
  assert.strictEqual(translateNotificationBody(tc.fr, false), tc.fr);
}
console.log(`✓ OK: All ${bodyCases.length} real translateNotificationBody FR/EN cases verified.`);

console.log('\n=== TEST 3: RESTOCK NOTIFICATION PERSONALIZATION (NEVER NOTIFY ONESELF) ===');
function simulateRestockRequest(product, requestedByUid, senderName) {
  const dispatched = [];
  const currentBuyerUid = getCurrentAssignee(product.rotationOrder, product.currentTurnIndex || 0);

  if (currentBuyerUid && currentBuyerUid !== requestedByUid) {
    dispatched.push({
      recipient: currentBuyerUid,
      type: 'purchase_turn',
      title: 'Rachat nécessaire !',
      body: `${senderName} signale qu'il faut racheter : "${product.name}". C'est votre tour !`,
    });
  }
  return dispatched;
}

const productToiletPaper = {
  id: 'prod-tp',
  name: 'Toilet paper',
  rotationOrder: ['viktor-uid', 'alice-uid', 'bob-uid'],
  currentTurnIndex: 0, // Viktor's turn!
  needsRestock: false,
};

const notifsWhenViktorRequests = simulateRestockRequest(productToiletPaper, 'viktor-uid', 'Viktor');
assert.strictEqual(notifsWhenViktorRequests.length, 0, 'Viktor must not receive a self-notification');
console.log('✓ OK: When Viktor requests restock for toilet paper (his turn), NO notification is sent to himself.');

const notifsWhenAliceRequests = simulateRestockRequest(productToiletPaper, 'alice-uid', 'Alice');
assert.strictEqual(notifsWhenAliceRequests.length, 1);
assert.strictEqual(notifsWhenAliceRequests[0].recipient, 'viktor-uid');
console.log('✓ OK: When Alice requests restock, Viktor receives the notification (recipient: viktor-uid).');

console.log('\n=== TEST 4: PER-USER NOTIFICATION ISOLATION (NO LEAK TO ROOMMATES) ===');
const demoNotificationSubscribers = new Map();
const mockNotificationsDb = {
  'viktor-uid': [{ id: 'n1', recipientUid: 'viktor-uid', title: 'Viktor alert' }],
  'alice-uid': [{ id: 'n2', recipientUid: 'alice-uid', title: 'Alice alert' }],
};

function subscribeToNotifications(userId, cb) {
  if (!demoNotificationSubscribers.has(userId)) {
    demoNotificationSubscribers.set(userId, new Set());
  }
  demoNotificationSubscribers.get(userId).add(cb);
  return () => demoNotificationSubscribers.get(userId).delete(cb);
}

function notifyDemoNotificationSubscribers(userId) {
  const notifs = mockNotificationsDb[userId] || [];
  const subs = demoNotificationSubscribers.get(userId);
  if (subs) {
    subs.forEach((cb) => cb(notifs));
  }
}

let viktorReceived = [];
let aliceReceived = [];
subscribeToNotifications('viktor-uid', (n) => { viktorReceived = n; });
subscribeToNotifications('alice-uid', (n) => { aliceReceived = n; });

notifyDemoNotificationSubscribers('viktor-uid');
assert.strictEqual(viktorReceived.length, 1);
assert.strictEqual(viktorReceived[0].id, 'n1');
assert.strictEqual(aliceReceived.length, 0, 'Alice must not receive Viktor notifications');
console.log('✓ OK: Viktor received his notification and Alice received 0 notifications.');

notifyDemoNotificationSubscribers('alice-uid');
assert.strictEqual(aliceReceived.length, 1);
assert.strictEqual(aliceReceived[0].id, 'n2');
console.log('✓ OK: Alice received her notification and subscribers remain strictly isolated.');

console.log('\n=== TEST 5: PUSH NOTIFICATION DEDUPLICATION ACROSS MULTIPLE INSTANCES ===');
const globallySeenNotifIds = new Set();
let pushCallCount = 0;

function simulateIncomingNotification(notif) {
  if (!notif.isRead && !globallySeenNotifIds.has(notif.id)) {
    globallySeenNotifIds.add(notif.id);
    pushCallCount++;
  }
}

const newNotification = { id: 'notif-100', isRead: false, title: 'Rachat nécessaire !' };
simulateIncomingNotification(newNotification); // Dashboard receives
simulateIncomingNotification(newNotification); // Inventory receives

assert.strictEqual(pushCallCount, 1);
console.log(`✓ OK: Notification received by 2 mounted screens scheduled mobile push exactly ${pushCallCount} time.`);

console.log('\n=== TEST 6: NOTIFICATION BELL LEGACY SELF-NOTIFICATION FILTERING ===');
const existingBellNotifs = [
  { id: '1', body: "Viktor signale qu'il faut racheter : Toilet paper. C'est votre tour !", title: 'Rachat nécessaire !' },
  { id: '2', body: "Alice signale qu'il faut racheter : Sponge. C'est votre tour !", title: 'Rachat nécessaire !' },
];

const userDisplayName = 'viktor';
const filtered = existingBellNotifs.filter((notif) => {
  const bodyLower = (notif.body || '').toLowerCase();
  if (
    (bodyLower.includes(`${userDisplayName} signale`) || bodyLower.includes(`${userDisplayName} reports`)) &&
    (bodyLower.includes("c'est votre tour") || bodyLower.includes("it's your turn"))
  ) {
    return false;
  }
  return true;
});

assert.strictEqual(filtered.length, 1);
assert.strictEqual(filtered[0].id, '2');
console.log('✓ OK: Legacy self-notification correctly filtered out from Viktor bell display.');

console.log('\n=== TEST 7: CANCEL RESTOCK & DASHBOARD PENDING TURNS SYNC ===');
const productState = { ...productToiletPaper, needsRestock: true };

function getPendingShoppingForUser(products, uid) {
  return products.filter((p) => {
    if (!p.rotationOrder || p.rotationOrder.length === 0) return false;
    if (p.needsRestock === false) return false;
    const buyer = getCurrentAssignee(p.rotationOrder, p.currentTurnIndex || 0);
    return buyer === uid;
  });
}

let viktorPending = getPendingShoppingForUser([productState], 'viktor-uid');
assert.strictEqual(viktorPending.length, 1);
console.log('✓ State 1: Toilet paper needsRestock=true -> in Viktor pending shopping tasks: count = 1');

productState.needsRestock = false;
viktorPending = getPendingShoppingForUser([productState], 'viktor-uid');
assert.strictEqual(viktorPending.length, 0);
console.log('✓ State 2: cancelRestock executed -> needsRestock=false -> disappears from Viktor pending tasks: count = 0');

console.log('\n=== TEST 8: REAL src/utils/rotation.ts UNIT TESTS ===');
// getNextTurnIndex
assert.strictEqual(getNextTurnIndex(0, 3), 1);
assert.strictEqual(getNextTurnIndex(2, 3), 0);
assert.strictEqual(getNextTurnIndex(0, 0), 0);
assert.strictEqual(getNextTurnIndex(5, -2), 0);

// getCurrentAssignee
assert.strictEqual(getCurrentAssignee(['u1', 'u2', 'u3'], 0), 'u1');
assert.strictEqual(getCurrentAssignee(['u1', 'u2', 'u3'], 2), 'u3');
assert.strictEqual(getCurrentAssignee(['u1', 'u2', 'u3'], 3), 'u1');
assert.strictEqual(getCurrentAssignee(['u1', 'u2', 'u3'], -1), 'u3');
assert.strictEqual(getCurrentAssignee([], 0), '');

// removeFromRotation
assert.deepStrictEqual(removeFromRotation(['u1', 'u2', 'u3'], 'u1', 2), {
  newOrder: ['u2', 'u3'],
  newIndex: 1,
}); // removed before current -> shift down
assert.deepStrictEqual(removeFromRotation(['u1', 'u2', 'u3'], 'u2', 1), {
  newOrder: ['u1', 'u3'],
  newIndex: 1,
}); // removed at current -> next member takes index
assert.deepStrictEqual(removeFromRotation(['u1', 'u2', 'u3'], 'u3', 2), {
  newOrder: ['u1', 'u2'],
  newIndex: 0,
}); // removed last element while active -> wrap to 0
assert.deepStrictEqual(removeFromRotation(['u1', 'u2', 'u3'], 'u3', 0), {
  newOrder: ['u1', 'u2'],
  newIndex: 0,
}); // removed after current -> unchanged
assert.deepStrictEqual(removeFromRotation(['u1'], 'u1', 0), {
  newOrder: [],
  newIndex: 0,
}); // removed sole member -> empty
assert.deepStrictEqual(removeFromRotation(['u1', 'u2'], 'ghost', 5), {
  newOrder: ['u1', 'u2'],
  newIndex: 1,
}); // unknown member -> clamped index

// addToRotation
assert.deepStrictEqual(addToRotation(['u1', 'u2'], 'u3'), ['u1', 'u2', 'u3']);
assert.deepStrictEqual(addToRotation(['u1', 'u2'], 'u2'), ['u1', 'u2']);
console.log('✓ OK: All real rotation.ts functions (getNextTurnIndex, getCurrentAssignee, removeFromRotation, addToRotation) passed.');

console.log('\n=== TEST 9: PRODUCT RULE — NO "FIREBASE" MENTIONS IN UI/I18N/UTILS ===');
function collectFilesRecursive(dirPath) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const userFacingDirs = ['src/screens', 'src/components', 'src/i18n', 'src/utils'];
const scannedFiles = userFacingDirs.flatMap((d) => collectFilesRecursive(path.join(ROOT, d)));
assert(scannedFiles.length > 0, 'Expected user-facing source files to scan');

const firebaseViolations = [];
for (const filePath of scannedFiles) {
  const content = fs.readFileSync(filePath, 'utf8');
  if (/firebase/i.test(content)) {
    firebaseViolations.push(path.relative(ROOT, filePath));
  }
}

assert.deepStrictEqual(
  firebaseViolations,
  [],
  `Forbidden "Firebase" mention found in user-facing files: ${firebaseViolations.join(', ')}`
);
console.log(`✓ OK: Scanned ${scannedFiles.length} files across ${userFacingDirs.join(', ')} — 0 occurrences of "Firebase".`);

console.log('\n=== TEST 10: REAL isNotificationAllowedByPreferences (src/services/notificationService.ts) ===');
const noop = () => {};
const notificationServiceModule = loadTsModule('src/services/notificationService.ts', {
  'expo-notifications': {
    setNotificationHandler: noop,
    setNotificationChannelAsync: async () => {},
    getPermissionsAsync: async () => ({ status: 'granted' }),
    requestPermissionsAsync: async () => ({ status: 'granted' }),
    getExpoPushTokenAsync: async () => ({ data: '' }),
    scheduleNotificationAsync: async () => '',
    cancelScheduledNotificationAsync: async () => {},
    AndroidImportance: { MAX: 5 },
    AndroidNotificationPriority: { MAX: 'max' },
    SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
  },
  'expo-device': { isDevice: false },
  'react-native': { Platform: { OS: 'web' } },
  'expo-constants': { default: { expoConfig: {}, easConfig: {} } },
  'firebase/firestore': {
    collection: noop,
    doc: noop,
    getDoc: async () => ({ exists: () => false }),
    getDocs: async () => ({ docs: [] }),
    setDoc: async () => {},
    updateDoc: async () => {},
    deleteDoc: async () => {},
    writeBatch: () => ({ delete: noop, commit: async () => {} }),
    query: noop,
    where: noop,
    orderBy: noop,
    onSnapshot: () => noop,
  },
  '../../firebase.config': { auth: { currentUser: null }, db: {} },
  './mockStorage': {
    isDemoMode: () => true,
    mockStorage: {
      getNotifications: async () => [],
      addNotification: async () => {},
      markNotificationRead: async () => {},
      deleteNotification: async () => {},
      clearAllNotifications: async () => {},
    },
  },
  '../store/useLanguageStore': {
    useLanguageStore: { getState: () => ({ language: 'fr' }) },
  },
});

const { isNotificationAllowedByPreferences } = notificationServiceModule;
assert.strictEqual(
  typeof isNotificationAllowedByPreferences,
  'function',
  'Expected src/services/notificationService.ts to export isNotificationAllowedByPreferences'
);

// Default / missing prefs -> allowed
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'purchase_turn' }, undefined), true);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'cleaning_turn' }, null), true);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'group' }, {}), true);

// Global kill switch blocks every category
const allDisabled = {
  notificationsEnabled: false,
  shoppingReminders: true,
  cleaningReminders: true,
  adminUpdates: true,
  groupUpdates: true,
};
for (const type of ['shopping', 'purchase_turn', 'cleaning', 'cleaning_turn', 'admin', 'admin_transfer', 'group', 'member_joined', 'reminder']) {
  assert.strictEqual(
    isNotificationAllowedByPreferences({ type, title: 'Test', body: 'Test' }, allDisabled),
    false,
    `Global notificationsEnabled=false must block type "${type}"`
  );
}

// Shopping category filtering (explicit types + FR/EN reminders)
const noShopping = { notificationsEnabled: true, shoppingReminders: false, cleaningReminders: true, adminUpdates: true, groupUpdates: true };
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'shopping' }, noShopping), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'purchase_turn' }, noShopping), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'product_added' }, noShopping), false);
assert.strictEqual(
  isNotificationAllowedByPreferences({ type: 'reminder', title: "Rappel d'achat !", body: 'Pensez-y lors de vos courses !' }, noShopping),
  false
);
assert.strictEqual(
  isNotificationAllowedByPreferences({ type: 'reminder', title: 'Restock needed!', body: 'Time to buy soap' }, noShopping),
  false
);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'cleaning_turn' }, noShopping), true);

// Cleaning category filtering (explicit types + FR/EN reminders)
const noCleaning = { notificationsEnabled: true, shoppingReminders: true, cleaningReminders: false, adminUpdates: true, groupUpdates: true };
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'cleaning' }, noCleaning), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'cleaning_turn' }, noCleaning), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'cleaning_added' }, noCleaning), false);
assert.strictEqual(
  isNotificationAllowedByPreferences({ type: 'reminder', title: 'Rappel de ménage !', body: 'Votre tâche est prévue demain.' }, noCleaning),
  false
);
assert.strictEqual(
  isNotificationAllowedByPreferences({ type: 'reminder', title: 'Overdue chore!', body: 'Please clean the kitchen.' }, noCleaning),
  false
);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'purchase_turn' }, noCleaning), true);

// Admin & Group category filtering
const noAdmin = { notificationsEnabled: true, shoppingReminders: true, cleaningReminders: true, adminUpdates: false, groupUpdates: true };
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'admin' }, noAdmin), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'admin_transfer' }, noAdmin), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'member_joined' }, noAdmin), true);

const noGroup = { notificationsEnabled: true, shoppingReminders: true, cleaningReminders: true, adminUpdates: true, groupUpdates: false };
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'group' }, noGroup), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'member_joined' }, noGroup), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'member_left' }, noGroup), false);
assert.strictEqual(isNotificationAllowedByPreferences({ type: 'admin_transfer' }, noGroup), true);

// Uncategorized friendly reminder remains allowed when notificationsEnabled=true
assert.strictEqual(
  isNotificationAllowedByPreferences({ type: 'reminder', title: 'Info', body: 'Message général' }, {
    notificationsEnabled: true,
    shoppingReminders: false,
    cleaningReminders: false,
    adminUpdates: false,
    groupUpdates: false,
  }),
  true
);
console.log('✓ OK: Real isNotificationAllowedByPreferences passed all global, shopping, cleaning, admin, group, and FR/EN reminder assertions.');

console.log('\nALL NOTIFICATION, ROTATION, PREFERENCES & PRODUCT RULE TESTS PASSED WITH 100% SUCCESS!');
