<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Journaliser;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\Telephone;
use App\Socle\Ecole\EcoleCourante;
use Closure;
use Database\Seeders\PermissionsSeeder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Lot 9e-4 : l'administrateur gère ses secrétaires (droit « secretaires.gerer »).
 * Les droits cochés sont pris uniquement dans la liste « secrétaire » : un droit
 * réservé à l'administrateur (valider les notes, publier…) n'est jamais donné.
 */
class SecretairesController extends Controller
{
    // Résolus à chaque appel : le contrôleur est gardé d'une requête à l'autre, l'école courante non.

    public function lister(): JsonResponse
    {
        $ids = DB::table('etablissement_utilisateurs')->where('etablissement_id', app(EcoleCourante::class)->id())
            ->where('type_compte', 'secretaire')->pluck('utilisateur_id');
        $droits = $this->droitsDe($ids->all());

        return response()->json(['data' => Utilisateur::whereIn('id', $ids)->orderBy('nom')->orderBy('prenom')->get()
            ->map(fn (Utilisateur $u) => $this->presenter($u, $droits[$u->id] ?? []))->values()->all()]);
    }

    public function creer(Request $request, AjouterMembre $membre): JsonResponse
    {
        $donnees = $request->validate([
            ...$this->reglesFiche(null),
            'droits' => ['present', 'array'],
            'droits.*' => ['string', Rule::in(self::codes())],
        ], $this->messages());

        $compte = DB::transaction(function () use ($donnees, $membre, $request) {
            $compte = Utilisateur::create([
                ...$this->fiche($donnees),
                // Aucun mot de passe connu : la secrétaire choisit le sien par le lien d'accès.
                'password' => Str::password(48),
                'statut' => 'actif',
            ]);
            $membre->executer($compte, 'secretaire', $request->user());
            $this->ecrireDroits($compte, $donnees['droits'], $request->user());
            app(Journaliser::class)->ecrire($request->user(), 'creation', 'Secrétaires', 'utilisateur', $compte->id,
                "Secrétaire {$compte->nomComplet()} créée avec ".count($donnees['droits']).' droit(s)');

            return $compte;
        });

        return response()->json(['data' => $this->presenter($compte, $this->droitsDe([$compte->id])[$compte->id] ?? [])], 201);
    }

    public function modifier(Request $request, Utilisateur $secretaire): JsonResponse
    {
        $this->verifier($secretaire);
        $donnees = $request->validate($this->reglesFiche($secretaire), $this->messages());
        $secretaire->update($this->fiche($donnees));
        app(Journaliser::class)->ecrire($request->user(), 'modification', 'Secrétaires', 'utilisateur', $secretaire->id,
            "Informations de {$secretaire->nomComplet()} modifiées");

        return $this->une($secretaire);
    }

    public function droits(Request $request, Utilisateur $secretaire): JsonResponse
    {
        $this->verifier($secretaire);
        $donnees = $request->validate([
            'droits' => ['present', 'array'],
            'droits.*' => ['string', Rule::in(self::codes())],
        ], $this->messages());

        DB::transaction(function () use ($secretaire, $donnees, $request) {
            $avant = $this->droitsDe([$secretaire->id])[$secretaire->id] ?? [];
            $apres = array_values(array_unique($donnees['droits']));
            $this->ecrireDroits($secretaire, $apres, $request->user());
            $ajoutes = array_values(array_diff($apres, $avant));
            $retires = array_values(array_diff($avant, $apres));
            if ($ajoutes !== [] || $retires !== []) {
                app(Journaliser::class)->ecrire($request->user(), 'modification', 'Secrétaires', 'utilisateur', $secretaire->id,
                    "Droits de {$secretaire->nomComplet()} changés", ['avant' => ['retires' => $retires], 'apres' => ['ajoutes' => $ajoutes]]);
            }
        });

        return $this->une($secretaire);
    }

    /** Désactiver (motif obligatoire) ferme aussi ses sessions ; réactiver rend l'accès. */
    public function desactiver(Request $request, Utilisateur $secretaire): JsonResponse
    {
        $this->verifier($secretaire);
        $motif = $request->validate(['motif' => ['required', 'string', 'min:3', 'max:250']], $this->messages())['motif'];

        return $this->changerStatut($request, $secretaire, 'actif', 'desactive', "désactivée (motif : {$motif})");
    }

