---
title: "FRANCK SCHOOL — Stratégie du back-end"
subtitle: "Organisation, règles de travail et ordre des lots — Version 1.2"
couverture: "Stratégie du back-end"
date: "7 décembre 2026"
pied: "FRANCK SCHOOL — Stratégie du back-end V1.2"
sources_mermaid: "non"
---

# 0. Fiche du document

| Élément | Description |
|---|---|
| Version | 1.2 — connexion et branchement des écrans en dernier (07/12/2026) · 1.1 — rôles et droits écrits dans le projet (07/12/2026) · 1.0 — proposition initiale (07/12/2026) |
| Statut | **Lot 0 fait** (décision 063) ; connexion déplacée en dernier, lot 9 (décision 064) |
| Base de travail | Audit de la base de données v1.10 (`docs/base-de-donnees/audit-bd-v1.md`), journal des décisions (001 à 062), liste `docs/backend/a-faire-backend.md` (B1 à B43) |
| Existant | Dossier `backend/` : Laravel 13 installé le 22/11/2026 (commit `2b1ab5c`), Sanctum, langue française, MySQL ; aucune table métier |

**En une phrase.** Le back-end est une **API Laravel** qui sert l'application React déjà faite ; il est construit **lot par lot**, chaque lot remplaçant les données de démonstration d'une partie des écrans par de vraies données, avec des tests qui prouvent qu'**une école ne voit jamais les données d'une autre**.

# 1. Les choix techniques

| Sujet | Choix proposé | Pourquoi |
|---|---|---|
| Langage et framework | **PHP 8.3, Laravel 13** (déjà installé) | Choix fait au démarrage du projet ; très répandu, facile à héberger au Cameroun |
| Base de données | **MySQL 8**, InnoDB, `utf8mb4` | Base cible de l'audit ; clés étrangères composites et colonnes générées utilisées par l'audit |
| Rôle du back-end | **API seulement** (JSON). Les écrans restent dans React | Les interfaces sont terminées ; Laravel ne produit que les données, les PDF et les envois |
| Connexion | **Laravel Sanctum, mode « application web » par cookie de session** | Plus sûr qu'un jeton stocké dans le navigateur ; gère la déconnexion, le blocage après essais ratés, les appareils connectés (décision 054) |
| Une base pour toutes les écoles | **Oui**, chaque table métier porte `etablissement_id` | Décidé dans l'audit (§ 3.1) : protection dans MySQL (clés composites) **et** dans Laravel (filtre automatique) |
| Rôles et droits | **Écrits dans le projet**, sur les tables de l'audit (décision 063) | Rôles + permissions personnalisées par secrétaire (audit § 3.2). Le paquet spatie, d'abord prévu, impose ses propres colonnes et empêche la clé composite qui protège les écoles |
| Tâches longues | **File d'attente Laravel** dans la base (table `jobs`) | SMS, e-mails, PDF, sauvegardes partent en arrière-plan ; pas besoin de Redis pour commencer |
| Fichiers | **Disque privé** (hors du dossier public), téléchargement par une route qui vérifie les droits | Audit § 3.7 : photos, justificatifs, reçus, bulletins |
| Clés secrètes | **Uniquement sur le serveur** (fichier `.env` ou table `integrations` chiffrée) | Clés IA, SMS, Mobile Money, e-mail ne passent jamais par le navigateur |
| Tests | **Pest** sur une vraie base **MySQL** | SQLite ne gère pas les clés composites et colonnes générées de l'audit : un test sur SQLite pourrait réussir alors que la vraie base refuse |
| Qualité du code | **Pint** (mise en forme), **Larastan** (vérification des types, à ajouter : point ouvert S6), **GitHub Actions** (tests à chaque envoi) | Les erreurs sont trouvées avant d'arriver en production |
| Dépôt | **Un seul dépôt** : `frontend/` et `backend/` côte à côte | Un changement d'API et l'écran qui l'utilise partent dans le même commit |

