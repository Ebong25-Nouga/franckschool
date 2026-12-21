<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Actions\PreparerBulletins;
use App\Domaines\Bulletins\Actions\PublierBulletins;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Bulletins\Modeles\BulletinLigne;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Bulletins du trimestre côté école (lot 4c, étape 2, décision 082).
 *
 *  - GET  bulletins?classe_id=&trimestre_id=      état et liste (droit « bulletins ») ;
 *  - GET  bulletins/{bulletin}                     un bulletin et ses matières ;
 *  - POST bulletins/preparer                       brouillons (droit « bulletins ») ;
 *  - PUT  bulletins/{bulletin}/appreciation        professeur principal de la classe
 *                                                  ou droit « bulletins », brouillon seulement ;
 *  - POST bulletins/publier                        droit « bulletins.publier » (direction).
 */
class BulletinsController extends Controller
{
    public function lister(Request $request): JsonResponse
    {
        [$classe, $trimestre] = self::classeEtTrimestre($request);
        $bulletins = Bulletin::where('classe_id', $classe->id)->where('periode_id', $trimestre->id)
            ->whereIn('statut', [Bulletin::BROUILLON, Bulletin::PUBLIE])
            ->with('inscription.eleve')->orderBy('rang')->orderBy('id')->get();

        return response()->json([
            'classe' => ['id' => $classe->id, 'nom' => $classe->nom],
            'trimestre' => ['id' => $trimestre->id, 'numero' => $trimestre->numero, 'libelle' => $trimestre->libelle],
            'brouillons' => $bulletins->where('statut', Bulletin::BROUILLON)->count(),
            'publies' => $bulletins->where('statut', Bulletin::PUBLIE)->count(),
            'data' => $bulletins->map(fn (Bulletin $b) => self::resume($b))->values()->all(),
        ]);
    }

    public function afficher(Bulletin $bulletin): JsonResponse
    {
        return response()->json(['data' => self::detail($bulletin)]);
    }

    public function preparer(Request $request, PreparerBulletins $action): JsonResponse
    {
        [$classe, $trimestre] = self::classeEtTrimestre($request);
        $nombre = $action->executer($classe, $trimestre, $this->utilisateur($request));

        return response()->json(['message' => __(':nombre bulletins préparés. Vérifiez les appréciations, puis publiez.', ['nombre' => $nombre]), 'nombre' => $nombre]);
    }

    public function appreciation(Request $request, Bulletin $bulletin): JsonResponse
    {
        $utilisateur = $this->utilisateur($request);
        $bulletin->loadMissing('classe.professeurPrincipal');
        $estProfesseurPrincipal = $bulletin->classe->professeurPrincipal?->utilisateur_id === $utilisateur->id;

        if (! $estProfesseurPrincipal && ! $utilisateur->aLaPermission('bulletins', $bulletin->etablissement_id)) {
            throw new AccessDeniedHttpException(__('Seul le professeur principal de la classe peut changer l\'appréciation.'));
        }

        if ($bulletin->classe->trashed()) {
            throw new ConflictHttpException(__('Cette classe est à la corbeille : ses bulletins ne changent plus.'));
        }

        $donnees = $request->validate(
            ['appreciation' => ['required', 'string', 'max:'.Bulletin::APPRECIATION_MAX]],
            ['appreciation.required' => 'Écrivez l\'appréciation.', 'appreciation.max' => 'L\'appréciation est trop longue (255 caractères au plus).'],
        );

        // Verrou du bulletin : une publication au même moment ne laisse pas changer un bulletin publié.
        $bulletin = DB::transaction(function () use ($bulletin, $donnees, $utilisateur) {
            $verrouille = Bulletin::whereKey($bulletin->id)->lockForUpdate()->firstOrFail();

            if ($verrouille->statut !== Bulletin::BROUILLON) {
                throw new ConflictHttpException(__('Ce bulletin est déjà publié : son appréciation ne change plus.'));
            }

            $verrouille->forceFill(['appreciation' => trim($donnees['appreciation']), 'appreciation_par' => $utilisateur->id])->save();

            return $verrouille;
        });

        return response()->json(['message' => __('Appréciation enregistrée.'), 'data' => self::resume($bulletin)]);
    }

