---
title: "FRANCK SCHOOL"
subtitle: "Le jour de l'hébergement, pas à pas"
couverture: "Le fichier .env, la clé Gemini, et comment vérifier"
date: "22/12/2026"
pied: "FRANCK SCHOOL — Le jour de l'hébergement"
---

# Le jour de l'hébergement, pas à pas

Ce papier se lit **dans l'ordre**, de 1 à 9. Faites une étape, cochez-la, passez à la suivante.
Dans les exemples, l'adresse du site est `franckschool.cm`. Mettez la vôtre à la place.

**À savoir :** ces étapes n'ont pas encore été essayées sur un vrai serveur loué. Le logiciel, lui,
a été essayé sur un ordinateur. Si un écran n'est pas comme ici, arrêtez-vous et notez le message.

**Le mot le plus important : le fichier `.env`.** C'est une feuille de réglages, comme un formulaire
avec des cases. Elle reste **seulement sur le serveur**. Elle contient vos mots de passe et vos clés.

| Fichier | Où il est | Ce qu'il contient |
|---|---|---|
| `.env.example` | Sur GitHub | Le formulaire **vide**. Tout le monde peut le voir. |
| `.env` | Seulement sur votre serveur | Le formulaire **rempli**. Personne ne doit le voir. |

---

## Étape 1 — Ce qu'il faut acheter

| Quoi | Exemple | Ce qu'on vous donne |
|---|---|---|
| Un serveur **VPS Ubuntu 24.04** | 4 processeurs, 8 Go de mémoire, 80 Go de disque | Une adresse IP (ex. `203.0.113.10`) et un mot de passe |
| Un **nom de domaine** | `franckschool.cm` | Le droit d'utiliser ce nom |
| Un service d'**e-mails (SMTP)** | Souvent vendu avec le domaine | Un hôte, un port, un identifiant, un mot de passe |
| Une clé **Gemini**, version **payante** | Étape 6 | Une longue suite de lettres et de chiffres |

Chez le vendeur du domaine, cherchez « DNS », puis ajoutez 2 lignes de type **A** :
`franckschool.cm` et `www`, toutes les deux vers l'adresse IP du serveur.

## Étape 2 — Entrer dans le serveur

Sur votre ordinateur, ouvrez le **Terminal** (Mac, Linux) ou **PowerShell** (Windows) :

```bash
ssh root@203.0.113.10
```

Mettez **votre** adresse IP. Répondez `yes` à la question, puis tapez le mot de passe (il ne
s'affiche pas pendant que vous tapez, c'est normal).

## Étape 3 — Installer les programmes, la base et le projet

Suivez **B2, B3 et B4** du guide `guide-local-et-mise-en-ligne.md` : ce sont des lignes à copier.
En B3, vous inventez le mot de passe de la base de données. **Notez-le**, il sert à l'étape 5.

## Étape 4 — Créer le vrai fichier `.env`

```bash
cd /var/www/franckschool/backend
composer install --no-dev --optimize-autoloader
cp .env.example .env
php artisan key:generate
php artisan webpush:vapid
chown root:www-data .env
chmod 640 .env
```

- `cp` fait une **copie** du formulaire vide. La copie s'appelle `.env`.
- `key:generate` remplit tout seul la case `APP_KEY`.
- `webpush:vapid` remplit tout seul les 2 cases `VAPID_…_KEY`.
- `chown` et `chmod` empêchent les autres comptes du serveur de lire ce fichier.

## Étape 5 — Remplir les cases

```bash
nano /var/www/franckschool/backend/.env
```

On se déplace avec les flèches. On écrit **après** le signe `=`, sans espace.
Pour enregistrer : `Ctrl + O`, puis `Entrée`. Pour sortir : `Ctrl + X`.
Si une ligne n'existe pas, ajoutez-la à la fin.