# 2. Vue d'ensemble

```mermaid
flowchart LR
  subgraph Navigateur
    R["Application React<br/>(écrans déjà faits)"]
  end
  subgraph Serveur
    A["API Laravel<br/>/api/v1/..."]
    F["File d'attente<br/>(jobs)"]
    D[("MySQL 8<br/>une base, toutes les écoles")]
    P["Disque privé<br/>photos, reçus, bulletins"]
  end
  X["Services extérieurs<br/>SMS, e-mail, MTN MoMo,<br/>Orange Money, DeepSeek"]
  R -- "cookie de session<br/>(Sanctum)" --> A
  A --> D
  A --> P
  A --> F
  F --> X
  F --> D
```

**Le chemin d'une demande.** Chaque appel de l'application passe par les mêmes contrôles, dans cet ordre :

```mermaid
flowchart TD
  Q["Demande de l'écran<br/>ex. : liste des élèves de la 4ème A"] --> C1{"Connecté ?"}
  C1 -- non --> E1["401 : retour à la connexion"]
  C1 -- oui --> C2["École de l'utilisateur fixée<br/>(filtre automatique etablissement_id)"]
  C2 --> C3{"Abonnement actif et fonction<br/>incluse dans la formule ?"}
  C3 -- non --> E2["Accès refusé ou bandeau « à payer »<br/>(décisions 040 et 045)"]
  C3 -- oui --> C4{"Permission accordée ?<br/>(rôle + permissions directes)"}
  C4 -- non --> E3["403 : action refusée"]
  C4 -- oui --> C5["Contrôle des données envoyées"]
  C5 --> C6["Action métier<br/>(transaction MySQL)"]
  C6 --> C7["Journal d'activités<br/>+ notifications en file d'attente"]
  C7 --> OK["Réponse JSON"]
```

# 3. Organisation du code

Le code est rangé **par domaine**, avec les mêmes noms que l'audit. Quand on cherche « comment marche la caisse », tout est dans un seul dossier.

```text
backend/app/
  Domaines/
    Acces/            connexion, utilisateurs, rôles, permissions, appareils
    Etablissement/    écoles, paramètres, années, périodes, classes, matières
    Scolarite/        élèves, tuteurs, inscriptions, changements de classe
    VieScolaire/      emplois du temps, appels, absences, justifications
    Notes/            évaluations, relevés, notes, bulletins, modèle de bulletin
    Caisse/           frais, échéances, paiements, reçus, remboursements, clôtures
    Communication/    notifications, envois SMS et e-mail, modèles d'e-mails
    Plateforme/       formules, abonnements, paiements des écoles, IA,
                      sauvegardes, sécurité, supervision (Super Admin)
  Socle/              filtre par école, journal, réponses d'erreur, outils communs
```

Chaque domaine contient les mêmes rangements :

| Dossier | Rôle | Exemple (Caisse) |
|---|---|---|
| `Modeles/` | Une classe par table | `Transaction`, `Paiement`, `Recu` |
| `Actions/` | **Une action métier = une classe**, testée seule | `EnregistrerPaiement`, `ApprouverRemboursement`, `CloturerCaisse` |
| `Controleurs/` | Reçoit la demande, appelle l'action, renvoie la réponse. **Aucune règle métier ici** | `PaiementControleur` |
| `Requetes/` | Contrôle des données envoyées (champs obligatoires, montants, dates) | `EnregistrerPaiementRequete` |
| `Regles/` | Qui a le droit de faire quoi (*policies*) | `RemboursementRegle` : la secrétaire demande, l'administrateur approuve |
| `Ressources/` | Forme exacte du JSON renvoyé à React | `PaiementRessource` |
| `Evenements/`, `Taches/` | Ce qui se passe après coup, en arrière-plan | `PaiementEnregistre` → reçu PDF + notification au parent |

**Règles d'écriture.**

