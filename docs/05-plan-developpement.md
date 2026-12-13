# 🚀 ColocManager — Plan de Développement & Feuille de Route

## 1. Découpage en Sprints (2 semaines chacun)

```mermaid
flowchart LR
    S1["Sprint 1\nSetup & Auth\n2 sem."]
    S2["Sprint 2\nGroupe & Membres\n2 sem."]
    S3["Sprint 3\nModule Achats\n2 sem."]
    S4["Sprint 4\nModule Nettoyage\n2 sem."]
    S5["Sprint 5\nNotifications\n& Polish\n2 sem."]
    S6["Sprint 6\nTests & Deploy\n2 sem."]

    S1 --> S2 --> S3 --> S4 --> S5 --> S6

    style S1 fill:#E8F5E9,stroke:#2E7D32
    style S2 fill:#E3F2FD,stroke:#1565C0
    style S3 fill:#FFF3E0,stroke:#E65100
    style S4 fill:#F3E5F5,stroke:#7B1FA2
    style S5 fill:#FFFDE7,stroke:#F9A825
    style S6 fill:#FFEBEE,stroke:#C62828
```

---

### Sprint 1 — Setup & Authentification (Semaines 1-2)

| Tâche | Description | Durée |
|---|---|---|
| T1.1 | Initialiser projet Expo + React Native | 0.5j |
| T1.2 | Configurer Firebase (projet, clés, SDK) | 0.5j |
| T1.3 | Configurer React Navigation (stack + bottom tabs) | 1j |
| T1.4 | Configurer Zustand (store initial) | 0.5j |
| T1.5 | Écran Splash + routing conditionnel | 1j |
| T1.6 | Écran Login (email + Google Sign-In) | 2j |
| T1.7 | Écran Inscription | 1j |
| T1.8 | Réinitialisation mot de passe | 0.5j |
| T1.9 | Hook `useAuth` + contexte d'authentification | 1j |
| T1.10 | Tests unitaires auth | 1j |
| **Total** | | **9j** |

### Sprint 2 — Gestion de Groupe & Membres (Semaines 3-4)

| Tâche | Description | Durée |
|---|---|---|
| T2.1 | Modèle Firestore : `groups`, `groupMembers` | 1j |
| T2.2 | Écran Créer / Rejoindre un groupe | 2j |
| T2.3 | Génération de code d'invitation unique | 0.5j |
| T2.4 | Rejoindre un groupe via code | 1j |
| T2.5 | Écran Gestion des membres (admin) | 2j |
| T2.6 | Logique retrait de membre + redistribution des tours | 1.5j |
| T2.7 | Transfert du rôle admin | 1j |
| T2.8 | Tests unitaires gestion de groupe | 1j |
| **Total** | | **10j** |

### Sprint 3 — Module Achats (Semaines 5-6)

| Tâche | Description | Durée |
|---|---|---|
| T3.1 | Modèle Firestore : `products`, `purchaseRecords` | 1j |
| T3.2 | Écran liste des achats (onglet Achats) | 2j |
| T3.3 | Écran détail produit + historique | 1.5j |
| T3.4 | Formulaire ajout produit (admin) | 1.5j |
| T3.5 | Modification ordre de rotation (drag & drop) | 2j |
| T3.6 | Bouton « Acheté » + logique de rotation | 1.5j |
| T3.7 | Cloud Function : `onProductUpdate` (rotation) | 1j |
| T3.8 | Tests unitaires module achats | 1j |
| **Total** | | **11.5j** |

### Sprint 4 — Module Nettoyage (Semaines 7-8)

| Tâche | Description | Durée |
|---|---|---|
| T4.1 | Modèle Firestore : `cleaningTasks`, `cleaningRecords` | 1j |
| T4.2 | Écran liste des tâches (onglet Nettoyage) | 2j |
| T4.3 | Écran détail tâche + historique | 1.5j |
| T4.4 | Formulaire ajout tâche nettoyage (admin) | 1.5j |
| T4.5 | Logique de fréquence (hebdo, bi-hebdo, mensuel) | 1.5j |
| T4.6 | Bouton « Fait » + logique de rotation + calcul échéance | 1.5j |
| T4.7 | Cloud Function : `onCleaningTaskUpdate` (rotation + date) | 1j |
| T4.8 | Tests unitaires module nettoyage | 1j |
| **Total** | | **11j** |

### Sprint 5 — Notifications & Finitions (Semaines 9-10)

