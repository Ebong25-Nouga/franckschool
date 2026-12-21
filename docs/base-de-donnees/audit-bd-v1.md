---
title: "FRANCK SCHOOL — Audit de la base de données"
subtitle: "Rapport d'audit technique et modèle de données proposé — Version 1.4"
date: "24 novembre 2026"
---

# 0. Fiche du document

| Élément | Description |
|---|---|
| Version | 1.28 — décision 083 : notes toujours en nombre ; dates de saisie des notes sur `periodes_scolaires`. Avant, 1.27 — lot 4c : tables `bulletins` et `bulletin_lignes` créées. Une seule version `brouillon` et une seule `publie` par élève et par trimestre (colonnes générées `marqueur_brouillon`, `marqueur_publie` + uniques) ; `publie_at` rempli si et seulement si le bulletin est `publie` ou `remplace` ; moyennes entre 0 et 20, rang entre 1 et l'effectif ; `remplace_par_id` vers la nouvelle version ; `empreinte_calcul` (contrôle entre préparation et publication) ; `moyennes_trimestres` (JSON, 3e trimestre). Écarts voulus : pas de `observation_professeur_principal` ni de `genere_at` (l'appréciation et `created_at` suffisent) ; le PDF (`fichier_chemin`, `empreinte_sha256`) est rempli au premier téléchargement (décision 082, 13/12/2026) · 1.26 — bulletins des écoles : table `modeles_bulletin` créée sous une forme nouvelle. Le Super Admin importe le bulletin d'une école (PDF, PNG ou JPG) ; le serveur garde le fichier, une image de fond, un aperçu, la taille de la page et les places des données (`zones`, JSON). Statuts `a_valider`, `lecture_incomplete`, `valide`, `remplace` ; une seule version `valide` par école (colonne générée `marqueur_valide` + unique) ; les anciennes versions restent. Les réglages prévus en v1.1 (titre, en-tête, colonnes, distinctions…) ne sont pas dans cette table (décision 081, 11/12/2026) · 1.25 — lot 4b : table `historique_notes` créée, en ajout seul (le modèle refuse toute modification et toute suppression). Écart voulu avec l'audit : la ligne pointe vers `evaluation_id` + `inscription_id` au lieu de `note_id`, pour garder la trace d'une note effacée ; colonnes ancienne et nouvelle valeur, ancien et nouveau statut, motif (500 caractères), auteur, date. Écrite seulement après la première soumission du relevé. Aucune table « relevé » : son état se calcule à partir du statut des évaluations (décision 080, 11/12/2026) · 1.24 — lot 4a : tables `evaluations` et `notes` créées (clés composites vers la matière, la séquence et l'inscription de la même école ; nom unique par matière et séquence `uq_evaluations_libelle` ; barème de 0 exclu à 100, poids de 0 exclu à 10 ; une note « saisie » a une valeur positive, « absent » et « dispense » n'en ont pas ; une note par élève et par évaluation ; les notes d'une évaluation en brouillon supprimée partent avec elle). `historique_notes` viendra au lot 4b (décision 079, 10/12/2026) · 1.23 — lot 3 vie scolaire : tables `appels`, `appel_signalements`, `absences_retards` et `justifications_absences` créées (clés composites vers l'école, retard de 1 à 240 min seulement pour un retard, une seule justification en attente par absence grâce à la colonne générée `en_attente_pour`, motif obligatoire pour « Autre », motif de refus obligatoire), `absences_retards.motif_retrait` ajoutée (« Appel corrigé par l'enseignant ») (décision 078, 10/12/2026) · 1.22 — photo de l'élève : la colonne existante `eleves.photo_chemin` est utilisée (fichier privé `etablissements/{id}/photos_eleves/…`), aucune table nouvelle ; anciennes années lues depuis `annees_scolaires` (statut `archivee`) et `inscriptions` (décision 074, 09/12/2026) · 1.21 — pauses de l'école (table `pauses`, la même pour toutes les classes d'un établissement, aucun cours pendant une pause) (décision 073, 09/12/2026) · 1.20 — parcours de l'élève : table `changements_classe` (deux classes et inscription de la même année, clés composites), `inscriptions.sortie_par`, motif et auteur de la suppression d'une fiche d'élève (`eleves.motif_suppression`, `supprime_par`) (décision 072, 09/12/2026) · 1.19 — inscriptions : la classe est forcément de l'année de l'inscription (clé composite `(etablissement_id, annee_scolaire_id, classe_id)` vers `classes`, qui reçoit l'unique `uq_classes_etab_annee_id`), dates contrôlées, une seule inscription par élève et par année, capacité de la classe respectée (décision 071, 09/12/2026) · 1.18 — élèves et parents : un téléphone = une fiche de parent dans l'école (`telephone_actif`), un seul tuteur principal par élève (`principal_de`), clés composites vers l'école, liens précisés (tutrice, oncle, tante, grand-parent, frère ou sœur), matricule jamais redonné (décision 070, 09/12/2026) · 1.17 — emplois du temps : la matière d'un cours est forcément de sa classe (clé composite), heures entre 06:00 et 20:00, `professeur_id` et `salle` retirés (déduits de `professeur_matieres` et de la classe), cours retirés gardés à la corbeille (décision 069, 08/12/2026) · 1.16 — enseignants : civilité et heures par semaine sur `professeurs`, une matière n'a qu'un enseignant en cours (`matiere_en_cours`), une seule classe principale par enseignant et par année (`pp_actif`), clés composites vers l'école (décision 068, 08/12/2026) · 1.15 — liste des niveaux et des séries de la plateforme (`niveaux`, `series`), classes reliées à un niveau et une série (`niveau_id`, `serie_id`), noms de classe et codes de matière libérés par la corbeille (décision 067, 08/12/2026) · 1.14 — paramètres de l'école (`devise`, `autorisation_ouverture`), au plus une année en préparation (`marqueur_preparation`), séquences rangées dans un trimestre de la même année (clé composite), migrations du lot 1a (08/12/2026) · 1.13 — un compte par école (`utilisateurs.etablissement_id`, unicité de l'e-mail et du téléphone par école), décision 066 (08/12/2026) · 1.12 — lien de chaque école (`etablissements.slug`), e-mail et téléphone libérés par un compte supprimé (`email_actif`, `telephone_actif`) (08/12/2026) · 1.11 — rôles et permissions écrits dans le projet (sans le paquet spatie), contraintes CHECK sur les valeurs autorisées, premières migrations créées (07/12/2026) · 1.10 — circuit des notes par relevé entre l'enseignant, l'administration et le parent, sans nouvelle table (06/12/2026) · 1.9 — emploi du temps et présences dans l'espace parent, justification des absences par le parent (04/12/2026) · 1.8 — téléchargement des sauvegardes par lien temporaire (03/12/2026) · 1.7 — Centre de sécurité de la plateforme (03/12/2026) · 1.6 — Mon compte du Super Admin et supervision technique (03/12/2026) · 1.5 — sauvegardes et restaurations de la plateforme (03/12/2026) · 1.4 — notifications globales, paramètres de la plateforme et tables de l'IA (03/12/2026) · 1.3 — abonnements de la plateforme et paiements des écoles (02/12/2026) · 1.2 — ajout de l'appel en classe par les enseignants (29/11/2026) · 1.1 — ajout du modèle de bulletin et des bulletins trimestriels (28/11/2026) · 1.0 — audit initial (24/11/2026) |
| Date | 24 novembre 2026 |
| Documents analysés | *Document maître V1.0* et *Documentation de la base de données V1* (copies dans `docs/references/`) |
| Base cible | MySQL 8.0, moteur InnoDB, encodage `utf8mb4` |
| Framework | Laravel 13 (PHP 8.3+) |
| Statut | **Validé** ; les migrations sont écrites lot par lot depuis le 07/12/2026 (décision 063). Les valeurs autorisées d'une colonne (statut, type…) sont aussi contrôlées par MySQL (contraintes CHECK) |

**Règle de lecture.** Chaque modification est présentée avec : le problème constaté, la solution proposée, la justification, et l'impact. Les décisions métier déjà validées par le propriétaire (caisse, circuit de remboursement, matières rattachées à la classe, etc.) sont respectées et ne sont pas remises en cause.

**Décisions du propriétaire intégrées dans cette version (24/11/2026) :**

- Les tables `emplois_temps` et `absences_retards` sont **incluses** dès maintenant.
- **Pas de réductions** sur les frais (bourses, fratrie…) : le reste à payer se calcule uniquement à partir des frais de la classe.
- La documentation du projet est conservée **dans le dépôt Git** (proposition par défaut, voir § 6).

**Décisions du propriétaire intégrées dans la version 1.1 (28/11/2026) :**

- Les bulletins sont produits **uniquement par trimestre** (décision 033). Le bulletin du 3e trimestre contient le bilan de l'année.
- Chaque école règle son bulletin dans la page « Modèle de bulletin » (décision 034). Le modèle est enregistré dans une **nouvelle table versionnée** `modeles_bulletin` (option 1 choisie, décision 035) : chaque bulletin publié garde la version du modèle utilisée.
- La discipline est gérée hors de la plateforme (décision 032) : **aucune table** de sanctions n'est prévue.

**Décisions du propriétaire intégrées dans la version 1.2 (29/11/2026) :**

- Les enseignants font l'appel : **un appel par cours** de l'emploi du temps et par date (décision 038). Deux **nouvelles tables** : `appels` et `appel_signalements` (§ 4.6). Les absences et retards signalés alimentent `absences_retards`, qui garde un lien vers l'appel d'origine.
- La secrétaire et l'administrateur consultent tous les appels ; le professeur titulaire consulte ceux de sa classe principale. Personne d'autre que l'enseignant du cours ne modifie un appel.

**Décisions du propriétaire intégrées dans la version 1.3 (02/12/2026) :**

- Les formules suivent les décisions 040, 042 et 045 : prix mensuel (ou **sur devis** pour Premium), **réductions selon la durée** (3, 6 et 12 mois, mois offert), **essai de 30 jours**. La table `plans_abonnements` est corrigée en conséquence (§ 4.8).
- La page Super Admin « Paiements et revenus » (cahier Super Admin, section 6) suit chaque paiement d'abonnement d'une école : statuts `en_attente`, `a_verifier`, `confirme`, `rejete`, `echoue`, montant attendu et écart, justificatif, **qui a validé ou rejeté, quand et pourquoi**. La table `paiements_abonnements` est complétée (§ 4.8).
- **Deux nouvelles tables** : `paiement_abonnement_evenements` (historique de chaque paiement) et `notifications_prestataires` (messages de MTN MoMo et Orange Money, enregistrés une seule fois pour qu'un paiement ne soit jamais validé deux fois).

**Décisions du propriétaire intégrées dans la version 1.4 (03/12/2026) :**

- Page Super Admin « Notifications » (cahier Super Admin, section 22) : la table `notifications` est **complétée** (catégorie, priorité, objet concerné, lien, archivage, fermeture automatique quand l'action est faite) et une **nouvelle table** `notification_envois` garde chaque envoi par e-mail ou SMS (statut, essais, erreur), pour pouvoir renvoyer ce qui n'est pas parti (§ 4.7).
- Page Super Admin « Paramètres » (cahier Super Admin, section 21) : `configurations_plateforme` est **complétée** (rubrique, type, réglage sensible). **Deux nouvelles tables** : `modeles_emails` (textes envoyés aux écoles) et `integrations` (MTN, Orange, e-mail, SMS, stockage des sauvegardes ; clé chiffrée, jamais relue) (§ 4.8).
- Les deux tables de l'IA décidées le 01/12 (décision 044) sont ajoutées : `ia_acces` et `ia_demandes` (§ 4.10).

**Décisions du propriétaire intégrées dans la version 1.5 (03/12/2026) :**

- Page Super Admin « Sauvegardes » (cahier Super Admin, section 24) : **nouvelle table** `sauvegardes` (§ 4.11). Une sauvegarde complète chiffrée chaque nuit à 03:00, envoyée **hors du serveur** (Backblaze B2, offre gratuite de 10 Go au départ) ; la copie du 1er de chaque mois est gardée 12 mois ; une sauvegarde manuelle (avant une mise à jour) peut être gardée jusqu'à suppression.
- La durée de conservation des sauvegardes quotidiennes reste dans `configurations_plateforme` (`conservation.sauvegardes`, réglage sensible). L'espace utilisé n'est pas stocké : il se calcule à partir des sauvegardes présentes.
- Restauration (même page, maquette validée le 03/12/2026) : **nouvelle table** `restaurations`. On restaure toute la plateforme, une seule école, ou on vérifie seulement sur un serveur de test (test mensuel). Une copie de sécurité est toujours faite juste avant ; la restauration peut être annulée pendant 7 jours.

**Décisions du propriétaire intégrées dans la version 1.6 (03/12/2026) :**

- Page Super Admin « Mon compte » (cahier Super Admin, section 2) : `utilisateurs` est **complétée** (double vérification, téléphone de secours, date du dernier changement de mot de passe), la table Laravel `sessions` aussi (appareil, lieu, début). **Deux nouvelles tables** : `historique_connexions` (chaque connexion réussie, échouée, bloquée ou inhabituelle) et `anciens_mots_de_passe` (empêche de reprendre les 5 derniers) (§ 4.12).
- Page Super Admin « Supervision technique » (cahier Super Admin, section 11) : **deux nouvelles tables** `incidents` et `mesures` (un relevé toutes les 5 minutes, gardé 30 jours). Les mesures en direct ne sont pas enregistrées ; les travaux échoués restent dans `failed_jobs` (Laravel) (§ 4.13).

**Décisions du propriétaire intégrées dans la version 1.7 (03/12/2026) :**

- Page Super Admin « Centre de sécurité » (cahier Super Admin, section 8) : **deux nouvelles tables** `evenements_securite` (en ajout seul) et `adresses_bloquees` ; `utilisateurs` reçoit `bloque_jusqu_au`. Fermer des sessions et révoquer des jetons suppriment des lignes de `sessions` et `personal_access_tokens` ; l'état des protections est calculé, sans table (§ 4.14).

**Décisions du propriétaire intégrées dans la version 1.8 (03/12/2026) :**

- Page Super Admin « Sauvegardes », téléchargement d'une copie (cahier Super Admin, section 24) : **une nouvelle table** `telechargements_sauvegardes`. Le lien est à usage unique, valable 15 minutes et lié à l'adresse IP ; seul le jeton haché est gardé ; le mot de passe du ZIP n'est jamais enregistré (§ 4.15).

# 1. Résumé de l'audit

La structure proposée est **saine dans son découpage** : les domaines (accès, années, scolarité, pédagogie, notes, caisse, suivi, SaaS) sont bien séparés, l'inscription annuelle est distincte du dossier permanent de l'élève, et le circuit de remboursement est bien représenté.

Les corrections portent surtout sur **la sécurité de l'isolation entre écoles**, **la traçabilité** (notes, bulletins, caisse) et **les cas réels de scolarité** (changement de classe en cours d'année, paiements partiels).

| Catégorie | Nombre | Tables |
|---|---|---|
| Tables conservées (colonnes précisées) | 41 | voir § 4 (dont `parametres_etablissements`, cité dans le document maître) |
| Tables ajoutées | 26 | `utilisateur_permissions`, `changements_classe`, `historique_notes`, `bulletin_lignes`, `modeles_bulletin` (v1.1), `appels` et `appel_signalements` (v1.2), `paiement_echeances`, `compteurs`, `paiement_abonnement_evenements` et `notifications_prestataires` (v1.3), `notification_envois`, `modeles_emails`, `integrations`, `ia_acces` et `ia_demandes` (v1.4), `sauvegardes` et `restaurations` (v1.5), `historique_connexions`, `anciens_mots_de_passe`, `incidents` et `mesures` (v1.6), `evenements_securite` et `adresses_bloquees` (v1.7), `telechargements_sauvegardes` (v1.8), `justifications_absences` (v1.9) |
| Tables techniques Laravel ajoutées | 8 | `sessions`, `password_reset_tokens`, `personal_access_tokens`, `cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs` |
| Tables retirées de la base applicative | 6 | tables de documentation → dépôt Git (§ 6) |

## Les 10 constats principaux

| # | Constat | Gravité | Correction |
|---|---|---|---|
| C1 | Une clé étrangère simple ne garantit pas que deux enregistrements liés appartiennent **à la même école** | Critique | Clés étrangères composites `(etablissement_id, id)` + filtre global Laravel |
| C2 | Impossible de donner une permission à **une seule** secrétaire sans créer un rôle par personne | Élevée | Table `utilisateur_permissions` |
| C3 | Rien n'empêche deux années **actives** dans la même école | Élevée | Colonne générée + contrainte unique |
| C4 | Une inscription unique par an ne gère pas le **changement de classe** ni le **départ** en cours d'année | Élevée | Statut et dates sur `inscriptions` + table `changements_classe` |
| C5 | Une note corrigée **écrase** l'ancienne valeur | Élevée | Table `historique_notes` |
| C6 | Un bulletin régénéré peut **changer silencieusement** | Élevée | Versions de bulletin + `bulletin_lignes` figées |
| C7 | Un paiement ne peut pas être **réparti sur plusieurs tranches** | Moyenne | Table `paiement_echeances` |
| C8 | Risque de **doublon** d'une opération Mobile Money et de **numéros de reçus** en double | Moyenne | Référence externe unique + table `compteurs` |
| C9 | Les tables propres à Laravel (sessions, jetons, files) n'apparaissent pas | Moyenne | Ajout des tables techniques |
| C10 | Les tables de documentation mélangent le projet et les **données des écoles clientes** | Faible | Documentation versionnée dans Git |

# 2. Conventions appliquées à toutes les tables

| Convention | Règle | Justification |
|---|---|---|
| Clé primaire | `id BIGINT UNSIGNED AUTO_INCREMENT` | Standard Laravel (`$table->id()`) |
| Appartenance à l'école | `etablissement_id BIGINT UNSIGNED NOT NULL` sur **chaque table métier** | Isolation multi-établissements (contrôle 1) |
| Clé composite d'école | `UNIQUE (etablissement_id, id)` sur chaque table métier référencée | Permet les clés étrangères composites (§ 3.1) |
| Horodatage | `created_at`, `updated_at` | Standard Laravel (`timestamps()`) |
| Suppression logique | `deleted_at` sur les dossiers (élèves, tuteurs, classes, matières…) | Rien n'est détruit depuis l'interface (doc. maître § 6.2) |
| Auteur | `cree_par`, `modifie_par` → `utilisateurs.id` sur les opérations sensibles | Traçabilité (doc. maître § 6.5) |
| Montants | `BIGINT UNSIGNED` en **FCFA entiers** | Le FCFA n'a pas de centimes ; aucun arrondi flottant |
| Notes | `DECIMAL(5,2)` | Valeurs exactes comme 12,75 |
| Énumérations | `VARCHAR(30)` + énumération PHP (`enum` Laravel) | Ajouter une valeur ne demande pas de migration lourde |
| Suppression en cascade | **Interdite** sur les données métier (`ON DELETE RESTRICT`) | Une école, une classe ou un élève avec historique ne peut pas être effacé |
| Noms | Tables et colonnes en **français**, sauf colonnes imposées par Laravel (`password`, `remember_token`…) | Cohérence avec la conception ; Laravel accepte des noms personnalisés |

> **Légende des tableaux de colonnes** — **PK** clé primaire · **FK** clé étrangère · **U** unique · **N** nullable (facultatif) · **I** index. Les colonnes `id`, `created_at`, `updated_at` ne sont répétées que lorsqu'elles ont une particularité.

# 3. Réponses aux 9 contrôles obligatoires

## 3.1 Isolation multi-établissements

**Problème.** Avec une clé étrangère simple, MySQL vérifie seulement que l'élève n° 52 *existe*. Il ne vérifie pas que cet élève appartient à **la même école** que la classe dans laquelle on l'inscrit. Une erreur de programmation ou une requête malveillante pourrait donc mélanger les données de deux écoles.

**Solution — deux protections indépendantes :**

1. **Dans la base (garantie forte).** Chaque table métier possède un index unique `(etablissement_id, id)`. Les tables qui la référencent utilisent une **clé étrangère composite** :

```sql
-- Exemple : une inscription ne peut relier qu'un élève et une classe de la même école
ALTER TABLE inscriptions
  ADD CONSTRAINT fk_inscriptions_eleve
      FOREIGN KEY (etablissement_id, eleve_id)
      REFERENCES eleves (etablissement_id, id),
  ADD CONSTRAINT fk_inscriptions_classe
      FOREIGN KEY (etablissement_id, classe_id)
      REFERENCES classes (etablissement_id, id);
```

   Si `eleve_id` appartient à l'école B alors que l'inscription est dans l'école A, **MySQL refuse l'enregistrement**.

2. **Dans Laravel.** Un *global scope* ajoute automatiquement `WHERE etablissement_id = <école de l'utilisateur>` à toutes les requêtes des modèles métier, et remplit automatiquement `etablissement_id` à la création. Le Super Administrateur est le seul à pouvoir désactiver ce filtre.

**Impact.** Aucun sur les interfaces. Les migrations sont un peu plus longues à écrire.

## 3.2 Rôles et permissions

**Problème.** Le document prévoit `roles`, `permissions`, `role_permissions` et `utilisateur_roles`. Or le propriétaire veut **des permissions personnalisées par secrétaire**. Avec seulement ces tables, il faudrait créer un rôle distinct pour chaque secrétaire.

**Solution.**

- Ajout de `utilisateur_permissions` : permissions accordées **directement** à un utilisateur dans une école.
- Droits effectifs d'un utilisateur = permissions de ses rôles **+** ses permissions directes.
- Le **Super Administrateur** est identifié par `utilisateurs.est_super_admin`. Ce drapeau **ne peut pas** être attribué depuis l'interface d'une école : un administrateur d'école ne peut donc jamais se donner les droits de la plateforme.
- Un administrateur d'école ne peut attribuer que des rôles et permissions **de portée établissement**, et uniquement dans son école.

~~**Implémentation recommandée.**~~ *(remplacée en v1.11)* Le paquet **spatie/laravel-permission** (le plus utilisé pour Laravel) gère exactement ce besoin, avec le mode *teams* où l'équipe = l'établissement. Ses noms de tables sont configurables : on conserve donc **les noms de la conception** (`roles`, `permissions`, `role_permissions`, `utilisateur_roles`, `utilisateur_permissions`).

*(v1.11, décision 063)* **Implémentation retenue : écrite dans le projet**, sans le paquet spatie. Ce paquet impose ses propres colonnes (`name`, `guard_name`, `model_type`) et ne permet pas la clé composite `(etablissement_id, role_id)` qui empêche MySQL d'attribuer un rôle d'une autre école. Les tables restent exactement celles ci-dessous. Les rôles modèles (`etablissement_id` NULL) sont **copiés** dans chaque nouvelle école ; seul un rôle de l'école peut être attribué. Les codes des permissions de secrétaire sont ceux de l'écran « Utilisateurs et droits » (`eleves`, `caisse`…), ceux de l'administrateur sont de la forme `module.action` (`notes.valider`).
Référence : documentation spatie/laravel-permission, sections « Teams permissions » et « Direct permissions ».

## 3.3 Années scolaires

**Problème.** MySQL ne propose pas d'index unique partiel (« unique seulement si active »).

**Solution.** Une colonne générée vaut `1` si l'année est active et `NULL` sinon. Comme un index unique accepte plusieurs `NULL`, on obtient « au plus une année active par école » :

```sql
marqueur_active TINYINT GENERATED ALWAYS AS (IF(statut = 'active', 1, NULL)) STORED,
UNIQUE KEY uq_annee_active (etablissement_id, marqueur_active)
```

Les années ne sont jamais supprimées : elles passent par les statuts `preparation → active → cloturee → archivee`.

*(v1.14)* Même colonne générée pour l'année en préparation (`marqueur_preparation`, `uq_annee_preparation`) : au plus une à la fois. La première année d'une école est créée active ; les suivantes en préparation, puis activées après la fin de l'année en cours (l'ancienne passe en `archivee`).

## 3.4 Scolarité : inscriptions, redoublements, transferts

**Problème.** « Une inscription par élève et par année » est la bonne règle, mais elle ne dit pas ce qui se passe quand l'élève **change de classe** en cours d'année, **quitte** l'école ou est **exclu**.

**Solution.**

- `inscriptions` garde la règle `UNIQUE (eleve_id, annee_scolaire_id)` et reçoit : `statut` (`en_attente`, `active`, `transferee`, `abandon`, `exclue`, `terminee`), `date_inscription`, `date_sortie`, `motif_sortie`, `decision_fin_annee` (`admis`, `redouble`, `exclu`).
- `statut_eleve` (`nouveau`, `ancien`, `redoublant`) reste celui de la conception.
- Nouvelle table `changements_classe` : historique de chaque changement (ancienne classe, nouvelle classe, date, motif, auteur). `inscriptions.classe_id` contient toujours la classe **actuelle**.

## 3.5 Notes et bulletins

**Problèmes.**

1. Une note corrigée remplace l'ancienne valeur : la trace est perdue.
2. Le statut (saisie, soumission, validation) placé sur **chaque note** oblige à valider les notes une par une.
3. Si un bulletin est régénéré après une correction, l'ancien est perdu.

**Solutions.**

- Le **circuit de validation** est porté par `evaluations.statut` : `brouillon → soumise → validee` (ou `rejetee`), puis `verrouillee` quand la séquence est close. Le professeur soumet **toute l'évaluation** d'un coup. Chaque note garde un statut simple (`saisie`, `absent`, `dispense`) pour les cas particuliers.
- Nouvelle table `historique_notes` : ancienne valeur, nouvelle valeur, motif, auteur, date. Toute correction après soumission y est obligatoirement enregistrée.
- `bulletins` reçoit un **numéro de version** et un statut (`brouillon`, `publie`, `remplace`, `annule`). Une correction crée une **nouvelle version** ; l'ancienne passe à `remplace` et reste consultable.
- Nouvelle table `bulletin_lignes` : copie **figée** des moyennes, coefficients et rangs par matière au moment de la génération. Le bulletin reste identique même si une note change plus tard.
- Le fichier PDF est accompagné de son **empreinte SHA-256** pour prouver qu'il n'a pas été modifié.
- *(v1.1)* La mise en page vient de la table `modeles_bulletin` (une ligne par version du modèle de chaque école). `bulletins.modele_bulletin_id` garde la version utilisée : un bulletin publié se réimprime à l'identique même si l'administrateur change le modèle ensuite.
- *(v1.1)* Un bulletin est produit **par trimestre** uniquement ; celui du 3e trimestre porte en plus la moyenne et le rang annuels et la décision de fin d'année.

- *(v1.10, décision 061)* **Le relevé.** L'enseignant et l'administration travaillent sur un **relevé** : une matière, une classe, une séquence. Ce n'est **pas une table** : c'est l'ensemble des `evaluations` de même `matiere_id` et `periode_id` (la matière appartient à la classe). Soumettre, valider ou demander une correction change **le statut de toutes ces évaluations en une seule transaction** (`soumise`, `validee`, `rejetee` avec `motif_rejet` = commentaire de l'administration). Une évaluation `rejetee` redevient modifiable par son enseignant seulement, puis est soumise à nouveau. L'état affiché « À saisir / Brouillon / Soumise / À corriger / Validée » se calcule à partir de ces statuts.
- *(v1.10)* **Historique du relevé.** Chaque étape (soumission, correction demandée avec commentaire, nouvelle soumission, validation) est une ligne de `journal_activites` (action, auteur, date, motif) ; chaque note changée après la première soumission passe par `historique_notes` (ancienne et nouvelle valeur). Aucune table ajoutée.
- *(v1.10)* **Rouvrir une note déjà validée** (un parent signale une erreur) : seul l'administrateur peut repasser le relevé de `validee` à `rejetee`, avec un motif obligatoire ; même circuit ensuite. Les parents reçoivent la notification `NotesPubliees` à chaque validation ; si une note déjà publiée change, la nouvelle validation les prévient de nouveau.

**Calculs (système camerounais).** Moyenne de séquence par matière → moyenne de trimestre (moyenne des 2 séquences) → moyenne générale pondérée par les coefficients → rang dans la classe (ex æquo gérés). Les barèmes (note maximale, seuil de réussite, appréciations) sont dans `parametres_etablissements`.

## 3.6 Caisse

Le fonctionnement de la caisse est **considéré comme terminé** et n'est pas modifié. Les points ci-dessous concernent uniquement le stockage des données.

| Point | Constat | Solution |
|---|---|---|
| Paiements partiels | Un paiement peut solder une tranche et en entamer une autre | Table `paiement_echeances` : répartition d'un paiement sur une ou plusieurs échéances |
| Doublons Mobile Money | La même opération peut être saisie deux fois | `UNIQUE (etablissement_id, mode_paiement_id, reference_externe)` sur `transactions` |
| Numéros de reçus | Deux secrétaires peuvent obtenir le même numéro en même temps | Table `compteurs`, lue avec un verrou (`SELECT … FOR UPDATE`) |
| Annulations | Un paiement confirmé ne doit pas être supprimé | `transactions` n'est jamais modifiée, sauf son statut ; une annulation crée une **écriture inverse** liée par `transaction_origine_id` |
| Remboursements | La secrétaire ne peut pas exécuter sans approbation | `demandes_remboursement.transaction_id` ne peut être renseigné que si `statut = approuvee` (contrôle applicatif + test automatique) |
| Espèces / électronique | Les soldes doivent être suivis séparément | `modes_paiement.nature` (`especes`/`electronique`) et des colonnes séparées dans `clotures_caisse` |
| Reste à payer | Pas de réductions (décision du 24/11/2026) | Reste à payer = total des échéances de la classe − total affecté dans `paiement_echeances` |
| `historique_transactions` | Peut sembler redondant avec `journal_activites` | **Conservée** comme journal financier dédié (état avant/après), plus simple à auditer que le journal général |

## 3.7 Sécurité

- Mots de passe **hachés** par Laravel (bcrypt ou argon2), jamais stockés en clair.
- Justificatifs, photos et bulletins stockés sur un **disque privé** (hors du dossier public). Téléchargement uniquement via une route qui vérifie les droits.
- Chaque fichier conserve son empreinte SHA-256, son type et sa taille.
- `eleves.informations_medicales` est **chiffrée** dans la base (cast `encrypted` de Laravel).
- Le journal d'activités enregistre l'adresse IP et le navigateur pour les actions sensibles.
- Limitation des tentatives de connexion (*rate limiting*) et désactivation de compte sans suppression.

## 3.8 Performance

- `etablissement_id` est placé **en première position** dans tous les index composites : chaque recherche commence par isoler l'école.
- Index sur les colonnes de filtre de la caisse (`date_operation`, `type`, `mode_paiement_id`, `effectue_par`).
- Les moyennes et rangs sont **calculés une fois** à la génération du bulletin et stockés dans `bulletin_lignes`, au lieu d'être recalculés à chaque affichage.
- Pagination obligatoire sur les listes (élèves, transactions, journal).

## 3.9 Conventions Laravel

- Les noms français sont conservés ; chaque modèle déclare sa table (`protected $table = 'eleves'`).
- La table des utilisateurs s'appelle `utilisateurs` ; la configuration d'authentification est adaptée.
- Les colonnes imposées par Laravel gardent leur nom anglais : `password`, `remember_token`, `email_verified_at`.
- `notifications` suit le format natif de Laravel (identifiant UUID, `data` en JSON) avec en plus `etablissement_id`.

# 4. Modèle de données proposé — tables et colonnes

## 4.1 Plateforme, établissements et accès

### etablissements — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| code | VARCHAR(20) | U | Identifiant court de l'école (ex. `CSB-YDE`) |
| slug | VARCHAR(40) | U | *(v1.12)* Lien de l'école : `franckschool.cm/etoiles` (décisions 022, 065). Créé automatiquement, modifiable avant la création, puis fixe ; jamais redonné (unique même après suppression). Format vérifié par MySQL : minuscules, chiffres, tirets |
| nom | VARCHAR(150) | | |
| sigle | VARCHAR(30) | N | |
| type | VARCHAR(30) | | `maternelle`, `primaire`, `secondaire_general`, `secondaire_technique`, `complexe` |
| sous_systeme | VARCHAR(20) | | `francophone`, `anglophone`, `bilingue` |
| adresse, ville, region | VARCHAR | N | |
| telephone, email | VARCHAR | N | |
| logo_chemin | VARCHAR(255) | N | Fichier sur disque privé |
| couleur_principale | CHAR(7) | défaut `#1E3A8A` | Couleur de l'école utilisée par l'interface |
| statut | VARCHAR(20) | I | `actif`, `suspendu`, `archive` |
| deleted_at | TIMESTAMP | N | |

### parametres_etablissements — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK, U | Une ligne par école |
| note_maximale | DECIMAL(5,2) | défaut 20 | |
| seuil_reussite | DECIMAL(5,2) | défaut 10 | |
| prefixe_matricule | VARCHAR(10) | N | |
| prefixe_recu | VARCHAR(10) | N | |
| devise | VARCHAR(150) | N | *(v1.14)* Devise de l'école, imprimée sur les documents (ex. « Travail – Discipline – Réussite ») |
| autorisation_ouverture | VARCHAR(150) | N | *(v1.14)* Référence de l'arrêté d'ouverture, imprimée sur les documents officiels |
| signature_chemin, cachet_chemin | VARCHAR(255) | N | |
| bareme_appreciations | JSON | | Ex. `[{"min":16,"libelle":"Très bien"}, …]` |
| options | JSON | N | Réglages futurs sans migration. *(v1.9)* Clé `sms_absence_parents` (booléen, **désactivé par défaut**) : prévenir aussi les parents par SMS en cas d'absence |

*(v1.14)* Créée avec l'école (`CreerEtablissement`), avec les valeurs par défaut. Contrainte `CHECK chk_parametres_notes` : `note_maximale > 0` et `0 ≤ seuil_reussite ≤ note_maximale`.

*(v1.1)* L'ancienne colonne `entete_bulletin` est retirée : l'en-tête et toute la mise en page du bulletin sont dans `modeles_bulletin` (§ 4.4). Le logo, le nom, le signataire et le barème des appréciations restent ici et dans `etablissements` : ils ne sont pas enregistrés deux fois.

### utilisateurs — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK N | *(v1.13)* École du compte, fixée à la création ; vide seulement pour le Super Admin (décision 066) |
| nom, prenom | VARCHAR(100) | | |
| email | VARCHAR(150) | U école, N | |
| telephone | VARCHAR(20) | U école, N | Connexion possible par téléphone |
| password | VARCHAR(255) | | Haché |
| est_super_admin | BOOLEAN | défaut 0 | Non modifiable depuis une école |
| statut | VARCHAR(20) | | `actif`, `desactive` |
| photo_chemin | VARCHAR(255) | N | |
| derniere_connexion_at | TIMESTAMP | N | |
| email_verified_at, remember_token | | N | Laravel |
| mot_de_passe_change_le | TIMESTAMP | N | *(v1.6)* Pour le renouvellement (tous les 180 jours par défaut) |
| two_factor_secret | TEXT | N | *(v1.6)* Secret de l'application d'authentification, **chiffré** (Laravel Fortify) |
| two_factor_recovery_codes | TEXT | N | *(v1.6)* 10 codes de secours **chiffrés**, chacun utilisable une fois |
| two_factor_confirmed_at | TIMESTAMP | N | *(v1.6)* Double vérification activée |
| two_factor_application | VARCHAR(40) | N | *(v1.6)* Nom affiché (ex. Google Authenticator) |
| telephone_secours | VARCHAR(20) | N | *(v1.6)* Reçoit un code par SMS si l'application manque |
| bloque_jusqu_au | TIMESTAMP | N | *(v1.7)* Blocage automatique après trop d'essais (15 min) ; un blocage décidé par le Super Admin passe par `statut = desactive` |
| deleted_at | TIMESTAMP | N | |

Contrainte : au moins un des deux, `email` ou `telephone`.

*(v1.12)* L'unicité de `email` et `telephone` ne compte que les comptes non supprimés (colonnes calculées `email_actif`, `telephone_actif`) : un compte supprimé libère son e-mail et son téléphone. Les téléphones sont enregistrés sous la forme `+237XXXXXXXXX`.

*(v1.13, décision 066)* **Un compte par école.** L'e-mail et le téléphone sont uniques **dans une école** : `UNIQUE (etablissement_cle, email_actif)` et `UNIQUE (etablissement_cle, telephone_actif)`, où `etablissement_cle = IFNULL(etablissement_id, 0)` (colonne générée ; 0 = Super Admin). La même personne inscrite dans deux écoles a deux comptes séparés, avec deux codes. Contrainte `CHECK` : un Super Admin n'a pas d'école, tout autre compte en a une. L'école d'un compte ne change jamais.

### etablissement_utilisateurs — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK | |
| utilisateur_id | BIGINT | FK | |
| type_compte | VARCHAR(20) | | `administrateur`, `secretaire`, `professeur`, `parent` |
| statut | VARCHAR(20) | | `actif`, `desactive` |
| date_debut, date_fin | DATE | N | |
| cree_par | BIGINT | FK N | |

Unique : `(etablissement_id, utilisateur_id, type_compte)`. Une même personne peut être professeur et parent **dans son école**. *(v1.13)* Clé étrangère composite `(etablissement_id, utilisateur_id) → utilisateurs (etablissement_id, id)`, aussi sur `utilisateur_roles` et `utilisateur_permissions` : un accès, un rôle ou un droit n'est donné que dans l'école du compte. Un professeur qui travaille dans plusieurs écoles a un compte dans chacune (décision 066).

### roles — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK N | `NULL` = rôle modèle de la plateforme |
| code | VARCHAR(50) | | `admin_etablissement`, `secretaire`, `professeur`… |
| nom | VARCHAR(100) | | |
| description | TEXT | N | |
| est_systeme | BOOLEAN | | Non supprimable |

Unique : `(etablissement_id, code)`. *(v1.11)* MySQL acceptant plusieurs `NULL` dans un index unique, la colonne générée `etablissement_cle = IFNULL(etablissement_id, 0)` porte l'unicité `(etablissement_cle, code)`, ce qui la garantit aussi pour les rôles modèles ; index unique `(etablissement_id, id)`, cible de la clé composite de `utilisateur_roles`.

### permissions — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| code | VARCHAR(100) | U | Ex. `caisse.encaisser`, `notes.valider` |
| module | VARCHAR(50) | I | `eleves`, `notes`, `caisse`… |
| libelle | VARCHAR(150) | | Texte affiché dans l'interface |
| portee | VARCHAR(20) | | `plateforme` ou `etablissement` |

### role_permissions — *conservée*
`role_id` FK, `permission_id` FK — clé primaire `(role_id, permission_id)`.

### utilisateur_roles — *conservée*
`etablissement_id` FK, `utilisateur_id` FK, `role_id` FK, `attribue_par` FK — unique `(etablissement_id, utilisateur_id, role_id)`. *(v1.11)* Clé étrangère composite `(etablissement_id, role_id)` → `roles (etablissement_id, id)`.

### utilisateur_permissions — **ajoutée** (constat C2)
`etablissement_id` FK, `utilisateur_id` FK, `permission_id` FK, `attribue_par` FK — unique `(etablissement_id, utilisateur_id, permission_id)`.

## 4.2 Années scolaires et organisation pédagogique

### annees_scolaires — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK | |
| libelle | VARCHAR(20) | | `2026-2027` |
| date_debut, date_fin | DATE | | |
| statut | VARCHAR(20) | | `preparation`, `active`, `cloturee`, `archivee` |
| marqueur_active | TINYINT | générée | Voir § 3.3 |
| marqueur_preparation | TINYINT | générée | *(v1.14)* Même principe : au plus une année en préparation par école |

Uniques : `(etablissement_id, libelle)`, `(etablissement_id, marqueur_active)`, *(v1.14)* `(etablissement_id, marqueur_preparation)` et `(etablissement_id, id)` (cible des clés composites). `CHECK` : statut autorisé, `date_fin > date_debut`, libellé `AAAA-AAAA`.

### periodes_scolaires — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, annee_scolaire_id | BIGINT | FK composite | |
| parent_id | BIGINT | FK N | Séquence → son trimestre |
| type | VARCHAR(20) | | `trimestre`, `semestre`, `sequence` |
| numero | TINYINT | | 1 à 6 pour les séquences |
| libelle | VARCHAR(50) | | `Séquence 1`, `1er trimestre` |
| date_debut, date_fin | DATE | N | |
| statut | VARCHAR(20) | | `ouverte`, `saisie_close`, `cloturee` |

Unique : `(annee_scolaire_id, type, numero)`. Structure camerounaise par défaut : 3 trimestres, 2 séquences chacun.

*(v1.14)* Clés composites : `(etablissement_id, annee_scolaire_id) → annees_scolaires (etablissement_id, id)` (la période est dans l'école de son année) et `(annee_scolaire_id, parent_id) → periodes_scolaires (annee_scolaire_id, id)` (une séquence est rangée dans un trimestre **de la même année**). `CHECK` : type, statut, numéro de 1 à 6, `date_fin ≥ date_debut`. Les dates d'une séquence terminée ne changent plus ; celles des trimestres et de l'année suivent les séquences (`ModifierDatesSequences`).

### niveaux — **ajoutée** (v1.15, décision 067)

Liste commune à la plateforme, modifiée seulement par le Super Admin (page « Niveaux et séries »). Remplie à l'installation avec les niveaux camerounais (`NiveauxEtSeriesSeeder`) ; jamais supprimée : un niveau qui ne sert plus est désactivé.

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| sous_systeme | VARCHAR(20) | | `francophone`, `anglophone` |
| enseignement | VARCHAR(30) | | `maternelle`, `primaire`, `secondaire_general`, `secondaire_technique` |
| libelle | VARCHAR(30) | | `4e`, `Form 1`, `CM2`… |
| cycle | VARCHAR(10) | N | `premier`, `second` (secondaire) |
| ordre | SMALLINT | | Ordre dans l'enseignement (passage en classe supérieure, plus tard) |
| actif | BOOLEAN | défaut 1 | Désactivé : plus proposé aux nouvelles classes |

Unique : `(sous_systeme, enseignement, libelle)`. Une école voit les niveaux de sa section (les deux si `bilingue`) et de son enseignement (tous si `complexe`). La section et l'enseignement d'un niveau ne changent plus après sa création.

### series — **ajoutée** (v1.15, décision 067)

Même principe : `sous_systeme`, `enseignement`, `libelle` (`A`, `C`, `D`, `E`, `TI` ; `Arts`, `Commercial`, `Science`), `actif`. Unique : `(sous_systeme, enseignement, libelle)`. Les séries du technique sont ajoutées par le Super Admin.

### classes — *conservée, reliée à la liste des niveaux* (v1.15)

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, annee_scolaire_id | BIGINT | FK composite | |
| niveau_id | BIGINT | FK | *(v1.15)* → `niveaux` (remplace le texte `niveau`) ; le cycle vient du niveau |
| serie_id | BIGINT | FK N | *(v1.15)* → `series` (remplace le texte `serie`) ; même section et même enseignement que le niveau |
| nom | VARCHAR(50) | | `4e A` |
| nom_actif | VARCHAR(50) | générée | *(v1.15)* `nom` tant que la classe n'est pas à la corbeille |
| salle | VARCHAR(50) | N | Fixe pour l'année (décision 066) |
| capacite | SMALLINT | `CHECK` 1 à 120 | |
| professeur_principal_id | BIGINT | FK composite N | → `professeurs` de la même école *(v1.16)* |
| pp_actif | BIGINT | générée | *(v1.16)* `professeur_principal_id` tant que la classe n'est pas à la corbeille |
| deleted_at | TIMESTAMP | N | |

Unique : `(etablissement_id, annee_scolaire_id, nom_actif)`, *(v1.16)* `(etablissement_id, annee_scolaire_id, pp_actif)` (une classe principale par enseignant et par année) et `(etablissement_id, id)`. Une classe ne change pas d'année ; celles d'une année archivée ne changent plus.

### matieres — *conservée (rattachée à la classe, choix du propriétaire)*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, classe_id | BIGINT | FK composite | |
| code | VARCHAR(20) | | **Ajout** : `MATH`, `FRAN`… regroupe une même matière entre classes pour les statistiques |
| nom | VARCHAR(100) | | |
| coefficient | DECIMAL(4,2) | | |
| groupe | TINYINT | N | Groupe de matières du bulletin (1er, 2e, 3e groupe) |
| ordre_affichage | SMALLINT | | Ordre sur le bulletin |
| deleted_at | TIMESTAMP | N | |

Unique : *(v1.15)* `(classe_id, code_actif)` (code libéré par la corbeille) et `(etablissement_id, id)`. Clé composite `(etablissement_id, classe_id) → classes`. `CHECK` : code de 2 à 6 lettres majuscules, `0 < coefficient ≤ 10`, groupe 1 à 3. L'API accepte un coefficient entier de 1 à 10 (comme l'interface).

### professeurs — *conservée, complétée* (v1.16)

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, utilisateur_id | BIGINT | FK composite | Le compte doit être de la même école (décision 066) |
| civilite | VARCHAR(5) | `CHECK` | *(v1.16)* `M.`, `Mme`, `Mlle` |
| matricule | VARCHAR(30) | N | Unique dans l'école s'il est rempli |
| specialite | VARCHAR(100) | N | Obligatoire dans le formulaire |
| type_contrat | VARCHAR(20) | `CHECK` | `permanent`, `vacataire` |
| heures_par_semaine | TINYINT | `CHECK` 1 à 40 | *(v1.16)* |
| date_embauche | DATE | N | |
| statut | VARCHAR(20) | `CHECK` | `actif`, `inactif` |

Unique : `(etablissement_id, utilisateur_id)`, `(etablissement_id, matricule)`, `(etablissement_id, id)`. Le nom, le téléphone et l'e-mail restent sur le compte : une personne enseignante et parent dans la même école n'a qu'un compte.

### professeur_matieres — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, professeur_id, matiere_id | BIGINT | FK composites | |
| date_debut | DATE | | |
| date_fin | DATE | N | Remplacement en cours d'année |
| attribue_par | BIGINT | FK | |

*(v1.16)* Clés composites vers `professeurs` et `matieres` de la même école. **Une matière n'a qu'un enseignant en cours** : colonne générée `matiere_en_cours` (= `matiere_id` tant que `date_fin` est vide) unique ; `CHECK date_fin ≥ date_debut`. Un remplacement termine l'ancienne affectation le jour même (décision 068).

**Modification :** la colonne « année scolaire » est **retirée** car elle se déduit de `matiere → classe → annee_scolaire`. La stocker en double créerait un risque d'incohérence. L'historique reste complet grâce aux dates.

### emplois_temps — *conservée, simplifiée* (v1.17)

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, classe_id | BIGINT | FK composite | Classe de la même école |
| matiere_id | BIGINT | FK composite | *(v1.17)* `(etablissement_id, classe_id, matiere_id)` → `matieres` : la matière est forcément **de cette classe** |
| jour_semaine | TINYINT | `CHECK` 1 à 6 | 1 = lundi … 6 = samedi |
| heure_debut, heure_fin | TIME | `CHECK` | *(v1.17)* fin après début, entre 06:00 et 20:00 |
| modifie_le | DATETIME | N | *(v1.9)* Dernière modification **annoncée aux parents** (jour, horaire ou matière) |
| changement | VARCHAR(255) | N | *(v1.9)* Ce qui a changé, lu par le parent : ex. « Avant : Mathématiques, lundi 07:30 – 09:30 » |
| deleted_at | TIMESTAMP | N | *(v1.17)* Cours retiré : les appels (lot 3) gardent leur cours |

*(v1.17)* **Colonnes retirées : `professeur_id` et `salle`.** L'enseignant se lit dans `professeur_matieres` (affectation en cours) : un remplacement met l'emploi du temps à jour tout seul, sans risque d'incohérence. La salle est celle de la classe pour toute l'année (décision 066). Index : `(etablissement_id, classe_id, jour_semaine)` ; unique `(etablissement_id, id)`. Les chevauchements (même classe, ou même enseignant la même année, au même moment) sont refusés par l'application sous verrou, aussi quand on confie une matière à un enseignant (décision 069). Deux cours qui se suivent ne se chevauchent pas. Pour cette clé, `matieres` reçoit l'unique `(etablissement_id, classe_id, id)`.

### pauses — **ajoutée** (v1.21, décision 073)

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK | Une pause vaut pour **toutes les classes** de l'école |
| jour_semaine | TINYINT | `CHECK` 1 à 6 | lundi … samedi |
| heure_debut, heure_fin | TIME | `CHECK` fin > début, entre 06:00 et 20:00 | |
| libelle | VARCHAR(50) | défaut `Pause` | ex. « Récréation » |

Unique : `(etablissement_id, jour_semaine, heure_debut)`. Deux pauses du même jour ne se croisent pas, et une pause ne tombe pas sur un cours d'une année en préparation ou en cours (vérifié sous verrou de l'école, le même que pour placer un cours).

## 4.3 Élèves, tuteurs et inscriptions

### tuteurs — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK | |
| utilisateur_id | BIGINT | FK N | Compte de l'espace parent, si créé |
| nom, prenom | VARCHAR(100) | | |
| telephone | VARCHAR(20) | I | *(v1.18)* Unique dans l'école (corbeille exclue, colonne générée `telephone_actif`) : un numéro = une fiche |
| telephone_secondaire, email, profession, adresse | VARCHAR | N | |
| deleted_at | TIMESTAMP | N | |

### eleves — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK | |
| utilisateur_id | BIGINT | FK N | Compte élève **facultatif** (point non confirmé) |
| matricule | VARCHAR(30) | | |
| nom, prenom | VARCHAR(100) | | |
| sexe | CHAR(1) | | `M`, `F` |
| date_naissance | DATE | | |
| lieu_naissance, nationalite | VARCHAR | N | |
| photo_chemin, adresse | VARCHAR | N | |
| informations_medicales | TEXT | N, chiffrée | Donnée sensible |
| statut | VARCHAR(20) | | `actif`, `ancien`, `transfere`, `exclu` — *(v1.20)* suit le dernier départ : transfert → `transfere`, abandon → `ancien`, exclusion → `exclu` |
| motif_suppression | TEXT | N | *(v1.20)* Obligatoire pour supprimer une fiche (créée par erreur) ; refusé tant que l'élève est inscrit |
| supprime_par | BIGINT | FK N | *(v1.20)* Qui a supprimé la fiche |
| deleted_at | TIMESTAMP | N | |

Unique : `(etablissement_id, matricule)`. *(v1.18)* Élèves supprimés compris : un matricule n'est jamais redonné.

### eleve_tuteurs — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, eleve_id, tuteur_id | BIGINT | FK composites | |
| lien | VARCHAR(20) | `CHECK` | *(v1.18)* `pere`, `mere`, `tuteur`, `tutrice`, `oncle`, `tante`, `grand_parent`, `frere_soeur`, `autre` |
| est_principal | BOOLEAN | | |
| acces_espace_parent | BOOLEAN | | |

Unique : `(eleve_id, tuteur_id)`. Un seul tuteur principal par élève (colonne générée, même technique qu'au § 3.3).

### inscriptions — *conservée, complétée* (constat C4)

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, eleve_id, annee_scolaire_id, classe_id | BIGINT | FK composites | `classe_id` = classe actuelle |
| statut_eleve | VARCHAR(20) | | `nouveau`, `ancien`, `redoublant` |
| statut | VARCHAR(20) | I | `en_attente`, `active`, `transferee`, `abandon`, `exclue`, `terminee` |
| date_inscription | DATE | | |
| date_sortie, motif_sortie | | N | |
| decision_fin_annee | VARCHAR(20) | N | `admis`, `redouble`, `exclu` — *(v1.20)* prise pendant l'année active, figée une fois l'élève réinscrit ; `exclu` empêche la réinscription |
| inscrit_par | BIGINT | FK | |
| sortie_par | BIGINT | FK N | *(v1.20)* Qui a enregistré le départ |

Unique : `(eleve_id, annee_scolaire_id)`. *(v1.19)* La classe est forcément de l'année de l'inscription : clé composite `(etablissement_id, annee_scolaire_id, classe_id)` → `classes` (unique `uq_classes_etab_annee_id`). `CHECK` sur `statut_eleve`, `statut`, `decision_fin_annee` et `date_sortie ≥ date_inscription`. Le nombre d'élèves en cours (`en_attente`, `active`) ne dépasse jamais la capacité de la classe : vérifié sous verrou de la classe à l'inscription, et la capacité ne peut pas descendre sous ce nombre.

### changements_classe — **ajoutée** (constat C4)
`etablissement_id`, `inscription_id`, `ancienne_classe_id`, `nouvelle_classe_id` (FK composites), `date_effet` DATE, `motif` TEXT, `effectue_par` FK.

*(v1.20)* Créée avec `annee_scolaire_id` : l'inscription et les deux classes sont forcément de cette année (clés composites vers `(etablissement_id, annee_scolaire_id, id)` de `inscriptions` et de `classes`), et les deux classes sont différentes (`CHECK`). Le changement respecte la capacité de la nouvelle classe et ne se date ni avant l'inscription ni avant le changement précédent.

## 4.4 Évaluations, notes et bulletins

### evaluations — *conservée, circuit de validation ajouté* (§ 3.5)

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, matiere_id, periode_id | BIGINT | FK composites | `periode_id` = séquence |
| type | VARCHAR(20) | | `interrogation`, `devoir`, `composition`, `examen`, `autre` |
| libelle | VARCHAR(100) | | |
| date_evaluation | DATE | | |
| note_sur | DECIMAL(5,2) | défaut 20 | Barème |
| poids | DECIMAL(4,2) | défaut 1 | Poids dans la moyenne de séquence |
| statut | VARCHAR(20) | I | `brouillon`, `soumise`, `validee`, `rejetee`, `verrouillee` |
| cree_par, soumise_par, validee_par | BIGINT | FK N | |
| soumise_at, validee_at | TIMESTAMP | N | |
| motif_rejet | TEXT | N | |

### notes — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, evaluation_id, inscription_id | BIGINT | FK composites | |
| valeur | DECIMAL(5,2) | N | Entre 0 et `note_sur` |
| statut | VARCHAR(20) | | `saisie`, `absent`, `dispense` |
| appreciation | VARCHAR(255) | N | |
| saisie_par, modifie_par | BIGINT | FK | |

Unique : `(evaluation_id, inscription_id)`.

### historique_notes — **ajoutée** (constat C5)
`etablissement_id`, `note_id` FK, `ancienne_valeur`, `nouvelle_valeur` DECIMAL(5,2) N, `ancien_statut`, `nouveau_statut`, `motif` TEXT, `modifie_par` FK, `created_at`. Table en **ajout seul** : jamais modifiée ni supprimée.

### bulletins — *conservée, versionnée* (constat C6)

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, inscription_id, periode_id | BIGINT | FK composites | **Trimestre uniquement** (v1.1, décision 033) |
| classe_id | BIGINT | FK | Classe au moment de la génération |
| version | SMALLINT | | 1, 2, 3… |
| statut | VARCHAR(20) | | `brouillon`, `publie`, `remplace`, `annule` |
| moyenne_generale | DECIMAL(5,2) | N | |
| rang, effectif_classe | SMALLINT | N | |
| moyenne_classe, moyenne_premier, moyenne_dernier | DECIMAL(5,2) | N | |
| moyenne_annuelle | DECIMAL(5,2) | N | *(v1.1)* 3e trimestre seulement |
| rang_annuel | SMALLINT | N | *(v1.1)* 3e trimestre seulement |
| modele_bulletin_id | BIGINT | FK | *(v1.1)* Version du modèle utilisée, jamais modifiée après publication |
| appreciation, decision | VARCHAR | N | |
| observation_professeur_principal | TEXT | N | |
| fichier_chemin | VARCHAR(255) | N | PDF sur disque privé |
| empreinte_sha256 | CHAR(64) | N | |
| genere_par | BIGINT | FK | |
| genere_at, publie_at | TIMESTAMP | N | |
| remplace_par_id | BIGINT | FK N | → nouvelle version |

Unique : `(inscription_id, periode_id, version)`.

> **v1.28 — décision 083.** `notes.statut` ne vaut plus que `saisie` (règle `chk_notes_statut` : une valeur ≥ 0 obligatoire) ; « absent » et « dispense » n'existent plus (les anciennes lignes de `historique_notes` restent). `periodes_scolaires` reçoit `saisie_par` (`sequence` ou `trimestre`, sur la ligne du trimestre seulement), `saisie_debut` et `saisie_fin` (les deux ensemble ou aucun ; début ≤ fin) : dates de saisie des notes, fermeture automatique le soir du dernier jour.

> **v1.29 — décision 083 (parties 3 et 4).** `notes` reçoit `envoyee_at` (date d'envoi à l'administration ; une note envoyée est bloquée pour l'enseignant), `envoyee_par` (→ `utilisateurs`, vide si l'envoi vient de la fermeture automatique) et `zero_automatique` (0 mis par la fermeture de nuit ; repasse à faux si la note est corrigée). Les notes des évaluations déjà soumises sont marquées envoyées à la mise à jour.

> **v1.27 — ce qui est réellement créé (décision 082).** Colonnes ci-dessus, sauf `observation_professeur_principal` et `genere_at` ; en plus : `ex_aequo`, `taux_reussite`, `total_coefficients`, `appreciation_par`, `publie_par`, `empreinte_calcul`, `moyennes_trimestres` (JSON). Uniques `uq_bulletins_un_brouillon` et `uq_bulletins_un_publie` (colonnes générées). `bulletin_lignes` : une ligne par matière, unique `(bulletin_id, matiere_id)`, supprimée avec son brouillon ; une matière déjà utilisée par un bulletin ne peut pas être supprimée.

### bulletin_lignes — **ajoutée** (constat C6)
`bulletin_id` FK, `matiere_id` FK, `matiere_nom` (copie), `professeur_nom` (copie), `groupe` (copie), `coefficient`, `notes_sequences` (JSON, les 2 notes du trimestre), `moyenne`, `total_pondere`, `rang_matiere`, `moyenne_classe`, `note_min`, `note_max`, `appreciation`. Copie figée : un bulletin publié ne change jamais.

### modeles_bulletin — **ajoutée** (v1.1, décisions 034-035) · **créée sous une autre forme en v1.26 (décision 081)**

> **v1.26 — ce qui est réellement créé.** Le bulletin d'une école n'est plus réglé par l'école : le Super Admin importe le bulletin de l'école (page « Bulletins des écoles »), le serveur le lit avec Tesseract (sans intelligence artificielle) et note où écrire chaque donnée. Colonnes créées : `etablissement_id`, `version` (unique par école), `fichier_chemin`, `fichier_nom`, `fichier_type` (`pdf`, `png`, `jpg`), `fichier_taille`, `fond_chemin`, `rendu_chemin`, `largeur`, `hauteur` (pixels), `zones` (JSON : `champs` nom, matricule, classe, année, effectif, moyenne, rang, appréciation ; `tableau` colonnes matière, note, coef et lignes ; `trouves`, `manquants`), `statut` (`a_valider`, `lecture_incomplete`, `valide`, `remplace`), `importe_par`, `valide_par`, `valide_at`. Contraintes : une seule version `valide` par école (`marqueur_valide`), `valide_at` rempli si et seulement si le statut est `valide` ou `remplace`. Les fichiers sont privés : `etablissements/{id}/modeles_bulletin/…`. Le tableau ci-dessous (réglages par l'école) reste la proposition de la v1.1, **non créée**.


Partie fixe du bulletin, réglée par l'administrateur dans la page « Modèle de bulletin ». Chaque enregistrement crée une **nouvelle version** ; les anciennes restent (jamais modifiées ni supprimées).

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id | BIGINT | FK | Chaque école a son modèle |
| version | SMALLINT | | 1, 2, 3… |
| actif | BOOLEAN | | Une seule version active par école (colonne générée + unique, comme l'année active § 3.3) |
| titre | VARCHAR(100) | | « Bulletin de notes » ; le système ajoute « du 1er trimestre »… |
| entete | JSON | | Pays, devise, ministère, délégations régionale et départementale, en français et en anglais |
| logo_position | VARCHAR(10) | | `gauche`, `centre`, `droite` |
| colonnes | JSON | | Colonnes affichées : enseignant, notes des séquences, total, rang, moyenne de classe, min–max, appréciation |
| regrouper_matieres | BOOLEAN | | Groupes 1, 2, 3 avec sous-totaux |
| afficher_photo, afficher_assiduite | BOOLEAN | | |
| distinctions | JSON | | Ex. `[{"libelle":"Tableau d'honneur","min":12}, …]` |
| titre_visa_parent, titre_professeur_principal | VARCHAR(60) | | Titres des cases de signature |
| pied_page | VARCHAR(150) | N | « Aucun duplicata ne sera délivré » |
| cree_par | BIGINT | FK | Administrateur qui a enregistré cette version |
| created_at | TIMESTAMP | | |

Unique : `(etablissement_id, version)`. Seul l'administrateur de l'école peut créer une version ; chaque enregistrement est aussi noté dans le journal d'activités.

## 4.5 Caisse, paiements et remboursements

### frais_scolaires — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, annee_scolaire_id | BIGINT | FK composites | |
| classe_id | BIGINT | FK N | `NULL` = toutes les classes |
| type | VARCHAR(20) | | `inscription`, `scolarite`, `examen`, `dossier`, `ape`, `autre` |
| libelle | VARCHAR(150) | | |
| montant_total | BIGINT UNSIGNED | | FCFA |
| obligatoire | BOOLEAN | | |

### echeances_paiement — *conservée*
`etablissement_id`, `frais_scolaire_id` FK, `numero_tranche` TINYINT, `libelle` (« 1re tranche »), `montant` BIGINT UNSIGNED, `date_limite` DATE. Unique : `(frais_scolaire_id, numero_tranche)`. Règle : la somme des échéances = `montant_total` du frais.

### categories_depenses — *conservée*
`etablissement_id`, `code`, `nom`, `statut`. Unique : `(etablissement_id, code)`.

### modes_paiement — *conservée*
`etablissement_id` (N = mode de la plateforme), `code` (`especes`, `mtn_momo`, `orange_money`, `banque`, `autre`), `libelle`, `nature` (`especes`/`electronique`), `actif`.

### transactions — *conservée, journal financier central*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, annee_scolaire_id | BIGINT | FK composites | |
| numero | VARCHAR(30) | | Numéro séquentiel par école |
| type | VARCHAR(20) | I | `recette`, `depense`, `remboursement`, `ajustement`, `annulation` |
| sens | VARCHAR(10) | | `entree` ou `sortie` |
| montant | BIGINT UNSIGNED | | FCFA, toujours positif |
| mode_paiement_id | BIGINT | FK | |
| categorie_depense_id | BIGINT | FK N | Pour les dépenses |
| reference_externe | VARCHAR(100) | N | N° de transaction Mobile Money / bancaire |
| date_operation | DATETIME | I | |
| libelle, motif | VARCHAR / TEXT | | |
| statut | VARCHAR(20) | | `validee`, `annulee` |
| transaction_origine_id | BIGINT | FK N | Lien vers l'écriture corrigée ou annulée |
| cloture_caisse_id | BIGINT | FK N | |
| effectue_par | BIGINT | FK I | |

Uniques : `(etablissement_id, numero)` et `(etablissement_id, mode_paiement_id, reference_externe)`.

### paiements — *conservée*
`etablissement_id`, `transaction_id` FK **U**, `inscription_id` FK, `montant`, `payeur_nom`, `payeur_telephone`.

### paiement_echeances — **ajoutée** (constat C7)
`paiement_id` FK, `echeance_id` FK, `montant_affecte` BIGINT UNSIGNED. Unique : `(paiement_id, echeance_id)`.

### demandes_remboursement — *conservée*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, inscription_id | BIGINT | FK composites | Élève concerné |
| paiement_id | BIGINT | FK N | Paiement remboursé |
| montant | BIGINT UNSIGNED | | |
| motif | TEXT | | |
| statut | VARCHAR(20) | I | `en_attente`, `approuvee`, `refusee`, `executee`, `annulee` |
| demandee_par | BIGINT | FK | Secrétaire |
| decidee_par, decidee_at, commentaire_decision | | N | Administrateur |
| executee_par, executee_at | | N | |
| transaction_id | BIGINT | FK N | Renseigné **uniquement** après approbation |

### recus — *conservée*
`etablissement_id`, `paiement_id` FK, `numero` (unique par école, séquentiel), `fichier_chemin`, `empreinte_sha256`, `emis_par`, `emis_at`, `nombre_reimpressions`, `statut` (`valide`, `annule`).

### clotures_caisse — *conservée*

| Colonne | Type | Note |
|---|---|---|
| etablissement_id | BIGINT | |
| periode_debut, periode_fin | DATETIME | |
| solde_ouverture_especes, total_entrees_especes, total_sorties_especes, solde_theorique_especes, solde_reel_especes, ecart_especes | BIGINT | Espèces |
| solde_ouverture_electronique, total_entrees_electronique, total_sorties_electronique, solde_theorique_electronique, solde_reel_electronique, ecart_electronique | BIGINT | Mobile Money / banque |
| statut | VARCHAR(20) | `brouillon`, `validee` |
| cloturee_par, validee_par | BIGINT | |
| observations | TEXT | |

Les paramètres détaillés de clôture (fréquence, droits) restent ceux de la conception de la caisse.

### justificatifs — *conservée*
`etablissement_id`, `justifiable_type` + `justifiable_id` (lien vers transaction, demande, absence…), `nom_original`, `chemin`, `type_mime`, `taille_octets`, `empreinte_sha256`, `televerse_par`.

### historique_transactions — *conservée*
`etablissement_id`, `transaction_id` FK, `action` (`creation`, `annulation`, `correction`, `cloture`), `etat_avant` JSON N, `etat_apres` JSON, `motif`, `effectue_par`, `created_at`. Ajout seul.

### compteurs — **ajoutée** (constat C8)
`etablissement_id`, `cle` (`recu`, `transaction`, `matricule`), `annee_scolaire_id` N, `valeur` BIGINT. Unique : `(etablissement_id, cle, annee_scolaire_id)`. Garantit des numéros uniques et sans trou, même avec plusieurs secrétaires en même temps.

## 4.6 Vie scolaire

### absences_retards — *conservée, incluse (décision du 24/11/2026)*

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| etablissement_id, inscription_id | BIGINT | FK composites | |
| type | VARCHAR(10) | | `absence`, `retard` |
| date_absence | DATE | I | |
| heure_debut, heure_fin | TIME | N | |
| duree_minutes | SMALLINT | N | |
| matiere_id, emploi_temps_id | BIGINT | FK N | |
| motif | TEXT | N | |
| statut | VARCHAR(20) | | `non_justifiee`, `en_attente`, `justifiee`. *(v1.9)* `en_attente` = une justification du parent attend la secrétaire (`justifications_absences`) |
| signale_par, traite_par | BIGINT | FK | |
| appel_signalement_id | BIGINT | FK N, U | *(v1.2)* Signalement d'origine quand l'absence vient de l'appel d'un enseignant ; vide si la secrétaire l'a saisie elle-même |
| deleted_at | TIMESTAMP | N | *(v1.2)* Suppression logique : quand l'enseignant corrige son appel et que l'élève redevient présent, l'absence est retirée mais reste visible et restaurable par l'administrateur |

### appels — **ajoutée** (v1.2, décision 038)

Un appel par cours de l'emploi du temps et par date. Il est fait par l'enseignant du cours.

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| id | BIGINT | PK | |
| etablissement_id | BIGINT | FK | Isolation de l'école (comme toutes les tables) |
| emploi_temps_id | BIGINT | FK composite | Le cours (classe, matière, horaire, salle) |
| date_cours | DATE | I | |
| professeur_id | BIGINT | FK composite | Enseignant qui a fait l'appel |
| effectif | SMALLINT | | Nombre d'élèves inscrits au moment de l'appel |
| valide_le | DATETIME | | Heure **du serveur** à la validation |
| corrige_le | DATETIME | N | Dernière correction (le jour même seulement) |
| created_at, updated_at | TIMESTAMP | | |

Contrainte unique : `(etablissement_id, emploi_temps_id, date_cours)`, donc un seul appel par cours et par jour. Index : `(etablissement_id, date_cours)` pour la page de la secrétaire.

Règles vérifiées par le serveur : seul l'enseignant du cours crée ou corrige l'appel ; création à partir de l'heure de début du cours ; correction jusqu'à la fin de la journée ; aucun appel pour une date future. Chaque création et correction est écrite dans `journal_activites`.

### appel_signalements — **ajoutée** (v1.2, décision 038)

Les élèves absents ou en retard pendant un appel. Les présents ne sont pas enregistrés : ce sont les inscrits de la classe moins les signalés (ce qui évite une ligne par élève et par cours).

| Colonne | Type | Contraintes | Note |
|---|---|---|---|
| id | BIGINT | PK | |
| etablissement_id | BIGINT | FK | |
| appel_id | BIGINT | FK composite | |
| inscription_id | BIGINT | FK composite | L'élève, dans sa classe de l'année |
| statut | VARCHAR(10) | | `absent`, `retard` |
| minutes_retard | SMALLINT | N | Seulement pour un retard |

Contrainte unique : `(appel_id, inscription_id)`. Chaque signalement crée ou met à jour une ligne de `absences_retards` (`appel_signalement_id`), que la secrétaire justifie.

## 4.7 Notifications et traçabilité

### notifications — *conservée, format Laravel, complétée en v1.4*

Le format natif de Laravel est gardé (`id` UUID, `type`, `notifiable_type`, `notifiable_id`, `data` JSON, `read_at`) : **une ligne par destinataire**, ce qui donne à chacun son propre « lu / non lu ». Pour les notifications du Super Admin, des colonnes sont ajoutées afin que les filtres de la page « Notifications » restent rapides (on ne filtre pas dans le JSON).

| Colonne | Type | Note |
|---|---|---|
| id | UUID | Clé Laravel. Numéro lisible `NOT-AAAA-NNNN` dans `data` (table `compteurs`) |
| etablissement_id | BIGINT FK N | École concernée ; `NULL` = toute la plateforme |
| type | VARCHAR(80) | Classe Laravel, ex. `PaiementAVerifier`, `SauvegardeEchouee`, `DemandeRecue` |
| notifiable_type, notifiable_id | | Destinataire (un Super Admin, un administrateur d'école…) |
| categorie | VARCHAR(20) **ajoutée** | `financier`, `securite`, `technique`, `ia`, `commercial`, `systeme` |
| priorite | VARCHAR(10) **ajoutée** | `critique`, `haute`, `normale`, `info` |
| sujet_type, sujet_id | VARCHAR(60), BIGINT N **ajoutées** | Objet concerné (paiement, demande, sauvegarde, compte…), pour la fermeture automatique |
| lien | VARCHAR(255) N **ajoutée** | Page où faire l'action |
| data | JSON | Titre, message, libellé du bouton, valeurs affichées |
| read_at | DATETIME N | Lue |
| archivee_le | DATETIME N **ajoutée** | Archivée (jamais supprimée avant la durée de conservation) |
| traitee_le, traitee_par, resultat | DATETIME N, BIGINT FK N, VARCHAR(120) N **ajoutées** | Fermée d'elle-même quand l'action est faite ailleurs (paiement confirmé, demande acceptée…) |
| created_at | DATETIME | |

Index : `(notifiable_type, notifiable_id, archivee_le, read_at)` pour la pastille « non lues », `(categorie, priorite, created_at)` pour les filtres, `(sujet_type, sujet_id)` pour la fermeture automatique. Quand un paiement est confirmé ou une demande acceptée, le serveur ferme **dans la même transaction** les notifications ouvertes de cet objet.

**Construite au lot 6 (décision 089), version simple pour les écoles** : `id` UUID, `etablissement_id` (filtre de l'école), `utilisateur_id` (destinataire, à la place de `notifiable_type/id`), `type` (ex. `absence`, `paiement_recu`), `categorie` (`absences`, `notes`, `paiements`, `informations`), `titre`, `texte`, `lien`, `sujet_type/sujet_id`, `lue_le` (à la place de `read_at`), `archivee_le`, `created_at`. Index `(etablissement_id, utilisateur_id, archivee_le, lue_le)` pour la pastille. Pas encore : `priorite`, `traitee_*` (servent au Super Admin, plus tard). Les choix de chaque personne sont dans `utilisateurs.preferences_notifications` (JSON). Les téléphones autorisés sont dans `push_subscriptions` (paquet Web Push).

### notification_envois — **ajoutée** (v1.4)

*Pas créée au lot 6 : les essais et les échecs d'envoi sont gérés par la file Laravel (`jobs`, `failed_jobs`). Elle viendra avec le SMS.*

Chaque envoi d'une notification **hors de l'application** (e-mail, SMS). Les envois partent par la file Laravel (`jobs`) ; un SMS bloqué (crédit épuisé, réseau) reste `en_attente` ou `echoue` et repart automatiquement quand l'intégration revient.

| Colonne | Type | Note |
|---|---|---|
| notification_id | UUID FK | Vers `notifications` |
| canal | VARCHAR(10) | `email`, `sms` |
| destinataire | VARCHAR(120) | Adresse ou numéro, **affiché masqué** à l'écran |
| statut | VARCHAR(12) | `en_attente`, `envoye`, `echoue` |
| tentatives | TINYINT | 3 essais au maximum avant `echoue` |
| erreur | VARCHAR(255) N | Ex. « crédit SMS épuisé » |
| integration_id | BIGINT FK N | Service utilisé (`integrations`) |
| envoye_le | DATETIME N | |
| created_at | DATETIME | |

Les règles « qui reçoit quoi » (canaux par catégorie et priorité minimale pour l'e-mail et le SMS) sont dans `configurations_plateforme` (clé `regles_notifications`), modifiables dans « Paramètres ».

### journal_activites — *conservée*
`etablissement_id` N, `utilisateur_id` N, `action` (`creation`, `modification`, `suppression`, `restauration`, `approbation`, `desactivation`, `connexion`…), `sujet_type`, `sujet_id`, `description`, `proprietes` JSON (avant/après), `adresse_ip`, `navigateur`, `created_at`. Ajout seul ; index `(etablissement_id, created_at)`.

## 4.8 Abonnements de la plateforme et paiements des écoles — *complétée en v1.3*

Ces tables servent au module commercial de Franck School : ce que **chaque école paie à la plateforme** (à ne pas confondre avec la caisse de l'école, § 4.5, où les parents paient l'école). Elles n'ont **pas** de filtre global par école : seul le Super Administrateur les lit et les modifie, et l'école ne voit que ses propres abonnements et reçus.

### plans_abonnements — *conservée, corrigée* (décisions 040, 042, 045)

| Colonne | Type | Note |
|---|---|---|
| code | VARCHAR(30) U | `essentiel`, `etablissement`, `premium` |
| nom | VARCHAR(80) | Nom affiché |
| prix_mensuel | BIGINT N | FCFA. `NULL` = **sur devis** (Premium) |
| base_interne_devis | BIGINT N | Base de calcul d'un devis, visible du seul Super Admin (100 000 FCFA pour Premium) |
| personnes_min, personnes_max | INT, INT N | Tranche de taille (élèves + personnel). `personnes_max` `NULL` = sans limite |
| modules | JSON | Fonctions ouvertes : `caisse`, `secretaires`, `parents`, `paiement_en_ligne`, `presences`, `emploi_du_temps`, `ia`… |
| actif | BOOLEAN | Une formule retirée reste liée aux anciens abonnements |
| ordre | TINYINT | Ordre d'affichage |

Colonne **retirée** : `prix_annuel` (remplacé par les réductions par durée ci-dessous). Les colonnes `limite_eleves` et `limite_utilisateurs` sont remplacées par la tranche `personnes_min` / `personnes_max`.

Les **réglages communs à toutes les formules** sont rangés dans `configurations_plateforme` (une ligne par clé), modifiables par le Super Admin et notés au journal :
`reduction_3_mois` (5 %), `reduction_6_mois` (10 %), `reduction_12_mois` (15 %), `mois_offerts_12_mois` (1), `duree_essai_jours` (30), `rappels_avant_echeance_jours` ([15, 7, 1]), `delai_grace_jours` (15).

### abonnements — *conservée, complétée*

| Colonne | Type | Note |
|---|---|---|
| etablissement_id | BIGINT FK | |
| plan_id | BIGINT FK | |
| statut | VARCHAR(20) | `essai`, `en_attente_paiement`, `actif`, `grace`, `expire`, `suspendu`, `resilie` |
| duree_mois | TINYINT N | 1, 3, 6 ou 12 ; `NULL` pendant l'essai |
| mois_offerts | TINYINT | 0 ou 1 |
| montant | BIGINT | Prix figé au moment de la souscription (l'école garde son prix jusqu'à l'échéance, décision 045) |
| date_debut, date_fin | DATE | |
| est_essai | BOOLEAN | Un seul essai par école |
| abonnement_precedent_id | BIGINT FK N | Renouvellement : lien vers la période précédente |
| renouvellement_auto | BOOLEAN | |
| cree_par | BIGINT FK | |

Un renouvellement crée une **nouvelle ligne** en `en_attente_paiement` ; elle passe à `actif` quand son paiement est confirmé. Rien n'est supprimé à l'expiration.

### paiements_abonnements — *conservée, complétée* (cahier Super Admin, section 6)

| Colonne | Type | Note |
|---|---|---|
| numero | VARCHAR(20) U | Référence Franck School, ex. `PAY-2026-0148`, tirée de `compteurs` (sans trou) |
| etablissement_id | BIGINT FK | |
| abonnement_id | BIGINT FK N | Abonnement payé. `NULL` tant qu'un paiement reçu n'est pas rattaché |
| type | VARCHAR(30) | `souscription`, `renouvellement`, `changement_formule` |
| plan_id | BIGINT FK | Formule payée |
| duree_mois | TINYINT | |
| periode_debut, periode_fin | DATE | Période couverte |
| montant_attendu | BIGINT | Calculé depuis la formule, la durée et les réductions |
| montant | BIGINT | Montant réellement reçu (FCFA) |
| mode | VARCHAR(20) | `mtn_momo`, `orange_money`, `virement`, `especes`, `autre` |
| reference_externe | VARCHAR(80) N | Référence de l'opérateur, du virement ou du reçu papier |
| telephone_payeur | VARCHAR(20) N | Stocké **masqué** (`+237 6 77 •• •• 56`) |
| date_paiement | DATETIME | |
| statut | VARCHAR(20) | `en_attente`, `a_verifier`, `confirme`, `rejete`, `echoue` |
| raison_verification | VARCHAR(40) N | `montant_different`, `justificatif_manquant`, `reference_inconnue` |
| raison_echec | VARCHAR(150) N | Message de l'opérateur, ex. « solde insuffisant » |
| justificatif_id | BIGINT FK N | Vers `justificatifs` (même table que la caisse) |
| source | VARCHAR(20) | `operateur` (reçu automatiquement) ou `manuel` (saisi par le Super Admin) |
| saisi_par | BIGINT FK N | Auteur d'un paiement manuel |
| traite_par | BIGINT FK N | Qui a confirmé ou rejeté |
| traite_le | DATETIME N | |
| motif_traitement | VARCHAR(255) N | **Obligatoire** pour toute confirmation ou tout rejet manuel |
| recu_envoye_le | DATETIME N | Reçu envoyé au responsable de l'école |

Contraintes :
- `UNIQUE (mode, reference_externe)` : une même référence ne peut être enregistrée **qu'une seule fois** (pas de double traitement).
- Un paiement `confirme` ou `rejete` n'est **plus jamais modifié** ; une erreur se corrige par une nouvelle écriture, comme dans la caisse.
- La confirmation se fait dans une **transaction SQL** avec verrou sur la ligne (`SELECT … FOR UPDATE`) : le paiement passe à `confirme` et l'abonnement lié à `actif` en une seule opération.

Index : `(statut, date_paiement)`, `(etablissement_id, date_paiement)`, `(mode, date_paiement)` pour les filtres de la page et le calcul des revenus.

### paiement_abonnement_evenements — **ajoutée** (v1.3)

Historique de chaque paiement, affiché dans la fiche. **Ajout seul**, jamais modifiée.

| Colonne | Type | Note |
|---|---|---|
| paiement_id | BIGINT FK | Vers `paiements_abonnements` |
| evenement | VARCHAR(30) | `recu`, `rattache`, `mis_a_verifier`, `justificatif_ajoute`, `confirme`, `rejete`, `echoue`, `recu_envoye` |
| statut_avant, statut_apres | VARCHAR(20) N | |
| detail | VARCHAR(255) N | Ex. « montant différent : attendu 142 500, reçu 140 000 » |
| effectue_par | BIGINT FK N | `NULL` = action automatique (message d'un opérateur) |
| created_at | DATETIME | |

### notifications_prestataires — **ajoutée** (v1.3)

Chaque message envoyé automatiquement par MTN MoMo, Orange Money ou l'agrégateur choisi (webhook) est d'abord enregistré ici, **avant** tout traitement.

| Colonne | Type | Note |
|---|---|---|
| prestataire | VARCHAR(30) | `mtn_momo`, `orange_money`, ou le nom de l'agrégateur |
| identifiant_externe | VARCHAR(120) | Identifiant unique du message chez le prestataire |
| reference_externe | VARCHAR(80) N | Référence de l'opération payée |
| contenu | JSON | Message reçu, tel quel |
| signature_valide | BOOLEAN | Signature vérifiée avec la clé secrète du prestataire (gardée sur le serveur) |
| statut_traitement | VARCHAR(20) | `recu`, `traite`, `ignore_doublon`, `erreur` |
| paiement_id | BIGINT FK N | Paiement créé ou mis à jour |
| erreur | TEXT N | |
| recu_le, traite_le | DATETIME, DATETIME N | |

Contrainte : `UNIQUE (prestataire, identifiant_externe)`. Si un opérateur envoie deux fois le même message, le second est noté `ignore_doublon` et **ne confirme rien** (traitement idempotent, exigé par le cahier). Le traitement se fait dans une file Laravel (`jobs`), pas pendant la réception.

### historique_abonnements — *conservée*

| Table | Colonnes principales |
|---|---|
| historique_abonnements | `etablissement_id`, `abonnement_id`, `ancien_plan_id`, `nouveau_plan_id`, `ancien_statut`, `nouveau_statut`, `motif`, `effectue_par`, `created_at` |

### configurations_plateforme — *conservée, complétée en v1.4*

Une ligne par réglage : on ajoute un réglage **sans changer la structure de la table**.

| Colonne | Type | Note |
|---|---|---|
| cle | VARCHAR(80) U | Ex. `securite.tentatives_avant_blocage` |
| valeur | JSON | Nombre, texte, booléen ou liste |
| rubrique | VARCHAR(30) **ajoutée** | `general`, `regional`, `notifications`, `securite`, `conservation`, `options`, `formules`, `ia` |
| type | VARCHAR(12) **ajoutée** | `texte`, `nombre`, `booleen`, `liste`, `image` : le serveur vérifie la valeur avant d'enregistrer |
| sensible | BOOLEAN **ajoutée** | Changement soumis à un **motif et au mot de passe** du Super Admin |
| description | VARCHAR(255) | |
| modifie_par, updated_at | BIGINT FK, DATETIME | |

Contenu : les réglages des formules (ci-dessus) ; ceux de l'IA (décision 044) ; et, depuis la v1.4, ceux de la page « Paramètres » : identité et coordonnées (nom, logo, NIU…), réglages régionaux (langue, fuseau, format de date, devise), règles d'envoi des notifications et expéditeur des e-mails, sécurité (double vérification, tentatives avant blocage, déconnexion après inactivité, longueur et renouvellement des mots de passe), durées de conservation (journaux, connexions, sauvegardes, notifications archivées) et options activables (mode maintenance, inscriptions en ligne, essai, paiement en ligne des parents, assistant IA, espace parents).

Chaque changement est noté dans `journal_activites` avec l'ancienne et la nouvelle valeur (`proprietes`), le motif et l'adresse IP : **aucune table d'historique en plus**. Sont sensibles : double vérification, tentatives avant blocage, longueur des mots de passe, conservation des journaux et des sauvegardes, mode maintenance, paiement en ligne des parents.

### modeles_emails — **ajoutée** (v1.4)

Textes des e-mails envoyés automatiquement aux écoles, modifiables par le Super Admin avec un aperçu.

| Colonne | Type | Note |
|---|---|---|
| cle | VARCHAR(40) U | `bienvenue`, `rappel_echeance`, `recu_paiement`, `paiement_rejete`… |
| nom | VARCHAR(80) | Nom affiché |
| objet | VARCHAR(200) | Peut contenir des mots remplacés, ex. `{{ecole}}` |
| corps | TEXT | Texte de l'e-mail |
| variables | JSON | Mots autorisés ; le serveur refuse un mot inconnu |
| langue | CHAR(2) | `fr` ou `en` (une ligne par langue) |
| actif | BOOLEAN | |
| modifie_par, updated_at | BIGINT FK N, DATETIME | |

Le texte d'origine est fourni par l'application : « Texte d'origine » le remet à tout moment.

### integrations — **ajoutée** (v1.4)

Services extérieurs utilisés par la plateforme et leur état réel, vérifié toutes les 15 minutes par une tâche planifiée.

| Colonne | Type | Note |
|---|---|---|
| code | VARCHAR(30) U | `mtn_momo`, `orange_money`, `smtp`, `sms`, `stockage_sauvegardes`, `ia` |
| nom | VARCHAR(80) | |
| mode | VARCHAR(12) N | `production` ou `test` |
| etat | VARCHAR(12) | `connectee`, `alerte`, `erreur`, `desactivee` |
| message_etat | VARCHAR(120) N | Ex. « crédit épuisé », « presque plein » |
| configuration | JSON | Réglages **non secrets** (serveur, adresse de retour, expéditeur…) |
| cle_chiffree | TEXT N | Clé ou mot de passe, **chiffré par Laravel**, jamais renvoyé au navigateur |
| cle_fin | CHAR(4) N | 4 derniers caractères, seuls visibles à l'écran |
| credit | INT N | Crédit restant (SMS) |
| verifiee_le, derniere_erreur_le | DATETIME N | |
| modifie_par, updated_at | BIGINT FK N, DATETIME | |

Le remplacement d'une clé exige un motif et le mot de passe du Super Admin, puis un test automatique ; il est noté au journal sans jamais écrire la clé. Une intégration en `erreur` crée une notification de catégorie « technique ».

### Calcul des revenus (page « Paiements et revenus »)

Les revenus ne sont **pas stockés** : ils se calculent à partir des paiements `confirme` (par mois de `date_paiement`, par `plan_id`, par `etablissement_id`, par `mode`). Le revenu mensuel récurrent se calcule à partir des abonnements `actif` (montant ÷ durée en mois). Les paiements perdus sont les paiements `echoue` et `rejete` non suivis d'un paiement confirmé pour la même période.

## 4.9 Tables techniques Laravel — *ajoutées* (constat C9)

`sessions`, `password_reset_tokens`, `personal_access_tokens` (connexion API de React via Sanctum), `cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs` (génération des PDF en arrière-plan). Elles sont créées automatiquement par Laravel.

## 4.10 Intelligence artificielle — *ajoutée en v1.4* (décisions 044, 046 et 048)

Une seule IA pour toutes les écoles (DeepSeek), utilisée par les secrétaires et le Super Admin. Le modèle, l'interrupteur général et le seuil d'alerte du crédit sont dans `configurations_plateforme` (rubrique `ia`) ; la clé est dans `integrations` (code `ia`).

### ia_acces — **ajoutée** (v1.4)

Droits de chaque école sur l'IA (une ligne par école).

| Colonne | Type | Note |
|---|---|---|
| etablissement_id | BIGINT FK U | |
| actif | BOOLEAN | |
| quota | SMALLINT | 15 par défaut |
| periode | VARCHAR(8) | `jour` ou `semaine` |
| essai_jusquau | DATE N | Essai gratuit (offres 1 et 2), un seul par école |
| seuil_alerte_fcfa, seuil_ralentissement_fcfa | INT | Coût du mois : 1 500 et 2 500 FCFA par défaut |
| motif | VARCHAR(255) N | Motif du dernier changement |
| modifie_par, updated_at | BIGINT FK N, DATETIME | |

### ia_demandes — **ajoutée** (v1.4)

Chaque demande **confirmée** (une demande annulée n'est pas enregistrée et n'est pas décomptée).

| Colonne | Type | Note |
|---|---|---|
| etablissement_id | BIGINT FK N | `NULL` = demande du Super Admin (hors quota) |
| utilisateur_id | BIGINT FK | Secrétaire ou Super Admin |
| modele | VARCHAR(40) | Modèle léger ou Pro |
| action | VARCHAR(80) | Ce que l'IA a fait (résumé, sans données personnelles) |
| statut | VARCHAR(12) | `reussie`, `echouee` (une demande échouée n'est pas décomptée) |
| jetons_entree, jetons_sortie | INT | |
| cout_fcfa | DECIMAL(10,2) | |
| duree_ms | INT | Temps de réponse, pour les alertes de lenteur |
| created_at | DATETIME | |

Index `(etablissement_id, created_at)` pour le quota du jour ou de la semaine et le coût du mois. Les noms des élèves et des parents sont remplacés par des codes **avant** l'envoi à DeepSeek ; ils ne sont jamais stockés ici.

## 4.11 Sauvegardes — *ajoutée en v1.5*

Faites par la tâche planifiée Laravel (paquet `spatie/laravel-backup`) : base de données + fichiers déposés (logos, justificatifs, photos), compressés, **chiffrés** (AES-256) puis copiés chez le prestataire de stockage déclaré dans `integrations` (code `stockage_sauvegardes`). Une copie restée sur le serveur ne protège pas d'une panne du serveur : seule la copie extérieure compte.

### sauvegardes — **ajoutée** (v1.5)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | Affiché `SAV-0303` |
| type | VARCHAR(12) | `automatique` (chaque nuit), `mensuelle` (copie du 1er du mois, gardée 12 mois), `manuelle` |
| statut | VARCHAR(10) | `en_cours`, `reussie`, `echouee` |
| debut_le, fin_le | DATETIME, DATETIME N | Durée = fin − début |
| taille_octets | BIGINT N | Taille de l'archive chiffrée |
| fichiers_nouveaux | INT | Fichiers ajoutés depuis la sauvegarde précédente |
| emplacement | VARCHAR(40) | Ex. `backblaze_b2` |
| chemin | VARCHAR(255) N | Nom de l'archive chez le prestataire (jamais d'adresse publique) |
| chiffree | BOOLEAN | Toujours vrai en production |
| empreinte | CHAR(64) N | SHA-256 de l'archive, pour vérifier qu'elle n'a pas été abîmée |
| garder_toujours | BOOLEAN | Sauvegarde manuelle gardée jusqu'à suppression |
| expire_le | DATETIME N | Calculée à la création ; `NULL` si gardée toujours |
| motif | VARCHAR(255) N | Obligatoire pour une sauvegarde manuelle |
| lancee_par | BIGINT FK N | `NULL` = tâche automatique |
| relance_de_id | BIGINT FK N | Sauvegarde échouée qu'on relance |
| erreur | VARCHAR(255) N | Ex. « espace insuffisant : 150 Mo libres, 270 Mo nécessaires » |
| effacee_le | DATETIME N | Effacée à la fin de sa durée ou supprimée à la main |
| effacee_par | BIGINT FK N | `NULL` = tâche de nettoyage |
| created_at, updated_at | DATETIME | |

Index `(statut, debut_le)` pour la dernière réussie et `(effacee_le, expire_le)` pour le nettoyage de nuit. Règles :

- Avant de commencer, la tâche vérifie l'espace libre ; s'il manque, la sauvegarde est enregistrée `echouee` avec la raison, et une notification **critique** (catégorie « technique », `sujet_type = sauvegarde`) est créée. Elle se ferme d'elle-même à la prochaine sauvegarde réussie.
- Une durée de conservation réduite efface tout de suite les sauvegardes quotidiennes devenues trop anciennes ; un allongement ne fait pas revenir celles déjà effacées. Changement sensible : motif et mot de passe, noté au journal.
- Seule une sauvegarde **manuelle** peut être supprimée à la main (motif et mot de passe) ; les autres s'effacent seules.
- Le dernier test de restauration (ligne `restaurations` de portée `verification`) est affiché en haut de la page ; il est rappelé tous les 30 jours.
- `sauvegardes` reçoit aussi les **copies de sécurité** faites avant une restauration : colonnes `restauration_id` (BIGINT FK N) et `etablissement_id` (BIGINT FK N, pour une copie d'une seule école) ; elles sont gardées 7 jours.

### restaurations — **ajoutée** (v1.5)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | Affiché `RES-0004` |
| sauvegarde_id | BIGINT FK | Sauvegarde remise |
| portee | VARCHAR(12) | `tout`, `ecole`, `verification` (serveur de test, rien n'est modifié) |
| etablissement_id | BIGINT FK N | Obligatoire si `portee = ecole` |
| motif | VARCHAR(255) | Obligatoire |
| lancee_par | BIGINT FK | Super Admin (mot de passe redemandé ; le mot « RESTAURER » tapé pour `tout` et `ecole`) |
| debut_le, fin_le | DATETIME, DATETIME N | |
| etape | TINYINT | Dernière étape atteinte (copie de sécurité, téléchargement et déchiffrement, empreinte, remise des données, contrôle final) |
| statut | VARCHAR(10) | `en_cours`, `reussie`, `echouee` |
| erreur | VARCHAR(255) N | Une restauration échouée ne modifie rien |
| copie_securite_id | BIGINT FK N | Sauvegarde faite juste avant (absente pour `verification`) |
| prevenir_admin | BOOLEAN | E-mail à l'administrateur de l'école |
| saisie_annulee | JSON N | Ce qui a été perdu, calculé au lancement (heures, paiements et montant, notes, inscriptions, appels, reçus, bulletins) |
| annulee_le, annulee_par, motif_annulation | DATETIME N, BIGINT FK N, VARCHAR(255) N | Retour à la copie de sécurité, possible 7 jours |
| created_at, updated_at | DATETIME | |

Index `(statut)` pour n'autoriser **qu'une restauration à la fois**, `(portee, debut_le)` pour le dernier test. Pendant une restauration, l'école concernée (ou toute la plateforme) passe en maintenance. À la fin, une notification (catégorie « technique », `sujet_type = restauration`) est créée ; tout est noté au journal comme action sensible.

## 4.12 Mon compte : connexions et sécurité — *ajoutée en v1.6*

Écrites par Laravel à chaque connexion ; la page « Mon compte » ne voit jamais un mot de passe ni un secret. Changer l'e-mail, le mot de passe ou la double vérification redemande le mot de passe actuel ; chaque changement est noté dans `journal_activites` (catégorie sécurité). Le changement d'e-mail passe par un lien valable 60 minutes envoyé à la nouvelle adresse : l'ancienne reste active jusqu'au clic.

### sessions — *table Laravel complétée* (v1.6)

Colonnes de Laravel conservées (`id`, `user_id`, `ip_address`, `user_agent`, `payload`, `last_activity`) ; ajout de `appareil` (VARCHAR(80), ex. « Chrome · Windows »), `lieu` (VARCHAR(80), déduit de l'adresse IP à la connexion) et `debut_le` (DATETIME). « Déconnecter » supprime la ligne ; une session sans activité depuis la durée réglée (20 min) est fermée.

### historique_connexions — **ajoutée** (v1.6)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | |
| utilisateur_id | BIGINT FK N | `NULL` si l'adresse saisie ne correspond à aucun compte |
| email_saisi | VARCHAR(150) N | Gardé seulement pour un échec sans compte connu |
| resultat | VARCHAR(12) | `reussie`, `echouee`, `bloquee`, `inhabituelle` |
| raison | VARCHAR(120) | Ex. « mauvais mot de passe », « nouvel appareil hors du Cameroun, code non fourni » |
| methode_verification | VARCHAR(12) N | `application`, `sms`, `code_secours`, `appareil_connu` |
| adresse_ip | VARCHAR(45) | Affichée masquée |
| appareil, lieu | VARCHAR(80) | |
| created_at | DATETIME | |

Index `(utilisateur_id, created_at)` pour la page et `(adresse_ip, created_at)` pour la limite de tentatives. Gardée selon `conservation.connexions` (12 mois). Une connexion `bloquee` ou `inhabituelle` crée une notification « sécurité » qui mène à l'historique.

### anciens_mots_de_passe — **ajoutée** (v1.6)

`id`, `utilisateur_id` (FK), `password` (haché), `created_at`. On garde les 5 derniers par utilisateur ; le nouveau mot de passe est comparé à chacun (hachage) et refusé s'il est identique.

## 4.13 Supervision technique — *ajoutée en v1.6*

Les mesures en direct (processeur, mémoire, disque, connexions à la base, file d'attente) sont lues par Laravel à l'ouverture de la page et chaque minute, **sans être enregistrées**. Les travaux échoués viennent de `failed_jobs` (Laravel) ; « Relancer » les remet dans `jobs`.

### mesures — **ajoutée** (v1.6)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | |
| mesure_le | DATETIME | Toutes les 5 minutes (tâche planifiée) |
| disponible | BOOLEAN | La plateforme répondait-elle ? Sert au calcul de la disponibilité sur 30 jours |
| temps_reponse_ms | INT | Moyenne des 5 dernières minutes |
| requetes, erreurs_5xx, erreurs_4xx | INT | |
| cpu_pct, memoire_pct, disque_pct | TINYINT | |
| connexions_bd, requetes_lentes | INT | |
| utilisateurs_connectes | INT | |

Index `(mesure_le)`. Effacées après 30 jours (environ 8 640 lignes, quelques Mo).

### incidents — **ajoutée** (v1.6)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | Affiché `INC-0015` |
| source | VARCHAR(20) | `sms`, `sauvegarde`, `ia`, `paiement`, `base`, `serveur`, `autre` |
| titre, detail | VARCHAR(150), VARCHAR(255) | |
| gravite | VARCHAR(10) | `critique`, `haute`, `normale` |
| statut | VARCHAR(10) | `ouvert`, `suivi` (pris en charge), `resolu` |
| debut_le, fin_le | DATETIME, DATETIME N | |
| pris_par | BIGINT FK N | Super Admin qui le suit |
| resolu_par | BIGINT FK N | `NULL` = résolu automatiquement |
| note_resolution | VARCHAR(255) N | Obligatoire pour une fermeture à la main |
| sujet_type, sujet_id | VARCHAR(40) N, BIGINT N | Ex. la sauvegarde ou l'intégration en cause |
| created_at, updated_at | DATETIME | |

Index `(statut, debut_le)`. Créés par les vérifications automatiques (services toutes les 15 minutes, tâches planifiées, seuils des mesures). Un incident lié à une autre page (crédit SMS, sauvegarde, fournisseur IA) **se ferme de lui-même** quand le problème disparaît et ne peut pas être fermé à la main avant. Le nombre d'incidents non résolus s'affiche dans le menu ; chaque changement est noté au journal.

## 4.14 Centre de sécurité — *ajoutée en v1.7*

Les événements sont écrits par Laravel (écouteurs de connexion, limiteur de tentatives, changements de rôles et de droits, détection d'anomalies comme un export inhabituel). Le Super Admin les consulte, les filtre (personne, école, adresse IP, appareil, date, type) et agit ; **chaque action demande un motif** (et le mot de passe pour bloquer un compte ou une adresse) et est notée dans `journal_activites`. Aucune règle ne repose sur React : le blocage est appliqué par un middleware avant chaque requête.

### evenements_securite — **ajoutée** (v1.7)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | Affiché `SEC-0218` |
| type | VARCHAR(20) | `echecs`, `robot`, `suspecte`, `droits`, `anomalie` |
| gravite | VARCHAR(10) | `critique`, `haute`, `normale` |
| etat | VARCHAR(12) | `a_verifier`, `vu`, `traite`, `auto` (déjà réglé par une règle automatique) |
| survenu_le | DATETIME | |
| titre, detail | VARCHAR(150), VARCHAR(255) | |
| utilisateur_id | BIGINT FK N | `NULL` si le compte est inconnu |
| etablissement_id | BIGINT FK N | `NULL` = plateforme |
| adresse_ip | VARCHAR(45) | Affichée masquée dans les listes |
| lieu, appareil | VARCHAR(80) | |
| appareil_nouveau | BOOLEAN | |
| essais | JSON N | Les essais un par un (heure, résultat) |
| actions | JSON | Ce qui a été fait (quand, qui, quoi) — on ajoute, on ne retire jamais |
| traite_par, traite_le, note | BIGINT FK N, DATETIME N, VARCHAR(255) N | Note obligatoire pour « Marquer vérifié » |
| created_at | DATETIME | Seuls `etat`, `actions`, `traite_*` et `note` peuvent s'ajouter ensuite |

Index `(etat, survenu_le)`, `(adresse_ip)`, `(utilisateur_id, survenu_le)`. Le nombre d'événements `a_verifier` s'affiche dans le menu. Gardés selon `conservation.journaux`.

### adresses_bloquees — **ajoutée** (v1.7)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | |
| adresse_ip | VARCHAR(45) | |
| automatique | BOOLEAN | Bloquée par une règle (robot, 30 échecs) ou à la main |
| motif | VARCHAR(255) | |
| bloquee_par | BIGINT FK N | `NULL` = automatique |
| debut_le, fin_le | DATETIME, DATETIME N | `fin_le` vide = toujours |
| evenement_id | BIGINT FK N | Événement à l'origine du blocage |
| debloquee_le, debloquee_par, motif_deblocage | DATETIME N, BIGINT FK N, VARCHAR(255) N | Un déblocage ne supprime pas la ligne |

Index `(adresse_ip, debloquee_le, fin_le)` ; la liste active est mise en cache. Avant de bloquer, la page prévient si des utilisateurs légitimes se sont connectés depuis cette adresse (lu dans `historique_connexions`).

La **double vérification des comptes à privilèges** se lit dans `utilisateurs` (`two_factor_confirmed_at`) ; un rappel envoyé est noté au journal. Les **protections** (HTTPS, limites, injections, isolation des écoles, ancienneté des clés, mode débogage) sont vérifiées chaque nuit par une commande Laravel ; le résultat n'est pas stocké, un problème crée un incident (§ 4.13).

## 4.15 Téléchargement des sauvegardes — *ajoutée en v1.8*

Seul le Super Admin peut télécharger une sauvegarde **réussie et encore présente**, pour toute la plateforme ou pour **une seule école** (par exemple une école qui quitte Franck School et réclame ses données). La demande exige un **motif**, le **mot de passe du compte** et le **code de double vérification**, ainsi qu'un **mot de passe pour le fichier** (12 caractères minimum).

Un travail Laravel (file d'attente) prépare le fichier :

1. il récupère la copie sur Backblaze B2 et vérifie son empreinte ;
2. il la déchiffre sur le serveur ;
3. pour une seule école, il extrait ses lignes (`etablissement_id`) et ses fichiers ;
4. il chiffre le tout dans un **ZIP AES-256** avec le mot de passe choisi ;
5. il crée un **lien signé**.

Ce mot de passe ne passe que par la mémoire du travail : **il n'est jamais enregistré**, ni en base ni dans les journaux.

Le lien obéit à trois règles :

- il est valable **15 minutes** ;
- il ne sert **qu'une fois** ;
- il ne marche **que depuis l'adresse IP de la demande**.

Le fichier temporaire est effacé dès qu'il a été téléchargé, ou quand le lien expire ou est annulé. Une notification prévient quand la copie d'une école est prête. La demande et le téléchargement sont notés dans `journal_activites` comme **actions sensibles**.

### telechargements_sauvegardes — **ajoutée** (v1.8)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | Affiché `TEL-0003` |
| sauvegarde_id | BIGINT FK | |
| portee | VARCHAR(10) | `plateforme` ou `ecole` |
| etablissement_id | BIGINT FK N | Obligatoire si `portee = ecole` |
| motif | VARCHAR(255) | |
| demande_par, demande_le | BIGINT FK, DATETIME | |
| adresse_ip | VARCHAR(45) | Seule adresse acceptée pour le lien |
| statut | VARCHAR(12) | `preparation`, `pret`, `utilise`, `expire`, `annule` |
| jeton_hache | CHAR(64) N | SHA-256 du jeton du lien ; le jeton en clair n'est jamais stocké |
| pret_le, expire_le | DATETIME N | `expire_le` = `pret_le` + 15 min |
| taille_octets | BIGINT N | |
| empreinte | CHAR(64) N | SHA-256 du ZIP, affichée pour vérifier le fichier |
| chemin_temporaire | VARCHAR(255) N | Vidé quand le fichier est effacé |
| utilise_le | DATETIME N | Rempli une seule fois (mise à jour conditionnelle `WHERE statut = 'pret'`) |
| annule_le | DATETIME N | |
| created_at, updated_at | DATETIME | |

Index `(sauvegarde_id, demande_le)`, `(jeton_hache)` unique, `(statut, expire_le)`. Une tâche planifiée passe chaque minute les liens dépassés en `expire` et efface leurs fichiers. Un seul lien `preparation` ou `pret` à la fois par sauvegarde. Les lignes restent : elles forment l'historique affiché dans la fiche de la sauvegarde. Elles sont gardées selon `conservation.journaux`.

## 4.16 Espace parent : emploi du temps, présences et justifications — *ajoutée en v1.9*

Le parent voit **l'emploi du temps de chaque enfant** et **sa présence au jour le jour**, sans table de plus pour la lecture :

- l'emploi du temps est lu dans `emplois_temps` (classe de l'inscription active de l'enfant) ;
- la présence du jour se déduit cours par cours : pas encore d'appel → « À venir » ou « En cours » ; appel fait sans signalement de l'enfant → « Présent » ; signalement → « Absent » ou « En retard (x min) » (`appels`, `appel_signalements`) ;
- l'historique, le taux de présence et les heures d'absence par trimestre viennent de `absences_retards`.

Le parent ne voit que **ses enfants** (`eleve_tuteurs.acces_espace_parent`), et seulement les cours de leur classe ; le serveur le vérifie à chaque demande.

**Justifier une absence.** Depuis l'espace parent, le parent choisit un motif (maladie, rendez-vous médical, raison familiale, transport, autre), écrit un message (obligatoire pour « Autre ») et peut joindre une photo ou un PDF (5 Mo au plus). L'absence passe `en_attente`. La secrétaire voit la demande dans « Absences et retards » (bouton « Vérifier ») et l'**accepte** (l'absence devient `justifiee`) ou la **refuse** avec un motif obligatoire (l'absence redevient `non_justifiee` et le parent peut renvoyer une justification). Chaque envoi et chaque décision sont écrits dans `journal_activites`.

**Notifications aux parents (table `notifications`, une ligne par parent).** Cinq nouveaux types :

| Type | Envoyé quand | Lien |
|---|---|---|
| `AbsenceSignalee` | l'appel d'un enseignant signale l'enfant absent ou en retard | Présences et absences |
| `JustificationTraitee` | la secrétaire accepte ou refuse la justification | Présences et absences |
| `EmploiTempsModifie` | la secrétaire modifie ou ajoute un cours **avec la case « Prévenir les parents de la classe » cochée** (cochée par défaut) | Emploi du temps |
| `EmploiTempsDisponible` | le premier cours d'une classe est créé (case cochée) | Emploi du temps |
| `NotesPubliees` | *(ajouté le 06/12/2026, décision 061)* l'administration valide un relevé : les parents de la classe sont prévenus que les notes de la matière et de la séquence sont disponibles | Notes et bulletins |
| `BilanHebdomadaire` | *(ajouté le 06/12/2026, décision 060)* chaque vendredi à 18:00, une tâche planifiée Laravel envoie à chaque parent le bilan de la semaine de chaque enfant : heures de cours prévues, heures de présence, heures d'absence, retards (calculés depuis `emplois_temps`, `appels` et `appel_signalements`, rien n'est stocké en plus) | Présences et absences |

Les notifications aux parents restent dans l'application. Le SMS n'est envoyé que si l'école active `parametres_etablissements.options.sms_absence_parents` (crédit SMS de l'école, `notification_envois`).

### justifications_absences — **ajoutée** (v1.9)

| Colonne | Type | Note |
|---|---|---|
| id | BIGINT PK | |
| etablissement_id | BIGINT FK | Isolation de l'école |
| absence_id | BIGINT FK composite | Vers `absences_retards` |
| tuteur_id | BIGINT FK composite | Parent qui envoie |
| motif | VARCHAR(30) | `maladie`, `rendez_vous_medical`, `raison_familiale`, `transport`, `autre` |
| message | TEXT N | Obligatoire si `motif = autre` |
| piece_jointe_chemin | VARCHAR(255) N | Disque privé ; image ou PDF, 5 Mo au plus |
| piece_jointe_nom, piece_jointe_taille | VARCHAR(150), INT N | Affichés à la secrétaire |
| statut | VARCHAR(10) | `en_attente`, `acceptee`, `refusee` |
| traitee_par, traitee_le | BIGINT FK N, DATETIME N | Secrétaire qui a décidé |
| motif_refus | VARCHAR(255) N | Obligatoire si `refusee` ; montré au parent |
| created_at, updated_at | DATETIME | `created_at` = envoyée le |

Index `(etablissement_id, statut, created_at)` pour la liste « à vérifier » de la secrétaire et `(absence_id)`. Une seule justification `en_attente` à la fois par absence (vérifié par le serveur). Les justifications refusées restent : elles forment l'historique de l'absence. Le parent ne peut plus justifier une absence déjà `justifiee`.

# 5. Schémas Mermaid

Le code source de chaque schéma est aussi disponible séparément dans `docs/schemas/` (fichiers `.mmd`), modifiable et versionné par Git.

## 5.1 Vue d'ensemble des domaines

```mermaid
flowchart LR
    E["Établissements"] --> ACC["Accès<br/>utilisateurs, rôles, permissions"]
    E --> AN["Années et périodes"]
    AN --> PED["Pédagogie<br/>classes, matières, professeurs,<br/>emplois du temps"]
    E --> SCO["Scolarité<br/>élèves, tuteurs, inscriptions"]
    PED --> NOT["Notes et bulletins"]
    SCO --> NOT
    SCO --> CAI["Caisse<br/>frais, paiements, reçus,<br/>remboursements, clôtures"]
    SCO --> VIE["Vie scolaire<br/>appels, absences et retards"]
    ACC --> TRA["Traçabilité<br/>journal, notifications"]
    E --> SAAS["SaaS<br/>abonnements"]
```

## 5.2 Accès et établissements

```mermaid
erDiagram
    etablissements ||--|| parametres_etablissements : "a"
    etablissements ||--o{ etablissement_utilisateurs : "emploie"
    utilisateurs ||--o{ etablissement_utilisateurs : "appartient"
    etablissements ||--o{ roles : "définit"
    roles ||--o{ role_permissions : "accorde"
    permissions ||--o{ role_permissions : "incluse"
    utilisateurs ||--o{ utilisateur_roles : "reçoit"
    roles ||--o{ utilisateur_roles : "attribué"
    utilisateurs ||--o{ utilisateur_permissions : "reçoit"
    permissions ||--o{ utilisateur_permissions : "attribuée"
```

## 5.3 Scolarité et pédagogie

```mermaid
erDiagram
    etablissements ||--o{ annees_scolaires : "possède"
    annees_scolaires ||--o{ periodes_scolaires : "découpée en"
    periodes_scolaires |o--o{ periodes_scolaires : "trimestre contient séquences"
    annees_scolaires ||--o{ classes : "contient"
    classes ||--o{ matieres : "enseigne"
    professeurs ||--o{ professeur_matieres : "assure"
    matieres ||--o{ professeur_matieres : "assurée par"
    professeurs |o--o{ classes : "principal de"
    classes ||--o{ emplois_temps : "planning"
    eleves ||--o{ inscriptions : "inscrit"
    classes ||--o{ inscriptions : "accueille"
    annees_scolaires ||--o{ inscriptions : "pour"
    inscriptions ||--o{ changements_classe : "historique"
    eleves ||--o{ eleve_tuteurs : "a"
    tuteurs ||--o{ eleve_tuteurs : "responsable de"
    inscriptions ||--o{ absences_retards : "concerne"
    emplois_temps ||--o{ appels : "un par date"
    professeurs ||--o{ appels : "fait"
    appels ||--o{ appel_signalements : "absents et retards"
    inscriptions ||--o{ appel_signalements : "concerne"
    appel_signalements |o--o| absences_retards : "crée"
```

## 5.4 Notes et bulletins

```mermaid
erDiagram
    matieres ||--o{ evaluations : "évaluée par"
    periodes_scolaires ||--o{ evaluations : "pendant"
    evaluations ||--o{ notes : "contient"
    inscriptions ||--o{ notes : "obtient"
    notes ||--o{ historique_notes : "corrections"
    inscriptions ||--o{ bulletins : "reçoit"
    periodes_scolaires ||--o{ bulletins : "pour"
    bulletins ||--o{ bulletin_lignes : "détaille"
    bulletins |o--o| bulletins : "remplacé par"
    etablissements ||--o{ modeles_bulletin : "versions"
    modeles_bulletin ||--o{ bulletins : "mise en page"
```

## 5.5 Caisse

```mermaid
erDiagram
    annees_scolaires ||--o{ frais_scolaires : "définit"
    frais_scolaires ||--o{ echeances_paiement : "en tranches"
    transactions ||--o| paiements : "détaille"
    inscriptions ||--o{ paiements : "paie"
    paiements ||--o{ paiement_echeances : "répartit"
    echeances_paiement ||--o{ paiement_echeances : "soldée par"
    paiements ||--o{ recus : "justifié par"
    modes_paiement ||--o{ transactions : "via"
    categories_depenses ||--o{ transactions : "classe"
    transactions |o--o{ transactions : "annule ou corrige"
    transactions ||--o{ historique_transactions : "trace"
    clotures_caisse ||--o{ transactions : "clôture"
    inscriptions ||--o{ demandes_remboursement : "concerne"
    demandes_remboursement |o--o| transactions : "exécutée par"
```

## 5.6 Workflow de remboursement (repris du document maître, inchangé)

```mermaid
flowchart TD
    A["Secrétaire prépare la demande"]
    B["Envoi à l'administrateur"]
    C{"Décision de l'administrateur"}
    D["Demande refusée<br/>Aucun mouvement financier"]
    E["Demande approuvée"]
    F["La secrétaire effectue le remboursement"]
    G["Transaction enregistrée et historisée"]
    A --> B --> C
    C -->|Refus| D
    C -->|Approbation| E --> F --> G
```

## 5.7 Cycle de vie d'une évaluation et d'un bulletin (nouveau)

```mermaid
flowchart LR
    B["Brouillon<br/>le professeur saisit"] --> S["Soumise<br/>notes verrouillées"]
    S -->|Validation| V["Validée<br/>parents prévenus"]
    S -->|Correction demandée<br/>avec commentaire| R["À corriger<br/>(rejetee)"]
    R -->|Nouvelle soumission| S
    V -.->|Rouvrir avec motif<br/>administrateur| R
    V --> L["Verrouillée<br/>séquence close"]
    L --> G["Bulletin généré<br/>version 1, publié"]
    L -.->|Correction autorisée<br/>+ historique_notes| C["Note corrigée"]
    C --> G2["Nouvelle version du bulletin<br/>l'ancienne passe à « remplacé »"]
```

## 5.8 Abonnements et paiements des écoles (v1.3)

```mermaid
erDiagram
    plans_abonnements ||--o{ abonnements : "formule"
    etablissements ||--o{ abonnements : "souscrit"
    abonnements ||--o{ paiements_abonnements : "payé par"
    etablissements ||--o{ paiements_abonnements : "paie"
    paiements_abonnements ||--o{ paiement_abonnement_evenements : "historique"
    notifications_prestataires }o--o| paiements_abonnements : "confirme"
    paiements_abonnements }o--o| justificatifs : "justificatif"
    abonnements ||--o{ historique_abonnements : "changements"
```

## 5.9 Notifications, paramètres et IA (v1.4)

```mermaid
erDiagram
    utilisateurs ||--o{ notifications : "reçoit"
    etablissements |o--o{ notifications : "concerne"
    notifications ||--o{ notification_envois : "envoyée par"
    integrations ||--o{ notification_envois : "service utilisé"
    configurations_plateforme }o--|| utilisateurs : "modifiée par"
    modeles_emails }o--o| utilisateurs : "modifié par"
    etablissements ||--o| ia_acces : "droits IA"
    etablissements |o--o{ ia_demandes : "demandes"
    utilisateurs ||--o{ ia_demandes : "fait"
```

## 5.10 Sauvegardes et restaurations (v1.5)

```mermaid
erDiagram
    utilisateurs |o--o{ sauvegardes : "lance ou supprime"
    sauvegardes |o--o| sauvegardes : "relance de"
    integrations ||--o{ sauvegardes : "stockage utilisé"
    sauvegardes ||--o{ notifications : "échec signalé"
    sauvegardes ||--o{ restaurations : "remise"
    restaurations |o--o| sauvegardes : "copie de sécurité"
    etablissements |o--o{ restaurations : "école restaurée"
    utilisateurs ||--o{ restaurations : "lance ou annule"
```

## 5.11 Mon compte et supervision technique (v1.6)

```mermaid
erDiagram
    utilisateurs ||--o{ sessions : "appareils connectés"
    utilisateurs |o--o{ historique_connexions : "connexions"
    utilisateurs ||--o{ anciens_mots_de_passe : "5 derniers"
    historique_connexions ||--o{ notifications : "connexion inhabituelle"
    utilisateurs |o--o{ incidents : "prend en charge ou résout"
    integrations |o--o{ incidents : "service en panne"
    sauvegardes |o--o{ incidents : "échec"
    failed_jobs }o--|| jobs : "relancé"
```

## 5.12 Centre de sécurité (v1.7)

```mermaid
erDiagram
    utilisateurs |o--o{ evenements_securite : "compte concerné"
    etablissements |o--o{ evenements_securite : "école"
    evenements_securite |o--o{ adresses_bloquees : "à l'origine de"
    utilisateurs |o--o{ adresses_bloquees : "bloque ou débloque"
    evenements_securite }o--o{ sessions : "sessions fermées"
    evenements_securite }o--o{ personal_access_tokens : "jetons révoqués"
```

## 5.13 Téléchargement des sauvegardes (v1.8)

```mermaid
erDiagram
    sauvegardes ||--o{ telechargements_sauvegardes : "téléchargée"
    etablissements |o--o{ telechargements_sauvegardes : "une seule école"
    utilisateurs ||--o{ telechargements_sauvegardes : "demande"
    telechargements_sauvegardes ||--o{ journal_activites : "demande et téléchargement"
```

## 5.14 Espace parent : présences et justifications (v1.9)

```mermaid
erDiagram
    emplois_temps ||--o{ appels : "un appel par cours et par date"
    appels ||--o{ appel_signalements : "absents et retards"
    appel_signalements ||--o| absences_retards : "crée"
    absences_retards ||--o{ justifications_absences : "justifiée par le parent"
    tuteurs ||--o{ justifications_absences : "envoie"
    utilisateurs ||--o{ justifications_absences : "accepte ou refuse"
    justifications_absences ||--o{ notifications : "réponse au parent"
    emplois_temps ||--o{ notifications : "cours modifié"
```

# 6. Documentation du projet : base de données ou Git ?

**Problème.** Les tables `documents_projet`, `chapitres_projet`, `schemas_mermaid`, `decisions_projet`, `historique_modifications_projet` et `sources_techniques` stockeraient la documentation **du projet FRANCK SCHOOL** dans la même base que les **données des écoles clientes**.

**Proposition : la documentation vit dans le dépôt Git, dossier `docs/`.**

| Critère | Base applicative | Dépôt Git (`docs/`) |
|---|---|---|
| Versions | À programmer soi-même | Automatique, chaque version est conservée |
| Date, auteur, motif | Colonnes à remplir | Fournis par chaque commit |
| Comparer deux versions | À développer | Intégré (GitHub montre les différences) |
| Code Mermaid modifiable | Oui | Oui (fichiers `.mmd`) |
| Risque pour les écoles clientes | Mélange avec leurs données, sauvegardes alourdies | Aucun |
| Coût de développement | 6 tables + écrans | Nul |

**Organisation retenue :**

```
docs/
├── README.md                     → index de la documentation
├── references/                   → documents fournis par le propriétaire (PDF)
├── base-de-donnees/
│   └── audit-bd-v1.md            → ce rapport (source modifiable)
├── schemas/                      → code source Mermaid (.mmd)
├── decisions/
│   └── journal-des-decisions.md  → décisions, date, motif, statut
└── pdf/                          → versions PDF générées
```

Si plus tard le propriétaire veut consulter ces documents depuis l'interface Super Administrateur, une **copie en lecture seule** pourra être ajoutée sans changer cette organisation.

# 7. Impact sur ce qui existe déjà

- Le squelette Laravel déjà installé contient une colonne `role` ajoutée aux utilisateurs. Elle sera **remplacée** par le modèle de rôles et permissions décrit ici. Aucune donnée réelle n'existe encore : aucun risque.
- Laravel 13 demande **PHP 8.3 ou plus**. La version de PHP de WampServer devra être vérifiée sur le poste de développement.
- Aucune interface n'est encore liée à la base : les écrans React peuvent être construits en parallèle avec des données d'exemple.

# 8. Décisions à valider par le propriétaire

| # | Décision proposée | Section |
|---|---|---|
| D1 | Clés étrangères composites pour l'isolation des écoles | 3.1 |
| D2 | Ajout de `utilisateur_permissions` et utilisation de spatie/laravel-permission | 3.2 |
| D3 | Circuit de validation porté par l'évaluation (et non note par note) | 3.5 |
| D4 | Versions de bulletins et `bulletin_lignes` figées | 3.5 |
| D5 | Ajout de `changements_classe`, `historique_notes`, `paiement_echeances`, `compteurs` | 3.4 à 3.6 |
| D6 | Retrait de la colonne année de `professeur_matieres` | 4.2 |
| D7 | Ajout du champ `code` dans `matieres` | 4.2 |
| D8 | Documentation dans Git plutôt qu'en base | 6 |
| D9 | Tables SaaS créées seulement à l'activation du module commercial | 4.8 |
| D10 | *(v1.1)* Table versionnée `modeles_bulletin` et bulletins par trimestre uniquement — **choisie par le propriétaire le 28/11/2026** (option 1) | 3.5, 4.4 |
| D11 | *(v1.2)* Tables `appels` et `appel_signalements` (un appel par cours et par date, présents non stockés), lien `absences_retards.appel_signalement_id` — **demandées par le propriétaire le 29/11/2026** | 4.6 |
| D12 | *(v1.4)* `notifications` complétée et `notification_envois` ; `configurations_plateforme` complétée, `modeles_emails` et `integrations` ; `ia_acces` et `ia_demandes` — **validées par le propriétaire le 03/12/2026** (maquettes Notifications et Paramètres) | 4.7, 4.8, 4.10 |
| D13 | *(v1.5)* Tables `sauvegardes` et `restaurations` (restauration de tout, d'une école ou simple vérification ; copie de sécurité avant ; annulation possible 7 jours) ; table `sauvegardes` (chaque nuit, copie mensuelle gardée 12 mois, manuelle gardée jusqu'à suppression, stockage hors serveur chiffré) — **validée par le propriétaire le 03/12/2026** (maquette Sauvegardes) | 4.11 |
| D14 | *(v1.6)* `utilisateurs` et `sessions` complétées, tables `historique_connexions` et `anciens_mots_de_passe` (Mon compte) ; tables `incidents` et `mesures` (Supervision technique), mesures en direct non enregistrées — **validées par le propriétaire le 03/12/2026** (maquettes Mon compte et Supervision) | 4.12, 4.13 |
| D15 | *(v1.7)* Tables `evenements_securite` (ajout seul) et `adresses_bloquees`, colonne `utilisateurs.bloque_jusqu_au` ; protections calculées sans table — **validées par le propriétaire le 03/12/2026** (maquette Centre de sécurité) | 4.14 |
| D16 | *(v1.8)* Table `telechargements_sauvegardes` : lien unique de 15 minutes lié à l'adresse IP, jeton haché, mot de passe du ZIP jamais enregistré — **validée par le propriétaire le 03/12/2026** (maquette Téléchargement des sauvegardes) | 4.15 |
| D17 | *(v1.9)* Table `justifications_absences` (motif, message, pièce jointe, décision de la secrétaire avec motif de refus) ; colonnes `emplois_temps.modifie_le` et `changement` ; 4 types de notifications aux parents ; option SMS d'absence désactivée par défaut — **validée par le propriétaire le 04/12/2026** (maquettes Emploi du temps et Présences de l'espace parent) | 4.6, 4.16 |
| D18 | *(v1.10)* Circuit des notes par **relevé** (matière × classe × séquence) = les évaluations de même matière et séquence, dont le statut change ensemble ; commentaire de correction dans `evaluations.motif_rejet` ; étapes dans `journal_activites`, notes changées dans `historique_notes` ; notification `NotesPubliees` ; rouvrir une note validée réservé à l'administrateur — **aucune nouvelle table** — **validé par le propriétaire le 06/12/2026** (maquette du lot enseignant) | 3.5, 4.4, 5.7 |

Après validation, les livrables suivants seront produits : migrations Laravel, modèles et relations, données de départ (rôles, permissions, structure camerounaise des séquences), et tests automatiques des règles critiques (isolation des écoles, année active unique, circuit de remboursement, versions de bulletins).

## 5.15 Frais, caisse et journal en base (v1.10, décisions 084 et 085)

Tables créées : `frais_scolaires`, `echeances_paiement`, `journal_activites`, `modes_paiement`, `compteurs`, `transactions`, `paiements`, `paiement_echeances`, `recus`.

Écarts avec le schéma prévu, et pourquoi :

| Prévu | Fait | Pourquoi |
|---|---|---|
| `frais_scolaires.classe_id` | `niveau_id` | L'école fixe un prix par niveau (toutes les 4e paient pareil). |
| `paiement_echeances.echeance_id` (clé vers la tranche) | copie de `numero_tranche`, `libelle`, `montant_affecte` | Quand l'administration change les tranches, celles-ci sont recréées : la copie garde la trace exacte de ce qui a été payé. |
| `recus.fichier_chemin`, `recus.empreinte` | `imprime_le`, `nombre_reimpressions` | Le PDF est refait à chaque demande à partir de la base ; aucun fichier n'est stocké. |
| Triggers MySQL contre la modification du journal | interdiction dans le modèle `JournalActivite` (une ligne ou un groupe de lignes) ; en production, le compte MySQL de l'application n'a que SELECT et INSERT sur `journal_activites` | L'hébergement MySQL refuse la création de triggers (droit SUPER absent). |
| (rien) | `paiements.total_du`, `paiements.reste_apres` | Montants figés au moment du paiement : un reçu réimprimé après un changement de prix montre toujours ce qui était dû ce jour-là. |

Règles ajoutées après relecture : le prix d'un niveau ne peut pas descendre sous ce qu'un élève de ce niveau a déjà payé ; l'argent payé reste compté quand l'élève change de classe ou de niveau dans l'année ; un reçu annulé ne s'imprime plus ; le parent télécharge un reçu sans le compter comme impression ; l'adresse IP du journal n'est montrée qu'à la plateforme.

Garanties : numéros de reçus et de transactions par école et par année avec `compteurs` (ligne verrouillée pendant l'encaissement) ; `cle_idempotence` unique par école ; `reference_externe` unique par école et par mode ; contraintes CHECK sur les montants, types et statuts.

## 5.16 Dépenses en base (v1.11, décision 086)

Tables créées : `categories_depenses`, `depenses`.

| Prévu | Fait | Pourquoi |
|---|---|---|
| Catégorie en texte libre dans la dépense | table `categories_depenses` par école (`code` unique par école, `actif`, `ordre`) | Totaux par catégorie fiables ; l'école pourra plus tard ajouter ou cacher une catégorie sans perdre l'historique. |
| Montant et mode dans `depenses` | montant, mode, référence et auteur dans `transactions` (type `depense`, sens `sortie`) | Une seule table pour tout l'argent qui entre et qui sort ; même compteur sans trou que les encaissements. |
| Suppression d'une dépense | colonnes `annulee_le`, `annulee_par`, `motif_annulation`, `transaction_annulation_id` + écriture inverse dans `transactions` | Rien ne s'efface ; la contrainte `chk_depenses_annulation` exige que ces champs soient tous vides ou tous remplis. |
| Lien vers la facture | `justificatif_chemin`, `justificatif_nom`, `justificatif_taille` (facture obligatoire) | Le fichier est dans le dossier privé de l'école (`etablissements/{id}/depenses/…`), jamais dans le dossier public. |

Garanties : clés étrangères composées (`etablissement_id`, `id`) vers `transactions` et `categories_depenses`, donc une dépense ne peut pas pointer vers la ligne d'une autre école ; `transaction_id` et `transaction_annulation_id` uniques ; index (`etablissement_id`, `created_at`) pour la liste du mois.

## 5.17 Remboursements et clôture de caisse en base (v1.12, décisions 087 et 088)

Tables créées : `demandes_remboursement`, `clotures_caisse`.

| Prévu | Fait | Pourquoi |
|---|---|---|
| `demandes_remboursement` avec `decidee_par`, `executee_par`, `transaction_id` | fait tel quel, plus `inscription_id` (liste par élève) et `commentaire_decision` | Contraintes `chk_remboursements_decision` et `chk_remboursements_execution` : une demande décidée a toujours son auteur et sa date ; une demande exécutée a toujours sa transaction. |
| Statuts de la demande | `en_attente`, `approuvee`, `refusee`, `executee` (contrainte `chk_remboursements_statut`) | Le circuit en trois temps de la décision 087. |
| Argent rendu | ligne `transactions` type `remboursement`, sens `sortie`, `transaction_origine_id` = le paiement | Une seule table pour tout l'argent ; le « payé » de l'élève = paiements − remboursements exécutés. |
| `clotures_caisse` par jour | une clôture couvre les transactions entre `depuis_transaction_id` (exclu) et `jusqu_a_transaction_id` (inclus) | Plusieurs clôtures par jour possibles ; aucune transaction comptée deux fois ni oubliée. |
| Totaux de la clôture | `fond_caisse`, `entrees_especes`, `sorties_especes`, `attendu_especes`, `compte_especes`, `ecart`, `net_electronique`, `billetage` (JSON) | Contraintes `chk_clotures_attendu` (attendu = fond + entrées − sorties), `chk_clotures_ecart` (écart = compté − attendu), `chk_clotures_explication` (écart non nul ⇒ explication). |
| Contrôle de l'administration | `controle_par`, `controle_le`, `commentaire_controle` (tous remplis ou tous vides) | Une seule fois, tracé au journal. |
| `justificatifs` et `historique_transactions` | non créées | Déjà couvertes : la facture est dans `depenses`, l'historique dans `journal_activites`. |

Garanties : clés étrangères composées (`etablissement_id`, `id`) vers `paiements`, `inscriptions` et `transactions` ; index par école sur le statut et le paiement (remboursements) et sur la date (clôtures).

## 5.18 Ouverture des écoles, activation et suspension (v1.13, décision 091)

| Élément | Choix | Pourquoi |
|---|---|---|
| `abonnements` | une ligne par école : formule, statut (`essai`, `en_attente_paiement`, `actif`, `grace`, `expire`, `suspendu`, `resilie`), dates, **prix figé** (`montant`, 0 pour l'essai), un seul essai par école, `mois_offerts` (0 à 3) | Si le prix de la formule change plus tard, l'école garde le prix de son contrat. |
| `historique_abonnements` | chaque changement : ancien et nouveau statut, **motif obligatoire**, qui l'a fait, quand | Exemple : « École suspendue · motif : retard de paiement · par le Super Admin ». |
| `liens_activation` | jeton enregistré **haché** (`jeton_hash`, sha256, jamais en clair), expire après 72 heures, utilisé une seule fois, annulable | Si quelqu'un lit la base, il ne peut pas se servir des liens. |
| Compte administrateur | statut `en_attente` jusqu'à l'activation, puis `actif` | Pas de mot de passe donné par la plateforme : la personne choisit le sien. |
| E-mail de l'administrateur | enregistré dès l'ouverture, envoyé au lot 9 | Pour l'instant le lien part par WhatsApp. |
| Numéro WhatsApp du propriétaire | réglage `contact.whatsapp` dans `configurations_plateforme` | Saisi dans Paramètres, jamais écrit dans le code. |

## 5.19 Fin d'abonnement et paiements des écoles (v1.14, décisions 094 et 095)

| Élément | Choix | Pourquoi |
|---|---|---|
| `abonnements.dernier_rappel_jours` | le dernier rappel envoyé (15, 7 ou 1) | Un rappel n'est jamais envoyé deux fois, même si la vérification de la nuit tourne deux fois. |
| `etablissements.statut` = `expire` | l'école est bloquée après les jours en plus | Rien n'est supprimé : un paiement confirmé la remet `actif`. |
| `paiements_abonnements` | numéro `PAY-année-00001`, école, formule, durée, montant attendu et montant reçu, mode (`especes`, `mtn_momo`, `orange_money`, `virement`), référence (unique par mode), date, justificatif (fichier privé), statut (`a_verifier`, `confirme`, `rejete`, `a_rembourser`, `rembourse`), qui l'a saisi, traité, remboursé et quand | Exemple : « PAY-2026-00002 · Collège X · Essentiel 12 mois · 200 000 FCFA · MTN · confirmé ». Les liens vers les personnes empêchent la suppression d'un compte qui a traité un paiement (`restrictOnDelete`). |
| Abonnement après confirmation | une **nouvelle ligne** d'abonnement, reliée à l'ancienne (`abonnement_precedent_id`) | L'historique des contrats reste complet. |

## 5.20 Abonnements payés en ligne (v1.15, décision 100)

- **`paiements_abonnements.mode`** accepte maintenant `en_ligne` (paiement par Nelsius, `source` = `nelsius`, `reference_externe` = `FS-ABO-…` ou `FS-INS-…`). Un paiement en ligne ne se valide pas à la main.
- **Nouvelle table `demandes_inscription`** (pas d'école au départ, donc pas de filtre par école) : `reference` unique `FS-INS-…`, `statut` (`paiement_en_cours`, `echoue`, `a_verifier`, `validee`, `a_rembourser`, `rembourse`), informations du formulaire (école, type, sous-système, ville, région, responsable, e-mail, téléphone, nombre d'élèves), `plan_id`, `duree_mois` (1, 3, 6, 12), `montant` (> 0, calculé par le serveur), `paye_le`, `etablissement_id` et `paiement_abonnement_id` (remplis à la validation), `traite_par/le`, `motif_traitement`, `rembourse_par/le`, `reference_remboursement`.
- Contraintes : le traitement (qui, quand, motif) est obligatoire dès que la demande dépasse « à vérifier » ; une demande `validee` a forcément son école.
- **Clés Nelsius du propriétaire** : deux lignes chiffrées dans `configurations_plateforme` (`nelsius.cle_secrete`, `nelsius.secret_webhook`, rubrique `nelsius`, `sensible` = vrai).

## 5.21 Connexion sécurisée de l'administration centrale (v1.16, décision 101)

- **Nouvelle table `journal_connexions`** : `utilisateur_id` et `etablissement_id` (facultatifs, vidés si le compte ou l'école part), `email` (en minuscules), `ip`, `appareil` (ex. « Chrome sur Windows »), `resultat` (`reussie`, `echouee`, `validation_envoyee`, `validation_refusee`, `email_en_panne`, `secours_refuse`), `created_at`. Index (`utilisateur_id`, `created_at`) et (`ip`, `created_at`). Une ligne par essai, jamais modifiée.
- **Nouvelle table `validations_connexion`** (une par e-mail « Est-ce bien vous ? ») : `utilisateur_id` (supprimée avec le compte), `jeton` (empreinte SHA-256 du lien, unique ; le lien en clair n'est jamais gardé), `nombre` (10 à 99), `choix` (JSON, les 3 nombres proposés), `ip`, `appareil`, `statut` (`en_attente`, `validee`, `refusee`, `utilisee`, `annulee`), `expire_le` (+10 minutes). Une nouvelle demande annule les précédentes du compte.
- **Codes de secours** : la colonne existante `utilisateurs.two_factor_recovery_codes` (chiffrée) garde la liste JSON des **empreintes** (bcrypt) des 10 codes ; un code utilisé est retiré de la liste. Pas de nouvelle colonne.
- Le compte du propriétaire : `est_super_admin` = vrai, `etablissement_id` vide, `email_verified_at` rempli à la création (commande `franckschool:creer-super-admin`).

## 5.22 Connexion des écoles, des parents et Mon compte (v1.17, décisions 102 à 104)

- **`etablissements.slug`** : chaque lien finit par un petit code de 3 caractères tiré au hasard (ex. `etoiles-be6`). La migration `2027_01_06_000001` l'a ajouté aux écoles existantes ; l'ancien lien ne marche plus.
- **`utilisateurs.code_provisoire_expire_le`** (nouvelle colonne, facultative) : fin du code provisoire d'un parent (+7 jours). Vide quand le parent a choisi son propre code.
- **`utilisateurs.statut`** : nouvelle valeur **`suspendu`** (un administrateur suspendu par le Super Admin) ; la règle de contrôle accepte `actif`, `desactive`, `en_attente`, `suspendu`.
- **Nouvelle table `codes_connexion`** (code de 6 chiffres envoyé par e-mail au personnel après 5 essais faux) : `utilisateur_id` (supprimé avec le compte), `code_hash` (empreinte, jamais le code en clair), `essais` (5 au plus), `ip`, `expire_le` (+10 minutes), `utilise_le`, `annule_le`, dates. Index (`utilisateur_id`, `created_at`).
- **Nouvelle table `reinitialisations_mot_de_passe`** (« Mot de passe oublié ») : `utilisateur_id`, `jeton` (empreinte SHA-256 du lien, unique), `ip`, `expire_le` (+1 heure), `utilise_le`, `annule_le`, dates. Une nouvelle demande annule les précédentes.
- **`journal_connexions.resultat`** : nouvelles valeurs `code_envoye`, `code_refuse`, `confirmation_refusee`, `codes_secours_recrees`.

## 5.23 Documents numérotés et annonces (v1.18, lot 9e, 21/12/2026)

- **Nouvelle table `documents_delivres`** (migration `2027_01_07_000001`) : chaque certificat ou attestation remis par le secrétariat. Colonnes : `etablissement_id`, `annee_scolaire_id`, `numero` (unique par école, ex. `CS-2026-0001`, tiré de `compteurs` sans trou), `type` (`certificat_scolarite`, `attestation_inscription`, `attestation_paiement`, `liste_classe`), `inscription_id` ou `classe_id` (clés composées avec l'école : un document ne peut pas viser l'élève d'une autre école), `cible` (nom affiché), `cree_par`, dates.
- **Nouvelle table `annonces`** : `etablissement_id`, `titre` (80 caractères), `message` (600), `destinataires` (`parents`, `parents_reste`, `enseignants`, `personnel`, `parents_classe`), `classe_id` (pour `parents_classe`), `destinataires_libelle`, `nombre_destinataires`, `cree_par`, et pour un retrait : `retiree_le`, `retiree_par`, `motif_retrait`. Rien n'est supprimé : une annonce retirée reste visible dans l'historique.
- Aucune table nouvelle pour l'accueil du Super Admin : `GET /plateforme/tableau` compte à partir des tables existantes (`inscriptions` de l'année active, `utilisateurs` actifs, `paiements_abonnements`, `demandes_inscription`, `abonnements`).

## 5.24 Code des parents visible par le secrétariat (v1.19, décision 106, 21/12/2026)

- **`utilisateurs.code_parent_chiffre`** (nouvelle colonne `text`, facultative, migration `2027_01_08_000001`) : copie **chiffrée** (clé `APP_KEY`) du code de 6 chiffres donné à un parent, pour « Voir le code ». Le code reste aussi **haché** dans `password` pour la connexion. Cachée dans les réponses du serveur, exclue de l'archive .zip. Effacée dès que le mot de passe change autrement que par « Donner l'accès » ou « Nouveau code ». Vide pour le personnel et pour les anciens comptes de parents.
- **`utilisateurs.code_provisoire_expire_le`** : n'est plus rempli (plus de code provisoire de 7 jours) ; gardé pour refuser un ancien code déjà passé.
- **`journal_activites.action`** : nouvelle valeur **`consultation`** (« Code de l'espace parent affiché pour … », sans le code).

## 5.25 Langue de chaque personne (v1.20, décision 107, 21/12/2026)

- **`utilisateurs.langue`** (nouvelle colonne `char(2)`, `fr` par défaut, migration `2027_01_09_000001`) : langue choisie avec le bouton « FR | EN » (`fr` ou `en`). Changée par `PUT /compte/langue`. Sert aussi pour les e-mails et notifications envoyés à cette personne (`preferredLocale()`).
