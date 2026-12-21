<?php

use App\Domaines\Notifications\Actions\Notifier;
use App\Domaines\Notifications\AvisHorsApplication;
use App\Domaines\Notifications\Modeles\Notification;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification as Envoi;
use Illuminate\Support\Str;
use NotificationChannels\WebPush\WebPushChannel;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 6 — la cloche, l'e-mail et le téléphone (décision 089, pas de SMS pour l'instant).
 * Exemple : Marie est absente en Maths ; sa maman (numéro inventé 699111222)
 * voit « Absence de NGONO Marie » dans sa cloche, et sur son téléphone si elle l'a permis.
 */

uses(EcoleAvecCours::class);

const URL_CLOCHE = '/api/v1/etoiles/notifications';

beforeEach(function () {
    Envoi::fake();
    $this->preparerEcoleAvecCours();
    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($this->secretaire, 'absences');
});

/** Les messages de la cloche d'une personne, du plus récent au plus ancien. */
function messagesDe(int $utilisateurId): array
{
    return ecole()->dans(test()->etoiles->id, fn () => Notification::where('utilisateur_id', $utilisateurId)
        ->latest('created_at')->get(['type', 'titre', 'texte', 'lien'])->toArray());
}

function marieAbsenteEnMaths(): void
{
    test()->connecter(test()->kamga);
    test()->putJson('/api/v1/etoiles/cours/'.test()->maths->id.'/appel', ['signalements' => [
        ['inscription_id' => test()->inscriptions['Marie'], 'statut' => 'absent'],
    ]])->assertOk();
}

// ─── Les moments qui préviennent ──────────────────────────────────────────

it('prévient la maman de Marie quand l\'appel la note absente, une seule fois', function () {
    marieAbsenteEnMaths();
    marieAbsenteEnMaths(); // le même appel renvoyé : pas de deuxième message

    $messages = messagesDe($this->parentMarie->id);
    expect($messages)->toHaveCount(1)
        ->and($messages[0]['type'])->toBe('absence')
        ->and($messages[0]['titre'])->toContain('Marie')
        ->and($messages[0]['lien'])->toBe('/parent/presences')
        ->and(messagesDe($this->admin->id))->toBe([]);
    // Choix par défaut pour les absences : téléphone seulement, et ce téléphone n'a rien permis.
    Envoi::assertNothingSent();
});

it('prévient la secrétaire d\'une justification, puis la maman de la réponse', function () {
    marieAbsenteEnMaths();
    $absence = DB::table('absences_retards')->where('inscription_id', $this->inscriptions['Marie'])->value('id');

    $this->connecter($this->parentMarie);
    $this->postJson("/api/v1/etoiles/absences/{$absence}/justifications", ['motif' => 'maladie'])->assertCreated();
    expect(messagesDe($this->secretaire->id))->toHaveCount(1)
        ->and(messagesDe($this->secretaire->id)[0]['lien'])->toBe('/secretariat/absences');

    $this->connecter($this->secretaire);
    $justif = $this->getJson('/api/v1/etoiles/justifications')->json('data.0.id');
    $this->postJson("/api/v1/etoiles/justifications/{$justif}/refuser", ['motif_refus' => 'Pas de certificat'])->assertOk();

    expect(collect(messagesDe($this->parentMarie->id))->pluck('type')->sort()->values()->all())->toBe(['absence', 'justification_refusee'])
        ->and(collect(messagesDe($this->parentMarie->id))->firstWhere('type', 'justification_refusee')['texte'])->toContain('Pas de certificat');
});

it('prévient la maman d\'un paiement reçu, avec le numéro du reçu', function () {
    $niveau = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->putJson("/api/v1/etoiles/frais/{$niveau}", ['annee_scolaire_id' => $this->annee->id, 'total' => 150000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 150000, 'date_limite' => '2026-09-30'],
    ]])->assertOk();

    $numero = $this->postJson("/api/v1/etoiles/caisse/inscriptions/{$this->inscriptions['Marie']}/paiements", [
        'montant' => 60000, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'payeur_telephone' => '699111222',
        'cle_idempotence' => (string) Str::uuid(),
    ])->assertCreated()->json('data.recu.numero');

    $messages = messagesDe($this->parentMarie->id);
    expect($messages)->toHaveCount(1)->and($messages[0]['texte'])->toContain($numero)->and($messages[0]['lien'])->toBe('/parent/paiements');
});