| Tâche | Description | Durée |
|---|---|---|
| T5.1 | Configuration FCM + permissions iOS/Android | 1j |
| T5.2 | Enregistrement et mise à jour des tokens FCM | 1j |
| T5.3 | Cloud Function : envoi notification tour d'achat | 1.5j |
| T5.4 | Cloud Function : envoi notification tour nettoyage | 1.5j |
| T5.5 | Cloud Function : rappels automatiques (tâches en retard) | 1j |
| T5.6 | Écran Dashboard (accueil avec résumé) | 2j |
| T5.7 | Écran Profil & Paramètres | 1j |
| T5.8 | UI Polish : animations, transitions, états vides | 1.5j |
| **Total** | | **10.5j** |

### Sprint 6 — Tests, QA & Déploiement (Semaines 11-12)

| Tâche | Description | Durée |
|---|---|---|
| T6.1 | Tests d'intégration end-to-end | 2j |
| T6.2 | Tests sur appareils réels (iOS + Android) | 1.5j |
| T6.3 | Correction bugs et optimisations | 2j |
| T6.4 | Configuration EAS Build (Expo) | 1j |
| T6.5 | Configuration App Store Connect + Google Play Console | 1j |
| T6.6 | Rédaction guide utilisateur | 1j |
| T6.7 | Build de production + soumission stores | 1j |
| **Total** | | **9.5j** |

---

## 2. Structure du Projet

```
ColocManager/
├── app.json                      # Config Expo
├── App.tsx                       # Point d'entrée
├── babel.config.js
├── tsconfig.json
├── firebase.config.ts            # Config Firebase
│
├── src/
│   ├── navigation/
│   │   ├── AppNavigator.tsx      # Navigation principale
│   │   ├── AuthStack.tsx         # Stack authentification
│   │   ├── MainTabs.tsx          # Bottom tab navigator
│   │   └── types.ts             # Types de navigation
│   │
│   ├── screens/
│   │   ├── auth/
│   │   │   ├── LoginScreen.tsx
│   │   │   ├── RegisterScreen.tsx
│   │   │   └── ForgotPasswordScreen.tsx
│   │   ├── group/
│   │   │   ├── JoinCreateGroupScreen.tsx
│   │   │   └── ManageMembersScreen.tsx
│   │   ├── shopping/
│   │   │   ├── ShoppingListScreen.tsx
│   │   │   ├── ProductDetailScreen.tsx
│   │   │   └── AddProductScreen.tsx
│   │   ├── cleaning/
│   │   │   ├── CleaningListScreen.tsx
│   │   │   ├── CleaningDetailScreen.tsx
│   │   │   └── AddCleaningTaskScreen.tsx
│   │   ├── home/
│   │   │   └── DashboardScreen.tsx
│   │   └── profile/
│   │       └── ProfileScreen.tsx
│   │
│   ├── components/
│   │   ├── common/
│   │   │   ├── Button.tsx
│   │   │   ├── Card.tsx
│   │   │   ├── Avatar.tsx
│   │   │   ├── EmptyState.tsx
│   │   │   └── LoadingSpinner.tsx
│   │   ├── shopping/
│   │   │   ├── ProductCard.tsx
│   │   │   └── RotationOrderList.tsx
│   │   └── cleaning/
│   │       ├── CleaningCard.tsx
│   │       └── FrequencyPicker.tsx
│   │
│   ├── store/
│   │   ├── useAuthStore.ts       # État auth
│   │   ├── useGroupStore.ts      # État groupe
│   │   ├── useShoppingStore.ts   # État achats
│   │   └── useCleaningStore.ts   # État nettoyage
│   │
│   ├── services/
│   │   ├── authService.ts        # Firebase Auth
│   │   ├── groupService.ts       # CRUD groupes
│   │   ├── shoppingService.ts    # CRUD produits
│   │   ├── cleaningService.ts    # CRUD tâches
│   │   └── notificationService.ts # FCM
│   │
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   ├── useGroup.ts
│   │   ├── useProducts.ts
│   │   ├── useCleaningTasks.ts
│   │   └── useNotifications.ts
│   │
│   ├── types/
│   │   ├── user.ts
│   │   ├── group.ts
│   │   ├── product.ts
│   │   ├── cleaning.ts
│   │   └── notification.ts
│   │
│   ├── utils/
│   │   ├── rotation.ts           # Logique de rotation
│   │   ├── dateUtils.ts          # Calcul échéances
│   │   └── validation.ts         # Validation formulaires
│   │
│   └── constants/
│       ├── theme.ts              # Couleurs, typographie
│       └── icons.ts              # Mapping icônes
│
├── functions/                     # Firebase Cloud Functions
│   ├── src/
│   │   ├── index.ts              # Export des fonctions
│   │   ├── onProductUpdate.ts    # Rotation achats
│   │   ├── onCleaningUpdate.ts   # Rotation nettoyage
│   │   ├── sendNotification.ts   # Envoi notifications
│   │   └── scheduledReminders.ts # Rappels programmés
│   ├── package.json
│   └── tsconfig.json
│
└── __tests__/                     # Tests
    ├── services/
    ├── store/
    ├── utils/
    └── screens/
```

