<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Etablissement\NomCourt;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Plateforme\Actions\OuvrirEcole;
use App\Domaines\Plateforme\ArchiveEcole;
use App\Domaines\Plateforme\Echeances;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\HistoriqueAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Plateforme\Tarifs;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\RegleTelephone;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Écoles et administrateurs vus par le Super Admin (lot 7b, décision 091).
 *
 *  - ouvrir une école : essai gratuit + administrateur « en attente » + lien
 *    d'activation (72 h) renvoyé une fois, à envoyer par WhatsApp ;
 *  - inviter un autre administrateur, renvoyer le lien, annuler l'invitation ;
 *  - suspendre ou réactiver une école, toujours avec un motif : pendant la
 *    suspension, plus personne de l'école ne se connecte (parents compris).
 *
 * Rien ne se supprime ; tout est noté au journal et dans l'historique.
 */
class EtablissementsController extends Controller
{
    private const MOTIF = ['required', 'string', 'min:5', 'max:255'];

    public const TYPES = ['maternelle', 'primaire', 'secondaire_general', 'secondaire_technique', 'complexe'];

    public const SOUS_SYSTEMES = ['francophone', 'anglophone', 'bilingue'];

    public function __construct(private Journaliser $journal, private EcoleCourante $ecole) {}

    public function lister(): JsonResponse
    {
        $ecoles = Etablissement::orderByDesc('id')->get();

        return response()->json(['data' => $this->presenter($ecoles)]);
    }

    public function voir(Etablissement $etablissement): JsonResponse
    {
        $fiche = $this->presenter(collect([$etablissement]))[0];
        $fiche['historique'] = HistoriqueAbonnement::where('historique_abonnements.etablissement_id', $etablissement->id)
            ->leftJoin('utilisateurs as u', 'u.id', '=', 'historique_abonnements.effectue_par')
            ->orderByDesc('historique_abonnements.id')
            ->get(['historique_abonnements.ancien_statut', 'historique_abonnements.nouveau_statut', 'historique_abonnements.motif',
                'historique_abonnements.created_at', DB::raw("TRIM(CONCAT(COALESCE(u.prenom, ''), ' ', COALESCE(u.nom, ''))) as par")]);

        return response()->json(['data' => $fiche]);
    }

    public function creer(Request $request, OuvrirEcole $ouvrir): JsonResponse
    {
        $donnees = $request->validate([
            'nom' => ['required', 'string', 'min:3', 'max:150', Rule::unique('etablissements', 'nom')],
            'type' => ['required', Rule::in(self::TYPES)],
            'sous_systeme' => ['required', Rule::in(self::SOUS_SYSTEMES)],
            'ville' => ['required', 'string', 'max:100'],
            'region' => ['required', 'string', 'max:50'],
            'adresse' => ['nullable', 'string', 'max:255'],
            'telephone' => ['required', 'string', 'max:30', new RegleTelephone],
            'email' => ['required', 'email', 'max:150'],
            'plan_id' => ['required', 'integer', Rule::exists('plans_abonnements', 'id')->where('actif', true)],
            ...$this->reglesAdmin(),
        ], $this->messages());

        $resultat = $ouvrir->executer(
            collect($donnees)->only(['nom', 'type', 'sous_systeme', 'ville', 'region', 'adresse', 'telephone', 'email'])->all(),
            PlanAbonnement::findOrFail($donnees['plan_id']),
            $this->admin($donnees),
            $this->utilisateur($request),
        );

        $fiche = $this->presenter(collect([$resultat['etablissement']->refresh()]))[0];

        return response()->json(['data' => $fiche + [
            'lien_activation' => $this->lien($resultat['jeton']),
            'email_parti' => LienActivation::envoyerParEmail($resultat['jeton']),
            'administrateur' => $this->presenterAdmin($resultat['administrateur']->refresh()),
        ]], 201);
    }

