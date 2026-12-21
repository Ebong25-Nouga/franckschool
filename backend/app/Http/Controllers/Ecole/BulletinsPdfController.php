<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Actions\GarderPdfBulletin;
use App\Domaines\Bulletins\Fichiers\PdfBulletin;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Bulletins\Pdf\FabriquerPdfBulletin;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Http\Controllers\Controller;
use App\Socle\Fichiers\TelechargementControle;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Bulletins en PDF (lot 4c, étape 3).
 *
 *  - GET bulletins/{bulletin}/pdf                       un élève (droit « bulletins ») ;
 *    un brouillon sort avec la mention « BROUILLON », pour relire avant de publier ;
 *  - GET bulletins/pdf?classe_id=&trimestre_id=&statut=  toute la classe, une page par élève ;
 *  - GET parent/eleves/{eleve}/bulletins/{bulletin}/pdf  le parent, version publiée seulement.
 */
class BulletinsPdfController extends Controller
{
    /** Au-delà, le PDF d'une classe coûterait trop cher en mémoire : on demande d'imprimer par élève. */
    public const PAGES_MAX = 100;

    public function __construct(
        private readonly FabriquerPdfBulletin $pdf,
        private readonly GarderPdfBulletin $garder,
        private readonly TelechargementControle $controle,
    ) {}

    public function telecharger(Request $request, Bulletin $bulletin): Response|StreamedResponse
    {
        if ($bulletin->statut === Bulletin::BROUILLON) {
            return $this->envoyer($this->pdf->fabriquer(collect([$bulletin]), brouillon: true), __('Brouillon').' - '.PdfBulletin::nom($bulletin));
        }

        $langue = app()->getLocale();

        return $this->controle->telecharger(new PdfBulletin($this->garder->pour($bulletin, $langue), $langue), $this->utilisateur($request));
    }

    public function classe(Request $request): Response
    {
        [$classe, $trimestre] = BulletinsController::classeEtTrimestre($request);
        $statut = $request->validate(
            ['statut' => ['nullable', 'in:'.Bulletin::BROUILLON.','.Bulletin::PUBLIE]],
            ['statut.in' => __('Choisissez les bulletins préparés ou publiés.')],
        )['statut'] ?? Bulletin::PUBLIE;

        $bulletins = Bulletin::where('classe_id', $classe->id)->where('periode_id', $trimestre->id)->where('statut', $statut)
            ->with(['inscription.eleve', 'classe', 'periode.annee', 'lignes'])->get()
            ->sortBy(fn (Bulletin $b) => $b->inscription->eleve->nomComplet())->values();

        if ($bulletins->count() > self::PAGES_MAX) {
            throw new ConflictHttpException(__('Cette classe a plus de :valeur bulletins : téléchargez-les élève par élève.', ['valeur' => self::PAGES_MAX]));
        }

        if ($bulletins->isEmpty()) {
            $mot = $statut === Bulletin::BROUILLON ? __('préparé') : __('publié');
            throw new ConflictHttpException(__('Aucun bulletin :mot pour la :nom au :libelle.', ['mot' => $mot, 'nom' => $classe->nom, 'libelle' => $trimestre->libelle]));
        }

        $nom = ($statut === Bulletin::BROUILLON ? __('Brouillons') : __('Bulletins'))." {$classe->nom} - {$trimestre->libelle}.pdf";

        return $this->envoyer($this->pdf->fabriquer($bulletins, $statut === Bulletin::BROUILLON), $nom);
    }

    public function parent(Request $request, Eleve $eleve, Bulletin $bulletin): StreamedResponse
    {
        $utilisateur = $this->utilisateur($request);

        if ($bulletin->inscription->eleve_id !== $eleve->id || ! $bulletin->estVisibleParLeParent($utilisateur)) {
            throw new NotFoundHttpException;
        }

        $langue = app()->getLocale();

        return $this->controle->telecharger(new PdfBulletin($this->garder->pour($bulletin, $langue), $langue), $utilisateur);
    }

    /** PDF fabriqué à la demande, jamais gardé (brouillons, classe entière). */
    private function envoyer(string $contenu, string $nom): Response
    {
        $simple = preg_replace('/[^A-Za-z0-9 ._-]/', '-', Str::ascii($nom)) ?? 'bulletin.pdf';

        return response($contenu, 200, [
            ...TelechargementControle::EN_TETES,
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => HeaderUtils::makeDisposition(HeaderUtils::DISPOSITION_ATTACHMENT, $nom, $simple),
        ]);
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new NotFoundHttpException;
    }
}