it('prévient les parents de la classe quand la salle change, sauf si la case est décochée', function () {
    $this->putJson("/api/v1/etoiles/classes/{$this->quatriemeA['id']}", ['salle' => 'Salle 14', 'prevenir_parents' => false])->assertOk();
    expect(messagesDe($this->parentMarie->id))->toBe([]);

    $this->putJson("/api/v1/etoiles/classes/{$this->quatriemeA['id']}", ['salle' => 'Salle 15'])->assertOk();
    expect(messagesDe($this->parentMarie->id)[0]['texte'])->toContain('Salle 15')->toContain('Salle 14');
});

it('prévient les parents d\'un cours déplacé quand « Prévenir les parents » est coché', function () {
    $this->donnerDroit($this->secretaire, 'emplois');
    $this->connecter($this->secretaire);
    $this->putJson("/api/v1/etoiles/emplois-du-temps/{$this->maths->id}", [
        'matiere_id' => $this->maths->matiere_id, 'jour_semaine' => 2, 'heure_debut' => '07:30', 'heure_fin' => '09:30', 'prevenir_parents' => true,
    ])->assertOk();

    $messages = messagesDe($this->parentMarie->id);
    expect($messages)->toHaveCount(1)->and($messages[0]['texte'])->toContain('Mathématiques')->toContain('Avant');
});

it('prévient la direction d\'un relevé soumis, mais pas l\'enseignant qui l\'a soumis', function () {
    $sequence = (int) DB::table('periodes_scolaires')->where('annee_scolaire_id', $this->annee->id)->where('type', 'sequence')->where('numero', 1)->value('id');
    $this->connecter($this->kamga);
    $eval = $this->postJson("/api/v1/etoiles/matieres/{$this->maths->matiere_id}/evaluations", [
        'sequence_id' => $sequence, 'type' => 'devoir', 'libelle' => 'Devoir 1', 'date_evaluation' => '2026-09-25',
    ])->assertCreated()->json('data.id');
    $this->putJson("/api/v1/etoiles/evaluations/{$eval}/notes", ['notes' => collect($this->inscriptions)->values()
        ->map(fn ($id) => ['inscription_id' => $id, 'statut' => 'saisie', 'valeur' => 12])->all()])->assertOk();
    $this->postJson("/api/v1/etoiles/releves/{$this->maths->matiere_id}/{$sequence}/soumettre")->assertOk();

    expect(messagesDe($this->admin->id))->toHaveCount(1)
        ->and(messagesDe($this->admin->id)[0]['lien'])->toBe('/direction/notes')
        ->and(messagesDe($this->kamga->id))->toBe([]);
});

it('prévient l\'administration d\'une demande de remboursement, pas la personne qui la fait', function () {
    $niveau = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->putJson("/api/v1/etoiles/frais/{$niveau}", ['annee_scolaire_id' => $this->annee->id, 'total' => 150000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 150000, 'date_limite' => '2026-09-30'],
    ]])->assertOk();
    $this->donnerDroit($this->secretaire, 'caisse');
    $this->donnerDroit($this->secretaire, 'remboursements');
    $this->connecter($this->secretaire);
    $paiement = $this->postJson("/api/v1/etoiles/caisse/inscriptions/{$this->inscriptions['Marie']}/paiements", [
        'montant' => 60000, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'payeur_telephone' => '699111222',
        'cle_idempotence' => (string) Str::uuid(),
    ])->assertCreated()->json('data.paiement.id');
    $this->postJson('/api/v1/etoiles/remboursements', ['paiement_id' => $paiement, 'montant' => 20000, 'motif' => 'Départ de l\'élève'])->assertCreated();

    expect(collect(messagesDe($this->admin->id))->pluck('lien')->all())->toBe(['/direction/remboursements'])
        ->and(messagesDe($this->secretaire->id))->toBe([]);
});

// ─── La cloche ─────────────────────────────────────────────────────────────

