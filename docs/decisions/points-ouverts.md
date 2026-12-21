# Points ouverts (à décider plus tard)

Questions relevées pendant la conception, laissées de côté pour l'instant par le propriétaire.

## Espace enseignant (27/11/2026)

| # | Question | Pistes |
|---|---|---|
| E1 | Qui crée les évaluations ? | Administration seule, professeur seul, ou mixte (compositions par l'administration, interrogations et devoirs par le professeur) |
| E2 | Calcul de la note de séquence quand il y a plusieurs évaluations | Moyenne simple, poids par évaluation, ou composition seule |
| E3 | Évaluations notées sur autre chose que 20 | Tout sur 20, ou conversion automatique |
| E4 | Bloquer la saisie après la date limite ? | Oui / non / réouverture par l'administration |
| E5 | Appréciation du professeur par élève sur le bulletin | À ajouter dans la saisie |
| E6 | Responsabilités du professeur titulaire : appréciation générale, conseil de classe | Document maître § 3.5 « à finaliser » |
| E7 | Absences et appel faits par le professeur | Non prévu dans la structure |
| E8 | Saisie sans connexion internet (envoi au retour du réseau) | Reporté (décision 043) : PWA + offline-first + IndexedDB, ou serveur local dans l’école |
| E9 | Imprimer une fiche de notes vierge par classe (PDF) | — |
| E10 | Progression générale de la classe au fil des séquences (titulaire) | Graphique par séquence |
| E11 | ~~Professeur dans plusieurs établissements : choix de l'école~~ **Réglé (décision 065)** : l'école est celle du lien utilisé pour se connecter, sans liste à choisir | — |
| E12 | Afficher le coefficient et le matricule de l'élève sur l'écran de saisie | Petites améliorations |

## Abonnements (30/11/2026)

| # | Question | Pistes |
|---|---|---|
| A1 | Qui compte dans les « personnes » des offres 2 et 3 : les enseignants ? les parents ? | Proposé : élèves seulement (un parent compte une fois) |
| A2 | Quels droits la secrétaire unique de l'offre 1 n'a-t-elle pas ? | Ex. dépenses, remboursements, clôture, annonces |
| A3 | Paiement mensuel seulement, ou aussi par année ou par trimestre (avec remise) ? | — |
| A4 | Essai gratuit, délai de grâce à l'expiration, passage en consultation seule | Proposé : 30 jours d'essai, 15 jours de grâce, aucune donnée supprimée |
| A5 | Noms des offres | Essentiel / Établissement / Groupe scolaire, ou autres |

## Assistant IA (07/12/2026)

| N° | Question | Piste |
|---|---|---|
| IA1 | Où garder les discussions de l'assistant (secrétaire, Super Admin) ? Aujourd'hui sur l'appareil de la personne : perdues si elle change d'ordinateur ou de navigateur. | Proposé : garder sur l'appareil (aucune donnée d'élève stockée côté serveur en plus) ; sinon une table `ia_discussions` (utilisateur, titre, messages, suppression par la personne, effacement après 90 jours) |

## Back-end (07/12/2026)

| # | Question | Pistes |
|---|---|---|
| S1 | Hébergement du serveur | Proposé : un serveur VPS Linux (4 Go de mémoire au début), choisi à la fin du lot 2 |
| S2 | Adresses de l'application et de l'API | Proposé : même domaine, par exemple `app.franckschool.cm` et `api.franckschool.cm` (connexion par cookie) ; acheter le domaine avant la mise en ligne |
| S5 | Ordre des lots 3, 4 et 5 | Proposé : vie scolaire, notes, puis caisse |
| S6 | Larastan (vérification des types du code PHP) | Prévu dans la stratégie mais pas installé : le téléchargement de phpstan est refusé depuis l'environnement de travail. À ajouter dans la vérification GitHub seulement, ou depuis un poste qui y a accès |

## Régime anglophone (08/12/2026)

| # | Question | Pistes |
|---|---|---|
| A1 | Fonctionnement complet d'une école anglophone (décision 067) | Déjà connu : séries Arts, Commercial, Science ; tout en anglais (écrans, messages, documents). À préciser par le propriétaire : nombre de Terms et d'évaluations par Term et leur nom ; notes (sur combien, seuil de réussite, lettres ou appréciations) ; contenu du Report card et rang ; règles de passage ; vocabulaire (Principal, Class master, Fees…) ; école bilingue : une langue par personne ou les deux |

