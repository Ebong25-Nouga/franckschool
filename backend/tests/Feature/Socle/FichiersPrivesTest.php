<?php

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Fichiers\DocumentPrive;
use App\Socle\Fichiers\RangementFichiers;
use App\Socle\Fichiers\TelechargementControle;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/*
 * Audit technique, constat R7 : aucun fichier privé ne sort sans vérifier
 * la personne, son école, ses droits et le document précis.
 * Les fichiers sont créés sur un disque de test temporaire (Storage::fake).
 */

/** Document de test : visible avec la permission « bulletins ». */
function documentDe(Etablissement $ecole, string $chemin, string $nom = 'Bulletin T1.pdf'): DocumentPrive
{
    return new class($ecole->id, $chemin, $nom) implements DocumentPrive
    {
        public function __construct(private int $ecole, private string $chemin, private string $nom) {}

        public function etablissementId(): int
        {
            return $this->ecole;
        }

        public function cheminFichier(): string
        {
            return $this->chemin;
        }

        public function nomTelechargement(): string
        {
            return $this->nom;
        }

        public function peutEtreTelechargePar(Utilisateur $utilisateur): bool
        {
            return $utilisateur->aLaPermission('bulletins', $this->ecole);
        }
    };
}

function deposer(Etablissement $ecole, string $contenu = '%PDF bulletin'): string
{
    $chemin = RangementFichiers::nouveauChemin($ecole->id, 'bulletins', 'pdf');
    Storage::disk(RangementFichiers::DISQUE_PRIVE)->put($chemin, $contenu);

    return $chemin;
}

function personne(Etablissement $ecole, string $type, array $droits = []): Utilisateur
{
    $u = Utilisateur::factory()->create();
    ecole()->dans($ecole->id, fn () => app(AjouterMembre::class)->executer($u, $type));

    foreach ($droits as $code) {
        DB::table('utilisateur_permissions')->insert([
            'etablissement_id' => $ecole->id,
            'utilisateur_id' => $u->id,
            'permission_id' => DB::table('permissions')->where('code', $code)->value('id'),
        ]);
    }

    return $u;
}

/** Télécharge dans l'école donnée ; renvoie la réponse ou null si refus (404). */
function telecharger(DocumentPrive $document, ?Utilisateur $u, ?Etablissement $ecoleCourante)
{
    $action = fn () => app(TelechargementControle::class)->telecharger($document, $u);

    try {
        return $ecoleCourante === null ? $action() : ecole()->dans($ecoleCourante->id, $action);
    } catch (NotFoundHttpException) {
        return null;
    }
}

beforeEach(function () {
    Storage::fake(RangementFichiers::DISQUE_PRIVE);
    preparerCatalogue();
    $this->a = creerEcole();
    $this->b = creerEcole();
    $this->secretaire = personne($this->a, 'secretaire', ['bulletins']);
    $this->document = documentDe($this->a, deposer($this->a));
});

// ── Routes automatiques fermées ────────────────────────────────────────────

it('n’ouvre plus aucune adresse directe vers les fichiers', function () {
    expect(config('filesystems.disks.local.serve'))->toBeFalse()
        ->and(Route::has('storage.local'))->toBeFalse()
        ->and(Route::has('storage.local.upload'))->toBeFalse();

    $chemin = $this->document->cheminFichier();
    $this->get('/storage/'.$chemin)->assertNotFound();
    $this->put('/storage/'.$chemin, ['fichier' => 'pirate'])->assertNotFound();

    expect(Storage::disk(RangementFichiers::DISQUE_PRIVE)->get($chemin))->toBe('%PDF bulletin');
});

it('ne peut pas créer de lien signé vers un fichier privé', function () {
    Storage::forgetDisk(RangementFichiers::DISQUE_PRIVE);
    $disque = Storage::build(config('filesystems.disks.local'));

    expect(fn () => $disque->temporaryUrl('etablissements/1/x.pdf', now()->addMinutes(5)))
        ->toThrow(RuntimeException::class)
        ->and(fn () => $disque->temporaryUploadUrl('etablissements/1/x.pdf', now()->addMinutes(5)))
        ->toThrow(RuntimeException::class);
});

// ── Personne autorisée ─────────────────────────────────────────────────────

it('envoie le fichier à une personne autorisée, en téléchargement sûr', function () {
    $reponse = telecharger($this->document, $this->secretaire, $this->a);

    expect($reponse)->not->toBeNull()
        ->and($reponse->getStatusCode())->toBe(200)
        ->and($reponse->headers->get('Content-Disposition'))->toContain('attachment')->toContain('Bulletin T1.pdf')
        ->and($reponse->headers->get('Cache-Control'))->toContain('no-store')
        ->and($reponse->headers->get('X-Content-Type-Options'))->toBe('nosniff')
        ->and($reponse->headers->get('Content-Security-Policy'))->toContain('sandbox');

    ob_start();
    $reponse->sendContent();
    expect(ob_get_clean())->toBe('%PDF bulletin');
});

it('laisse l’administrateur télécharger grâce aux droits de son rôle', function () {
    $admin = personne($this->a, 'administrateur');

    expect(telecharger($this->document, $admin, $this->a))->not->toBeNull();
});

// ── Refus ──────────────────────────────────────────────────────────────────

it('refuse sans personne identifiée', function () {
    expect(telecharger($this->document, null, $this->a))->toBeNull();
});

it('refuse une personne sans le droit sur ce document', function () {
    $sansDroit = personne($this->a, 'secretaire', ['caisse']);
    $professeur = personne($this->a, 'professeur');

    expect(telecharger($this->document, $sansDroit, $this->a))->toBeNull()
        ->and(telecharger($this->document, $professeur, $this->a))->toBeNull();
});

