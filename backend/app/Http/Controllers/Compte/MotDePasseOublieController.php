<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\Notifications\MessageCompte;
use App\Domaines\Acces\ReglesMotDePasse;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Etablissement\NomCourt;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * « Mot de passe oublié » du personnel d'une école (lot 9d, décision 104).
 *
 *  1. La personne tape le lien de son école et son e-mail. La réponse est toujours
 *     la même (on ne révèle pas si le compte existe).
 *  2. Si le compte existe, un lien de 60 minutes, une seule fois, part par e-mail.
 *  3. Le nouveau mot de passe ferme les sessions ouvertes sur tous les appareils.
 *
 * Les parents n'ont pas d'e-mail : ils demandent un nouveau code au secrétariat.
 * Le Super Admin a ses codes de secours et la commande du serveur.
 */
class MotDePasseOublieController extends Controller
{
    private const DUREE_MINUTES = 60;

    /** Demandes pour un même e-mail : 3 par heure (la boîte de la personne n'est pas inondée). */
    private const DEMANDES_PAR_HEURE = 3;

    private const LIEN_INVALIDE = 'Ce lien n\'est plus valable (déjà utilisé, remplacé ou plus de 60 minutes). Refaites la demande « Mot de passe oublié ».';

    private const REPONSE = 'Si cet e-mail est celui d\'un compte de l\'école, un lien vient de partir. Il est valable 60 minutes. Regardez aussi dans les courriers indésirables.';

    public function __construct(private DroitsEffectifs $droits) {}

    public function demander(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'ecole' => ['required', 'string', 'max:60', 'regex:/^'.NomCourt::MOTIF_ROUTE.'$/'],
            'email' => ['required', 'string', 'email', 'max:190'],
        ]);

        $email = Str::lower($donnees['email']);
        $cle = 'mot-de-passe-oublie:'.$donnees['ecole'].'|'.$email;
        if (RateLimiter::tooManyAttempts($cle, self::DEMANDES_PAR_HEURE)) {
            return response()->json(['message' => self::REPONSE]);
        }
        RateLimiter::hit($cle, 3600);

        $etablissement = Etablissement::where('slug', $donnees['ecole'])->first(['id', 'nom', 'statut']);
        $compte = $etablissement === null ? null
            : Utilisateur::where('etablissement_id', $etablissement->id)->where('email', $email)->first();

        if ($compte !== null && $this->estDuPersonnel($compte)) {
            $jeton = Str::random(48);
            DB::transaction(function () use ($compte, $jeton, $request) {
                DB::table('reinitialisations_mot_de_passe')->where('utilisateur_id', $compte->id)
                    ->whereNull('utilise_le')->whereNull('annule_le')->update(['annule_le' => now()]);
                DB::table('reinitialisations_mot_de_passe')->insert([
                    'utilisateur_id' => $compte->id,
                    'jeton' => hash('sha256', $jeton),
                    'ip' => (string) $request->ip(),
                    'expire_le' => now()->addMinutes(self::DUREE_MINUTES),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });

            try {
                $lien = rtrim((string) config('app.frontend_url'), '/').'/reinitialiser/'.$jeton;
                $compte->notify(MessageCompte::reinitialisation($lien, $etablissement->nom));
            } catch (Throwable $e) {
                report($e);
            }
        }

        return response()->json(['message' => self::REPONSE]);
    }

    public function voir(string $jeton): JsonResponse
    {
        $demande = $this->demande($jeton) ?? throw new HttpException(410, self::LIEN_INVALIDE);
        $compte = Utilisateur::findOrFail($demande->utilisateur_id);
        $ecole = Etablissement::whereKey($compte->etablissement_id)->first(['nom', 'slug']);

        return response()->json(['data' => [
            'prenom' => $compte->prenom,
            'ecole' => $ecole?->nom,
            'lien_ecole' => $ecole?->slug,
        ]]);
    }

    public function reinitialiser(Request $request, string $jeton): JsonResponse
    {
        $donnees = $request->validate([
            'mot_de_passe' => ['required', 'string', 'max:200', 'confirmed', ...ReglesMotDePasse::personnel()],
        ], ReglesMotDePasse::MESSAGES);

        $lienEcole = DB::transaction(function () use ($jeton, $donnees) {
            // Verrou : deux clics au même moment n'utilisent pas deux fois le même lien.
            $demande = $this->demande($jeton, true) ?? throw new HttpException(410, self::LIEN_INVALIDE);
            $compte = Utilisateur::lockForUpdate()->findOrFail($demande->utilisateur_id);
            if (! $this->estDuPersonnel($compte)) {
                throw new HttpException(410, self::LIEN_INVALIDE);
            }

            DB::table('reinitialisations_mot_de_passe')->where('id', $demande->id)->update(['utilise_le' => now(), 'updated_at' => now()]);
            $compte->forceFill(['password' => $donnees['mot_de_passe'], 'mot_de_passe_change_le' => now()])->save();
            $compte->fermerSessions();

            return [Etablissement::whereKey($compte->etablissement_id)->value('slug'), (string) $compte->email];
        });
        [$lienEcole, $email] = $lienEcole;

        // La personne a prouvé qu'elle lit sa boîte e-mail : les compteurs d'essais ratés repartent à zéro.
        foreach (ConnexionController::clesDuCompte((string) $lienEcole, $email, (string) $request->ip()) as $cle) {
            RateLimiter::clear($cle);
        }

        return response()->json(['data' => ['lien_ecole' => $lienEcole], 'message' => __('Mot de passe changé. Vous pouvez vous connecter.')]);
    }

    /** La demande encore ouverte pour ce lien, ou null. */
    private function demande(string $jeton, bool $verrou = false): ?object
    {
        return DB::table('reinitialisations_mot_de_passe')
            ->where('jeton', hash('sha256', $jeton))
            ->whereNull('utilise_le')->whereNull('annule_le')
            ->where('expire_le', '>', now())
            ->when($verrou, fn ($requete) => $requete->lockForUpdate())
            ->first();
    }

    /** Compte actif de l'école, avec au moins un rôle du personnel (pas seulement parent). */
    private function estDuPersonnel(Utilisateur $compte): bool
    {
        if ($compte->etablissement_id === null || $compte->statut !== 'actif') {
            return false;
        }

        return array_diff($this->droits->typesDeComptes($compte, $compte->etablissement_id), ['parent']) !== [];
    }
}
