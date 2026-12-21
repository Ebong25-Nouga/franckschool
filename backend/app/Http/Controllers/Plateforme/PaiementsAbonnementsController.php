<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Plateforme\Actions\ValiderPaiementAbonnement;
use App\Domaines\Plateforme\Echeances;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Plateforme\Tarifs;
use App\Domaines\VieScolaire\Actions\GererJustifications;
use App\Http\Controllers\Controller;
use App\Socle\Fichiers\RangementFichiers;
use App\Socle\Fichiers\TelechargementControle;
use Closure;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Paiements des écoles reçus hors du site (décision 095) : espèces, MTN MoMo,
 * Orange Money, virement. Le Super Admin les saisit, puis les confirme (l'abonnement
 * est prolongé) ou les refuse (à rembourser → remboursé). Rien n'est supprimé.
 * Les paiements en ligne (lot 8b, mode « en_ligne ») apparaissent ici une fois confirmés par Nelsius.
 */
class PaiementsAbonnementsController extends Controller
{
    private const MONTANT_MAX = 100_000_000;

    private const CATEGORIE_FICHIER = 'paiements_abonnement';

    private const MESSAGE_JUSTIFICATIF = 'Le justificatif doit être une photo (JPG, PNG) ou un PDF.';

    private const RELATIONS = ['etablissement:id,nom', 'plan:id,nom'];

    public function __construct(private Journaliser $journal) {}

