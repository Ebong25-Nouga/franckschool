# Paiement en ligne avec Nelsius

Note gardée pour le **lot 8 (paiements)**. Décision 076 du 10/12/2026 : le paiement en ligne passera par **Nelsius**.
Rien n'est encore branché. Cette note sert de mémoire pour le moment venu.

## 1. À quoi sert Nelsius ?

Nelsius est un service qui encaisse l'argent **par Mobile Money** (MTN MoMo et Orange Money), en francs CFA (XAF).
FRANCK SCHOOL ne touche jamais l'argent : Nelsius le reçoit, puis prévient notre serveur.

**Exemple concret :**

1. Un parent veut payer 25 000 F de scolarité depuis son espace.
2. FRANCK SCHOOL demande à Nelsius : « encaisse 25 000 XAF sur le numéro 677123456 (MTN), référence PAY-0042 ».
3. Le parent reçoit sur son téléphone une demande de confirmation et tape son code secret.
4. Nelsius envoie à notre serveur un **avis de paiement** (« webhook ») : « PAY-0042 est payé ».
5. Le serveur vérifie que l'avis vient bien de Nelsius, enregistre le paiement dans la caisse, puis crée le reçu.

## 2. D'où viennent ces informations ?

Le site de Nelsius n'était pas lisible depuis l'environnement de travail (réseau bloqué).
Les informations ci-dessous viennent du **code du kit PHP** publié sur GitHub
(`nelson-siebi/nelsius-pay-php`, version 2.0.0, licence MIT), lu avec `graphify clone`.

**Avant le lot 8, tout doit être confirmé dans la documentation officielle de Nelsius (section API).**
Il faut aussi vérifier que ce kit est bien le kit officiel : il est publié par un compte personnel.

## 3. Ce qu'on sait déjà

| Sujet | Ce que dit le kit | Explication simple |
|---|---|---|
| Adresse de l'API | `https://api.nelsiuspay.com/api/v1` | L'adresse à laquelle notre serveur parle à Nelsius |
| Clé secrète | `sk_…`, envoyée dans l'en-tête `X-Api-Key: sk_…` (documentation officielle ; le vieux kit disait `Authorization: Bearer`) | Comme le mot de passe de l'école chez Nelsius. **Seulement sur le serveur, jamais dans les écrans** |
| Clé publique | `pk_…` (pour les formulaires intégrés, pas utilisée) | Peut être vue, mais ne permet pas de tout faire |
| Payer par Mobile Money | `POST payments/charge` | Demande d'encaissement sur le téléphone du parent |
| Vérifier un paiement | `GET payments/{référence}` | Utile si l'avis de paiement n'arrive pas : on demande nous-mêmes « PAY-0042 est-il payé ? » |
| Page de paiement Nelsius | `POST checkout/initiate` | Nelsius donne un lien (`checkout_url`) ; le parent paie sur la page de Nelsius |
| Avis de paiement signé | Signature HMAC-SHA256 du message reçu, avec la clé `whsec_…`, dans l'en-tête `X-Nelsius-Signature` | Un « cachet » qui prouve que l'avis vient de Nelsius et n'a pas été modifié |
| Événement « payé » | `payment.success` | Le seul avis qui permet de marquer un paiement comme payé |
| Opérateurs | `mtn_momo`, `orange_money` | — |
| Monnaie | `XAF` | Francs CFA |

