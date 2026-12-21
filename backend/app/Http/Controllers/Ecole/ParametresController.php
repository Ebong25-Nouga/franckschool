<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\Telephone;
use App\Socle\Ecole\EcoleCourante;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Page « Paramètres » de l'école : identité (nom, sigle, coordonnées, couleur)
 * et règles scolaires (note sur 20, seuil de réussite, préfixes, devise…).
 * Lecture : tout membre de l'école. Modification : droit parametres.gerer.
 */
class ParametresController extends Controller
{
    private const CHAMPS_ECOLE = ['nom', 'sigle', 'adresse', 'ville', 'region', 'telephone', 'email', 'couleur_principale'];

    private const CHAMPS_PARAMETRES = [
        'note_maximale', 'seuil_reussite', 'prefixe_matricule', 'prefixe_recu',
        'devise', 'autorisation_ouverture', 'bareme_appreciations',
    ];

    public function __construct(private EcoleCourante $ecole) {}

    public function afficher(): JsonResponse
    {
        return $this->reponse();
    }

    public function modifier(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'nom' => ['sometimes', 'required', 'string', 'max:150'],
            'sigle' => ['sometimes', 'nullable', 'string', 'max:30'],
            'adresse' => ['sometimes', 'nullable', 'string', 'max:255'],
            'ville' => ['sometimes', 'nullable', 'string', 'max:100'],
            'region' => ['sometimes', 'nullable', 'string', 'max:100'],
            'telephone' => ['sometimes', 'nullable', 'string', 'max:30', $this->telephoneValide()],
            'email' => ['sometimes', 'nullable', 'email', 'max:150'],
            'couleur_principale' => ['sometimes', 'required', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'note_maximale' => ['sometimes', 'required', 'numeric', 'min:1', 'max:100'],
            'seuil_reussite' => ['sometimes', 'required', 'numeric', 'min:0'],
            'prefixe_matricule' => ['sometimes', 'nullable', 'string', 'max:10', 'regex:/^[A-Za-z0-9-]+$/'],
            'prefixe_recu' => ['sometimes', 'nullable', 'string', 'max:10', 'regex:/^[A-Za-z0-9-]+$/'],
            'devise' => ['sometimes', 'nullable', 'string', 'max:150'],
            'autorisation_ouverture' => ['sometimes', 'nullable', 'string', 'max:150'],
            'bareme_appreciations' => ['sometimes', 'nullable', 'array', 'max:10'],
            'bareme_appreciations.*.min' => ['required', 'numeric', 'min:0'],
            'bareme_appreciations.*.libelle' => ['required', 'string', 'max:30'],
        ], [
            'couleur_principale.regex' => 'La couleur doit être au format #1E3A8A.',
            'prefixe_matricule.regex' => 'Le préfixe ne contient que des lettres, des chiffres et des tirets.',
            'prefixe_recu.regex' => 'Le préfixe ne contient que des lettres, des chiffres et des tirets.',
        ]);

        $parametres = ParametresEtablissement::firstOrFail();
        $this->verifierLesNotes($parametres, $donnees);

        DB::transaction(function () use ($donnees, $parametres) {
            Etablissement::whereKey($this->ecole->id())->firstOrFail()
                ->update(array_intersect_key($donnees, array_flip(self::CHAMPS_ECOLE)));
            $parametres->update(array_intersect_key($donnees, array_flip(self::CHAMPS_PARAMETRES)));
        });

        return $this->reponse();
    }

    /** Le seuil de réussite ne dépasse pas la note maximale (ex. 10 sur 20). */
    private function verifierLesNotes(ParametresEtablissement $parametres, array $donnees): void
    {
        $maximale = (float) ($donnees['note_maximale'] ?? $parametres->note_maximale);
        $seuil = (float) ($donnees['seuil_reussite'] ?? $parametres->seuil_reussite);

        if ($seuil > $maximale) {
            throw ValidationException::withMessages([
                'seuil_reussite' => __('Le seuil de réussite (:seuil) ne peut pas dépasser la note maximale (:maximale).', ['seuil' => $seuil, 'maximale' => $maximale]),
            ]);
        }
    }

    private function telephoneValide(): Closure
    {
        return function (string $attribut, mixed $valeur, Closure $echec) {
            if (! Telephone::estValide((string) $valeur)) {
                $echec('Numéro de téléphone invalide : 9 chiffres commençant par 6 ou 2 (ex. 6 77 12 34 56).');
            }
        };
    }

    private function reponse(): JsonResponse
    {
        $ecole = Etablissement::whereKey($this->ecole->id())->firstOrFail();
        $parametres = ParametresEtablissement::firstOrFail();

        return response()->json(['data' => [
            'ecole' => $ecole->only(['nom', 'sigle', 'slug', 'type', 'sous_systeme', ...self::CHAMPS_ECOLE]),
            'parametres' => $parametres->only([...self::CHAMPS_PARAMETRES, 'options']),
        ]]);
    }
}
