# 📐 ColocManager — Diagrammes UML

## 1. Diagramme de Cas d'Utilisation (Use Case)

```mermaid
flowchart LR
    subgraph Acteurs
        Admin["👑 Administrateur"]
        User["👤 Utilisateur Standard"]
    end

    subgraph Auth["🔐 Authentification"]
        UC01["S'inscrire"]
        UC02["Se connecter"]
        UC03["Réinitialiser MDP"]
        UC04["Se déconnecter"]
    end

    subgraph Groupe["🏠 Gestion du Groupe"]
        UC05["Créer un groupe"]
        UC06["Générer code invitation"]
        UC07["Rejoindre un groupe"]
        UC08["Retirer un membre"]
        UC09["Transférer rôle admin"]
    end

    subgraph Achats["🛒 Module Achats"]
        UC10["Ajouter un produit"]
        UC11["Retirer un produit"]
        UC12["Modifier ordre rotation"]
        UC13["Voir les tours d'achat"]
        UC14["Marquer achat terminé"]
    end

    subgraph Nettoyage["🧹 Module Nettoyage"]
        UC15["Ajouter tâche nettoyage"]
        UC16["Retirer tâche nettoyage"]
        UC17["Modifier fréquence"]
        UC18["Voir les tours nettoyage"]
        UC19["Marquer nettoyage terminé"]
    end

    subgraph Notif["🔔 Notifications"]
        UC20["Recevoir notif achat"]
        UC21["Recevoir notif nettoyage"]
        UC22["Recevoir rappel"]
    end

    %% Admin - auth
    Admin --> UC01
    Admin --> UC02
    Admin --> UC03
    Admin --> UC04

    %% Admin - groupe
    Admin --> UC05
    Admin --> UC06
    Admin --> UC08
    Admin --> UC09

    %% Admin - achats
    Admin --> UC10
    Admin --> UC11
    Admin --> UC12
    Admin --> UC13
    Admin --> UC14

    %% Admin - nettoyage
    Admin --> UC15
    Admin --> UC16
    Admin --> UC17
    Admin --> UC18
    Admin --> UC19

    %% Admin - notif
    Admin --> UC20
    Admin --> UC21
    Admin --> UC22

    %% User - auth
    User --> UC01
    User --> UC02
    User --> UC03
    User --> UC04

    %% User - groupe
    User --> UC07

    %% User - achats (consultation seulement)
    User --> UC13
    User --> UC14

    %% User - nettoyage (consultation seulement)
    User --> UC18
    User --> UC19

    %% User - notif
    User --> UC20
    User --> UC21
    User --> UC22
```

---

## 2. Diagramme de Classes

```mermaid
classDiagram
    class User {
        +String uid
        +String email
        +String displayName
        +String photoURL
        +String fcmToken
        +DateTime createdAt
        +login()
        +logout()
        +updateProfile()
    }

    class Group {
        +String groupId
        +String name
        +String inviteCode
        +String adminUid
        +DateTime createdAt
        +generateInviteCode()
        +addMember()
        +removeMember()
        +transferAdmin()
    }

    class GroupMember {
        +String memberId
        +String groupId
        +String userId
        +String role
        +int orderIndex
        +DateTime joinedAt
    }

    class Product {
        +String productId
        +String groupId
        +String name
        +String icon
        +int currentTurnIndex
        +String[] rotationOrder
        +boolean isActive
        +DateTime createdAt
        +addToRotation()
        +removeFromRotation()
        +changeOrder()
        +getCurrentBuyer()
    }

    class PurchaseRecord {
        +String recordId
        +String productId
        +String buyerUid
        +DateTime purchasedAt
        +String notes
    }

    class CleaningTask {
        +String taskId
        +String groupId
        +String name
        +String area
        +String frequency
        +int currentTurnIndex
        +String[] rotationOrder
        +DateTime nextDueDate
        +boolean isActive
        +DateTime createdAt
        +addTask()
        +removeTask()
        +changeFrequency()
        +getCurrentCleaner()
        +calculateNextDueDate()
    }

    class CleaningRecord {
        +String recordId
        +String taskId
        +String cleanerUid
        +DateTime completedAt
        +String notes
    }

    class Notification {
        +String notifId
        +String recipientUid
        +String type
        +String title
        +String body
        +String referenceId
        +boolean isRead
        +DateTime createdAt
        +send()
        +markAsRead()
    }

    User "1" -- "*" GroupMember : est
    Group "1" -- "*" GroupMember : contient
    Group "1" -- "*" Product : possède
    Group "1" -- "*" CleaningTask : possède
    Product "1" -- "*" PurchaseRecord : génère
    CleaningTask "1" -- "*" CleaningRecord : génère
    User "1" -- "*" PurchaseRecord : effectue
    User "1" -- "*" CleaningRecord : effectue
    User "1" -- "*" Notification : reçoit
```

---

## 3. Diagramme Entité-Relation (Modèle de Données Firestore)