| Case | Ce qu'il faut écrire | Où le trouver |
|---|---|---|
| `APP_ENV` | `production` | Écrivez ce mot |
| `APP_DEBUG` | `false` | Écrivez ce mot. **Obligatoire** : sinon une erreur montre vos secrets |
| `APP_URL` | `https://franckschool.cm` | Votre domaine |
| `FRONTEND_URL` | `https://franckschool.cm` | Le même |
| `APP_KEY` | Ne touchez pas | Rempli à l'étape 4 |
| `LOG_LEVEL` | `warning` | Écrivez ce mot |
| `DB_PASSWORD` | Votre mot de passe de la base | Inventé à l'étape 3 |
| `SESSION_SECURE_COOKIE` | `true` (ligne à ajouter) | Écrivez ce mot |
| `CACHE_STORE` | `redis` | Écrivez ce mot |
| `QUEUE_CONNECTION` | `redis` | Écrivez ce mot |
| `MAIL_MAILER` | `smtp` | Écrivez ce mot |
| `MAIL_HOST`, `MAIL_PORT` | Ex. `mail.franckschool.cm` et `587` | Votre service d'e-mails |
| `MAIL_USERNAME`, `MAIL_PASSWORD` | L'identifiant et le mot de passe | Votre service d'e-mails |
| `MAIL_FROM_ADDRESS` | Ex. `"contact@franckschool.cm"` | L'adresse que les gens verront |
| `VAPID_SUBJECT` | Ex. `mailto:contact@franckschool.cm` | La même adresse |
| `FRANCKSCHOOL_ADRESSE_ADMIN` | Votre adresse secrète | `creer-compte-proprietaire.md`, étape 1 |
| `GEMINI_API_KEY` | Votre clé Gemini | Étape 6, juste après |

Un mot de passe qui contient un espace, `#` ou `$` se met entre guillemets simples :
`DB_PASSWORD='mon#mot$de passe'`.

**Et Nelsius (paiement en ligne) ?** Pas de case ici. Ces clés se collent **dans le logiciel**,
dans les Paramètres. Elles sont gardées chiffrées.

## Étape 6 — La clé Gemini (assistant IA)

1. Allez sur `aistudio.google.com` et entrez avec votre compte Google.
2. Cherchez **« Get API key »** (Obtenir une clé API), puis **« Create API key »**.
3. Activez la **facturation** (Billing) du projet Google qui porte cette clé.
4. Copiez la clé. Dans le `.env` du serveur, collez-la après `GEMINI_API_KEY=`.

```text
GEMINI_API_KEY=ici_votre_longue_cle
```

**Pourquoi la version payante ?** La photo d'une fiche montre des noms d'enfants et de parents.
Lisez les conditions de Google avant de commencer : avec l'offre gratuite, Google peut se servir
des textes envoyés pour améliorer ses produits. Mettez aussi une **limite de dépense** dans la
facturation Google.

**Prévenez les parents.** Une phrase sur la fiche d'inscription suffit, par exemple : « L'école peut
lire cette fiche avec un outil automatique de Google pour la recopier dans son logiciel. »

**La case reste vide ?** Rien ne casse. L'assistant est éteint, tout le reste marche.

**Ne donnez jamais la clé** par WhatsApp, par e-mail ou dans une discussion. Si quelqu'un l'a vue :
supprimez-la sur le site de Google, créez-en une autre, remplacez-la dans le `.env`.

## Étape 7 — Faire prendre les réglages

**À refaire après chaque changement du `.env`**, sinon rien ne change :

```bash
cd /var/www/franckschool/backend
php artisan config:cache
systemctl restart php8.3-fpm
```

La première fois seulement :

```bash
php artisan migrate --force
php artisan route:cache
php artisan view:cache
chown -R www-data:www-data storage bootstrap/cache
```

Puis suivez **B6 à B13** du guide : les écrans, nginx, le cadenas `https`, la file d'attente, les
tâches de chaque jour, PHP, les sauvegardes. Pour les photos de fiches (8 Mo au plus), gardez bien :

