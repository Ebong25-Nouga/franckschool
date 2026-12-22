# Lancer FRANCK SCHOOL sur son ordinateur — guide complet

Ce guide rassemble **tout ce qu'il faut faire**, dans l'ordre, pour faire tourner
FRANCK SCHOOL avec sa vraie base de données sur votre ordinateur. Chaque partie a :
le **but**, les **commandes** à taper, et l'**explication** de ce qu'elles font.

> Tous les exemples (adresses, mots de passe, e-mails) sont **inventés**.
> Ne mettez jamais vos vraies valeurs dans un fichier envoyé sur GitHub,
> ni dans une discussion.

Sommaire :

1. Installer les outils
2. Récupérer le projet
3. Créer la base MySQL
4. Créer et remplir le fichier `.env`
5. Installer le serveur et créer les tables
6. Créer votre compte Super Admin
7. Lancer le logiciel (4 fenêtres)
8. Coller les clés d'API dans le logiciel
9. La clé du coffre `APP_KEY`
10. Quand quelqu'un perd son mot de passe
11. Avant d'accueillir les vraies écoles
12. Si ça ne marche pas

---

## 1. Installer les outils

**But :** avoir sur l'ordinateur les programmes dont FRANCK SCHOOL a besoin.

| Outil | Version | À quoi il sert |
|---|---|---|
| **PHP** | 8.3 ou plus | Fait tourner le serveur (Laravel) |
| **Composer** | 2 | Télécharge les morceaux de code PHP du projet |
| **MySQL** | 8 | La base de données (élèves, notes, paiements…) |
| **Node.js** | 20 ou plus | Fait tourner les écrans (React) |
| **Git** | n'importe laquelle | Récupère le projet depuis GitHub |

PHP a aussi besoin de ces **extensions** : `pdo_mysql`, `mbstring`, `openssl`,
`zip` (archives des écoles), `gd` (images et PDF), `intl` (dates en français).

**Vérifier que tout est installé** (chaque commande doit afficher un numéro de version) :

```bash
php -v
composer -V
mysql --version
node -v
git --version
```

**Vérifier les extensions PHP** :

```bash
php -m
```

**Explication :** `php -m` affiche la liste des extensions installées. Cherchez
dans la liste les 6 noms du tableau ci-dessus. S'il en manque une, installez-la
(sous Ubuntu par exemple : `sudo apt install php8.3-zip`).

---

## 2. Récupérer le projet

**But :** avoir le code de FRANCK SCHOOL sur votre ordinateur.

```bash
git clone https://github.com/Ebong25-Nouga/franckschool.git
cd franckschool
git checkout installation-initiale
```

**Explication :**

- `git clone` copie tout le projet depuis GitHub dans un dossier `franckschool`.
- `cd franckschool` entre dans ce dossier.
- `git checkout installation-initiale` choisit la branche où se trouve le travail.

Le projet a deux parties :

- `backend/` : le **serveur** (Laravel, PHP). Il garde les données dans MySQL.
- `frontend/` : les **écrans** (React). C'est ce que l'on voit dans le navigateur.

---

## 3. Créer la base MySQL

**But :** préparer une base vide où FRANCK SCHOOL rangera ses données.

Ouvrez MySQL en administrateur (il demande le mot de passe `root` de votre MySQL) :

```bash
mysql -u root -p
```

Puis tapez ces 4 lignes, une par une :

```sql
CREATE DATABASE franckschool CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'franckschool'@'localhost' IDENTIFIED BY 'franckschool';
GRANT ALL PRIVILEGES ON franckschool.* TO 'franckschool'@'localhost';
EXIT;
```

**Explication :**

- Ligne 1 : crée une base vide appelée `franckschool`. `utf8mb4` permet les
  accents (« Aïcha », « Éducation civique »).
- Ligne 2 : crée un utilisateur MySQL `franckschool` avec le mot de passe
  `franckschool`.
- Ligne 3 : donne à cet utilisateur le droit d'utiliser **seulement** cette base.
- Ligne 4 : quitte MySQL.

On choisit ces noms parce que le fichier `.env` du projet les contient **déjà**
(partie 4) : vous n'aurez rien à changer.

