<?php

namespace App\Domaines\Caisse\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Modeles\ClotureCaisse;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Journal\Journaliser;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Clôture de caisse (décision 088).
 *
 * Exemple : depuis la dernière clôture, 120 000 FCFA sont entrés en espèces
 * et 15 000 FCFA sont sortis. Avec un fond de 50 000, la caisse devrait
 * contenir 155 000. La secrétaire compte 154 000 → écart −1 000, à expliquer.
 *
 * Chaque clôture prend les transactions après la précédente, jusqu'à la
 * dernière enregistrée. Plusieurs clôtures par jour sont possibles ; rien
 * n'est bloqué après une clôture.
 */
final class CloturerCaisse
{
    /** Une annulation (écriture inverse) garde l'original : les deux comptent pour l'argent réel. */
    private const STATUTS_COMPTES = ['validee', 'annulee'];

    private const ESSAIS = 3;

    public function __construct(private Journaliser $journal, private EcoleCourante $ecole) {}

    /**
     * Ce que la caisse devrait contenir maintenant (sans rien enregistrer).
     *
     * @return array{depuis: int, jusqu_a: int, depuis_le: ?string, nombre: int, entrees_especes: int, sorties_especes: int, net_electronique: int, par_mode: list<array{mode: string, nature: string, entrees: int, sorties: int}>}
     */
    public function apercu(): array
    {
        $precedente = ClotureCaisse::latest('id')->first();
        $depuis = $precedente === null ? 0 : $precedente->jusqu_a_transaction_id;
        $jusqua = (int) (Transaction::max('id') ?? 0);
        $jusqua = max($jusqua, $depuis);

        $lignes = Transaction::where('transactions.id', '>', $depuis)->where('transactions.id', '<=', $jusqua)
            ->whereIn('transactions.statut', self::STATUTS_COMPTES)
            ->join('modes_paiement', 'modes_paiement.id', '=', 'transactions.mode_paiement_id')
            ->groupBy('modes_paiement.id', 'modes_paiement.libelle', 'modes_paiement.nature')
            ->orderBy('modes_paiement.id')
            ->selectRaw("modes_paiement.libelle as mode, modes_paiement.nature as nature, COUNT(*) as nombre,
                SUM(CASE WHEN transactions.sens = 'entree' THEN transactions.montant ELSE 0 END) as entrees,
                SUM(CASE WHEN transactions.sens = 'sortie' THEN transactions.montant ELSE 0 END) as sorties")
            ->toBase()->get();

        $especes = $lignes->where('nature', 'especes');
        $autres = $lignes->where('nature', '!=', 'especes');

        return [
            'depuis' => $depuis,
            'jusqu_a' => $jusqua,
            'depuis_le' => $precedente?->created_at->toIso8601String(),
            'nombre' => (int) $lignes->sum('nombre'),
            'entrees_especes' => (int) $especes->sum('entrees'),
            'sorties_especes' => (int) $especes->sum('sorties'),
            'net_electronique' => (int) $autres->sum('entrees') - (int) $autres->sum('sorties'),
            'par_mode' => $lignes->map(fn (object $l) => [
                'mode' => (string) $l->mode, 'nature' => (string) $l->nature, 'entrees' => (int) $l->entrees, 'sorties' => (int) $l->sorties,
            ])->values()->all(),
        ];
    }

    /** @param  array<string, int>  $billetage  « 10000 » => 12 billets, « 500 » => 4 pièces… */
    public function cloturer(Utilisateur $auteur, int $fond, array $billetage, ?string $explication): ClotureCaisse
    {
        return DB::transaction(function () use ($auteur, $fond, $billetage, $explication) {
            // Une clôture à la fois par école, et aucune transaction en cours d'écriture :
            // chaque encaissement, dépense ou remboursement garde le compteur verrouillé
            // jusqu'à sa fin, donc on attend qu'il soit fini avant de compter.
            // Seulement le compteur (pas la ligne de l'école) : même ordre de verrous que
            // les encaissements, donc pas d'interblocage.
            $ecole = (int) $this->ecole->id();
            DB::table('compteurs')->where('etablissement_id', $ecole)->where('cle', 'transaction')->lockForUpdate()->get(['id']);

            $a = $this->apercu();
            $precedente = ClotureCaisse::query()->latest('id')->first();

            // Double clic : la deuxième demande arrive juste après, sans aucune nouvelle opération.
            if ($a['nombre'] === 0 && $precedente !== null && $precedente->created_at->gt(now()->subMinutes(2))) {
                throw new HttpException(409, __('Une clôture vient d\'être enregistrée. Rechargez la page.'));
            }

            $compte = 0;
            foreach ($billetage as $coupure => $nombre) {
                $compte += (int) $coupure * $nombre;
            }
            $attendu = $fond + $a['entrees_especes'] - $a['sorties_especes'];
            $ecart = $compte - $attendu;

            $explicationValide = $explication !== null && mb_strlen($explication) >= 5;
            if ($ecart !== 0 && ! $explicationValide) {
                throw ValidationException::withMessages(['explication' => __('Il y a un écart : expliquez-le en quelques mots.')]);
            }
            // Changer le fond pourrait cacher un manque : le changement doit être expliqué.
            $fondChange = $precedente !== null && $fond !== (int) $precedente->fond_caisse;
            if ($fondChange && ! $explicationValide) {
                throw ValidationException::withMessages(['explication' => sprintf(
                    'Le fond de caisse est différent de la dernière clôture (%s) : expliquez pourquoi en quelques mots.',
                    EnregistrerDepense::fcfa((int) $precedente->fond_caisse))]);
            }

            $cloture = new ClotureCaisse([
                'depuis_transaction_id' => $a['depuis'], 'jusqu_a_transaction_id' => $a['jusqu_a'], 'nombre_operations' => $a['nombre'],
                'fond_caisse' => $fond, 'entrees_especes' => $a['entrees_especes'], 'sorties_especes' => $a['sorties_especes'],
                'attendu_especes' => $attendu, 'compte_especes' => $compte, 'ecart' => $ecart,
                'net_electronique' => $a['net_electronique'], 'billetage' => $billetage,
                'explication' => ($ecart !== 0 || $fondChange) ? $explication : null,
            ]);
            $cloture->cloturee_par = $auteur->id;
            $cloture->save();

            $this->journal->ecrire($auteur, 'creation', 'Caisse', 'cloture_caisse', $cloture->id,
                sprintf('Clôture de caisse : attendu %s, compté %s, écart %s (%d opération(s))',
                    EnregistrerDepense::fcfa($attendu), EnregistrerDepense::fcfa($compte), self::signe($ecart), $a['nombre']),
                ['attendu' => $attendu, 'compte' => $compte, 'ecart' => $ecart, 'fond' => $fond, 'explication' => $cloture->explication]);

            return $cloture;
        }, self::ESSAIS);
    }

    /** L'administration lit la clôture et laisse son commentaire (une seule fois). */
    public function controler(Utilisateur $auteur, ClotureCaisse $cloture, string $commentaire): ClotureCaisse
    {
        return DB::transaction(function () use ($auteur, $cloture, $commentaire) {
            $cloture = ClotureCaisse::whereKey($cloture->id)->lockForUpdate()->firstOrFail();

            if ($cloture->cloturee_par === $auteur->id) {
                throw new HttpException(403, __('Vous ne pouvez pas contrôler votre propre clôture.'));
            }
            if ($cloture->controle_par !== null) {
                throw new HttpException(409, __('Cette clôture a déjà été contrôlée.'));
            }

            $cloture->controle_par = $auteur->id;
            $cloture->controle_le = now();
            $cloture->commentaire_controle = $commentaire;
            $cloture->save();

            $this->journal->ecrire($auteur, 'modification', 'Caisse', 'cloture_caisse', $cloture->id,
                sprintf('Clôture du %s contrôlée (écart %s) : %s', $cloture->created_at->format('d/m/Y'), self::signe($cloture->ecart), $commentaire),
                ['avant' => ['controle' => null], 'apres' => ['controle' => $commentaire]]);

            return $cloture;
        }, self::ESSAIS);
    }

    private static function signe(int $ecart): string
    {
        return ($ecart > 0 ? '+' : ($ecart < 0 ? '−' : '')).EnregistrerDepense::fcfa(abs($ecart));
    }
}
