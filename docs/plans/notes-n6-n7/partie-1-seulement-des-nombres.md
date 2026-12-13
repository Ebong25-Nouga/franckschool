# Partie 1 — Seulement des nombres (point N6)

> **Fait le 13/12/2026** (décision 083). La partie 2 (dates de saisie) est faite aussi.
> Date : 13/12/2026. Suite : parties 2 à 5 (voir la fin de ce fichier).

## 1. Le but, en une phrase

L'enseignant tape **un nombre pour chaque élève, 0 compris**. « ABS » (absent) et « dispensé » n'existent plus.

## 2. Exemple concret

Maths, 4e A, Séquence 1, devoir sur 20 :

| Élève | Avant | Après |
|---|---|---|
| Luc | 14 | 14 |
| Marie | 12,5 | 12,5 |
| Paul (absent le jour du devoir) | ABS | **case vide** ; Paul compose plus tard, puis l'enseignant tape sa note |
| Awa (copie blanche) | 0 | 0 (le zéro reste permis) |

Si l'écran ou quelqu'un envoie quand même « absent » ou « dispense », le serveur refuse avec :
**« Tapez un nombre, 0 compris. »**

## 3. Ce qui ne change pas

- **Le calcul du bulletin** : un élève sans note compte toujours 0 (c'était déjà le cas).
- **L'appel en classe** : là-bas, « absent » veut dire « pas en classe ». Ce n'est pas une note, on n'y touche pas.
- **L'historique des notes** (`historique_notes`) : les anciennes lignes qui parlent de « absent » restent comme elles sont. On n'efface jamais la trace du passé.
- **La case vide** : l'écran peut toujours envoyer « aucune » pour laisser ou remettre une case vide.

## 4. Comment on va le coder, fichier par fichier

### Serveur (`backend/`)

| Fichier | Changement |
|---|---|
| `app/Domaines/Evaluations/Modeles/Note.php` | `STATUTS = ['saisie']` au lieu de `['saisie', 'absent', 'dispense']` ; commentaire mis à jour. |
| `app/Http/Controllers/Ecole/MesNotesController.php` | Validation : statut seulement `saisie` ou `aucune` (case vide) ; la note devient obligatoire pour `saisie`. Nouveau message : « Tapez un nombre, 0 compris. » Commentaire « absent compte comme rempli » corrigé. |
| `app/Domaines/Evaluations/Actions/SaisirNotes.php` | Exemple du commentaire : « Paul absent » devient « Paul : case vide ». Le code suit déjà `Note::STATUTS`. |
| `app/Domaines/Evaluations/Actions/CircuitReleve.php` | Message quand il manque des notes : on retire « Mettez « absent »… ». Commentaire ligne 106 corrigé. |
| `app/Domaines/Bulletins/Calcul/CalculerMoyennes.php` | Seulement le commentaire ligne 28. |

### Base de données — nouvelle migration

Fichier : `database/migrations/2026_12_23_000001_notes_seulement_des_nombres.php`

1. **Vérifier d'abord** : compter les notes dont le statut n'est pas « saisie ».
   - S'il y en a, **on s'arrête** avec un message clair (« 3 notes sont encore en absent ou dispensé : corrigez-les d'abord »). **On n'efface rien.**
2. Remplacer la règle `chk_notes_statut` par :
   `statut = 'saisie' AND valeur IS NOT NULL AND valeur >= 0`
3. Retour en arrière possible (`down`) : on remet l'ancienne règle.

Pourquoi garder la colonne `statut` ? Pour ne pas casser l'historique ni l'écran d'un coup. Elle vaudra toujours « saisie ».

### Tests (`backend/tests/`)

À mettre à jour (ils utilisent encore « absent ») :

| Fichier | Lignes |
|---|---|
| `Feature/Evaluations/EvaluationsTest.php` | 100, 104, 137, 146, 149-150, 236 |
| `Feature/Evaluations/RelevesTest.php` | 50, 123, 202 |
| `Feature/Bulletins/BulletinsTrimestreTest.php` | 57 |

Nouveaux tests :

1. « absent » est refusé avec le message « Tapez un nombre, 0 compris ».
2. « dispense » est refusé de la même façon.
3. 0 est accepté et compte 0 dans la moyenne.
4. La base refuse elle-même une note « absent » (même si on passe à côté du serveur).
5. La migration s'arrête sans rien effacer s'il reste d'anciennes notes « absent ».

### Écran de démonstration (`frontend/`)

| Fichier | Changement |
|---|---|
| `src/pages/enseignant/MesNotes.tsx` | On retire « Tapez ABS pour un élève absent » ; une case vide reste vide. |
| `src/data/enseignant.ts` | Les exemples « notés 0 au lieu de ABS » deviennent d'autres exemples (par exemple « note au-dessus du barème »). |

Puis reconstruire et republier la démo.

### Documents

- `docs/decisions/points-ouverts.md` : N6 passe à « Réglé ».
- `docs/decisions/journal-des-decisions.md` : décision 083 (N6), complétée aux parties suivantes pour N7.
- `docs/base-de-donnees/audit-bd-v1.md` : la note ne garde plus que « saisie ».

## 5. Comment on vérifie que ça marche

1. Tous les tests du serveur passent (`php vendor/bin/pest`), style vérifié (`vendor/bin/pint`).
2. Les écrans se construisent (`npx tsc` et `npx vite build`).
3. Dans la démo : l'écran « Mes notes » de l'enseignant n'affiche plus « ABS ».

## 6. La suite (pas dans cette partie)

| Partie | Contenu |
|---|---|
| 2 | Dates de saisie fixées par séquence ou pour tout le trimestre ; fermeture automatique le soir de la date de fin ; élève sans note = 0. |
| 3 | Nombre d'évaluations : 1 par séquence, ou 2 par trimestre (la 1re pour la Séquence 1, la 2e pour la Séquence 2). |
| 4 | Envoi en plusieurs fois : l'enseignant ajoute seulement les notes manquantes ; une note envoyée est bloquée, sauf si la secrétaire renvoie le relevé. |
| 5 | Écrans (enseignant, administrateur, secrétaire), documents, relecture, démo, commit. |
