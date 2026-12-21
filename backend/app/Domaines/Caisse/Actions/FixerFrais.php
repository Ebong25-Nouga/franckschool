<?php

namespace App\Domaines\Caisse\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * L'administration fixe ou change le prix d'un niveau et ses tranches
 * (étape 5a, décision 084). Exemple : 4e, 150 000 → 160 000 FCFA, la
 * tranche 2 passe de 50 000 à 60 000, motif « Nouvelle salle info ».
 *
 * Règles : somme des tranches = total ; dates dans l'ordre ; 1 à 12 tranches.
 * L'argent déjà payé et les reçus ne bougent pas : seul le reste à payer
 * change, car il est calculé à partir du total (RepartitionPaiements).
 * Le changement et sa ligne de journal (avant → après, motif) sont écrits
 * ensemble : si l'un échoue, rien n'est gardé.
 */
final class FixerFrais
{
    public function __construct(private Journaliser $journal) {}

    /**
     * @param  list<array{libelle: string, montant: int, date_limite: string}>  $tranches
     */
    public function executer(Utilisateur $auteur, AnneeScolaire $annee, Niveau $niveau, int $total, array $tranches, ?string $motif): FraisScolaire
    {
        $this->verifier($total, $tranches);

        try {
            return $this->enregistrer($auteur, $annee, $niveau, $total, $tranches, $motif);
        } catch (UniqueConstraintViolationException) {
            // Deux administrateurs fixent le premier prix en même temps : le second repasse, en modification.
            return $this->enregistrer($auteur, $annee, $niveau, $total, $tranches, $motif);
        }
    }

    /** @param  list<array{libelle: string, montant: int, date_limite: string}>  $tranches */
    private function enregistrer(Utilisateur $auteur, AnneeScolaire $annee, Niveau $niveau, int $total, array $tranches, ?string $motif): FraisScolaire
    {
        return DB::transaction(function () use ($auteur, $annee, $niveau, $total, $tranches, $motif) {
            // Verrou : deux administrateurs qui enregistrent en même temps passent l'un après l'autre.
            $frais = FraisScolaire::where('annee_scolaire_id', $annee->id)->where('niveau_id', $niveau->id)
                ->where('type', 'scolarite')->lockForUpdate()->with('echeances')->first();

            $avant = $frais === null ? null : ['total' => $frais->montant_total, 'tranches' => $frais->tranches()];
            $this->pasSousLeDejaPaye($annee, $niveau, $total);

            $frais ??= new FraisScolaire(['annee_scolaire_id' => $annee->id, 'niveau_id' => $niveau->id, 'type' => 'scolarite']);
            $frais->libelle = 'Frais de scolarité '.$niveau->libelle;
            $frais->montant_total = $total;
            $frais->modifie_par = $auteur->id;
            $frais->save();

            $frais->echeances()->delete();
            foreach (array_values($tranches) as $i => $t) {
                $frais->echeances()->create([
                    'numero_tranche' => $i + 1, 'libelle' => trim($t['libelle']),
                    'montant' => $t['montant'], 'date_limite' => $t['date_limite'],
                ]);
            }

            $frais->load('echeances');
            $apres = ['total' => $frais->montant_total, 'tranches' => $frais->tranches()];
            $motif = $motif === null || trim($motif) === '' ? null : trim($motif);

            $this->journal->ecrire($auteur, $avant === null ? 'creation' : 'modification', 'Frais de scolarité', 'frais_scolaire', $frais->id,
                self::description($niveau->libelle, $avant['total'] ?? null, $total, $motif),
                ['niveau' => $niveau->libelle, 'annee' => $annee->libelle, 'avant' => $avant, 'apres' => $apres, 'motif' => $motif]);

            return $frais;
        });
    }

    /**
     * Un prix plus bas que ce qu'un élève du niveau a déjà payé est refusé :
     * sinon le trop-perçu deviendrait invisible (il passera par un remboursement).
     */
    private function pasSousLeDejaPaye(AnneeScolaire $annee, Niveau $niveau, int $total): void
    {
        $plusGros = (int) Paiement::valides()
            ->whereIn('inscription_id', Inscription::where('annee_scolaire_id', $annee->id)
                ->whereIn('statut', Inscription::STATUTS_EN_COURS)
                ->whereIn('classe_id', Classe::where('niveau_id', $niveau->id)->select('id'))->select('id'))
            ->whereIn('frais_scolaire_id', FraisScolaire::where('annee_scolaire_id', $annee->id)->where('type', 'scolarite')->select('id'))
            ->groupBy('inscription_id')->selectRaw('SUM(montant) as total')->pluck('total')->max();

        if ($plusGros > $total) {
            throw ValidationException::withMessages(['montant_total' => sprintf(
                'Un élève de %s a déjà payé %s FCFA : le prix ne peut pas être plus bas.', $niveau->libelle, number_format($plusGros, 0, ',', ' '))]);
        }
    }

    /** @param  list<array{libelle: string, montant: int, date_limite: string}>  $tranches */
    private function verifier(int $total, array $tranches): void
    {
        $somme = array_sum(array_column($tranches, 'montant'));

        if ($somme !== $total) {
            $ecart = number_format(abs($total - $somme), 0, ',', ' ');

            throw ValidationException::withMessages(['tranches' => $somme < $total
                ? __('Les tranches ne font pas le total : il manque :ecart FCFA.', ['ecart' => $ecart])
                : __('Les tranches dépassent le total de :ecart FCFA.', ['ecart' => $ecart])]);
        }

        $dates = array_column($tranches, 'date_limite');
        $triees = $dates;
        sort($triees);

        if ($dates !== $triees) {
            throw ValidationException::withMessages(['tranches' => __('Les dates des tranches doivent être dans l\'ordre.')]);
        }
    }

    private static function description(string $niveau, ?int $avant, int $apres, ?string $motif): string
    {
        $fcfa = fn (int $m) => number_format($m, 0, ',', ' ').' FCFA';
        $texte = $avant === null
            ? "Prix de l'année fixé pour {$niveau} : {$fcfa($apres)}"
            : ($avant === $apres
                ? "Échéancier modifié pour {$niveau} ({$fcfa($apres)})"
                : "Prix de l'année modifié pour {$niveau} : {$fcfa($avant)} → {$fcfa($apres)}");

        return $motif === null ? $texte : "{$texte} — motif : {$motif}";
    }
}