    public function publier(Request $request, PublierBulletins $action): JsonResponse
    {
        [$classe, $trimestre] = self::classeEtTrimestre($request);
        $nombre = $action->executer($classe, $trimestre, $this->utilisateur($request));

        return response()->json(['message' => __(':nombre bulletins publiés. Les parents peuvent les voir.', ['nombre' => $nombre]), 'nombre' => $nombre]);
    }

    /** @return array<string, mixed> */
    public static function resume(Bulletin $bulletin): array
    {
        $eleve = $bulletin->inscription->eleve;

        return [
            'id' => $bulletin->id, 'version' => $bulletin->version, 'statut' => $bulletin->statut,
            'eleve' => ['id' => $eleve->id, 'nom' => $eleve->nom, 'prenom' => $eleve->prenom, 'matricule' => $eleve->matricule],
            'moyenne_generale' => $bulletin->moyenne_generale, 'rang' => $bulletin->rang, 'ex_aequo' => $bulletin->ex_aequo,
            'effectif_classe' => $bulletin->effectif_classe, 'appreciation' => $bulletin->appreciation,
            'publie_at' => $bulletin->publie_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    public static function detail(Bulletin $bulletin): array
    {
        $bulletin->loadMissing(['inscription.eleve', 'classe', 'periode', 'lignes']);

        return [
            ...self::resume($bulletin),
            'classe' => ['id' => $bulletin->classe->id, 'nom' => $bulletin->classe->nom],
            'trimestre' => ['id' => $bulletin->periode->id, 'numero' => $bulletin->periode->numero, 'libelle' => $bulletin->periode->libelle],
            'classe_chiffres' => [
                'moyenne' => $bulletin->moyenne_classe, 'premier' => $bulletin->moyenne_premier,
                'dernier' => $bulletin->moyenne_dernier, 'taux_reussite' => $bulletin->taux_reussite,
            ],
            'total_coefficients' => $bulletin->total_coefficients,
            // 3e trimestre : T1, T2, T3, moyenne et rang de l'année, décision du conseil.
            'annuel' => $bulletin->moyennes_trimestres === null ? null : [
                'trimestres' => $bulletin->moyennes_trimestres, 'moyenne' => $bulletin->moyenne_annuelle,
                'rang' => $bulletin->rang_annuel, 'decision' => $bulletin->decision,
                'decision_libelle' => Bulletin::LIBELLES_DECISION[$bulletin->decision] ?? null,
            ],
            'lignes' => $bulletin->lignes->map(fn (BulletinLigne $l) => [
                'matiere' => $l->matiere_nom, 'professeur' => $l->professeur_nom, 'groupe' => $l->groupe,
                'coefficient' => $l->coefficient, 'sequences' => $l->notes_sequences, 'moyenne' => $l->moyenne,
                'total' => $l->total_pondere, 'rang' => $l->rang_matiere, 'moyenne_classe' => $l->moyenne_classe,
                'min' => $l->note_min, 'max' => $l->note_max,
            ])->values()->all(),
        ];
    }

    /** @return array{0: Classe, 1: PeriodeScolaire} */
    public static function classeEtTrimestre(Request $request): array
    {
        $donnees = $request->validate(
            ['classe_id' => ['required', 'integer'], 'trimestre_id' => ['required', 'integer']],
            ['classe_id.required' => 'Choisissez une classe.', 'trimestre_id.required' => 'Choisissez un trimestre.'],
        );
        $classe = Classe::find($donnees['classe_id']) ?? throw ValidationException::withMessages(['classe_id' => __('Choisissez une classe.')]);
        $trimestre = PeriodeScolaire::find($donnees['trimestre_id']) ?? throw ValidationException::withMessages(['trimestre_id' => __('Choisissez un trimestre.')]);
        PreparerBulletins::verifierTrimestre($classe, $trimestre);

        return [$classe, $trimestre];
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }
}
