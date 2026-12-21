<?php

namespace App\Domaines\Plateforme;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Cell\EmptyCell;
use OpenSpout\Common\Entity\Cell\NumericCell;
use OpenSpout\Common\Entity\Cell\StringCell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer;
use RuntimeException;
use ZipArchive;

/**
 * Archive d'une école pour le Super Admin (décision 094) : un fichier .zip avec
 *  - excel/<table>.xlsx : un fichier Excel par sujet (élèves, notes, paiements…) ;
 *  - copie-complete/<table>.json : toutes les lignes, telles qu'enregistrées ;
 *  - LISEZ-MOI.txt.
 * Jamais de mot de passe, de jeton ni de clé dans l'archive.
 * Les textes sont écrits comme du texte : « =SOMME(…) » tapé par quelqu'un ne devient pas une formule.
 *
 * shortcut: les photos et PDF (justificatifs, bulletins) ne sont pas dans l'archive, à ajouter si une école les demande.
 */
final class ArchiveEcole
{
    /** Tables techniques, sans intérêt pour l'école ou avec des secrets. */
    private const TABLES_EXCLUES = [
        'sessions', 'personal_access_tokens', 'liens_activation', 'push_subscriptions',
        'password_reset_tokens', 'cache', 'cache_locks', 'jobs', 'job_batches', 'failed_jobs',
    ];

    /** Colonnes jamais copiées (mots de passe, jetons, clés du téléphone…). */
    private const COLONNES_EXCLUES = '/password|mot_de_passe|token|secret|jeton|hash|remember|two_factor|endpoint|p256dh|auth|adresse_ip|navigateur|api_?key|cle_api|code_acces|code_parent|(^|_)(otp|pin)($|_)/i';

    /** @return string chemin du .zip (à effacer après l'envoi) */
    public function creer(Etablissement $ecole): string
    {
        $racine = storage_path('app/private/archives');
        // Un envoi coupé (processus arrêté) laisse un .zip : on efface ceux de plus d'une heure.
        foreach (File::glob($racine.'/*.zip') as $ancien) {
            if (File::lastModified($ancien) < time() - 3600) {
                File::delete($ancien);
            }
        }
        $dossier = $racine.'/'.Str::uuid();
        File::ensureDirectoryExists($dossier);

        $chemin = $dossier.'.zip';
        try {
            $zip = new ZipArchive;
            if ($zip->open($chemin, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new RuntimeException('Archive impossible à créer.');
            }

            $tables = ['etablissements' => fn () => DB::table('etablissements')->where('id', $ecole->id)];
            foreach ($this->tablesDeLEcole() as $table) {
                $tables[$table] = fn () => DB::table($table)->where('etablissement_id', $ecole->id);
            }

            $bilan = [];
            foreach ($tables as $table => $requete) {
                $colonnes = $this->colonnes($table);
                $bilan[$table] = $this->ecrire($dossier, $table, $colonnes, $requete);
                $zip->addFile("{$dossier}/{$table}.xlsx", "excel/{$table}.xlsx");
                $zip->addFile("{$dossier}/{$table}.json", "copie-complete/{$table}.json");
            }
            $zip->addFromString('LISEZ-MOI.txt', $this->lisezMoi($ecole, $bilan));
            if (! $zip->close()) {
                throw new RuntimeException('Archive impossible à terminer (disque plein ?).');
            }
        } catch (\Throwable $e) {
            File::delete($chemin);

            throw $e;
        } finally {
            File::deleteDirectory($dossier);
        }

        return $chemin;
    }

    /** @return list<string> */
    private function tablesDeLEcole(): array
    {
        return DB::table('information_schema.columns')
            ->where('table_schema', DB::getDatabaseName())
            ->where('column_name', 'etablissement_id')
            ->whereNotIn('table_name', self::TABLES_EXCLUES)
            ->selectRaw('table_name as nom')->orderBy('nom')
            ->pluck('nom')->map(fn ($t) => (string) $t)->unique()->values()->all();
    }

    /** @return list<string> */
    private function colonnes(string $table): array
    {
        return array_values(array_filter(
            DB::getSchemaBuilder()->getColumnListing($table),
            fn (string $c) => preg_match(self::COLONNES_EXCLUES, $c) !== 1,
        ));
    }

    /**
     * @param  list<string>  $colonnes
     * @param  \Closure(): Builder  $requete
     */
    private function ecrire(string $dossier, string $table, array $colonnes, \Closure $requete): int
    {
        $excel = new Writer;
        $excel->openToFile("{$dossier}/{$table}.xlsx");
        $excel->getCurrentSheet()->setName(mb_substr($table, 0, 31));
        $excel->addRow(new Row(array_map(fn (string $c) => new StringCell($c), $colonnes)));

        $json = fopen("{$dossier}/{$table}.json", 'wb');
        fwrite($json, '[');
        $nombre = 0;

        $lignes = $requete()->select($colonnes);
        $lignes = in_array('id', $colonnes, true) ? $lignes->lazyById(500) : $lignes->orderBy($colonnes[0])->lazy(500);
        foreach ($lignes as $ligne) {
            $valeurs = (array) $ligne;
            $excel->addRow(new Row(array_map(fn (string $c) => $this->cellule($valeurs[$c] ?? null), $colonnes)));
            fwrite($json, ($nombre > 0 ? ',' : '')."\n".json_encode($valeurs, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE));
            $nombre++;
        }

        fwrite($json, "\n]\n");
        fclose($json);
        $excel->close();

        return $nombre;
    }

    private function cellule(mixed $valeur): Cell
    {
        return match (true) {
            $valeur === null => new EmptyCell(null),
            is_int($valeur), is_float($valeur) => new NumericCell($valeur),
            default => new StringCell((string) $valeur),
        };
    }

    /** @param  array<string, int>  $bilan */
    private function lisezMoi(Etablissement $ecole, array $bilan): string
    {
        $lignes = collect($bilan)->map(fn (int $n, string $t) => "  - {$t} : {$n} ligne(s)")->implode("\n");

        return "Archive de l'établissement {$ecole->nom}\n"
            .'Créée le '.now('Africa/Douala')->format('d/m/Y à H:i')." (heure du Cameroun).\n\n"
            ."excel/ : un fichier Excel par sujet, à ouvrir avec Excel ou LibreOffice.\n"
            ."copie-complete/ : toutes les données, telles qu'enregistrées (format JSON).\n"
            ."Les mots de passe et les codes secrets ne sont jamais copiés.\n"
            ."Les photos et les fichiers PDF ne sont pas inclus.\n\n"
            ."Contenu :\n{$lignes}\n";
    }
}