> Ce mot de passe `franckschool` est acceptable **uniquement sur votre ordinateur**.
> En ligne, il faudra un vrai mot de passe long (voir partie 11).

---

## 4. Créer et remplir le fichier `.env`

**But :** donner au serveur ses réglages secrets (base de données, clé du coffre,
adresse secrète).

### Pourquoi ce fichier n'est pas sur GitHub

Le fichier `.env` contient des secrets. Il ne doit **jamais** aller sur GitHub
(il est inscrit dans `backend/.gitignore`). GitHub donne seulement un **modèle
vide** : `backend/.env.example`. Vous le copiez sur chaque machine.

### Créer le fichier

```bash
cd backend
cp .env.example .env
```

**Explication :** `cp` copie le modèle sous le nom `.env`. Le nouveau fichier est
déjà **presque rempli**.

### Ce qui est déjà bon (ne touchez pas)

```text
APP_NAME=FranckSchool
APP_ENV=local
APP_DEBUG=true
APP_URL=http://localhost:8000
FRONTEND_URL=http://localhost:5173
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=franckschool
DB_USERNAME=franckschool
DB_PASSWORD=franckschool
QUEUE_CONNECTION=database
MAIL_MAILER=log
```

**Explication ligne par ligne :**

- `APP_URL` : l'adresse du serveur sur votre ordinateur (port 8000).
- `FRONTEND_URL` : l'adresse des écrans (port 5173). Le serveur accepte les
  connexions qui viennent de cette adresse.
- `DB_…` : comment joindre la base créée à la partie 3. Les noms sont les mêmes.
- `QUEUE_CONNECTION=database` : les tâches lentes (e-mails, notifications) sont
  mises en file d'attente dans la base, puis traitées par la fenêtre 2 (partie 7).
- `MAIL_MAILER=log` : les e-mails **ne partent pas vraiment**. Ils sont écrits
  dans le fichier `backend/storage/logs/laravel.log`. Sur votre ordinateur, c'est
  idéal pour essayer : vous y lisez les liens et les codes envoyés.

### Ce que vous devez remplir (2 choses)

**1. La clé du coffre `APP_KEY`** — vous ne l'écrivez pas à la main :

```bash
php artisan key:generate
```

**Explication :** la commande fabrique une clé au hasard et l'écrit toute seule
dans le `.env`. La ligne devient par exemple `APP_KEY=base64:Qk3x…`. Cette clé sert
à **chiffrer** les clés Nelsius et les informations médicales des
élèves. Lisez absolument la partie 9.

> Cette commande a besoin du dossier `vendor/` : si elle affiche une erreur,
> faites d'abord `composer install` (partie 5), puis revenez ici.

**2. Votre adresse secrète du Super Admin** — la dernière ligne est vide :

```text
FRANCKSCHOOL_ADRESSE_ADMIN=
```

Inventez une adresse d'**au moins 8 caractères** (lettres minuscules, chiffres,
tirets) et écrivez-la, par exemple :

```text
FRANCKSCHOOL_ADRESSE_ADMIN=ac-7f3a9c2e41b8d605
```

**Explication :** la page de connexion du Super Admin n'existe qu'à cette adresse.
Ici, elle serait : `http://localhost:5173/ac-7f3a9c2e41b8d605`. Personne ne peut
la deviner. Le guide `creer-compte-proprietaire.md` explique comment la choisir.

### Ce que vous laissez vide pour l'instant

- `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY` : notifications sur le téléphone.
  Pour les activer plus tard :

  ```bash
  php artisan webpush:vapid
  ```

  **Explication :** la commande fabrique les deux clés et les écrit dans le `.env`.

- **Les clés Nelsius** : elles se collent **dans le logiciel**, pas dans le `.env`
  (partie 8).

---

## 5. Installer le serveur et créer les tables

**But :** télécharger les morceaux de code du serveur, puis créer les tables
dans la base.

Toujours dans le dossier `backend/` :

```bash
composer install
```

**Explication :** Composer lit la liste des besoins du projet (`composer.json`)
et télécharge tout dans le dossier `vendor/`. Cela prend quelques minutes la
première fois.

```bash
php artisan migrate
```

