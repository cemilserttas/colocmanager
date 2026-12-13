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
- `src/` : Code source applicatif (`components/common`, `constants`, `hooks`, `i18n`, `navigation`, `screens`, `services`, `store`, `types`, `utils`).
- `tests/` : Suites de vérification exécutant le code source réel (`notifications.test.js`, `pwa.test.js`).

## Fonctionnalités Implémentées & Vérifiées
- **UI/UX & Temps réel :** Audit complet UI/UX mobile, synchronisation Firestore en temps réel sans rafraîchissement, suppression des icônes en double et de toute mention « Firebase » côté client, modification du nom et du mot de passe dans le profil.
- **Mode Erasmus (FR/EN) :** Traduction intégrale de l'interface, des descriptions, des notifications in-app et des notifications push distantes (préférence `users/{uid}.language` synchronisée dans Firestore).
- **Onglet Inventaire & Rotation des achats :** Liste des produits achetés, demande de réapprovisionnement multi-sélection et annulation synchronisée en temps réel. L'achat fait avancer le tour sans ajouter le produit à la liste du suivant tant qu'un membre ne demande pas de réapprovisionnement.
- **Notifications par utilisateur & préférences synchronisées :** Isolation stricte par membre (jamais d'auto-notification), préférences synchronisées dans Firestore (`users/{uid}.notificationPreferences`), filtrage unifié via `isNotificationAllowedByPreferences` (premier plan et push distant), suppression individuelle et globale opérationnelles côté Firestore.
- **PWA Standalone :** `public/manifest.json`, `public/index.html` (trapper standalone iOS pour éviter le chrome Safari), `public/sw.js` (déduplication via `tag` commun `colocmanager-<notifId>`), bannière d'installation (`PwaGuidanceBanner.tsx`), headers dans `vercel.json`.
- **Web Push distant sécurisé (application fermée) :** Endpoint `POST /api/send-push` (`api/send-push.js`) protégé par Bearer ID Token (vérification cryptographique RS256 + certificats X.509 Google mis en cache), CORS restreint par allowlist, `VAPID_PRIVATE_KEY` strictement en variable d'environnement, délai `delaySeconds` attendu avant réponse (`await`, borné à 25s), `keepalive: true` + feedback immédiat côté `ProfileScreen`, et nettoyage automatique des `expiredEndpoints` (404/410) dans `users/{uid}.webPushSubscriptions`.
- **Sécurité Firestore & Super-Admin :** Durcissement de `firestore.rules` (suppression du bypass `.*admin.*`, blocage de l'auto-élévation `isSuperAdmin`/`status` sur `users/{uid}`, restriction de `list` sur `users` aux Super-Admins, scoping des sous-collections `history` aux membres du groupe, autorisation `delete` des notifications par leur destinataire) et de `src/services/adminService.ts` (suppression des heuristiques `startsWith('admin@')` et `includes('superadmin')`).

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
5. **Suite de tests exécutant le vrai code source :** `tests/notifications.test.js` transpile et exécute directement `src/utils/stripEmojis.ts`, `src/utils/notificationTranslation.ts`, `src/utils/rotation.ts` et `isNotificationAllowedByPreferences` depuis `src/services/notificationService.ts`, et vérifie l'absence totale de la chaîne « Firebase » dans `src/screens/`, `src/components/`, `src/i18n/` et `src/utils/`. `tests/pwa.test.js` vérifie les invariants PWA, Web Push (`/api/send-push` statique + runtime CORS/401/405), Service Worker (`tag`), `firestore.rules` et `adminService.isSuperAdmin`.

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
