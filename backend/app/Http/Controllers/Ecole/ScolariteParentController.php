<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Modeles\Recu;
use App\Domaines\Caisse\Pdf\FabriquerPdfRecu;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Espace parent : frais de l'année, ce qui est payé, le reste et les reçus de
 * SES enfants. Les prix viennent de l'administration : quand elle les change,
 * le parent voit tout de suite le nouveau reste. Tout autre élève : 404.
 */
class ScolariteParentController extends Controller
{
    /** Les enfants du parent connecté (lien vers l'espace parent ouvert), avec leur classe de l'année. */
    public function enfants(Request $request): JsonResponse
    {
        $utilisateur = $request->user();

        if (! $utilisateur instanceof Utilisateur) {
            throw new AccessDeniedHttpException;
        }

        $eleves = Eleve::whereHas('tuteurs', fn ($t) => $t->where('tuteurs.utilisateur_id', $utilisateur->id)
            ->where('eleve_tuteurs.acces_espace_parent', true))
            ->with(['inscriptions' => fn ($i) => $i->whereIn('statut', Inscription::STATUTS_EN_COURS)->latest('id')->with('classe')])
            ->orderBy('prenom')->get();
        // Pastille « à justifier » du menu parent (lot 9e-3).
        $aJustifier = AbsenceRetard::whereIn('inscription_id', $eleves->map(fn (Eleve $e) => $e->inscriptions->first()?->id)->filter())
            ->where('statut', 'non_justifiee')->groupBy('inscription_id')->selectRaw('inscription_id, COUNT(*) as total')->pluck('total', 'inscription_id');

        return response()->json(['data' => $eleves->map(fn (Eleve $e) => [
            'id' => $e->id, 'nom' => $e->nom, 'prenom' => $e->prenom,
            'classe' => $e->inscriptions->first()?->classe?->nom,
            'absences_a_justifier' => (int) ($aJustifier[$e->inscriptions->first()?->id] ?? 0),
        ])->values()->all()]);
    }

    public function situation(Request $request, Eleve $eleve): JsonResponse
    {
        $inscription = $this->inscription($request, $eleve);

        return response()->json(['data' => $inscription === null ? null : SituationEleve::pour($inscription)]);
    }

    public function recu(Request $request, Eleve $eleve, Recu $recu, FabriquerPdfRecu $pdf): Response
    {
        $this->inscription($request, $eleve);

        if ($recu->paiement->inscription->eleve_id !== $eleve->id) {
            throw new NotFoundHttpException;
        }

        return CaisseController::envoyerPdf($pdf->fabriquer($recu, compter: false), $recu->numero);
    }

    private function inscription(Request $request, Eleve $eleve): ?Inscription
    {
        $utilisateur = $request->user();

        if (! $utilisateur instanceof Utilisateur) {
            throw new AccessDeniedHttpException;
        }

        $estParent = $eleve->tuteurs()->where('tuteurs.utilisateur_id', $utilisateur->id)
            ->wherePivot('acces_espace_parent', true)->exists();

        if (! $estParent) {
            throw new NotFoundHttpException;
        }

        return $eleve->inscriptions()->whereIn('statut', Inscription::STATUTS_EN_COURS)->latest('id')->first();
    }
}
