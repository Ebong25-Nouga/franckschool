<?php

namespace App\Domaines\IA;

use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Cache les noms avant l'envoi à Google, puis les remet dans la réponse.
 * « Écris à Pauline Ngono, 677123456 » devient « Écris à [PERSONNE_1], [TELEPHONE_1] ».
 *
 * Reconnaît les élèves, parents et comptes de CETTE école. Un nom inconnu du
 * logiciel ne peut pas être reconnu : l'écran le dit à la secrétaire.
 */
final class NomsCaches
{
    /** Mots courants qui sont parfois aussi un nom : jamais cachés, sinon la phrase devient illisible. */
    private const MOTS_COURANTS = ['de', 'du', 'des', 'le', 'la', 'les', 'un', 'une', 'et', 'ou', 'au', 'aux', 'en', 'ne', 'ma', 'sa', 'ta', 'ce', 'se', 'si', 'on', 'il', 'elle', 'tu', 'je', 'me', 'te', 'pour', 'par', 'parent', 'parents', 'sur', 'dans', 'qui', 'que', 'est', 'a', 'to', 'the', 'of', 'and', 'in', 'is', 'my', 'we', 'he', 'be', 'or', 'do', 'at', 'by', 'it', 'no', 'so', 'an', 'as'];

    /** @var array<string, string> code => texte d'origine */
    private array $codes = [];

    /** @var array<string, int> */
    private array $compteurs = [];

    /** @param  array<string, true>  $mots  mots des noms de l'école, sans accents ni majuscules */
    private function __construct(private readonly array $mots) {}

    public static function deLEcole(EcoleCourante $ecole): self
    {
        $noms = [
            // La corbeille aussi : un élève supprimé garde droit au secret.
            ...Eleve::withTrashed()->toBase()->get(['nom', 'prenom']),
            ...Tuteur::withTrashed()->toBase()->get(['nom', 'prenom']),
            ...DB::table('etablissement_utilisateurs as eu')->join('utilisateurs as u', 'u.id', '=', 'eu.utilisateur_id')
                ->where('eu.etablissement_id', $ecole->id())->get(['u.nom', 'u.prenom']),
        ];

        $mots = [];
        foreach ($noms as $n) {
            foreach (preg_split('/[^\p{L}\p{M}]+/u', $n->nom.' '.$n->prenom, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $mot) {
                $cle = self::cle($mot);
                if (mb_strlen($cle) >= 2 && ! in_array($cle, self::MOTS_COURANTS, true)) {
                    $mots[$cle] = true;
                }
            }
        }

        return new self($mots);
    }

    public function cacher(string $texte): string
    {
        $texte = preg_replace_callback('/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/u', fn (array $m) => $this->code('EMAIL', $m[0]), $texte) ?? '';
        $texte = preg_replace_callback('/(?<!\d)(?:(?:\+|00)?237[\s.-]?)?[26](?:[\s.-]?\d){8}(?!\d)/u', fn (array $m) => $this->code('TELEPHONE', $m[0]), $texte) ?? '';

        // Hors des codes déjà posés : les suites de mots qui sont des noms de l'école.
        $morceaux = preg_split('/(\[(?:EMAIL|TELEPHONE|PERSONNE)_\d+\])/', $texte, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [];

        return implode('', array_map(fn (string $m, int $i) => $i % 2 === 1 ? $m : $this->cacherNoms($m), $morceaux, array_keys($morceaux)));
    }

    public function remettre(string $texte): string
    {
        return preg_replace_callback('/\[?((?:EMAIL|TELEPHONE|PERSONNE)_\d+)\]?/', fn (array $m) => $this->codes[$m[1]] ?? $m[0], $texte) ?? $texte;
    }

    private function cacherNoms(string $texte): string
    {
        preg_match_all('/[\p{L}\p{M}]+/u', $texte, $trouves, PREG_OFFSET_CAPTURE);
        $zones = [];
        foreach ($trouves[0] as [$mot, $debut]) {
            if (! $this->estUnNom($mot)) {
                continue;
            }
            $fin = $debut + strlen($mot);
            $avant = array_key_last($zones);
            // « Pauline Ngono » ou « Jean-Paul » : un seul code pour toute la personne.
            if ($avant !== null && preg_match('/^[ \-\'’]{1,3}$/u', substr($texte, $zones[$avant][1], $debut - $zones[$avant][1])) === 1) {
                $zones[$avant][1] = $fin;
            } else {
                $zones[] = [$debut, $fin];
            }
        }

        $sortie = '';
        $position = 0;
        foreach ($zones as [$debut, $fin]) {
            $sortie .= substr($texte, $position, $debut - $position).$this->code('PERSONNE', substr($texte, $debut, $fin - $debut));
            $position = $fin;
        }

        return $sortie.substr($texte, $position);
    }

    private function estUnNom(string $mot): bool
    {
        // Un nom de deux lettres (« Ze ») est caché seulement avec une majuscule.
        return isset($this->mots[self::cle($mot)]) && (mb_strlen($mot) > 2 || Str::ucfirst($mot) === $mot);
    }

    private function code(string $genre, string $original): string
    {
        $connu = array_search($original, $this->codes, true);
        if ($connu === false) {
            $this->compteurs[$genre] = ($this->compteurs[$genre] ?? 0) + 1;
            $connu = "{$genre}_{$this->compteurs[$genre]}";
            $this->codes[$connu] = $original;
        }

        return "[{$connu}]";
    }

    private static function cle(string $mot): string
    {
        return Str::lower(Str::ascii($mot));
    }
}
