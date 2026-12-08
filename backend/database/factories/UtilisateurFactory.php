<?php

namespace Database\Factories;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Facades\Hash;

/** @extends Factory<Utilisateur> */
class UtilisateurFactory extends Factory
{
    protected $model = Utilisateur::class;

    protected static ?string $password;

    public function definition(): array
    {
        return [
            // Un compte par école (décision 066) : l'école courante, sinon une
            // nouvelle école créée pour le test.
            'etablissement_id' => fn () => app(EcoleCourante::class)->id() ?? Etablissement::factory(),
            'nom' => strtoupper(fake()->lastName()),
            'prenom' => fake()->firstName(),
            'email' => fake()->unique()->safeEmail(),
            'telephone' => '+2376'.fake()->unique()->numerify('########'),
            'password' => static::$password ??= Hash::make('motdepasse'),
            'statut' => 'actif',
        ];
    }

    /** Super Admin de la plateforme : aucune école (décision 066). */
    public function superAdmin(): static
    {
        return $this->state(fn () => ['est_super_admin' => true, 'etablissement_id' => null]);
    }

    /** Compte de cette école (sinon : l'école courante, voir Utilisateur::booted). */
    public function deLEcole(Etablissement|int $ecole): static
    {
        return $this->state(fn () => ['etablissement_id' => $ecole instanceof Etablissement ? $ecole->id : $ecole]);
    }

    public function desactive(): static
    {
        return $this->state(fn () => ['statut' => 'desactive']);
    }
}
