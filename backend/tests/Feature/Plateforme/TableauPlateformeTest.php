<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use Laravel\Sanctum\Sanctum;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 9e-5 : l'accueil du Super Admin lit les vrais chiffres.
 * Exemple : Luc, Marie et Paul sont inscrits aux Étoiles ; le Lycée du Lundi n'a encore personne.
 */
uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
});

it('compte les écoles, les élèves inscrits et les comptes de chaque école', function () {
    Sanctum::actingAs(Utilisateur::factory()->superAdmin()->create()->fresh());

    $d = $this->getJson('/api/v1/plateforme/tableau')->assertOk()->json('data');

    expect($d['ecoles']['total'])->toBe(2)
        ->and($d['ecoles']['par_statut']['actif'])->toBe(2)
        ->and($d['eleves'])->toBe(3)
        ->and($d['par_ecole'][$this->etoiles->id]['eleves'])->toBe(3)
        ->and($d['par_ecole'][$this->lundi->id]['eleves'])->toBe(0)
        ->and($d['par_ecole'][$this->etoiles->id]['utilisateurs'])->toBeGreaterThan(0)
        ->and($d['a_traiter'])->toHaveKeys(['demandes', 'paiements', 'remboursements', 'echeances'])
        ->and($d['revenus_mois'])->toBe(0);
});

it('refuse le tableau de la plateforme à un administrateur d’école', function () {
    $this->connecter($this->admin);

    $this->getJson('/api/v1/plateforme/tableau')->assertForbidden();
});