    public function modifier(Request $request, Etablissement $etablissement): JsonResponse
    {
        $donnees = $request->validate([
            'nom' => ['required', 'string', 'min:3', 'max:150', Rule::unique('etablissements', 'nom')->ignore($etablissement->id)],
            'ville' => ['required', 'string', 'max:100'],
            'region' => ['required', 'string', 'max:50'],
            'adresse' => ['nullable', 'string', 'max:255'],
            'telephone' => ['required', 'string', 'max:30', new RegleTelephone],
            'email' => ['required', 'email', 'max:150'],
            'motif' => self::MOTIF,
        ], $this->messages());

        $auteur = $this->utilisateur($request);
        // Tout ou rien : la modification n'est gardée que si le journal l'a notée.
        DB::transaction(function () use ($etablissement, $donnees, $auteur) {
            $avant = $etablissement->only(['nom', 'ville', 'region', 'adresse', 'telephone', 'email']);
            $etablissement->update(collect($donnees)->except('motif')->all());
            $apres = $etablissement->only(array_keys($avant));

            $changes = collect($apres)->filter(fn ($v, $cle) => $avant[$cle] !== $v);
            if ($changes->isNotEmpty()) {
                $this->journal->ecrire($auteur, 'modification', 'Établissements', 'etablissement', $etablissement->id,
                    "École {$etablissement->nom} modifiée (motif : {$donnees['motif']}) : ".$changes->map(fn ($v, $cle) => "{$cle} : ".($avant[$cle] ?? 'vide')." → {$v}")->implode(' ; '),
                    ['avant' => $avant, 'apres' => $apres, 'motif' => $donnees['motif']]);
            }
        });

        return response()->json(['data' => $this->presenter(collect([$etablissement]))[0]]);
    }

    /** Toute l'école est bloquée (parents compris) ; rien n'est supprimé. */
    public function suspendre(Request $request, Etablissement $etablissement): JsonResponse
    {
        return $this->changerStatut($request, $etablissement, 'actif', 'suspendu');
    }

    public function reactiver(Request $request, Etablissement $etablissement): JsonResponse
    {
        return $this->changerStatut($request, $etablissement, 'suspendu', 'actif');
    }

    private function changerStatut(Request $request, Etablissement $etablissement, string $depuis, string $vers): JsonResponse
    {
        $donnees = $request->validate(['motif' => self::MOTIF], $this->messages());
        $auteur = $this->utilisateur($request);

        DB::transaction(function () use ($etablissement, $depuis, $vers, $donnees, $auteur) {
            $ecole = Etablissement::lockForUpdate()->findOrFail($etablissement->id);
            if ($ecole->statut !== $depuis) {
                throw ValidationException::withMessages(['motif' => $vers === 'suspendu'
                    ? __('Cette école n\'est pas active : elle ne peut pas être suspendue.')
                    : __('Cette école n\'est pas suspendue.')]);
            }

            // Réactiver une école dont l'abonnement est fini la laisse bloquée (« expire ») jusqu'au paiement (décision 094).
            $courant = $this->abonnementCourant($ecole->id);
            if ($vers === 'actif' && $courant?->statut === 'expire') {
                $vers = 'expire';
            }
            $ecole->update(['statut' => $vers]);
            HistoriqueAbonnement::create([
                'etablissement_id' => $ecole->id,
                'abonnement_id' => $courant?->id,
                'ancien_statut' => $depuis === 'actif' ? 'active' : 'suspendue',
                'nouveau_statut' => match ($vers) {
                    'actif' => 'active', 'expire' => 'expire', default => 'suspendue'
                },
                'motif' => $donnees['motif'],
                'effectue_par' => $auteur->id,
            ]);
            $this->journal->ecrire($auteur, 'modification', 'Établissements', 'etablissement', $ecole->id,
                'École '.$ecole->nom.match ($vers) {
                    'suspendu' => ' suspendue', 'expire' => ' réactivée (abonnement fini : reste bloquée jusqu\'au paiement)', default => ' réactivée'
                }." (motif : {$donnees['motif']})",
                ['avant' => ['statut' => $depuis], 'apres' => ['statut' => $vers], 'motif' => $donnees['motif']]);
        });

        return response()->json(['data' => $this->presenter(collect([$etablissement->refresh()]))[0]]);
    }

