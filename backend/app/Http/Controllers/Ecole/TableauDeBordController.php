<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Caisse\Modeles\ClotureCaisse;
use App\Domaines\Caisse\Modeles\DemandeRemboursement;
use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Evaluations\Actions\ListerReleves;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Temps\HeureLocale;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Lot 9e-3 : chiffres des accueils direction et secrétariat. Une partie vaut
 * null quand la personne n'a pas le droit qui va avec (ex. : les finances
 * sans « caisse » ni « journal.voir »).
 */
class TableauDeBordController extends Controller
{
    private const JOURS_RECETTES = 7;

    private const JOURS_STATISTIQUES = 14;

    private const DERNIERES_OPERATIONS = 5;

    public function __construct(private DroitsEffectifs $droits, private EcoleCourante $ecole) {}

    public function resume(Request $request, ListerReleves $releves): JsonResponse
    {
        /** @var Utilisateur $moi */
        $moi = $request->user();
        $peut = fn (string ...$codes) => collect($codes)->contains(fn (string $c) => $this->droits->aLaPermission($moi, $c, $this->ecole->id()));
        $annee = AnneeScolaire::where('statut', 'active')->first();
        $inscrits = $annee === null ? collect() : Inscription::where('annee_scolaire_id', $annee->id)
            ->whereIn('statut', Inscription::STATUTS_EN_COURS)->whereHas('eleve')->with('classe:id,niveau_id')->get();
        $direction = $peut('journal.voir');
        $sequences = $annee === null ? collect() : PeriodeScolaire::where('annee_scolaire_id', $annee->id)->where('type', 'sequence')->orderBy('numero')->get();
        $enCours = $this->sequenceEnCours($sequences);
        // État de chaque relevé (matière) de la séquence en cours : une seule fois pour toute la page.
        $etats = $annee === null || $enCours === null ? collect() : collect($releves->pour(
            Matiere::whereHas('classe', fn ($q) => $q->where('annee_scolaire_id', $annee->id))->with('classe')->get(), $enCours,
        ))->pluck('etat');

        return response()->json(['data' => [
            'eleves' => $this->eleves($annee, $inscrits),
            'personnel' => $direction ? $this->personnel() : null,
            'finances' => $peut('caisse', 'journal.voir') ? $this->finances($annee, $inscrits) : null,
            'annee' => $annee === null ? null : [
                'libelle' => $annee->libelle,
                'sequences' => $sequences->map(fn (PeriodeScolaire $s) => ['numero' => $s->numero, 'debut' => $s->date_debut?->toDateString(), 'fin' => $s->date_fin?->toDateString()])->values()->all(),
                'sequence_en_cours' => $enCours?->numero,
                'saisie' => $etats->isEmpty() ? 0 : (int) round($etats->filter(fn ($e) => in_array($e, ['soumise', 'validee'], true))->count() * 100 / $etats->count()),
            ],
            'a_decider' => $direction ? $this->aDecider($annee, $peut, $etats) : null,
            'a_faire' => [
                'absences_jour' => $peut('absences', 'journal.voir') ? AbsenceRetard::whereIn('inscription_id', $inscrits->modelKeys())
                    ->where('date_absence', HeureLocale::aujourdhui())->get(['type'])->countBy('type')->all() + ['absence' => 0, 'retard' => 0] : null,
                'absences_non_justifiees' => $peut('absences', 'journal.voir') ? AbsenceRetard::where('statut', '!=', 'justifiee')
                    ->whereIn('inscription_id', $inscrits->modelKeys())->count() : null,
                'remboursements_a_executer' => $peut('remboursements') ? DemandeRemboursement::where('statut', 'approuvee')->count() : null,
            ],
            'activite' => $direction ? $this->activite() : null,
        ]]);
    }

    /** @param Collection<int, Inscription> $inscrits */
    private function eleves(?AnneeScolaire $annee, Collection $inscrits): array
    {
        $classes = $annee === null ? collect() : Classe::where('annee_scolaire_id', $annee->id)->orderBy('nom')->get(['id', 'nom']);
        $parClasse = $inscrits->countBy('classe_id');

        return [
            'total' => $inscrits->count(),
            'nouveaux' => $inscrits->where('statut_eleve', 'nouveau')->count(),
            'anciens' => $inscrits->where('statut_eleve', 'ancien')->count(),
            'redoublants' => $inscrits->where('statut_eleve', 'redoublant')->count(),
            'classes' => $classes->count(),
            'par_classe' => $classes->map(fn (Classe $c) => ['id' => $c->id, 'nom' => $c->nom, 'effectif' => (int) ($parClasse[$c->id] ?? 0)])->values()->all(),
        ];
    }