**Explication :** crée **toutes les tables** dans la base `franckschool`
(établissements, élèves, notes, paiements, notifications…). La commande lit les
fichiers du dossier `database/migrations/`, du plus ancien au plus récent.
Si elle demande une confirmation, répondez `yes`.

Ensuite, les écrans :

```bash
cd ../frontend
npm install
```

**Explication :** télécharge les morceaux de code des écrans dans le dossier
`node_modules/`.

**Dire aux écrans de parler au vrai serveur :**

```bash
echo "VITE_API=true" > .env.local
```

**Explication :** sans ce réglage, les écrans fonctionnent en **démonstration**
(données inventées gardées dans le navigateur). Avec `VITE_API=true`, ils lisent
et écrivent dans votre base MySQL. Le fichier `.env.local` n'est jamais envoyé sur
GitHub.

---

## 6. Créer votre compte Super Admin

**But :** avoir le compte du propriétaire, qui ouvre les écoles et gère la plateforme.

Suivez le guide dédié, déjà écrit : **`docs/mise-en-ligne/creer-compte-proprietaire.md`**.

En résumé, dans le dossier `backend/` :

```bash
php artisan config:clear
php artisan franckschool:creer-super-admin
```

**Explication :**

- `config:clear` oblige le serveur à relire le `.env` (pour l'adresse secrète).
- `franckschool:creer-super-admin` pose les questions (nom, e-mail, mot de
  passe) et crée le compte. Le mot de passe est **haché** : personne ne pourra le
  relire, même pas vous.

---

## 7. Lancer le logiciel (4 fenêtres)

**But :** démarrer toutes les pièces du logiciel. Ouvrez **4 fenêtres de terminal**
et laissez-les ouvertes pendant que vous travaillez.

**Fenêtre 1 — le serveur** (dossier `backend/`) :

```bash
php artisan serve --port=8000
```

**Explication :** démarre le serveur Laravel à l'adresse `http://localhost:8000`.
C'est lui qui répond aux écrans et parle à MySQL.

**Fenêtre 2 — la file d'attente** (dossier `backend/`) :

```bash
php artisan queue:work
```

**Explication :** traite les tâches mises en attente : envoi des e-mails,
notifications sur la cloche et le téléphone. Sans elle, les e-mails « Est-ce bien
vous ? » n'arrivent jamais.

**Fenêtre 3 — les tâches de chaque jour** (dossier `backend/`) :

```bash
php artisan schedule:work
```

**Explication :** lance à l'heure prévue les tâches automatiques :

- 00 h 05 : ferme la saisie des notes quand la date est passée ;
- 00 h 20 : rappels d'abonnement aux écoles ;
- 01 h 15 : nettoyage des vieilles notifications ;
- chaque heure : vérifie les paiements en ligne restés en attente.

**Fenêtre 4 — les écrans** (dossier `frontend/`) :

```bash
npm run dev -- --port 5173
```

**Explication :** démarre les écrans à l'adresse `http://localhost:5173`. Les
demandes vers `/api` sont transmises automatiquement au serveur de la fenêtre 1.

**Ouvrir le logiciel :** dans le navigateur, allez à

- `http://localhost:5173` pour les écoles (administrateurs, secrétaires,
  enseignants, parents) ;
- `http://localhost:5173/ac-7f3a9c2e41b8d605` (votre adresse secrète) pour le
  Super Admin.

**Où lire les e-mails sur votre ordinateur :** comme `MAIL_MAILER=log`, ouvrez le
fichier `backend/storage/logs/laravel.log` et regardez **en bas** : le dernier
e-mail (lien « Est-ce bien vous ? », code de connexion…) y est écrit.

**Arrêter le logiciel :** dans chaque fenêtre, appuyez sur `Ctrl + C`.

---

## 8. Coller les clés d'API dans le logiciel

**But :** brancher les paiements en ligne (Nelsius) et l'assistant IA (Gemini).

Les clés **Nelsius** ne vont pas dans le `.env`. On les colle dans le logiciel, qui
les garde **chiffrées** dans la base et n'en montre ensuite que les 4 derniers
caractères. La clé **Gemini**, elle, va dans `backend/.env`, à la ligne
`GEMINI_API_KEY=` (vide = assistant éteint).

| Clé | Qui la colle | Où |
|---|---|---|
| **Vos clés Nelsius** (les écoles vous paient leur abonnement) | Vous (Super Admin) | **Paramètres > Paiement en ligne** |
| **Clés Nelsius d'une école** (les parents paient la scolarité) | L'administrateur de l'école | **Paramètres > Paiement en ligne** de son espace Direction |
| **Clé Google Gemini** (assistant IA) | Vous (Super Admin) | Fichier `backend/.env`, ligne `GEMINI_API_KEY=`, puis page **Intelligence artificielle** pour allumer |

**Où trouver les clés :**

- **Nelsius** : dans votre espace Nelsius. Une clé qui commence par `sk_test_`
  sert à **essayer** (pas de vrai argent) ; `sk_live_` sert au **vrai argent**.
  Commencez toujours par `sk_test_`.
- **Gemini** : sur Google AI Studio, menu « Get API key ». Si la photo d'une fiche est
  refusée car trop lourde, mettez `upload_max_filesize = 20M` et
  `post_max_size = 20M` dans le `php.ini` de votre ordinateur.

**Explication :** le serveur doit **relire** les clés Nelsius pour les envoyer à
chaque paiement. C'est pour ça qu'elles sont **chiffrées**
(relisibles avec `APP_KEY`) et non hachées. Pour changer une clé, collez-en une
nouvelle au même endroit.

---

## 9. La clé du coffre `APP_KEY`

**But :** ne jamais perdre l'accès aux données chiffrées.

`APP_KEY` (dans `backend/.env`) ouvre tout ce qui est **chiffré** : clés Nelsius,
informations médicales des élèves, secret de double vérification.

Les règles :

1. **Faites-en une copie en lieu sûr**, hors de GitHub : gestionnaire de mots de
   passe, ou clé USB rangée. Copiez **tout le fichier `.env`**, c'est le plus simple.
2. **Ne la changez jamais** une fois que des écoles ont collé leurs clés.
   Sinon, ces clés deviennent illisibles et chaque école doit les recoller.
   (Ne relancez donc pas `php artisan key:generate` sur un serveur déjà utilisé.)
3. **Ne la donnez à personne** et ne la collez jamais dans une discussion.
4. Si un jour le serveur et le `.env` sont volés ensemble : changez vos clés
   chez Nelsius et Google (quelques minutes), puis collez les nouvelles.

**Ce qui se passe si quelqu'un vole la base :**

- **base seule** : les clés d'API sont illisibles (il manque `APP_KEY`), les
  mots de passe sont illisibles (hachés) ;
- **base + `.env`** : les clés d'API deviennent lisibles (on les change), les
  mots de passe restent illisibles (hachés).

---

## 10. Quand quelqu'un perd son mot de passe

**Un parent** (connexion par téléphone + code de 6 chiffres) :

Son code est donné par le secrétariat et **ne change pas**. Il est gardé de deux
façons : **haché** pour la connexion, et **chiffré** pour que la secrétaire
puisse le revoir (décision 106).

1. Il vient au secrétariat (ou écrit sur WhatsApp).
2. La secrétaire ouvre **Parents et tuteurs** et clique sur **« Voir le code »**
   à côté de son nom.
3. Le logiciel redemande **le mot de passe de la secrétaire**, puis montre le
   code. Cet affichage est écrit dans le journal (sans le code).
4. Elle remet le code **à ce parent seulement**.

Si quelqu'un d'autre a pu voir le code, ou si la fiche dit « Code pas encore
visible » (ancien compte), elle clique sur **« Nouveau code »** : l'ancien ne
marche plus et les téléphones du parent sont déconnectés.

Après 5 codes faux, le parent attend 15 minutes. Après 10 codes faux en 24 h, son
compte est bloqué sur tous les téléphones : la secrétaire voit « Bloqué : donner un
nouveau code » et clique sur **« Nouveau code »**.

> **Attention :** si quelqu'un vole **à la fois** la base de données **et** le
> fichier `.env`, il peut lire les codes des parents. Dans ce cas, changez
> `APP_KEY` et donnez un **nouveau code à tous les parents**.

**Le personnel** (enseignant, secrétaire, administrateur) : son mot de passe est
seulement **haché**. Personne ne peut le relire, ni vous, ni la secrétaire.

1. Sur la page de connexion, il clique sur **« Mot de passe oublié »**.
2. Il reçoit un lien par e-mail et choisit un nouveau mot de passe.

---

## 11. Avant d'accueillir les vraies écoles

**But :** passer de « mon ordinateur » à « en ligne pour de vrai ». À faire sur
le serveur en ligne, dans son propre `.env` :

| Réglage | Sur votre ordinateur | En ligne |
|---|---|---|
| `APP_ENV` | `local` | `production` |
| `APP_DEBUG` | `true` | `false` (sinon les erreurs montrent des secrets) |
| `APP_URL` / `FRONTEND_URL` | `http://localhost:…` | l'adresse du site, en `https://` |
| `DB_PASSWORD` | `franckschool` | un mot de passe **long** (20 caractères ou plus) |
| `MAIL_MAILER` | `log` | `smtp`, avec les réglages de votre fournisseur d'e-mails |

**Explication :** en ligne, les e-mails doivent **vraiment partir** (codes de
connexion, mot de passe oublié). Votre fournisseur d'e-mails vous donne
`MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME` et `MAIL_PASSWORD`.

Après chaque changement du `.env` en ligne :

```bash
php artisan config:cache
```

**Explication :** le serveur garde les réglages en mémoire pour aller plus vite ;
cette commande lui fait relire le `.env`.

**Autres points :**

- **Gemini** : passez en **version payante** dans Google AI Studio (activer la
  facturation). Avec la version gratuite, Google peut réutiliser les questions
  envoyées pour améliorer ses produits. Les noms des élèves et des parents sont
  remplacés par des codes dans les questions, mais la photo d'une fiche papier
  montre les noms : la version payante est donc nécessaire.
- **Nelsius** : remplacez les clés `sk_test_` par les clés `sk_live_`.
- **Sauvegardes** : sauvegardez la base chaque jour, et gardez une copie du `.env`.
- **Tests de sécurité** (lot 11) : voir `docs/securite/plan-tests-securite.md`.

---

## 12. Si ça ne marche pas

| Ce que vous voyez | Cause probable | Solution |
|---|---|---|
| `could not find driver` | L'extension `pdo_mysql` manque | Installez-la (partie 1) |
| `Access denied for user 'franckschool'` | La base ou l'utilisateur MySQL n'existe pas, ou le mot de passe diffère | Refaites la partie 3, ou corrigez `DB_…` dans le `.env` |
| `No application encryption key has been specified` | `APP_KEY` est vide | `php artisan key:generate` (partie 4) |
| `Class … not found` / dossier `vendor` absent | `composer install` pas fait | `composer install` (partie 5) |
| `Base table or view not found` | Les tables ne sont pas créées | `php artisan migrate` (partie 5) |
| Les écrans montrent des élèves inventés | Les écrans sont en démonstration | Créez `frontend/.env.local` avec `VITE_API=true` (partie 5), puis relancez la fenêtre 4 |
| L'écran dit qu'il ne joint pas le serveur | La fenêtre 1 est fermée | Relancez `php artisan serve --port=8000` |
| L'e-mail « Est-ce bien vous ? » n'arrive pas | La fenêtre 2 est fermée, ou vous cherchez dans une vraie boîte mail | Lancez `php artisan queue:work` ; sur votre ordinateur, lisez `storage/logs/laravel.log` |
| L'adresse secrète affiche une page introuvable | Adresse trop courte, ou le serveur n'a pas relu le `.env` | 8 caractères au moins, puis `php artisan config:clear` |
| `419` ou « session expirée » à la connexion | Vous n'ouvrez pas les écrans par `localhost:5173` | Utilisez exactement `http://localhost:5173` |
| Les PDF de bulletins ne se créent pas | Extension `gd` absente | Installez `gd` (partie 1) |
| Les notes ne se ferment pas la nuit | La fenêtre 3 est fermée | Lancez `php artisan schedule:work` |

---

*Guide écrit le 21/12/2026. Mis à jour le 22/12/2026 (assistant IA). À revoir
après la mise en ligne.*
