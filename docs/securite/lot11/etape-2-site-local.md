# Lot 11 — Étape 2 : le site lancé en local

Date : 21/12/2026. Le serveur a été lancé ici (`php artisan serve`, port 8099), puis visité
comme le ferait un inconnu, sans compte. Aucun site extérieur n'a été visé.

Outils : contrôle OWASP 2025 de la « périphérie » du site (`/web-perimeter-owasp-2025-audit`),
compétences BugHunter `hunt-source-leak`, `hunt-cors`, `hunt-clickjacking`, `hunt-api-misconfig`.

## Ce qui a été essayé et le résultat

| Essai | Exemple concret | Résultat |
|---|---|---|
| Lire les fichiers secrets | ouvrir `/.env`, `/storage/logs/laravel.log`, `/.git/config`, `/composer.json`, `/vendor/autoload.php` | **Bloqué** (404 partout) |
| Pages de débogage | `/_ignition/health-check`, `/telescope` | **Bloqué** (404) |
| Erreur bavarde | adresse inconnue, JSON cassé envoyé à la connexion | **Sain** : seulement « Élément introuvable. », aucun nom de fichier ni de classe |
| CORS : un site pirate appelle notre API | origine `https://pirate.example` | **Bloqué** : seule l'adresse des écrans FRANCK SCHOOL est acceptée |
| Route protégée sans jeton, ou avec un faux jeton | `/api/v1/compte` | **Bloqué** (401) |
| En-têtes de sécurité | lire les en-têtes de `/api/v1/tarifs` | **FAILLE** (voir ci-dessous) |

## Faille 2.1 — En-têtes de sécurité absents (MOYENNE) — CORRIGÉE

**Ce que c'est :** le serveur n'envoyait pas les en-têtes qui disent au navigateur de se protéger.

**Exemple concret :** un site pirate pouvait afficher une page FRANCK SCHOOL dans un cadre
invisible et faire cliquer un parent sur un bouton sans qu'il le sache (« clickjacking »).
Un navigateur pouvait aussi deviner le type d'un fichier téléchargé au lieu de suivre celui donné par le serveur.

**Correction :**
- nouveau middleware `backend/app/Socle/Http/EnTetesSecurite.php`, ajouté à toutes les réponses dans `backend/bootstrap/app.php` ;
- en-têtes ajoutés : `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy` (caméra, micro et position interdits) ;
- `Strict-Transport-Security` (forcer HTTPS) seulement quand le site est en HTTPS, pour ne pas casser le site local ;
- un en-tête déjà posé (par exemple par les téléchargements de PDF) n'est pas écrasé.

**Preuve :**
- sur le site lancé ici, les 4 en-têtes sont maintenant présents ;
- test `backend/tests/Feature/Socle/EnTetesSecuriteTest.php` (en-têtes présents, HSTS seulement en HTTPS).

## À régler le jour de la mise en ligne (pas des failles du code)

| Point | Niveau | Quoi faire |
|---|---|---|
| `APP_DEBUG=true` dans le `.env` local et dans `.env.example` | HAUTE **en production seulement** | sur le serveur en ligne : `APP_ENV=production` et `APP_DEBUG=false` |
| `X-Powered-By: PHP/8.3.6` montre la version de PHP | BASSE | sur l'hébergeur : `expose_php = Off` dans `php.ini` |
| `FRONTEND_URL` | — | mettre la vraie adresse des écrans en ligne (le CORS n'accepte qu'elle) |
| Certificat HTTPS | — | vérifier le vrai certificat une fois en ligne |

Ces points sont repris dans le bilan (étape 4).
