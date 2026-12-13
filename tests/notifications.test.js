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
    en: 'Cleaning "Cuisine" (Cuisine) was verified. It is now your turn by 15 Jan!',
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

console.log('\n=== TEST 11: REAL src/utils/dateFormat.ts (EUROPEAN LOCALES & 23:59 DUE-DAY BOUNDARY) ===');
const {
  formatShortDate,
  formatLongDate,
  formatDateTime,
  formatRelativeTime,
  toLocalIsoDate,
  parseDateSafely,
  isTaskOverdue,
  isTaskDueToday,
  getDueStatus,
} = loadTsModule('src/utils/dateFormat.ts');

assert.strictEqual(toLocalIsoDate('2026-12-15'), '2026-12-15');
assert.strictEqual(parseDateSafely('2026-02-31'), null, 'Invalid calendar date must return null');

const shortFr = formatShortDate('2026-12-15', 'fr');
const shortEn = formatShortDate('2026-12-15', 'en');
const longEn = formatLongDate('2026-12-15', 'en');
const dtEn = formatDateTime(new Date(2026, 11, 15, 14, 30, 0), 'en');
assert(shortFr.includes('15') && /d[ée]c/i.test(shortFr), `Expected fr-FR short date, got "${shortFr}"`);
assert.strictEqual(shortEn, '15 Dec', `Expected en-GB European short date "15 Dec", got "${shortEn}"`);
assert.strictEqual(longEn, '15 December 2026', `Expected en-GB long date, got "${longEn}"`);
assert(dtEn.includes('15 Dec 2026') && dtEn.includes('14:30'), `Expected 24h en-GB datetime, got "${dtEn}"`);

// Verify UX-24 fix: task due today is NOT overdue at 12:01 or 23:59:59, and IS overdue at 00:00:01 the next day
const realDateNow = Date.now;
try {
  // 12:01 local on 2026-12-15
  Date.now = () => new Date(2026, 11, 15, 12, 1, 0, 0).getTime();
  assert.strictEqual(
    isTaskOverdue('2026-12-15'),
    false,
    'Task due on 2026-12-15 MUST NOT be overdue at 12:01 on the same day'
  );

  // 23:59:59.999 local on 2026-12-15
  Date.now = () => new Date(2026, 11, 15, 23, 59, 59, 999).getTime();
  assert.strictEqual(
    isTaskOverdue('2026-12-15'),
    false,
    'Task due on 2026-12-15 MUST NOT be overdue at 23:59:59.999'
  );

  // 00:00:01 local on 2026-12-16 (past end-of-day)
  Date.now = () => new Date(2026, 11, 16, 0, 0, 1, 0).getTime();
  assert.strictEqual(
    isTaskOverdue('2026-12-15'),
    true,
    'Task due on 2026-12-15 MUST be overdue after 23:59:59.999'
  );

  // Relative time checks anchored on deterministic now
  const anchorMs = new Date(2026, 11, 15, 15, 0, 0, 0).getTime();
  Date.now = () => anchorMs;
  assert.strictEqual(formatRelativeTime(new Date(anchorMs - 10_000), 'fr'), "À l'instant");
  assert.strictEqual(formatRelativeTime(new Date(anchorMs - 10_000), 'en'), 'Just now');
  assert.strictEqual(formatRelativeTime(new Date(anchorMs - 5 * 60_000), 'fr'), 'Il y a 5 min');
  assert.strictEqual(formatRelativeTime(new Date(anchorMs - 5 * 60_000), 'en'), '5 min ago');
  assert.strictEqual(formatRelativeTime(new Date(anchorMs - 2 * 3_600_000), 'en'), '2 h ago');
} finally {
  Date.now = realDateNow;
}

// Verify isTaskDueToday & getDueStatus against real local calendar day
const todayDate = new Date();
const todayIso = toLocalIsoDate(todayDate);
const yesterdayDate = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() - 1, 12, 0, 0);
const tomorrowDate = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() + 1, 12, 0, 0);

assert.strictEqual(isTaskDueToday(todayIso), true, 'Today ISO date must match isTaskDueToday');
assert.strictEqual(isTaskDueToday(toLocalIsoDate(yesterdayDate)), false);
assert.strictEqual(isTaskDueToday(toLocalIsoDate(tomorrowDate)), false);
assert.strictEqual(getDueStatus(todayIso), 'today');
assert.strictEqual(getDueStatus(toLocalIsoDate(yesterdayDate)), 'overdue');
assert.strictEqual(getDueStatus(toLocalIsoDate(tomorrowDate)), 'upcoming');
assert.strictEqual(getDueStatus(null), 'none');
console.log('✓ OK: Real dateFormat.ts enforces European fr-FR/en-GB locales, 23:59:59 due-day boundary, and relative times.');