| Réglage | Valeur | Où |
|---|---|---|
| `client_max_body_size` | `20M` | nginx (B7) |
| `upload_max_filesize`, `post_max_size` | `20M` | PHP (B12) |
| `fastcgi_read_timeout` | `60s` ou plus (60 s si vous n'écrivez rien) | nginx |

Enfin, créez votre compte de propriétaire : `creer-compte-proprietaire.md`.

## Étape 8 — Vérifier que tout marche

| # | Faites ceci | Vous devez voir |
|---|---|---|
| 1 | Ouvrez `https://franckschool.cm` | Le site, avec le cadenas |
| 2 | Ouvrez `https://franckschool.cm/.env` | **Pas** vos réglages. Sinon, arrêtez nginx tout de suite : `systemctl stop nginx` |
| 3 | Ouvrez `franckschool.cm/` + votre adresse secrète | La connexion du Super Admin |
| 4 | Connectez-vous | L'e-mail « Est-ce bien vous ? » arrive |
| 5 | `supervisorctl status` | `RUNNING` |

**Vérifier l'assistant IA :**

1. Super Admin → **Intelligence artificielle** → **Allumer**.
2. Sur la ligne d'une école d'essai → **Régler** → cochez → 15 demandes par jour → **Enregistrer**.
3. Entrez comme secrétaire de cette école → **Assistant IA**.
4. Demandez : « Quels élèves ont encore un reste à payer ? ». Comparez avec la caisse.
5. Onglet **Lire une fiche papier** : essayez une feuille avec des noms **inventés**.
6. Comparez chaque ligne, corrigez, enregistrez. Vérifiez dans **Élèves**.

Faites cet essai **avant** d'ouvrir l'assistant aux vraies écoles. Pendant la construction, il a été
essayé avec un **faux** Gemini : la vraie clé n'a pas encore servi.

## Étape 9 — Si ça ne marche pas

| Ce que vous voyez | Ce qu'il faut faire |
|---|---|
| « La clé Gemini manque sur le serveur » (Super Admin) | La case est vide, ou l'étape 7 n'a pas été refaite |
| « L'assistant IA n'est pas encore disponible dans votre école » | Super Admin → Intelligence artificielle → Régler l'école |
| « Votre école a utilisé toutes ses demandes » | Attendre demain, ou augmenter le nombre (Super Admin) |
| L'assistant ne répond pas, plusieurs fois de suite | Lire le journal (ci-dessous) : clé fausse, facturation Google arrêtée ou limite atteinte |
| « L'assistant est mal réglé » | La clé est fausse, ou le modèle n'existe plus : vérifier la clé, puis le journal |
| « L'assistant a échoué trop de fois aujourd'hui » | 20 échecs dans la journée : lire le journal, corriger, réessayer demain |
| « Le fichier envoyé est trop volumineux » | Revoir les tailles de l'étape 7 |
| Une page blanche ou « 500 » | Lire le journal ; revoir les cases du `.env` |
| « 502 Bad Gateway » | `systemctl restart php8.3-fpm` |
| Les e-mails n'arrivent pas | Revoir les cases `MAIL_…`, puis l'étape 7 |
| Rien ne change après une modification | Refaire l'étape 7 |

Lire le journal des erreurs :

```bash
tail -n 50 /var/www/franckschool/backend/storage/logs/laravel.log
```

Pour **éteindre l'IA tout de suite** : Super Admin → Intelligence artificielle → **Éteindre partout**.

## À garder en lieu sûr

- [ ] Une copie du `.env` rempli sur une clé USB rangée. **Pas** sur GitHub. Sans `APP_KEY`, les clés
  Nelsius et les codes des parents ne peuvent plus être lus.
- [ ] Le mot de passe du serveur.
- [ ] Votre adresse secrète et vos 10 codes de secours, sur papier.