    /**
     * Archive .zip de l'école (Excel + copie complète), surtout quand elle arrête (décision 094).
     * Données de toute une école : chaque téléchargement est noté dans le journal.
     */
    public function archive(Request $request, Etablissement $etablissement, ArchiveEcole $archive): BinaryFileResponse
    {
        $chemin = $archive->creer($etablissement);
        $this->journal->ecrire($this->utilisateur($request), 'creation', 'Établissements', 'etablissement', $etablissement->id,
            'Archive téléchargée : '.$etablissement->nom);

        return response()->download($chemin, 'archive-'.$etablissement->slug.'-'.now('Africa/Douala')->format('Y-m-d').'.zip', [
            'Content-Type' => 'application/zip',
        ])->deleteFileAfterSend();
    }

    /* ---------------- Administrateurs ---------------- */

    public function administrateurs(): JsonResponse
    {
        $comptes = $this->requeteAdmins()->orderByDesc('utilisateurs.id')->get();

        return response()->json(['data' => $this->presenterAdmins($comptes)]);
    }

    /** Un autre administrateur pour une école existante : même chemin (en attente + lien). */
    public function inviter(Request $request, Etablissement $etablissement, AjouterMembre $ajouter): JsonResponse
    {
        $donnees = $request->validate($this->reglesAdmin($etablissement->id), $this->messages());
        $auteur = $this->utilisateur($request);

        [$compte, $jeton] = DB::transaction(fn () => $this->ecole->dans($etablissement->id, function () use ($donnees, $auteur, $ajouter, $etablissement) {
            $compte = OuvrirEcole::nouveauCompteEnAttente($this->admin($donnees));
            $ajouter->executer($compte, 'administrateur', $auteur);
            $jeton = LienActivation::donner($compte, $auteur);

            $this->journal->ecrire($auteur, 'creation', 'Établissements', 'utilisateur', $compte->id,
                "Administrateur {$compte->nomComplet()} invité pour {$etablissement->nom} (lien d'activation de 72 h)");

            return [$compte, $jeton];
        }));

        return response()->json(['data' => $this->presenterAdmin($compte->refresh()) + [
            'lien_activation' => $this->lien($jeton),
            'email_parti' => LienActivation::envoyerParEmail($jeton),
        ]], 201);
    }

    /** Nouveau lien (72 h) : l'ancien ne marche plus. Seulement pour un compte pas encore activé. */
    public function renvoyerLien(Request $request, Utilisateur $utilisateur): JsonResponse
    {
        $compte = $this->adminEnAttente($utilisateur);
        $auteur = $this->utilisateur($request);

        $jeton = DB::transaction(function () use ($compte, $auteur) {
            $compte = $this->verrouillerEnAttente($compte);
            $jeton = LienActivation::donner($compte, $auteur);
            $this->journal->ecrire($auteur, 'modification', 'Établissements', 'utilisateur', $compte->id,
                "Nouveau lien d'activation pour {$compte->nomComplet()} (l'ancien ne marche plus)");

            return $jeton;
        });

        return response()->json(['data' => $this->presenterAdmin($compte->refresh()) + [
            'lien_activation' => $this->lien($jeton),
            'email_parti' => LienActivation::envoyerParEmail($jeton),
        ]]);
    }

    /** L'invitation est retirée : le lien ne marche plus et le compte est désactivé (rien n'est supprimé). */
    public function annulerInvitation(Request $request, Utilisateur $utilisateur): JsonResponse
    {
        $donnees = $request->validate(['motif' => self::MOTIF], $this->messages());
        $compte = $this->adminEnAttente($utilisateur);
        $auteur = $this->utilisateur($request);

        DB::transaction(function () use ($compte, $auteur, $donnees) {
            $compte = $this->verrouillerEnAttente($compte);
            LienActivation::annulerPour($compte);
            $compte->update(['statut' => 'desactive']);
            DB::table('etablissement_utilisateurs')->where('utilisateur_id', $compte->id)
                ->update(['statut' => 'desactive', 'date_fin' => now()->toDateString(), 'updated_at' => now()]);
            $this->journal->ecrire($auteur, 'annulation', 'Établissements', 'utilisateur', $compte->id,
                "Invitation de {$compte->nomComplet()} annulée (motif : {$donnees['motif']})", ['motif' => $donnees['motif']]);
        });

        return response()->json(['data' => $this->presenterAdmin($compte->refresh())]);
    }

