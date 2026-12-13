<?php

use Illuminate\Support\Facades\DB;
use Tests\Outils\EcoleAvecCours;

require_once __DIR__.'/../../Outils/bulletins.php';

/*
 * Lot 4c, étape 4 — résultats de l'année sur le bulletin du 3e trimestre.
 * Exemple : Luc a 12, puis 13, puis 14 : (12 + 13 + 14) ÷ 3 = 13 de moyenne annuelle.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    bnPreparerPeriodes();
});

/** T1 et T2 publiés : Luc 12 puis 13, Marie 14 puis 14, Paul 8 puis 9. */
function anPremiersTrimestresPublies(): void
{
    bnTrimestreUniforme(1, ['Luc' => 12, 'Marie' => 14, 'Paul' => 8]);
    bnPreparer(1)->assertOk();
    bnPublier(1)->assertOk();
    bnTrimestreUniforme(2, ['Luc' => 13, 'Marie' => 14, 'Paul' => 9]);
    bnPreparer(2)->assertOk();
    bnPublier(2)->assertOk();
}

it('calcule la moyenne annuelle (T1 + T2 + T3) ÷ 3 et le rang annuel au 3e trimestre', function () {
    anPremiersTrimestresPublies();
    bnTrimestreUniforme(3, ['Luc' => 14, 'Marie' => 11, 'Paul' => 10]);

    bnPreparer(3)->assertOk();

    $luc = bnBulletinDe('Luc');
    expect(array_map('floatval', $luc['annuel']['trimestres']))->toBe([12.0, 13.0, 14.0])
        ->and((float) $luc['annuel']['moyenne'])->toBe(13.0)
        ->and($luc['annuel']['rang'])->toBe(1);
    expect((float) bnBulletinDe('Marie')['annuel']['moyenne'])->toBe(13.0)   // (14 + 14 + 11) ÷ 3
        ->and(bnBulletinDe('Marie')['annuel']['rang'])->toBe(1);             // ex æquo avec Luc
    expect((float) bnBulletinDe('Paul')['annuel']['moyenne'])->toBe(9.0)
        ->and(bnBulletinDe('Paul')['annuel']['rang'])->toBe(3);

    // Au 3e trimestre, le rang du trimestre reste celui du trimestre : Luc 1er avec 14.
    expect($luc['rang'])->toBe(1)->and($luc['ex_aequo'])->toBeFalse();
});

it('ne met rien pour l\'année aux 1er et 2e trimestres', function () {
    bnTrimestreUniforme(1, ['Luc' => 12, 'Marie' => 14, 'Paul' => 8]);
    bnPreparer(1)->assertOk();

    expect(bnBulletinDe('Luc')['annuel'])->toBeNull();
});

it('laisse la moyenne annuelle vide quand un trimestre n\'a pas de bulletin publié', function () {
    bnTrimestreUniforme(2, ['Luc' => 13, 'Marie' => 14, 'Paul' => 9]);
    bnPreparer(2)->assertOk();
    bnPublier(2)->assertOk();
    bnTrimestreUniforme(3, ['Luc' => 14, 'Marie' => 11, 'Paul' => 10]);

    bnPreparer(3)->assertOk();

    $luc = bnBulletinDe('Luc');
    expect($luc['annuel']['trimestres'][0])->toBeNull()
        ->and($luc['annuel']['moyenne'])->toBeNull()
        ->and($luc['annuel']['rang'])->toBeNull();
});

it('reprend la décision du conseil de classe et refuse de publier si elle a changé', function () {
    anPremiersTrimestresPublies();
    bnTrimestreUniforme(3, ['Luc' => 14, 'Marie' => 11, 'Paul' => 10]);
    DB::table('inscriptions')->where('id', $this->inscriptions['Luc'])->update(['decision_fin_annee' => 'admis']);

    bnPreparer(3)->assertOk();
    $luc = bnBulletinDe('Luc');
    expect($luc['annuel']['decision'])->toBe('admis')
        ->and($luc['annuel']['decision_libelle'])->toBe('Admis(e) en classe supérieure')
        ->and(bnBulletinDe('Paul')['annuel']['decision'])->toBeNull();

    // Le conseil décide pour Paul après la préparation : il faut préparer de nouveau.
    DB::table('inscriptions')->where('id', $this->inscriptions['Paul'])->update(['decision_fin_annee' => 'redouble']);
    bnPublier(3)->assertStatus(409);

    bnPreparer(3)->assertOk();
    bnPublier(3)->assertOk();
    expect(DB::table('bulletins')->where('inscription_id', $this->inscriptions['Paul'])->where('statut', 'publie')
        ->where('periode_id', $this->trimestres[3])->value('decision'))->toBe('redouble');
});

it('refuse de publier le 3e trimestre si le 1er a été republié entre-temps', function () {
    anPremiersTrimestresPublies();
    bnTrimestreUniforme(3, ['Luc' => 14, 'Marie' => 11, 'Paul' => 10]);
    bnPreparer(3)->assertOk();

    // Une note du 1er trimestre est corrigée et le 1er trimestre republié.
    DB::table('notes')->where('inscription_id', $this->inscriptions['Paul'])->where('valeur', 8)->update(['valeur' => 11]);
    bnPreparer(1)->assertOk();
    bnPublier(1)->assertOk();

    bnPublier(3)->assertStatus(409);
});