**Champs de la page de paiement** (selon le mode d'emploi du kit) : `amount`, `currency`, `description`,
`customer_name`, `customer_email`, `customer_phone`, `default_country`, `allowed_countries`,
`return_url`, `cancel_url`, `metadata`.

## 4. Ce qui reste à vérifier

| # | Question | Pourquoi c'est important |
|---|---|---|
| N1 | **Sans objet** : on utilise la page de paiement Nelsius (`checkout/initiate`), pas `payments/charge`. Noms exacts des champs pour payer par Mobile Money | Le kit se contredit : le code dit `phone` et `operator`, le mode d'emploi dit `phone_number`, `payment_method` et `country` |
| N2 | **Réponse : oui**, clé `sk_test_` (numéro finissant par 000 = payé, 111 = échoué). Existe-t-il un **mode test** (sandbox) ? | Pour essayer sans vrai argent |
| N3 | Liste des **états** d'un paiement (en attente, payé, échoué, expiré…) | Pour afficher le bon état au parent et à la caisse |
| N4 | **Réponse : le parent** (`fee_bearer: customer`, décision 098). **Frais** de Nelsius, et qui les paie | Lié au point B4 de `a-faire-backend.md` |
| N5 | **Réponse : à la main depuis le tableau de bord Nelsius**, noté dans l'écran Remboursements. **Remboursements** possibles ou non | En cas d'erreur de montant |
| N6 | **Réponse : un compte par école** (décision 098). Un compte Nelsius par école, ou un seul compte pour la plateforme ? | Change où l'argent arrive |
| N7 | **Réponse : on n'utilise pas le kit**, l'API est appelée avec le client HTTP de Laravel. Le kit est-il officiel ? | Sinon, appeler l'API directement avec le client HTTP de Laravel |

## 5. Règles de sécurité à respecter (lot 8)

1. **Les clés de chaque école sont collées dans Paramètres et gardées chiffrées en base** (décision 098), jamais dans le code, les tests, le dépôt ou une discussion. Le `.env` ne contient que l'adresse de l'API (`NELSIUS_URL`, facultative).
2. **Vérifier la signature de chaque avis de paiement** avec `hash_equals` avant de croire quoi que ce soit. Un avis sans bonne signature est refusé.
3. **Ne jamais croire le montant envoyé par l'écran** : le serveur recalcule le montant dû à partir des échéances.
4. **Une référence ne sert qu'une fois** : si Nelsius envoie deux fois le même avis, le paiement n'est enregistré qu'une seule fois.
5. **En cas de doute, demander à Nelsius** (`GET payments/{référence}`) au lieu de deviner.
6. **Tests automatiques sans réseau** : les réponses de Nelsius sont simulées (`Http::fake()`), avec les numéros inventés 677123456, 699111222, 655000111.
7. **Essais réels en mode test seulement**, jamais avec de vrais paiements de parents.

## 6. Demandes d'abonnement des écoles (décision 091, fait au lot 8b, voir § 10)

À ne pas oublier quand on branche Nelsius :

1. Sur le site, une école **choisit sa formule et sa durée** (1, 3, 6 ou 12 mois).
2. Un **formulaire** s'affiche : nom de l'école, ville, responsable, fonction, e-mail, téléphone, nombre d'élèves.
3. L'école **paie en ligne** (Nelsius). Le montant est **recalculé par le serveur** (`Tarifs::prix`), jamais repris de l'écran.
4. Le propriétaire **reçoit un e-mail** : « une école a payé », avec le lien vers la demande.
5. Dans son espace (écran **« Demandes »**), il vérifie puis **valide** (l'école est ouverte comme au 7b-1 : compte administrateur, lien d'activation) ou **refuse avec un motif** (et rembourse si besoin, voir N5).
6. Il **contacte** ensuite l'école.

Différent de la **demande de démonstration** de la page d'accueil, qui part simplement sur le WhatsApp du propriétaire (pas de paiement, pas de table).


## 7. Ce qui est fait (lot 8a, décision 098)

| Partie | Où | En clair |
|---|---|---|
| Table `paiements_en_ligne` | migration `2027_01_02_000001` | Une ligne par essai : référence `FS-…`, montant, état (`en_attente`, `reussi`, `echoue`, `expire`), fin de réservation (`expire_a`), lien vers le paiement de la caisse, montant en trop. Règles MySQL : montant > 0, état connu, même école partout. |
| Clés de l'école | `parametres_etablissements.nelsius_cle_secrete` et `nelsius_secret_webhook` | Chiffrées par Laravel, cachées dans les réponses. Écran : Direction > Paramètres > Paiement en ligne (droit `parametres.gerer`). |
| Lancer un paiement | `POST /{ecole}/parent/eleves/{eleve}/paiement-en-ligne` | Vérifie le montant (min 1 000 F, max = reste − réservé), réserve 15 min, demande la page à Nelsius (`checkout/initiate`, `fee_bearer: customer`). |
| Avis de Nelsius | `POST /webhooks/nelsius/{ecole}` | Signature `X-Nelsius-Signature` vérifiée, puis `GET payments/{ref}` pour connaître le vrai état. |
| Page de retour | `/parent/paiements/retour?reference=FS-…` | Redemande l'état toutes les 4 s (2 min au plus) : marche même si l'avis n'arrive pas. |
| Encaissement | `ConfirmerPaiementEnLigne` → `EncaisserPaiement` | Mode `en_ligne` (jamais proposé au guichet), clé `nelsius:FS-…` : une seule fois en caisse. |
| Tests | `tests/Feature/PaiementEnLigne` (17 tests) | Nelsius simulé, aucun réseau, aucune vraie clé. |

**Essai réel à faire par le propriétaire (en local, clé `sk_test_`)** : dans `.env`, rien à mettre pour la clé ; coller la clé
et le secret dans Paramètres ; donner l'adresse webhook affichée à Nelsius (il faut une adresse publique, par exemple un tunnel).
Numéro finissant par 000 → payé, par 111 → échoué. **À vérifier pendant cet essai** : le champ `amount` renvoyé par
`GET payments/{ref}` est-il le montant **sans** les frais ? Si Nelsius y ajoute les frais, le paiement reste « en attente »
(rien n'est crédité par erreur) et il faudra changer une ligne dans `ConfirmerPaiementEnLigne`.

**Reste (noté dans `a-faire-backend.md`, B70)** : vérification de nuit des paiements restés sans avis ; prévenir l'école
quand Nelsius donne un autre montant ; le guichet ne tient pas compte d'une réservation en ligne (le cas finit en « argent en trop »).

## 8. Pause par Franck School (décision 099)

- Colonne `parametres_etablissements.nelsius_bloque_a` (date, vide = pas de pause).
- Page Super Admin « Paiement en ligne des écoles » (`/plateforme/paiements-en-ligne`, mode serveur seulement).
- API : `GET /plateforme/paiements-en-ligne`, `POST …/{école}/bloquer`, `POST …/{école}/debloquer`, `POST …/bloquer-tout`, `POST …/debloquer-tout`.
- Pendant la pause : un parent ne peut pas lancer de paiement (409) ; l'avis Nelsius et la page de retour confirment quand même les paiements déjà lancés.
- Les clés ne sont jamais effacées par une pause ; l'école ne peut pas lever la pause.
- Limite connue : « Tout mettre en pause » ne s'applique pas à une école créée après (sans clés au départ).

## 9. Améliorations après le 8a (B70)

- **Vérification toutes les heures** : `php artisan paiements-en-ligne:verifier` (planifiée à la 7e minute de chaque heure). Elle redemande à Nelsius l'état des paiements pas encore réussis, créés il y a plus de 10 minutes et moins de 3 jours. Un paiement dont l'avis s'est perdu est encaissé, une seule fois, avec son reçu. Sur le serveur, il faut la tâche cron `php artisan schedule:run` chaque minute.
- **Guichet** : la part d'un paiement en ligne en cours (moins de 15 minutes) ne peut pas être encaissée une deuxième fois au guichet.
- **Reste à faire** : un essai avec une vraie clé de test Nelsius pour confirmer que le montant renvoyé ne compte pas les frais.

## 10. Abonnements payés en ligne (lot 8b, décision 100)

**Les clés du propriétaire** : Plateforme > Paramètres > « Paiement en ligne ». Même écran que pour une école : clé secrète et secret webhook gardés chiffrés (`configurations_plateforme`, clés `nelsius.cle_secrete` et `nelsius.secret_webhook`), on voit seulement « …1234 ». Adresse à coller dans Nelsius : `https://<serveur>/api/v1/webhooks/nelsius`. Les frais sont payés par Franck School.

**A. Une école renouvelle** (Direction > Abonnement) :

1. Elle choisit, par exemple, « Établissement, 6 mois ». Le serveur calcule 204 000 FCFA et ouvre la page Nelsius.
2. Nelsius confirme → l'abonnement est prolongé tout de suite (ex. fin 30/06 → nouvelle période du 01/07 au 31/12). Paiement n° `PAY-2027-…`, mode « en ligne ».
3. La page de retour montre la nouvelle date de fin. Le propriétaire reçoit un e-mail.

**B. Une nouvelle école s'inscrit** (site public > Tarifs > « Inscrire mon école ») :

1. Formulaire + formule + durée, puis paiement. Référence `FS-INS-…`.
2. Paiement confirmé → « À vérifier » dans Demandes d'inscription (pastille dans le menu), e-mail au propriétaire.
3. Valider → école ouverte **sans essai**, période payée à partir du jour de validation (ex. validée le 20/12, 3 mois → jusqu'au 19/03), lien d'activation à envoyer par WhatsApp.
4. Refuser (motif) → « À rembourser » ; remboursement fait dans Nelsius, puis « Remboursé » avec la référence.

**Sécurité** : le serveur ne croit jamais le corps de l'avis ; il vérifie la signature, redemande l'état à Nelsius et compare le montant. Un montant différent n'est pas crédité (seulement noté dans le journal du serveur). Le formulaire public est limité à 5 envois par minute et contient un champ caché contre les robots.

**Test réalisé** (faux Nelsius local, aucune vraie clé) : clés collées, renouvellement 6 mois (127 500 FCFA, Essentiel), inscription 3 mois (67 500 FCFA), validation → école ouverte sans essai ; ordinateur et téléphone 375 px.