- Noms des tables, colonnes et routes **en français**, comme l'audit (`/api/v1/eleves`, `etablissement_id`). Seules les colonnes imposées par Laravel restent en anglais (`password`, `remember_token`).
- Le JSON renvoyé utilise **les mêmes noms que les colonnes** (`reste_a_payer`, `date_naissance`).
- Toute action qui touche l'argent ou les notes s'exécute dans **une transaction MySQL** : tout est enregistré, ou rien.
- Les listes sont **toujours paginées** (élèves, transactions, journal).
- Toute action sensible est notée dans `journal_activites` (qui, quoi, quand, adresse IP).

# 4. L'API

| Règle | Exemple |
|---|---|
| Préfixe et version | `/api/v1/...` : une future version 2 ne casse pas l'application déjà installée |
| Lire une liste | `GET /api/v1/eleves?classe_id=12&page=2` |
| Lire un élément | `GET /api/v1/eleves/52` |
| Créer | `POST /api/v1/eleves` |
| Modifier | `PATCH /api/v1/eleves/52` |
| Action métier | `POST /api/v1/releves/8/soumettre`, `POST /api/v1/remboursements/3/approuver` |
| Erreur de saisie | `422` avec, pour chaque champ, un message en français prêt à afficher |
| Pas connecté / pas le droit | `401` / `403` |
| Donnée d'une autre école | `404` (on ne révèle pas qu'elle existe) |

**Le contrat avant le code.** Pour chaque lot, on écrit d'abord la liste des routes avec un exemple de réponse JSON (fichier `docs/backend/api/<lot>.md`). Ce contrat est construit **à partir des écrans React existants** : la réponse contient exactement ce que l'écran affiche. Pas plus, pas moins.

# 5. Brancher l'application React

Aujourd'hui, les écrans lisent des données de démonstration enregistrées dans le navigateur. Le branchement se fait **écran par écran**, sans tout casser :

1. Un client API unique (`frontend/src/api/`) : adresse du serveur, cookie Sanctum, traduction des erreurs `401`, `403`, `422` en messages à l'écran.
2. Au lot 9, après la connexion, les écrans de chaque lot passent des données de démonstration aux vraies données (décision 064).
3. **La démo publiée continue de fonctionner** : une version « démonstration » de l'application garde les données de démonstration, la version normale utilise l'API.
4. À la fin de chaque lot, les données de démonstration de ce lot sont retirées de la version normale ; elles deviennent les **données d'essai** du back-end (*seeders*), pour tester avec les mêmes écoles, élèves et classes qu'aujourd'hui.

# 6. Méthode pour chaque lot

```mermaid
flowchart TD
  A["Étape 1<br/>Contrat d'API<br/>(routes + exemples)"] --> B["Étape 2<br/>Tables<br/>(migrations de l'audit)"]
  B --> C["Étape 3<br/>Tests<br/>écrits d'abord"]
  C --> D["Étape 4<br/>Actions, règles,<br/>routes"]
  D --> E["Étape 5<br/>Branchement<br/>des écrans React"]
  E --> F["Étape 6<br/>Essai complet<br/>dans le navigateur"]
  F --> G["Étape 7<br/>Documents<br/>+ commit"]
```

**Les tests obligatoires de chaque route :**

| Test | Ce qu'il prouve |
|---|---|
| Accès refusé sans connexion | Personne d'anonyme ne lit rien |
| Accès refusé sans la permission | Un enseignant ne peut pas ouvrir la caisse, un parent ne voit que ses enfants |
| **Isolation des écoles** | Un utilisateur de l'école A reçoit `404` sur une donnée de l'école B, et ne peut rien créer qui la relie |
| Cas normal | L'action fait ce que l'écran attend |
| Règles métier | Ex. : paiement en double refusé, remboursement non approuvé refusé, note supérieure au barème refusée |

