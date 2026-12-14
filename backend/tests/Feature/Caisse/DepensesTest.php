<?php

use App\Domaines\Caisse\Modeles\Depense;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Journal\Modeles\JournalActivite;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Outils\EcoleAvecCours;

/*
 * Dépenses (décision 086). Exemple : la secrétaire achète des craies
 * (15 000 FCFA, espèces) et joint la photo de la facture ; une erreur de saisie
 * est annulée avec un motif, jamais effacée.
 */
uses(EcoleAvecCours::class);

beforeEach(function () {
    Storage::fake('local');
    $this->preparerEcoleAvecCours();
    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($this->secretaire, 'depenses');
    $this->connecter($this->secretaire);
});

function factureJpg(): UploadedFile
{
    return UploadedFile::fake()->image('facture craies.jpg', 400, 300);
}

function depenser(array $plus = [], string $ecole = 'etoiles')
{
    return test()->postJson("/api/v1/{$ecole}/depenses", [
        'libelle' => 'Craies blanches', 'categorie' => 'fournitures', 'beneficiaire' => 'Librairie du Centre',
        'montant' => 15000, 'mode' => 'especes', 'cle_idempotence' => (string) Str::uuid(),
        'facture' => factureJpg(), ...$plus,
    ]);
}

it('enregistre une dépense avec un numéro, la facture rangée et une ligne au journal', function () {
    $r = depenser()->assertCreated()
        ->assertJsonPath('data.numero', 'TRX-2026-00001')
        ->assertJsonPath('data.montant', 15000)
        ->assertJsonPath('data.categorie', 'Fournitures')
        ->assertJsonPath('data.annulation', null);

    $depense = ecole()->dans($this->etoiles->id, fn () => Depense::sole());
    Storage::disk('local')->assertExists($depense->justificatif_chemin);
    expect($depense->justificatif_chemin)->toContain((string) $this->etoiles->id)
        ->and($r->json('data.facture.nom'))->toBe('facture craies.jpg');

    $tx = ecole()->dans($this->etoiles->id, fn () => Transaction::find($depense->transaction_id));
    expect($tx->type)->toBe('depense')->and($tx->sens)->toBe('sortie');

    expect(JournalActivite::where('module', 'Dépenses')->where('action', 'creation')->value('description'))
        ->toContain('15 000 FCFA');

    depenser()->assertCreated()->assertJsonPath('data.numero', 'TRX-2026-00002');
});

it('exige la facture et refuse un faux fichier', function () {
    depenser(['facture' => null])->assertStatus(422)
        ->assertJsonPath('errors.facture.0', 'La facture (photo ou PDF) est obligatoire.');
    depenser(['facture' => UploadedFile::fake()->createWithContent('facture.pdf', '<?php echo "pirate"; ?>')])
        ->assertStatus(422)->assertJsonValidationErrors('facture');
    depenser(['facture' => UploadedFile::fake()->create('scan.pdf', 6000, 'application/pdf')])
        ->assertStatus(422)->assertJsonValidationErrors('facture');

    expect(ecole()->dans($this->etoiles->id, fn () => Depense::count()))->toBe(0);
    expect(Storage::disk('local')->allFiles())->toBe([]);
});

it('refuse une image abîmée avec un message clair, sans erreur 500', function () {
    // En-tête PNG lisible (getimagesize l'accepte) mais pixels coupés.
    $image = imagecreatetruecolor(40, 30);
    ob_start();
    imagepng($image);
    $png = substr((string) ob_get_clean(), 0, 60);
    depenser(['facture' => UploadedFile::fake()->createWithContent('facture.png', $png)])
        ->assertStatus(422)->assertJsonPath('errors.facture.0', 'La facture est illisible : reprenez la photo ou envoyez un PDF.');
    expect(Storage::disk('local')->allFiles())->toBe([]);
});

it('garde la taille du fichier vraiment rangé', function () {
    depenser()->assertCreated();
    $depense = ecole()->dans($this->etoiles->id, fn () => Depense::sole());
    expect($depense->justificatif_taille)->toBe(Storage::disk('local')->size($depense->justificatif_chemin));
});

it('demande la référence pour le mobile money', function () {
    depenser(['mode' => 'mtn_momo'])->assertStatus(422)->assertJsonValidationErrors('reference_externe');
    expect(Storage::disk('local')->allFiles())->toBe([]);

    depenser(['mode' => 'mtn_momo', 'reference_externe' => 'MP2612140001'])->assertCreated()
        ->assertJsonPath('data.reference', 'MP2612140001');
});