it('montre la cloche : non lues, lu, tout lu, ranger', function () {
    marieAbsenteEnMaths();
    $this->connecter($this->admin);
    $this->putJson("/api/v1/etoiles/classes/{$this->quatriemeA['id']}", ['salle' => 'Salle 20'])->assertOk();

    $this->connecter($this->parentMarie);
    $liste = $this->getJson(URL_CLOCHE)->assertOk()->assertJsonPath('meta.non_lues', 2)->json('data');
    expect($liste)->toHaveCount(2);

    $this->postJson(URL_CLOCHE."/{$liste[0]['id']}/lue")->assertNoContent();
    $this->getJson(URL_CLOCHE)->assertJsonPath('meta.non_lues', 1);
    $this->postJson(URL_CLOCHE.'/tout-lu')->assertNoContent();
    $this->getJson(URL_CLOCHE)->assertJsonPath('meta.non_lues', 0);

    $this->postJson(URL_CLOCHE."/{$liste[1]['id']}/archiver")->assertNoContent();
    $this->getJson(URL_CLOCHE)->assertJsonCount(1, 'data');
});

it('ne laisse personne toucher aux messages d\'un autre, ni d\'une autre école', function () {
    marieAbsenteEnMaths();
    $id = ecole()->dans($this->etoiles->id, fn () => Notification::where('utilisateur_id', $this->parentMarie->id)->value('id'));

    $this->connecter($this->secretaire);
    $this->postJson(URL_CLOCHE."/{$id}/lue")->assertNotFound();
    $this->postJson(URL_CLOCHE."/{$id}/archiver")->assertNotFound();
    $this->getJson(URL_CLOCHE)->assertJsonCount(0, 'data');

    nouvelleDemande();
    $autre = membreDe($this->lundi, 'administrateur');
    $this->connecter($autre);
    $this->postJson("/api/v1/lundi/notifications/{$id}/lue")->assertNotFound();
    $this->getJson(URL_CLOCHE)->assertNotFound(); // pas membre des Étoiles
});

// ─── Préférences et téléphone ─────────────────────────────────────────────

it('garde les choix e-mail / téléphone, et n\'envoie hors application que ce qui est choisi', function () {
    $this->connecter($this->parentMarie);
    $this->getJson(URL_CLOCHE.'/preferences')->assertOk()
        ->assertJsonPath('data.preferences.absences', ['email' => false, 'push' => true])
        ->assertJsonPath('data.preferences.paiements.email', true)
        ->assertJsonPath('data.telephone_active', false);

    $this->putJson(URL_CLOCHE.'/preferences', ['preferences' => ['absences' => ['email' => true]]])->assertOk()
        ->assertJsonPath('data.preferences.absences', ['email' => true, 'push' => true]);
    $this->putJson(URL_CLOCHE.'/preferences', ['preferences' => ['sms' => ['email' => true]]])->assertUnprocessable();
    $this->putJson(URL_CLOCHE.'/preferences', ['preferences' => ['absences' => ['email' => 'peut-être']]])->assertUnprocessable();

    $this->postJson(URL_CLOCHE.'/telephone', ['endpoint' => 'https://fcm.googleapis.com/fcm/send/abc', 'keys' => ['p256dh' => 'cle', 'auth' => 'secret']])->assertNoContent();
    $this->getJson(URL_CLOCHE.'/preferences')->assertJsonPath('data.telephone_active', true);

    $maman = $this->parentMarie->fresh();
    $maman->email ??= 'maman@example.com';
    expect((new AvisHorsApplication('absences', 't', 'x', null, 'École'))->via($maman))->toBe(['mail', WebPushChannel::class])
        ->and((new AvisHorsApplication('notes', 't', 'x', null, 'École'))->via($maman))->toBe([WebPushChannel::class]);

    $this->putJson(URL_CLOCHE.'/preferences', ['preferences' => ['absences' => ['email' => false, 'push' => false]]])->assertOk();
    expect((new AvisHorsApplication('absences', 't', 'x', null, 'École'))->via($this->parentMarie->fresh()))->toBe([]);
});

