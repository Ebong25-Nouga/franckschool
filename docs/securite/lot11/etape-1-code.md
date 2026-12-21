# Lot 11 — Étape 1 : le code

Date : 21/12/2026. Relecture complète du serveur (Laravel) et des écrans (React), sans lancer d'attaque.

Outils : agent `security-reviewer` (ECC), listes BugHunter `hunt-laravel`, `hunt-source-leak`, `hunt-sqli`,
`composer audit` et `npm audit` (bibliothèques), recherche directe dans les écrans React.

**Résultat : 0 CRITIQUE, 0 HAUTE.** 3 MOYENNES et 3 BASSES dans le code, et des failles connues dans les bibliothèques.

## Faille 1.1 — Une secrétaire pouvait se rattacher comme parent de n'importe quel élève (MOYENNE) — CORRIGÉE

**Exemple concret :** une secrétaire n'a que le droit « Élèves » (pas la caisse, pas les bulletins).
Son compte a le numéro 655000111. Elle ajoute à l'élève Marie un « parent » avec ce même numéro.
Le serveur rattachait cette fiche à **son propre compte**, avec l'accès à l'espace parent.
Elle pouvait alors voir les reçus et les bulletins de Marie, et lancer un paiement.

**Cause :** `GererTuteurs::compteLibre` prenait n'importe quel compte de l'école qui avait ce numéro, même un compte du personnel.

**Correction :** `backend/app/Domaines/Eleves/Actions/GererTuteurs.php`. Un compte du personnel n'est rattaché
comme parent que si la personne qui fait le lien a le droit « Parents » (le directeur, par exemple).
Un compte qui est seulement parent est rattaché comme avant. Un enseignant qui est aussi parent peut toujours
être relié par le directeur.

**Preuve :** test `lot 11 : une secrétaire sans le droit « parents » ne se rattache pas comme parent d'un élève`
(`backend/tests/Feature/Eleves/ElevesEtTuteursTest.php`). L'ancien test « un enseignant qui est aussi parent » passe toujours.

## Faille 1.2 — Blocage et détection des comptes parents (MOYENNE) — CORRIGÉE

**Exemple concret :** quelqu'un tape 5 faux codes avec le numéro d'un parent. Le compte du parent est bloqué
30 minutes, pour tous ses appareils. Le message « compte bloqué » est différent de « numéro ou code incorrect » :
il révèle donc que ce numéro est celui d'un parent de l'école.

**Fichier :** `backend/app/Http/Controllers/Compte/ConnexionParentController.php` (lignes 55-114).

**Correction (même session, après le bilan) :** `ConnexionParentController.php`.
- Les codes faux sont comptés par **numéro + appareil** (adresse IP), et non plus par compte pour tout le monde.
  L'attaquant ne bloque que lui-même : le vrai parent entre toujours depuis son téléphone.
