<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Http\Controllers\Controller;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Page « Anciennes années » (décision 074) : les années archivées de l'école,
 * en LECTURE SEULE. Droit « eleves » (noms, matricules et décisions).
 *
 * Taux de réussite = admis ÷ élèves qui ont reçu une décision de fin d'année.
 * Moyenne annuelle (lot 4) et recettes (lot 5) : null tant que ces lots
 * n'existent pas.
 */
class AnciennesAnneesController extends Controller
{
    private const STATUT = 'archivee';

    public function lister(): JsonResponse
    {
        $annees = AnneeScolaire::where('statut', self::STATUT)->orderByDesc('date_debut')->get();
        $chiffres = self::chiffres($annees->pluck('id')->all());

        return response()->json([
            'data' => $annees->map(fn (AnneeScolaire $a) => self::presenterAnnee($a, $chiffres->get($a->id)))->values()->all(),
        ]);
    }

    public function afficher(Request $request, AnneeScolaire $annee): JsonResponse
    {
        if ($annee->statut !== self::STATUT) {
            throw new NotFoundHttpException;
        }

        $filtres = $request->validate(['recherche' => ['sometimes', 'nullable', 'string', 'max:80']], [
            'recherche.max' => 'Recherche : 80 caractères au plus.',
        ]);

        $inscriptions = Inscription::where('annee_scolaire_id', $annee->id)
            ->when($filtres['recherche'] ?? null, function (Builder $requete, string $texte) {
                $motif = '%'.addcslashes(trim($texte), '%_\\').'%';
                $requete->whereHas('eleve', fn (Builder $eleve) => $eleve->withTrashed()->where(
                    fn (Builder $ou) => $ou->where('nom', 'like', $motif)->orWhere('prenom', 'like', $motif)->orWhere('matricule', 'like', $motif)
                ));
            })
            ->with(['eleve' => fn ($eleve) => $eleve->withTrashed(), 'classe'])
            ->get();

        $suivantes = self::inscriptionsAnneeSuivante($annee, $inscriptions->pluck('eleve_id')->all());

        return response()->json(['data' => [
            'annee' => self::presenterAnnee($annee, self::chiffres([$annee->id])->get($annee->id)),
            'eleves' => $inscriptions
                ->sortBy([fn (Inscription $a, Inscription $b) => strnatcasecmp($a->classe->nom, $b->classe->nom), ['eleve.nom', 'asc'], ['eleve.prenom', 'asc']])
                ->map(fn (Inscription $i) => self::presenterEleve($i, $suivantes->get($i->eleve_id)))
                ->values()->all(),
        ]]);
    }

    /**
     * Effectif, élèves avec décision et admis, par année, en une requête.
     *
     * @param  list<int>  $anneeIds
     * @return Collection<int, object{effectif: int, avec_decision: int, admis: int}>
     */
    private static function chiffres(array $anneeIds): Collection
    {
        return Inscription::whereIn('annee_scolaire_id', $anneeIds)
            ->selectRaw('annee_scolaire_id, COUNT(*) AS effectif, COUNT(decision_fin_annee) AS avec_decision, SUM(CASE WHEN decision_fin_annee = ? THEN 1 ELSE 0 END) AS admis', ['admis'])
            ->groupBy('annee_scolaire_id')
            ->toBase()->get()
            ->keyBy('annee_scolaire_id');
    }

    /**
     * Inscriptions des mêmes élèves l'année qui suit (réinscription).
     *
     * @param  list<int>  $eleveIds
     * @return Collection<int, Inscription>
     */
    private static function inscriptionsAnneeSuivante(AnneeScolaire $annee, array $eleveIds): Collection
    {
        $suivante = AnneeScolaire::where('date_debut', '>', $annee->date_debut)->orderBy('date_debut')->first();

        if ($suivante === null || $eleveIds === []) {
            return collect();
        }

        return Inscription::where('annee_scolaire_id', $suivante->id)->whereIn('eleve_id', $eleveIds)
            ->with('classe')->get()->keyBy('eleve_id');
    }

    /** @return array<string, mixed> */
    private static function presenterAnnee(AnneeScolaire $annee, ?object $chiffres): array
    {
        $avecDecision = (int) ($chiffres->avec_decision ?? 0);
        $admis = (int) ($chiffres->admis ?? 0);

        return [
            'id' => $annee->id,
            'libelle' => $annee->libelle,
            'date_debut' => $annee->date_debut->format('Y-m-d'),
            'date_fin' => $annee->date_fin->format('Y-m-d'),
            'effectif' => (int) ($chiffres->effectif ?? 0),
            'avec_decision' => $avecDecision,
            'admis' => $admis,
            'taux_reussite' => $avecDecision === 0 ? null : round($admis * 100 / $avecDecision, 1),
            'recettes' => null,
        ];
    }

    /** @return array<string, mixed> */
    private static function presenterEleve(Inscription $inscription, ?Inscription $suivante): array
    {
        return [
            'eleve_id' => $inscription->eleve_id,
            'matricule' => $inscription->eleve->matricule,
            'nom' => $inscription->eleve->nom,
            'prenom' => $inscription->eleve->prenom,
            'classe' => $inscription->classe->nom,
            'statut' => $inscription->statut,
            'decision' => $inscription->decision_fin_annee,
            'moyenne' => null,
            'reinscrit' => $suivante !== null,
            'classe_suivante' => $suivante?->classe->nom,
        ];
    }
}
