# 📋 ColocManager — Analyse des Exigences

## 1. Exigences Fonctionnelles

### EF-01 : Authentification & Gestion de Compte

| ID | Exigence | Priorité |
|---|---|---|
| EF-01.1 | L'utilisateur peut créer un compte avec email et mot de passe | 🔴 Haute |
| EF-01.2 | L'utilisateur peut se connecter via Google Sign-In | 🟡 Moyenne |
| EF-01.3 | L'utilisateur peut réinitialiser son mot de passe | 🔴 Haute |
| EF-01.4 | L'utilisateur peut modifier son profil (nom, photo) | 🟢 Basse |
| EF-01.5 | L'utilisateur peut se déconnecter | 🔴 Haute |

### EF-02 : Gestion du Groupe de Colocation

| ID | Exigence | Priorité |
|---|---|---|
| EF-02.1 | L'administrateur peut créer un groupe de colocation | 🔴 Haute |
| EF-02.2 | L'administrateur peut générer un code d'invitation | 🔴 Haute |
| EF-02.3 | Un utilisateur peut rejoindre un groupe via code d'invitation | 🔴 Haute |
| EF-02.4 | L'administrateur peut retirer un membre du groupe | 🔴 Haute |
| EF-02.5 | L'administrateur peut transférer le rôle d'admin | 🟡 Moyenne |

### EF-03 : Module Achats (Rotation des Produits)

| ID | Exigence | Priorité |
|---|---|---|
| EF-03.1 | L'admin peut ajouter un produit à la liste de rotation | 🔴 Haute |
| EF-03.2 | L'admin peut retirer un produit de la liste | 🔴 Haute |
| EF-03.3 | L'admin peut définir/modifier l'ordre de rotation des acheteurs | 🔴 Haute |
| EF-03.4 | Chaque produit affiche le colocataire dont c'est le tour d'acheter | 🔴 Haute |
| EF-03.5 | L'utilisateur peut marquer un achat comme « terminé » | 🔴 Haute |
| EF-03.6 | Quand un achat est marqué terminé, le tour passe automatiquement au suivant | 🔴 Haute |
| EF-03.7 | L'utilisateur reçoit une notification quand c'est son tour | 🔴 Haute |
| EF-03.8 | L'historique des achats est consultable | 🟡 Moyenne |

### EF-04 : Module Nettoyage (Rotation des Tâches Ménagères)

| ID | Exigence | Priorité |
|---|---|---|
| EF-04.1 | L'admin peut ajouter une tâche de nettoyage récurrente (ex : « Nettoyer salle de bain ») | 🔴 Haute |
| EF-04.2 | L'admin peut retirer une tâche de nettoyage | 🔴 Haute |
| EF-04.3 | L'admin peut définir la fréquence de répétition (hebdomadaire, bi-hebdomadaire, mensuelle) | 🔴 Haute |
| EF-04.4 | Chaque tâche affiche le colocataire responsable pour la période en cours | 🔴 Haute |
| EF-04.5 | L'utilisateur peut marquer une tâche de nettoyage comme terminée | 🔴 Haute |
| EF-04.6 | Quand une tâche est terminée, le tour passe à la personne suivante pour la prochaine date | 🔴 Haute |
| EF-04.7 | L'utilisateur reçoit une notification quand c'est son tour de nettoyer | 🔴 Haute |
| EF-04.8 | L'admin peut modifier l'ordre de rotation pour le nettoyage | 🟡 Moyenne |

### EF-05 : Notifications

| ID | Exigence | Priorité |
|---|---|---|
| EF-05.1 | Notification push quand c'est le tour de l'utilisateur d'acheter un produit | 🔴 Haute |
| EF-05.2 | Notification push quand c'est le tour de l'utilisateur de nettoyer | 🔴 Haute |
| EF-05.3 | Rappel si une tâche/achat n'a pas été marqué comme fait après X jours | 🟡 Moyenne |
| EF-05.4 | Notification quand un membre rejoint ou quitte le groupe | 🟢 Basse |

---

## 2. Exigences Non-Fonctionnelles

| ID | Catégorie | Exigence | Critère |
|---|---|---|---|
| ENF-01 | **Performance** | Temps de chargement < 2 secondes | Mesuré sur réseau 4G |
| ENF-02 | **Disponibilité** | Uptime ≥ 99.5% | Sur base Firebase |
| ENF-03 | **Sécurité** | Données chiffrées en transit (HTTPS/TLS) | Certificat SSL |
| ENF-04 | **Sécurité** | Tokens d'authentification sécurisés | Firebase Auth JWT |
| ENF-05 | **Compatibilité** | iOS 15+ et Android 10+ | Test sur appareils cibles |
| ENF-06 | **UX** | Interface intuitive, max 3 taps pour action principale | Test utilisabilité |
| ENF-07 | **Scalabilité** | Support jusqu'à 20 membres par colocation | Test de charge |
| ENF-08 | **Maintenabilité** | Couverture de tests ≥ 70% | Jest + coverage |

---

## 3. Règles Métier

