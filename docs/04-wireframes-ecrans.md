# 🎨 ColocManager — Wireframes & Description des Écrans

## Navigation Générale

```mermaid
flowchart TD
    Splash["Splash Screen"] --> AuthCheck{"Authentifié ?"}
    AuthCheck -->|Non| Login["Écran Login"]
    AuthCheck -->|Oui| GroupCheck{"Membre d'un groupe ?"}
    Login --> Register["Écran Inscription"]
    Login --> ForgotPW["Mot de passe oublié"]
    Register --> GroupCheck
    GroupCheck -->|Non| JoinCreate["Créer / Rejoindre groupe"]
    GroupCheck -->|Oui| Home["Écran d'Accueil"]
    Home --> TabAchats["Onglet Achats"]
    Home --> TabNettoyage["Onglet Nettoyage"]
    Home --> TabProfil["Onglet Profil"]
    JoinCreate --> Home
```

---

## Écran 1 : Splash Screen
| Élément | Description |
|---|---|
| Logo | Logo ColocManager centré |
| Animation | Chargement pendant vérification auth |
| Durée | 1-2 secondes max |

---

## Écran 2 : Login / Connexion

```
┌─────────────────────────────┐
│                             │
│     🏠 ColocManager         │
│                             │
│  ┌───────────────────────┐  │
│  │ 📧 Email              │  │
│  └───────────────────────┘  │
│  ┌───────────────────────┐  │
│  │ 🔒 Mot de passe       │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │    SE CONNECTER ▶     │  │
│  └───────────────────────┘  │
│                             │
│  ── ou ──                   │
│                             │
│  ┌───────────────────────┐  │
│  │  G  Continuer Google  │  │
│  └───────────────────────┘  │
│                             │
│  Mot de passe oublié ?      │
│  Pas de compte ? S'inscrire │
│                             │
└─────────────────────────────┘
```

---

## Écran 3 : Inscription

```
┌─────────────────────────────┐
│  ← Retour                  │
│                             │
│     Créer un compte         │
│                             │
│  ┌───────────────────────┐  │
│  │ 👤 Nom complet         │  │
│  └───────────────────────┘  │
│  ┌───────────────────────┐  │
│  │ 📧 Email              │  │
│  └───────────────────────┘  │
│  ┌───────────────────────┐  │
│  │ 🔒 Mot de passe       │  │
│  └───────────────────────┘  │
│  ┌───────────────────────┐  │
│  │ 🔒 Confirmer MDP      │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │     S'INSCRIRE ▶      │  │
│  └───────────────────────┘  │
│                             │
└─────────────────────────────┘
```

---

## Écran 4 : Créer ou Rejoindre un Groupe

```
┌─────────────────────────────┐
│                             │
│  Bienvenue, [Prénom] ! 👋   │
│                             │
│  Comment veux-tu commencer? │
│                             │
│  ┌───────────────────────┐  │
│  │  🏠 CRÉER UN GROUPE   │  │
│  │  Tu seras admin        │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │  🔗 REJOINDRE         │  │
│  │  J'ai un code          │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ Code : ____________   │  │
│  │      REJOINDRE ▶      │  │
│  └───────────────────────┘  │
│                             │
└─────────────────────────────┘
```

---

## Écran 5 : Accueil (Home) — Dashboard

```
┌─────────────────────────────┐
│  🏠 Appart' des Rois    ⚙  │
│  4 colocataires             │
├─────────────────────────────┤
│                             │
│  📊 Résumé                  │
│  ┌───────────────────────┐  │
│  │ 🛒 3 achats à faire   │  │
│  │ 🧹 2 nettoyages       │  │
│  │    cette semaine       │  │
│  └───────────────────────┘  │
│                             │
│  ⚡ Tes tâches              │
│  ┌───────────────────────┐  │
│  │ 🧻 Papier toilette    │  │
│  │    C'est ton tour !    │  │
│  │         [ACHETÉ ✓]    │  │
│  ├───────────────────────┤  │
│  │ 🧹 Cuisine            │  │
│  │    Avant le 20/10      │  │
│  │         [FAIT ✓]      │  │
│  └───────────────────────┘  │
│                             │
├─────────────────────────────┤
│  🛒 Achats  🧹 Nettoyage 👤│
└─────────────────────────────┘
```

