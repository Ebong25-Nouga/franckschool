# Lot 11 — Étape 3 : attaque simulée

Date : 21/12/2026. Le propriétaire a donné son accord. Nous avons attaqué **seulement notre propre code**,
en local, avec des tests Pest. Aucun site extérieur, aucun vrai argent (Nelsius est simulé).

Fichier des attaques : `backend/tests/Feature/Securite/AttaquesLot11Test.php` (19 tests).
Chaque test joue un attaquant qui **doit échouer**. Si un jour une attaque réussit, le test devient rouge.

Commande : `cd backend && php vendor/bin/pest tests/Feature/Securite`
Résultat : **19 tests réussis, 458 vérifications, 0 échec.**

Méthode BugHunter : `bb-methodology` (plan de l'attaque), puis `hunt-idor`, `hunt-auth-bypass`,
`hunt-business-logic`, `hunt-race-condition`, `hunt-brute-force`, `hunt-session`, et `triage-validation`
pour vérifier chaque résultat (témoin qui marche + contrôle négatif, jamais « juste un code 200 »).

Le décor : Collège Les Étoiles (4e A : Luc, Marie, Paul) et une autre école, le Lycée du Lundi.
Parent A = maman de Marie. Parent B = papa de Luc. Numéros inventés seulement.

## Résumé

| N° | Attaque | Compétence BugHunter | Résultat |
|---|---|---|---|
| 1 | Parent A lit l'élève, les notes, le reçu, le bulletin de l'enfant du parent B | hunt-idor | **Bloqué** |
| 1b | Parent A paie pour l'enfant de B ; B suit le paiement de A | hunt-idor | **Bloqué** |
| 1c | Parent B lit, marque ou archive les messages de A | hunt-idor | **Bloqué** |
| 2 | Secrétaire d'une autre école lit ou modifie un élève et un paiement des Étoiles | hunt-idor (multi-école) | **Bloqué** |
| 2b | Même secrétaire glisse le numéro d'un parent des Étoiles dans sa demande | hunt-idor (numéro dans le corps) | **Bloqué** |
| 3 | Enseignant publie les bulletins, encaisse, change les frais | hunt-auth-bypass (contrôle par fonction) | **Bloqué** |
| 3b | Parent ou secrétaire sans le droit publie les bulletins | hunt-auth-bypass | **Bloqué** |
| 4 | Faux avis Nelsius (signature absente, inventée, autre secret, corps changé) | hunt-business-logic | **Bloqué** |
| 4b | Avis bien signé mais Nelsius ne confirme pas | hunt-business-logic | **Bloqué** |
| 4c | Avis rejoué 3 fois | hunt-race-condition | **Bloqué** (encaissé 1 fois) |
| 4d | Page de retour rejouée après l'avis | hunt-race-condition | **Bloqué** (encaissé 1 fois) |
| 5 | 5 mots de passe faux en changeant X-Forwarded-For | hunt-brute-force | **Bloqué** (429) |
| 5b | 20 mots de passe faux depuis 20 vraies adresses IP | hunt-brute-force | **Bloqué** (429) |
| 5c | Deviner le code parent de 6 chiffres | hunt-brute-force | **Bloqué** (429) |
| 5d | Deviner le code reçu par e-mail | hunt-brute-force | **Bloqué** (code mort, puis 429) |
| 6 | Rejouer un cookie de session après la déconnexion | hunt-session | **Bloqué** (401) |
| 6b | Imposer un identifiant de session avant la connexion (fixation) | hunt-session | **Bloqué** |
| 6c | Garder une vieille session après un changement de mot de passe | hunt-session | **Bloqué** (401) |
| 6d | Secrétaire désactivée qui garde sa session ouverte | hunt-session | **Bloqué** (404) |

**Failles trouvées : aucune.** Aucune correction du code de l'application n'a été nécessaire.

## Détail de chaque attaque

### 1. IDOR parent — `hunt-idor`

**Essayé :** la maman de Marie se connecte, puis remplace le numéro de Marie par celui de Luc dans l'adresse.
Exemples : `GET /api/v1/etoiles/parent/eleves/{Luc}/scolarite`, `.../{Luc}/bulletins`,
`.../{Luc}/recus/{reçu de Luc}/pdf`, `.../{Luc}/bulletins/{bulletin de Luc}/pdf`.
Ruse en plus : garder le numéro de **Marie** mais mettre le reçu ou le bulletin **de Luc**
(`.../{Marie}/recus/{reçu de Luc}/pdf`). Les notes ont été visées par les bulletins et par
l'adresse des notes de l'enseignant (`GET /evaluations/{id}/notes`). Aussi : fiche élève, présences, photo,
paiement en ligne, et adresses du personnel (`/caisse/recus/...`, `/bulletins/{id}/pdf`).

**Témoin :** le papa de Luc ouvre bien tout cela (200), donc les adresses existent et marchent.

**Résultat : bloqué.** 404 pour l'espace parent, 403 pour les adresses du personnel.
La maman de Marie voit toujours son propre enfant.

### 1b et 1c. Paiement et messages d'un autre parent — `hunt-idor`

**Essayé :** lancer un paiement en ligne pour Luc ; suivre la référence `FS-…` du paiement de Marie
avec le compte du papa de Luc ; marquer « lu » ou archiver un message de la maman de Marie.

**Résultat : bloqué** (404), rien n'a changé en base.

### 2. IDOR école — `hunt-idor`

**Essayé :** une secrétaire du Lycée du Lundi, avec les droits « élèves » et « caisse » chez elle, met les numéros
des Étoiles dans ses adresses : `GET/PUT/DELETE /api/v1/lundi/eleves/{Marie}`, voir la situation de caisse,
encaisser 5 000 FCFA, télécharger le reçu de Marie. Puis la même chose par `/api/v1/etoiles/...`.

**Résultat : bloqué.** 404 partout. Le nom de Marie, sa fiche et les paiements des Étoiles n'ont pas bougé.

### 2b. Numéro caché dans le corps de la demande — `hunt-idor`

**Essayé :** la même secrétaire crée un élève chez elle, puis envoie
`{"tuteur_id": <fiche de la maman de Marie>}` pour rattacher ce parent des Étoiles et lire ses coordonnées.

**Résultat : bloqué.** 422 « Ce parent n'existe pas dans votre école. », aucun lien créé.

### 3 et 3b. Rôles — `hunt-auth-bypass`

**Essayé :** M. KAMGA (enseignant) appelle `POST /bulletins/publier`, `POST /bulletins/preparer`, change
l'appréciation d'un bulletin (il n'est pas professeur principal), encaisse, change les frais de 4e à 1 000 FCFA,
lit le journal, crée une secrétaire. Puis un parent et la caissière (sans « bulletins.publier ») tentent de publier.

**Résultat : bloqué** (403). Aucun bulletin publié, frais toujours à 150 000 FCFA, aucun paiement ajouté.

### 4. Faux avis Nelsius — `hunt-business-logic`

**Essayé :** un paiement en ligne de 10 000 FCFA attend. Nelsius simulé répond « payé » : si la signature
était oubliée, l'argent entrerait. L'attaquant envoie l'avis vers `/api/v1/webhooks/nelsius/etoiles` :
sans signature, signature vide, 64 zéros, signée avec un secret deviné, en majuscules, corps changé après
signature. Aussi vers l'adresse du propriétaire `/api/v1/webhooks/nelsius` sans signature.

**Résultat : bloqué.** 401 à chaque fois, paiement toujours « en attente », le reste à payer reste 10 000 FCFA.

### 4b. Secret volé mais paiement pas fait — `hunt-business-logic`

**Essayé :** un avis bien signé disant « payé », alors que Nelsius dit « en attente ».

**Résultat : bloqué.** Le serveur ne croit pas l'avis : il redemande l'état à Nelsius. Rien encaissé.

### 4c et 4d. Avis rejoué — `hunt-race-condition`

**Essayé :** le même avis signé envoyé 3 fois ; puis la page de retour du parent rechargée 2 fois après l'avis.

**Résultat : bloqué.** Une seule transaction pour la référence, un seul paiement ajouté, reste à payer 0.
(Le code verrouille la ligne du paiement pendant l'encaissement, et la base refuse une référence en double.)

### 5. Force brute — `hunt-brute-force`

**Essayé :**
- 5 mots de passe faux sur un compte du personnel, en changeant `X-Forwarded-For` à chaque essai
  (pour faire croire à 5 personnes différentes), puis le bon mot de passe ;
- 20 mots de passe faux depuis 20 vraies adresses IP différentes ;
- deviner le code parent de 6 chiffres (maman de Marie, 699111222), en changeant aussi l'en-tête d'adresse ;
- deviner le code reçu par e-mail : 5 faux, puis encore 6 envois dans la même minute.

**Résultat : bloqué.** 429 au 6e mot de passe (l'en-tête `X-Forwarded-For` n'est pas cru), 429 au 21e essai
sur le compte, 429 au 5e code parent faux (même le bon code est ensuite refusé), code e-mail mort au 5e faux
(410, même le vrai) puis 429 au 11e envoi.

### 6. Session — `hunt-session`

**Essayé :** comme un voleur de cookie. Connexion d'une secrétaire, on garde le cookie de session.
- **Témoin :** ce cookie seul ouvre le compte (`GET /api/v1/moi` → 200).
- **Contrôle négatif :** un cookie inventé n'ouvre rien (401).
- Déconnexion, puis on rejoue l'ancien cookie sur `/moi` et sur la caisse.
- 6b : on impose un identifiant de session **avant** la connexion, la victime se connecte avec.
- 6c : deux appareils connectés ; la victime change son mot de passe sur l'un ; on rejoue l'autre.
- 6d : l'administration désactive une secrétaire pendant qu'elle est connectée.

**Résultat : bloqué.** 401 après la déconnexion (la session est effacée de la base) ; l'identifiant change
à la connexion et l'ancien ne vaut rien ; l'autre appareil est déconnecté après le changement de mot de passe ;
la secrétaire désactivée reçoit 404.

## À retenir pour les tests

Une première version des tests de session « réussissait l'attaque » : c'était un faux positif du banc de test,
pas une faille. Le contrôle négatif (cookie inventé accepté lui aussi) l'a montré. Cause : en test, Laravel garde
la session en mémoire et n'envoie pas les cookies d'une demande JSON sans `withCredentials()`. Les tests
utilisent maintenant la vraie table `sessions` et un navigateur « neuf » à chaque demande (`l11Invite()`).

## Rapport

```text
Lot 11, étape 3 — attaque simulée : terminée.
Fichier de tests : backend/tests/Feature/Securite/AttaquesLot11Test.php (19 tests).
Dernier résultat : 19 réussis, 458 vérifications, 0 échec.
Failles trouvées : 0. Code de l'application : non modifié.
```
