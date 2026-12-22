---
title: "FRANCK SCHOOL"
subtitle: "Lancer le projet sur son ordinateur, puis le mettre en ligne"
couverture: "Guide pas à pas : Laravel (serveur) + React (écrans)"
date: "21/12/2026"
pied: "FRANCK SCHOOL — Guide local et mise en ligne"
---

# Lancer FRANCK SCHOOL et le mettre en ligne

Ce guide a **deux parties** :

- **Partie A** : faire marcher le logiciel **sur votre ordinateur** (pour essayer, montrer, corriger).
- **Partie B** : le **mettre en ligne** sur un vrai serveur, pour que les écoles l'utilisent
  depuis n'importe où (exemple : `https://franckschool.cm`).

## Le principe en une image

FRANCK SCHOOL a **deux morceaux** :

| Morceau | Dossier | Langage | Rôle | Exemple |
|---|---|---|---|---|
| Le **serveur** | `backend/` | Laravel (PHP) | Garde les données dans MySQL, vérifie les droits, fabrique les PDF, envoie les e-mails | « Enregistrer le paiement de 25 000 FCFA » |
| Les **écrans** | `frontend/` | React | Ce que la personne voit et touche dans le navigateur | Le bouton « Encaisser » |

```text
Navigateur  ──►  Écrans React (fichiers HTML/JS)
     │
     └── /api/... ──►  Serveur Laravel  ──►  MySQL
```

**Point important pour React :** sur le serveur en ligne, on **ne fait pas tourner React**. On
**fabrique** les écrans une fois (`npm run build`), ce qui donne un dossier `frontend/dist/`
rempli de fichiers simples (HTML, JS, CSS). Le serveur web (nginx) donne ces fichiers aux
navigateurs, comme des images. Node.js sert seulement à **fabriquer** ce dossier.

---

# Partie A — Sur votre ordinateur (en local)

> Le guide **très détaillé** existe déjà : `docs/mise-en-ligne/lancer-en-local.md`
> (installation des outils, erreurs fréquentes…). Ci-dessous, le résumé complet dans l'ordre.

## A1. Les outils à installer (une seule fois)

| Outil | Version | À quoi il sert | Vérifier |
|---|---|---|---|
| PHP | 8.3 (avec `pdo_mysql`, `gd`, `mbstring`, `xml`, `curl`, `zip`) | Fait tourner Laravel | `php -v` |
| Composer | 2.x | Télécharge les bibliothèques PHP | `composer -V` |
| MySQL | 8 | La base de données | `mysql --version` |
| Node.js | 20 ou plus (avec npm) | Fait tourner / fabrique les écrans React | `node -v` |
| Git | récent | Récupère le projet depuis GitHub | `git --version` |
| Tesseract | 5.x (langues `fra` et `eng`) | Lit les mots dans un bulletin importé | `tesseract --list-langs` |
| Poppler (`pdftoppm`) | récent | Transforme la 1re page d'un bulletin PDF en image pour Tesseract | `pdftoppm -v` |

## A1 bis. Installer Tesseract et Poppler (lecture des bulletins importés)

Le serveur appelle 2 programmes quand une école importe un bulletin :

| Programme | Rôle | Exemple |
|---|---|---|
| **Tesseract** | Lit les mots de l'image, en français et en anglais | Trouve « Nom et prénoms », « Moyenne » |
| **Poppler** (`pdftoppm`) | Transforme la 1re page d'un PDF en image | Un bulletin envoyé en PDF |

**Sans eux, rien ne casse** : l'import marche, mais le logiciel répond « lecture incomplète »
et ne fait pas l'aperçu. Rien à mettre dans le `.env` : Laravel les trouve tout seul.

### Sous Windows

**Étape 1 — Tesseract**

1. Ouvrir `https://github.com/UB-Mannheim/tesseract/wiki` et télécharger l'installateur
   `tesseract-ocr-w64-setup-….exe`.
2. Le lancer. À l'écran « Choose Components », ouvrir « Additional language data » et
   cocher **French**.
