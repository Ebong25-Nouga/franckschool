<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\ReglesMotDePasse;
use App\Domaines\Eleves\Actions\GererTuteurs;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Domaines\Journal\Journaliser;
use App\Http\Controllers\Compte\ConnexionParentController;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\RegleTelephone;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Page « Parents et tuteurs » (étape 2a, décisions 022 à 024 et 070) :
 * la fiche de chaque parent et ses enfants inscrits dans l'école.
 * Tout passe par le droit « parents ». Lot 9c : « Donner l'accès » crée le compte
 * de l'espace parent et un code provisoire de 6 chiffres.
 */
class TuteursController extends Controller
{
    private const PAR_PAGE = 50;

    private const PAR_PAGE_MAX = 200;

    private const JOURS_CODE_PROVISOIRE = 7;

    public function lister(Request $request): JsonResponse
    {
        $filtres = $request->validate([
            'recherche' => ['sometimes', 'nullable', 'string', 'max:100'],
            'par_page' => ['sometimes', 'integer', 'min:1', 'max:'.self::PAR_PAGE_MAX],
        ]);

        $page = Tuteur::query()
            ->when($filtres['recherche'] ?? null, function ($requete, string $texte) {
                $motif = '%'.addcslashes(trim($texte), '%_\\').'%';
                $chiffres = preg_replace('/\D+/', '', $texte) ?? '';
                $requete->where(function ($ou) use ($motif, $chiffres) {
                    $ou->where('nom', 'like', $motif)->orWhere('prenom', 'like', $motif);
                    if (strlen($chiffres) >= 3) {
                        $ou->orWhere('telephone', 'like', '%'.$chiffres.'%');
                    }
                });
            })
            ->with(['eleves', 'compte'])
            ->orderBy('nom')->orderBy('prenom')
            ->paginate((int) ($filtres['par_page'] ?? self::PAR_PAGE));

        return response()->json([
            'data' => collect($page->items())->map(fn (Tuteur $t) => self::presenter($t))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
        ]);
    }

    public function afficher(Tuteur $tuteur): JsonResponse
    {
        return response()->json(['data' => self::presenter($tuteur->load(['eleves', 'compte']))]);
    }

    public function modifier(Request $request, Tuteur $tuteur, GererTuteurs $action): JsonResponse
    {
        $donnees = $request->validate([
            'nom' => ['sometimes', 'required', 'string', 'max:100'],
            'prenom' => ['sometimes', 'nullable', 'string', 'max:100'],
            'telephone' => ['sometimes', 'required', 'string', 'max:30', new RegleTelephone],
            'telephone_secondaire' => ['sometimes', 'nullable', 'string', 'max:30', new RegleTelephone],
            'email' => ['sometimes', 'nullable', 'email:rfc', 'max:150'],
            'profession' => ['sometimes', 'nullable', 'string', 'max:100'],
            'adresse' => ['sometimes', 'nullable', 'string', 'max:255'],
        ], [
            'telephone.required' => 'Le téléphone du parent est obligatoire : c\'est par lui qu\'on le reconnaît.',
        ]);

        return $this->afficher($action->modifierFiche($tuteur, $donnees));
    }

    /**
     * Lot 9c (décision 103) : la secrétaire donne l'accès à l'espace parent, ou un nouveau
     * code si le parent a oublié le sien. Un code provisoire de 6 chiffres (7 jours) est
     * rendu UNE fois, pour être remis au parent (WhatsApp ou en personne). À la première
     * connexion, le parent choisit son propre code. Ses autres sessions sont fermées.
     */
    public function donnerAcces(Request $request, Tuteur $tuteur, AjouterMembre $ajouter, Journaliser $journal): JsonResponse
    {
        /** @var Utilisateur $auteur */
        $auteur = $request->user();
        $code = ReglesMotDePasse::codeAuHasard();
        $expire = now()->addDays(self::JOURS_CODE_PROVISOIRE);

        try {
            $tuteur = DB::transaction(function () use ($tuteur, $auteur, $ajouter, $journal, $code, $expire) {
                $tuteur = Tuteur::lockForUpdate()->findOrFail($tuteur->id);
                $compte = $tuteur->utilisateur_id === null
                    ? $this->nouveauCompteParent($tuteur, $ajouter, $auteur)
                    : $this->compteParentExistant($tuteur, $ajouter, $auteur);

                $premier = $compte->mot_de_passe_change_le === null && $compte->code_provisoire_expire_le === null;
                $compte->forceFill(['password' => $code, 'code_provisoire_expire_le' => $expire, 'bloque_jusqu_au' => null])->save();
                RateLimiter::clear(ConnexionParentController::cleEchecsProvisoire($compte->id));
                $compte->fermerSessions();
                $journal->ecrire($auteur, 'modification', 'Comptes', 'utilisateur', $compte->id, $premier
                    ? "Accès à l'espace parent donné à {$compte->nomComplet()} (code provisoire de 7 jours)"
                    : "Nouveau code provisoire pour {$compte->nomComplet()} (l'ancien ne marche plus, sessions fermées)");

                return $tuteur;
            });
        } catch (QueryException $e) {
            if (str_contains($e->getMessage(), 'uq_utilisateurs_ecole_telephone_actif')) {
                throw ValidationException::withMessages(['telephone' => 'Ce numéro est déjà celui d\'un compte du personnel de l\'école. Liez d\'abord ce parent à ce compte, ou corrigez le numéro.']);
            }
            throw $e;
        }

        return response()->json(['data' => [
            'code' => $code,
            'expire_le' => $expire->toIso8601String(),
            'telephone' => $tuteur->telephone,
            'tuteur' => self::presenter($tuteur->load(['eleves', 'compte'])),
        ]]);
    }

