# FRANCK SCHOOL — back-end

API Laravel 13 qui sert l'application React (`../frontend`). La stratégie (organisation,
méthode, ordre des lots) est dans `../docs/backend/strategie-backend.md` ; le modèle de
données dans `../docs/base-de-donnees/audit-bd-v1.md`.

## Installer sur un poste de travail

Prérequis : PHP 8.3 (extensions `pdo_mysql`, `mbstring`, `bcmath`, `intl`), Composer, MySQL 8.

```sql
CREATE DATABASE franckschool      CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE franckschool_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'franckschool'@'localhost' IDENTIFIED BY 'franckschool';
GRANT ALL ON franckschool.*      TO 'franckschool'@'localhost';
GRANT ALL ON franckschool_test.* TO 'franckschool'@'localhost';
```

```bash
composer install
cp .env.example .env
php artisan key:generate
php artisan migrate:fresh --seed
```

Le mot de passe `franckschool` ne sert qu'au poste de travail : en production, le fichier
`.env` du serveur a ses propres accès, jamais enregistrés dans Git.

`--seed` installe le catalogue des permissions, les rôles modèles et, hors production,
l'école de démonstration « Collège Bilingue Les Étoiles » avec les comptes de la démo React
(`admin@etoiles.cm`, `secretaire@etoiles.cm`, `prof@etoiles.cm`, `prof.fotso@etoiles.cm`,
`parent@etoiles.cm`, `super@franckschool.cm`), mot de passe `motdepasse`.

## Vérifier

```bash
vendor/bin/pest        # tests, sur la base MySQL franckschool_test
vendor/bin/pint --test # mise en forme du code
```

Les mêmes vérifications tournent sur GitHub à chaque envoi (`.github/workflows/verification.yml`).

## Noms stables des modèles

Les colonnes `*_type` des relations polymorphiques (jetons Sanctum, notifications…) contiennent un nom stable (`utilisateur`, `etablissement`…), défini dans `AppServiceProvider::CORRESPONDANCE_MODELES`. Tout nouveau modèle doit y être ajouté (un test le vérifie) ; un nom déjà utilisé ne doit jamais changer.

Si une base contient encore des noms complets de classes (données antérieures), les convertir après déploiement :

```bash
php artisan modeles:convertir-types              # simulation : affiche ce qui serait converti
php artisan modeles:convertir-types --appliquer  # conversion, sans suppression
```

## Dates et heures

