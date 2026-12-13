# ColocManager — Instructions Projet

Application mobile/web (PWA standalone) de gestion de colocation : rotations d'achats, inventaire avec demandes de réapprovisionnement, tâches ménagères, gestion de groupe/admin et notifications push temps réel.

> Voir [docs/CONTEXTE-PROJET.md](./docs/CONTEXTE-PROJET.md) pour le contexte complet et les points d'attention en cours.

## Stack & Architecture
- **Frontend :** React Native / Expo Web (PWA), TypeScript, React Navigation (`src/navigation/` — **pas** Expo Router), Zustand (`src/store/`), React Native Paper.
- **Backend / Données :** Firebase Auth & Firestore (`firebase.config.ts`, `firestore.rules`, services dans `src/services/`).
- **Hébergement & Push distant :** Vercel (`vercel.json`, fonction serverless `api/send-push.js` avec `web-push` VAPID, Service Worker `public/sw.js`).
- **PWA :** `public/manifest.json`, `public/index.html`, `public/sw.js`.

## Règles Produit Essentielles
- Conserver une véritable **PWA standalone** (jamais de chrome navigateur sur iOS/Android).
- Ne jamais afficher le mot **« Firebase »** dans l'interface ou les notifications client.
- Assurer la **traduction intégrale FR/EN** lorsque le mode Erasmus est activé (`src/i18n/translations.ts`, `src/utils/notificationTranslation.ts`).
- Éviter toute icône en double dans l'UI et les titres de notifications (`src/utils/stripEmojis.ts`).
- **Logique d'achat & inventaire :** valider un achat fait avancer la rotation sans remettre l'article dans la liste d'achat du suivant tant qu'un colocataire ne demande pas de réapprovisionnement depuis l'Inventaire (action annulable en temps réel).
- **Notifications :** strictement isolées par utilisateur, jamais d'auto-notification.

## Commandes de Vérification
Exécuter avant tout commit ou déploiement :

```bash
npm run typecheck
npm test
npm run build
```