    private function nouveauCompteParent(Tuteur $tuteur, AjouterMembre $ajouter, Utilisateur $auteur): Utilisateur
    {
        $compte = Utilisateur::create([
            'nom' => $tuteur->nom,
            'prenom' => (string) ($tuteur->prenom ?? ''),
            'telephone' => $tuteur->telephone,
            'password' => Str::random(64),
            'statut' => 'actif',
        ]);
        $ajouter->executer($compte, 'parent', $auteur);
        $tuteur->forceFill(['utilisateur_id' => $compte->id])->save();

        return $compte;
    }

    private function compteParentExistant(Tuteur $tuteur, AjouterMembre $ajouter, Utilisateur $auteur): Utilisateur
    {
        $compte = Utilisateur::lockForUpdate()->findOrFail($tuteur->utilisateur_id);
        $types = DB::table('etablissement_utilisateurs')
            ->where('utilisateur_id', $compte->id)->where('etablissement_id', $compte->etablissement_id)
            ->pluck('type_compte')->all();

        // Un enseignant qui est aussi parent garde son mot de passe : il entre avec son e-mail.
        if (array_diff($types, ['parent']) !== []) {
            throw ValidationException::withMessages(['compte' => 'Ce parent a aussi un compte du personnel de l\'école : il se connecte avec son e-mail et son mot de passe, sur la même page.']);
        }
        if ($compte->statut !== 'actif') {
            throw ValidationException::withMessages(['compte' => 'Ce compte est désactivé : il ne peut pas recevoir de code.']);
        }
        if ($types === []) {
            $ajouter->executer($compte, 'parent', $auteur);
        }

        return $compte;
    }

    /** @return array<string, mixed> */
    public static function presenter(Tuteur $tuteur): array
    {
        return [
            'id' => $tuteur->id,
            'nom' => $tuteur->nom,
            'prenom' => $tuteur->prenom,
            'telephone' => $tuteur->telephone,
            'telephone_secondaire' => $tuteur->telephone_secondaire,
            'email' => $tuteur->email,
            'profession' => $tuteur->profession,
            'adresse' => $tuteur->adresse,
            'a_un_compte' => $tuteur->utilisateur_id !== null,
            'acces' => self::acces($tuteur),
            'enfants' => $tuteur->eleves
                ->sortBy(fn (Eleve $e) => [$e->nom, $e->prenom])
                ->map(fn (Eleve $e) => [
                    'id' => $e->id,
                    'matricule' => $e->matricule,
                    'nom' => $e->nom,
                    'prenom' => $e->prenom,
                    'lien' => $e->lien->lien,
                    'est_principal' => $e->lien->est_principal,
                    'acces_espace_parent' => $e->lien->acces_espace_parent,
                ])->values()->all(),
        ];
    }

    /**
     * État de l'accès à l'espace parent : aucun, code_provisoire (pas encore utilisé),
     * code_expire, actif (le parent a choisi son code), personnel (entre avec son e-mail).
     *
     * @return array{etat: string, expire_le: ?string}
     */
    private static function acces(Tuteur $tuteur): array
    {
        $compte = $tuteur->utilisateur_id === null ? null : $tuteur->loadMissing('compte')->compte;
        if ($compte === null) {
            return ['etat' => 'aucun', 'expire_le' => null];
        }

        $expire = $compte->code_provisoire_expire_le;
        $etat = match (true) {
            $expire !== null => $expire->isPast() ? 'code_expire' : 'code_provisoire',
            $compte->mot_de_passe_change_le !== null => 'actif',
            $compte->email !== null => 'personnel',
            default => 'aucun',
        };

        return ['etat' => $etat, 'expire_le' => $expire?->toIso8601String()];
    }
}
