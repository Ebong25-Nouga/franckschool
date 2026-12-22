<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\IA\ClientGemini;
use App\Domaines\IA\CompteurIA;
use App\Domaines\IA\Modeles\IaAcces;
use App\Domaines\IA\ReglagesIA;
use App\Domaines\Journal\Journaliser;
use App\Http\Controllers\Controller;
use App\Socle\Temps\HeureLocale;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Super Admin > IA (décision 112) : allumer ou éteindre, choisir les écoles
 * et leur nombre de demandes, voir combien elles en utilisent. La clé Gemini
 * n'est jamais affichée ni saisie ici : elle est dans le .env du serveur.
 */
class IaController extends Controller
{
    private const QUOTA_MAX = 500;

    public function __construct(private Journaliser $journal) {}

    public function voir(): JsonResponse
    {
        $acces = IaAcces::all()->keyBy('etablissement_id');
        $debutMois = HeureLocale::maintenant()->startOfMonth()->utc();
        $compter = fn (string $debut) => DB::table('ia_demandes')->where('statut', 'reussie')->where('created_at', '>=', $debut)
            ->groupBy('etablissement_id')->selectRaw('etablissement_id, COUNT(*) as total')->pluck('total', 'etablissement_id');
        $utilisees = ['jour' => $compter((string) CompteurIA::debut('jour')), 'semaine' => $compter((string) CompteurIA::debut('semaine')), 'mois' => $compter((string) $debutMois)];

        return response()->json(['data' => [
            'cle_presente' => ClientGemini::configure(),
            'active' => ReglagesIA::active(),
            'ecoles' => Etablissement::orderBy('nom')->get(['id', 'nom', 'ville'])->map(function (Etablissement $e) use ($acces, $utilisees) {
                $a = $acces->get($e->id);
                $periode = $a->periode ?? 'jour';

                return [
                    'id' => $e->id, 'nom' => $e->nom, 'ville' => $e->ville,
                    'actif' => $a->actif ?? false, 'quota' => $a->quota ?? IaAcces::QUOTA_PAR_DEFAUT, 'periode' => $periode,
                    'utilisees' => (int) ($utilisees[$periode][$e->id] ?? 0), 'mois' => (int) ($utilisees['mois'][$e->id] ?? 0),
                ];
            })->all(),
        ]]);
    }

    public function changer(Request $request): JsonResponse
    {
        $active = (bool) $request->validate(['active' => ['required', 'boolean']])['active'];
        $auteur = $this->auteur($request);

        DB::transaction(function () use ($active, $auteur) {
            ReglagesIA::changer($active, $auteur->id);
            $this->journal->ecrire($auteur, 'modification', 'Assistant IA', 'configuration_plateforme', null, $active ? 'Assistant IA allumé' : 'Assistant IA éteint pour toutes les écoles');
        });

        return $this->voir();
    }

    public function changerEcole(Request $request, Etablissement $etablissement): JsonResponse
    {
        $d = $request->validate([
            'actif' => ['required', 'boolean'],
            'quota' => ['required', 'integer', 'min:1', 'max:'.self::QUOTA_MAX],
            'periode' => ['required', Rule::in(IaAcces::PERIODES)],
        ]);
        $auteur = $this->auteur($request);

        DB::transaction(function () use ($d, $auteur, $etablissement) {
            IaAcces::updateOrCreate(['etablissement_id' => $etablissement->id], [...$d, 'modifie_par' => $auteur->id]);
            $this->journal->ecrire($auteur, 'modification', 'Assistant IA', 'etablissement', $etablissement->id,
                $etablissement->nom.' : assistant '.($d['actif'] ? "ouvert, {$d['quota']} demandes par {$d['periode']}" : 'fermé'));
        });

        return $this->voir();
    }

    private function auteur(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur ? $u : throw new AccessDeniedHttpException;
    }
}
