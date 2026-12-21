<?php

namespace App\Domaines\Caisse\Pdf;

use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Caisse\Modeles\Recu;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Temps\HeureLocale;
use Dompdf\Dompdf;
use Dompdf\Options;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Le PDF d'un reçu, fabriqué à la demande depuis la base (jamais d'un
 * fichier modifiable). Dès la deuxième impression, le PDF porte « DUPLICATA »
 * et le nombre de réimpressions augmente (contrôle contre la fraude).
 */
final class FabriquerPdfRecu
{
    /**
     * @param  bool  $compter  vrai pour la caisse (original puis duplicata compté) ;
     *                         faux pour le parent, qui télécharge sa copie sans toucher au compteur.
     */
    public function fabriquer(Recu $recu, bool $compter = true): string
    {
        if ($recu->statut !== 'valide') {
            throw new HttpException(409, __('Ce reçu a été annulé : il ne peut plus être imprimé.'));
        }

        $recu->loadMissing('paiement.inscription.eleve', 'paiement.inscription.classe', 'paiement.inscription.annee',
            'paiement.transaction.mode', 'paiement.transaction.auteur', 'paiement.repartition');
        $paiement = $recu->paiement;
        $duplicata = $compter ? $this->compterImpression($recu) : $recu->imprime_le !== null;
        // Montants figés à l'encaissement : un changement de prix plus tard ne change pas le reçu.
        $total = $paiement->total_du ?? (int) DB::table('frais_scolaires')->where('id', $paiement->frais_scolaire_id)->value('montant_total');
        $reste = $paiement->reste_apres ?? max(0, $total - (int) Paiement::valides()->where('inscription_id', $paiement->inscription_id)
            ->where('id', '<=', $paiement->id)->sum('montant'));
        $payeTotal = $total - $reste;
        $eleve = $paiement->inscription->eleve;

        $html = view('recus.recu', [
            'recu' => $recu,
            'duplicata' => $duplicata,
            'ecole' => (string) Etablissement::whereKey($recu->etablissement_id)->value('nom'),
            'annee' => $paiement->inscription->annee->libelle,
            'date' => HeureLocale::versLocal($recu->created_at)->format('d/m/Y').' '.__('à').' '.HeureLocale::versLocal($recu->created_at)->format('H:i'),
            'eleve' => mb_strtoupper($eleve->nom).' '.$eleve->prenom,
            'matricule' => $eleve->matricule,
            'classe' => $paiement->inscription->classe->nom,
            'montant' => self::fcfa($paiement->montant),
            'payeur' => $paiement->payeur_nom,
            'mode' => $paiement->transaction->mode->libelle,
            'reference' => $paiement->transaction->reference_externe,
            'repartition' => $paiement->repartition->map(fn ($r) => ['libelle' => $r->libelle, 'montant' => self::fcfa($r->montant_affecte)])->all(),
            'total' => self::fcfa($total),
            'payeTotal' => self::fcfa($payeTotal),
            'reste' => self::fcfa($reste),
            'caissier' => $paiement->transaction->auteur?->nomComplet() ?? '—',
            'transaction' => $paiement->transaction->numero,
        ])->render();

        $cache = storage_path('app/dompdf');
        File::ensureDirectoryExists($cache);
        $dompdf = new Dompdf(new Options([
            'isRemoteEnabled' => false, 'isPhpEnabled' => false, 'isJavascriptEnabled' => false,
            'defaultFont' => 'DejaVu Sans', 'fontCache' => $cache, 'tempDir' => $cache,
            'chroot' => resource_path('views/recus'),
        ]));
        $dompdf->loadHtml($html, 'UTF-8');
        $dompdf->setPaper('A5', 'landscape');
        $dompdf->render();

        return (string) $dompdf->output();
    }

    /** Première impression : original. Ensuite : duplicata, compté. Une seule requête : sûr à deux en même temps. */
    private function compterImpression(Recu $recu): bool
    {
        $premiere = DB::table('recus')->where('id', $recu->id)->whereNull('imprime_le')->update(['imprime_le' => now(), 'updated_at' => now()]) === 1;

        if (! $premiere) {
            DB::table('recus')->where('id', $recu->id)->increment('nombre_reimpressions');
        }

        return ! $premiere;
    }

    private static function fcfa(int $montant): string
    {
        return number_format($montant, 0, ',', ' ').' FCFA';
    }
}
