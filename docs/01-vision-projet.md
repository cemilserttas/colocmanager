# 🏠 ColocManager — Document de Vision du Projet

## 1. Présentation Générale

| Élément | Détail |
|---|---|
| **Nom du projet** | ColocManager |
| **Type** | Application mobile (iOS & Android) |
| **Date de création** | 14 octobre 2026 |
| **Objectif principal** | Organiser et suivre la rotation des achats et du nettoyage entre colocataires |

## 2. Contexte & Problématique

En colocation, les **achats récurrents** (papier toilette, liquide vaisselle, essuie-tout…) et les **tâches ménagères** sont souvent source de tensions. Qui a acheté quoi la dernière fois ? À qui est le tour de nettoyer la salle de bain ?

**ColocManager** résout ce problème en offrant :
- Un système de **rotation automatique** et équitable
- Une **traçabilité complète** de qui a fait quoi et quand
- Des **notifications push** pour rappeler à chaque colocataire son tour
- Une gestion simple par un **administrateur** (le créateur de la coloc)

## 3. Objectifs du Projet

### 3.1 Objectifs Fonctionnels
1. Gérer un système de rotation d'achats de produits ménagers entre colocataires
2. Gérer un système de rotation de tâches de nettoyage entre colocataires
3. Notifier les utilisateurs quand c'est leur tour
4. Permettre à un administrateur de configurer les produits, tâches et l'ordre de rotation
5. Permettre aux utilisateurs de marquer les tâches/achats comme terminés

### 3.2 Objectifs Non-Fonctionnels
- **Simplicité** : L'application doit être intuitive, utilisable sans formation
- **Fiabilité** : Les données de rotation doivent être cohérentes et exactes
- **Réactivité** : Les notifications doivent arriver en temps réel
- **Sécurité** : Authentification sécurisée, séparation des rôles

## 4. Parties Prenantes

| Rôle | Description | Responsabilités |
|---|---|---|
| **Administrateur** | Créateur de la colocation dans l'app | Gestion des membres, produits, tâches, ordre de rotation |
| **Utilisateur standard** | Colocataire membre du groupe | Consulter les tours, marquer comme fait, recevoir les notifications |

## 5. Périmètre du Projet

### ✅ Dans le périmètre (MVP)
- Authentification (inscription / connexion)
- Création et gestion d'un groupe de colocation
- Onglet **Achats** : rotation des produits à acheter
- Onglet **Nettoyage** : rotation des tâches ménagères
- Notifications push
- Rôles Admin / Utilisateur standard
- Historique des achats et nettoyages réalisés

### ❌ Hors périmètre (V1)
- Gestion financière / partage des dépenses
- Chat entre colocataires
- Intégration calendrier externe
- Version web

## 6. Stack Technologique Recommandée

| Composant | Technologie | Justification |
|---|---|---|
| **Frontend mobile** | React Native (Expo) | Cross-platform iOS/Android, écosystème riche |
| **Backend** | Firebase (Firestore + Cloud Functions) | Temps réel, scalable, auth intégrée |
| **Authentification** | Firebase Authentication | Email/password + Google Sign-In |
| **Notifications** | Firebase Cloud Messaging (FCM) | Push notifications cross-platform |
| **State Management** | Zustand ou Redux Toolkit | Gestion d'état simple et performante |
| **Navigation** | React Navigation v6+ | Standard pour React Native |
| **UI Kit** | React Native Paper ou NativeBase | Material Design, composants prêts à l'emploi |

> [!TIP]
> Firebase est idéal ici car il combine **authentification**, **base de données temps réel**, **notifications push** et **fonctions cloud** en un seul service, réduisant considérablement la complexité du backend.

## 7. Livrables Attendus

| # | Livrable | Format |
|---|---|---|
| 1 | Analyse d'exigences & spécifications | Ce dossier de planification |
| 2 | Diagrammes UML | Use Cases, Classes, Séquences, ER |
| 3 | Maquettes / Wireframes | Description des écrans |
| 4 | Architecture technique | Diagramme d'architecture |
| 5 | Code source de l'application | Repo Git |
| 6 | Tests unitaires et d'intégration | Jest + React Native Testing Library |
| 7 | Documentation utilisateur | Guide d'utilisation |
