<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Paiement en ligne vu par le Super Admin (décision 099).
 *
 * Chaque école colle elle-même ses clés Nelsius (Direction > Paramètres).
 * Ici, Franck School voit qui est prêt et peut mettre en pause une école,
 * ou toutes, le jour où il travaille sur le paiement en ligne.
 *  - une pause n'efface jamais les clés ;
 *  - les paiements déjà lancés sont quand même confirmés pendant la pause ;
 *  - chaque pause et chaque reprise est notée au journal de la plateforme.
 */
class PaiementsEnLigneController extends Controller
{
    private const SANS_CLES = ['configure' => false, 'bloque' => false, 'bloque_a' => null, 'mode' => null, 'fin_cle' => null];

    public function __construct(private Journaliser $journal, private EcoleCourante $ecole) {}

    public function lister(): JsonResponse
    {
        $parametres = $this->ecole->sansFiltre(fn () => ParametresEtablissement::get()->keyBy('etablissement_id'));

        $ecoles = Etablissement::orderBy('nom')->get()->map(
            fn (Etablissement $e) => $this->ligne($e, $parametres->get($e->id)?->resumeNelsius() ?? self::SANS_CLES)
        );

        return response()->json(['data' => $ecoles->values()]);
    }

    public function bloquer(Request $request, Etablissement $etablissement): JsonResponse
    {
        return $this->changer($request, $etablissement, true);
    }

    public function debloquer(Request $request, Etablissement $etablissement): JsonResponse
    {
        return $this->changer($request, $etablissement, false);
    }

    // shortcut: la pause « toutes » touche les écoles existantes ; une école ouverte ensuite n'est pas en pause
    // (elle n'a de toute façon pas encore de clés). Passer à un drapeau global si cela devient gênant.
    public function bloquerTout(Request $request): JsonResponse
    {
        return $this->changerTout($request, true);
    }

    public function debloquerTout(Request $request): JsonResponse
    {
        return $this->changerTout($request, false);
    }

    private function changer(Request $request, Etablissement $etablissement, bool $bloquer): JsonResponse
    {
        $auteur = $this->utilisateur($request);

        $resume = DB::transaction(function () use ($etablissement, $bloquer, $auteur) {
            [$change, $resume] = $this->ecole->dans($etablissement->id, function () use ($bloquer) {
                $parametres = ParametresEtablissement::lockForUpdate()->firstOrFail();
                $change = $parametres->paiementEnLigneBloque() !== $bloquer;
                if ($change) {
                    $parametres->forceFill(['nelsius_bloque_a' => $bloquer ? now() : null])->save();
                }

                return [$change, $parametres->resumeNelsius()];
            });

            if ($change) {
                $this->journal->ecrire($auteur, 'modification', 'Paiement en ligne', 'etablissement', $etablissement->id,
                    "Paiement en ligne de {$etablissement->nom} ".($bloquer ? 'mis en pause' : 'repris').' par Franck School');
            }

            return $resume;
        });

        return response()->json(['data' => $this->ligne($etablissement, $resume)]);
    }

    private function changerTout(Request $request, bool $bloquer): JsonResponse
    {
        $auteur = $this->utilisateur($request);

        $nombre = DB::transaction(function () use ($bloquer, $auteur) {
            $nombre = $this->ecole->sansFiltre(fn () => ParametresEtablissement::query()
                ->when($bloquer, fn ($q) => $q->whereNull('nelsius_bloque_a'), fn ($q) => $q->whereNotNull('nelsius_bloque_a'))
                ->update(['nelsius_bloque_a' => $bloquer ? now() : null]));

            if ($nombre > 0) {
                $this->journal->ecrire($auteur, 'modification', 'Paiement en ligne', 'etablissement', null,
                    ($bloquer ? 'Paiement en ligne mis en pause' : 'Paiement en ligne repris')." pour toutes les écoles ({$nombre} changée(s)) par Franck School");
            }

            return $nombre;
        });

        return response()->json(['data' => ['changees' => $nombre]]);
    }

    /**
     * @param  array<string, mixed>  $resume
     * @return array<string, mixed>
     */
    private function ligne(Etablissement $e, array $resume): array
    {
        return ['id' => $e->id, 'nom' => $e->nom, 'statut' => $e->statut] + $resume;
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur ? $u : throw new AccessDeniedHttpException;
    }
}