- Instants (`created_at`, `expires_at`…) : enregistrés en UTC (application et session MySQL). Pour enregistrer un instant, utiliser `now()` ou `->utc()` : Eloquent écrit l'heure telle quelle, sans conversion.
- Temps métier : `Africa/Douala`, toujours via `App\Socle\Temps\HeureLocale` (`aujourdhui()`, `bornesJournee()`, `echeanceDepassee()`, `versLocal()` pour l'affichage).
- Colonnes `DATE` : dates civiles `AAAA-MM-JJ`, écrites et comparées telles quelles, jamais converties.

## Fichiers privés

- Bulletins, reçus, justificatifs, photos : disque privé `local` (`storage/app/private`), rangés par `RangementFichiers` dans `etablissements/{id}/{catégorie}/{nom au hasard}`.
- Aucune adresse directe : les routes automatiques `storage/{chemin}` et les liens signés sont désactivés (`'serve' => false`).
- Un fichier privé ne sort que par `TelechargementControle`, qui vérifie la personne, l'école courante, son compte, la règle du document (`DocumentPrive`) et le chemin. Tout refus répond 404.
- Le disque `public` est réservé au logo des écoles (visible sans connexion).

## API

- Deux espaces, tous deux en `/api/v1` (`routes/api.php`) :
  - `/api/v1/plateforme/...` : Super Admin seulement (`ReserveALaPlateforme`), sans école ; routes dans `routes/api/plateforme.php` ;
  - `/api/v1/{ecole}/...` : une école d'après son lien (`franckschool.cm/etoiles` → `/api/v1/etoiles/...`). `FixerEcoleDuLien` vérifie que la personne y a un compte valide (sinon 404) et fixe l'école avant la recherche des éléments de l'adresse ; routes dans `routes/api/ecole.php`.
- Lien d'une école (`etablissements.slug`, `NomCourt`) : proposé à partir du sigle ou du nom, modifiable avant la création, puis fixe. Mots réservés : `NomCourt::RESERVES`.
- Droits sur une route d'école : `->middleware('droit:annees.gerer')` (`ExigerLeDroit`) ; sans le droit dans l'école du lien → 403.
- Réponses au format standard Laravel. Erreurs toujours en JSON et en français (`ErreursApi`) : `{ "message": "…" }`, plus `errors` pour une erreur de saisie (422). Jamais de nom interne ni de détail technique en production.
- Le site React (`FRONTEND_URL`) est le seul autorisé à appeler l'API depuis un navigateur (`config/cors.php`), avec le cookie Sanctum (connexion au lot 9).

## Séparation des écoles

- Un modèle qui porte `etablissement_id` utilise le trait `AppartientAUneEcole` : il ne lit, ne crée et ne modifie que dans l'école courante, y compris les écritures en masse (`update`, `insert`, `upsert`, `increment`…, vérifiées par `ConstructeurEcole`).
- Les requêtes directes `DB::table(...)` ne sont pas filtrées : elles doivent toujours préciser `etablissement_id` à la main.
- L'école d'une demande est fixée une seule fois (`EcoleCourante::fixer`). Pour un travail ponctuel dans une autre école, la plateforme utilise `dans()`.
- Une tâche de fond retrouve l'école dans laquelle elle a été lancée (`EcoleDesTachesDeFond`). Écrire `Tache::dispatch()` comme une instruction, pas comme la valeur renvoyée par une fonction : la tâche part en file au moment où cette instruction se termine.

## Téléphones et comptes supprimés

- Tout numéro de téléphone est enregistré sous la forme `+237XXXXXXXXX` (9 chiffres commençant par 6 ou 2), quelle que soit la saisie (`677 12 34 56`, `+237 677123456`…) : `App\Socle\Contacts\Telephone`, appliqué aux colonnes par `CastTelephone`. Un numéro invalide est refusé.
- Un compte supprimé (corbeille) libère son e-mail et son téléphone : l'unicité porte sur les colonnes calculées `email_actif` et `telephone_actif`. L'ancien compte reste en base, intact.
- Un futur contrôle de formulaire « e-mail déjà utilisé » doit donc ignorer les comptes supprimés (`whereNull('deleted_at')`) et ne regarder **que l'école courante** (décision 066).

## Un compte par école (décision 066)

- Chaque compte (`utilisateurs.etablissement_id`) appartient à **une** école ; le Super Admin à aucune. Le même e-mail ou téléphone peut exister dans plusieurs écoles (comptes séparés), mais une seule fois **dans** une école.
- Un nouveau compte prend l'école courante ; l'école d'un compte ne change jamais (`Utilisateur::booted`). Un Super Admin se crée avec `est_super_admin` dès la création (fabrique : `->superAdmin()`).
- `Utilisateur` n'a pas de filtre automatique par école (la connexion doit retrouver la personne avant de connaître l'école) : toute recherche de compte côté école doit filtrer `etablissement_id` (exemple : `DemoSeeder::compte`).
- MySQL refuse un accès, un rôle ou un droit donné hors de l'école du compte (clés composites `fk_*_compte_meme_ecole`).
- Tests : `Utilisateur::factory()->deLEcole($ecole)` ; sans école précisée, l'école courante, sinon une nouvelle école.

## Paramètres et années scolaires (lot 1a)

- Chaque école a une ligne `parametres_etablissements` (note sur 20, réussite à 10 par défaut), créée avec l'école.
- Une année = 3 trimestres de 2 séquences. On donne les dates des 6 séquences ; celles des trimestres et de l'année en sont déduites (`CalendrierDesSequences`, `CreerAnneeScolaire`).
- Première année d'une école : active. Les suivantes : « en préparation » (une seule), libellé obligatoirement l'année qui suit, début après la fin de l'année en cours. Activation (`ActiverAnneeScolaire`) seulement après la fin de l'année en cours ; l'ancienne est archivée, jamais supprimée.
- Une séquence terminée (date de fin passée, heure de Douala) ne change plus de dates. Une année archivée ne change plus.

## Niveaux, séries, classes et matières (lot 1b)