---

## Écran 6 : Onglet Achats 🛒

```
┌─────────────────────────────┐
│  🛒 Achats           [+ ]  │
│                    (admin)  │
├─────────────────────────────┤
│                             │
│  ┌───────────────────────┐  │
│  │ 🧻 Papier toilette    │  │
│  │ Tour : Marie 👈       │  │
│  │ Dernier : Lucas (5/10)│  │
│  │              [ACHETÉ] │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ 🧽 Liquide vaisselle  │  │
│  │ Tour : Toi ! 🔔       │  │
│  │ Dernier : Marie (1/10)│  │
│  │              [ACHETÉ] │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ 🧴 Tablettes lave-v.  │  │
│  │ Tour : Lucas           │  │
│  │ Dernier : Toi (28/9)  │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ 🧻 Essuie-tout        │  │
│  │ Tour : Alex            │  │
│  │ Dernier : Marie (25/9)│  │
│  └───────────────────────┘  │
│                             │
├─────────────────────────────┤
│  🛒 Achats  🧹 Nettoyage 👤│
└─────────────────────────────┘
```

> [!IMPORTANT]
> Le bouton **[ACHETÉ]** n'apparaît que pour le colocataire dont c'est le tour. Les autres voient uniquement les informations sans pouvoir interagir. Le bouton **[+]** n'est visible que pour l'administrateur.

---

## Écran 7 : Détail Produit (tap sur un produit)

```
┌─────────────────────────────┐
│  ← Retour                  │
│                             │
│  🧻 Papier toilette        │
│                             │
│  Ordre de rotation :        │
│  1. Marie 👈 (tour actuel)  │
│  2. Toi                     │
│  3. Lucas                   │
│  4. Alex                    │
│   [Modifier l'ordre]       │
│          (admin)            │
│                             │
│  📜 Historique              │
│  ┌───────────────────────┐  │
│  │ 05/10 - Lucas ✓       │  │
│  │ 21/09 - Alex ✓        │  │
│  │ 08/09 - Marie ✓       │  │
│  │ 25/08 - Toi ✓         │  │
│  └───────────────────────┘  │
│                             │
│  [🗑 Supprimer] (admin)    │
│                             │
└─────────────────────────────┘
```

---

## Écran 8 : Onglet Nettoyage 🧹

```
┌─────────────────────────────┐
│  🧹 Nettoyage        [+ ]  │
│                    (admin)  │
├─────────────────────────────┤
│                             │
│  ┌───────────────────────┐  │
│  │ 🚿 Salle de bain      │  │
│  │ Responsable : Toi ! 🔔│  │
│  │ Échéance : 18/10       │  │
│  │ Fréquence : Hebdo      │  │
│  │              [FAIT ✓] │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ 🍳 Cuisine             │  │
│  │ Responsable : Lucas    │  │
│  │ Échéance : 20/10       │  │
│  │ Fréquence : Hebdo      │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ 🛋 Salon / Pièces     │  │
│  │ Responsable : Alex     │  │
│  │ Échéance : 25/10       │  │
│  │ Fréquence : Bi-hebdo   │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ 🗑 Poubelles           │  │
│  │ Responsable : Marie    │  │
│  │ Échéance : 16/10       │  │
│  │ Fréquence : Hebdo      │  │
│  └───────────────────────┘  │
│                             │
├─────────────────────────────┤
│  🛒 Achats  🧹 Nettoyage 👤│
└─────────────────────────────┘
```

---

## Écran 9 : Admin — Ajouter un Produit