    private function personnel(): array
    {
        $profs = Professeur::where('statut', 'actif')->get(['type_contrat']);
        $secretaires = DB::table('utilisateur_roles')->join('roles', 'roles.id', '=', 'utilisateur_roles.role_id')
            ->join('utilisateurs', 'utilisateurs.id', '=', 'utilisateur_roles.utilisateur_id')
            ->where('utilisateur_roles.etablissement_id', $this->ecole->id())->where('roles.code', 'secretaire')
            ->whereNull('utilisateurs.deleted_at')->distinct()->pluck('utilisateurs.statut', 'utilisateurs.id');

        return [
            'enseignants' => $profs->count(),
            'permanents' => $profs->where('type_contrat', 'permanent')->count(),
            'vacataires' => $profs->where('type_contrat', 'vacataire')->count(),
            'secretaires' => $secretaires->count(),
            'secretaires_actives' => $secretaires->filter(fn ($s) => $s === 'actif')->count(),
        ];
    }

    /** @param Collection<int, Inscription> $inscrits */
    private function finances(?AnneeScolaire $annee, Collection $inscrits): array
    {
        $attendu = 0;
        $paye = 0;
        $impayes = 0;
        foreach ($this->scolarite($annee, $inscrits) as [$total, $verse]) {
            $attendu += $total;
            $paye += $verse;
            $impayes += $verse < $total ? 1 : 0;
        }

        $aujourdhui = HeureLocale::aujourdhui();
        $jours = collect(range(self::JOURS_RECETTES - 1, 0))->map(fn (int $n) => HeureLocale::maintenant()->subDays($n)->toDateString());
        $recettes = $jours->map(fn (string $d) => ['date' => $d, 'montant' => $this->total('recette', ...HeureLocale::bornesJournee($d))])->values()->all();
        $debutMois = HeureLocale::bornesJournee(substr($aujourdhui, 0, 8).'01')[0];

        return [
            'attendu' => $attendu,
            'paye' => $paye,
            'reste' => max(0, $attendu - $paye),
            'recouvrement' => $attendu > 0 ? (int) round($paye * 100 / $attendu) : 0,
            'impayes' => $impayes,
            'encaisse_jour' => end($recettes)['montant'],
            'recettes_7j' => $recettes,
            'encaisse_mois' => $this->total('recette', $debutMois, HeureLocale::bornesJournee($aujourdhui)[1]),
            'depenses_mois' => $this->total('depense', $debutMois, HeureLocale::bornesJournee($aujourdhui)[1]),
            'cloture_jour' => ClotureCaisse::whereBetween('created_at', HeureLocale::bornesJournee($aujourdhui))->exists(),
        ];
    }

    /**
     * Scolarité attendue et versée (moins l'argent déjà rendu) pour chaque inscription.
     *
     * @param  Collection<int, Inscription>  $inscrits
     * @return array<int, array{0: int, 1: int}> [attendu, versé] rangés par id d'inscription
     */
    private function scolarite(?AnneeScolaire $annee, Collection $inscrits): array
    {
        $frais = $annee === null ? collect() : FraisScolaire::where('annee_scolaire_id', $annee->id)->where('type', 'scolarite')->get()->keyBy('niveau_id');
        $paiements = $frais->isEmpty() ? collect() : Paiement::valides()->whereIn('inscription_id', $inscrits->modelKeys())
            ->whereIn('frais_scolaire_id', $frais->modelKeys())->get(['id', 'inscription_id', 'montant']);
        $rendus = SituationEleve::rendusParPaiement($paiements->modelKeys());
        $payes = $paiements->groupBy('inscription_id')->map(fn ($l) => (int) $l->sum('montant') - (int) $l->sum(fn (Paiement $p) => $rendus[$p->id] ?? 0));

        return $inscrits->mapWithKeys(fn (Inscription $i) => [$i->id => [
            (int) ($frais->get($i->classe?->niveau_id)?->montant_total ?? 0), (int) ($payes[$i->id] ?? 0),
        ]])->all();
    }