    /**
     * Le Super Admin suspend un administrateur d'école (lot 9d, décision 104) : il ne peut
     * plus entrer et ses sessions sont fermées tout de suite. Rien n'est supprimé.
     * Le mot de passe du Super Admin est redemandé avant (middleware mdp.confirme).
     */
    public function suspendreAdmin(Request $request, Utilisateur $utilisateur): JsonResponse
    {
        $donnees = $request->validate(['motif' => self::MOTIF], $this->messages());

        return $this->changerStatutAdmin($request, $utilisateur, 'actif', 'suspendu', "suspendu (motif : {$donnees['motif']})");
    }

    public function reactiverAdmin(Request $request, Utilisateur $utilisateur): JsonResponse
    {
        return $this->changerStatutAdmin($request, $utilisateur, 'suspendu', 'actif', 'réactivé');
    }

    private function changerStatutAdmin(Request $request, Utilisateur $utilisateur, string $avant, string $apres, string $quoi): JsonResponse
    {
        $auteur = $this->utilisateur($request);

        DB::transaction(function () use ($utilisateur, $avant, $apres, $quoi, $auteur) {
            $compte = Utilisateur::lockForUpdate()->findOrFail($utilisateur->id);
            $estAdmin = $compte->etablissement_id !== null && DB::table('etablissement_utilisateurs')
                ->where('utilisateur_id', $compte->id)->where('type_compte', 'administrateur')->exists();
            if (! $estAdmin) {
                abort(404);
            }
            if ($compte->statut !== $avant) {
                throw ValidationException::withMessages(['compte' => $apres === 'suspendu'
                    ? __('Seul un compte actif peut être suspendu.')
                    : __('Ce compte n\'est pas suspendu.')]);
            }

            $compte->forceFill(['statut' => $apres])->save();
            if ($apres === 'suspendu') {
                $compte->fermerSessions();
            }
            $this->journal->ecrire($auteur, 'modification', 'Établissements', 'utilisateur', $compte->id,
                "Administrateur {$compte->nomComplet()} {$quoi}", ['avant' => ['statut' => $avant], 'apres' => ['statut' => $apres]]);
        });

        return response()->json(['data' => $this->presenterAdmin($utilisateur->refresh())]);
    }

    /**
     * Nouveau lien de l'école (lot 9b, décision 102) : « etoiles-k7m » → « etoiles-p4x ».
     * L'ancien lien ne marche plus : il faut donner le nouveau aux familles et au personnel.
     */
    public function changerLien(Request $request, Etablissement $etablissement): JsonResponse
    {
        $donnees = $request->validate(['lien' => ['sometimes', 'nullable', 'string', 'max:'.NomCourt::LONGUEUR_MAX]]);
        $auteur = $this->utilisateur($request);
        $ancien = $etablissement->slug;
        // Sans lien saisi : même nom, nouveau petit code tiré au hasard.
        $nouveau = Str::lower(trim((string) ($donnees['lien'] ?? ''))) ?: NomCourt::avecCodeLibre(preg_replace('/-[a-z0-9]{'.NomCourt::LONGUEUR_CODE.'}$/', '', $ancien) ?: $ancien);

        if ($nouveau === $ancien) {
            throw ValidationException::withMessages(['lien' => __('C\'est déjà le lien de cette école.')]);
        }
        if (! NomCourt::estValide($nouveau)) {
            throw ValidationException::withMessages(['lien' => __('Lien invalide : de 2 à 40 lettres minuscules sans accent, chiffres ou tirets (ex. etoiles-k7m), et pas un mot réservé.')]);
        }
        if (NomCourt::estPris($nouveau)) {
            throw ValidationException::withMessages(['lien' => __('Ce lien est déjà pris par une autre école.')]);
        }

        try {
            DB::transaction(function () use ($etablissement, $nouveau, $ancien, $auteur) {
                $etablissement->update(['slug' => $nouveau]);
                $this->journal->ecrire($auteur, 'modification', 'Établissements', 'etablissement', $etablissement->id,
                    "Lien de {$etablissement->nom} changé : {$ancien} → {$nouveau} (l'ancien lien ne marche plus)",
                    ['avant' => ['lien' => $ancien], 'apres' => ['lien' => $nouveau]]);
            });
        } catch (UniqueConstraintViolationException) {
            // Deux changements en même temps vers le même lien : le second est refusé proprement.
            throw ValidationException::withMessages(['lien' => __('Ce lien est déjà pris par une autre école.')]);
        }

        return response()->json(['data' => ['lien' => $nouveau], 'message' => __('Nouveau lien enregistré. L\'ancien ne marche plus : donnez le nouveau aux familles.')]);
    }

