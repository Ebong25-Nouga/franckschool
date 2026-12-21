<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Notifications\Modeles\Notification;
use App\Domaines\Plateforme\Actions\VerifierEcheances;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\HistoriqueAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Http\Controllers\Compte\ConnexionController;
use Carbon\CarbonImmutable;
use Database\Seeders\FormulesSeeder;
use Illuminate\Support\Facades\Notification as Envoi;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 7c — fin d'abonnement (décision 094).
 * Exemple : abonnement de 6 mois qui finit le 30 juin. Rappels le 23 et le 29 juin ;
 * du 1er au 5 juillet « Abonnement à payer » mais tout marche ; le 6 juillet, tout est bloqué.
 */

beforeEach(function () {
    Envoi::fake();
    preparerCatalogue();
    $this->seed(FormulesSeeder::class);
    $this->ecole = creerEcole(['nom' => 'Collège Les Palmiers', 'slug' => 'les-palmiers']);
    $this->admin = membreDe($this->ecole, 'administrateur', ['email' => 'direction@palmiers.test']);
});

function periode(Etablissement $ecole, ?int $mois, string $fin, string $statut = 'actif'): Abonnement
{
    return Abonnement::create([
        'etablissement_id' => $ecole->id,
        'plan_id' => PlanAbonnement::where('code', 'etablissement')->value('id'),
        'statut' => $statut,
        'duree_mois' => $mois,
        'mois_offerts' => 0,
        'montant' => $mois === null ? 0 : 40000,
        'date_debut' => CarbonImmutable::parse($fin)->subMonths($mois ?? 1)->addDay()->toDateString(),
        'date_fin' => $fin,
        'est_essai' => $mois === null,
    ]);
}

/** Lance la vérification de la nuit pour ce jour-là. */
function nuit(Etablissement $ecole, string $jour): ?string
{
    nouvelleDemande();

    return app(VerifierEcheances::class)->executer($ecole->id, CarbonImmutable::parse($jour, 'Africa/Douala'));
}

function avisDe(Utilisateur $u): array
{
    return Notification::withoutGlobalScopes()->where('utilisateur_id', $u->id)->orderBy('id')->pluck('titre')->all();
}

it('12 mois : rappels à 15, 7 et 1 jour, une seule fois chacun, puis 15 jours en plus, puis blocage', function () {
    $abonnement = periode($this->ecole, 12, '2027-06-30');

    expect(nuit($this->ecole, '2027-06-14'))->toBeNull()          // 16 jours avant : rien
        ->and(nuit($this->ecole, '2027-06-15'))->toBe('rappel')   // 15 jours
        ->and(nuit($this->ecole, '2027-06-15'))->toBeNull()       // relancé le même jour : rien
        ->and(nuit($this->ecole, '2027-06-20'))->toBeNull()
        ->and(nuit($this->ecole, '2027-06-23'))->toBe('rappel')   // 7 jours
        ->and(nuit($this->ecole, '2027-06-29'))->toBe('rappel')   // 1 jour
        ->and(nuit($this->ecole, '2027-06-30'))->toBeNull()       // dernier jour payé
        ->and(nuit($this->ecole, '2027-07-01'))->toBe('grace')
        ->and(nuit($this->ecole, '2027-07-15'))->toBeNull();      // 15e jour en plus : tout marche encore

    expect($abonnement->fresh()->statut)->toBe('grace')
        ->and($this->ecole->fresh()->statut)->toBe('actif');

    expect(nuit($this->ecole, '2027-07-16'))->toBe('expire')
        ->and($abonnement->fresh()->statut)->toBe('expire')
        ->and($this->ecole->fresh()->statut)->toBe('expire')
        ->and(nuit($this->ecole, '2027-07-17'))->toBeNull();

    expect(avisDe($this->admin))->toBe([
        'Fin de l\'abonnement dans 15 jours',
        'Fin de l\'abonnement dans 7 jours',
        'Fin de l\'abonnement demain',
        'Abonnement à payer',
        'Accès bloqué : abonnement terminé',
    ]);
    expect(HistoriqueAbonnement::where('etablissement_id', $this->ecole->id)->pluck('nouveau_statut')->all())
        ->toBe(['rappel', 'rappel', 'rappel', 'grace', 'expire']);
    // Rien n'est supprimé.
    expect(Utilisateur::whereKey($this->admin->id)->exists())->toBeTrue();
});

it('6 mois : rappels à 7 et 1 jour, puis 5 jours en plus (fin le 30 juin, bloqué le 6 juillet)', function () {
    periode($this->ecole, 6, '2027-06-30');

    expect(nuit($this->ecole, '2027-06-15'))->toBeNull()          // pas de rappel à 15 jours
        ->and(nuit($this->ecole, '2027-06-23'))->toBe('rappel')
        ->and(nuit($this->ecole, '2027-06-29'))->toBe('rappel')
        ->and(nuit($this->ecole, '2027-07-01'))->toBe('grace')
        ->and(nuit($this->ecole, '2027-07-05'))->toBeNull()
        ->and(nuit($this->ecole, '2027-07-06'))->toBe('expire');
});

it('3 mois, 1 mois et essai gratuit : pas de jours en plus, bloqué le lendemain de la fin', function (?int $mois) {
    periode($this->ecole, $mois, '2027-06-30', $mois === null ? 'essai' : 'actif');

    expect(nuit($this->ecole, '2027-06-23'))->toBe('rappel')
        ->and(nuit($this->ecole, '2027-06-29'))->toBe('rappel')
        ->and(nuit($this->ecole, '2027-07-01'))->toBe('expire')
        ->and($this->ecole->fresh()->statut)->toBe('expire');
})->with(['3 mois' => 3, '1 mois' => 1, 'essai' => null]);

