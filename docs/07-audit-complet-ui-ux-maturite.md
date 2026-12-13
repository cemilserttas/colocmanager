# Rapport d'Audit Exhaustif UI/UX, Fonctionnel et Technique — ColocManager

**URL Cible de Production :** [colocmanager.vercel.app](https://colocmanager.vercel.app/)  
**Dépôt & Code Source Local :** `C:\Users\cemmi\Desktop\ColocManager`  
**Comptes de Test Analysés :**
- Colocataire Standard : `test@gmail.com`
- Super-Administrateur Plateforme : `cemmil2000@gmail.com`
- Mode Démo / Offline : Intégré via `mockStorage`

---

## 1. Synthèse Exécutive & Niveau de Maturité Actuel

| Domaine Évalué | Note / 10 | Statut | Synthèse |
|---|:---:|:---:|---|
| **Architecture & Stabilité** | 6.5 / 10 | ⚠️ Vulnérable | Compilation TypeScript sans erreur (0 faute), mais vecteurs de crash modulo `NaN` et fuite d'état Zustand à la déconnexion. |
| **Sécurité & Règles Firestore** | 4.0 / 10 | 🔴 Critique | Règle `create` produit défectueuse causant une perte silencieuse de données, permissions broadcasts et logs admin ouvertes à tous les utilisateurs. |
| **Flux Super-Administrateur** | 5.0 / 10 | 🔴 Critique | Bug majeur : la création directe d'un compte utilisateur déconnecte instantanément le Super-Admin par écrasement de session Firebase Auth client. |
| **UI & Système de Design Liquid Glass** | 7.5 / 10 | 🟡 Bon | Rendu soigné et typographie moderne, mais thème React Native Paper figé en mode clair (MD3LightTheme) même en mode sombre, et conteneur web desktop bridé à 680px. |
| **Ergonomie & Parcours Utilisateur (UX)** | 6.0 / 10 | ⚠️ Risque | Écran d'accueil sans colocation (Onboarding) sans bouton de déconnexion (piège utilisateur) et accès bloqué au Super-Admin ; boutons de création dupliqués. |
| **Logique Métier (Rotations & Chores)** | 6.5 / 10 | ⚠️ Risque | Manque de synchronisation des noms des membres (`Admin` / `Colocataire`), membres supprimés restant dans les listes de rotation actives (*zombies*). |

---

## 2. Découvertes Critiques & Failles Majeures

### S1. [CRITIQUE] Détournement de session Super-Admin lors de la création d'un utilisateur
- **Fichiers :** [`src/services/adminService.ts`](../src/services/adminService.ts#L456-L465), [`src/screens/admin/AdminCreateAccessView.tsx`](../src/screens/admin/AdminCreateAccessView.tsx)
- **Cause Racine :** `adminService.createUserDirect` invoque directement `createUserWithEmailAndPassword(auth, trimmedEmail, payload.password)`. Dans le SDK Client Firebase, cette fonction authentifie automatiquement la nouvelle identité créée sur l'instance globale `auth`.
- **Impact Réel :** Le Super-Admin (`cemmil2000@gmail.com`) est immédiatement déconnecté de sa session et expulsé de l'interface d'administration vers l'écran d'accueil du nouvel utilisateur créé.
- **Remède Recommandé :** Utiliser une instance secondaire Firebase Auth (`initializeApp(firebaseConfig, 'AdminSecondary')`) pour provisionner les utilisateurs sans altérer `auth.currentUser`.

---

### S2. [CRITIQUE] Perte silencieuse de données : Rejet Firestore sur `addProduct`
- **Fichiers :** [`firestore.rules` L58](../firestore.rules#L58), [`src/services/shoppingService.ts` L74-L78](../src/services/shoppingService.ts#L74-L78)
- **Cause Racine :** La règle Firestore indique :
  ```javascript
  allow create: if request.auth != null && (isAdminOfProductGroup(resource) || isSuperAdmin());
  ```
  Or, lors d'une opération `create`, l'objet `resource` est toujours `null` (le document à créer est dans `request.resource`). L'évaluation `isAdminOfProductGroup(resource)` échoue systématiquement pour un administrateur de colocation standard.
- **Impact Réel :** L'écriture dans Firestore échoue avec `permission-denied`. `shoppingService.ts` intercepte l'erreur et enregistre le produit dans le `mockStorage` local du navigateur. L'administrateur voit le produit chez lui, mais les autres colocataires ne le reçoivent jamais dans Firebase.
- **Remède Recommandé :** Corriger la ligne 58 de `firestore.rules` :
  ```javascript
  allow create: if request.auth != null && (isAdminOfProductGroup(request.resource) || isSuperAdmin());
  ```

---

### S3. [CRITIQUE] Écrasement des noms de membres & Verrouillage de mise à jour (Règle 43)
- **Fichiers :** [`src/services/groupService.ts` L94-L105, L147-L158](../src/services/groupService.ts#L94-L105), [`firestore.rules` L43](../firestore.rules#L43)
- **Cause Racine :** `createGroup` et `joinGroup` créent les fiches membres avec des noms en dur `"Admin"` et `"Colocataire"` sans récupérer le `displayName` réel du compte utilisateur. De plus, la règle 43 n'autorise la mise à jour des membres qu'à l'admin du groupe :
  ```javascript
  allow update: if request.auth != null && (isAdminOfGroup(groupId) || isSuperAdmin());
  ```
  Un membre ordinaire modifiant son profil ne peut donc pas mettre à jour son nom dans le document membre.
- **Impact Réel :** Les listes d'achats et de ménage affichent `"Colocataire"` et `"Admin"` au lieu des vrais prénoms, et la synchronisation échoue avec `permission-denied`.
- **Remède Recommandé :**
  1. Mettre à jour `firestore.rules` L43 :
     ```javascript
     allow update: if request.auth != null && (isAdminOfGroup(groupId) || request.auth.uid == memberId || isSuperAdmin());
     ```
  2. Récupérer le `displayName` de l'utilisateur actif lors de `createGroup` et `joinGroup`.

---

### S4. [CRITIQUE] Risque de plantage modulo `NaN` et listes de rotation vides
- **Fichiers :** [`src/services/shoppingService.ts` L180-L185](../src/services/shoppingService.ts#L180-L185), [`src/services/cleaningService.ts` L316-L321](../src/services/cleaningService.ts#L316-L321)
- **Cause Racine :** Les services effectuent le calcul en dur `(product.currentTurnIndex + 1) % product.rotationOrder.length`. Si `rotationOrder` est vide (`length === 0`), le résultat est `NaN`. Si `rotationOrder` est `undefined`, l'application lève une exception `TypeError: Cannot read properties of undefined (reading 'length')`.
- **Remède Recommandé :** Exploiter la fonction utilitaire déjà écrite et sécurisée [`src/utils/rotation.ts`](../src/utils/rotation.ts) : `getNextTurnIndex(currentTurnIndex, rotationOrder?.length || 0)`.

---

### S5. [CRITIQUE] Colocataires "fantômes" maintenus dans les rotations actives
- **Fichiers :** [`src/services/groupService.ts` L330-L360](../src/services/groupService.ts#L330-L360), [`src/utils/rotation.ts`](../src/utils/rotation.ts#L46-L70)
- **Cause Racine :** La suppression d'un membre retire le document de la sous-collection `members`, mais ne nettoie pas les tableaux `rotationOrder` dans les produits et tâches ménagères de la colocation.
- **Impact Réel :** Le colocataire parti reste dans l'ordre de passage. Lorsque son tour arrive, personne ne peut valider la tâche à sa place sans décalage manuel.
- **Remède Recommandé :** Appeler la fonction `removeFromRotation(rotationOrder, removedUserId, currentTurnIndex)` lors de la suppression d'un membre pour assainir toutes les tâches et courses de la colocation.

---

### S6. [SÉCURITÉ HAUTE] Annonces système et logs d'audit accessibles en écriture par n'importe quel compte
- **Fichier :** [`firestore.rules` L107-L114](../firestore.rules#L107-L114)
- **Cause Racine :**
  ```javascript
  match /system_broadcasts/{broadcastId} {
    allow read: if true;
    allow write: if request.auth != null;
  }
  match /admin_audit_logs/{logId} {
    allow read, write: if request.auth != null;
  }
  ```
- **Impact Réel :** Tout colocataire authentifié peut publier, modifier ou effacer les bannières système affichées sur l'accueil de tous les utilisateurs ou altérer les journaux d'audit de la plateforme.
- **Remède Recommandé :** Restreindre `allow write` dans ces deux collections exclusivement à `isSuperAdmin()`.

---

### S7. [SÉCURITÉ HAUTE] Tâches ménagères modifiables et supprimables entre colocations distinctes
- **Fichier :** [`firestore.rules` L77-L82](../firestore.rules#L77-L82)
- **Cause Racine :** Les règles sur `/cleaningTasks/{taskId}` n'appliquent aucun contrôle de groupe sur les opérations `update` et `delete` (`allow delete: if request.auth != null`).
- **Remède Recommandé :** Restreindre la modification et la suppression aux membres ou à l'administrateur du groupe propriétaire de la tâche.

---

### S8. [HAUTE] Abandon de colocation sans transfert de rôle admin
- **Fichiers :** [`src/screens/profile/ProfileScreen.tsx`](../src/screens/profile/ProfileScreen.tsx#L560-L571), [`src/hooks/useGroup.ts`](../src/hooks/useGroup.ts)
- **Cause Racine :** Le bouton "Quitter la colocation" est accessible à l'administrateur de colocation même s'il reste d'autres colocataires, sans lui imposer de désigner un successeur.
- **Impact Réel :** Le groupe devient "orphelin" : aucun colocataire restant ne dispose des droits d'administration (inviter de nouveaux membres, renouveler le code, supprimer des tâches).
- **Remède Recommandé :** Si `isAdmin && members.length > 1`, exiger le transfert du rôle d'administrateur avant de permettre le départ. Si `members.length === 1`, déclencher la suppression complète de la colocation.

---

### S9. [HAUTE] Piège de navigation Onboarding & Blocage Super-Admin sans colocation
- **Fichiers :** [`src/screens/group/JoinCreateGroupScreen.tsx`](../src/screens/group/JoinCreateGroupScreen.tsx), [`src/navigation/AppNavigator.tsx`](../src/navigation/AppNavigator.tsx#L65-L75)
- **Cause Racine :** L'écran `JoinCreateGroupScreen` n'offre aucun bouton de déconnexion. Si un utilisateur se trompe de compte ou souhaite se déconnecter, il est définitivement coincé. De plus, un Super-Admin n'ayant pas rejoint de colocation n'a aucun bouton pour ouvrir son portail de gestion `AdminPortal`.
- **Remède Recommandé :** Ajouter en pied d'écran un bouton de déconnexion explicite, et pour les comptes ayant `isSuperAdmin === true`, un bouton direct "Accéder au Panneau Super-Administrateur".

---

### S10. [HAUTE] Thème Paper MD3 forcé en mode clair malgré le mode sombre
- **Fichiers :** [`App.tsx` L64](../App.tsx#L64), [`src/constants/theme.ts`](../src/constants/theme.ts)
- **Cause Racine :** `<PaperProvider theme={paperTheme}>` reçoit statiquement le thème clair `MD3LightTheme`.
- **Impact Réel :** Les composants React Native Paper (modales, menus, TextInput, segmented buttons) conservent un arrière-plan blanc aveuglant même quand l'utilisateur active le mode sombre Liquid Glass.
- **Remède Recommandé :** Créer un `paperDarkTheme` (dérivé de `MD3DarkTheme`) et l'injecter dynamiquement selon `isDark` :
  ```tsx
  <PaperProvider theme={isDark ? paperDarkTheme : paperLightTheme}>
  ```

---

### S11. [HAUTE] Pop-up de notification intrusif sur l'écran de connexion
- **Fichiers :** [`App.tsx` L68](../App.tsx#L68), [`src/components/common/NotificationStartupModal.tsx`](../src/components/common/NotificationStartupModal.tsx)
- **Cause Racine :** Le composant `<NotificationStartupModal />` est monté au niveau racine sans vérifier si l'utilisateur est connecté. 1,2 seconde après l'ouverture de l'application sur le Web ou mobile, une fenêtre modale surgit demandant d'activer les notifications avant même que l'utilisateur n'ait renseigné ses identifiants.
- **Remède Recommandé :** Conditionner l'affichage à `Boolean(user && group)`.

---

### S12. [HAUTE] Bouton d'actualisation inactif sur écran de compte suspendu
- **Fichier :** [`src/screens/admin/SuspendedAccountScreen.tsx`](../src/screens/admin/SuspendedAccountScreen.tsx#L55-L75)
- **Cause Racine :** Sur mobile, le bouton "Vérifier mon statut" exécute un `setTimeout` sans interroger le document Firestore de l'utilisateur.
- **Remède Recommandé :** Recharger activement les données utilisateur depuis Firestore via `authService.getCurrentUserProfile()` et mettre à jour le statut dans Zustand.

---

### S13. [MOYENNE] Conteneur Web Desktop écrasé à 680px & Conflit de contraste
- **Fichier :** [`public/index.html` L37, L49, L53](../public/index.html#L37)
- **Cause Racine :** `body` et `#root` ont une couleur de fond forcée en dur à `#F8FAFC` et une largeur maximale de `680px`.
- **Impact Réel :** Sur grand écran d'ordinateur (notamment sur l'interface Super-Admin avec ses tableaux à 5 colonnes et graphiques), l'application est étriquée dans une colonne de smartphone et présente un cadre blanc contrastant en mode sombre.
- **Remède Recommandé :** Supprimer la couleur statique `#F8FAFC` et adapter la largeur maximale du conteneur `#root` pour le bureau (ex: `max-width: 1200px` lorsque le portail admin est ouvert).

---

### S14. [MOYENNE] Absence de deep linking et historique navigateur sur le Web
- **Fichier :** [`App.tsx` L65](../App.tsx#L65)
- **Cause Racine :** `<NavigationContainer>` ne possède pas d'objet `linking`.
- **Impact Réel :** L'URL dans la barre d'adresse reste toujours `https://colocmanager.vercel.app/`. Le bouton "Précédent" du navigateur quitte le site au lieu de revenir à l'écran précédent, et le rechargement de page (`F5`) réinitialise systématiquement l'application sur l'accueil.
- **Remède Recommandé :** Configurer un schéma de linking React Navigation (`/dashboard`, `/shopping`, `/cleaning`, `/profile`, `/admin`).

---

### S15. [MOYENNE] Saisie manuelle de date sur mobile pour les tâches de ménage
- **Fichiers :** [`src/screens/cleaning/AddCleaningTaskScreen.tsx`](../src/screens/cleaning/AddCleaningTaskScreen.tsx), [`src/screens/cleaning/CleaningDetailScreen.tsx`](../src/screens/cleaning/CleaningDetailScreen.tsx)
- **Cause Racine :** Le champ date utilise `<input type="date">` sur le Web, mais bascule sur un simple `TextInput` textuel sur mobile.
- **Remède Recommandé :** Intégrer un sélecteur de date natif ou une boîte de dialogue calendrier conviviale.

---

### S16. [MOYENNE] Arrière-plan non stylisé sur état introuvable (`notFoundContainer`)
- **Fichiers :** [`src/screens/shopping/ProductDetailScreen.tsx` L233](../src/screens/shopping/ProductDetailScreen.tsx#L233)
- **Cause Racine :** Le composant omet la couleur de fond dynamique `tokens.bg` sur son conteneur d'erreur.
- **Remède Recommandé :** Harmoniser avec `CleaningDetailScreen.tsx` : `style={[styles.notFoundContainer, { backgroundColor: tokens.bg }]}`.

---

### S17. [MOYENNE] Triplicata de boutons de création & collision du FAB
- **Fichiers :** [`src/screens/shopping/ShoppingListScreen.tsx`](../src/screens/shopping/ShoppingListScreen.tsx#L290-L301), [`src/screens/cleaning/CleaningListScreen.tsx`](../src/screens/cleaning/CleaningListScreen.tsx#L272-L294)
- **Cause Racine :** Les écrans affichent simultanément un bouton d'ajout dans le bandeau supérieur d'administration, un bouton d'ajout dans l'état vide et un bouton flottant (FAB) en bas à droite. Le FAB ne dispose que de 12px d'écart avec la barre de navigation d'onglets, générant des faux clics.
- **Remède Recommandé :** Épurer les déclencheurs supérieurs et remonter la marge basse du FAB à `104 + insets.bottom`.

---

### S18 & S19. [MOYENNE] Libellé trompeur du bouton retour et notification de renouvellement de code
- **Fichier :** [`src/screens/group/ManageMembersScreen.tsx` L102, L244](../src/screens/group/ManageMembersScreen.tsx)
- **Cause Racine :** Le bouton de retour affiche `← {t('home')}` ("← Accueil") alors qu'il retourne vers le Profil. Lors du renouvellement du code d'invitation, le message affiché est `"Code d'invitation copié !"` alors que le code n'a pas été copié dans le presse-papier.
- **Remède Recommandé :** Utiliser `"← Retour"` et afficher `"Code d'accès renouvelé avec succès !"`.

---

### S20. [MOYENNE] Clés de traduction manquantes en anglais (Mode Erasmus)
- **Fichiers :** [`src/screens/auth/LoginScreen.tsx`](../src/screens/auth/LoginScreen.tsx), [`src/screens/auth/RegisterScreen.tsx`](../src/screens/auth/RegisterScreen.tsx), [`src/constants/translations.ts`](../src/constants/translations.ts)
- **Cause Racine :** Les écrans d'authentification et plusieurs dialogues de confirmation affichent des chaînes françaises codées en dur, cassant l'expérience des étudiants internationaux activant le "Mode Erasmus".
- **Remède Recommandé :** Raccorder l'intégralité des textes à `translations.ts`.

---

### S21. [FAIBLE] Composants orphelins non utilisés
- **Fichiers :** [`src/components/shopping/ProductCard.tsx`](../src/components/shopping/ProductCard.tsx), [`src/components/shopping/RotationOrderList.tsx`](../src/components/shopping/RotationOrderList.tsx), [`src/components/common/EmptyState.tsx`](../src/components/common/EmptyState.tsx)
- **Impact :** Composants développés mais non importés par les écrans, qui dupliquent leur logique JSX en interne.

---

### S22. [FAIBLE] Persistance du cache de colocation lors de la déconnexion
- **Fichier :** [`src/store/useAuthStore.ts` L136-L151](../src/store/useAuthStore.ts#L136-L151)
- **Cause Racine :** `signOut` réinitialise l'utilisateur mais n'invoque pas les méthodes de purge des stores `useGroupStore`, `useShoppingStore` et `useCleaningStore`.
- **Impact :** Risque de fuite d'affichage temporaire des données de la colocation précédente lors d'une reconnexion rapide avec un autre compte.

---

### S23. [FAIBLE] Nom de domaine obsolète dans la fiche d'accès Super-Admin
- **Fichier :** [`src/screens/admin/AdminCreateAccessView.tsx`](../src/screens/admin/AdminCreateAccessView.tsx)
- **Cause Racine :** Le texte copié dans le presse-papier fait référence à l'URL Firebase par défaut au lieu de `https://colocmanager.vercel.app/`.

---

### S24. [FAIBLE] Compteur de membres non décrémenté
- **Fichier :** [`src/services/groupService.ts` L330](../src/services/groupService.ts#L330)
- **Cause Racine :** Lors de la suppression d'un colocataire, `batch.delete` supprime la fiche membre mais omet `update(groupRef, { memberCount: increment(-1) })`.

---

## 3. Matrice de Remédiation & Plan d'Action Recommandé

```mermaid
flowchart TD
    A["Phase 1 : Sécurité & Données Critiques\n(S1, S2, S3, S6, S7)"] --> B["Phase 2 : Stabilisation des Rotations\n(S4, S5, S22, S24)"]
    B --> C["Phase 3 : Ergonomie & Navigation\n(S8, S9, S10, S11, S12)"]
    C --> D["Phase 4 : Finitions UI, Web Desktop & i18n\n(S13, S14, S15, S16, S17, S18, S19, S20, S23)"]
```

1. **Phase 1 (Priorité Absolue) :**
   - Corriger la session Super-Admin dans `adminService.createUserDirect` via une instance `AdminSecondary`.
   - Corriger la règle Firestore `addProduct` (`request.resource`).
   - Verrouiller en écriture `system_broadcasts` et `admin_audit_logs`.
   - Autoriser la mise à jour de sa propre fiche membre dans `firestore.rules` (Règle 43) et synchroniser les noms réels dès la création/rejoint de groupe.
2. **Phase 2 (Fiabilité Métier) :**
   - Raccorder `getNextTurnIndex` et `removeFromRotation` de `src/utils/rotation.ts` dans les services.
   - Purger les stores Zustand au `signOut`.
   - Décrémenter `memberCount` dans `removeMember`.
3. **Phase 3 (Expérience Utilisateur) :**
   - Ajouter le bouton de déconnexion et d'accès Super-Admin sur `JoinCreateGroupScreen`.
   - Protéger l'abandon de colocation par l'admin dans `ProfileScreen`.
   - Raccorder le thème sombre React Native Paper (`MD3DarkTheme`).
   - Retarder `NotificationStartupModal` après l'authentification et l'adhésion à une colocation.
4. **Phase 4 (Confort & Internationalisation) :**
   - Ajuster `public/index.html` pour étendre la largeur d'écran sur desktop.
   - Nettoyer les doublons de boutons d'action et remonter le FAB au-dessus de la barre de navigation.
   - Compléter les traductions Erasmus et corriger les messages d'invitation.