    public function reactiver(Request $request, Utilisateur $secretaire): JsonResponse
    {
        $this->verifier($secretaire);

        return $this->changerStatut($request, $secretaire, 'desactive', 'actif', 'réactivée');
    }

    /** Lien (72 h) par e-mail pour que la secrétaire choisisse son mot de passe (comme pour un enseignant). */
    public function donnerAcces(Request $request, Utilisateur $secretaire): JsonResponse
    {
        $this->verifier($secretaire);
        $jeton = DB::transaction(function () use ($secretaire, $request) {
            $compte = Utilisateur::lockForUpdate()->findOrFail($secretaire->id);
            if ($compte->email === null) {
                throw ValidationException::withMessages(['email' => __('Ajoutez d\'abord l\'e-mail de la secrétaire : le lien part par e-mail.')]);
            }
            if ($compte->statut !== 'actif') {
                throw ValidationException::withMessages(['compte' => __('Ce compte est désactivé : réactivez-le d\'abord.')]);
            }
            if ($compte->mot_de_passe_change_le !== null) {
                throw ValidationException::withMessages(['compte' => __('Elle a déjà choisi son mot de passe. Si elle l\'a oublié, elle clique « Mot de passe oublié » sur la page de l\'école.')]);
            }
            $jeton = LienActivation::donner($compte, $request->user());
            app(Journaliser::class)->ecrire($request->user(), 'modification', 'Comptes', 'utilisateur', $compte->id,
                "Accès donné à {$compte->nomComplet()} : lien pour choisir son mot de passe (72 h)");

            return $jeton;
        });

        return response()->json(['data' => [
            'lien_activation' => LienActivation::adresse($jeton),
            'email_parti' => LienActivation::envoyerParEmail($jeton),
            'expire_le' => now()->addHours(LienActivation::DUREE_HEURES)->toIso8601String(),
        ]]);
    }

    /** @return list<string> */
    private static function codes(): array
    {
        return array_keys(array_merge(...array_values(PermissionsSeeder::SECRETAIRE)));
    }

    private function changerStatut(Request $request, Utilisateur $secretaire, string $avant, string $apres, string $quoi): JsonResponse
    {
        DB::transaction(function () use ($secretaire, $avant, $apres, $quoi, $request) {
            $compte = Utilisateur::lockForUpdate()->findOrFail($secretaire->id);
            if ($compte->statut !== $avant) {
                throw ValidationException::withMessages(['compte' => $apres === 'desactive' ? __('Ce compte est déjà désactivé.') : __('Ce compte n\'est pas désactivé.')]);
            }
            $compte->forceFill(['statut' => $apres])->save();
            if ($apres === 'desactive') {
                $compte->fermerSessions();
            }
            app(Journaliser::class)->ecrire($request->user(), 'modification', 'Secrétaires', 'utilisateur', $compte->id,
                "Secrétaire {$compte->nomComplet()} {$quoi}", ['avant' => ['statut' => $avant], 'apres' => ['statut' => $apres]]);
        });

        return $this->une($secretaire->refresh());
    }

    /** Seules les secrétaires de l'école courante sont visibles : sinon 404. */
    private function verifier(Utilisateur $secretaire): void
    {
        $estSecretaire = DB::table('etablissement_utilisateurs')->where('etablissement_id', app(EcoleCourante::class)->id())
            ->where('utilisateur_id', $secretaire->id)->where('type_compte', 'secretaire')->exists();
        abort_unless($estSecretaire, 404);
    }

    /** @param  list<string>  $codes */
    private function ecrireDroits(Utilisateur $compte, array $codes, ?Utilisateur $auteur): void
    {
        $ids = DB::table('permissions')->whereIn('code', $codes)->where('portee', 'etablissement')->pluck('id');
        $base = DB::table('utilisateur_permissions')->where('etablissement_id', app(EcoleCourante::class)->id())->where('utilisateur_id', $compte->id);
        (clone $base)->whereNotIn('permission_id', $ids)->delete();
        $deja = (clone $base)->pluck('permission_id');
        $maintenant = now();
        DB::table('utilisateur_permissions')->insert($ids->diff($deja)->map(fn (int $id) => [
            'etablissement_id' => app(EcoleCourante::class)->id(), 'utilisateur_id' => $compte->id, 'permission_id' => $id,
            'attribue_par' => $auteur?->id, 'created_at' => $maintenant, 'updated_at' => $maintenant,
        ])->values()->all());
    }