3. Garder le dossier proposé : `C:\Program Files\Tesseract-OCR`.

**Étape 2 — Poppler**

1. Ouvrir `https://github.com/oschwartz10612/poppler-windows/releases` et télécharger
   le fichier `Release-….zip`.
2. Le décompresser dans `C:\poppler`. Le dossier `C:\poppler\Library\bin` doit exister.

**Étape 3 — Ajouter les 2 dossiers au PATH**

1. Touche Windows, taper « variables d'environnement ».
2. Ouvrir « Modifier les variables d'environnement système », puis le bouton
   **Variables d'environnement**.
3. En bas, choisir **Path**, puis **Modifier**.
4. **Nouveau** : `C:\Program Files\Tesseract-OCR`.
5. **Nouveau** : `C:\poppler\Library\bin`.
6. **OK** trois fois.

**Étape 4 — Vérifier** : fermer **tous** les terminaux, en ouvrir un nouveau, puis :

```bash
tesseract --list-langs
pdftoppm -v
```

La 1re commande doit afficher `eng` et `fra` ; la 2e un numéro de version.

**Étape 5** : relancer `php artisan serve --port=8000` (il doit démarrer **après** le
changement du PATH).

### Sur Mac

```bash
brew install tesseract tesseract-lang poppler
tesseract --list-langs
pdftoppm -v
```

Puis relancer `php artisan serve`.

### Sous Linux (Ubuntu, Debian)

```bash
sudo apt-get update
sudo apt-get install -y tesseract-ocr tesseract-ocr-fra poppler-utils
tesseract --list-langs
pdftoppm -v
```

### Test dans le logiciel

1. Se connecter et aller sur l'écran d'import de bulletin.
2. Envoyer un bulletin (photo ou PDF).
3. L'aperçu s'affiche avec les noms et les moyennes repérés : tout marche.
4. Le logiciel dit « lecture incomplète » : Tesseract ou Poppler n'est pas trouvé.
   Refaire l'étape « Vérifier », puis relancer le serveur.

## A2. Récupérer le projet

```bash
git clone https://github.com/Ebong25-Nouga/franckschool.git
cd franckschool
git checkout installation-initiale
```

## A3. Créer la base MySQL

```bash
sudo mysql
```

Puis, dans MySQL :

```sql
CREATE DATABASE franckschool CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'franckschool'@'localhost' IDENTIFIED BY 'franckschool';
GRANT ALL PRIVILEGES ON franckschool.* TO 'franckschool'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

## A4. Préparer le serveur Laravel

```bash
cd backend
composer install
cp .env.example .env
php artisan key:generate
```

Dans le fichier `backend/.env`, mettez une adresse secrète pour le Super Admin (8 caractères
ou plus, minuscules, chiffres, tirets), par exemple :

```text
FRANCKSCHOOL_ADRESSE_ADMIN=ac-mon-adresse-2026
```

Puis créez les tables :

```bash
php artisan migrate
```

Créer votre compte Super Admin : suivez `docs/mise-en-ligne/creer-compte-proprietaire.md`.

## A5. Préparer les écrans React

```bash
cd ../frontend
npm install
```

Créez le fichier `frontend/.env.local` avec **une seule ligne** :

```text
VITE_API=true
```

**Explication :** sans cette ligne, les écrans montrent des **données inventées** (mode
démonstration). Avec, ils lisent et écrivent dans votre MySQL.

## A6. Lancer (4 fenêtres de terminal)

| Fenêtre | Dossier | Commande | Rôle |
|---|---|---|---|
| 1 | `backend/` | `php artisan serve --port=8000` | Le serveur Laravel |
| 2 | `backend/` | `php artisan queue:work` | Envoie les e-mails et notifications en arrière-plan |
| 3 | `backend/` | `php artisan schedule:work` | Tâches de chaque jour (fermer les notes, rappels d'abonnement…) |
| 4 | `frontend/` | `npm run dev -- --port 5173` | Les écrans React |

Ouvrez ensuite :

- `http://localhost:5173` pour les écoles (administrateur, secrétaire, enseignant, parent) ;
- `http://localhost:5173/ac-mon-adresse-2026` (votre adresse secrète) pour le Super Admin.

