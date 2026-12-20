<?php

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Actions\CreerEtablissement;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Http\MotDePasseConfirme;
use Database\Seeders\NiveauxEtSeriesSeeder;
use Database\Seeders\PermissionsSeeder;
use Database\Seeders\RolesModelesSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/*
 * Tous les tests tournent sur une vraie base MySQL (franckschool_test) :
 * clés composites, contraintes CHECK et colonnes générées sont vérifiées par MySQL.
 */
pest()->extend(TestCase::class)
    ->use(RefreshDatabase::class)
    ->in('Feature');

/** Catalogue des permissions, rôles modèles, niveaux et séries, comme sur une vraie installation. */
function preparerCatalogue(): void
{
    test()->seed([PermissionsSeeder::class, RolesModelesSeeder::class, NiveauxEtSeriesSeeder::class]);
}

/** Crée une école complète (avec ses rôles copiés des modèles). */
function creerEcole(array $donnees = []): Etablissement
{
    return app(CreerEtablissement::class)->executer(Etablissement::factory()->raw($donnees));
}

function ecole(): EcoleCourante
{
    return app(EcoleCourante::class);
}

/** Compte d'une école, avec le rôle de son type (administrateur, secretaire, professeur, parent). */
function membreDe(Etablissement $ecole, string $type, array $attributs = []): Utilisateur
{
    $utilisateur = Utilisateur::factory()->deLEcole($ecole)->create($attributs);
    ecole()->dans($ecole->id, fn () => app(AjouterMembre::class)->executer($utilisateur, $type));

    // Relu en entier, comme Laravel le fait pour la personne connectée.
    return $utilisateur->fresh();
}

/** Chaque appel HTTP part d'une mémoire vide, comme une vraie demande. */
function nouvelleDemande(): void
{
    app()->forgetScopedInstances();
}

/** Mot de passe retapé il y a un instant (lot 9d) : ouvre les actions graves (clés Nelsius…). */
function confirmerMotDePasse(): void
{
    // Le Referer « localhost » donne une session à la demande, comme le vrai site.
    test()->withHeader('Referer', 'http://localhost')
        ->withSession([MotDePasseConfirme::CLE => now()->getTimestamp()]);
}