## Tests de sécurité (10/12/2026)

| # | Question | Pistes |
|---|---|---|
| T1 | Tests de sécurité **à la fin du projet** : FRANCK SCHOOL en production, en ligne, et l'autre site du propriétaire (adresse donnée le moment venu, pas écrite ici) | Plan complet, outils ECC et Claude BugHunter : `docs/securite/plan-tests-securite.md`. Avant l'arrivée des écoles ou avec des comptes de test ; règles de l'hébergeur à lire avant |

## Relevés de notes (lot 4b, 11/12/2026)

| # | Question | Pistes |
|---|---|---|
| N1 | Un membre de la direction qui enseigne aussi une matière peut-il valider **son propre** relevé ? | Proposé : refuser (une autre personne de la direction valide). Aujourd'hui c'est permis. |
| N2 | Rouvrir un relevé déjà validé : même droit que valider (`notes.valider`) ou un droit à part ? | Aujourd'hui : `notes.valider`. Piste : un droit `notes.rouvrir` réservé au chef d'établissement. |
| N3 | Garder qui a renvoyé ou rouvert un relevé, et quand | Prévu avec `journal_activites` (lot 9) ; sinon deux colonnes `rejetee_par`, `rejetee_at`. |
| N4 | Protéger `historique_notes` aussi dans MySQL (déclencheurs qui refusent modification et suppression) | Conseillé par la relecture sécurité ; à vérifier chez l'hébergeur (droits nécessaires pour créer un déclencheur). |
| N5 | Un élève parti après avoir eu des notes : le montrer encore sur la fiche du relevé ? | Aujourd'hui : seuls les élèves inscrits apparaissent ; ses notes restent en base. |
| N6 | ~~Retirer « absent » et « dispensé » de la saisie des notes~~ — **Réglé le 13/12/2026 (décision 083, partie 1)** | Une note est toujours un nombre, 0 compris. Un élève absent compose plus tard ; sa case reste vide en attendant. La base refuse toute autre valeur. |
| N7 | Plusieurs devoirs par séquence ? — **Fermé (décision 083, terminée le 13/12/2026 ; guide : `docs/plans/notes-n6-n7/guide-ecole.md`)** | Décidé le 13/12/2026 : l'enseignant crée ses évaluations entre les dates de saisie fixées par l'administration (partie 2, faite) ; 1 par séquence, ou 2 par trimestre (1re = séquence 1, 2e = séquence 2) : partie 3 ; envoi en plusieurs fois et notes envoyées bloquées : partie 4. Parties 3, 4 et 5 faites. Plusieurs devoirs en classe : l'enseignant fait lui-même le calcul et tape une seule note. |

## Bulletins des écoles (décision 081, 11/12/2026)

| # | Question | Pistes |
|---|---|---|
| B1 | Les fichiers des anciennes versions (remplacées ou mal lues) : les garder toujours ? | Proposé : les effacer 90 jours après, la ligne en base reste. Aujourd'hui : tout est gardé. |
| B2 | La page « Modèle de bulletin » de la direction (réglages par l'école) : la garder pour les écoles sans bulletin importé, ou l'enlever ? | Aujourd'hui elle reste dans la démo ; le serveur ne la porte pas. |
| B3 | Bulletin sur deux pages (bulletin importé avec une 2e page) ? | **Réglé (13/12/2026)** : jamais de 2e page ; le PDF tient au moins 15 lignes de matières sur une seule page (lignes plus fines si besoin). Seule la 1re page d'un bulletin importé est lue. |

## Lot 9e — choix faits pendant le branchement (21/12/2026, à confirmer)

| # | Question | Pistes |
|---|---|---|
| E1 | Notifications du Super Admin en mode serveur | Aujourd'hui : une liste « à traiter » calculée (demandes à vérifier, paiements à vérifier, remboursements, abonnements qui finissent dans 30 jours) ; la cloche en montre le nombre. Piste : une vraie table (lue, archivée) avec le Centre de sécurité et la Supervision (reste du lot 8). |
| E2 | Page Abonnements en mode serveur | Aujourd'hui : en lecture ; renouveler ou changer de formule passe par « Enregistrer un paiement » (page Paiements). Piste : boutons « Relancer » et « Changer de formule » directs. |
| E3 | Annonce retirée par erreur | Aujourd'hui : on la republie. Piste : un bouton « Remettre » avec journal. |