**Les e-mails en local :** ils ne partent pas vraiment. Lisez-les en bas du fichier
`backend/storage/logs/laravel.log`.

**Arrêter :** `Ctrl + C` dans chaque fenêtre.

## A7. Lancer les tests (pour vérifier que rien n'est cassé)

```bash
cd backend && php vendor/bin/pest
cd ../frontend && npx tsc --noEmit -p tsconfig.app.json && npx vite build
```

---

# Partie B — Mettre en ligne

## B1. Ce qu'il faut acheter / louer

| Quoi | Exemple | Pourquoi |
|---|---|---|
| Un **serveur VPS** sous **Ubuntu 24.04** | 4 processeurs, 8 Go de mémoire, 80 Go de disque | Il fait tourner Laravel, MySQL et donne les écrans. Le test de charge local a montré environ 300 à 500 personnes actives **en même temps** avec 4 processeurs. |
| Un **nom de domaine** | `franckschool.cm` | L'adresse que les écoles tapent |
| Un **service d'e-mails** (SMTP) | Le fournisseur donne hôte, port, identifiant, mot de passe | Codes de connexion, mot de passe oublié |

Chez le vendeur du domaine, créez un enregistrement **A** : `franckschool.cm` → l'adresse IP du
serveur (même chose pour `www`).

## B2. Installer les programmes sur le serveur (une seule fois)

Connectez-vous au serveur (`ssh root@ADRESSE_IP`), puis :

```bash
apt-get update && apt-get upgrade -y
apt-get install -y nginx mysql-server redis-server supervisor git unzip curl certbot python3-certbot-nginx
apt-get install -y php8.3-fpm php8.3-cli php8.3-mysql php8.3-gd php8.3-mbstring php8.3-xml php8.3-curl php8.3-zip php8.3-redis php8.3-bcmath php8.3-intl
apt-get install -y tesseract-ocr tesseract-ocr-fra poppler-utils
```

Composer et Node.js (Node sert **seulement à fabriquer** les écrans) :

```bash
curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer
curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs
```