    /* ---------------- Outils ---------------- */

    /**
     * @param  Collection<int, Etablissement>  $ecoles
     * @return list<array<string, mixed>>
     */
    private function presenter(Collection $ecoles): array
    {
        $ids = $ecoles->pluck('id')->all();
        $reglages = Tarifs::reglages();
        $abonnements = Abonnement::with('plan:id,nom')->whereIn('etablissement_id', $ids)
            ->orderByDesc('date_fin')->orderByDesc('id')->get()->unique('etablissement_id')->keyBy('etablissement_id');
        $admins = collect($this->presenterAdmins($this->requeteAdmins()->whereIn('utilisateurs.etablissement_id', $ids)->orderBy('utilisateurs.id')->get()))
            ->groupBy('etablissement_id');

        return $ecoles->map(fn (Etablissement $e) => [
            'id' => $e->id,
            'code' => $e->code,
            'lien' => $e->slug,
            'nom' => $e->nom,
            'type' => $e->type,
            'sous_systeme' => $e->sous_systeme,
            'ville' => $e->ville,
            'region' => $e->region,
            'adresse' => $e->adresse,
            'telephone' => $e->telephone,
            'email' => $e->email,
            'statut' => $e->statut,
            'cree_le' => $e->created_at?->toIso8601String(),
            'abonnement' => ($a = $abonnements->get($e->id)) === null ? null : [
                'formule' => $a->plan->nom,
                'plan_id' => $a->plan_id,
                'statut' => $a->statut,
                'est_essai' => $a->est_essai,
                'date_debut' => $a->date_debut->toDateString(),
                'date_fin' => $a->date_fin->toDateString(),
                'montant' => $a->montant,
                'duree_mois' => $a->duree_mois,
            ] + array_intersect_key(Echeances::etat($a, $reglages), array_flip(['fin_acces', 'jours_avant_fin', 'alerte'])),
            'administrateurs' => $admins->get($e->id, collect())->values()->all(),
        ])->values()->all();
    }

    /** @return Builder<Utilisateur> */
    private function requeteAdmins()
    {
        return Utilisateur::query()
            ->join('etablissement_utilisateurs as eu', function ($j) {
                $j->on('eu.utilisateur_id', '=', 'utilisateurs.id')
                    ->on('eu.etablissement_id', '=', 'utilisateurs.etablissement_id')
                    ->where('eu.type_compte', 'administrateur');
            })
            ->join('etablissements as e', 'e.id', '=', 'utilisateurs.etablissement_id')
            ->select('utilisateurs.*', 'e.nom as ecole_nom', 'e.statut as ecole_statut');
    }

    /**
     * @param  Collection<int, Utilisateur>  $comptes
     * @return list<array<string, mixed>>
     */
    private function presenterAdmins(Collection $comptes): array
    {
        $liens = LienActivation::whereIn('utilisateur_id', $comptes->pluck('id')->all())->ouverts()
            ->orderByDesc('id')->get()->unique('utilisateur_id')->keyBy('utilisateur_id');

        return $comptes->map(fn (Utilisateur $u) => $this->presenterAdmin($u, $liens->get($u->id)))->values()->all();
    }