    /**
     * @param  list<int>  $ids
     * @return array<int, list<string>>
     */
    private function droitsDe(array $ids): array
    {
        return DB::table('utilisateur_permissions as up')->join('permissions as p', 'p.id', '=', 'up.permission_id')
            ->where('up.etablissement_id', app(EcoleCourante::class)->id())->whereIn('up.utilisateur_id', $ids)
            ->whereIn('p.code', self::codes())->orderBy('p.code')->get(['up.utilisateur_id', 'p.code'])
            ->groupBy('utilisateur_id')->map(fn ($l) => $l->pluck('code')->all())->all();
    }

    private function une(Utilisateur $u): JsonResponse
    {
        return response()->json(['data' => $this->presenter($u, $this->droitsDe([$u->id])[$u->id] ?? [])]);
    }

    /** @param  list<string>  $droits */
    private function presenter(Utilisateur $u, array $droits): array
    {
        return [
            'id' => $u->id, 'nom' => $u->nom, 'prenom' => $u->prenom, 'email' => $u->email, 'telephone' => $u->telephone,
            'actif' => $u->statut === 'actif', 'mot_de_passe_choisi' => $u->mot_de_passe_change_le !== null || $u->derniere_connexion_at !== null,
            'cree_le' => $u->created_at?->toIso8601String(), 'derniere_connexion' => $u->derniere_connexion_at?->toIso8601String(),
            'droits' => $droits,
        ];
    }

    /** @return array<string, mixed> */
    private function reglesFiche(?Utilisateur $actuel): array
    {
        $requis = $actuel === null ? 'required' : 'sometimes';

        return [
            'nom' => [$requis, 'string', 'max:100'],
            'prenom' => [$requis, 'string', 'max:100'],
            // L'e-mail sert au lien d'accès : obligatoire, unique dans l'école.
            'email' => [$requis, 'email:rfc', 'max:150', Rule::unique('utilisateurs', 'email')
                ->where('etablissement_id', app(EcoleCourante::class)->id())->whereNull('deleted_at')->ignore($actuel?->id)],
            'telephone' => ['sometimes', 'nullable', 'string', 'max:30', $this->telephoneValide($actuel)],
        ];
    }

    /** @param  array<string, mixed>  $donnees */
    private function fiche(array $donnees): array
    {
        $fiche = array_intersect_key($donnees, array_flip(['nom', 'prenom', 'email', 'telephone']));
        if (array_key_exists('telephone', $fiche)) {
            $fiche['telephone'] = Telephone::normaliser($fiche['telephone']);
        }
        if (isset($fiche['email'])) {
            $fiche['email'] = Str::lower(trim($fiche['email']));
        }

        return $fiche;
    }

    /** Numéro valide et libre dans l'école (sinon l'index unique de la base répondrait par une erreur 500). */
    private function telephoneValide(?Utilisateur $actuel): Closure
    {
        return function (string $attribut, mixed $valeur, Closure $echec) use ($actuel) {
            if ($valeur === null) {
                return;
            }
            if (! Telephone::estValide((string) $valeur)) {
                $echec('Numéro invalide : 9 chiffres commençant par 6 ou 2 (ex. 6 77 12 34 56).');

                return;
            }
            $pris = Utilisateur::where('etablissement_id', app(EcoleCourante::class)->id())->where('telephone', Telephone::normaliser((string) $valeur))
                ->when($actuel !== null, fn ($q) => $q->whereKeyNot($actuel->id))->exists();
            if ($pris) {
                $echec('Ce numéro est déjà utilisé par un autre compte de l\'école.');
            }
        };
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        return [
            'nom.required' => 'Le nom est obligatoire.',
            'prenom.required' => 'Le prénom est obligatoire.',
            'email.required' => 'L\'e-mail est obligatoire : le lien d\'accès part par e-mail.',
            'email.email' => 'Cet e-mail n\'est pas valide.',
            'email.unique' => 'Cet e-mail est déjà utilisé par un autre compte de l\'école.',
            'droits.*.in' => 'Ce droit ne peut pas être donné à une secrétaire.',
            'motif.required' => 'Indiquez le motif.',
            'motif.min' => 'Le motif est trop court.',
        ];
    }
}