it('refuse une adresse de téléphone qui n\'est pas un service de notification connu', function () {
    $this->connecter($this->parentMarie);
    $cles = ['keys' => ['p256dh' => 'cle', 'auth' => 'secret']];

    $this->postJson(URL_CLOCHE.'/telephone', ['endpoint' => 'https://exemple-pirate.cm/x', ...$cles])->assertJsonValidationErrors('endpoint');
    $this->postJson(URL_CLOCHE.'/telephone', ['endpoint' => 'http://fcm.googleapis.com/x', ...$cles])->assertJsonValidationErrors('endpoint');
    $this->postJson(URL_CLOCHE.'/telephone', ['endpoint' => 'https://fcm.googleapis.com.pirate.cm/x', ...$cles])->assertJsonValidationErrors('endpoint');
    $this->travel(2)->minutes(); // la route accepte 10 essais par minute
    foreach (['https://user@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.cm\\@fcm.googleapis.com/x', 'https://fcm.googleapis.com/a b'] as $piege) {
        $this->postJson(URL_CLOCHE.'/telephone', ['endpoint' => $piege, ...$cles])->assertJsonValidationErrors('endpoint');
    }
    $this->postJson(URL_CLOCHE.'/telephone', ['endpoint' => 'https://wns2-par02p.notify.windows.com/w/?token=1', ...$cles])->assertNoContent();
    $this->deleteJson(URL_CLOCHE.'/telephone', ['endpoint' => 'https://wns2-par02p.notify.windows.com/w/?token=1'])->assertNoContent();
    $this->getJson(URL_CLOCHE.'/preferences')->assertJsonPath('data.telephone_active', false);
});

it('efface chaque nuit les messages de plus de 12 mois, dans toutes les écoles', function () {
    marieAbsenteEnMaths();
    $this->travel(13)->months();
    $this->connecter($this->admin);
    $this->putJson("/api/v1/etoiles/classes/{$this->quatriemeA['id']}", ['salle' => 'Salle 30'])->assertOk(); // message récent

    $this->artisan('model:prune', ['--model' => [Notification::class]])->assertSuccessful();

    expect(collect(messagesDe($this->parentMarie->id))->pluck('type')->all())->toBe(['salle_changee']);
});

it('limite un compte à 10 appareils', function () {
    $this->connecter($this->parentMarie);
    $cles = ['keys' => ['p256dh' => 'cle', 'auth' => 'secret']];
    foreach (range(1, 10) as $i) {
        $this->parentMarie->updatePushSubscription("https://fcm.googleapis.com/fcm/send/{$i}", 'cle', 'secret');
    }
    $this->postJson(URL_CLOCHE.'/telephone', ['endpoint' => 'https://fcm.googleapis.com/fcm/send/11', ...$cles])->assertJsonValidationErrors('endpoint');
    $this->postJson(URL_CLOCHE.'/telephone', ['endpoint' => 'https://fcm.googleapis.com/fcm/send/3', ...$cles])->assertNoContent(); // le même appareil se réactive
});

it('enregistre quand même l\'absence si l\'envoi du message tombe en panne', function () {
    Envoi::shouldReceive('send')->andThrow(new RuntimeException('serveur d\'e-mail en panne'));

    marieAbsenteEnMaths(); // l'appel répond 200 malgré la panne

    expect(ecole()->dans($this->etoiles->id, fn () => DB::table('absences_retards')
        ->where('inscription_id', $this->inscriptions['Marie'])->count()))->toBe(1);
});

// ─── Lot 10 : chaque personne reçoit le message dans sa langue ─────────────

it('écrit l\'avis en anglais pour un parent anglophone, en français pour les autres', function () {
    $this->parentMarie->forceFill(['langue' => 'en'])->save();

    marieAbsenteEnMaths();

    $messages = messagesDe($this->parentMarie->id);
    expect($messages[0]['titre'])->toStartWith('Absence of ')
        ->and($messages[0]['texte'])->toContain('was absent')
        ->and(app()->getLocale())->toBe('fr'); // la langue de la requête n'a pas changé
});

it('garde le texte d\'une annonce tel que l\'école l\'a écrit', function () {
    $this->parentMarie->forceFill(['langue' => 'en'])->save();

    ecole()->dans($this->etoiles->id, fn () => app(Notifier::class)
        ->envoyer([$this->parentMarie], 'annonce', 'informations', 'Réunion des parents', 'Samedi à 10 h.'));

    expect(messagesDe($this->parentMarie->id)[0])->toMatchArray(['titre' => 'Réunion des parents', 'texte' => 'Samedi à 10 h.']);
});
