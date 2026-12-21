<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Acces\ReglesMotDePasse;
use App\Domaines\Journal\Journaliser;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Page « Choisir mon mot de passe » (lot 7b-2) : l'administrateur d'une
 * nouvelle école (ou un enseignant, lot 9b) ouvre le lien reçu par e-mail, choisit son mot de passe,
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
            'mot_de_passe' => ['required', 'string', 'max:200', 'confirmed', ...ReglesMotDePasse::personnel()],
        ], ReglesMotDePasse::MESSAGES);

        $slug = DB::transaction(function () use ($jeton, $donnees) {
            // Verrou : deux clics au même moment n'utilisent pas deux fois le même lien.
            $lien = LienActivation::where('jeton_hash', LienActivation::empreinte($jeton))->lockForUpdate()->first();
            if ($lien === null || $lien->utilise_le !== null || $lien->annule_le !== null || $lien->expire_le->isPast()) {
                throw new HttpException(410, self::LIEN_INVALIDE);
            }

            $compte = $lien->utilisateur()->lockForUpdate()->firstOrFail();
            // « actif » : un enseignant créé par l'école, qui n'a encore aucun mot de passe connu (lot 9b).
            if (! ($compte->statut === 'en_attente' || ($compte->statut === 'actif' && $compte->mot_de_passe_change_le === null))) {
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

        return response()->json(['data' => ['lien_ecole' => $slug], 'message' => __('Votre compte est prêt. Vous pouvez vous connecter.')]);
    }
}