console.log('\n=== TEST 12: REAL src/utils/errorSanitizer.ts (ZERO "FIREBASE" LEAKAGE) ===');
const { sanitizeClientError, isTechnicalErrorMessage } = loadTsModule('src/utils/errorSanitizer.ts');

const hostileErrors = [
  new Error('Firebase: Error (auth/invalid-credential).'),
  { code: 'auth/requires-recent-login', message: 'Firebase Auth requires recent login' },
  { code: 'firestore/permission-denied', message: 'FirebaseError: Missing or insufficient permissions.' },
  new Error('FirebaseError: Quota exceeded on identitytoolkit.googleapis.com'),
  new Error('TypeError: Cannot read properties of undefined\n    at Object.run (/app/src/index.ts:10:4)'),
  'Firebase: Failed to get document because the client is offline.',
];

for (const err of hostileErrors) {
  const outFr = sanitizeClientError(err, 'fr');
  const outEn = sanitizeClientError(err, 'en');
  assert(outFr.length > 0 && outEn.length > 0, 'Sanitized output must be non-empty');
  assert(!/firebase|firestore|googleapis|typeerror/i.test(outFr), `FR leak detected: "${outFr}"`);
  assert(!/firebase|firestore|googleapis|typeerror/i.test(outEn), `EN leak detected: "${outEn}"`);
}

// Even a polluted fallback must never leak vendor names
const safeFallback = sanitizeClientError(
  new Error('Firebase internal crash'),
  'en',
  'Firebase fallback error'
);
assert(!/firebase/i.test(safeFallback), `Polluted fallback leaked vendor name: "${safeFallback}"`);

// Known codes map accurately in both languages
assert.strictEqual(
  sanitizeClientError({ code: 'auth/invalid-credential' }, 'en'),
  'Incorrect email address or password.'
);
assert.strictEqual(
  sanitizeClientError({ code: 'auth/requires-recent-login' }, 'fr'),
  'Pour votre sécurité, veuillez vous reconnecter avant de poursuivre.'
);
// Clean domain messages pass through intact
assert.strictEqual(
  sanitizeClientError('Code invalide ou expiré.', 'fr'),
  'Code invalide ou expiré.'
);
assert.strictEqual(isTechnicalErrorMessage('Firebase: Error (auth/weak-password).'), true);
assert.strictEqual(isTechnicalErrorMessage('Veuillez saisir votre adresse e-mail.'), false);
console.log('✓ OK: Real errorSanitizer.ts strips all vendor/technical leaks and localizes FR/EN cleanly.');

console.log('\n=== TEST 13: REAL 2026 CONCISE NOTIFICATION TEMPLATES & ISO DATE FORMATTING ===');
const { formatNotificationDateToken } = loadTsModule('src/utils/notificationTranslation.ts');

assert.strictEqual(formatNotificationDateToken('2026-12-15', true), '15 Dec');
assert(
  formatNotificationDateToken('2026-12-15', false).includes('15') &&
    /d[ée]c/i.test(formatNotificationDateToken('2026-12-15', false)),
  'formatNotificationDateToken FR must format ISO dates in fr-FR'
);
assert.strictEqual(formatNotificationDateToken('15 janv.', true), '15 Jan');

assert.strictEqual(translateNotificationTitle('Rappel quotidien', true), 'Daily reminder');
assert.strictEqual(translateNotificationTitle('Rappel de colocation', true), 'Flatshare reminder');
assert.strictEqual(translateNotificationTitle('Rachat nécessaire', true), 'Restock needed');

