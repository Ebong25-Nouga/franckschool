<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Actions\InscrireEleve;
use App\Domaines\Eleves\Modeles\ChangementClasse;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Page « Inscriptions » (étape 2b, décision 071) : nouvelle inscription
 * (élève + parents + classe), réinscription des élèves de l'année
 * précédente, liste des inscrits. Tout passe par le droit « inscriptions ».
 */
class InscriptionsController extends Controller
{
    private const PAR_PAGE = 50;

    private const PAR_PAGE_MAX = 200;

    public function lister(Request $request): JsonResponse
    {
        $filtres = $request->validate([
            'annee_scolaire_id' => ['sometimes', 'integer'],
            'classe_id' => ['sometimes', 'integer'],
            'statut' => ['sometimes', Rule::in(Inscription::STATUTS)],
            'recherche' => ['sometimes', 'nullable', 'string', 'max:100'],
            'par_page' => ['sometimes', 'integer', 'min:1', 'max:'.self::PAR_PAGE_MAX],
        ]);

        $annee = $this->annee($filtres['annee_scolaire_id'] ?? null);

        if ($annee === null) {
            return response()->json(['data' => [], 'meta' => ['total' => 0, 'page' => 1, 'par_page' => self::PAR_PAGE], 'annee' => null]);
        }

        $page = Inscription::where('inscriptions.annee_scolaire_id', $annee->id)
            ->when($filtres['classe_id'] ?? null, fn ($requete, $classe) => $requete->where('inscriptions.classe_id', $classe))
            ->when($filtres['statut'] ?? null, fn ($requete, $statut) => $requete->where('inscriptions.statut', $statut))
            ->when($filtres['recherche'] ?? null, function ($requete, string $texte) {
                $motif = '%'.addcslashes(trim($texte), '%_\\').'%';
                $requete->whereHas('eleve', fn ($eleve) => $eleve->where(fn ($ou) => $ou
                    ->where('nom', 'like', $motif)->orWhere('prenom', 'like', $motif)->orWhere('matricule', 'like', $motif)));
            })
            ->with('eleve', 'classe', 'annee', 'auteur')
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')
            ->whereNull('eleves.deleted_at')
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')
            ->select('inscriptions.*')
            ->paginate((int) ($filtres['par_page'] ?? self::PAR_PAGE));

        return response()->json([
            'data' => collect($page->items())->map(fn (Inscription $i) => self::presenter($i))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
            'annee' => ['id' => $annee->id, 'libelle' => $annee->libelle],
        ]);
    }

    public function creer(Request $request, InscrireEleve $action): JsonResponse
    {
        $donnees = $request->validate([
            'annee_scolaire_id' => ['required', 'integer'],
            'classe_id' => ['required', 'integer'],
            'statut_eleve' => ['sometimes', 'nullable', Rule::in(Inscription::STATUTS_ELEVE)],
            'date_inscription' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before_or_equal:today'],
            // Un élève déjà connu (réinscription) OU un nouvel élève avec ses parents.
            'eleve_id' => ['required_without:eleve', 'prohibits:eleve', 'nullable', 'integer'],
            'eleve' => ['required_without:eleve_id', 'nullable', 'array'],
        ], [
            'eleve_id.required_without' => 'Choisissez un élève déjà connu ou remplissez la fiche du nouvel élève.',
            'eleve.required_without' => 'Choisissez un élève déjà connu ou remplissez la fiche du nouvel élève.',
            'eleve_id.prohibits' => 'Soit un élève déjà connu, soit un nouvel élève : pas les deux.',
            'statut_eleve.in' => 'Statut : nouveau, ancien ou redoublant.',
            'date_inscription.before_or_equal' => 'La date d\'inscription ne peut pas être dans le futur.',
        ]);

        if (isset($donnees['eleve'])) {
            // La fiche du nouvel élève suit les mêmes règles que la page « Élèves ».
            $donnees['eleve'] = ElevesController::validerNouvelEleve($request);
        }

        $auteur = $request->user();
        [$inscription, $repris] = $action->executer($donnees, $auteur instanceof Utilisateur ? $auteur : null);

        return response()->json(['data' => self::presenter($inscription), 'parents_repris' => $repris], 201);
    }