```mermaid
erDiagram
    USERS {
        string uid PK
        string email
        string displayName
        string photoURL
        string fcmToken
        timestamp createdAt
    }

    GROUPS {
        string groupId PK
        string name
        string inviteCode UK
        string adminUid FK
        timestamp createdAt
    }

    GROUP_MEMBERS {
        string memberId PK
        string groupId FK
        string userId FK
        string role "admin | member"
        int orderIndex
        timestamp joinedAt
    }

    PRODUCTS {
        string productId PK
        string groupId FK
        string name
        string icon
        int currentTurnIndex
        array rotationOrder "userId[]"
        boolean isActive
        timestamp createdAt
    }

    PURCHASE_RECORDS {
        string recordId PK
        string productId FK
        string buyerUid FK
        timestamp purchasedAt
        string notes
    }

    CLEANING_TASKS {
        string taskId PK
        string groupId FK
        string name
        string area
        string frequency "weekly | biweekly | monthly"
        int currentTurnIndex
        array rotationOrder "userId[]"
        timestamp nextDueDate
        boolean isActive
        timestamp createdAt
    }

    CLEANING_RECORDS {
        string recordId PK
        string taskId FK
        string cleanerUid FK
        timestamp completedAt
        string notes
    }

    NOTIFICATIONS {
        string notifId PK
        string recipientUid FK
        string type "purchase_turn | cleaning_turn | reminder"
        string title
        string body
        string referenceId
        boolean isRead
        timestamp createdAt
    }

    USERS ||--o{ GROUP_MEMBERS : "est membre"
    GROUPS ||--o{ GROUP_MEMBERS : "contient"
    GROUPS ||--o{ PRODUCTS : "liste"
    GROUPS ||--o{ CLEANING_TASKS : "liste"
    PRODUCTS ||--o{ PURCHASE_RECORDS : "historique"
    CLEANING_TASKS ||--o{ CLEANING_RECORDS : "historique"
    USERS ||--o{ PURCHASE_RECORDS : "achète"
    USERS ||--o{ CLEANING_RECORDS : "nettoie"
    USERS ||--o{ NOTIFICATIONS : "reçoit"
```

---

## 4. Diagrammes de Séquence

### 4.1 Marquer un Achat comme Terminé

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant App as App Mobile
    participant FS as Firestore
    participant CF as Cloud Functions
    participant FCM as Firebase Messaging

    U->>App: Tap "Achat terminé" sur Papier WC
    App->>FS: updateDoc(products/pid, currentTurnIndex++)
    App->>FS: addDoc(purchaseRecords, {buyerUid, date})
    FS-->>CF: Trigger onUpdate(products/{pid})
    CF->>CF: Calculer prochain acheteur
    CF->>FS: Lire fcmToken du prochain acheteur
    CF->>FCM: Envoyer notification push
    FCM-->>U: "C'est ton tour d'acheter : Papier WC"
    CF->>FS: addDoc(notifications, {recipientUid, ...})
    FS-->>App: Mise à jour temps réel
    App-->>U: Liste mise à jour avec nouveau responsable
```

### 4.2 Admin Ajoute un Produit

```mermaid
sequenceDiagram
    actor A as Administrateur
    participant App as App Mobile
    participant FS as Firestore
    participant CF as Cloud Functions
    participant FCM as Firebase Messaging

    A->>App: Tap "Ajouter produit"
    A->>App: Saisir nom : "Liquide vaisselle"
    A->>App: Définir ordre de rotation
    App->>App: Vérifier rôle admin
    App->>FS: addDoc(products, {name, rotationOrder, currentTurnIndex: 0})
    FS-->>CF: Trigger onCreate(products/{pid})
    CF->>CF: Identifier premier acheteur
    CF->>FCM: Notifier le premier acheteur
    FCM-->>A: Confirmation : produit ajouté
    FS-->>App: Mise à jour liste en temps réel
    App-->>A: Produit visible dans la liste
```

### 4.3 Marquer un Nettoyage comme Terminé

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant App as App Mobile
    participant FS as Firestore
    participant CF as Cloud Functions
    participant FCM as Firebase Messaging

    U->>App: Tap "Nettoyage terminé" sur Salle de bain
    App->>FS: addDoc(cleaningRecords, {cleanerUid, date})
    App->>FS: updateDoc(cleaningTasks/tid, {currentTurnIndex++})
    FS-->>CF: Trigger onUpdate(cleaningTasks/{tid})
    CF->>CF: Calculer prochaine échéance selon fréquence
    CF->>FS: updateDoc(cleaningTasks/tid, {nextDueDate})
    CF->>CF: Identifier prochain responsable
    CF->>FS: Lire fcmToken du prochain responsable
    CF->>FCM: Envoyer notification programmée
    FCM-->>U: "Prochain nettoyage salle de bain : [date]"
    FS-->>App: Mise à jour temps réel
    App-->>U: Liste mise à jour
```

---

## 5. Diagramme d'Architecture Technique

```mermaid
flowchart TB
    subgraph Client["📱 Application Mobile"]
        RN["React Native (Expo)"]
        Nav["React Navigation"]
        State["Zustand Store"]
        UI["React Native Paper"]
    end

    subgraph Firebase["☁️ Firebase Backend"]
        Auth["🔐 Firebase Auth"]
        Firestore["🗄️ Cloud Firestore"]
        Functions["⚡ Cloud Functions"]
        FCM["🔔 FCM"]
    end

    RN --> Nav
    RN --> State
    RN --> UI
    State --> Auth
    State --> Firestore
    Functions --> Firestore
    Functions --> FCM
    FCM --> RN
    Auth --> Firestore

    style Client fill:#E3F2FD,stroke:#1565C0
    style Firebase fill:#FFF3E0,stroke:#E65100
```

> [!NOTE]
> Les **Cloud Functions** servent de couche logique côté serveur. Elles se déclenchent automatiquement lors de modifications dans Firestore (triggers `onCreate`, `onUpdate`) pour gérer la rotation, les notifications et le calcul des échéances. Cela garantit que la logique métier critique n'est pas uniquement côté client.