---

## 3. Règles de Sécurité Firestore

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Utilisateurs : chacun ne peut lire/écrire que son propre document
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }

    // Groupes : seuls les membres peuvent lire, seul l'admin peut modifier
    match /groups/{groupId} {
      allow read: if isMember(groupId);
      allow create: if request.auth != null;
      allow update, delete: if isAdmin(groupId);
    }

    // Membres du groupe
    match /groups/{groupId}/members/{memberId} {
      allow read: if isMember(groupId);
      allow write: if isAdmin(groupId);
    }

    // Produits : membres lisent, admin gère, membre actif marque comme fait
    match /products/{productId} {
      allow read: if isMemberOfProduct(productId);
      allow create, delete: if isAdminOfProduct(productId);
      allow update: if isAdminOfProduct(productId)
                    || isCurrentBuyer(productId);
    }

    // Tâches de nettoyage : même logique
    match /cleaningTasks/{taskId} {
      allow read: if isMemberOfTask(taskId);
      allow create, delete: if isAdminOfTask(taskId);
      allow update: if isAdminOfTask(taskId)
                    || isCurrentCleaner(taskId);
    }

    // Fonctions helper
    function isMember(groupId) {
      return request.auth != null
        && exists(/databases/$(database)/documents/groups/$(groupId)/members/$(request.auth.uid));
    }

    function isAdmin(groupId) {
      return request.auth != null
        && get(/databases/$(database)/documents/groups/$(groupId)).data.adminUid == request.auth.uid;
    }
  }
}
```

---

## 4. Estimation Globale

| Phase | Durée | Effort |
|---|---|---|
| Sprint 1 — Setup & Auth | 2 semaines | 9 jours |
| Sprint 2 — Groupe & Membres | 2 semaines | 10 jours |
| Sprint 3 — Module Achats | 2 semaines | 11.5 jours |
| Sprint 4 — Module Nettoyage | 2 semaines | 11 jours |
| Sprint 5 — Notifications & Finitions | 2 semaines | 10.5 jours |
| Sprint 6 — Tests & Déploiement | 2 semaines | 9.5 jours |
| **TOTAL** | **12 semaines** | **~61.5 jours** |

> [!WARNING]
> Ces estimations sont basées sur **un développeur à temps plein**. Pour une équipe de 2 développeurs, le calendrier peut être réduit à environ 7-8 semaines. Prévoir un buffer de **20%** pour les imprévus.

---

## 5. Récapitulatif des Livrables de Planification

| # | Document | Contenu |
|---|---|---|
| 📄 1 | [Vision du Projet](./01-vision-projet.md) | Contexte, objectifs, stack technique, périmètre |
| 📄 2 | [Analyse des Exigences](./02-analyse-exigences.md) | Exigences fonctionnelles/non-fonctionnelles, règles métier, user stories |
| 📄 3 | [Diagrammes UML](./03-diagrammes-uml.md) | Use Cases, Classes, ER, Séquences, Architecture |
| 📄 4 | [Wireframes & Écrans](./04-wireframes-ecrans.md) | Description détaillée de chaque écran avec maquettes |
| 📄 5 | [Plan de Développement](./05-plan-developpement.md) | Sprints, structure projet, règles de sécurité, estimations |

---

## 6. Prochaines Étapes

> [!IMPORTANT]
> Pour lancer le développement, voici les actions immédiates :
> 1. **Valider** cette planification et les choix techniques (React Native + Firebase)
> 2. **Créer** le projet Firebase et le repo Git
> 3. **Initialiser** le projet Expo avec la structure ci-dessus
> 4. **Commencer** le Sprint 1 (Setup & Authentification)
>
> Dis-moi si tu veux que je commence à coder le projet ! 🚀