    /** @return array<string, mixed> */
    private function presenterAdmin(Utilisateur $u, ?LienActivation $lien = null): array
    {
        $lien ??= $u->statut === 'en_attente'
            ? LienActivation::where('utilisateur_id', $u->id)->ouverts()->latest('id')->first()
            : null;

        return [
            'id' => $u->id,
            'etablissement_id' => $u->etablissement_id,
            'ecole' => $u->getAttributes()['ecole_nom'] ?? Etablissement::whereKey($u->etablissement_id)->value('nom'),
            'prenom' => $u->prenom,
            'nom' => $u->nom,
            'email' => $u->email,
            'telephone' => $u->telephone,
            'statut' => $u->statut,
            'cree_le' => $u->created_at?->toIso8601String(),
            'derniere_connexion' => $u->derniere_connexion_at?->toIso8601String(),
            // Date d'expiration seulement : le lien lui-même n'est montré qu'à sa création.
            'lien_expire_le' => $lien?->expire_le->toIso8601String(),
        ];
    }

    /**
     * Dans la transaction : verrouille les liens puis le compte (même ordre que
     * l'activation, donc pas d'interblocage) et revérifie « en attente ».
     * Exemple : la personne active son compte au moment où on annule
     * l'invitation ; l'annulation attend, puis est refusée.
     */
    private function verrouillerEnAttente(Utilisateur $compte): Utilisateur
    {
        LienActivation::where('utilisateur_id', $compte->id)->lockForUpdate()->get();

        return $this->adminEnAttente(Utilisateur::lockForUpdate()->findOrFail($compte->id));
    }

    private function adminEnAttente(Utilisateur $utilisateur): Utilisateur
    {
        $estAdmin = $utilisateur->etablissement_id !== null && DB::table('etablissement_utilisateurs')
            ->where('utilisateur_id', $utilisateur->id)->where('type_compte', 'administrateur')->exists();

        if (! $estAdmin) {
            abort(404);
        }
        if ($utilisateur->statut !== 'en_attente') {
            throw ValidationException::withMessages(['compte' => __('Ce compte est déjà activé ou fermé : pas de lien d\'activation.')]);
        }

        return $utilisateur;
    }

    /** @return array<string, mixed> */
    private function reglesAdmin(?int $etablissementId = null): array
    {
        // Un compte par école (décision 066) : l'e-mail et le téléphone sont uniques dans l'école seulement.
        $uniqueDansEcole = fn (string $colonne) => $etablissementId === null ? null
            : Rule::unique('utilisateurs', $colonne)->where('etablissement_id', $etablissementId)->whereNull('deleted_at');

        return [
            'admin_prenom' => ['required', 'string', 'max:100'],
            'admin_nom' => ['required', 'string', 'max:100'],
            'admin_email' => array_values(array_filter(['required', 'email', 'max:150', $uniqueDansEcole('email')])),
            'admin_telephone' => array_values(array_filter(['required', 'string', 'max:30', new RegleTelephone])),
        ];
    }

    /**
     * @param  array<string, mixed>  $donnees
     * @return array{prenom: string, nom: string, email: string, telephone: string}
     */
    private function admin(array $donnees): array
    {
        return [
            'prenom' => trim($donnees['admin_prenom']),
            'nom' => trim($donnees['admin_nom']),
            'email' => Str::lower(trim($donnees['admin_email'])),
            'telephone' => $donnees['admin_telephone'],
        ];
    }

    private function abonnementCourant(int $etablissementId): ?Abonnement
    {
        return Abonnement::where('etablissement_id', $etablissementId)->orderByDesc('date_fin')->orderByDesc('id')->first();
    }

    public static function lien(string $jeton): string
    {
        return LienActivation::adresse($jeton);
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        return [
            'nom.unique' => 'Une école porte déjà ce nom.',
            'admin_email.unique' => 'Cette adresse sert déjà à un compte de cette école.',
            'plan_id.exists' => 'Choisissez une formule en vente.',
            'motif.required' => 'Indiquez le motif (par exemple « Retard de paiement »).',
            'motif.min' => 'Le motif est trop court : 5 caractères au moins.',
        ];
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur ? $u : throw new AccessDeniedHttpException;
    }
}