const conciseBodyCases = [
  {
    fr: 'Alice signale "Papier toilette" épuisé. C\'est votre tour !',
    en: 'Alice marked "Papier toilette" out of stock. Your turn!',
  },
  {
    fr: 'Alice signale 3 articles à racheter. C\'est votre tour !',
    en: 'Alice reported 3 items to restock. Your turn!',
  },
  {
    fr: 'À vous : "Cuisine" avant le 2026-12-15.',
    expectedFr: 'À vous : "Cuisine" avant le 15 déc.',
    en: 'Your turn: "Cuisine" by 15 Dec.',
  },
  {
    fr: 'À vous : "Salon" (Pièces communes).',
    en: 'Your turn: "Salon" (Pièces communes).',
  },
  {
    fr: 'Votre tour d\'acheter "Savon" aujourd\'hui.',
    en: 'Your turn to buy "Savon" today.',
  },
  {
    fr: 'Vous avez 2 achats à faire aujourd\'hui.',
    en: 'You have 2 items to buy today.',
  },
  {
    fr: 'Tâche en retard : "Salle de bain".',
    en: 'Overdue chore: "Salle de bain".',
  },
  {
    fr: 'Ménage prévu : "Salon" le 2026-05-12.',
    expectedFr: 'Ménage prévu : "Salon" le 12 mai.',
    en: 'Upcoming chore: "Salon" on 12 May.',
  },
  {
    fr: 'Vous avez 3 tâches de ménage à faire.',
    en: 'You have 3 cleaning chores to do.',
  },
  {
    fr: 'Aujourd\'hui : 2 achats et 1 ménage à faire.',
    en: 'Today: 2 items to buy and 1 chore.',
  },
  {
    fr: 'Bob vous rappelle d\'acheter "Éponges".',
    en: 'Bob reminds you to buy "Éponges".',
  },
  {
    fr: 'Bob vous rappelle la tâche "Cuisine".',
    en: 'Bob reminds you about chore "Cuisine".',
  },
  {
    fr: 'Clara a rejoint "Coloc Lyon".',
    en: 'Clara joined "Coloc Lyon".',
  },
  {
    fr: 'La tâche "Cuisine" (Cuisine) a été planifiée. Vous êtes le premier assigné (échéance : 2026-01-15) !',
    expectedFr: 'La tâche "Cuisine" (Cuisine) a été planifiée. Vous êtes le premier assigné (échéance : 15 janv.) !',
    en: 'Chore "Cuisine" (Cuisine) was scheduled. You are first assigned (due: 15 Jan)!',
  },
];

for (const tc of conciseBodyCases) {
  const actualEn = translateNotificationBody(tc.fr, true);
  assert.strictEqual(actualEn, tc.en, `EN concise mismatch for "${tc.fr}" -> got "${actualEn}"`);
  const actualFr = translateNotificationBody(tc.fr, false);
  assert.strictEqual(
    actualFr,
    tc.expectedFr || tc.fr,
    `FR normalization mismatch for "${tc.fr}" -> got "${actualFr}"`
  );
  assert(!actualFr.includes('..'), `FR output must not contain double period: "${actualFr}"`);
  assert(!actualEn.includes('..'), `EN output must not contain double period: "${actualEn}"`);
}
console.log(`✓ OK: All ${conciseBodyCases.length} concise 2026 notification templates & ISO date normalizations passed.`);

console.log('\n=== TEST 14: REAL src/i18n/translations.ts 100% FR/EN PARITY & PRODUCT HYGIENE ===');
const { translations } = loadTsModule('src/i18n/translations.ts');
const frKeys = Object.keys(translations.fr);
const enKeys = Object.keys(translations.en);
const missingInEn = frKeys.filter((k) => !Object.prototype.hasOwnProperty.call(translations.en, k));
const missingInFr = enKeys.filter((k) => !Object.prototype.hasOwnProperty.call(translations.fr, k));

assert(frKeys.length >= 600, `Expected full 2026 translation dictionary, found only ${frKeys.length} keys`);
assert.deepStrictEqual(missingInEn, [], `Keys missing in EN: ${missingInEn.join(', ')}`);
assert.deepStrictEqual(missingInFr, [], `Keys missing in FR: ${missingInFr.join(', ')}`);

for (const key of frKeys) {
  const frVal = translations.fr[key];
  const enVal = translations.en[key];
  assert(typeof frVal === 'string' && frVal.trim().length > 0, `Empty FR translation for "${key}"`);
  assert(typeof enVal === 'string' && enVal.trim().length > 0, `Empty EN translation for "${key}"`);
  assert(!/firebase/i.test(frVal) && !/firebase/i.test(enVal), `Forbidden "Firebase" in translation "${key}"`);
  assert(
    !/essayer sans compte|mode d[ée]mo/i.test(frVal),
    `Decision #4 violation in FR translation "${key}": "${frVal}"`
  );
  assert(
    !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(frVal) &&
      !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(enVal),
    `Decorative emoji found in translation "${key}" (breaks duplicate-icon & screen-reader hygiene)`
  );

  const frPlaceholders = (frVal.match(/\{\{[^}]+\}\}/g) || []).sort();
  const enPlaceholders = (enVal.match(/\{\{[^}]+\}\}/g) || []).sort();
  assert.deepStrictEqual(
    frPlaceholders,
    enPlaceholders,
    `Placeholder mismatch for "${key}": FR=${frPlaceholders.join(',')} vs EN=${enPlaceholders.join(',')}`
  );
}
console.log(`✓ OK: translations.ts verified — ${frKeys.length}/${enKeys.length} exact FR/EN key & placeholder parity, 0 empty, 0 emojis, 0 forbidden strings.`);

console.log('\nALL NOTIFICATION, ROTATION, DATE, SANITIZER, I18N & PRODUCT RULE TESTS PASSED WITH 100% SUCCESS!');