    /**
     * Élèves de l'année précédente à réinscrire pour cette année. Ceux qui
     * le sont déjà restent dans la liste avec leur nouvelle classe : la
     * page affiche « Déjà réinscrit » et bloque le bouton.
     */
    public function aReinscrire(Request $request): JsonResponse
    {
        $request->validate(['annee_scolaire_id' => ['required', 'integer']]);

        $annee = AnneeScolaire::findOrFail($request->integer('annee_scolaire_id'));
        $precedente = AnneeScolaire::where('date_debut', '<', $annee->date_debut->format('Y-m-d'))->orderByDesc('date_debut')->first();

        if ($precedente === null) {
            return response()->json(['data' => [], 'annee' => $annee->libelle, 'annee_precedente' => null]);
        }

        $dejaInscrits = Inscription::with('classe')->where('annee_scolaire_id', $annee->id)->get()->keyBy('eleve_id');

        $liste = Inscription::where('annee_scolaire_id', $precedente->id)
            ->whereIn('statut', ['active', 'terminee'])
            ->where(fn ($decision) => $decision->whereNull('decision_fin_annee')->orWhere('decision_fin_annee', '!=', 'exclu'))
            ->whereHas('eleve', fn ($eleve) => $eleve->where('statut', '!=', 'exclu'))
            ->with('eleve', 'classe')
            ->get()
            ->map(function (Inscription $ancienne) use ($dejaInscrits) {
                $nouvelle = $dejaInscrits->get($ancienne->eleve_id);

                return [
                    'eleve' => self::presenterEleve($ancienne->eleve),
                    'ancienne_classe' => ['id' => $ancienne->classe->id, 'nom' => $ancienne->classe->nom],
                    'decision_fin_annee' => $ancienne->decision_fin_annee,
                    'deja_reinscrit' => $nouvelle !== null,
                    'nouvelle_classe' => $nouvelle === null ? null : ['id' => $nouvelle->classe->id, 'nom' => $nouvelle->classe->nom],
                ];
            })
            ->sortBy(fn (array $ligne) => [$ligne['deja_reinscrit'], $ligne['eleve']['nom'], $ligne['eleve']['prenom']])
            ->values();

        return response()->json(['data' => $liste, 'annee' => $annee->libelle, 'annee_precedente' => $precedente->libelle]);
    }

    /** L'année demandée, sinon l'année active. */
    private function annee(?int $id): ?AnneeScolaire
    {
        return $id === null ? AnneeScolaire::where('statut', 'active')->first() : AnneeScolaire::findOrFail($id);
    }

    /** @return array<string, mixed> */
    public static function presenter(Inscription $inscription): array
    {
        return [
            'id' => $inscription->id,
            'eleve' => self::presenterEleve($inscription->eleve),
            'annee' => ['id' => $inscription->annee->id, 'libelle' => $inscription->annee->libelle],
            'classe' => ['id' => $inscription->classe->id, 'nom' => $inscription->classe->nom],
            'statut_eleve' => $inscription->statut_eleve,
            'statut' => $inscription->statut,
            'date_inscription' => $inscription->date_inscription->format('Y-m-d'),
            'inscrit_par' => $inscription->auteur?->nomComplet(),
            'date_sortie' => $inscription->date_sortie?->format('Y-m-d'),
            'motif_sortie' => $inscription->motif_sortie,
            'decision_fin_annee' => $inscription->decision_fin_annee,
            ...($inscription->relationLoaded('changements') ? ['changements' => self::presenterChangements($inscription)] : []),
        ];
    }

    /** @return list<array<string, mixed>> */
    public static function presenterChangements(Inscription $inscription): array
    {
        return $inscription->changements->map(fn (ChangementClasse $c) => [
            'date_effet' => $c->date_effet->format('Y-m-d'),
            'de' => $c->ancienneClasse->nom,
            'vers' => $c->nouvelleClasse->nom,
            'motif' => $c->motif,
        ])->values()->all();
    }

    /** @return array<string, mixed> */
    private static function presenterEleve(Eleve $eleve): array
    {
        return ['id' => $eleve->id, 'matricule' => $eleve->matricule, 'nom' => $eleve->nom, 'prenom' => $eleve->prenom, 'sexe' => $eleve->sexe];
    }
}
