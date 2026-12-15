<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Journal\Journaliser;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rules\Password;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Page « Choisir mon mot de passe » (lot 7b-2) : l'administrateur d'une
 * nouvelle école ouvre le lien reçu par WhatsApp, choisit son mot de passe,
 * et son compte devient actif. Le lien marche une seule fois, 72 h au plus.
 * Personne d'autre (pas même le Super Admin) ne voit ce mot de passe.
 */
class ActivationController extends Controller
{
    private const LIEN_INVALIDE = 'Ce lien n\'est plus valable (déjà utilisé, remplacé ou plus de 72 heures). Demandez un nouveau lien à l\'équipe FRANCK SCHOOL.';

    public function __construct(private EcoleCourante $ecole, private Journaliser $journal) {}

    public function voir(string $jeton): JsonResponse
    {
        $lien = LienActivation::valable($jeton) ?? throw new HttpException(410, self::LIEN_INVALIDE);
        $lien->load(['utilisateur:id,prenom,nom,email', 'etablissement:id,nom,slug']);

        return response()->json(['data' => [
            'prenom' => $lien->utilisateur->prenom,
            'email' => $lien->utilisateur->email,
            'ecole' => $lien->etablissement->nom,
            'lien_ecole' => $lien->etablissement->slug,
            'expire_le' => $lien->expire_le->toIso8601String(),
        ]]);
    }

    public function activer(Request $request, string $jeton): JsonResponse
    {
        $donnees = $request->validate([
            'mot_de_passe' => ['required', 'string', 'max:200', 'confirmed', Password::min(8)->letters()->numbers()],
        ], [
            'mot_de_passe.confirmed' => 'Les deux mots de passe ne sont pas identiques.',
            'mot_de_passe.min' => 'Le mot de passe doit avoir au moins 8 caractères.',
            'mot_de_passe.letters' => 'Le mot de passe doit contenir au moins une lettre.',
            'mot_de_passe.numbers' => 'Le mot de passe doit contenir au moins un chiffre.',
        ]);

        $slug = DB::transaction(function () use ($jeton, $donnees) {
            // Verrou : deux clics au même moment n'utilisent pas deux fois le même lien.
            $lien = LienActivation::where('jeton_hash', LienActivation::empreinte($jeton))->lockForUpdate()->first();
            if ($lien === null || $lien->utilise_le !== null || $lien->annule_le !== null || $lien->expire_le->isPast()) {
                throw new HttpException(410, self::LIEN_INVALIDE);
            }

            $compte = $lien->utilisateur()->lockForUpdate()->firstOrFail();
            if ($compte->statut !== 'en_attente') {
                throw new HttpException(410, self::LIEN_INVALIDE);
            }

            $lien->update(['utilise_le' => now()]);
            $compte->forceFill([
                'password' => $donnees['mot_de_passe'],
                'statut' => 'actif',
                'mot_de_passe_change_le' => now(),
            ])->save();

            $this->ecole->dans($lien->etablissement_id, fn () => $this->journal->ecrire($compte, 'modification', 'Comptes', 'utilisateur', $compte->id,
                "Compte de {$compte->nomComplet()} activé : mot de passe choisi par la personne elle-même"));

            return $lien->etablissement()->value('slug');
        });

        return response()->json(['data' => ['lien_ecole' => $slug], 'message' => 'Votre compte est prêt. Vous pouvez vous connecter.']);
    }
}