it('refuse une personne d’une autre école, même avec le même droit', function () {
    $secretaireB = personne($this->b, 'secretaire', ['bulletins']);
    $adminB = personne($this->b, 'administrateur');

    expect(telecharger($this->document, $secretaireB, $this->b))->toBeNull()
        ->and(telecharger($this->document, $secretaireB, $this->a))->toBeNull()
        ->and(telecharger($this->document, $adminB, $this->a))->toBeNull();
});

it('refuse sans école courante ou dans une autre école que celle du document', function () {
    $partout = personne($this->a, 'secretaire', ['bulletins']);
    ecole()->dans($this->b->id, fn () => app(AjouterMembre::class)->executer($partout, 'administrateur'));

    expect(telecharger($this->document, $partout, null))->toBeNull()
        ->and(telecharger($this->document, $partout, $this->b))->toBeNull()
        ->and(telecharger($this->document, $partout, $this->a))->not->toBeNull();
});

it('refuse quand l’école n’est pas à jour ou le compte bloqué', function () {
    $this->secretaire->forceFill(['bloque_jusqu_au' => now()->addMinutes(15)])->save();
    expect(telecharger($this->document, $this->secretaire, $this->a))->toBeNull();

    $this->secretaire->forceFill(['bloque_jusqu_au' => null])->save();
    $this->a->forceFill(['statut' => 'suspendu'])->save();
    expect(telecharger($this->document, $this->secretaire, $this->a))->toBeNull();
});

it('refuse le Super Admin sans compte dans l’école', function () {
    $super = Utilisateur::factory()->create();
    $super->forceFill(['est_super_admin' => true])->save();

    expect(telecharger($this->document, $super, $this->a))->toBeNull();
});

it('traite un fichier inexistant comme introuvable', function () {
    $absent = documentDe($this->a, RangementFichiers::nouveauChemin($this->a->id, 'bulletins', 'pdf'));

    expect(telecharger($absent, $this->secretaire, $this->a))->toBeNull();
});

// ── Tentatives de contournement ────────────────────────────────────────────

it('refuse un document qui pointe vers le fichier d’une autre école', function () {
    $fichierB = deposer($this->b, '%PDF secret de B');
    $falsifie = documentDe($this->a, $fichierB); // identifiant modifié : école A, fichier de B

    expect(telecharger($falsifie, $this->secretaire, $this->a))->toBeNull();
});

it('refuse les chemins piégés', function (string $chemin) {
    Storage::disk(RangementFichiers::DISQUE_PRIVE)->put('secret.txt', 'secret');
    $piege = documentDe($this->a, str_replace('{a}', (string) $this->a->id, $chemin));

    expect(telecharger($piege, $this->secretaire, $this->a))->toBeNull();
})->with([
    'remonter de dossier' => 'etablissements/{a}/../../secret.txt',
    'point seul' => 'etablissements/{a}/./bulletins/x.pdf',
    'chemin absolu' => '/etc/passwd',
    'antislash' => 'etablissements\\{a}\\x.pdf',
    'hors du dossier de l’école' => 'secret.txt',
    'dossier d’une école voisine' => 'etablissements/{a}0/x.pdf',
    'double barre' => 'etablissements/{a}//x.pdf',
    'vide' => '',
]);

// ── Rangement ──────────────────────────────────────────────────────────────

it('range chaque fichier dans le dossier de son école, sous un nom imprévisible', function () {
    $premier = RangementFichiers::nouveauChemin(7, 'recus', 'pdf');
    $second = RangementFichiers::nouveauChemin(7, 'recus', 'pdf');

    expect($premier)->toMatch('#^etablissements/7/recus/[0-9a-f-]{36}\.pdf$#')
        ->and($premier)->not->toBe($second)
        ->and(RangementFichiers::estDansLeDossierDe($premier, 7))->toBeTrue()
        ->and(RangementFichiers::estDansLeDossierDe($premier, 70))->toBeFalse();
});

it('refuse une catégorie ou une extension douteuse', function (string $categorie, string $extension) {
    RangementFichiers::nouveauChemin(1, $categorie, $extension);
})->throws(InvalidArgumentException::class)->with([
    ['../recus', 'pdf'],
    ['Recus', 'pdf'],
    ['recus', 'php.pdf'],
    ['recus', ''],
]);

it('vérifie le compte et l’école même si la règle du document accepte tout le monde', function () {
    $ouvert = new class($this->a->id, $this->document->cheminFichier()) implements DocumentPrive
    {
        public function __construct(private int $ecole, private string $chemin) {}

        public function etablissementId(): int
        {
            return $this->ecole;
        }

        public function cheminFichier(): string
        {
            return $this->chemin;
        }

        public function nomTelechargement(): string
        {
            return 'Document.pdf';
        }

        public function peutEtreTelechargePar(Utilisateur $utilisateur): bool
        {
            return true;
        }
    };
    $parent = personne($this->a, 'parent');
    $etranger = personne($this->b, 'parent');

    expect(telecharger($ouvert, $parent, $this->a))->not->toBeNull()
        ->and(telecharger($ouvert, $etranger, $this->a))->toBeNull()
        ->and(telecharger($ouvert, Utilisateur::factory()->create(), $this->a))->toBeNull();

    $parent->forceFill(['bloque_jusqu_au' => now()->addMinutes(15)])->save();
    expect(telecharger($ouvert, $parent, $this->a))->toBeNull();

    $parent->forceFill(['bloque_jusqu_au' => null])->save();
    $this->a->forceFill(['statut' => 'suspendu'])->save();
    expect(telecharger($ouvert, $parent, $this->a))->toBeNull();
});
