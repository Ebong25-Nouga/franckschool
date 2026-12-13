# Parties 3 et 4 — Une évaluation par séquence, envoi en plusieurs fois (décision 083)

> Date : 13/12/2026. Suite de `partie-1-seulement-des-nombres.md` (parties 1 et 2 faites).

## Partie 3 — Combien d'évaluations

- **Une seule évaluation par matière et par séquence.**
  Exemple : M. KAMGA crée « Devoir » en Mathématiques 4e A, séquence 1.
  Une 2e évaluation pour la séquence 1 est refusée :
  « Il y a déjà une évaluation pour la Séquence 1 : une seule par séquence.
  Plusieurs devoirs ? Faites vous-même le calcul et tapez une seule note. »
- **Dates réglées « Pour le trimestre »** : 2 évaluations au total.
  La 1re compte pour la séquence 1, la 2e pour la séquence 2,
  et la séquence 2 vient après la séquence 1 :
  « Les dates sont réglées pour tout le 1er trimestre : créez d'abord l'évaluation de la Séquence 1. »
- La règle est vérifiée sous le verrou du relevé (deux clics en même temps ne créent pas deux évaluations).
- Les anciennes données (plusieurs évaluations dans une séquence) restent lisibles :
  le calcul des moyennes avec les poids ne change pas.

## Partie 4 — Envoi en plusieurs fois

- Nouvelles colonnes dans `notes` : `envoyee_at`, `envoyee_par`, `zero_automatique`.
  Les notes des relevés déjà soumis sont marquées « envoyées » (date de la soumission).
- **Envoyer** (bouton « Envoyer les notes saisies », route `soumettre`) :
  - toutes les notes tapées sont envoyées, même s'il manque des élèves ;
  - exemple : 25 élèves sur 30 notés → 25 notes envoyées, le relevé reste « en cours » ;
  - quand tous les élèves ont leur note → le relevé passe à « soumis » (comme avant).
- **Une note envoyée est bloquée pour l'enseignant** :
  « La note de NGONO Marie est déjà envoyée : pour la changer, demandez au secrétariat de vous renvoyer le relevé. »
  Le barème et le poids ne changent plus, l'évaluation ne peut plus être supprimée.
- **La secrétaire** voit les notes envoyées (pas les brouillons) et le nombre « 25/30 envoyées ».
  Elle peut renvoyer le relevé (« à corriger ») même s'il n'est envoyé qu'en partie.
  L'enseignant corrige ; l'ancienne note reste dans l'historique.
- **Fermeture automatique** : commande `notes:fermer-saisie`, chaque nuit à 00h05 (heure de Douala).
  Pour chaque séquence dont la date de fin de saisie est passée (seulement si l'école a réglé des dates) :
  - les notes tapées mais pas envoyées sont envoyées ;
  - chaque élève sans note reçoit **0** (« 0 automatique ») ;
  - le relevé passe à « soumis » et attend la validation de la secrétaire ;
  - un relevé renvoyé pour correction n'est pas touché ; relancer la commande ne change rien.
  - Sur le vrai serveur : une tâche cron `php artisan schedule:run` chaque minute.

## Écrans (démonstration)

- Professeur : plus de bouton « + Évaluation » ; cadenas sur les notes envoyées ;
  bouton « Envoyer les notes saisies » ; « 25/30 envoyées ».
- Secrétaire : « 25/30 envoyées » dans la liste des relevés.

## Tests

- `tests/Feature/Evaluations/EnvoiPartielTest.php` : une évaluation par séquence, ordre du trimestre,
  envoi en partie, note envoyée bloquée, renvoi par la secrétaire, historique.
- `tests/Feature/Evaluations/FermerSaisieTest.php` : 0 automatique, brouillons envoyés,
  relevé soumis, relevé renvoyé non touché, deuxième passage sans effet, pas de dates = rien.
