<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Actions\FixerFrais;
use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Page « Frais de scolarité » (étape 5a, décision 084).
 *
 * - Lire : l'administration (« frais.gerer ») et la secrétaire (« caisse »),
 *   qui voit les prix en lecture seule.
 * - Changer : l'administration seulement. Chaque changement laisse une ligne
 *   de journal (avant → après, motif), montrée dans l'historique du niveau.
 */
class FraisController extends Controller
{
    private const LIGNES_HISTORIQUE = 10;

    public function __construct(private EcoleCourante $ecole, private DroitsEffectifs $droits) {}

    public function lister(Request $request): JsonResponse
    {
        $filtres = $request->validate(['annee_scolaire_id' => ['sometimes', 'integer']]);
        $annee = isset($filtres['annee_scolaire_id'])
            ? AnneeScolaire::findOrFail($filtres['annee_scolaire_id'])
            : AnneeScolaire::where('statut', 'active')->first();

        if ($annee === null) {
            return response()->json(['data' => [], 'annee' => null, 'peut_modifier' => false]);
        }

        $frais = FraisScolaire::where('annee_scolaire_id', $annee->id)->where('type', 'scolarite')
            ->with('echeances', 'auteur')->get()->keyBy('niveau_id');
        $historiques = JournalActivite::where('etablissement_id', $this->ecole->id())
            ->where('sujet_type', 'frais_scolaire')->whereIn('sujet_id', $frais->pluck('id'))
            ->with('auteur')->latest('id')->limit(self::LIGNES_HISTORIQUE * max(1, $frais->count()))->get()->groupBy('sujet_id');

        $niveaux = Niveau::pourLEcole(Etablissement::whereKey($this->ecole->id())->firstOrFail())
            ->where('actif', true)->orderBy('sous_systeme')->orderBy('enseignement')->orderBy('ordre')->get();

        return response()->json([
            'data' => $niveaux->map(fn (Niveau $n) => self::presenter($n, $frais->get($n->id),
                $frais->has($n->id) ? $historiques->get($frais[$n->id]->id, collect())->take(self::LIGNES_HISTORIQUE)->all() : []))->values()->all(),
            'annee' => ['id' => $annee->id, 'libelle' => $annee->libelle, 'modifiable' => $annee->estModifiable()],
            'peut_modifier' => $this->droits->aLaPermission($this->utilisateur($request), 'frais.gerer', $this->ecole->id()),
        ]);
    }

    public function fixer(Request $request, Niveau $niveau, FixerFrais $action): JsonResponse
    {
        $donnees = $request->validate([
            'annee_scolaire_id' => ['required', 'integer'],
            'total' => ['required', 'integer', 'min:1', 'max:100000000'],
            'tranches' => ['required', 'array', 'min:1', 'max:12'],
            'tranches.*.libelle' => ['required', 'string', 'max:60'],
            'tranches.*.montant' => ['required', 'integer', 'min:1', 'max:100000000'],
            'tranches.*.date_limite' => ['required', 'date_format:Y-m-d'],
            'motif' => ['sometimes', 'nullable', 'string', 'max:200'],
        ], [
            'total.min' => 'Indiquez le prix de l\'année.',
            'tranches.*.libelle.required' => 'Chaque tranche a besoin d\'un nom.',
            'tranches.*.montant.min' => 'Chaque tranche a besoin d\'un montant.',
        ]);

        $ecole = Etablissement::whereKey($this->ecole->id())->firstOrFail();

        if (! Niveau::pourLEcole($ecole)->whereKey($niveau->id)->exists()) {
            throw new NotFoundHttpException;
        }

        $annee = AnneeScolaire::findOrFail($donnees['annee_scolaire_id']);

        if (! $annee->estModifiable()) {
            abort(409, __('Cette année est archivée : ses frais ne changent plus.'));
        }

        $tranches = array_map(fn (array $t) => [
            'libelle' => (string) $t['libelle'], 'montant' => (int) $t['montant'], 'date_limite' => (string) $t['date_limite'],
        ], array_values($donnees['tranches']));

        $frais = $action->executer($this->utilisateur($request), $annee, $niveau, (int) $donnees['total'], $tranches, $donnees['motif'] ?? null);
        $frais->load('echeances', 'auteur');
        $historique = JournalActivite::where('etablissement_id', $this->ecole->id())
            ->where('sujet_type', 'frais_scolaire')->where('sujet_id', $frais->id)
            ->with('auteur')->latest('id')->limit(self::LIGNES_HISTORIQUE)->get()->all();

        return response()->json(['data' => self::presenter($niveau, $frais, $historique)]);
    }

    /**
     * @param  list<JournalActivite>  $historique
     * @return array<string, mixed>
     */
    private static function presenter(Niveau $niveau, ?FraisScolaire $frais, array $historique): array
    {
        return [
            'niveau' => ['id' => $niveau->id, 'libelle' => $niveau->libelle],
            'frais' => $frais === null ? null : [
                'id' => $frais->id,
                'total' => $frais->montant_total,
                'tranches' => $frais->tranches(),
                'modifie_le' => $frais->updated_at?->toIso8601String(),
                'modifie_par' => $frais->auteur?->nomComplet(),
            ],
            'historique' => array_map(fn (JournalActivite $l) => [
                'quand' => $l->created_at->toIso8601String(),
                'par' => $l->auteur?->nomComplet(),
                'total_avant' => $l->proprietes['avant']['total'] ?? null,
                'total_apres' => $l->proprietes['apres']['total'] ?? null,
                'tranches_avant' => count($l->proprietes['avant']['tranches'] ?? []),
                'tranches_apres' => count($l->proprietes['apres']['tranches'] ?? []),
                'motif' => $l->proprietes['motif'] ?? null,
            ], $historique),
        ];
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }
}