### RM-01 : Logique de Rotation des Achats
```
POUR chaque produit dans la liste de rotation :
  1. Le produit a un ORDRE DE ROTATION = liste ordonnée de colocataires
  2. Un INDEX COURANT pointe vers le colocataire dont c'est le tour
  3. Quand le colocataire marque l'achat comme "terminé" :
     a. L'achat est enregistré dans l'HISTORIQUE avec date et acheteur
     b. L'INDEX COURANT avance de 1 (modulo nombre de colocataires)
     c. Le colocataire SUIVANT reçoit une NOTIFICATION
  4. Si un colocataire est RETIRÉ du groupe :
     a. Il est retiré de tous les ordres de rotation
     b. Si c'était son tour, le tour passe au suivant
```

### RM-02 : Logique de Rotation du Nettoyage
```
POUR chaque tâche de nettoyage :
  1. La tâche a une FRÉQUENCE (hebdomadaire, bi-hebdomadaire, mensuelle)
  2. La tâche a un ORDRE DE ROTATION = liste ordonnée de colocataires
  3. Un INDEX COURANT pointe vers le responsable actuel
  4. Quand le colocataire marque la tâche comme "terminée" :
     a. La tâche est enregistrée dans l'HISTORIQUE
     b. L'INDEX COURANT avance de 1
     c. La PROCHAINE ÉCHÉANCE est calculée selon la fréquence
     d. Le colocataire SUIVANT reçoit une NOTIFICATION à l'approche de l'échéance
  5. Si l'échéance est dépassée sans complétion :
     a. Un RAPPEL est envoyé au responsable
```

### RM-03 : Gestion des Rôles
```
ADMINISTRATEUR :
  - Le créateur du groupe est automatiquement administrateur
  - Il peut y avoir UN SEUL administrateur par groupe
  - L'admin peut transférer son rôle à un autre membre
  - Si l'admin quitte le groupe, le membre le plus ancien devient admin

UTILISATEUR STANDARD :
  - Peut UNIQUEMENT consulter et marquer comme terminé
  - Ne peut PAS modifier les listes, ordres ou membres
```

---

## 4. User Stories

### 👑 Administrateur

| ID | User Story | Critères d'Acceptation |
|---|---|---|
| US-A01 | En tant qu'admin, je veux **créer un groupe** pour ma colocation | Le groupe est créé avec un nom et un code d'invitation unique |
| US-A02 | En tant qu'admin, je veux **inviter des colocataires** via un code | Le code peut être partagé et utilisé pour rejoindre le groupe |
| US-A03 | En tant qu'admin, je veux **retirer un membre** du groupe | Le membre est supprimé de toutes les rotations, ses tours sont redistribués |
| US-A04 | En tant qu'admin, je veux **ajouter un produit** à la rotation d'achats | Le produit apparaît dans la liste avec le premier acheteur assigné |
| US-A05 | En tant qu'admin, je veux **supprimer un produit** de la rotation | Le produit disparaît de la liste active (historique conservé) |
| US-A06 | En tant qu'admin, je veux **modifier l'ordre de rotation** d'un produit | L'ordre est mis à jour et l'acheteur courant peut changer |
| US-A07 | En tant qu'admin, je veux **ajouter une tâche de nettoyage** récurrente | La tâche apparaît dans l'onglet Nettoyage avec fréquence et responsable |
| US-A08 | En tant qu'admin, je veux **supprimer une tâche de nettoyage** | La tâche disparaît de la liste active |
| US-A09 | En tant qu'admin, je veux **modifier la fréquence** d'une tâche de nettoyage | La prochaine échéance est recalculée |

### 👤 Utilisateur Standard

| ID | User Story | Critères d'Acceptation |
|---|---|---|
| US-U01 | En tant qu'utilisateur, je veux **m'inscrire et me connecter** | Compte créé, accès à l'app |
| US-U02 | En tant qu'utilisateur, je veux **rejoindre une colocation** via un code | Je suis ajouté au groupe et visible par les autres |
| US-U03 | En tant qu'utilisateur, je veux **voir qui doit acheter quoi** | Liste claire avec nom + produit pour chaque rotation |
| US-U04 | En tant qu'utilisateur, je veux **être notifié quand c'est mon tour** d'acheter | Notification push reçue immédiatement après le tour précédent |
| US-U05 | En tant qu'utilisateur, je veux **marquer un achat comme fait** | Le tour passe au suivant, l'historique est mis à jour |
| US-U06 | En tant qu'utilisateur, je veux **voir qui doit nettoyer quoi** | Liste claire avec nom + tâche + prochaine échéance |
| US-U07 | En tant qu'utilisateur, je veux **être notifié quand c'est mon tour** de nettoyer | Notification push reçue avant l'échéance |
| US-U08 | En tant qu'utilisateur, je veux **marquer un nettoyage comme fait** | Le tour passe au suivant, prochaine échéance calculée |
| US-U09 | En tant qu'utilisateur, je veux **consulter l'historique** | Liste des actions passées avec dates et auteurs |
