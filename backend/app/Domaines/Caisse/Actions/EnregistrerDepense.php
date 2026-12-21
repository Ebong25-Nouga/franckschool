<?php

namespace App\Domaines\Caisse\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Compteurs;
use App\Domaines\Caisse\Modeles\CategorieDepense;
use App\Domaines\Caisse\Modeles\Depense;
use App\Domaines\Caisse\Modeles\ModePaiement;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\VieScolaire\Actions\GererJustifications;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Fichiers\RangementFichiers;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * Enregistrer une dépense (décision 086).
 *
 * Exemple : 35 000 FCFA en espèces à « Bureautique Services », catégorie
 * « Entretien », facture en photo.
 *  1. La même clé de double clic déjà vue → on rend la dépense déjà faite.
 *  2. La facture est rangée dans le dossier privé de l'école.
 *  3. Numéro de transaction pris dans compteurs (sans trou), transaction
 *     « depense / sortie », détail de la dépense, ligne de journal.
 * Si une étape échoue, rien n'est gardé et la facture rangée est retirée.
 *
 * @phpstan-type Donnees array{libelle: string, categorie: string, beneficiaire: string, montant: int, mode: string, reference_externe: ?string, cle_idempotence: string}
 */
final class EnregistrerDepense
{
    /** MySQL peut abandonner une transaction bloquée (1213) : on la rejoue. */
    private const ESSAIS = 3;

    public function __construct(private Journaliser $journal, private Compteurs $compteurs, private EcoleCourante $ecole) {}

    /** @param  Donnees  $d */
    public function executer(Utilisateur $auteur, array $d, UploadedFile $facture): Depense
    {
        if (($deja = $this->dejaFaite($d['cle_idempotence'], $d['montant'])) !== null) {
            return $deja;
        }

        $annee = AnneeScolaire::where('statut', 'active')->first()
            ?? throw new HttpException(409, __('Aucune année scolaire en cours : ouvrez d\'abord l\'année.'));
        $categorie = CategorieDepense::actives((int) $this->ecole->id())->firstWhere('code', $d['categorie'])
            ?? throw ValidationException::withMessages(['categorie' => __('Choisissez une catégorie de la liste.')]);
        $mode = ModePaiement::where('code', $d['mode'])->where('actif', true)->firstOrFail();

        if ($mode->reference_obligatoire && ($d['reference_externe'] ?? null) === null) {
            throw ValidationException::withMessages(['reference_externe' => __('Indiquez la référence de l\'opération (:libelle).', ['libelle' => $mode->libelle])]);
        }

        $ecole = (int) $this->ecole->id();
        try {
            $chemin = GererJustifications::rangerPiece($ecole, $facture, Depense::CATEGORIE_FICHIERS);
        } catch (InvalidArgumentException|RuntimeException) {
            // Image abîmée (en-tête correct, contenu cassé) : message clair, pas d'erreur 500.
            throw ValidationException::withMessages(['facture' => __('La facture est illisible : reprenez la photo ou envoyez un PDF.')]);
        }
        $taille = (int) Storage::disk(RangementFichiers::DISQUE_PRIVE)->size($chemin);

        try {
            return DB::transaction(fn () => $this->enregistrer($auteur, $d, $facture, $chemin, $taille, $annee, $categorie, $mode), self::ESSAIS);
        } catch (Throwable $erreur) {
            Storage::disk(RangementFichiers::DISQUE_PRIVE)->delete($chemin);

            if ($erreur instanceof UniqueConstraintViolationException) {
                // Deux envois en même temps avec la même clé : le second retrouve le premier.
                return $this->dejaFaite($d['cle_idempotence'], $d['montant'])
                    ?? throw ValidationException::withMessages(['reference_externe' => __('Cette référence a déjà été enregistrée.')]);
            }

            throw $erreur;
        }
    }

    /** @param  Donnees  $d */
    private function enregistrer(Utilisateur $auteur, array $d, UploadedFile $facture, string $chemin, int $taille, AnneeScolaire $annee, CategorieDepense $categorie, ModePaiement $mode): Depense
    {
        $transaction = new Transaction([
            'annee_scolaire_id' => $annee->id,
            'numero' => sprintf('TRX-%d-%05d', (int) substr($annee->libelle, 0, 4), $this->compteurs->suivant('transaction', $annee->id)),
            'type' => 'depense', 'sens' => 'sortie', 'montant' => $d['montant'], 'mode_paiement_id' => $mode->id,
            'reference_externe' => $d['reference_externe'] ?? null, 'statut' => 'validee', 'cle_idempotence' => $d['cle_idempotence'],
        ]);
        $transaction->effectue_par = $auteur->id;
        $transaction->save();

        $depense = Depense::create([
            'transaction_id' => $transaction->id, 'categorie_depense_id' => $categorie->id,
            'libelle' => $d['libelle'], 'beneficiaire' => $d['beneficiaire'],
            'justificatif_chemin' => $chemin, 'justificatif_nom' => GererJustifications::nomPropre($facture),
            'justificatif_taille' => $taille,
        ]);

        $this->journal->ecrire($auteur, 'creation', 'Dépenses', 'depense', $depense->id,
            sprintf('Dépense de %s : %s (%s), payée à %s, %s', self::fcfa($d['montant']), $d['libelle'], $categorie->nom, $d['beneficiaire'], $mode->libelle),
            ['montant' => $d['montant'], 'categorie' => $categorie->nom, 'mode' => $mode->code, 'reference' => $d['reference_externe'] ?? null, 'transaction' => $transaction->numero]);

        return $depense;
    }

    private function dejaFaite(string $cle, int $montant): ?Depense
    {
        $transaction = Transaction::where('cle_idempotence', $cle)->first();

        if ($transaction === null) {
            return null;
        }

        $depense = Depense::where('transaction_id', $transaction->id)->first();

        if ($depense === null || $transaction->montant !== $montant) {
            throw new HttpException(409, __('Cet envoi a déjà servi pour une autre opération. Rechargez la page.'));
        }

        return $depense;
    }

    public static function fcfa(int $montant): string
    {
        return number_format($montant, 0, ',', ' ').' FCFA';
    }
}