- Un numéro **inconnu** est compté et bloqué exactement comme le numéro d'un parent, avec le même message
  (« Trop d'essais avec ce numéro sur cet appareil ») : on ne peut plus deviner qui est parent.
- Plafond discret de **50 codes faux par jour et par compte**, tous appareils confondus : au-delà, même le bon code
  reçoit « Numéro ou code incorrect ». Deviner un code de 6 chiffres en changeant d'appareil devient impossible.
- Le compte n'est plus bloqué en base, et les sessions du parent ne sont plus fermées par un inconnu.

**Preuve :** 3 nouveaux tests dans `backend/tests/Feature/Compte/ConnexionParentTest.php`
(l'inconnu ne bloque que son appareil ; même message pour un numéro inconnu ; plafond de 50 par jour),
plus l'ancien test de blocage et l'attaque 5c de l'étape 3, qui passent toujours. Suite complète : 932/932.

## Faille 1.3 — `trustProxies` pas réglé (MOYENNE, à la mise en ligne)

**Exemple concret :** derrière un relais (nginx, Cloudflare), toutes les demandes arrivent avec la même adresse IP.
5 mauvais mots de passe bloqueraient alors la connexion de **toutes** les écoles.

**Quoi faire à la mise en ligne :** dans `backend/bootstrap/app.php`, `$middleware->trustProxies(at: ['<IP du relais>'])`,
avec la liste exacte des relais (jamais `'*'`, sinon l'adresse IP devient falsifiable). Déjà noté en B58 et B72.

## Faille 1.4 — Les droits « Supprimer » et « Anciennes années » n'étaient jamais contrôlés (BASSE) — CORRIGÉE

**Exemple concret :** le directeur ne coche pas « Supprimer » pour sa secrétaire, qui a seulement « Élèves ».
Elle pouvait quand même mettre la fiche d'un élève à la corbeille.

**Correction :** `backend/routes/api/ecole.php`. La suppression d'un élève demande maintenant `droit:supprimer`,
et les anciennes années demandent `droit:archives`.

**Preuve :** test `lot 11 : supprimer un élève et voir les anciennes années demandent leurs propres droits`.

**Remarque :** le droit « Masquer » existe dans la liste, mais aucune action « masquer » n'existe encore côté serveur.
Il n'y a donc rien à protéger pour l'instant.

## Faille 1.5 — « Mot de passe oublié » plus lent quand le compte existe (BASSE) — À LA MISE EN LIGNE

Le texte de la réponse est le même, mais l'e-mail est envoyé tout de suite : la réponse est plus lente
quand l'adresse existe. Le risque reste faible, car les essais sont limités (5 par minute, 3 par heure pour une même adresse).
**À faire :** envoyer l'e-mail dans une file d'attente (un « worker » de file sur le serveur en ligne).

## Faille 1.6 — Cookie de session sans « Secure » si la variable est oubliée (BASSE) — À LA MISE EN LIGNE

**À faire :** dans le `.env` de production, `SESSION_SECURE_COOKIE=true`, `APP_ENV=production` et `APP_DEBUG=false`.

## Bibliothèques (paquets utilisés par le projet)

| Où | Avant | Correction | Après |
|---|---|---|---|
| Serveur (Composer) | 23 alertes dans 6 paquets : Symfony (http-foundation, http-kernel, mime, mailer, error-handler, routing) et Guzzle, dont 8 HAUTES | mises à jour de correction (même version principale) | **0 alerte** |
| Écrans (npm) | `axios` HAUTE | mis à jour (1.22.0) | corrigé |
| Écrans (npm) | `shadcn` (et `cross-spawn` CRITIQUE) livré avec le site | rangé dans les outils de travail (`devDependencies`) : il ne part plus avec le site | corrigé |
| Écrans (npm) | `react-router-dom` 6 (redirections, calcul lent) | **pas de passage à la version 7** pour l'instant | risque BAS pour nous : l'application ne navigue jamais vers une adresse donnée par un visiteur et n'utilise pas de rendu serveur. À faire lors d'une prochaine grande mise à jour |

Preuve : `composer audit` → « No security vulnerability advisories found ». Les écrans se construisent (`tsc` et `vite build` OK).

## Vérifié et trouvé sain

- Chaque route d'école vérifie que la personne a un compte valide dans **cette** école, avant de chercher l'élève ou la classe.
- Toutes les données métier sont filtrées par école (`AppartientAUneEcole`).
- Un parent ne voit que ses enfants : scolarité, reçus, bulletins publiés, présences, paiement en ligne.
- Un enseignant ne touche qu'à ses matières et à sa classe principale.
- Webhooks Nelsius : signature vérifiée, état relu chez Nelsius, montant exact, pas de double encaissement.
- Deux encaissements en même temps ne donnent pas deux reçus (verrous).
- Connexion : limites de tentatives, même message pour un compte inconnu ou un mauvais mot de passe, codes hachés et à usage unique.
- Pas d'injection SQL, pas de HTML brut (ni dans React ni dans les vues PDF), fichiers envoyés contrôlés.
- Aucun secret dans le dépôt, aucun vrai numéro, aucun jeton dans le navigateur.
