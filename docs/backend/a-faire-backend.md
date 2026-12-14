# Backend : liste de ce qu'il reste à brancher

Liste tenue à jour pendant la conception des interfaces. Chaque point a été décidé avec le propriétaire ;
l'interface existe déjà dans le frontend, avec des données ou un fonctionnement simulés.

Dernière mise à jour : 13/12/2026.

## Paiements et reçus

| # | À faire | Interface concernée | Décision |
|---|---|---|---|
| B1 | **Générer le reçu après un paiement en ligne** : numéro unique et sans trou par école (table `compteurs`), enregistrement dans `recus`, PDF avec empreinte SHA-256, envoi d'une notification au parent | Espace parent > Paiements, Reçus | 015 |
| B2 | **Brancher le paiement en ligne MTN MoMo / Orange Money** via **Nelsius** (choisi le 10/12/2026, voir `docs/backend/paiement-nelsius.md`) : demande de paiement, confirmation par l'opérateur (webhook signé), gestion des échecs et délais | Espace parent > Payer en ligne | 015, 076 |
| B3 | Enregistrer le paiement en ligne dans la caisse de l'école : `transactions` + `paiements` + `paiement_echeances`, référence externe unique (pas de doublon) | Caisse de l'établissement | Audit BD § 3.6 |
| B4 | Décider qui paie la commission de l'agrégateur (école ou parent) | — | À décider |
| B5 | Vrais codes marchands MoMo / Orange Money de chaque école (paramètres de l'établissement) | Espace parent, Paramètres école | À fournir |
| B6 | Téléchargement réel des reçus et des bulletins en PDF (disque privé, accès selon les droits) — **bulletins : fait (décision 082)** ; reçus : reste | Reçus, Notes et bulletins | Audit BD § 3.7 |

## Authentification

| # | À faire | Interface concernée | Décision |
|---|---|---|---|
| B7 | Connexion par e-mail **ou** numéro de téléphone, sessions Sanctum, redirection selon le rôle | Connexion | Validée |
| B8 | Mot de passe oublié par **code SMS** (6 chiffres, 10 min, 5 essais) : service SMS à choisir | Mot de passe oublié | Option A, 25/11 |
| B9 | Mot de passe oublié par **e-mail** (lien valable 60 min) | Mot de passe oublié | Validée |
| B10 | Blocage temporaire après plusieurs essais de connexion ratés | Connexion | Validée |
| B11 | Retirer les « Comptes de test » de l'écran de connexion avant la mise en production | Connexion | Gardés pour les tests |

## Accueil public

| # | À faire | Interface concernée | Décision |
|---|---|---|---|
| B12 | Formulaire « Demander une démonstration » : envoyer la demande sur le **WhatsApp** du propriétaire (lien avec message prérempli), sans stockage en base | Page d'accueil | 011 |
| B13 | Tarifs définitifs : fixés (décision 040), à reporter sur la page d'accueil et l'espace Super Admin | Page d'accueil > Tarifs | Fourni |

## Espace parent

| # | À faire | Interface concernée | Décision |
|---|---|---|---|
| B14 | Notifications réelles (paiement reçu, nouvelles notes, retards, messages de l'école) et préférences, dont l'envoi par SMS | Notifications, Paramètres | 013 |
| B15 | Notes visibles par les parents seulement après validation par l'établissement — **bulletins : fait (seulement publiés, décision 082)** | Notes et bulletins | 014 |

## Espace enseignant

| # | À faire | Interface concernée | Décision |
|---|---|---|---|
| B16 | **Vérifier les permissions côté Laravel** (pas seulement masquer les menus) : un enseignant ne voit que ses classes et matières ; seul le titulaire accède à sa classe principale | Tout l'espace enseignant | 016 |
| B17 | Un seul compte par enseignant ; titulaire d'une classe précise (`classes.professeur_principal_id`), simple ailleurs ; historique conservé s'il change de classe principale | Mon profil, Ma classe principale | 016 |
| B18 | Saisie des notes : brouillon, soumission à l'administration, verrouillage après soumission, notes renvoyées avec motif | Saisie des notes, Notes soumises | Audit BD § 3.5 |
| B19 | Demandes de correction : créées par l'administration, corrigées par l'enseignant concerné uniquement, justification conservée (`historique_notes`), validation par l'administration | Demandes de correction | 016 |
| B20 | Calculs pour le titulaire : moyennes générales provisoires, moyennes par matière, état de saisie par matière, enseignants en retard | Ma classe principale | 016 |
| B21 | Emploi du temps : **Fait côté serveur (étape 1d, 08/12/2026)** — secrétaire avec le droit, conflits de classe et d'enseignant bloqués, pas de contrôle de salle (décision 069) ; reste à brancher les pages (lot 9) | Emploi du temps | 036, 037, 066 |
| B22 | Générer le PDF de l’emploi du temps de l’enseignant (bouton « Télécharger en PDF » déjà en place) | Emploi du temps | Demande du 25/11 |

## Accès des parents (décisions 022 à 024, 28/11/2026)

| # | À faire | Interface concernée | Décision |
|---|---|---|---|
| B23 | Chaque établissement a un **nom court unique** (`etablissements.slug`, exemple `etoiles`). Le lien `franckschool.cm/etoiles` ouvre la connexion de cette école (nom, logo, couleur). **Fait côté serveur (étape B, 08/12/2026)** : colonne, création automatique modifiable, API `/api/v1/<lien>/...` ; reste la page de connexion (lot 9) et la case du formulaire Super Admin (lot 7) | Connexion de l'école | 022, 065 |
| B24 | Compte parent : identifiant = téléphone, **unique par établissement** (contrainte unique `etablissement_id` + `telephone`). Le même numéro dans une autre école est un autre compte. **Fait côté serveur (décision 066) pour tous les comptes** : `utilisateurs.etablissement_id`, unicité par école | Parents et tuteurs | 022, 024, 066 |
| B25 | Code provisoire de 6 chiffres : montré une seule fois à la secrétaire, enregistré **chiffré**, expire après 7 jours, changement obligatoire à la première connexion ; « Nouveau code » rend l'ancien inutilisable | Remise de l'accès | 023 |
| B26 | Enregistrer la remise de l'accès : date, secrétaire, moyen (WhatsApp ou en personne), première connexion ; tout au journal | Parents et tuteurs | 023 |
| B27 | Connexion : chercher le numéro **dans l'école du lien uniquement** ; blocage temporaire après 5 essais ratés | Connexion de l'école | 022 |
| B28 | Chaque requête du parent : filtre école + filtre « mes enfants » (table qui relie élèves et tuteurs) ; un élève non lié répond « Accès interdit » et la tentative est notée au journal | Tout l'espace parent | 022 |
| B29 | Envoi WhatsApp : pour l'instant un lien WhatsApp avec message prérempli (pas d'API WhatsApp payante) | Remise de l'accès, partage du lien | 023 |

## Bulletins trimestriels et modèle (décisions 033-034)

- **B44 — Bulletin importé par le Super Admin** — **Fait côté serveur (décision 081)** : table `modeles_bulletin` (nouvelle forme), import + lecture Tesseract + aperçu + validation (`/api/v1/plateforme/bulletins-ecoles…`), lecture par la secrétaire (`GET {ecole}/modele-bulletin` et `…/fond`, droit `bulletins`). **Reste** : 1) ~~remplir ce bulletin pour chaque élève dans le PDF~~ fait (décision 082) ; 2) brancher l'écran sur le serveur (la démo n'a pas de serveur : la case 2 l'explique) ; 3) **installer Tesseract en production** : `apt-get install -y tesseract-ocr tesseract-ocr-fra poppler-utils` ; 4) plus tard, faire la lecture dans une file d'attente plutôt que pendant la demande ; 5) nettoyer les fichiers des versions remplacées après un délai à décider.
- **B56 — Bulletins du trimestre, suites (décision 082, relectures du 13/12/2026)** : 1) brancher les écrans « Notes et bulletins » (secrétaire, direction, professeur principal, parent) sur les routes `bulletins…` ; 2) plus tard, fabriquer le PDF d'une classe dans une file d'attente (aujourd'hui : à la demande, 100 bulletins au plus, 6 demandes par minute) ; 3) écrire les lignes de bulletin par paquets et grouper les évaluations une fois dans le calcul (classes de plus de 60 élèves) ; 4) **mettre à jour Laravel et Guzzle** (alertes de sécurité signalées par `composer audit`, sans effet sur notre code d'après la relecture) ; 5) N6 réglé et N7 partie 2 faite (décision 083) ; restent les parties 3 et 4 : voir `docs/plans/notes-n6-n7/`.