- `niveaux` et `series` : liste commune à la plateforme (décision 067), modifiée seulement par le Super Admin (`/api/v1/plateforme/...`), remplie par `NiveauxEtSeriesSeeder` (relançable : ajoute ce qui manque, n'écrase rien). Jamais de suppression : `actif = false`.
- Une école ne voit que `Niveau::pourLEcole($ecole)` : sa section (les deux si bilingue) et son enseignement (tous si complexe).
- Classe (`EnregistrerClasse`) : année active ou en préparation, niveau et série proposés à l'école et assortis, nom unique dans l'année, capacité 1 à 120. Matière (`EnregistrerMatiere`) : code de 2 à 6 lettres, en majuscules, unique dans la classe ; coefficient entier 1 à 10 ; groupe 1 à 3.
- Une classe ou une matière à la corbeille libère son nom ou son code (`nom_actif`, `code_actif`).

## Enseignants (lot 1c)

- Un enseignant = un compte de l'école (`utilisateurs`) + sa fiche (`professeurs` : civilité, contrat, heures par semaine 1 à 40). `EnregistrerEnseignant` réutilise le compte d'une personne de la même école qui a déjà ce téléphone ou cet e-mail (décision 066), sinon il en crée un (sans mot de passe connu avant le lot 9).
- `professeur_matieres` : une matière a un seul enseignant en cours (`matiere_en_cours` unique) ; `AffecterMatieres` demande `remplacer: true` pour changer d'enseignant, termine l'ancienne affectation le jour même et garde l'historique. Rien ne change dans une année archivée.
- `classes.professeur_principal_id` : un enseignant actif de l'école, une seule classe principale par année (`uq_classes_annee_pp_actif`).
- Un enseignant qui assure encore des matières ou une classe principale ne peut pas être désactivé.

## Emplois du temps (lot 1d)

- `emplois_temps` (modèle `VieScolaire\Modeles\Cours`) : matière d'une classe (clé composite qui garantit que la matière est bien de la classe), jour 1 à 6, heures entre 06:00 et 20:00. Pas de colonne enseignant ni salle : l'enseignant vient de `professeur_matieres`, la salle de la classe.
- `ConflitsHoraires` : une classe, un cours à la fois ; un enseignant, une classe à la fois (même année). Utilisé par `EnregistrerCours` (sous verrou de la classe puis de l'enseignant) et par `AffecterMatieres`.
- Écriture : droit `emplois` (la secrétaire ; l'administrateur consulte, décision 036). Déplacement : `prevenir_parents` (vrai par défaut) remplit `modifie_le` et `changement`. Suppression douce.
- Pauses (décision 073) : table `pauses` (modèle `VieScolaire\Modeles\Pause`), une série par école pour toutes les classes ; `GererPauses` refuse une pause sur un cours ou une autre pause ; `EnregistrerCours` refuse un cours pendant une pause. Les deux prennent le même verrou (la ligne de l'école). `EnregistrerCours::viderJournee` retire tous les cours d'une classe pour un jour.

## Élèves, parents et tuteurs (lot 2a)

- `eleves` (modèle `Eleves\Modeles\Eleve`) : matricule unique dans l'école, fabriqué par `EnregistrerEleve` (code de l'école + année + numéro, sous verrou de l'école, élèves supprimés compris) ou donné par l'école ; même nom + prénom + date de naissance refusé (409) ; `informations_medicales` chiffrées (cast `encrypted`), absentes de la liste.
- `tuteurs` : un téléphone = une fiche dans l'école (`uq_tuteurs_ecole_telephone_actif`, corbeille exclue). `GererTuteurs::trouverOuCreer` reprend la fiche existante sans l'écraser et la rattache au compte de l'école qui a ce numéro (`utilisateur_id`).
- `eleve_tuteurs` : clés composites vers l'école, un seul tuteur principal par élève (`principal_de` unique) ; le seul parent et le principal ne se retirent pas (409).
- Droits : `eleves` pour les élèves et leurs liens, `parents` pour la page des parents. La classe vient avec l'inscription (lot 2b).

## Inscriptions (lot 2b)

- `inscriptions` (modèle `Eleves\Modeles\Inscription`) : une par élève et par année (`uq_inscriptions_eleve_annee`) ; la classe est forcément de l'année (clé composite vers `classes`).
- `InscrireEleve` : année modifiable (sinon 409), classe verrouillée et pas pleine (409), élève connu non exclu ou nouvelle fiche via `EnregistrerEleve` (erreurs rangées sous `eleve.…`), `statut_eleve` tiré de l'historique, le tout dans une transaction.
- Effectif d'une classe = inscriptions `en_attente` ou `active` ; `EnregistrerClasse` refuse une capacité plus basse (409).
- `GET /inscriptions/a-reinscrire?annee_scolaire_id=…` : les élèves de l'année précédente, les déjà réinscrits à la fin. Droit `inscriptions`.

## Parcours de l'élève (lot 2c)

- `GererParcours` (décision 072) : changement de classe (`changements_classe`, places vérifiées par `PlacesDansLaClasse`, partagée avec `InscrireEleve`), départ (`transferee`, `abandon`, `exclue` → statut de l'élève `transfere`, `ancien`, `exclu`), départ annulé, décisions de fin d'année par classe, suppression d'une fiche avec motif.
- Toujours sous verrou de l'inscription ; refusé dans une année archivée, après la décision de fin d'année (changement, départ) et une fois l'élève réinscrit l'année suivante.
- Routes : `inscriptions/{inscription}/changer-classe`, `inscriptions/{inscription}/depart` (POST, DELETE), `classes/{classe}/decisions` (droit `inscriptions`) ; `DELETE eleves/{eleve}` (droit `eleves`).

## Photo de l'élève et anciennes années (fin du lot 2)

- Photo **facultative** (décision 074) : `GererPhotoEleve` (JPG, PNG ou WEBP lus dans le contenu, 2 Mo et 4000 pixels au plus, image redessinée par le serveur : plus de GPS ni de contenu caché) ; rangée dans `etablissements/{id}/photos_eleves/` ; l'ancien fichier est effacé après l'enregistrement de la fiche.
- `PhotoEleve` (contrat `DocumentPrive`) : visible par le droit `eleves` ou par le parent de l'élève (accès à l'espace parent) ; servie seulement par `TelechargementControle` (tout refus = 404).
- Routes : `POST`/`DELETE eleves/{eleve}/photo` (droit `eleves`), `GET eleves/{eleve}/photo` ; `GET anciennes-annees`, `GET anciennes-annees/{annee}` (droit `eleves`, années archivées seulement, lecture seule).

## Vie scolaire : appel, absences, justifications (lot 3)

- Appel (décision 078) : `FaireAppel` ; routes `GET appels/aujourdhui`, `GET` et `PUT cours/{cours}/appel` (aucun droit à cocher : il faut être l'enseignant de la matière). Toujours pour aujourd'hui, heure de Douala, à partir du début du cours ; corrigeable le même jour.
- Secrétaire (droit `absences`) : `GET absences?du=&au=&classe_id=&statut=&type=`, `POST absences`, `POST absences/{absence}/justifier`, `GET suivi-appels?date=`, `GET justifications?statut=`, `POST justifications/{justification}/accepter` et `/refuser`.
- Parent (lien avec `acces_espace_parent`, sinon 404) : `GET parent/eleves/{eleve}/presences?semaine=`, `POST absences/{absence}/justifications` (motif, message, pièce jointe facultative).
- Pièce jointe : `GererJustifications` (image ou PDF, 5 Mo, type lu dans le contenu, image redessinée) rangée dans `etablissements/{id}/justificatifs/` ; `GET justifications/{justification}/piece-jointe` par `TelechargementControle`.
- Tests : `tests/Feature/VieScolaire/{Appels,Absences,Justifications}Test.php`, décor commun `tests/Outils/EcoleAvecCours.php`.

## Notes : évaluations et saisie (lot 4a)

- « Mes notes » de l'enseignant (décision 079) : `GererEvaluations` et `SaisirNotes` ; aucun droit à cocher, il faut assurer la matière (403 sinon).
- Routes : `GET matieres/{matiere}/evaluations?sequence_id=`, `POST matieres/{matiere}/evaluations`, `PUT` et `DELETE evaluations/{evaluation}`, `GET` et `PUT evaluations/{evaluation}/notes` (statut `saisie`, `absent`, `dispense`, ou `aucune` pour effacer).
- Règles : séquence de l'année de la classe, saisie ouverte, année non archivée ; date dans la séquence ; nom unique dans le relevé ; note de 0 au barème, deux décimales au plus ; plus aucun changement quand le relevé est soumis (409).
- Tests : `tests/Feature/Evaluations/EvaluationsTest.php`.

## Notes : circuit du relevé (lot 4b)

- Un relevé = les évaluations d'une matière pour une séquence ; pas de table, son état se calcule (`CircuitReleve::etat`) : `a_saisir`, `brouillon`, `soumise`, `a_corriger`, `validee` (décision 080).
- Enseignant : `GET mes-releves?sequence_id=`, `POST releves/{matiere}/{periode}/soumettre` (refusé s'il manque une note : la liste des manques est renvoyée) ; `motif` facultatif sur `PUT evaluations/{evaluation}/notes`.
- Direction, droit `notes.valider` : `GET releves?sequence_id=&classe_id=`, `GET releves/{matiere}/{periode}` (élèves, notes, historique), `POST …/valider`, `…/corriger` (`commentaire`), `…/rouvrir` (`motif`).
- `historique_notes` (ajout seul) : chaque note changée après la première soumission ; plus de suppression ni de changement de barème, poids ou type après soumission.
- Toute écriture prend le verrou de la matière, dans une transaction relancée 3 fois ; interblocage ou attente trop longue → 409.
- Tests : `tests/Feature/Evaluations/RelevesTest.php`.

## Bulletins des écoles (décision 081)

- Super Admin : `GET plateforme/bulletins-ecoles` (écoles et version validée), `GET …/{ecole}` (versions), `POST …/{ecole}` (champ `fichier` : PDF, PNG ou JPG, 10 Mo), `POST …/modeles/{id}/valider`, `GET …/modeles/{id}/fichier` ou `…/rendu`.
- École, droit `bulletins` : `GET modele-bulletin` (zones du bulletin validé, ou `null`) et `GET modele-bulletin/fond` (image, par `TelechargementControle`).
- Lecture : `pdftoppm` (1re page, plus grand côté 1754 px) puis **Tesseract** (`fra+eng`), sans intelligence artificielle ; `TrouverZones` applique des règles fixes ; `DessinerApercu` écrit un élève d'exemple avec la police libre DejaVu Sans (`resources/polices`).
- **À installer sur le serveur** : `apt-get install -y tesseract-ocr tesseract-ocr-fra poppler-utils` — voir la liste complète `docs/backend/installation-serveur.md`.
- Protections : type lu dans le contenu, image refusée avant ouverture si plus de 12 millions de pixels, plus de 5000 px de côté ou pas en forme de page ; une seule lecture à la fois (409 sinon), 3 imports par minute ; délais 30 s (PDF) et 60 s (lecture).
- Tests : `tests/Feature/Bulletins/BulletinsEcolesTest.php` (deux tests utilisent le vrai Tesseract ; ils sont sautés s'il n'est pas installé).

## Bulletins du trimestre (décision 082)

- Calcul : `app/Domaines/Bulletins/Calcul/CalculerMoyennes.php` (règles en tête du fichier) et `CalculerAnnuel.php` (3e trimestre).
- École, droit `bulletins` : `GET bulletins?classe_id=&trimestre_id=`, `GET bulletins/{bulletin}`, `POST bulletins/preparer`, `GET bulletins/{bulletin}/pdf` (brouillon avec la mention « BROUILLON »), `GET bulletins/pdf?classe_id=&trimestre_id=&statut=` (toute la classe).
- `PUT bulletins/{bulletin}/appreciation` : professeur principal de la classe ou droit `bulletins`, brouillon seulement.
- Direction, droit `bulletins.publier` : `POST bulletins/publier` (409 si quelque chose a changé depuis la préparation).
- Parent : `GET parent/eleves/{eleve}/bulletins` et `GET parent/eleves/{eleve}/bulletins/{bulletin}/pdf` (publiés seulement, sinon 404).
- PDF : dompdf, une page par élève, au moins 15 lignes ; bulletin importé de l'école s'il a assez de lignes ; PDF publié gardé dans `etablissements/{id}/bulletins/`.
- Tests : `tests/Feature/Bulletins/BulletinsTrimestreTest.php`, `BulletinsAnnuelTest.php`, `BulletinsPdfTest.php` (outils : `tests/Outils/bulletins.php`).

## Où est le code

| Dossier | Contenu |
|---|---|
| `app/Domaines/<Domaine>/` | Le code d'un domaine de l'audit : `Modeles/`, `Actions/` (une action métier par classe), puis `Controleurs/`, `Requetes/`, `Regles/`, `Ressources/` au fil des lots |
| `app/Socle/Ecole/` | Séparation des écoles : école courante, filtre automatique `etablissement_id` |
| `database/migrations/` | Tables, dans l'ordre des lots |
| `database/seeders/` | Catalogue des permissions, rôles modèles, données d'essai |
| `tests/Feature/` | Tests par domaine ; `Socle/IsolationDesEcolesTest.php` prouve qu'une école ne voit pas les données d'une autre |
