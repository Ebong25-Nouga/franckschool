<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Support\Facades\DB;
use Tests\Outils\EcoleAvecCours;

/*
 * Étape 5a : frais de scolarité par niveau, tranches et journal (décision 084).
 * Exemple : 4e = 150 000 FCFA en 4 tranches, puis 160 000 (« Nouvelle salle info »).
 */
uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $this->quatrieme = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($this->secretaire, 'caisse');
});

function tranches150(): array
{
    return [
        ['libelle' => 'Inscription', 'montant' => 25000, 'date_limite' => '2026-09-05'],
        ['libelle' => 'Tranche 1', 'montant' => 50000, 'date_limite' => '2026-09-30'],
        ['libelle' => 'Tranche 2', 'montant' => 50000, 'date_limite' => '2026-11-30'],
        ['libelle' => 'Tranche 3', 'montant' => 25000, 'date_limite' => '2027-01-15'],
    ];
}

function fixer(int $niveau, int $total, array $tranches, ?string $motif = null, string $ecole = 'etoiles')
{
    return test()->putJson("/api/v1/{$ecole}/frais/{$niveau}", [
        'annee_scolaire_id' => test()->annee->id, 'total' => $total, 'tranches' => $tranches, 'motif' => $motif,
    ]);
}

it('laisse l\'administration fixer puis changer le prix, avec une ligne de journal à chaque fois', function () {
    fixer($this->quatrieme, 150000, tranches150())->assertOk()->assertJsonPath('data.frais.total', 150000);

    $t = tranches150();
    $t[2]['montant'] = 60000;
    $reponse = fixer($this->quatrieme, 160000, $t, 'Nouvelle salle info')->assertOk();

    expect($reponse->json('data.frais.tranches.2.montant'))->toBe(60000)
        ->and($reponse->json('data.historique.0.total_avant'))->toBe(150000)
        ->and($reponse->json('data.historique.0.total_apres'))->toBe(160000)
        ->and($reponse->json('data.historique.0.motif'))->toBe('Nouvelle salle info');

    $lignes = JournalActivite::where('etablissement_id', $this->etoiles->id)->orderBy('id')->get();
    expect($lignes)->toHaveCount(2)
        ->and($lignes[0]->action)->toBe('creation')
        ->and($lignes[1]->action)->toBe('modification')
        ->and($lignes[1]->utilisateur_id)->toBe($this->admin->id)
        ->and($lignes[1]->description)->toContain('150 000 FCFA → 160 000 FCFA')
        ->and($lignes[1]->proprietes['avant']['tranches'][2]['montant'])->toBe(50000)
        ->and($lignes[1]->adresse_ip)->not->toBeNull();
    expect(DB::table('echeances_paiement')->count())->toBe(4);
});

it('refuse des tranches qui ne font pas le total, sans rien écrire', function () {
    fixer($this->quatrieme, 160000, tranches150())->assertStatus(422)
        ->assertJsonPath('errors.tranches.0', 'Les tranches ne font pas le total : il manque 10 000 FCFA.');

    expect(DB::table('frais_scolaires')->count())->toBe(0)
        ->and(JournalActivite::count())->toBe(0);
});

it('refuse des dates de tranches dans le désordre', function () {
    $t = tranches150();
    $t[1]['date_limite'] = '2027-03-01';
    fixer($this->quatrieme, 150000, $t)->assertStatus(422);
});

it('montre les prix à la secrétaire mais lui refuse le changement', function () {
    fixer($this->quatrieme, 150000, tranches150())->assertOk();
    $this->connecter($this->secretaire);

    $liste = $this->getJson('/api/v1/etoiles/frais')->assertOk();
    expect($liste->json('peut_modifier'))->toBeFalse()
        ->and(collect($liste->json('data'))->firstWhere('niveau.id', $this->quatrieme)['frais']['total'])->toBe(150000);

    fixer($this->quatrieme, 1, [['libelle' => 'Tout', 'montant' => 1, 'date_limite' => '2026-09-05']])->assertForbidden();
    expect(JournalActivite::count())->toBe(1);
});

it('refuse les frais à un professeur et à un parent', function () {
    foreach ([$this->kamga, $this->parentMarie] as $personne) {
        $this->connecter($personne);
        $this->getJson('/api/v1/etoiles/frais')->assertForbidden();
    }
});