it('refuse une catégorie inconnue et un montant nul', function () {
    depenser(['categorie' => 'vacances'])->assertStatus(422)->assertJsonValidationErrors('categorie');
    depenser(['montant' => 0])->assertStatus(422)->assertJsonValidationErrors('montant');
});

it('compte un double clic une seule fois', function () {
    $cle = (string) Str::uuid();
    depenser(['cle_idempotence' => $cle])->assertCreated();
    depenser(['cle_idempotence' => $cle])->assertOk()->assertJsonPath('data.numero', 'TRX-2026-00001');

    expect(ecole()->dans($this->etoiles->id, fn () => Depense::count()))->toBe(1)
        ->and(count(Storage::disk('local')->allFiles()))->toBe(1);
});

it('annule avec un motif : écriture inverse, dépense gardée, totaux sans elle', function () {
    $id = depenser()->assertCreated()->json('data.id');
    depenser(['montant' => 5000, 'categorie' => 'transport', 'libelle' => 'Taxi banque'])->assertCreated();

    $this->postJson("/api/v1/etoiles/depenses/{$id}/annulation", ['motif' => ''])->assertStatus(422);
    $this->postJson("/api/v1/etoiles/depenses/{$id}/annulation", ['motif' => 'Saisie en double'])->assertOk()
        ->assertJsonPath('data.annulation.motif', 'Saisie en double');
    $this->postJson("/api/v1/etoiles/depenses/{$id}/annulation", ['motif' => 'Encore'])->assertStatus(409);

    $inverse = ecole()->dans($this->etoiles->id, fn () => Transaction::where('type', 'annulation')->sole());
    expect($inverse->sens)->toBe('entree')->and($inverse->montant)->toBe(15000)
        ->and(JournalActivite::where('module', 'Dépenses')->where('action', 'annulation')->count())->toBe(1);

    $liste = $this->getJson('/api/v1/etoiles/depenses')->assertOk();
    expect($liste->json('data'))->toHaveCount(2)
        ->and($liste->json('meta.total'))->toBe(5000)
        ->and($liste->json('meta.nombre'))->toBe(1)
        ->and($liste->json('meta.par_categorie'))->toBe([['categorie' => 'Transport', 'total' => 5000]]);
});

it('filtre par mois', function () {
    depenser()->assertCreated();
    $this->getJson('/api/v1/etoiles/depenses?mois=2026-01')->assertOk()->assertJsonCount(0, 'data')
        ->assertJsonPath('meta.total', 0);
    $this->getJson('/api/v1/etoiles/depenses?mois=n-importe')->assertStatus(422);
});

it('donne les options : catégories par défaut et modes', function () {
    $r = $this->getJson('/api/v1/etoiles/depenses/options')->assertOk();
    expect(collect($r->json('data.categories'))->pluck('code')->all())->toBe(['fournitures', 'entretien', 'electricite_eau', 'transport', 'salaires_primes', 'communication', 'autre'])
        ->and(collect($r->json('data.modes'))->pluck('code'))->toContain('especes', 'mtn_momo');
});

it('ouvre la facture avec le droit, 404 sinon', function () {
    $id = depenser()->assertCreated()->json('data.id');
    $this->get("/api/v1/etoiles/depenses/{$id}/facture")->assertOk();

    $autre = membreDe($this->etoiles, 'secretaire');
    $this->connecter($autre);
    $this->getJson("/api/v1/etoiles/depenses/{$id}/facture")->assertForbidden();
    $this->getJson('/api/v1/etoiles/depenses')->assertForbidden();
    depenser()->assertForbidden();
});

it('cache les dépenses d\'une autre école', function () {
    $voisine = membreDe($this->lundi, 'secretaire');
    $this->donnerDroit($voisine, 'depenses');
    $id = depenser()->assertCreated()->json('data.id');
    $this->connecter($voisine);

    $this->getJson("/api/v1/lundi/depenses/{$id}/facture")->assertNotFound();
    $this->postJson("/api/v1/lundi/depenses/{$id}/annulation", ['motif' => 'Pirate'])->assertNotFound();
    $this->getJson('/api/v1/lundi/depenses')->assertOk()->assertJsonCount(0, 'data');
});

it('laisse l\'administrateur de l\'école tout voir', function () {
    depenser()->assertCreated();
    $this->connecter($this->admin);
    $this->getJson('/api/v1/etoiles/depenses')->assertOk()->assertJsonCount(1, 'data');
});
