<?php

namespace App\Domaines\Caisse;

use App\Socle\Ecole\EcoleCourante;
use Illuminate\Support\Facades\DB;

/**
 * Numéros sans trou de l'école, par année (audit BD, constat C8) :
 * « transaction » (TRX-2026-00015) pour les encaissements comme pour les
 * dépenses, « recu » (REC-2026-00014) pour les reçus.
 *
 * À appeler DANS une transaction : la ligne du compteur reste verrouillée
 * jusqu'à la fin, donc deux secrétaires en même temps n'ont jamais le même
 * numéro, et un enregistrement refusé ne consomme pas de numéro.
 */
final class Compteurs
{
    public function __construct(private EcoleCourante $ecole) {}

    public function suivant(string $cle, int $anneeId): int
    {
        $ecole = (int) $this->ecole->id();
        $cible = ['etablissement_id' => $ecole, 'cle' => $cle, 'annee_scolaire_id' => $anneeId];
        $verrouiller = fn () => DB::table('compteurs')->where($cible)->lockForUpdate()->first(['id', 'valeur']);

        // D'abord verrouiller la ligne existante (cas courant) : un insertOrIgnore
        // systématique prendrait un verrou partagé et deux caisses se bloqueraient.
        $ligne = $verrouiller();
        if ($ligne === null) {
            DB::table('compteurs')->insertOrIgnore([...$cible, 'valeur' => 0, 'created_at' => now(), 'updated_at' => now()]);
            $ligne = $verrouiller();
        }
        $valeur = (int) $ligne->valeur + 1;
        DB::table('compteurs')->where('id', $ligne->id)->update(['valeur' => $valeur, 'updated_at' => now()]);

        return $valeur;
    }
}