```
┌─────────────────────────────┐
│  ← Retour                  │
│                             │
│  ➕ Nouveau Produit         │
│                             │
│  ┌───────────────────────┐  │
│  │ Nom du produit         │  │
│  │ ex: Papier toilette    │  │
│  └───────────────────────┘  │
│                             │
│  Icône :                    │
│  🧻 🧽 🧴 🧹 🧼 🪣         │
│                             │
│  Ordre de rotation :        │
│  ┌───────────────────────┐  │
│  │ ≡ 1. Marie            │  │
│  │ ≡ 2. Toi              │  │
│  │ ≡ 3. Lucas            │  │
│  │ ≡ 4. Alex             │  │
│  │  (glisser pour trier) │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │     AJOUTER ▶         │  │
│  └───────────────────────┘  │
│                             │
└─────────────────────────────┘
```

---

## Écran 10 : Admin — Ajouter une Tâche de Nettoyage

```
┌─────────────────────────────┐
│  ← Retour                  │
│                             │
│  ➕ Nouvelle Tâche          │
│                             │
│  ┌───────────────────────┐  │
│  │ Nom de la tâche        │  │
│  │ ex: Nettoyer cuisine   │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ Zone de la maison      │  │
│  │ ex: Cuisine            │  │
│  └───────────────────────┘  │
│                             │
│  Fréquence :                │
│  ○ Hebdomadaire             │
│  ● Bi-hebdomadaire          │
│  ○ Mensuelle                │
│                             │
│  Ordre de rotation :        │
│  ┌───────────────────────┐  │
│  │ ≡ 1. Lucas            │  │
│  │ ≡ 2. Marie            │  │
│  │ ≡ 3. Alex             │  │
│  │ ≡ 4. Toi              │  │
│  │  (glisser pour trier) │  │
│  └───────────────────────┘  │
│                             │
│  Première échéance :        │
│  ┌───────────────────────┐  │
│  │ 📅  20/10/2026        │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │     AJOUTER ▶         │  │
│  └───────────────────────┘  │
│                             │
└─────────────────────────────┘
```

---

## Écran 11 : Admin — Gestion des Membres

```
┌─────────────────────────────┐
│  ← Retour                  │
│                             │
│  👥 Membres du groupe       │
│                             │
│  ┌───────────────────────┐  │
│  │ 👑 Toi (Admin)        │  │
│  ├───────────────────────┤  │
│  │ 👤 Marie      [🗑]    │  │
│  ├───────────────────────┤  │
│  │ 👤 Lucas      [🗑]    │  │
│  ├───────────────────────┤  │
│  │ 👤 Alex       [🗑]    │  │
│  └───────────────────────┘  │
│                             │
│  ┌───────────────────────┐  │
│  │ 🔗 Code d'invitation  │  │
│  │    ABC-XYZ-123         │  │
│  │    [📋 Copier]        │  │
│  │    [🔄 Régénérer]     │  │
│  └───────────────────────┘  │
│                             │
└─────────────────────────────┘
```

---

## Écran 12 : Profil & Paramètres

```
┌─────────────────────────────┐
│  👤 Mon Profil              │
├─────────────────────────────┤
│                             │
│        [Photo]              │
│     Prénom Nom              │
│     email@mail.com          │
│                             │
│  ┌───────────────────────┐  │
│  │ ✏️ Modifier profil    │  │
│  ├───────────────────────┤  │
│  │ 🔔 Notifications      │  │
│  │    Activées ✓          │  │
│  ├───────────────────────┤  │
│  │ 👥 Gestion membres    │  │
│  │    (admin seulement)  │  │
│  ├───────────────────────┤  │
│  │ 📜 Historique complet │  │
│  ├───────────────────────┤  │
│  │ 🚪 Quitter le groupe  │  │
│  ├───────────────────────┤  │
│  │ 🔴 Déconnexion        │  │
│  └───────────────────────┘  │
│                             │
├─────────────────────────────┤
│  🛒 Achats  🧹 Nettoyage 👤│
└─────────────────────────────┘
```
