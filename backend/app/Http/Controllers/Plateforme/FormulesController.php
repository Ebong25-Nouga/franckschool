<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Plateforme\Modeles\ConfigurationPlateforme;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Plateforme\Tarifs;
use App\Http\Controllers\Controller;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Page « Formules et tarifs » du Super Admin (décision 090). On crée, on
 * modifie et on retire une formule ; on ne la supprime jamais (des écoles
 * peuvent l'utiliser). Chaque changement demande un motif et est noté au
 * journal avec l'avant et l'après. Les écoles déjà abonnées gardent leur prix
 * jusqu'à leur échéance : le prix est figé dans l'abonnement (étape 7b).
 */
class FormulesController extends Controller
{
    private const MOTIF = ['required', 'string', 'min:5', 'max:255'];

    /** Réglages montrés au site public (liste fermée : un nouveau réglage reste interne). */
    private const REGLAGES_PUBLICS = ['reduction_3_mois', 'reduction_6_mois', 'reduction_12_mois', 'mois_offerts_12_mois', 'duree_essai_jours'];

    public function __construct(private Journaliser $journal) {}

    public function lister(): JsonResponse
    {
        return response()->json(['data' => [
            'formules' => PlanAbonnement::orderBy('ordre')->orderBy('id')->get(),
            'reglages' => Tarifs::reglages(),
        ]]);
    }

    /** Pour le site public : formules en vente, sans la base interne des devis. */
    public function tarifsPublics(): JsonResponse
    {
        $reglages = Tarifs::reglages();

        return response()->json(['data' => [
            // `prix` par durée : le formulaire d'inscription en ligne (lot 8b) affiche le prix que le serveur prendra.
            'formules' => PlanAbonnement::where('actif', true)->orderBy('ordre')->orderBy('id')
                ->get(['id', 'code', 'nom', 'prix_mensuel', 'personnes_min', 'personnes_max', 'modules'])
                ->map(fn (PlanAbonnement $p) => $p->toArray() + ['prix' => $p->prix_mensuel === null ? null
                    : collect(Tarifs::DUREES)->mapWithKeys(fn (int $m) => [$m => Tarifs::prix((int) $p->prix_mensuel, $m, $reglages)])]),
            'reglages' => collect($reglages)->only(self::REGLAGES_PUBLICS),
        ]]);
    }

    public function creer(Request $request): JsonResponse
    {
        $donnees = $request->validate($this->reglesFormule(), $this->messages());
        $auteur = $this->utilisateur($request);

        try {
            $plan = $this->creerEnBase($donnees, $auteur);
        } catch (UniqueConstraintViolationException) {
            // Deux créations du même nom au même moment : la seconde est refusée proprement.
            throw ValidationException::withMessages(['nom' => __('Une formule porte déjà ce nom.')]);
        }

        return response()->json(['data' => $plan->refresh()], 201);
    }

    /** @param  array<string, mixed>  $donnees */
    private function creerEnBase(array $donnees, Utilisateur $auteur): PlanAbonnement
    {
        return DB::transaction(function () use ($donnees, $auteur) {
            $plan = PlanAbonnement::create(collect($donnees)->except('motif')->all() + [
                'code' => $this->codeLibre($donnees['nom']),
                'ordre' => min(255, (int) PlanAbonnement::max('ordre') + 1),
            ]);
            $this->journal->ecrire($auteur, 'creation', 'Formules', 'plan_abonnement', $plan->id,
                "Formule {$plan->nom} créée (motif : {$donnees['motif']}) : {$this->prixLisible($plan)}",
                ['apres' => $this->etat($plan), 'motif' => $donnees['motif']]);

            return $plan;
        });
    }

    public function modifier(Request $request, PlanAbonnement $plan): JsonResponse
    {
        $donnees = $request->validate($this->reglesFormule($plan), $this->messages());
        $auteur = $this->utilisateur($request);

        $plan = DB::transaction(function () use ($donnees, $auteur, $plan) {
            $plan = PlanAbonnement::lockForUpdate()->findOrFail($plan->id);
            $avant = $this->etat($plan);
            if ($plan->actif && ! $donnees['actif'] && ! PlanAbonnement::where('actif', true)->whereKeyNot($plan->id)->lockForUpdate()->exists()) {
                throw ValidationException::withMessages(['actif' => __('Gardez au moins une formule active : sinon le site ne propose plus rien.')]);
            }
            $plan->update(collect($donnees)->except('motif')->all());
            $apres = $this->etat($plan);

            if ($avant !== $apres) {
                $this->journal->ecrire($auteur, 'modification', 'Formules', 'plan_abonnement', $plan->id,
                    "Formule {$plan->nom} modifiée (motif : {$donnees['motif']}) : {$this->differences($avant, $apres)}",
                    ['avant' => $avant, 'apres' => $apres, 'motif' => $donnees['motif']]);
            }

            return $plan;
        });

        return response()->json(['data' => $plan]);
    }

    public function modifierReglages(Request $request): JsonResponse
    {
        $pourcent = ['required', 'integer', 'min:0', 'max:50'];
        $donnees = $request->validate([
            'reduction_3_mois' => $pourcent,
            'reduction_6_mois' => $pourcent,
            'reduction_12_mois' => $pourcent,
            'mois_offerts_12_mois' => ['required', 'integer', 'min:0', 'max:3'],
            'duree_essai_jours' => ['required', 'integer', 'min:0', 'max:90'],
            'delai_grace_jours' => ['required', 'integer', 'min:0', 'max:60'],
            'rappels_avant_echeance_jours' => ['required', 'list', 'min:1', 'max:5'],
            'rappels_avant_echeance_jours.*' => ['integer', 'distinct', 'min:1', 'max:60'],
            'delai_grace_6_mois_jours' => ['required', 'integer', 'min:0', 'max:60'],
            'rappels_autres_durees_jours' => ['required', 'list', 'min:1', 'max:5'],
            'rappels_autres_durees_jours.*' => ['integer', 'distinct', 'min:1', 'max:60'],
            'motif' => self::MOTIF,
        ], $this->messages() + [
            'rappels_avant_echeance_jours.*.distinct' => 'Deux rappels le même jour : retirez le doublon.',
            'rappels_autres_durees_jours.*.distinct' => 'Deux rappels le même jour : retirez le doublon.',
        ]);
        $auteur = $this->utilisateur($request);
        $nouveaux = collect($donnees)->except('motif')
            ->map(fn ($v) => is_array($v) ? collect($v)->map(fn ($j) => (int) $j)->sortDesc()->values()->all() : (int) $v)
            ->all();

        DB::transaction(function () use ($nouveaux, $donnees, $auteur) {
            // Deux Super Admin qui enregistrent en même temps : l'un attend l'autre.
            ConfigurationPlateforme::where('rubrique', Tarifs::RUBRIQUE)->lockForUpdate()->get();
            $avant = Tarifs::reglages();
            $changes = array_keys(array_filter($nouveaux, fn ($v, $cle) => $avant[$cle] !== $v, ARRAY_FILTER_USE_BOTH));
            if ($changes === []) {
                return;
            }

            foreach ($changes as $cle) {
                [, $type, $description] = Tarifs::PAR_DEFAUT[$cle];
                ConfigurationPlateforme::updateOrCreate(['cle' => Tarifs::cle($cle)], [
                    'valeur' => $nouveaux[$cle], 'rubrique' => Tarifs::RUBRIQUE, 'type' => $type,
                    'description' => $description, 'modifie_par' => $auteur->id,
                ]);
            }

            $ancien = array_intersect_key($avant, array_flip($changes));
            $nouveau = array_intersect_key($nouveaux, array_flip($changes));
            $this->journal->ecrire($auteur, 'modification', 'Formules', 'configuration_plateforme', null,
                "Réglages des formules modifiés (motif : {$donnees['motif']}) : {$this->differences($ancien, $nouveau)}",
                ['avant' => $ancien, 'apres' => $nouveau, 'motif' => $donnees['motif']]);
        });

        return response()->json(['data' => Tarifs::reglages()]);
    }

    /** @return array<string, mixed> */
    private function reglesFormule(?PlanAbonnement $plan = null): array
    {
        return [
            'nom' => ['required', 'string', 'max:80', Rule::unique('plans_abonnements', 'nom')->ignore($plan?->id)],
            'prix_mensuel' => ['present', 'nullable', 'integer', 'min:1000', 'max:10000000'],
            'base_interne_devis' => ['present', 'nullable', 'required_without:prix_mensuel', 'integer', 'min:1000', 'max:10000000'],
            'personnes_min' => ['required', 'integer', 'min:1', 'max:1000000'],
            'personnes_max' => ['present', 'nullable', 'integer', 'gte:personnes_min', 'max:1000000'],
            'modules' => ['required', 'list', 'min:1'],
            'modules.*' => ['string', 'distinct', Rule::in(PlanAbonnement::MODULES)],
            'actif' => ['required', 'boolean'],
            'motif' => self::MOTIF,
        ];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        return [
            'nom.unique' => 'Une formule porte déjà ce nom.',
            'base_interne_devis.required_without' => 'Indiquez un prix par mois, ou une base de calcul pour le devis.',
            'personnes_max.gte' => 'Le maximum de personnes doit être au moins égal au minimum.',
            'prix_mensuel.min' => 'Le prix doit être d\'au moins 1 000 FCFA par mois.',
            'modules.required' => 'Choisissez au moins une fonction.',
            'modules.list' => 'Les fonctions doivent être envoyées sous forme de liste.',
            'present' => 'Le champ :attribute doit être envoyé, même vide.',
            'motif.required' => 'Indiquez le motif du changement (par exemple « Baisse des prix pour la rentrée »).',
            'motif.min' => 'Le motif est trop court : 5 caractères au moins.',
        ];
    }

    /** « Formule Plus » → plus, plus_2… : le code ne change plus ensuite. */
    private function codeLibre(string $nom): string
    {
        $base = Str::limit(Str::slug($nom, '_'), 25, '') ?: 'formule';
        $code = $base;
        for ($i = 2; PlanAbonnement::where('code', $code)->exists(); $i++) {
            $code = "{$base}_{$i}";
        }

        return $code;
    }

    /** @return array<string, mixed> */
    private function etat(PlanAbonnement $plan): array
    {
        return $plan->only(['nom', 'prix_mensuel', 'base_interne_devis', 'personnes_min', 'personnes_max', 'modules', 'actif']);
    }

    private function prixLisible(PlanAbonnement $plan): string
    {
        return $plan->prix_mensuel === null ? 'sur devis' : number_format($plan->prix_mensuel, 0, ',', ' ').' FCFA par mois';
    }

    /** Noms lisibles pour le journal (le Super Admin lit « prix par mois », pas « prix_mensuel »). */
    private const LIBELLES = [
        'nom' => 'nom', 'prix_mensuel' => 'prix par mois', 'base_interne_devis' => 'base du devis',
        'personnes_min' => 'personnes minimum', 'personnes_max' => 'personnes maximum',
        'modules' => 'fonctions', 'actif' => 'active',
        'reduction_3_mois' => 'réduction 3 mois (%)', 'reduction_6_mois' => 'réduction 6 mois (%)',
        'reduction_12_mois' => 'réduction 12 mois (%)', 'mois_offerts_12_mois' => 'mois offerts sur 12',
        'duree_essai_jours' => 'essai (jours)', 'delai_grace_jours' => 'jours en plus, 12 mois',
        'rappels_avant_echeance_jours' => 'rappels 12 mois (jours avant)',
        'delai_grace_6_mois_jours' => 'jours en plus, 6 mois', 'rappels_autres_durees_jours' => 'rappels autres durées (jours avant)',
    ];

    /**
     * « prix par mois : 40 000 → 35 000 ; active : oui → non »
     *
     * @param  array<string, mixed>  $avant
     * @param  array<string, mixed>  $apres
     */
    private function differences(array $avant, array $apres): string
    {
        $lisible = fn ($v) => match (true) {
            $v === null => 'vide',
            is_bool($v) => $v ? 'oui' : 'non',
            is_array($v) => implode(', ', $v),
            is_int($v) => number_format($v, 0, ',', ' '),
            default => (string) $v,
        };

        return collect($apres)
            ->filter(fn ($v, $cle) => ($avant[$cle] ?? null) !== $v)
            ->map(fn ($v, $cle) => (self::LIBELLES[$cle] ?? $cle)." : {$lisible($avant[$cle] ?? null)} → {$lisible($v)}")
            ->implode(' ; ');
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur ? $u : throw new AccessDeniedHttpException;
    }
}
