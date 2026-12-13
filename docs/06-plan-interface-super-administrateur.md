# 👑 Plan d'Implémentation : Interface Super-Administrateur ColocManager

> **Statut** : En attente de validation utilisateur  
> **Auteur** : Assistant IA Antigravity (Google DeepMind)  
> **Version** : 1.0  
> **Cible** : Web & Mobile (Expo / React Native / Firebase)

---

## 1. Vision & Objectifs de l'Interface Super-Admin

L'application ColocManager dispose actuellement d'un rôle "Administrateur de colocation" (qui gère les membres et tâches d'une colocation spécifique).  
La présente spécification définit l'**Interface Super-Administrateur Plateforme**, un espace réservé au propriétaire de l'application permettant de :

1. **Piloter & Visualiser** l'ensemble de l'écosystème en temps réel (KPIs, graphiques, ratios).
2. **Gérer tous les Utilisateurs** : lister, filtrer, rechercher, promouvoir Super-Admin, suspendre/restreindre l'accès avec blocage immédiat, ou supprimer définitivement.
3. **Gérer toutes les Colocations** : voir les membres, régénérer les codes d'invitation, transférer le statut d'admin local ou supprimer des colocations complètes avec nettoyage en cascade.
4. **Créer des Accès Directement** : provisionner de nouveaux comptes utilisateurs et leurs rôles directement depuis le panneau d'administration sans passer par le formulaire d'inscription public.
5. **Contrôler la Plateforme** : diffuser des annonces globales (bannières de maintenance, alertes) et consulter l'historique d'audit des actions administratives.

---

## 2. Architecture des Rôles & Sécurité

```mermaid
flowchart TD
    subgraph Roles ["Hiérarchie des Rôles"]
        SA["👑 Super-Administrateur Plateforme<br/>(Accès total à toute la base, dashboard global, suspension, suppression)"]
        CA["🏠 Administrateur de Colocation<br/>(Gère sa propre colocation, tâches, membres locaux)"]
        MB["👤 Colocataire Membre<br/>(Participe aux achats et tâches de sa colocation)"]
        SP["🚫 Utilisateur Suspendu / Restreint<br/>(Accès bloqué avec écran d'explication)"]
    end

    SA -->|Pilote & Supervise| CA
    SA -->|Peut Restreindre / Supprimer| MB
    SA -->|Bannit / Gèle l'accès| SP
    CA -->|Gère au quotidien| MB
```

### 2.1 Modèle de Données Enrichi

#### Modification de `User` (`src/types/user.ts`) :
```typescript
export interface User {
  id?: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string | null;
  fcmToken?: string | null;
  groupId?: string | null;
  createdAt: Date | string;
  updatedAt?: Date | string;

  // Nouveaux attributs Super-Admin
  isSuperAdmin?: boolean;                      // Droit d'accès au portail global
  status?: 'active' | 'suspended';             // Statut du compte
  suspendedReason?: string | null;             // Motif de la suspension
  suspendedAt?: string | null;                 // Date d'application de la restriction
}
```

#### Modèle `AuditLog` (`src/types/admin.ts`) :
```typescript
export interface AuditLog {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: 'SUSPEND_USER' | 'ACTIVATE_USER' | 'DELETE_USER' | 'DELETE_GROUP' | 'CREATE_USER' | 'PROMOTE_ADMIN';
  targetId: string;
  targetName: string;
  details: string;
  timestamp: string;
}
```

#### Modèle `SystemBroadcast` (`src/types/admin.ts`) :
```typescript
export interface SystemBroadcast {
  id: string;
  title: string;
  message: string;
  level: 'info' | 'warning' | 'urgent';
  active: boolean;
  createdAt: string;
  expiresAt?: string;
}
```

---

## 3. Parcours Utilisateur & Écrans de l'Interface

```mermaid
flowchart LR
    Login["Connexion Utilisateur"] --> CheckStatus{"Compte Suspendu ?"}
    CheckStatus -- Oui --> SuspendedScreen["🚫 Écran Compte Restreint<br/>(Contact support, Déconnexion)"]
    CheckStatus -- Non --> CheckSuperAdmin{"isSuperAdmin ?"}
    
    CheckSuperAdmin -- Non --> AppStandard["Application Standard<br/>(Dashboard, Courses, Tâches, Profil)"]
    CheckSuperAdmin -- Oui --> AppStandard
    
    AppStandard --> ProfileScreen["Onglet Profil"]
    ProfileScreen --> SuperAdminCard["👑 Carte 'Portail Super-Admin'"]
    SuperAdminCard --> AdminPortal["Portail Super-Admin"]
    
    AdminPortal --> TabStats["📊 Dashboard & Graphiques"]
    AdminPortal --> TabUsers["👥 Gestion Utilisateurs"]
    AdminPortal --> TabGroups["🏠 Gestion Colocations"]
    AdminPortal --> TabCreate["➕ Créer des Accès"]
    AdminPortal --> TabSystem["📢 Alertes & Audit"]
```

### 3.1 Écran 1 : Dashboard Graphique & Métriques (`AdminDashboardScreen`)
- **Cartes KPIs Haute Visibilité** :
  - **Total Utilisateurs** (+ répartition Actifs vs Restreints)
  - **Total Colocations** (+ moyenne de colocataires par foyer)
  - **Total Produits & Courses** (+ taux d'achat à jour)
  - **Total Tâches Ménagères** (+ taux de complétion)
- **Composants Graphiques Liquid Glass** :
  - *Graphique en barres / histogramme* : Répartition de la taille des colocations (1 membre, 2-3 membres, 4+ membres).
  - *Jauge / anneau de complétion* : Taux de santé de la plateforme (comptes actifs vs suspendus, rotation des corvées).
  - *Mini-sparklines d'activité* : Visualisation synthétique du dynamisme global.

### 3.2 Écran 2 : Gestion des Utilisateurs (`AdminUsersScreen`)
- **Barre de Recherche Dynamique & Filtres Rapides** :
  - Recherche instantanée par nom, e-mail ou nom de colocation.
  - Filtres par chips : *Tous*, *Actifs*, *Suspendus*, *Super-Admins*.
- **Cartes Utilisateurs avec Actions Directes** :
  - Badge de statut coloré (*Actif* en émeraude, *Suspendu* en rubis, *SuperAdmin* en or).
  - **Bouton 🚫 Suspendre / Réactiver** :
    - Boîte de dialogue permettant de saisir le motif de suspension (ex: "Non-respect des règles", "Compte temporairement bloqué").
    - Verrouille immédiatement l'accès de l'utilisateur.
  - **Bouton 🗑️ Supprimer** :
    - Confirmation de suppression définitive avec nettoyage des données associées.
  - **Bouton 👑 Promouvoir / Rétrograder Super-Admin**.

### 3.3 Écran 3 : Gestion des Colocations (`AdminGroupsScreen`)
- **Liste Complète des Colocations** :
  - Nom du foyer, date de création, code d'invitation actuel, nom de l'administrateur local, nombre de colocataires.
- **Actions Administratives** :
  - **Visualiser la composition** : liste détaillée des membres.
  - **Régénérer le code d'invitation** : assigne instantanément un nouveau code (ex: `ABC-1234`).
  - **Transférer l'administration locale** : désigner un autre membre comme chef de colocation.
  - **Supprimer la colocation** : suppression en cascade avec réinitialisation du statut des membres vers l'onboarding.

### 3.4 Écran 4 : Création Directe d'Accès (`AdminCreateAccessScreen`)
- **Formulaire de Provisionnement Sécurisé** :
  - Saisie de l'adresse e-mail et du mot de passe initial.
  - Nom complet ou pseudo.
  - Rôle : *Utilisateur standard* ou *Super-Administrateur*.
  - Option d'assignation directe :
    - Option A : Assigner directement à une colocation existante (menu déroulant).
    - Option B : Créer automatiquement une nouvelle colocation dont cet utilisateur sera l'admin.
    - Option C : Laisser en attente d'onboarding.
  - Bouton de génération de fiche d'accès (e-mail + identifiants temporaires prêts à copier).

### 3.5 Écran 5 : Annonces Système & Journal d'Audit (`AdminSystemScreen`)
- **Bannières d'Annonces Globales** :
  - Permet d'envoyer un message affiché en tête d'accueil de tous les utilisateurs (ex: *"Maintenance serveur prévue ce soir à 23h"*).
- **Journal d'Audit en Temps Réel** :
  - Liste chronologique de chaque action effectuée par les super-administrateurs avec horodatage, cible et nature de l'opération.

### 3.6 Écran 6 : Blocage Compte Suspendu (`SuspendedAccountScreen`)
- Si un utilisateur suspendu tente d'utiliser l'application ou se connecte :
  - L'application redirige automatiquement vers un écran dédié.
  - Affichage clair du motif de la restriction et de la date.
  - Bouton pour se déconnecter et bouton pour contacter le support / l'administrateur.

---

## 4. Plan de Réalisation Technique par Phases

```mermaid
flowchart TD
    P1["Phase 1 : Modèles & Service Super-Admin<br/>(adminService, types, fonctions de suspension/suppression)"]
    P2["Phase 2 : Verrou de Sécurité & Écran Suspendu<br/>(SuspendedAccountScreen, AppNavigator guard)"]
    P3["Phase 3 : Dashboard & Graphiques Métriques<br/>(Composants statistiques Liquid Glass interactifs)"]
    P4["Phase 4 : Gestion Utilisateurs & Colocations<br/>(Listes, filtres, modales de confirmation, actions)"]
    P5["Phase 5 : Création Directe d'Accès & Système<br/>(Formulaire de provisionnement, logs d'audit)"]
    P6["Phase 6 : Tests, Validation & Déploiement<br/>(TypeScript 0 erreur, build web, push Vercel)"]

    P1 --> P2 --> P3 --> P4 --> P5 --> P6
```

### Phase 1 : Données, Types & Service Central (`adminService.ts`)
- Définition des interfaces dans `src/types/admin.ts`.
- Création de `src/services/adminService.ts` avec :
  - `getGlobalStats()` : calcul des statistiques globales (utilisateurs, colocations, tâches, produits).
  - `getUsersList()` & `getGroupsList()`.
  - `setUserRestriction(userId, suspended, reason)`.
  - `deleteUserAccount(userId)`.
  - `deleteGroupCascade(groupId)`.
  - `createUserDirect(payload)`.
  - `logAdminAction(action, targetId, details)`.

### Phase 2 : Garde de Sécurité & Écran de Compte Restreint
- Création de `src/screens/admin/SuspendedAccountScreen.tsx`.
- Intégration dans `src/navigation/AppNavigator.tsx` : si `user.status === 'suspended'`, affichage prioritaire de l'écran de restriction.
- Gestion du flag `isSuperAdmin` et désignation du compte principal de l'utilisateur comme SuperAdmin de référence.

### Phase 3 : Dashboard Graphique & Indicateurs
- Création de composants de visualisation graphique purs React Native / Web (bar charts adaptatifs, barres de progression comparative, jauges).
- Écran `src/screens/admin/AdminDashboardScreen.tsx` avec cartes métriques Apple Liquid Glass.

### Phase 4 : Interface Gestion Utilisateurs & Colocations
- Écran `src/screens/admin/AdminUsersScreen.tsx` : annuaire complet, recherche en temps réel, modale de suspension avec motif, modale de confirmation de suppression.
- Écran `src/screens/admin/AdminGroupsScreen.tsx` : vue détaillée des colocations, membres, régénération de code, suppression sécurisée.

### Phase 5 : Créateur d'Accès & Annonces
- Écran `src/screens/admin/AdminCreateAccessScreen.tsx` : création directe de comptes et attribution de rôles.
- Écran `src/screens/admin/AdminSystemScreen.tsx` : gestion des annonces globales et journal d'audit.
- Intégration de l'accès au portail dans [ProfileScreen.tsx](../src/screens/profile/ProfileScreen.tsx) pour les super-admins.

### Phase 6 : Validation, Build & Déploiement
- Contrôle TypeScript strict (`npx tsc --noEmit`).
- Compilation de production Expo Web (`npm run build`).
- Déploiement en continu sur GitHub & Vercel.

---

## 5. Décisions de Design & Ergonomie

| Composant | Choix Technique & Visuel |
| :--- | :--- |
| **Style Visuel** | Apple Liquid Glass (surfaces translucides, flou d'arrière-plan, bordures néo-luminescentes, micro-interactions sonores). |
| **Graphiques** | Graphiques SVG/Canvas natifs réactifs, ultra-légers, fonctionnant identiquement sur Mobile (iOS/Android) et Navigateur Web. |
| **Sécurité d'Accès** | Contrôle côté client (Guard React Navigation) + vérification stricte du flag `isSuperAdmin`. |
| **Protection contre Erreurs** | Boîtes de dialogue de confirmation avec saisie explicite pour toute suppression de compte ou de colocation. |

---

## 6. Prochaines Étapes Immédiates

1. **Validation du plan** : Confirmez si l'organisation des écrans et les fonctionnalités répondent exactement à vos attentes.
2. **Adresse e-mail administrateur** : Indiquez l'e-mail du compte principal devant bénéficier immédiatement des droits Super-Administrateur.
3. **Lancement de l'implémentation** : Dès votre feu vert, réalisation étape par étape avec validation continue.
