# Installer le serveur — liste à ne pas oublier

À faire **une seule fois**, le jour où le vrai serveur (Ubuntu ou Debian) est préparé.
Cocher chaque ligne quand elle est faite.

## 1. Les programmes

```bash
apt-get update
apt-get install -y php8.3 php8.3-cli php8.3-fpm php8.3-mysql php8.3-gd php8.3-mbstring php8.3-xml php8.3-curl php8.3-zip
apt-get install -y mysql-server
apt-get install -y tesseract-ocr tesseract-ocr-fra poppler-utils
```

| Programme | À quoi il sert | Exemple |
|---|---|---|
| PHP 8.3 (+ gd, mbstring, xml, mysql…) | Fait marcher le logiciel. `gd` dessine l'aperçu du bulletin ; `gd`, `mbstring` et `xml` servent à dompdf pour fabriquer les bulletins PDF. Le dossier `storage/app` doit être inscriptible (PDF gardés, cache de dompdf). | Toutes les pages |
| MySQL 8 | Garde les données (élèves, notes, paiements…). | La liste des élèves |
| **Tesseract** (`tesseract-ocr`, `tesseract-ocr-fra`) | Les « yeux » : lit les mots dans un bulletin importé. | « Nom et prénoms », « Moyenne » |
| **Poppler** (`poppler-utils`) | Transforme un bulletin PDF en image pour Tesseract. | Un bulletin envoyé en PDF |

Sans Tesseract, l'import d'un bulletin marche, mais le serveur répond « lecture incomplète » et ne fait pas l'aperçu.

## 2. Vérifier que tout est là

```bash
php -v                 # doit afficher 8.3
php -m | grep -i gd    # doit afficher gd
php -m | grep -iE 'mbstring|dom'   # doit afficher mbstring et dom
tesseract --list-langs # doit afficher fra et eng
pdftoppm -v            # doit afficher une version
```

## 3. Le logiciel

```bash
cd backend
composer install --no-dev --optimize-autoloader
cp .env.example .env    # puis remplir .env (base de données, adresse du site…)
php artisan key:generate
php artisan migrate --force
```

- La police des aperçus est déjà dans le projet (`backend/resources/polices/`) : rien à installer.
- Aucune tâche planifiée ni file d'attente à lancer pour le moment.

## 4. Avant d'ouvrir aux écoles

- [ ] Retirer les « Comptes de test » de l'écran de connexion (B11 dans `a-faire-backend.md`).
- [ ] Mettre `APP_DEBUG=false` et `APP_ENV=production` dans `.env`.
- [ ] Faire les tests de sécurité : `docs/securite/plan-tests-securite.md`.

Si un nouveau programme devient nécessaire, l'ajouter ici.