| Programme | Rôle |
|---|---|
| **nginx** | La porte d'entrée : donne les écrans React et passe `/api` à Laravel |
| **php8.3-fpm** | Fait tourner Laravel pour chaque demande (plusieurs à la fois) |
| **MySQL** | Les données |
| **Redis** | Mémoire rapide : cache, limites anti-abus, file d'attente |
| **supervisor** | Garde la file d'attente allumée, et la relance si elle s'arrête |
| **certbot** | Le cadenas `https://` gratuit (Let's Encrypt) |
| **Tesseract / Poppler** | Lire les bulletins importés |

**Vérifier Tesseract et Poppler sur le serveur :**

```bash
tesseract --list-langs                      # doit afficher eng et fra
pdftoppm -v                                 # doit afficher une version
sudo -u www-data which tesseract pdftoppm   # doit afficher /usr/bin/tesseract et /usr/bin/pdftoppm
```

La 3e commande vérifie que l'utilisateur du site (`www-data`) trouve bien les 2 programmes.
Après l'installation de PHP (B12), redémarrer PHP : `systemctl restart php8.3-fpm`.
Test final : importer un bulletin dans le logiciel (voir « Test dans le logiciel » en A1 bis).

## B3. La base de données

```bash
mysql_secure_installation
mysql
```

```sql
CREATE DATABASE franckschool CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'franckschool'@'localhost' IDENTIFIED BY 'UN_MOT_DE_PASSE_LONG_DE_20_CARACTERES';
GRANT ALL PRIVILEGES ON franckschool.* TO 'franckschool'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

**Attention :** ce mot de passe ne va **jamais** sur GitHub, seulement dans le `.env` du serveur.

## B4. Récupérer le projet sur le serveur

```bash
mkdir -p /var/www && cd /var/www
git clone https://github.com/Ebong25-Nouga/franckschool.git
cd franckschool && git checkout installation-initiale
```

## B5. Installer le serveur Laravel

```bash
cd /var/www/franckschool/backend
composer install --no-dev --optimize-autoloader
cp .env.example .env
php artisan key:generate
```

Ouvrez le `.env` (`nano .env`) et changez ces lignes :

| Ligne | Valeur en ligne | Pourquoi |
|---|---|---|
| `APP_ENV` | `production` | Mode « vrai site » |
| `APP_DEBUG` | `false` | Sinon une erreur montre des secrets à l'écran |
| `APP_URL` | `https://franckschool.cm` | L'adresse du site |
| `FRONTEND_URL` | `https://franckschool.cm` | Les écrans sont à la même adresse (connexion par cookie) |
| `DB_PASSWORD` | le mot de passe de B3 | Accès à MySQL |
| `CACHE_STORE` | `redis` | Plus rapide que la base de données |
| `QUEUE_CONNECTION` | `redis` | File d'attente plus rapide |
| `SESSION_SECURE_COOKIE` | `true` (ligne à ajouter) | Le cookie de connexion ne voyage qu'en `https` |
| `MAIL_MAILER` | `smtp` | Les e-mails partent vraiment |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS` | donnés par votre fournisseur d'e-mails | |
| `FRANCKSCHOOL_ADRESSE_ADMIN` | votre adresse secrète | Entrée du Super Admin |
| `GEMINI_API_KEY` | votre clé Gemini (vide = assistant IA éteint) | Assistant IA des secrétaires |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | remplies par `php artisan webpush:vapid` | Notifications sur le téléphone |

**Les clés Nelsius ne vont pas dans le `.env`** : elles se collent dans les Paramètres du
logiciel et sont gardées chiffrées dans la base.

Le jour venu, le papier `heberger-pas-a-pas.md` reprend tout dans l'ordre, case par case.

**Gardez une copie du `.env` ailleurs (clé USB, coffre).** Si `APP_KEY` est perdue, les clés
chiffrées ne peuvent plus être lues.

Ensuite :

```bash
php artisan migrate --force
php artisan config:cache
php artisan route:cache
php artisan view:cache
chown -R www-data:www-data storage bootstrap/cache
chmod -R 775 storage bootstrap/cache
```

Créez le compte Super Admin : `docs/mise-en-ligne/creer-compte-proprietaire.md`.

## B6. Fabriquer les écrans React

C'est ici qu'on « installe » React sur le serveur : on le **fabrique** une fois.

```bash
cd /var/www/franckschool/frontend
npm ci
VITE_API=true npm run build
```

**Explication :**

- `npm ci` installe les bibliothèques exactement comme dans `package-lock.json`.
- `VITE_API=true` : les écrans parlent au vrai serveur (pas aux données inventées).
- On ne met **pas** `VITE_API_URL` : les écrans et l'API sont à la même adresse
  (`franckschool.cm` et `franckschool.cm/api`). C'est le plus simple et le plus sûr pour le
  cookie de connexion.
- On ne met **pas** `VITE_ROUTER=hash` : les adresses restent propres
  (`franckschool.cm/activer/...`) ; nginx s'en occupe (B7).
- Résultat : le dossier `frontend/dist/`. C'est **lui** que nginx donne aux navigateurs.

**Fabriquer sur votre ordinateur à la place ?** C'est possible : lancez la même commande chez
vous, puis copiez le dossier sur le serveur :
`scp -r dist root@ADRESSE_IP:/var/www/franckschool/frontend/`. Alors Node.js n'est pas
nécessaire sur le serveur.

## B7. Régler nginx (la porte d'entrée)

Créez le fichier `/etc/nginx/sites-available/franckschool` :

```nginx
server {
    listen 80;
    server_name franckschool.cm www.franckschool.cm;

    # Les écrans React (le dossier fabriqué en B6)
    root /var/www/franckschool/frontend/dist;
    index index.html;
    client_max_body_size 20M;
    server_tokens off;

    # L'API et la connexion vont à Laravel
    location ~ ^/(api|sanctum)(/|$) {
        root /var/www/franckschool/backend/public;
        try_files $uri /index.php?$query_string;
    }

    location = /index.php {
        root /var/www/franckschool/backend/public;
        include snippets/fastcgi-php.conf;
        fastcgi_param SCRIPT_FILENAME /var/www/franckschool/backend/public/index.php;
        fastcgi_pass unix:/run/php/php8.3-fpm.sock;
    }

    # Toute autre adresse (ex. /activer/..., l'adresse secrète) : l'écran React
    location / {
        try_files $uri $uri/ /index.html;
    }

    location ~ /\. { deny all; }
}
```

Activez-le :

```bash
ln -s /etc/nginx/sites-available/franckschool /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
```

`nginx -t` doit dire `syntax is ok`.

## B8. Le cadenas https (gratuit)

```bash
certbot --nginx -d franckschool.cm -d www.franckschool.cm
```

Certbot ajoute le `https` à nginx et renouvelle le certificat tout seul.

## B9. Laravel derrière nginx : la vraie adresse IP

Les blocages anti-abus (5 codes faux, par exemple) se font par adresse IP. Derrière un relais,
Laravel doit lire la vraie IP du visiteur. C'est la ligne **B72** de
`docs/backend/a-faire-backend.md` (point 1.3 du lot 11) : régler `trustProxies` dans
`backend/bootstrap/app.php`. Si nginx parle directement à php-fpm sur la même machine, il n'y a
rien à faire ; si vous ajoutez Cloudflare ou un autre relais devant, il faut y mettre ses adresses.

## B10. Garder la file d'attente allumée (supervisor)

Créez `/etc/supervisor/conf.d/franckschool-file.conf` :

```ini
[program:franckschool-file]
command=php /var/www/franckschool/backend/artisan queue:work redis --sleep=3 --tries=3 --max-time=3600
user=www-data
numprocs=2
process_name=%(program_name)s_%(process_num)02d
autostart=true
autorestart=true
stopwaitsecs=3600
stdout_logfile=/var/www/franckschool/backend/storage/logs/file-attente.log
```

```bash
supervisorctl reread && supervisorctl update && supervisorctl status
```

Vous devez voir `franckschool-file_00   RUNNING` (et `_01`).

## B11. Les tâches de chaque jour (cron)

```bash
crontab -u www-data -e
```

Ajoutez la ligne :

```text
* * * * * cd /var/www/franckschool/backend && php artisan schedule:run >> /dev/null 2>&1
```

Elle lance chaque minute le planificateur, qui fait à l'heure prévue : fermer la saisie des notes
(00 h 05), rappels d'abonnement (00 h 20), nettoyage des notifications (01 h 15), vérification
des paiements en ligne (chaque heure).

## B12. Régler PHP (php-fpm) et cacher sa version

Dans `/etc/php/8.3/fpm/pool.d/www.conf` (pour 8 Go de mémoire) :

```ini
pm = dynamic
pm.max_children = 40
pm.start_servers = 8
pm.min_spare_servers = 4
pm.max_spare_servers = 12
```

Dans `/etc/php/8.3/fpm/php.ini` : `expose_php = Off`, `upload_max_filesize = 20M`,
`post_max_size = 20M`, `opcache.enable = 1`.

```bash
systemctl restart php8.3-fpm
```

**Explication :** `max_children` = combien de demandes PHP en même temps. Règle simple :
mémoire laissée à PHP ÷ 60 Mo environ.

## B13. Les sauvegardes (chaque nuit)

```bash
mkdir -p /root/sauvegardes
crontab -e
```

```text
30 2 * * * mysqldump --single-transaction franckschool | gzip > /root/sauvegardes/fs-$(date +\%F).sql.gz
0 3 * * * find /root/sauvegardes -name 'fs-*.sql.gz' -mtime +30 -delete
```

Copiez aussi régulièrement ces sauvegardes **hors du serveur** (votre ordinateur, un stockage en
ligne). Gardez aussi `backend/storage/app` (photos, PDF gardés) et le `.env`.

## B14. Vérifier que tout marche

| Vérification | Comment | Résultat attendu |
|---|---|---|
| Le site s'ouvre | `https://franckschool.cm` | L'écran de connexion, avec le cadenas |
| L'API répond | `https://franckschool.cm/api/v1/tarifs` | Du texte JSON |
| Le Super Admin | `https://franckschool.cm/<adresse secrète>` | L'écran de connexion de l'administration |
| Les e-mails | Demander un code de connexion | L'e-mail arrive dans la vraie boîte |
| La file d'attente | `supervisorctl status` | `RUNNING` |
| Les erreurs | `tail -n 50 backend/storage/logs/laravel.log` | Pas d'erreur |

## B15. Mettre à jour le site (après des changements sur GitHub)

```bash
cd /var/www/franckschool/backend && php artisan down
cd /var/www/franckschool && git pull
cd backend && composer install --no-dev --optimize-autoloader && php artisan migrate --force
php artisan config:cache && php artisan route:cache && php artisan view:cache
cd ../frontend && npm ci && VITE_API=true npm run build
cd ../backend && php artisan queue:restart && php artisan up
```

**Explication :** `down` affiche « maintenance » pendant la mise à jour ; `queue:restart`
fait reprendre la file d'attente avec le nouveau code ; `up` rouvre le site.

## B16. Avant d'accueillir les vraies écoles (liste)

- [ ] `APP_DEBUG=false`, `APP_ENV=production`, `SESSION_SECURE_COOKIE=true`.
- [ ] `https` actif (B8) et `trustProxies` vérifié (B9).
- [ ] File d'attente (B10) et cron (B11) allumés.
- [ ] Retirer les « Comptes de test » de l'écran de connexion (B11 de `a-faire-backend.md`).
- [ ] Nelsius : clés `sk_live_` à la place des `sk_test_` (dans les Paramètres du logiciel).
- [ ] Gemini : version payante, clé dans le `.env`, essai avec une fiche aux noms inventés.
- [ ] Sauvegardes automatiques (B13) testées : restaurer une fois une sauvegarde sur une copie.
- [ ] Tests de sécurité en ligne : `docs/securite/plan-tests-securite.md` (sans surcharger le site).

## B17. Si ça ne marche pas

| Ce que vous voyez | Cause probable | Solution |
|---|---|---|
| `502 Bad Gateway` | php-fpm arrêté | `systemctl restart php8.3-fpm` |
| `500` partout | `.env` incomplet ou droits sur `storage` | Lire `storage/logs/laravel.log` ; refaire `chown`/`chmod` de B5 |
| Page introuvable sur une adresse comme `/activer/...` | Ligne `try_files ... /index.html` manquante | Revoir B7 |
| `419` à la connexion | `FRONTEND_URL` ou `APP_URL` faux, ou pas en `https` | Corriger le `.env`, puis `php artisan config:cache` |
| Les écrans montrent des élèves inventés | Écrans fabriqués sans `VITE_API=true` | Refaire B6 |
| Les e-mails n'arrivent pas | File d'attente arrêtée ou SMTP faux | `supervisorctl status` ; vérifier `MAIL_…` |
| Tout le monde est bloqué « trop d'essais » | Le relais cache la vraie IP | Revoir B9 |
| Un changement du `.env` ne marche pas | Réglages gardés en mémoire | `php artisan config:cache` |
| Import de bulletin : « lecture incomplète » | Tesseract ou Poppler absent, ou langue `fra` manquante | Refaire la vérification de B2, puis `systemctl restart php8.3-fpm` |

---

*Guide écrit le 21/12/2026. Il complète `lancer-en-local.md` (local très détaillé),
`installation-serveur.md` (programmes) et `creer-compte-proprietaire.md` (Super Admin).*
