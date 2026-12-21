<?php

namespace App\Domaines\Bulletins\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Calcul\CalculerMoyennes;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Bulletins\Modeles\BulletinLigne;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Préparer les bulletins d'une classe pour un trimestre (lot 4c, étape 2).
 *
 * Exemple : la secrétaire choisit « 4e A, 1er trimestre ». Si un relevé manque,
 * la réponse le nomme (« Mathématiques, Séquence 2 : relevé pas encore validé »).
 * Sinon un bulletin « brouillon » est créé pour chaque élève, avec l'appréciation
 * proposée ; une nouvelle préparation remplace les brouillons précédents.
 * Les bulletins déjà publiés ne bougent pas.
 */
final class PreparerBulletins
{
    public function __construct(private readonly CalculerMoyennes $calcul) {}

    /** @return int nombre de bulletins préparés */
    public function executer(Classe $classe, PeriodeScolaire $trimestre, Utilisateur $auteur): int
    {
        self::verifierTrimestre($classe, $trimestre);

        return DB::transaction(function () use ($classe, $trimestre, $auteur) {
            // Une seule préparation ou publication à la fois pour une classe. Les lectures
            // suivantes voient toutes la même photo de la base (InnoDB, REPEATABLE READ) ;
            // une note changée pendant ce temps est vue à la publication (empreinte).
            Classe::whereKey($classe->id)->lockForUpdate()->firstOrFail();
            $resultat = $this->calcul->pour($classe, $trimestre);

            if ($resultat['manquants'] !== []) {
                throw ValidationException::withMessages(['releves' => $resultat['manquants']]);
            }

            $inscriptions = array_keys($resultat['eleves']);
            Bulletin::where('periode_id', $trimestre->id)->where('statut', Bulletin::BROUILLON)
                ->where(fn ($q) => $q->where('classe_id', $classe->id)->orWhereIn('inscription_id', $inscriptions))
                ->delete();

            $versions = Bulletin::where('periode_id', $trimestre->id)->whereIn('inscription_id', $inscriptions)
                ->groupBy('inscription_id')->selectRaw('inscription_id, MAX(version) AS derniere')->pluck('derniere', 'inscription_id');
            $modeleId = ModeleBulletin::where('statut', ModeleBulletin::VALIDE)->value('id');

            foreach ($resultat['eleves'] as $inscriptionId => $eleve) {
                $this->creer($classe, $trimestre, $auteur, $resultat, $eleve, (int) ($versions[$inscriptionId] ?? 0) + 1, $modeleId);
            }

            return count($resultat['eleves']);
        });
    }

    /** Le trimestre doit être un trimestre de l'année de la classe. */
    public static function verifierTrimestre(Classe $classe, PeriodeScolaire $trimestre): void
    {
        if ($trimestre->type !== 'trimestre' || $trimestre->annee_scolaire_id !== $classe->annee_scolaire_id) {
            throw ValidationException::withMessages(['trimestre_id' => __('Choisissez un trimestre de l\'année de cette classe.')]);
        }
    }

    /**
     * @param  array<string, mixed>  $resultat  résultat de CalculerMoyennes::pour()
     * @param  array{inscription_id: int, lignes: array<int, array{sequences: list<float>, moyenne: float, total: float, rang: int}>, moyenne: float, rang: int, ex_aequo: bool}  $eleve
     */
    private function creer(Classe $classe, PeriodeScolaire $trimestre, Utilisateur $auteur, array $resultat, array $eleve, int $version, ?int $modeleId): void
    {
        $bulletin = Bulletin::create([
            'inscription_id' => $eleve['inscription_id'], 'periode_id' => $trimestre->id, 'classe_id' => $classe->id,
            'version' => $version, 'statut' => Bulletin::BROUILLON,
            'moyenne_generale' => $eleve['moyenne'], 'rang' => $eleve['rang'], 'ex_aequo' => $eleve['ex_aequo'],
            'effectif_classe' => $resultat['classe']['effectif'], 'moyenne_classe' => $resultat['classe']['moyenne'],
            'moyenne_premier' => $resultat['classe']['premier'], 'moyenne_dernier' => $resultat['classe']['dernier'],
            'taux_reussite' => $resultat['classe']['taux_reussite'], 'total_coefficients' => $resultat['classe']['total_coefficients'],
            'modele_bulletin_id' => $modeleId, 'appreciation' => Bulletin::appreciationPour($eleve['moyenne']),
            'moyenne_annuelle' => $eleve['annuel']['moyenne'] ?? null, 'rang_annuel' => $eleve['annuel']['rang'] ?? null,
            'moyennes_trimestres' => $eleve['annuel']['trimestres'] ?? null, 'decision' => $eleve['annuel']['decision'] ?? null,
            'empreinte_calcul' => $resultat['empreinte'], 'genere_par' => $auteur->id,
        ]);

        foreach ($resultat['matieres'] as $matiereId => $matiere) {
            $ligne = $eleve['lignes'][$matiereId];
            BulletinLigne::create([
                'bulletin_id' => $bulletin->id, 'matiere_id' => $matiereId, 'matiere_nom' => $matiere['nom'],
                'professeur_nom' => $matiere['professeur'], 'groupe' => $matiere['groupe'], 'ordre' => $matiere['ordre'],
                'coefficient' => $matiere['coefficient'], 'notes_sequences' => $ligne['sequences'],
                'moyenne' => $ligne['moyenne'], 'total_pondere' => $ligne['total'], 'rang_matiere' => $ligne['rang'],
                'moyenne_classe' => $matiere['moyenne_classe'], 'note_min' => $matiere['min'], 'note_max' => $matiere['max'],
            ]);
        }
    }
}
