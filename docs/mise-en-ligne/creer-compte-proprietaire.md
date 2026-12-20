# Créer le compte du propriétaire (administration centrale)

À faire **une seule fois**, quand FRANCK SCHOOL est installé sur le serveur.
Durée : 5 minutes. Décision 101 (lot 9a).

Ce compte ouvre l'administration centrale : les écoles, les paiements, les formules.
Personne d'autre que vous ne doit le connaître.

---

## Ce qu'il faut avant de commencer

1. **Le serveur est installé** et la base est prête (`php artisan migrate --force` déjà fait).
2. **L'envoi d'e-mails marche.** À chaque connexion, le serveur vous envoie un e-mail
   « Est-ce bien vous ? ». Sans e-mail, il ne reste que les codes de secours.
   Dans le fichier `.env` du serveur, les lignes `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT`,
   `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS` doivent être remplies
   (ce sont les réglages donnés par votre fournisseur d'e-mails).
3. **Une feuille de papier et un stylo** : vous allez noter 10 codes de secours.

---

## Étape 1 — Choisir votre adresse secrète

L'administration centrale ne s'ouvre pas à `franckschool.cm/connexion`.
Elle s'ouvre seulement à une adresse que vous seul connaissez, par exemple
`franckschool.cm/ac-7f3a9c2e41b8d605`.

Pour en fabriquer une au hasard, tapez sur le serveur :

```bash
php -r "echo 'ac-'.bin2hex(random_bytes(8)).PHP_EOL;"
```

Exemple de réponse : `ac-7f3a9c2e41b8d605` (la vôtre sera différente).

Règles : **au moins 12 caractères**, seulement des lettres minuscules, des chiffres
et des tirets. Une adresse trop courte est ignorée : la page ne s'ouvre pas.

---

## Étape 2 — Écrire l'adresse dans le fichier `.env`

Ouvrez le fichier `.env` du serveur (dossier `backend/`) et ajoutez la ligne, avec **votre** adresse :

```text
FRANCKSCHOOL_ADRESSE_ADMIN=ac-7f3a9c2e41b8d605
```

Puis, pour que le serveur la prenne en compte :

```bash
php artisan config:cache
```

Cette adresse n'est **jamais** écrite dans le code ni sur GitHub : seulement dans ce fichier.
Notez-la aussi sur votre papier.

---

## Étape 3 — Lancer la commande

Dans le dossier `backend/` du serveur :

```bash
php artisan franckschool:creer-super-admin
```

La commande pose 4 questions. Voici ce que l'écran a affiché pendant un essai réel
(avec un e-mail et un mot de passe inventés) :

```text
 FRANCK SCHOOL — Création du compte de l'administration centrale

 E-mail:
 > proprio@exemple.cm

 Retapez l'e-mail:
 > proprio@exemple.cm

 Mot de passe : au moins 12 caractères, avec des lettres, des chiffres et un caractère spécial.
 Rien ne s'affiche pendant que vous tapez : c'est normal.

 Mot de passe:
 >

 Retapez le mot de passe:
 >

 Compte créé.

 Vos 10 codes de secours (chacun sert une seule fois) :
 6048-8309 0045-3049 1194-4856 5713-4208 3874-5204
 8050-8926 6725-2957 8152-3055 4482-6662 2205-4834

 Notez-les sur papier et gardez-les chez vous. Ils ne seront plus jamais affichés.

 Votre adresse de connexion : https://franckschool.cm/ac-7f3a9c2e41b8d605
```

(Les codes ci-dessus sont ceux de l'essai : les vôtres seront différents.)

Ce qu'il faut savoir :

- **E-mail** : tapez-le deux fois. Il doit finir par `.cm`, `.com`, etc.
- **Mot de passe** : rien ne s'affiche quand vous tapez. C'est voulu : appuyez sur Entrée à la fin.
  Il faut **12 caractères au moins**, avec des **lettres**, des **chiffres** et un **caractère spécial**
  (`@ ! ? # $ % * -`…). Exemple de forme : `Ecole@Douala2027!` (n'utilisez pas celui-ci).
- **Codes de secours** : recopiez les 10 codes **tout de suite** sur papier. Ils ne seront plus
  jamais montrés. Rangez le papier chez vous, pas dans le téléphone.
- Votre mot de passe n'est enregistré nulle part en clair : la base garde seulement une empreinte.

---

## Les messages possibles (et quoi faire)

| Message | Ce que ça veut dire | Quoi faire |
|---|---|---|
| `Cet e-mail n'est pas bien écrit (exemple : nom@exemple.cm).` | Il manque `@` ou la fin `.cm` / `.com` | Retapez l'e-mail |
| `Les deux e-mails ne sont pas pareils. Recommencez.` | Faute de frappe dans la 2e saisie | Retapez les deux |
| `Mot de passe trop faible : …` | Moins de 12 caractères, ou pas de chiffre, ou pas de caractère spécial | Choisissez-en un plus long |
| `Les deux mots de passe ne sont pas pareils. Recommencez.` | Faute de frappe | Retapez les deux |
| `Trop d'essais. Rien n'a été fait : relancez la commande.` | 3 erreurs de suite sur la même question | Relancez la commande : rien n'a été créé |
| `Un compte existe déjà. Rien n'a été fait.` | Le compte a déjà été créé | Rien à faire : utilisez votre compte |
| `L'adresse secrète n'est pas encore réglée…` | L'étape 2 manque ou l'adresse est trop courte | Faites l'étape 2, puis `php artisan config:cache` |

---

## Étape 4 — Vérifier que tout marche

1. Ouvrez votre adresse secrète (ex. `https://franckschool.cm/ac-7f3a9c2e41b8d605`).
2. Tapez votre e-mail et votre mot de passe, puis « Continuer ».
3. Un **grand nombre** s'affiche (ex. **77**) et un e-mail « Est-ce bien vous ? » arrive.
4. Ouvrez le lien de l'e-mail (sur le téléphone ou l'ordinateur). La page montre **3 nombres** :
   touchez **le même que sur l'écran** (77).
5. L'écran de connexion s'ouvre tout seul sur l'administration centrale.

Bon à savoir :

- Le lien de l'e-mail marche **10 minutes**, **une seule fois**.
- **Un mauvais nombre** ou **« Ce n'est pas moi »** annule la connexion et bloque l'appareil
  qui a essayé pendant **1 heure**.
- **Sans accès à l'e-mail** (ou si l'e-mail ne part pas) : sur l'écran du nombre, ouvrez
  « Pas d'accès à votre e-mail ? » et tapez un code de secours (ex. `6048-8309`).
  Rayez-le ensuite sur le papier : il ne resservira plus. 5 codes faux en une heure
  bloquent les codes de secours pendant 1 heure, et chaque code faux vous envoie une alerte.
- Après **5 mauvais mots de passe** depuis le même appareil, il est bloqué **15 minutes**.
  Un e-mail d'alerte vous prévient tous les 5 essais ratés.
- Sans rien faire pendant **30 minutes**, la session se ferme. Au plus tard après **8 heures**.

---

## Si le serveur est derrière un relais (Cloudflare, nginx…)

Les blocages se font par adresse IP. Derrière un relais, le serveur doit connaître la vraie
adresse IP du visiteur ; sinon tout le monde a la même et un inconnu pourrait bloquer
tout le monde. À régler par la personne qui installe le serveur
(voir `docs/backend/a-faire-backend.md`, B72).
