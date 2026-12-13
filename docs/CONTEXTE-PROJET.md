# ColocManager — Contexte & État du Projet

## Informations Générales
- **Dossier local :** `C:\Users\cemmi\Desktop\ColocManager`
- **Dépôt GitHub :** https://github.com/cemilserttas/colocmanager.git (branche `main`, déploiement automatique Vercel)
- **URL de production :** https://colocmanager.vercel.app/
- **Projet Firebase :** `colocmanager-30703` (`firebase.config.ts`, Auth + Firestore)
- **Stack :** React Native / Expo Web (PWA), TypeScript, Zustand, React Navigation (`src/navigation/`), Firebase Auth & Firestore, Vercel Serverless Functions (`api/send-push.js`, `web-push` VAPID).

## Structure du Projet
- `api/` : Endpoint serverless Vercel (`send-push.js`) pour l'envoi de Web Push distants (VAPID), authentifié par Bearer JWT RS256.
- `assets/` : Icônes Expo (`icon.png`, `favicon.png`, icônes adaptatives Android).
- `docs/` : Documentation de conception, architecture, audit et ce contexte.
- `public/` : Fichiers PWA (`index.html`, `manifest.json`, `sw.js`, icônes web/iOS).
- `src/` : Code source applicatif (`components/common`, `constants`, `hooks`, `i18n`, `navigation`, `screens`, `services`, `store`, `theme`, `types`, `utils`).
- `tests/` : Suites de vérification exécutant le code source réel (`notifications.test.js`, `pwa.test.js` : notifications, rotations, dates européennes, assainisseur d'erreurs, parité i18n, PWA standalone, Web Push, accessibilité EAA/WCAG 2.2 AA, tokens Liquid Glass et règles de sécurité).

## Fonctionnalités Implémentées & Vérifiées
- **Refonte UI/UX 2026 (Liquid Glass iOS 27 & Ergonomie Adaptative) :**
  - **Design System unifié (`src/theme/tokens.ts`) :** Palette Light chaleureuse anti-éblouissement (`#F2ECE2` / `#FBF9F5` / `#2B2420`) et Dark anti-halation (`#121212` / `#1E1F23` / `#E3E3E6`). **Règle Liquid Glass iOS 27 :** 100 % des cartes, listes, formulaires et feuilles de contenu sont strictement opaques (`card === surfaceCard === cardSolid`) ; seul le chrome flottant de navigation utilise le verre translucide avec repli automatique opaque sous `Reduce Transparency` (`useReducedTransparency`) et transitions réduites sous `Reduce Motion` (`useReducedMotion`).
  - **Contraste WCAG 2.2 AA & APCA vérifié :** 32/32 paires cœur Light/Dark vérifiées (`>= 4.5:1` texte, `>= 3.0:1` bordures d'entrée WCAG 1.4.11, badges admin `adminGoldBg`/`adminGoldText` `>= 10:1`), typographie à 5 niveaux (zéro police `< 12 px`), cibles tactiles `>= 48×48 dp`, zéro `TouchableOpacity`/`Pressable` imbriqués, modales remplacées par `<AccessibleDialog>` (Bottom Sheet tactile sur mobile, dialogue centré `<= 480 px` avec piège focus Web et touche `Escape` sur tablette/desktop).
  - **Architecture 4 onglets + Navigation Rail adaptative (`src/navigation/MainTabs.tsx`, `useAdaptiveLayout.ts`) :** 4 onglets unifiés (`Accueil`, `Courses`, `Ménage`, `Profil`). Pilule flottante Liquid Glass sur Compact (`< 600 dp`) et rail latéral gauche sur Medium (`600–839 dp`, `80 dp`) et Expanded (`>= 840 dp`, `220 dp`), avec coordination anti-collision FAB/Snackbar/barre contextuelle via `useBottomChromeStore` / `useBottomChromeInset`.
  - **Onglet `Courses` unifié (`À acheter` / `En stock`) & Rotation des achats :** Fusion ergonomique des courses et de l'inventaire en 2 segments (`to_buy` / `in_stock`, lien profond `/inventory` préservé vers `En stock`), modèle mental cohérent (taper une carte ouvre toujours `ProductDetail`). **Règle métier préservée à 100 % :** valider un achat fait avancer la rotation et déplace l'article dans `En stock` (`needsRestock: false`) sans notifier le suivant tant qu'un colocataire ne signale pas la rupture (`Signaler épuisé` ou multi-sélection), action annulable en temps réel.
  - **Optimistic UI (< 50 ms) & Annulation Garantie (Undo 5 s) :** Validation d'achat, de ménage et de réapprovisionnement instantanées sans flash spinner global (`pendingIds` par élément, `<CardListSkeleton>` uniquement au premier chargement à froid), avec `Snackbar` haut contraste (`accessibilityLiveRegion="polite"`) proposant `Annuler` (`undoPurchase`, `undoCompletion`, `cancelRestock`).
  - **Ménage & Échéances européennes (`src/utils/dateFormat.ts`) :** Tri automatique par urgence (`En retard` -> `Pour aujourd'hui` -> `À venir`), fin de journée locale à `23:59:59.999` (fin des faux retards à 12h01), locales européennes strictes (`fr-FR` / `en-GB`), icônes vectorielles par zone, presets de pièces et dates rapides.
  - **Feedback sensoriel configurable (`feedbackService.ts`) :** Modes `Activés` / `Haptique seul` / `Silencieux` (`useFeedbackStore`), suppression des sons intrusifs non désirés.
- **Économie des Notifications, Permission Priming & Deep-Linking Bout en Bout :**
  - **Permission Priming contextuel (`NotificationStartupModal.tsx`, `useNotifications.ts`) :** Aucune demande OS à froid au lancement/login (`notificationsEnabled: false`, `hasPromptedStartup: false` par défaut ; synchronisation silencieuse `syncPushRegistrationIfGranted` si déjà accordée). Feuille bilingue symétrique déclenchée uniquement après la valeur métier, avec appel direct dans `onPress` (exigence geste utilisateur PWA iOS).
  - **Discipline & anti-fatigue (`notificationService.ts`) :** Templates concis (`<= 10` mots, vouvoiement uniforme, dates ISO traduites proprement sans franglais), **Heures silencieuses** configurables (`22:00–08:00`), **résumé quotidien unique (digest)** avec horodatage persistant et pause automatique après 7 jours d'inactivité, **cooldown de 12 h** sur `sendPeerReminder`, isolation stricte par utilisateur (zéro auto-notification).
  - **Deep-linking complet :** Cloche `<NotificationBell>` (Bottom Sheet groupée `Non lues` / `Plus tôt`, horodatage relatif, confirmation avant `Tout effacer`) et Service Worker `public/sw.js` (`notificationclick` + `postMessage({ type: 'NAVIGATE', url })`) naviguent directement vers `/shopping/:id`, `/cleaning/:id`, `/members` ou `/inventory`.
- **Mode Erasmus 100 % (FR/EN) & Hygiène Produit :**
  - **Parité intégrale 651/651 clés (`src/i18n/translations.ts`) :** Zéro chaîne française codée en dur dans l'interface (y compris Profil, Compte suspendu et les 6 vues Super-Admin), sélecteur `FR | EN` dès les écrans d'authentification et d'onboarding, synchronisation automatique de `document.documentElement.lang` (WCAG 3.1.1), zéro emoji décoratif redondant, assainisseur d'erreurs central (`src/utils/errorSanitizer.ts`) garantissant **0 mention « Firebase »** côté client.
  - **Parcours Auth & Colocation épurés (Décision Produit #4) :** Aucun bouton « Essayer sans compte » / mode démo sur `LoginScreen`, et aucune pré-création automatique de produits ou tâches à la création d'une colocation ; code d'invitation tolérant (`normalizeInviteCode`, Loi de Postel), partage 1-tap du lien `/join?code=...`, reprise calme sur erreur réseau (`retryLoadGroup`).
- **Profil en 4 sections, Conformité RGPD / DFA / EAA & Portail Super-Admin durci :**
  - **Profil (`ProfileScreen.tsx`) :** 4 sections progressives (Identité avec sauvegarde atomique nom/mot de passe, Ma Colocation, Préférences, Confidentialité/Aide/Compte), politique de confidentialité B2 (RGPD Art. 13), export JSON portable (`authService.exportUserData`, Art. 20), suppression de compte en libre-service (`authService.deleteUserAccount`, Art. 17 / DFA Art. 23–24), contact support direct (`support@colocmanager.app`, DFA Art. 25), outils QA repliés dans `Avancé et diagnostics`, raccourci direct `Transférer le rôle admin` pour éviter le blocage d'un admin sortant.
  - **Portail Super-Admin :** Garde d'accès stricte `adminService.isSuperAdmin(user)` en tête d'écran, rail latéral sur grand écran (`>= 840 dp`), KPI ménage fiabilisé (`Boolean(t.lastCleanedAt)`), suppression en cascade réelle (`deleteGroupCascade`), Aperçu avant publication (`Preview-before-Commit`) avec expiration/fermeture sur les annonces, confirmations explicites (promotion/rétrogradation, saisie du nom sur suppression), recherche et filtres virtualisés `FlatList`.
- **PWA Standalone, Accessibilité EAA & Web Push distant sécurisé :**
  - `public/manifest.json` (`display: "standalone"`, `orientation: "any"`), `app.json` (`orientation: "default"`, `userInterfaceStyle: "automatic"`, `predictiveBackGestureEnabled: true`), `public/index.html` (zoom débloqué sans `user-scalable=no`, `<html lang="fr">`, `:focus-visible` haut contraste, trapper standalone iOS, pré-peinture `#F2ECE2`/`#121212`), `public/sw.js` (déduplication `tag` `colocmanager-<notifId>` + deep-linking), `PwaGuidanceBanner.tsx` (capture `beforeinstallprompt` + store partagé), headers dans `vercel.json`.
  - Endpoint `POST /api/send-push` (`api/send-push.js`) protégé par Bearer ID Token RS256, CORS allowlist, `VAPID_PRIVATE_KEY` strictement en variable d'environnement, `delaySeconds` attendu (`<= 25 s`), `keepalive: true` et purge automatique des `expiredEndpoints` (404/410).
  - Sécurité Firestore (`firestore.rules`) & `adminService.ts` durcies (suppression des regex/heuristiques email permissives, protection `isSuperAdmin`/`status`, scoping `history`, suppression des notifications par leur destinataire).

## Règles Produit à Respecter
1. Conserver une véritable Web App standalone (PWA), jamais un site web classique avec barre navigateur.
2. Ne jamais exposer le terme « Firebase » dans les messages ou l'interface utilisateur.
3. Maintenir la traduction complète FR/EN (mode Erasmus) et éviter toute icône dupliquée.
4. Maintenir la logique métier : achat -> rotation du tour -> notification et apparition dans la liste d'achat uniquement sur demande de réapprovisionnement depuis l'inventaire (annulable en temps réel).

## Commandes de Vérification avant Push
```bash
npm run typecheck
npm test
npm run build
```

## Résolutions du Sprint Sécurité, Web Push & Tests
Les points techniques précédemment identifiés ont été entièrement traités et couverts par les tests :
1. **Durcissement Firestore & Super-Admin :** `firestore.rules` et `src/services/adminService.ts` ne contiennent plus de patterns email permissifs (`.*admin.*`, `startsWith('admin@')`, `includes('superadmin')`). Les champs sensibles `isSuperAdmin`, `status`, `suspendedReason` et `suspendedAt` sont protégés en création et mise à jour ; `users` n'est listable que par un Super-Admin tout en gardant `get` autorisé pour soi et les colocataires du même groupe ; les historiques `products/.../history` et `cleaningTasks/.../history` sont restreints aux membres du groupe ; `notifications/{notifId}` autorise désormais `delete` par le destinataire (`deleteNotification` / `clearAllNotifications`).
2. **Sécurisation & stabilité de `/api/send-push` :** Suppression totale du fallback codé en dur de `VAPID_PRIVATE_KEY`, authentification obligatoire par `Authorization: Bearer <ID Token>` (vérification RS256 sans dépendance externe), CORS restreint à une allowlist explicite (`colocmanager.vercel.app`, previews `colocmanager-*.vercel.app`, `localhost`, `ALLOWED_ORIGINS`), validation/déduplication des endpoints HTTPS (max 20), et remplacement du `setTimeout` post-réponse par un `await` synchrone (max 25s) avant l'envoi.
3. **Déduplication premier plan / arrière-plan (`tag`) :** `api/send-push.js`, `public/sw.js` (`renotify: false`) et `notificationService.showSystemNotification` partagent désormais le même `tag` (`colocmanager-<notifId>`), empêchant les doubles notifications lorsque l'app est ouverte.
4. **Synchronisation préférences / langue Erasmus & nettoyage `expiredEndpoints` :** `useNotificationPreferences` et `useLanguageStore` synchronisent leurs états dans Firestore (`users/{uid}.notificationPreferences` et `users/{uid}.language`). `addNotificationToFirestore` applique `isNotificationAllowedByPreferences`, nettoie les emojis en tête (`stripLeadingEmojis`) et traduit automatiquement titre/corps en anglais pour les destinataires Erasmus. `sendWebPush` envoie le jeton Bearer avec `keepalive: true` et purge automatiquement les `expiredEndpoints` (404/410) pour l'utilisateur courant.
5. **Suite de tests exécutant le vrai code source :**
   - `tests/notifications.test.js` transpile et exécute directement `src/utils/stripEmojis.ts`, `src/utils/notificationTranslation.ts` (incluant les templates concis 2026 et la traduction sans franglais `'15 janv.' -> '15 Jan'`), `src/utils/rotation.ts`, `src/utils/dateFormat.ts` (locales européennes `fr-FR`/`en-GB`, borne d'échéance locale à `23:59:59.999` et `isTaskDueToday`), `src/utils/errorSanitizer.ts` (0 fuite « Firebase »/stack), `isNotificationAllowedByPreferences` (`src/services/notificationService.ts`), la parité intégrale FR/EN + placeholders de `src/i18n/translations.ts`, et scanne `src/screens/`, `src/components/`, `src/i18n/` et `src/utils/` pour garantir 0 mention « Firebase ».
   - `tests/pwa.test.js` vérifie les invariants PWA standalone, accessibilité EAA/WCAG 2.2 (`index.html` sans `user-scalable=no`, `<html lang="fr">`, `:focus-visible`, `manifest.json` `orientation: "any"`, `app.json` `orientation: "default"` & `predictiveBackGestureEnabled: true`), Web Push (`/api/send-push` statique + runtime CORS/401/405), Service Worker (`tag` + deep-link `resolveNotificationTargetUrl`), tokens Liquid Glass (`src/theme/tokens.ts` : `#F2ECE2`/`#121212`, `card === surfaceCard`, fallback `Reduce Transparency` et 32/32 paires de contraste WCAG 2.2 AA), décisions produit #3/#4 (4 onglets, zéro démo/starter-pack, zéro prompt permission à froid), `firestore.rules` et `adminService.isSuperAdmin`.

## Actions Opérationnelles Requises (Vercel, VAPID & Firestore)
> **Important avant le prochain déploiement en production :**
1. **Configurer `VAPID_PRIVATE_KEY` dans Vercel :** La clé privée VAPID ayant été retirée du code source, la variable d'environnement `VAPID_PRIVATE_KEY` **doit** être définie dans *Vercel Project Settings → Environment Variables* (Production & Preview). Sans elle, `POST /api/send-push` retourne intentionnellement une erreur HTTP 500 sécurisée.
2. **Effectuer la rotation de la paire de clés VAPID :** L'ancienne clé privée VAPID ayant précédemment figuré dans l'historique Git, il est fortement recommandé de générer une nouvelle paire (`npx web-push generate-vapid-keys`), de mettre à jour `VAPID_PRIVATE_KEY` et `VAPID_PUBLIC_KEY` dans Vercel, ainsi que la clé publique `VAPID_PUBLIC_KEY` dans `src/services/notificationService.ts` et `DEFAULT_VAPID_PUBLIC_KEY` dans `api/send-push.js` (les abonnements existants se ré-enregistreront automatiquement à l'ouverture de la PWA).
3. **Déployer les règles Firestore durcies :** Publier `firestore.rules` sur le projet `colocmanager-30703` (`firebase deploy --only firestore:rules`) afin d'activer en production la protection `isSuperAdmin`/`status`, le scoping des historiques et la suppression des notifications par destinataire.

## Documentation Disponible dans `docs/`
- [01-vision-projet.md](./01-vision-projet.md)
- [02-analyse-exigences.md](./02-analyse-exigences.md)
- [03-diagrammes-uml.md](./03-diagrammes-uml.md)
- [04-wireframes-ecrans.md](./04-wireframes-ecrans.md)
- [05-plan-developpement.md](./05-plan-developpement.md)
- [06-plan-interface-super-administrateur.md](./06-plan-interface-super-administrateur.md)
- [07-audit-complet-ui-ux-maturite.md](./07-audit-complet-ui-ux-maturite.md)
