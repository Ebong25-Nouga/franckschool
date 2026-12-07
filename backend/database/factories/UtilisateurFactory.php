<?php

namespace Database\Factories;

use App\Domaines\Acces\Modeles\Utilisateur;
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
            'nom' => strtoupper(fake()->lastName()),
            'prenom' => fake()->firstName(),
            'email' => fake()->unique()->safeEmail(),
            'telephone' => '+2376'.fake()->unique()->numerify('########'),
            'password' => static::$password ??= Hash::make('motdepasse'),
            'statut' => 'actif',
        ];
    }

    public function desactive(): static
    {
        return $this->state(fn () => ['statut' => 'desactive']);
    }
}
