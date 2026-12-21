# Lot 11 — Étape 4 : bilan des tests de sécurité

Date : 21/12/2026. Tout a été fait **en local**, sur notre propre site, avec des comptes de test
(numéros inventés 677123456, 699111222, 655000111). Aucun vrai élève, aucun site extérieur, aucune vraie clé Nelsius.

Détail de chaque étape :
- [Étape 1 — le code](etape-1-code.md)
- [Étape 2 — le site lancé en local](etape-2-site-local.md)
- [Étape 3 — attaque simulée](etape-3-attaque-simulee.md)

## Le résultat en une phrase

**Aucune faille CRITIQUE ni HAUTE dans le code de FRANCK SCHOOL.** 4 failles ont été corrigées, 23 alertes
de bibliothèques serveur aussi. Il reste 1 faille MOYENNE à corriger et des réglages à faire le jour de la mise en ligne.

## Toutes les failles

| N° | Faille | Niveau | État |
|---|---|---|---|
| 1.1 | Une secrétaire se rattachait comme parent de n'importe quel élève | MOYENNE | ✅ corrigée et testée |
| 1.2 | Blocage du compte d'un parent par un inconnu, et détection des numéros de parents | MOYENNE | ⏳ **à corriger au prochain passage** |
| 1.3 | `trustProxies` pas réglé (adresses IP derrière un relais) | MOYENNE | 🌐 à la mise en ligne |
| 1.4 | Droits « Supprimer » et « Anciennes années » jamais contrôlés | BASSE | ✅ corrigée et testée |
| 1.5 | « Mot de passe oublié » plus lent quand le compte existe | BASSE | 🌐 à la mise en ligne (file d'e-mails) |
| 1.6 | Cookie de session sans « Secure » si la variable est oubliée | BASSE | 🌐 à la mise en ligne |
| 2.1 | En-têtes de sécurité absents (clickjacking…) | MOYENNE | ✅ corrigée et testée |
| Bibl. | 23 alertes Composer (Symfony, Guzzle), `axios`, `shadcn`/`cross-spawn` | jusqu'à CRITIQUE | ✅ corrigées (0 alerte serveur) |
| Bibl. | `react-router-dom` 6 | BASSE pour nous | ⏳ lors d'une prochaine grande mise à jour (passage à la version 7) |

## Les 19 attaques simulées (BugHunter) : toutes bloquées

Parent qui regarde l'enfant d'un autre parent, secrétaire qui regarde une autre école, enseignant qui agit comme
le directeur, faux avis de paiement Nelsius, paiement rejoué, force brute sur les mots de passe et les codes,
cookie de session réutilisé après la déconnexion. Chaque attaque est maintenant un test :
`backend/tests/Feature/Securite/AttaquesLot11Test.php`.

## Preuves

- Suite complète des tests serveur : **929 tests sur 929 passent** (9 326 vérifications).
- `composer audit` : aucune alerte.
- Écrans : `tsc` et `vite build` passent.

## Liste « prêt pour la mise en ligne » (`/production-audit`)

À faire sur le serveur en ligne, **avant l'arrivée des écoles** :

| # | Quoi | Pourquoi |
|---|---|---|
| 1 | `.env` : `APP_ENV=production`, `APP_DEBUG=false` | ne jamais montrer les détails d'une erreur |
| 2 | `.env` : `SESSION_SECURE_COOKIE=true` | cookie de connexion envoyé seulement en HTTPS (faille 1.6) |
| 3 | `.env` : `FRONTEND_URL` = vraie adresse des écrans | le CORS n'accepte qu'elle |
| 4 | `bootstrap/app.php` : `trustProxies(at: [IP du relais])` | faille 1.3 |
| 5 | file d'attente d'e-mails (worker) | faille 1.5 |
| 6 | `php.ini` : `expose_php = Off` | ne pas montrer la version de PHP |
| 7 | vrai certificat HTTPS, puis vérifier l'en-tête HSTS | forcer HTTPS |
| 8 | sauvegarde de la base, puis `/canary-watch` après la mise en ligne | revenir en arrière si besoin |
| 9 | refaire l'étape 2 sur l'adresse en ligne (lecture seule) | vérifier le vrai serveur |

## Ce qui reste à faire

1. **Faille 1.2** (blocage des comptes parents) : compter les échecs par compte **et** par adresse IP, avec le même
   message pour « compte bloqué » et pour « code incorrect ». Une partie des tests de connexion parent sera à réécrire.
2. Les réglages de la mise en ligne ci-dessus.
3. L'autre site du propriétaire : quand son adresse sera donnée (avec l'accord écrit de son propriétaire).