    public function lister(Request $request): JsonResponse
    {
        $filtres = $request->validate([
            'statut' => ['nullable', 'string', Rule::in(['a_verifier', 'confirme', 'rejete', 'a_rembourser', 'rembourse'])],
            'etablissement_id' => ['nullable', 'integer'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $page = PaiementAbonnement::with(self::RELATIONS)
            // Paiements en ligne pas encore payés (lot 8b) : pas montrés, ce n'est pas encore de l'argent reçu.
            ->when($filtres['statut'] ?? null, fn ($q, $s) => $q->where('statut', $s), fn ($q) => $q->whereNotIn('statut', ['en_attente', 'echoue']))
            ->when($filtres['etablissement_id'] ?? null, fn ($q, $id) => $q->where('etablissement_id', $id))
            ->orderByDesc('date_paiement')->orderByDesc('id')
            ->paginate(25);

        return response()->json([
            'data' => $page->getCollection()->map(fn (PaiementAbonnement $p) => $this->presenter($p))->all(),
            'meta' => ['page' => $page->currentPage(), 'pages' => $page->lastPage(), 'total' => $page->total()],
        ]);
    }

    /** Prix calculé pour une formule et une durée : ce que l'école doit payer (null = sur devis). */
    public function montantAttendu(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'plan_id' => ['required', 'integer', Rule::exists('plans_abonnements', 'id')],
            'duree_mois' => ['required', 'integer', Rule::in(Tarifs::DUREES)],
        ]);
        $plan = PlanAbonnement::findOrFail($donnees['plan_id']);

        return response()->json(['data' => ['montant_attendu' => $this->attendu($plan, (int) $donnees['duree_mois'])]]);
    }

    public function creer(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'etablissement_id' => ['required', 'integer', Rule::exists('etablissements', 'id')],
            'plan_id' => ['required', 'integer', Rule::exists('plans_abonnements', 'id')->where('actif', true)],
            'duree_mois' => ['required', 'integer', Rule::in(Tarifs::DUREES)],
            'montant' => ['required', 'integer', 'min:1', 'max:'.self::MONTANT_MAX],
            'mode' => ['required', 'string', Rule::in(PaiementAbonnement::MODES)],
            'reference_externe' => ['nullable', 'required_unless:mode,especes', 'string', 'max:80', 'regex:/^[A-Za-z0-9 ._\/-]+$/',
                Rule::unique('paiements_abonnements')->where(fn ($q) => $q->where('mode', $request->input('mode')))],
            'date_paiement' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.Echeances::aujourdhui()->toDateString(), 'after:2020-01-01'],
            'note' => ['nullable', 'string', 'max:255'],
            'justificatif' => [
                'bail', 'nullable', 'file', 'max:5120',
                function (string $champ, mixed $fichier, Closure $refuser) {
                    if (! $fichier instanceof UploadedFile || GererJustifications::extensionReelle($fichier) === null) {
                        $refuser(self::MESSAGE_JUSTIFICATIF);
                    }
                },
            ],
        ], [
            'etablissement_id.required' => 'Choisissez l\'école.',
            'plan_id.exists' => 'Choisissez une formule en vente.',
            'duree_mois.in' => 'Choisissez une durée : 1, 3, 6 ou 12 mois.',
            'montant.required' => 'Saisissez le montant reçu.',
            'montant.min' => 'Saisissez le montant reçu.',
            'mode.in' => 'Choisissez le mode : espèces, MTN Mobile Money, Orange Money ou virement.',
            'reference_externe.required_unless' => 'Indiquez la référence de la transaction (sauf en espèces).',
            'reference_externe.unique' => 'Cette référence a déjà été enregistrée : ce paiement existe déjà.',
            'reference_externe.regex' => 'La référence ne doit contenir que des lettres, des chiffres et . _ / -',
            'date_paiement.before_or_equal' => 'La date du paiement ne peut pas être dans le futur.',
            'justificatif.max' => 'Le justificatif ne doit pas dépasser 5 Mo.',
            'justificatif.file' => self::MESSAGE_JUSTIFICATIF,
        ]);
        $auteur = $this->utilisateur($request);
        $plan = PlanAbonnement::findOrFail($donnees['plan_id']);
        $chemin = isset($donnees['justificatif'])
            ? GererJustifications::rangerPiece((int) $donnees['etablissement_id'], $donnees['justificatif'], self::CATEGORIE_FICHIER)
            : null;

        try {
            $paiement = DB::transaction(function () use ($donnees, $plan, $chemin, $auteur) {
                $paiement = PaiementAbonnement::create([
                    'etablissement_id' => $donnees['etablissement_id'],
                    'plan_id' => $plan->id,
                    'duree_mois' => $donnees['duree_mois'],
                    // Formule sur devis : le montant convenu est le montant attendu.
                    'montant_attendu' => $this->attendu($plan, (int) $donnees['duree_mois']) ?? $donnees['montant'],
                    'montant' => $donnees['montant'],
                    'mode' => $donnees['mode'],
                    'reference_externe' => $donnees['mode'] === 'especes' ? null : $donnees['reference_externe'],
                    'date_paiement' => $donnees['date_paiement'],
                    'statut' => 'a_verifier',
                    'justificatif' => $chemin,
                    'note' => $donnees['note'] ?? null,
                    'saisi_par' => $auteur->id,
                ]);
                $paiement->donnerNumero();
                $this->journal->ecrire($auteur, 'creation', 'Paiements des écoles', 'paiement_abonnement', $paiement->id,
                    "Paiement {$paiement->numero} saisi ({$paiement->montant} FCFA, {$paiement->mode})");

                return $paiement;
            });
        } catch (\Throwable $e) {
            if ($chemin !== null) {
                Storage::disk(RangementFichiers::DISQUE_PRIVE)->delete($chemin);
            }
            // Double clic : les deux envois passent la règle « unique », l'index de la base arrête le second.
            if ($e instanceof UniqueConstraintViolationException) {
                throw ValidationException::withMessages(['reference_externe' => __('Cette référence a déjà été enregistrée : ce paiement existe déjà.')]);
            }

            throw $e;
        }

        return response()->json(['data' => $this->presenter($paiement->load(self::RELATIONS))], 201);
    }

    public function valider(Request $request, PaiementAbonnement $paiement, ValiderPaiementAbonnement $valider): JsonResponse
    {
        self::pasEnLigne($paiement);
        $donnees = $request->validate(['motif' => ['nullable', 'string', 'max:255']]);
        $valider->executer($paiement, $this->utilisateur($request), $donnees['motif'] ?? null);

        return response()->json(['data' => $this->presenter($paiement->refresh()->load(self::RELATIONS))]);
    }

    /** Refusé : à rembourser si l'argent a bien été reçu, sinon simplement rejeté. */
    public function refuser(Request $request, PaiementAbonnement $paiement): JsonResponse
    {
        self::pasEnLigne($paiement);
        $donnees = $request->validate([
            'motif' => ['required', 'string', 'min:5', 'max:255'],
            'rembourser' => ['required', 'boolean'],
        ], ['motif.required' => 'Indiquez pourquoi le paiement est refusé.', 'motif.min' => 'Le motif est trop court : 5 caractères au moins.']);

        return $this->changer($request, $paiement, PaiementAbonnement::A_TRAITER, [
            'statut' => $donnees['rembourser'] ? 'a_rembourser' : 'rejete',
            'traite_par' => $this->utilisateur($request)->id, 'traite_le' => now(), 'motif_traitement' => $donnees['motif'],
        ], 'refusé'.($donnees['rembourser'] ? ', à rembourser' : '')." (motif : {$donnees['motif']})");
    }

    public function rembourse(Request $request, PaiementAbonnement $paiement): JsonResponse
    {
        $donnees = $request->validate([
            'reference_remboursement' => ['required', 'string', 'max:80'],
        ], ['reference_remboursement.required' => 'Indiquez la référence du remboursement (ou « espèces »).']);

        return $this->changer($request, $paiement, ['a_rembourser'], [
            'statut' => 'rembourse', 'rembourse_par' => $this->utilisateur($request)->id, 'rembourse_le' => now(),
            'reference_remboursement' => $donnees['reference_remboursement'],
        ], 'remboursé (réf. '.$donnees['reference_remboursement'].')');
    }

    public function justificatif(PaiementAbonnement $paiement): StreamedResponse
    {
        $disque = Storage::disk(RangementFichiers::DISQUE_PRIVE);
        $chemin = $paiement->justificatif;
        if ($chemin === null || ! RangementFichiers::estDansLeDossierDe($chemin, $paiement->etablissement_id) || ! $disque->exists($chemin)) {
            throw new NotFoundHttpException;
        }

        return $disque->download($chemin, "Justificatif {$paiement->numero}.".pathinfo($chemin, PATHINFO_EXTENSION), TelechargementControle::EN_TETES);
    }

    /** Écran « Revenus » : argent confirmé par mois, par formule, par mode ; ce qui reste à faire. */
    public function revenus(Request $request): JsonResponse
    {
        $annee = (int) ($request->validate(['annee' => ['nullable', 'integer', 'min:2020', 'max:2100']])['annee'] ?? now('Africa/Douala')->year);
        $confirmes = PaiementAbonnement::with('plan:id,nom')->where('statut', 'confirme')->whereBetween('date_paiement', ["{$annee}-01-01", "{$annee}-12-31"])
            ->get(['id', 'plan_id', 'montant', 'mode', 'date_paiement']);

        $parMois = array_fill(1, 12, 0);
        foreach ($confirmes as $p) {
            $parMois[(int) $p->date_paiement->format('n')] += $p->montant;
        }
        $somme = fn (string $statut) => [
            'nombre' => PaiementAbonnement::where('statut', $statut)->count(),
            'montant' => (int) PaiementAbonnement::where('statut', $statut)->sum('montant'),
        ];

        return response()->json(['data' => [
            'annee' => $annee,
            'total' => (int) $confirmes->sum('montant'),
            'par_mois' => array_values($parMois),
            'par_formule' => $confirmes->groupBy(fn ($p) => $p->plan->nom)->map(fn ($g) => (int) $g->sum('montant'))->sortDesc()->all(),
            'par_mode' => $confirmes->groupBy('mode')->map(fn ($g) => (int) $g->sum('montant'))->sortDesc()->all(),
            'a_verifier' => $somme('a_verifier'),
            'a_rembourser' => $somme('a_rembourser'),
            'echeances' => self::echeances(),
        ]]);
    }

    /**
     * Écoles dont l'abonnement finit dans 30 jours au plus, à payer ou bloquées.
     *
     * @return list<array<string, mixed>>
     */
    public static function echeances(): array
    {
        $reglages = Tarifs::reglages();

        // shortcut: toutes les périodes sont lues puis triées en PHP ; à remplacer par une requête « dernière période par école » au-delà de quelques milliers d'écoles.
        return Abonnement::with(['plan:id,nom', 'etablissement:id,nom,statut'])
            ->orderByDesc('date_fin')->orderByDesc('id')->get()->unique('etablissement_id')
            ->map(fn (Abonnement $a) => ['etablissement_id' => $a->etablissement_id, 'ecole' => $a->etablissement->nom,
                'statut_ecole' => $a->etablissement->statut, 'formule' => $a->plan->nom] + Echeances::etat($a, $reglages))
            ->filter(fn (array $e) => $e['statut_ecole'] !== 'archive' && ($e['jours_avant_fin'] <= 30 || in_array($e['statut'], ['grace', 'expire'], true)))
            ->sortBy('jours_avant_fin')->values()->all();
    }

    /**
     * @param  list<string>  $depuis
     * @param  array<string, mixed>  $changements
     */
    private function changer(Request $request, PaiementAbonnement $paiement, array $depuis, array $changements, string $quoi): JsonResponse
    {
        $auteur = $this->utilisateur($request);
        DB::transaction(function () use ($paiement, $depuis, $changements, $quoi, $auteur) {
            $verrou = PaiementAbonnement::lockForUpdate()->findOrFail($paiement->id);
            if (! in_array($verrou->statut, $depuis, true)) {
                throw ValidationException::withMessages(['motif' => __('Ce paiement n\'est plus dans cet état : rechargez la page.')]);
            }
            $avant = $verrou->statut;
            $verrou->update($changements);
            $this->journal->ecrire($auteur, 'modification', 'Paiements des écoles', 'paiement_abonnement', $verrou->id,
                "Paiement {$verrou->numero} {$quoi}", ['avant' => ['statut' => $avant], 'apres' => ['statut' => $verrou->statut]]);
        });

        return response()->json(['data' => $this->presenter($paiement->refresh()->load(self::RELATIONS))]);
    }

    /** Un paiement en ligne est confirmé par Nelsius, jamais à la main (lot 8b). */
    private static function pasEnLigne(PaiementAbonnement $paiement): void
    {
        if ($paiement->mode === 'en_ligne') {
            throw new ConflictHttpException(__('Un paiement en ligne est confirmé automatiquement par Nelsius.'));
        }
    }

    private function attendu(PlanAbonnement $plan, int $mois): ?int
    {
        return $plan->prix_mensuel === null ? null : Tarifs::prix($plan->prix_mensuel, $mois, Tarifs::reglages());
    }

    /** @return array<string, mixed> */
    private function presenter(PaiementAbonnement $p): array
    {
        return [
            'id' => $p->id,
            'numero' => $p->numero,
            'etablissement_id' => $p->etablissement_id,
            'ecole' => $p->etablissement->nom,
            'plan_id' => $p->plan_id,
            'formule' => $p->plan->nom,
            'duree_mois' => $p->duree_mois,
            'montant_attendu' => $p->montant_attendu,
            'montant' => $p->montant,
            'ecart' => $p->montant - $p->montant_attendu,
            'mode' => $p->mode,
            'reference_externe' => $p->reference_externe,
            'date_paiement' => $p->date_paiement->toDateString(),
            'statut' => $p->statut,
            'a_justificatif' => $p->justificatif !== null,
            'note' => $p->note,
            'motif_traitement' => $p->motif_traitement,
            'traite_le' => $p->traite_le?->toIso8601String(),
            'rembourse_le' => $p->rembourse_le?->toIso8601String(),
            'reference_remboursement' => $p->reference_remboursement,
            'abonnement_id' => $p->abonnement_id,
        ];
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();
        assert($utilisateur instanceof Utilisateur);

        return $utilisateur;
    }
}
