# Plan des tests de sécurité (à la fin du projet)

Décidé avec le propriétaire le 10/12/2026. **Ces tests se feront à la fin**, quand FRANCK SCHOOL sera en ligne.
Rien n'est lancé pour l'instant.

## 1. Ce qui sera testé

| Site | Où | Remarque |
|---|---|---|
| FRANCK SCHOOL | **En production, en ligne** | Choix du propriétaire |
| L'autre site du propriétaire | Déjà en ligne | Son adresse n'est pas écrite dans le dépôt : elle sera donnée le moment venu |

## 2. Règles à respecter

1. **Tester seulement nos propres sites.** Jamais le site d'une école ou d'un service qui ne nous appartient pas : c'est interdit par la loi.
   Pour l'autre site : il doit appartenir au propriétaire, ou il faut l'accord écrit de son propriétaire.
2. **Avant l'arrivée de vraies écoles**, ou bien **avec des comptes de test** seulement
   (numéros inventés 677123456, 699111222, 655000111). Les attaques simulées ne doivent jamais toucher
   les notes, les présences ou les paiements de vrais élèves.
3. **Lire les règles de l'hébergeur.** Certains hébergeurs bloquent ou suspendent un site qui reçoit
   beaucoup d'attaques, même pour un test. Parfois il faut les prévenir avant.
4. **Paiements Nelsius en mode test seulement** (voir `docs/backend/paiement-nelsius.md`).
5. **Pas de test qui fait tomber le site** : pas de surcharge volontaire.
6. **Une sauvegarde de la base de données juste avant**, pour pouvoir revenir en arrière.
7. **Tester aussi le code** (le dépôt), pas seulement le site : certaines failles ne se voient que dans le code.

## 3. Les outils ECC et à quoi ils servent

### 3.1 Les agents (des « relecteurs » que Claude lance)

| Agent | À quoi il sert | Exemple concret |
|---|---|---|
| `security-reviewer` | Cherche les failles dans le code : secrets écrits dans le code, injection SQL, XSS, accès non autorisé | Trouve une page qui affiche un texte tapé par un parent sans le protéger |
| `php-reviewer` | Relit le code Laravel/PHP : qualité, sécurité, requêtes Eloquent | Signale une requête qui oublie de filtrer par école |
| `react-reviewer` | Relit les écrans React : bugs, accessibilité, sécurité côté navigateur | Signale un lien externe mal protégé |
| `code-reviewer` | Relecture générale du code | Fonction trop longue, erreur non traitée |
| `silent-failure-hunter` | Trouve les erreurs « cachées », qui échouent sans rien dire | Un paiement raté que personne ne voit |
| `e2e-runner` | Joue de vrais parcours dans le navigateur et vérifie qu'ils marchent | Connexion du parent, puis paiement, puis reçu |
| `pr-test-analyzer` | Dit s'il manque des tests importants | « Aucun test ne vérifie qu'un parent ne voit pas l'enfant d'un autre » |

### 3.2 Les commandes (à taper avec `/`)

| Commande | À quoi elle sert |
|---|---|
| `/laravel-security` | Règles de sécurité Laravel : connexion, droits, protection des formulaires |
| `/laravel-verification` | Vérification complète du serveur avant mise en ligne |
| `/security-review` | Revue de sécurité guidée, étape par étape |
| `/web-perimeter-owasp-2025-audit` | Contrôle le site en ligne selon la liste OWASP 2025 des grandes failles du web |
| `/security-bounty-hunter` | Cherche les failles comme un chasseur de primes (« bug bounty ») |
| `/production-audit` | Bilan du site en production : prêt ou pas |
| `/browser-qa` | Teste le site en ligne dans un navigateur (erreurs, téléphone et ordinateur, accessibilité), puis verdict « on publie / on ne publie pas » |
| `/canary-watch` | Surveille le site juste après une mise à jour, pour voir si quelque chose s'est cassé |
| `/benchmark` | Mesure la vitesse du site et compare avant et après |
| `/quality-gate` et `/verification-loop` | Dernier contrôle avant de livrer : tests, style, construction |
| `/security-scan` | Vérifie la configuration de Claude et des agents eux-mêmes (pas le site) |

**Attention :** certains de ces outils ne sont connus que par leur courte description.
Claude lira chaque outil en entier avant de s'en servir.

## 4. Claude BugHunter

Dépôt GitHub `elementalsouls/Claude-BugHunter` (environ 37 000 étoiles au 10/12/2026) :
un paquet de compétences pour Claude Code qui sert à **chercher des failles**
(85 compétences, 16 commandes, 681 exemples de failles déjà publiées, rangés en 24 familles).
Il existe une copie allégée : `AvalancheTurkey/Claude-BugHunter-Lite` (25 compétences).

**Avant de l'utiliser :**

1. Le cloner **hors du dépôt** avec `graphify clone`, et lire son code. Il ajoute des instructions et parfois
   des scripts que Claude exécuterait.
2. Garder seulement les compétences utiles à une application Laravel + React.
3. L'utiliser seulement sur nos propres sites, avec les règles de la partie 2.

**Exemples de ce qu'on cherchera :**

- un parent peut-il ouvrir la fiche ou les notes d'un enfant qui n'est pas le sien ?
- une secrétaire d'une école peut-elle voir les données d'une autre école ?
- peut-on marquer un paiement comme payé sans passer par Nelsius ?
- peut-on deviner ou réutiliser le lien d'un reçu ou d'un bulletin ?
- peut-on se connecter en essayant beaucoup de mots de passe ?

## 5. Ordre conseillé

| Étape | Quoi | Outils |
|---|---|---|
| 1 | **Le code** | `security-reviewer`, `php-reviewer`, `react-reviewer`, `/laravel-security` |
| 2 | **Le site en ligne** | `/web-perimeter-owasp-2025-audit`, `/browser-qa`, `e2e-runner` |
| 3 | **Attaque simulée** | BugHunter, avec des comptes de test seulement |
| 4 | **Bilan** | `/production-audit`, puis `/canary-watch` après chaque correction |

Chaque faille trouvée est classée (CRITIQUE, HAUTE, MOYENNE, BASSE), corrigée, puis testée de nouveau.
Les failles CRITIQUES et HAUTES sont corrigées avant l'arrivée des écoles.

## 6. Ce qui existe déjà

- `docs/audits/audit-secretaire-administrateur-v1.md`, § 10 : risques de sécurité déjà identifiés.
- Le serveur sépare déjà les écoles (chaque donnée porte l'identifiant de son école) et a des tests Pest pour cela.

## 7. Comment refaire le PDF de ces notes

Le PDF `docs/pdf/FRANCK_SCHOOL_Paiement_et_Securite.pdf` réunit cette note et `docs/backend/paiement-nelsius.md`.
La page de couverture est dans `docs/securite/couverture-paiement-securite.md`.

```bash
cd docs/outils
cat ../securite/couverture-paiement-securite.md ../backend/paiement-nelsius.md ../securite/plan-tests-securite.md > /tmp/paiement-securite.md
node build.js /tmp/paiement-securite.md ../pdf/FRANCK_SCHOOL_Paiement_et_Securite.pdf
```