    /**
     * Page « Statistiques » (direction et secrétariat) : effectifs filles/garçons, statuts,
     * absences par classe, et — avec un droit d'argent — recouvrement par classe et
     * recettes/dépenses des 14 derniers jours.
     */
    public function statistiques(Request $request): JsonResponse
    {
        /** @var Utilisateur $moi */
        $moi = $request->user();
        $argent = collect(['caisse', 'depenses', 'journal.voir'])->contains(fn (string $c) => $this->droits->aLaPermission($moi, $c, $this->ecole->id()));
        $annee = AnneeScolaire::where('statut', 'active')->first();
        $inscrits = $annee === null ? collect() : Inscription::where('annee_scolaire_id', $annee->id)
            ->whereIn('statut', Inscription::STATUTS_EN_COURS)->whereHas('eleve')->with(['classe:id,niveau_id', 'eleve:id,sexe'])->get();
        $classes = $annee === null ? collect() : Classe::where('annee_scolaire_id', $annee->id)->orderBy('nom')->get(['id', 'nom']);
        $absences = AbsenceRetard::whereIn('inscription_id', $inscrits->modelKeys())->get(['inscription_id'])->countBy('inscription_id');
        $scolarite = $argent ? $this->scolarite($annee, $inscrits) : [];

        $parClasse = $classes->map(function (Classe $c) use ($inscrits, $absences, $scolarite, $argent) {
            $liste = $inscrits->where('classe_id', $c->id);
            $attendu = $liste->sum(fn (Inscription $i) => $scolarite[$i->id][0] ?? 0);

            return [
                'classe' => $c->nom,
                'filles' => $liste->filter(fn (Inscription $i) => $i->eleve->sexe === 'F')->count(),
                'garcons' => $liste->filter(fn (Inscription $i) => $i->eleve->sexe === 'M')->count(),
                'absences' => $liste->sum(fn (Inscription $i) => $absences[$i->id] ?? 0),
                'recouvrement' => $argent ? ($attendu > 0 ? (int) round($liste->sum(fn (Inscription $i) => $scolarite[$i->id][1] ?? 0) * 100 / $attendu) : 0) : null,
            ];
        });
        $jours = collect(range(self::JOURS_STATISTIQUES - 1, 0))->map(fn (int $n) => HeureLocale::maintenant()->subDays($n)->toDateString());

        return response()->json(['data' => [
            'annee' => $annee?->libelle,
            'par_classe' => $parClasse->values()->all(),
            'statuts' => ['nouveau' => $inscrits->where('statut_eleve', 'nouveau')->count(), 'ancien' => $inscrits->where('statut_eleve', 'ancien')->count(), 'redoublant' => $inscrits->where('statut_eleve', 'redoublant')->count()],
            'jours' => $argent ? $jours->map(fn (string $d) => [
                'date' => $d, 'recettes' => $this->total('recette', ...HeureLocale::bornesJournee($d)), 'depenses' => $this->total('depense', ...HeureLocale::bornesJournee($d)),
            ])->values()->all() : null,
        ]]);
    }

    private function total(string $type, \DateTimeInterface $debut, \DateTimeInterface $fin): int
    {
        return (int) Transaction::where('type', $type)->where('statut', 'validee')
            ->where('created_at', '>=', $debut)->where('created_at', '<', $fin)->sum('montant');
    }

    /** La séquence du jour, sinon la dernière commencée, sinon la première. */
    private function sequenceEnCours(Collection $sequences): ?PeriodeScolaire
    {
        $jour = HeureLocale::aujourdhui();

        return $sequences->last(fn (PeriodeScolaire $s) => $s->date_debut?->toDateString() <= $jour) ?? $sequences->first();
    }

    /**
     * @param  callable(string...): bool  $peut
     * @param  Collection<int, string>  $etats  état des relevés de la séquence en cours
     */
    private function aDecider(?AnneeScolaire $annee, callable $peut, Collection $etats): array
    {
        return [
            'notes' => $peut('notes.valider') ? $etats->filter(fn ($e) => $e === 'soumise')->count() : 0,
            'classes_a_publier' => $annee === null || ! $peut('bulletins.publier') ? [] : Classe::where('annee_scolaire_id', $annee->id)
                ->whereIn('id', Bulletin::where('statut', 'brouillon')->select('classe_id'))->orderBy('nom')->pluck('nom')->all(),
            'remboursements' => $peut('remboursements.approuver') ? DemandeRemboursement::where('statut', 'en_attente')->count() : 0,
            'ecarts' => ClotureCaisse::where('ecart', '!=', 0)->whereNull('controle_le')->count(),
        ];
    }

    private function activite(): array
    {
        [$debut, $fin] = HeureLocale::bornesJournee(HeureLocale::aujourdhui());
        $jour = JournalActivite::where('created_at', '>=', $debut)->where('created_at', '<', $fin)->get();
        $noms = Utilisateur::whereIn('id', $jour->pluck('utilisateur_id')->filter()->unique())->get(['id', 'nom', 'prenom'])
            ->mapWithKeys(fn (Utilisateur $u) => [$u->id => trim($u->prenom.' '.$u->nom)]);

        return $jour->groupBy('utilisateur_id')->map(fn ($ops, $id) => [
            'nom' => $noms[$id] ?? 'Système',
            'operations_jour' => $ops->count(),
            'resume' => $ops->countBy('action')->map(fn (int $n, string $a) => "$n ".str_replace('_', ' ', $a))->values()->implode(' · '),
            'dernieres' => $ops->sortByDesc('id')->take(self::DERNIERES_OPERATIONS)->map(fn (JournalActivite $j) => [
                'heure' => HeureLocale::versLocal($j->created_at)->format('H:i'), 'description' => $j->description,
            ])->values()->all(),
        ])->sortByDesc('operations_jour')->values()->all();
    }
}