Un lot est **terminé** quand : tous ses tests passent, les écrans concernés fonctionnent avec de vraies données aux 6 largeurs d'écran, la vérification GitHub est verte, et les documents sont à jour (journal des décisions, liste « à faire », audit si une table change).

# 7. Ordre des lots

```mermaid
flowchart TD
  L0["Lot 0 : Socle<br/>tables d'accès, rôles, isolation"] --> L1["Lot 1 : Structure de l'école"]
  L1 --> L2["Lot 2 : Élèves et inscriptions"]
  L2 --> L3["Lot 3 : Vie scolaire"]
  L2 --> L4["Lot 4 : Notes et bulletins"]
  L2 --> L5["Lot 5 : Caisse"]
  L3 --> L6["Lot 6 : Notifications, SMS, e-mail"]
  L4 --> L6
  L5 --> L6
  L0 --> L7["Lot 7 : Plateforme<br/>(Super Admin)"]
  L6 --> L8["Lot 8 : Paiement en ligne,<br/>IA, sauvegardes, sécurité"]
  L7 --> L8
  L8 --> L9["Lot 9 : Connexion<br/>et branchement des écrans"]
```

| Lot | Contenu | Tables (audit) | Écrans branchés |
|---|---|---|---|
| **0. Socle** *(fait, décision 063)* | Structure du code, vérification GitHub, base MySQL de test ; rôles et permissions ; filtre par école | `etablissements`, `utilisateurs`, `etablissement_utilisateurs`, `roles`, `permissions`, `role_permissions`, `utilisateur_roles`, `utilisateur_permissions`, `sessions`, tables techniques Laravel | Aucun (les écrans sont branchés au lot 9) |
| **1. Structure de l'école** | Paramètres, années et séquences, classes, matières, enseignants, emplois du temps | `parametres_etablissements`, `annees_scolaires`, `periodes_scolaires`, `classes`, `matieres`, `professeurs`, `professeur_matieres`, `emplois_temps` | Paramètres de l'école, Classes, Matières, Enseignants, Emplois du temps |
| **2. Élèves** | Élèves, parents et tuteurs, inscriptions, changements de classe, anciennes années, photos | `tuteurs`, `eleves`, `eleve_tuteurs`, `inscriptions`, `changements_classe` | Élèves, Inscriptions, Parents et tuteurs, Anciennes années, accès des parents |
| **3. Vie scolaire** | Appel en classe, absences et retards, justifications des parents | `appels`, `appel_signalements`, `absences_retards`, `justifications_absences` | Appels des enseignants, Absences et retards, Présences (parent), Appel (enseignant) |
| **4. Notes et bulletins** | Évaluations, relevés (décision 061), historique des notes, modèle de bulletin, bulletins PDF | `evaluations`, `notes`, `historique_notes`, `modeles_bulletin`, `bulletins`, `bulletin_lignes` | Mes notes (enseignant), Notes et validation (direction), Bulletins, Notes (parent) |
| **5. Caisse** | Frais et échéances, paiements, reçus numérotés sans trou, remboursements, clôtures, dépenses | `frais_scolaires`, `echeances_paiement`, `modes_paiement`, `categories_depenses`, `transactions`, `paiements`, `paiement_echeances`, `recus`, `compteurs`, `demandes_remboursement`, `clotures_caisse`, `justificatifs`, `historique_transactions` | Caisse, Paiements, Reçus, Remboursements, Paiements (parent) |
| **6. Notifications** | Notifications dans l'application, envois SMS et e-mail en arrière-plan, nouvel essai automatique | `notifications`, `notification_envois`, `modeles_emails` | Cloches de tous les espaces, préférences, « Prévenir les parents » |
| **7. Plateforme** | Écoles et comptes administrateurs (lien d'activation, décision 047), formules, abonnements et échéances (décision 045), paiements des écoles, paramètres de la plateforme | `plans_abonnements`, `abonnements`, `paiements_abonnements`, `paiement_abonnement_evenements`, `historique_abonnements`, `configurations_plateforme`, `integrations` | Espace Super Admin : Écoles, Abonnements, Paiements et revenus, Paramètres |
| **8. Services extérieurs et sécurité** | Paiement en ligne MTN MoMo / Orange Money, IA (clé côté serveur, quotas de la décision 044), sauvegardes, centre de sécurité, supervision | `notifications_prestataires`, `ia_acces`, `ia_demandes`, `sauvegardes`, `restaurations`, `telechargements_sauvegardes`, `evenements_securite`, `adresses_bloquees`, `mesures`, `incidents`, `anciens_mots_de_passe` | Payer en ligne, Assistant IA, Sauvegardes, Sécurité, Supervision |
| **9. Connexion et branchement** *(en dernier, décision 064)* | Connexion par e-mail **ou** téléphone, déconnexion, blocage après essais ratés, journal des connexions, Mon compte ; puis branchement des écrans React de tous les lots sur l'API | `historique_connexions`, `journal_activites` | Connexion, choix de l'espace selon le rôle, Mon compte, puis tous les écrans |

**Connexion en dernier (décision 064).** Jusqu'au lot 9, chaque lot livre ses tables, ses routes et ses tests ; les tests simulent une personne connectée (administrateur, secrétaire, enseignant, parent) pour vérifier les droits et la séparation des écoles. Les écrans React gardent leurs données de démonstration jusqu'au lot 9, où la connexion est faite puis les écrans sont branchés.

**Pourquoi cet ordre.** Chaque lot s'appuie sur le précédent : on ne peut pas inscrire un élève sans classe, ni noter un élève qui n'est pas inscrit. Les lots 3, 4 et 5 sont indépendants entre eux : leur ordre peut changer selon vos priorités. Le paiement en ligne et l'IA viennent en dernier parce qu'ils dépendent de contrats avec des prestataires extérieurs.

# 8. Sécurité, dès le lot 0

- Mots de passe hachés, jamais stockés ni affichés en clair.
- Cookie de session protégé (`HttpOnly`, `Secure`, `SameSite`), protection CSRF de Sanctum.
- Limitation des essais de connexion et blocage temporaire (B10).
- Double protection de l'isolation des écoles : clés composites dans MySQL + filtre automatique dans Laravel.
- Le Super Admin est désigné par `utilisateurs.est_super_admin`, **impossible à attribuer depuis une école**.
- Données médicales chiffrées dans la base ; fichiers sur disque privé avec empreinte SHA-256.
- Aucune clé secrète dans le code ni dans le dépôt Git.

# 9. Points à décider

| # | Question | Proposition |
|---|---|---|
| S1 | **Hébergement** : où tournera le serveur ? | Un **serveur VPS** (Linux) plutôt qu'un hébergement mutualisé : il faut une file d'attente qui tourne en continu et des tâches planifiées (relances, sauvegardes, clôtures). Le choix précis peut attendre la fin du lot 2 |
| S2 | **Adresses** de l'application et de l'API | Même domaine principal, par exemple `app.franckschool.cm` et `api.franckschool.cm` : c'est ce qui permet la connexion par cookie, plus sûre |
| S3 | Remplacer la table `users` installée le 22/11 | **Oui** : la remplacer par `utilisateurs` de l'audit (aucune vraie donnée n'existe) |
| S4 | Tests sur MySQL | **Oui**, MySQL dans l'environnement de travail et dans la vérification GitHub |
| S5 | Ordre des lots 3, 4 et 5 | Vie scolaire, puis Notes, puis Caisse, sauf si vous voulez la caisse plus tôt |

# 10. Ce qui se passe après validation

1. Décision enregistrée dans le journal des décisions.
2. **Lot 0** (fait) : structure des dossiers, MySQL de test, vérification GitHub, tables d'accès, isolation des écoles avec ses tests. La connexion est déplacée au lot 9.
3. Compte rendu à la fin du lot, comme pour les interfaces.
