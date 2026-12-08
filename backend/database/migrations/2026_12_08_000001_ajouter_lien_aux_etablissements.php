<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Le mot du lien de chaque école : « etoiles » dans franckschool.cm/etoiles
 * (décision 022, B23, décision 065). Unique, même parmi les écoles supprimées.
 *
 * Les écoles déjà enregistrées reçoivent leur lien à partir de leur sigle (ou
 * de leur nom), avec la même règle que App\Domaines\Etablissement\NomCourt,
 * recopiée ici pour que cette migration ne change jamais. Aucune autre donnée
 * n'est modifiée.
 */
return new class extends Migration
{
    private const MOTS_VIDES = ['l', 'le', 'la', 'les', 'd', 'de', 'des', 'du', 'et', 'the', 'of', 'and'];

    public function up(): void
    {
        DB::statement('ALTER TABLE etablissements ADD COLUMN slug VARCHAR(40) NULL AFTER code');

        $pris = [];
        foreach (DB::table('etablissements')->orderBy('id')->get(['id', 'nom', 'sigle']) as $ecole) {
            $base = $this->nettoyer($ecole->sigle ?: $ecole->nom) ?: $this->nettoyer($ecole->nom) ?: 'ecole';
            $lien = in_array($base, $pris, true) || strlen($base) < 2 ? substr($base, 0, 30).'-'.$ecole->id : $base;
            $pris[] = $lien;

            DB::table('etablissements')->where('id', $ecole->id)->update(['slug' => $lien]);
        }

        DB::statement('ALTER TABLE etablissements
            MODIFY slug VARCHAR(40) NOT NULL,
            ADD UNIQUE KEY uq_etablissements_slug (slug),
            ADD CONSTRAINT chk_etablissements_slug CHECK (
                CHAR_LENGTH(slug) BETWEEN 2 AND 40 AND slug REGEXP \'^[a-z0-9]+(-[a-z0-9]+)*$\'
            )');
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE etablissements
            DROP CHECK chk_etablissements_slug,
            DROP INDEX uq_etablissements_slug,
            DROP COLUMN slug');
    }

    private function nettoyer(string $texte): string
    {
        $mots = preg_split('/[^a-z0-9]+/', strtolower(Str::ascii($texte)), -1, PREG_SPLIT_NO_EMPTY) ?: [];

        return rtrim(substr(implode('-', array_diff($mots, self::MOTS_VIDES)), 0, 40), '-');
    }
};
