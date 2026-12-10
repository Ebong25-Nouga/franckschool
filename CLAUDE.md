# FRANCK SCHOOL — règles de travail

Logiciel de gestion des écoles privées au Cameroun.
`backend/` : Laravel 13, PHP 8.3, MySQL 8, Pest. `frontend/` : React + Vite + Tailwind v4 (démonstration, données dans le navigateur).

## Parler avec le propriétaire

- Français très simple, avec des exemples concrets.
- Finir chaque réponse par un rapport dans un bloc ```text.
- Avant de créer ou de modifier des fichiers : donner la liste des fichiers, puis attendre son « oui ».
- Ne jamais dire qu'une chose marche sans l'avoir vérifiée (tests, navigateur).

## graphify d'abord (pour économiser les tokens)

Le graphe du projet est dans `graphify-out/graph.json`.

1. Au début de **chaque** tâche, utiliser graphify avant toute recherche ou lecture :
   `graphify query "<question>"`, `graphify callers NOM`, `graphify def NOM`, `graphify outline FICHIER`.
2. Lire un fichier seulement aux lignes que graphify indique.
3. grep seulement pour un texte exact que graphify ne trouve pas, en disant pourquoi.
4. Après chaque modification de code : `graphify update .`
5. Dans le rapport de fin, une ligne « graphify utilisé : … ».

## Agents et compétences (ECC)

- Utiliser les compétences et les agents pour planifier, tester et relire.
- À la fin d'une grande étape : `php-reviewer` (PHP), `react-reviewer` (écrans), `security-reviewer` (parties sensibles).

## Sécurité et vie privée

- Jamais les vrais numéros de téléphone ni l'e-mail du propriétaire dans le code, les tests, les commits ou le dépôt. Jamais vers un service extérieur.
- Dans les tests : numéros inventés (677123456, 699111222, 655000111).
- Ne rien supprimer (données, fichiers, publications) sans confirmation.

## Git

- Messages de commit : `type: description` (feat, fix, docs, test…), puis seulement la ligne de session donnée par l'outil.
- Pas de `Co-Authored-By`, pas de nom de modèle dans le dépôt.
- Pas de force push ni de réécriture de l'historique sans permission.
- Branche de travail : `installation-initiale`.

## Commandes utiles

- Démarrer MySQL : `pgrep mysqld || { rm -f /var/run/mysqld/mysqld.sock.lock /var/run/mysqld/mysqlx.sock.lock; service mysql start; }`
- Tests backend : `cd backend && php vendor/bin/pest` ; style : `vendor/bin/pint`
- Écrans : `cd frontend && npx tsc --noEmit -p tsconfig.app.json && npx vite build`
- Démo en ligne : `npx vite build --mode demo` (dossier `dist-demo/`), mettre les chemins de `index.html` en relatif (`./assets/…`, `./logo.svg`), puis republier la démo.
- Après chaque changement d'écran : reconstruire et republier la démo.

## Où se trouve la mémoire du projet

- Décisions : `docs/decisions/journal-des-decisions.md` (et `points-ouverts.md`).
- Reste à faire côté serveur : `docs/backend/a-faire-backend.md`.
- Base de données : `docs/base-de-donnees/audit-bd-v1.md`.
- Charte graphique : `docs/interfaces/charte-graphique.md`.
- Paiement en ligne (lot 8) : `docs/backend/paiement-nelsius.md` (Nelsius, décision 076).
- Tests de sécurité à la fin : `docs/securite/plan-tests-securite.md` (outils ECC, BugHunter).
- PDF de ces deux notes : `docs/pdf/FRANCK_SCHOOL_Paiement_et_Securite.pdf`.

## À ne pas faire sans demande

- Ne pas commencer le lot 9.
- Le PDF final seulement à la toute fin.
- Langage neutre dans les textes.