it('un rappel manqué n\'est pas envoyé en double : 5 jours avant, un seul rappel, puis celui de la veille', function () {
    periode($this->ecole, 12, '2027-06-30');

    expect(nuit($this->ecole, '2027-06-25'))->toBe('rappel')
        ->and(nuit($this->ecole, '2027-06-26'))->toBeNull()
        ->and(nuit($this->ecole, '2027-06-29'))->toBe('rappel');
    expect(avisDe($this->admin))->toBe(['Fin de l\'abonnement dans 5 jours', 'Fin de l\'abonnement demain']);
});

it('une école suspendue reste suspendue à la fin ; réactivée, elle reste bloquée jusqu\'au paiement', function () {
    periode($this->ecole, 3, '2027-06-30');
    $this->ecole->update(['statut' => 'suspendu']);

    expect(nuit($this->ecole, '2027-07-01'))->toBe('expire')
        ->and($this->ecole->fresh()->statut)->toBe('suspendu');

    Sanctum::actingAs(Utilisateur::factory()->superAdmin()->create()->fresh());
    confirmerMotDePasse();
    $this->postJson("/api/v1/plateforme/etablissements/{$this->ecole->id}/reactiver", ['motif' => 'Paiement promis'])
        ->assertOk()->assertJsonPath('data.statut', 'expire');
});

it('école bloquée : connexion refusée avec un message clair ; pendant les jours en plus, la direction voit le bandeau', function () {
    $abonnement = periode($this->ecole, 12, '2027-06-30', 'grace');

    $this->travelTo(CarbonImmutable::parse('2027-07-03 10:00', 'Africa/Douala'));
    $this->withHeader('Referer', 'http://localhost')
        ->postJson('/api/v1/connexion', ['ecole' => 'les-palmiers', 'email' => 'direction@palmiers.test', 'mot_de_passe' => 'motdepasse'])
        ->assertOk()
        ->assertJsonPath('data.abonnement.statut', 'grace')
        ->assertJsonPath('data.abonnement.fin_acces', '2027-07-15')
        ->assertJsonPath('data.abonnement.jours_avant_fin', -3)
        ->assertJsonPath('data.abonnement.alerte', true);

    $abonnement->update(['statut' => 'expire']);
    $this->ecole->update(['statut' => 'expire']);
    nouvelleDemande();
    auth()->forgetGuards();
    $this->withHeader('Referer', 'http://localhost')
        ->postJson('/api/v1/connexion', ['ecole' => 'les-palmiers', 'email' => 'direction@palmiers.test', 'mot_de_passe' => 'motdepasse'])
        ->assertForbidden()->assertJsonPath('message', ConnexionController::MESSAGE_EXPIRE);
});

it('la commande de la nuit traite toutes les écoles', function () {
    periode($this->ecole, 1, '2027-06-30');
    $this->travelTo(CarbonImmutable::parse('2027-07-01 00:20', 'Africa/Douala'));

    $this->artisan('abonnements:echeances')->assertSuccessful();

    expect($this->ecole->fresh()->statut)->toBe('expire');
});

it('archive .zip : un Excel et une copie par sujet, sans mot de passe, sans formule, notée dans le journal', function () {
    $this->admin->update(['prenom' => '=SOMME(A1:A9)']);
    $super = Utilisateur::factory()->superAdmin()->create()->fresh();
    Sanctum::actingAs($super);
    confirmerMotDePasse();

    $reponse = $this->get("/api/v1/plateforme/etablissements/{$this->ecole->id}/archive")->assertOk();
    $chemin = $reponse->baseResponse->getFile()->getPathname();
    $zip = new ZipArchive;
    expect($zip->open($chemin))->toBeTrue();

    $noms = collect(range(0, $zip->numFiles - 1))->map(fn ($i) => $zip->getNameIndex($i));
    expect($noms)->toContain('LISEZ-MOI.txt', 'excel/etablissements.xlsx', 'excel/utilisateurs.xlsx', 'copie-complete/utilisateurs.json')
        ->and($noms)->not->toContain('excel/sessions.xlsx', 'excel/liens_activation.xlsx');

    $utilisateurs = json_decode($zip->getFromName('copie-complete/utilisateurs.json'), true);
    expect(collect($utilisateurs)->pluck('email'))->toContain('direction@palmiers.test')
        ->and(array_keys($utilisateurs[0]))->not->toContain('password', 'remember_token', 'two_factor_secret');

    // Dans l'Excel, « =SOMME(…) » reste du texte : aucune formule.
    $tmp = tempnam(sys_get_temp_dir(), 'xlsx');
    file_put_contents($tmp, $zip->getFromName('excel/utilisateurs.xlsx'));
    $excel = new ZipArchive;
    $excel->open($tmp);
    $feuille = $excel->getFromName('xl/worksheets/sheet1.xml');
    expect($feuille)->toContain('=SOMME(A1:A9)')->not->toContain('<f>')->not->toContain('motdepasse');
    $excel->close();
    unlink($tmp);
    $zip->close();

    expect(JournalActivite::where('utilisateur_id', $super->id)->where('description', 'like', 'Archive téléchargée%')->exists())->toBeTrue();
});

it('seul le Super Admin peut télécharger l\'archive d\'une école', function () {
    Sanctum::actingAs($this->admin);
    $this->get("/api/v1/plateforme/etablissements/{$this->ecole->id}/archive")->assertForbidden();
});