it('isole les écoles : un administrateur ne lit ni ne change les frais d\'une autre école', function () {
    fixer($this->quatrieme, 150000, tranches150())->assertOk();
    nouvelleDemande();
    $adminLundi = membreDe($this->lundi, 'administrateur');
    $this->connecter($adminLundi);

    $this->getJson('/api/v1/etoiles/frais')->assertNotFound();
    fixer($this->quatrieme, 150000, tranches150())->assertStatus(404);
    $this->getJson('/api/v1/lundi/frais')->assertOk()->assertJsonPath('annee', null);
    $this->getJson('/api/v1/lundi/journal')->assertOk()->assertJsonPath('meta.total', 0);
});

it('montre le journal à l\'administration de l\'école et au Super Admin, jamais à la secrétaire', function () {
    fixer($this->quatrieme, 150000, tranches150(), 'Rentrée')->assertOk();

    $this->getJson('/api/v1/etoiles/journal')->assertOk()
        ->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.module', 'Frais de scolarité');

    $this->connecter($this->secretaire);
    $this->getJson('/api/v1/etoiles/journal')->assertForbidden();

    $super = Utilisateur::factory()->superAdmin()->create()->fresh();
    $this->connecter($super);
    $this->getJson('/api/v1/plateforme/journal')->assertOk()
        ->assertJsonPath('data.0.ecole.nom', 'Collège Les Étoiles')
        ->assertJsonPath('data.0.details.motif', 'Rentrée');
    $this->getJson('/api/v1/plateforme/journal?ecole_id='.$this->lundi->id)->assertOk()->assertJsonPath('meta.total', 0);
});

it('montre à chaque membre « Mon activité » : seulement ses propres lignes, sans adresse IP', function () {
    fixer($this->quatrieme, 150000, tranches150(), 'Rentrée')->assertOk(); // ligne de l'administrateur
    JournalActivite::create([
        'etablissement_id' => $this->etoiles->id, 'utilisateur_id' => $this->secretaire->id, 'action' => 'creation',
        'module' => 'Caisse', 'sujet_type' => 'paiement', 'sujet_id' => null, 'description' => 'Paiement de 25 000 FCFA',
    ]);

    $this->connecter($this->secretaire);
    $this->getJson('/api/v1/etoiles/mon-journal')->assertOk()
        ->assertJsonPath('meta.total', 1)
        ->assertJsonPath('data.0.description', 'Paiement de 25 000 FCFA')
        ->assertJsonMissingPath('data.0.adresse_ip');
    $this->getJson('/api/v1/etoiles/mon-journal?module=Frais%20de%20scolarit%C3%A9')->assertOk()->assertJsonPath('meta.total', 0);

    $this->connecter(membreDe($this->etoiles, 'administrateur'));
    $this->getJson('/api/v1/etoiles/mon-journal')->assertOk()->assertJsonPath('meta.total', 0);
});

it('garde le journal en ajout seul', function () {
    fixer($this->quatrieme, 150000, tranches150())->assertOk();
    $ligne = JournalActivite::firstOrFail();

    expect(fn () => $ligne->update(['description' => 'effacé']))->toThrow(LogicException::class)
        ->and(fn () => $ligne->delete())->toThrow(LogicException::class);
});

it('refuse aussi les modifications et suppressions groupées du journal', function () {
    fixer($this->quatrieme, 150000, tranches150())->assertOk();

    expect(fn () => JournalActivite::query()->update(['description' => 'effacé']))->toThrow(LogicException::class)
        ->and(fn () => JournalActivite::where('id', '>', 0)->delete())->toThrow(LogicException::class)
        ->and(JournalActivite::count())->toBe(1);
});

it('cache l\'adresse IP à l\'école ; seule la plateforme la voit', function () {
    fixer($this->quatrieme, 150000, tranches150())->assertOk();
    $ligne = $this->getJson('/api/v1/etoiles/journal')->assertOk()->json('data.0');
    expect($ligne)->not->toHaveKey('adresse_ip');

    nouvelleDemande();
    $this->connecter(Utilisateur::factory()->superAdmin()->create()->fresh());
    expect($this->getJson('/api/v1/plateforme/journal')->assertOk()->json('data.0'))->toHaveKey('adresse_ip');
});