- **B30 — Modèle de bulletin par école** *(remplacé par B44, décision 081 : le bulletin vient de l'import du Super Admin ; ce qui suit reste une idée non faite)* : table versionnée `modeles_bulletin` (décision 035, audit BD v1.1 § 4.4) : titre, en-tête FR/EN, place du logo, colonnes affichées, regroupement, distinctions (libellé + moyenne minimale), titres des signatures, bas de page. Modifiable uniquement par l'administrateur ; chaque modification est journalisée.
- **B31 — Figer le modèle à la publication** — **Fait (décision 082)** : `modele_bulletin_id` est noté à la préparation. Ce qui était prévu : à la publication des bulletins d'une classe pour un trimestre, enregistrer `bulletins.modele_bulletin_id` (version utilisée) pour que les bulletins publiés ne changent plus si le modèle est modifié ensuite.
- **B32 — Génération des PDF côté serveur** — **Fait (décision 082)**, avec une différence voulue : **jamais de 2e page** (lignes resserrées), au moins 15 lignes. **Reste** : brancher les écrans sur le serveur. Ce qui était prévu : même mise en page que l'aperçu (`frontend/src/lib/bulletin.ts`), une ligne par matière de la classe, resserrage puis 2e page si la classe a beaucoup de matières. Le 3e trimestre ajoute le bilan de l'année (moyennes des trimestres, moyenne et rang annuels, décision).


## Appel en classe (décision 038)

- **B33 — Tables de l'appel** — **Fait (lot 3, décision 078)** : `appels` (école, cours de l'emploi du temps, date, enseignant, effectif, validé le, corrigé le ; un seul appel par cours et par date) et `appel_signalements` (appel, élève, absent ou retard, minutes de retard). Les présents ne sont pas stockés : ce sont les inscrits de la classe moins les signalés. Chaque signalement crée ou met à jour une ligne d'`absences` reliée à l'appel (`absences.appel_id`).
- **B34 — Règles vérifiées par le serveur (jamais seulement par l'écran)** — **Fait (lot 3)** ; reste à retirer « simuler l'heure » de la démonstration quand l'écran sera branché sur l'API : l'enseignant ne fait l'appel que de **ses** cours ; l'heure qui compte est celle du **serveur** ; appel ouvert à partir de l'heure de début du cours, corrigeable jusqu'à la fin de la journée, verrouillé ensuite ; aucun appel pour une date à venir. Le sélecteur « simuler l'heure » de la démonstration disparaît.
- **B35 bis — Enseignant absent (décision 066)** : quand l'administration note l'absence d'un enseignant, ses cours de ce moment sont marqués « pas de cours » : aucun appel attendu (pas « non fait » dans le suivi), aucun élève noté absent, parents prévenus si l'école l'a choisi.
- **B35 — Correction d'un appel** — **Fait (lot 3)**, sauf le journal avant/après (avec le journal de l'école) ; une absence déjà justifiée ou en attente n'est pas retirée par l'enseignant (409) : un élève redevenu présent → suppression logique de l'absence liée (motif « Appel corrigé par l'enseignant »), restaurable par l'administrateur ; journal avec avant/après.
- **B36 — Limites des offres (décision 040), vérifiées par le serveur** : nombre de personnes, nombre de secrétaires, modules bloqués selon l'offre de l'école (refus côté API, pas seulement cadenas à l'écran). Une limite atteinte bloque les ajouts, jamais l'existant.
- **B37 — Porte IA (décision 041)** : service Laravel unique vers l'API d'Anthropic (Claude Opus 5.5, modèle réglable), clé dans `.env` serveur, mise en cache des instructions et des outils. Utilisée seulement par les secrétaires (décision 044). Outils déclarés un par un (lecture d'abord, puis actions avec confirmation), chacun avec le contrôle des droits et le filtre `etablissement_id`.
- **B38 — Quota et suivi de l'IA (décision 044)** : tables `ia_acces` et `ia_demandes` ; 15 demandes par jour et par école par défaut, réglable par le Super Admin ; confirmation avant chaque demande (une demande annulée n'est pas décomptée) ; seuils anti-abus ; journal des actions confirmées. À ajouter à l'audit BD.

## Espace parent : présences et justifications (décision 058)

- **B39 — Lecture parent de l'emploi du temps et des présences** — **Fait pour les présences (lot 3)** : `GET parent/eleves/{eleve}/presences?semaine=` ; restent l'emploi du temps parent et les statistiques du trimestre : API limitée aux enfants du tuteur connecté (`eleve_tuteurs.acces_espace_parent`) ; présence du jour calculée depuis `appels` et `appel_signalements` (présent = appel fait sans signalement) ; statistiques du trimestre depuis `absences_retards`.
- **B40 — Justifications** — **Fait (lot 3)**, téléchargement par `TelechargementControle` (404 à tout refus) au lieu d'une URL signée ; reste le journal : table `justifications_absences` ; pièce jointe sur disque privé (image ou PDF, 5 Mo, type vérifié côté serveur), téléchargée par la secrétaire via une URL signée ; une seule justification en attente par absence ; refus avec motif obligatoire ; journal à chaque envoi et décision.
- **B41 — Notifications aux parents** : `AbsenceSignalee` (à l'enregistrement de l'appel), `JustificationTraitee`, `EmploiTempsModifie` et `EmploiTempsDisponible` (seulement si la case « Prévenir les parents » est cochée) ; colonnes `emplois_temps.modifie_le` et `changement` remplies à la modification ; SMS seulement si `options.sms_absence_parents` est activé par l'école.
- **Tâche de nuit des notes (décision 083)** : sur le serveur, une ligne cron `* * * * * php artisan schedule:run` est obligatoire ; elle lance `notes:fermer-saisie` chaque nuit à 00:05 (Douala). Sans elle, les 0 automatiques ne sont jamais mis.
- **B42 — Présences de la semaine et bilan du vendredi (décision 060)** : API « semaine » pour le parent (cours de la classe du lundi au vendredi avec l'état de chaque appel, calculé côté serveur) ; tâche planifiée `schedule` le vendredi à 18:00 (fuseau Africa/Douala) qui crée la notification `BilanHebdomadaire` pour chaque parent ayant l'accès, avec les heures prévues, de présence, d'absence et les retards ; pas d'envoi pendant les vacances (dates de `periodes_scolaires`).

## Circuit des notes par relevé (décision 061)

- **B43 — Relevés de notes** — **Fait côté serveur (lots 4a et 4b, décisions 079 et 080)** : évaluations et saisie des notes (4a) ; « mes relevés », soumettre, valider, demander une correction, rouvrir et `historique_notes` (4b). **Reste** : chaque étape dans `journal_activites` (lot 9) et la notification `NotesPubliees` (lot 6). Description d'origine : API « mes relevés » de l'enseignant (évaluations groupées par matière et séquence, avec état calculé et nombre de notes saisies) ; actions **en une transaction** sur toutes les évaluations du relevé : soumettre (toutes les notes saisies et entre 0 et le barème, sinon refus), valider, demander une correction (commentaire obligatoire → `motif_rejet`), soumettre à nouveau, rouvrir (administrateur seulement, motif obligatoire). Le serveur refuse toute modification d'une note `soumise` ou `validee` par l'enseignant ; chaque étape dans `journal_activites`, chaque note changée après la première soumission dans `historique_notes`. À la validation : notification `NotesPubliees` aux parents de la classe (file d'attente). Remplace B18 et B19 (pages regroupées dans « Mes notes »).

## Structure de l'école — lot 1 (08/12/2026)
| # | À faire | Interface concernée | Décision |
|---|---|---|---|
| B44 | **Fait (étape 1a)** : paramètres de l'école (`GET`/`PUT /api/v1/{ecole}/parametres`, modification réservée au droit `parametres.gerer`) ; années scolaires avec 3 trimestres et 6 séquences (`GET`/`POST /annees`, `PUT /annees/{annee}/sequences`, `POST /annees/{annee}/activer`, droit `annees.gerer`) | Paramètres, Années scolaires | 003, 033 |
| B45 | **Fait (étape 1b)** : liste des niveaux et des séries de la plateforme (`/api/v1/plateforme/niveaux-et-series`, `niveaux`, `series`, Super Admin) ; niveaux proposés à l'école (`GET /niveaux`) ; classes (`GET`/`POST /classes`, `PUT /classes/{classe}`, droit `classes`) et matières (`GET`/`POST /classes/{classe}/matieres`, `PUT …/matieres/{matiere}`, droit `matieres`). Capacité ≥ effectif faite à l'étape 2b. Reste : masquer ou supprimer une classe sans élèves | Classes, Matières, Super Admin | 066, 067 |
| B46 | **Fait (étape 1c)** : enseignants (`GET`/`POST /enseignants`, `GET`/`PUT /enseignants/{professeur}`, droit `enseignants`) avec civilité, contrat, heures par semaine ; matières assurées (`POST /enseignants/{professeur}/matieres`, `DELETE …/matieres/{matiere}`, remplacement confirmé, historique gardé) ; professeur principal (`PUT /classes/{classe}` avec `professeur_principal_id`). Reste : page React branchée sur l'API, historique des changements de classe principale (B17, avec le journal des activités) | Enseignants, Classes | 016, 066, 068 |
| B47 | **Fait (étape 1d)** : emplois du temps (`GET /emplois-du-temps?classe_id=` ou `?professeur_id=`, `POST`, `PUT /emplois-du-temps/{cours}`, `DELETE`, droit `emplois`), table `emplois_temps`, conflits vérifiés aussi quand on confie une matière (décision 069). Restent : PDF (B22), notifications aux parents (B41, lot 6) | Emploi du temps | 036, 037, 066 |
| B48 | Page « Niveaux et séries » de l'espace Super Admin — **dessin React fait** (`frontend/src/pages/plateforme/Niveaux.tsx`, données de démonstration dans le navigateur) ; reste : brancher sur l'API faite en 1b | Super Admin | 067 |
| B49 | Régime anglophone complet, entièrement en anglais (point ouvert A1) | Toute l'application | 067 |
| B50 | **Fait (étape 2a)** : élèves (`GET`/`POST /eleves`, `GET`/`PUT /eleves/{eleve}`, droit `eleves`) avec matricule fabriqué ou donné, refus des doublons, informations médicales chiffrées ; parents d'un élève (`POST /eleves/{eleve}/tuteurs`, `PUT`/`DELETE /eleves/{eleve}/tuteurs/{tuteur}`) ; page des parents (`GET /tuteurs`, `GET`/`PUT /tuteurs/{tuteur}`, droit `parents`) ; tables `tuteurs`, `eleves`, `eleve_tuteurs`. Restent : inscriptions (2b), changements de classe, départs et suppression avec motif (2c), photo de l'élève, compte et code du parent (lot 9, B25 à B28) | Élèves, Parents et tuteurs, Inscriptions | 022 à 025, 066, 070 |
| B51 | **Fait (étape 2b)** : inscriptions (`GET`/`POST /inscriptions`, droit `inscriptions`) d'un nouvel élève (fiche et parents en même temps) ou d'un élève déjà connu ; liste à réinscrire (`GET /inscriptions/a-reinscrire`) ; nouveau, ancien ou redoublant tiré de l'historique ; classe pleine refusée ; effectif des classes ; classe actuelle et scolarité sur la fiche de l'élève ; préfixe de matricule des paramètres ; table `inscriptions`. Le reste est fait à l'étape 2c (B52) | Inscriptions, Élèves, Classes | 066, 070, 071 |
| B52 | **Fait (étape 2c)** : changement de classe (`POST /inscriptions/{inscription}/changer-classe`, historique `changements_classe`), départ (`POST /inscriptions/{inscription}/depart` : transfert, abandon, exclusion) et départ annulé (`DELETE …/depart`), décisions de fin d'année d'une classe (`PUT /classes/{classe}/decisions`), droit `inscriptions` ; suppression d'une fiche avec motif (`DELETE /eleves/{eleve}`, droit `eleves`) ; historique sur la fiche de l'élève. Restent : clôture de l'année (inscriptions « terminée »), corbeille et restauration des fiches supprimées, photo de l'élève, compte du parent (lot 9) | Inscriptions, Élèves, Classes | 072 |
| B53 | **Fait (décision 073)** : pauses de l'école (`GET`/`POST /emplois-du-temps/pauses`, `PUT`/`DELETE /emplois-du-temps/pauses/{pause}`), pauses renvoyées avec chaque grille (`GET /emplois-du-temps` → `pauses`), aucun cours pendant une pause, « vider la journée » d'une classe (`POST /emplois-du-temps/vider-journee`) ; droit `emplois` pour écrire. Reste : écran de la secrétaire (lot 9), changement pour une seule date si le propriétaire le demande | Emplois du temps | 069, 073 |
| B54 | **Fait (décision 074)** : photo facultative de l'élève (`POST`/`DELETE /eleves/{eleve}/photo`, droit `eleves` ; `GET /eleves/{eleve}/photo` pour le personnel autorisé ou le parent de l'élève, par `TelechargementControle`), `a_photo` sur la fiche ; anciennes années en lecture seule (`GET /anciennes-annees`, `GET /anciennes-annees/{annee}?recherche=…`, droit `eleves`). Restent : moyenne annuelle (lot 4), recettes (lot 5), écrans (lot 9) | Élèves, Anciennes années | 074 |
| B55 | **À faire au lot 6 (décision 077)** : quand la salle d'une classe change (`PUT /classes/{classe}`, colonne `classes.salle`), envoyer une notification aux parents des élèves inscrits dans la classe : « La 4ème A change de salle : B12 → C04 ». La salle des cours reste celle de la classe : aucune colonne `salle` dans `emplois_temps` | Fiche de la classe (secrétariat), cloche de l'espace parent | 077 |
| B56 | **Fait (décision 084)** : connexion (`POST /connexion`, `POST /deconnexion`, `GET /moi`) ; frais (`GET /frais`, droits `frais.gerer` ou `caisse` ; `PUT /frais/{niveau}`, droit `frais.gerer`) ; journal (`GET /journal`, droit `journal.voir` ; `GET /plateforme/journal`). **Reste** : les écoles créées avant ce lot n'ont pas le droit `frais.gerer` sur leur rôle d'administrateur (les rôles sont copiés à la création de l'école) : l'ajouter par une migration de données ou depuis l'écran des rôles ; avis aux parents quand le prix change (lot 6, notifications) ; mot de passe oublié | Frais de scolarité, Historique, Journal plateforme | 084 |
| B57 | **Fait (décision 085)** : caisse (`GET /caisse/modes`, `GET /caisse/eleves`, `GET /caisse/inscriptions/{inscription}`, `POST /caisse/inscriptions/{inscription}/paiements`, `GET /caisse/recus/{recu}/pdf`, droit `caisse`) ; parent (`GET /parent/eleves`, `GET /parent/eleves/{eleve}/scolarite`, `GET /parent/eleves/{eleve}/recus/{recu}/pdf`). **Reste** : annuler un paiement (écriture inverse) et rembourser ; dépenses ; clôture de la caisse du jour ; relances des impayés (lot 6) ; journal de caisse du jour côté serveur ; paiement en ligne Nelsius (lot 8) | Caisse (secrétariat), Paiements (parent) | 085 |
| B58 | **À faire à la mise en ligne (sécurité, décisions 084 et 085)** : donner au compte MySQL de l'application seulement SELECT et INSERT sur `journal_activites` ; régler `trustProxies` (adresse IP réelle derrière le proxy de l'hébergeur, sinon les limites de connexion et l'IP du journal sont faussées) ; `.env` de production : `APP_DEBUG=false`, `SESSION_SECURE_COOKIE=true`, `SESSION_ENCRYPT=true`, `SANCTUM_STATEFUL_DOMAINS` et `SESSION_DOMAIN` sur le vrai domaine ; donner le droit `frais.gerer` aux administrateurs des écoles créées avant la décision 084 | Toute l'application | 084, 085 |
| B59 | **Fait (décision 086)** : dépenses (`GET /depenses/options`, `GET /depenses?mois=AAAA-MM`, `POST /depenses` avec la facture en fichier joint, `POST /depenses/{depense}/annulation`, `GET /depenses/{depense}/facture`), droit `depenses`. Reste pour plus tard : écran pour que l'administration ajoute ou cache une catégorie (aujourd'hui la liste par défaut) ; clôture de caisse et remboursements (encore en démonstration) ; à la clôture d'année (lot 9) : refuser l'annulation d'une dépense d'une année close ; lier la clé d'envoi à tous les champs (aujourd'hui seul le montant est comparé) | Dépenses | 086 |
