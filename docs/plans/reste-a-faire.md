---
title: "FRANCK SCHOOL"
subtitle: "Ce qui reste à faire"
couverture: "Avant la mise en ligne, décisions à prendre, fonctions pour plus tard"
date: "21/12/2026"
pied: "FRANCK SCHOOL — Ce qui reste à faire"
---

# Ce qui reste à faire

**Où en est le projet (21/12/2026)** : les lots 0 à 11 sont faits et sur GitHub (branche
`installation-initiale`). 935 tests serveur passent. Les tests de sécurité en local (lot 11)
n'ont trouvé aucune faille grave. Il reste surtout des **réglages le jour de la mise en ligne**,
des **décisions** à prendre et quelques **fonctions pour plus tard**.

Ce document résume trois fichiers plus détaillés :
`docs/backend/a-faire-backend.md`, `docs/decisions/points-ouverts.md` et
`docs/securite/lot11/etape-4-bilan.md`. Le guide pas à pas de la mise en ligne est
`docs/mise-en-ligne/guide-local-et-mise-en-ligne.md`.

## Les comptes de test de l'écran de connexion

**Vérifié le 21/12/2026 dans un navigateur.** La version faite pour la mise en ligne
(`VITE_API=true npm run build`) n'affiche **pas** les « Comptes de test » : on ne voit que le
formulaire (lien de l'école, e-mail ou téléphone, mot de passe). Ils restent seulement dans la
**démonstration** (`dist-demo`, données inventées) et sur l'ordinateur du développeur. Le code qui
décide : `frontend/src/pages/public/Connexion.tsx`, ligne 10
(`demo = !MODE_API && (DEV || VITE_DEMO)`).

À faire : **toujours** fabriquer les écrans en ligne avec `VITE_API=true`, et ne jamais
publier le dossier `dist-demo` sur le vrai site.

---

## 1. Obligatoire avant d'accueillir les vraies écoles

### 1.1 Le serveur et l'adresse

| # | À faire | Où c'est expliqué |
|---|---|---|
| 1 | Louer un serveur VPS Ubuntu (4 processeurs, 8 Go conseillés) | Guide, B1 |
| 2 | Acheter le nom de domaine (ex. `franckschool.cm`) et le diriger vers le serveur | Guide, B1 |
| 3 | Choisir un service d'e-mails (SMTP) | Guide, B1 et B5 |
| 4 | Installer les programmes (nginx, PHP 8.3, MySQL, Redis, Tesseract, Poppler, supervisor) | Guide, B2 |
| 5 | Mettre le cadenas `https` (certbot) | Guide, B8 |

### 1.2 Les réglages du fichier `.env` en ligne

| Réglage | Valeur | Pourquoi |
|---|---|---|
| `APP_ENV` / `APP_DEBUG` | `production` / `false` | Sinon une erreur montre des secrets |
| `APP_URL` / `FRONTEND_URL` | `https://` + le vrai domaine | Sinon les liens d'activation partent vers « localhost » |
| `SESSION_SECURE_COOKIE` | `true` | Cookie de connexion seulement en https (faille 1.6 du lot 11) |
| `MAIL_…` | les réglages du service d'e-mails | Codes de connexion, mot de passe oublié |
| `FRANCKSCHOOL_ADRESSE_ADMIN` | l'adresse secrète | Entrée du Super Admin |
| `VAPID_…` | `php artisan webpush:vapid` | Notifications sur le téléphone |
| `CACHE_STORE` / `QUEUE_CONNECTION` | `redis` | Plus rapide (test de charge) |

**Garder une copie du `.env` hors du serveur.** Sans `APP_KEY`, les clés chiffrées
(Nelsius, Gemini) ne peuvent plus être lues.

### 1.3 Ce qui doit tourner tout le temps

| # | À faire | Pourquoi |
|---|---|---|
| 1 | File d'attente toujours allumée (`queue:work` avec supervisor) | Sans elle, aucun e-mail ni notification ne part |
| 2 | Tâche cron `schedule:run` chaque minute | Fermeture des notes, rappels d'abonnement, nettoyage, vérification des paiements en ligne |
| 3 | Sauvegarde de la base chaque nuit, copiée hors du serveur | Ne rien perdre |

### 1.4 Sécurité le jour de la mise en ligne (lot 11 et B58, B72)

| # | À faire | Risque si on oublie |
|---|---|---|
| 1 | Régler `trustProxies` si un relais (Cloudflare…) est devant le serveur (faille 1.3) | Tout le monde a la même adresse IP : 5 essais ratés bloquent tout le monde |
| 2 | Faire partir les e-mails de compte par la file d'attente (faille 1.5) | « Mot de passe oublié » répond plus lentement quand le compte existe, ce qui le trahit |
| 3 | `expose_php = Off` et `server_tokens off` | Montre la version de PHP et de nginx |
| 4 | Compte MySQL de l'application : seulement SELECT et INSERT sur `journal_activites` | Le journal pourrait être modifié |
| 5 | Ne pas garder les adresses complètes dans les journaux de nginx | L'adresse secrète et les liens de vérification y seraient écrits |
| 6 | Tests de sécurité **en ligne**, sans surcharger le site (`plan-tests-securite.md`) | Une faille propre au vrai serveur passerait inaperçue |
| 7 | Surveiller les premières heures après l'ouverture (`canary-watch`) | Revenir en arrière vite si besoin |

### 1.5 Les clés et comptes

| # | À faire |
|---|---|
| 1 | Créer le compte Super Admin (`creer-compte-proprietaire.md`) |
| 2 | Nelsius : remplacer les clés `sk_test_` par les clés `sk_live_` (dans les Paramètres du logiciel, jamais dans le code) |
| 3 | Gemini : passer en version payante (les données des écoles ne servent pas à entraîner Google) |
| 4 | Donner le droit `frais.gerer` aux administrateurs des écoles créées avant le lot 5 (B56), s'il en existe |

---

## 2. Petites corrections encore ouvertes

**Faites le 21/12/2026 (B67, B72)** : code `ETB-…` en double (le serveur réessaie), modification d'une
école tout ou rien, refus de démarrer en ligne sans la vraie adresse `FRONTEND_URL`, mot de passe
redemandé pour suspendre ou réactiver une école, télécharger son archive et supprimer une fiche élève.

| # | À faire | Fichier de suivi |
|---|---|---|
| 1 | Découper la liste des écoles en pages : pas fait exprès. Les écrans Établissements, Abonnements et Statistiques cherchent, filtrent et comptent sur toute la liste ; à faire au-delà d'environ 500 écoles (recherche et compteurs côté serveur) | B67 |
| 2 | Mot de passe redemandé aussi pour : renvoyer un lien d'administrateur, changer le lien d'une école, valider/refuser/rembourser un paiement, couper tous les paiements en ligne, remboursements des écoles (proposé par la relecture sécurité, à décider) | B72 |
| 3 | Fermer les autres sessions quand le mot de passe change ; recréer des codes de secours depuis « Mon compte » (vérifier ce qui reste) | B72 |
| 4 | `react-router-dom` : passer à la version 7 pour les dernières alertes de faible gravité | Lot 11, étape 1 |

---|---|---|
| 1 | Deux écoles ouvertes à la même seconde peuvent recevoir le même code `ETB-…` : attraper le doublon et réessayer | B67 |
| 2 | Modifier une école : mettre la mise à jour et le journal dans une seule transaction | B67 |
| 3 | En production, refuser de démarrer si `FRONTEND_URL` est vide | B67 |
| 4 | Découper la liste des écoles en pages (quand il y aura beaucoup d'écoles) | B67 |
| 5 | Redemander le mot de passe avant une action grave ; fermer les autres sessions quand le mot de passe change ; recréer des codes de secours depuis « Mon compte » | B72 |
| 6 | `react-router-dom` : passer à la version 7 pour les dernières alertes de faible gravité | Lot 11, étape 1 |

---

## 3. Décisions à prendre (points ouverts)

### Abonnements

| # | Question | Proposition |
|---|---|---|
| A1 | Qui compte dans les « personnes » des offres 2 et 3 ? | Élèves seulement |
| A2 | Quels droits la secrétaire unique de l'offre 1 n'a-t-elle pas ? | Ex. dépenses, remboursements, clôture |
| A3 | Paiement mensuel seulement, ou aussi trimestriel / annuel avec remise ? | — |
| A5 | Noms définitifs des offres | Essentiel / Établissement / Groupe scolaire |

### Notes et enseignants

| # | Question | Proposition |
|---|---|---|
| E5 | Appréciation du professeur par élève sur le bulletin ? | À ajouter dans la saisie |
| E6 | Rôle du titulaire : appréciation générale, conseil de classe | À préciser |
| E9 | Fiche de notes vierge par classe (PDF) ? | — |
| E10 | Graphique de progression de la classe par séquence | — |
| E12 | Coefficient et matricule sur l'écran de saisie | Petite amélioration |
| N1 | Un membre de la direction qui enseigne peut-il valider **son propre** relevé ? | Refuser |
| N2 | Rouvrir un relevé validé : droit à part `notes.rouvrir` ? | Réservé au chef d'établissement |
| N4 | Protéger `historique_notes` dans MySQL (déclencheurs) | À voir chez l'hébergeur |
| N5 | Élève parti après avoir eu des notes : le montrer sur le relevé ? | — |

### Divers

| # | Question | Proposition |
|---|---|---|
| B1 | Fichiers des anciennes versions de bulletins : les garder toujours ? | Effacer après 90 jours |
| B4 | Qui paie la commission de Nelsius : l'école ou le parent ? | — |
| S6 | Larastan (vérification des types PHP) | Dans la vérification GitHub |

---

## 4. Fonctions pour plus tard (pas bloquantes)

| # | Fonction | Remarque |
|---|---|---|
| 1 | **Régime anglophone complet** (Terms, évaluations, documents en anglais) | Le propriétaire doit d'abord décrire le fonctionnement (point A1, B49) |
| 2 | Envoi par **SMS** (codes, notifications) | Service payant à choisir (B8, B14) |
| 3 | Saisie des notes **sans internet** (envoi au retour du réseau) | Reporté (décision 043, E8) |
| 4 | PDF de l'emploi du temps de l'enseignant | B22 |
| 5 | Rapport imprimable (PDF) d'une clôture de caisse | B61 |
| 6 | Annuler un paiement (écriture inverse) | B57 |
| 7 | Écran pour ajouter / cacher une catégorie de dépense | B59 |
| 8 | Notifications à l'administration : demande de remboursement, écart de caisse | B60, B61 |
| 9 | Grandir : serveur plus puissant, ou plusieurs serveurs | Test de charge du 21/12/2026 |

---

## 5. Dernière étape du projet

| # | À faire | Quand |
|---|---|---|
| 1 | **Lot 12 : le PDF final** qui résume tout le projet | Tout à la fin, sur demande du propriétaire |
| 2 | Mettre à jour ce document après la mise en ligne | Après l'ouverture |

*Écrit le 21/12/2026 à partir de `a-faire-backend.md`, `points-ouverts.md` et du bilan du lot 11.*
