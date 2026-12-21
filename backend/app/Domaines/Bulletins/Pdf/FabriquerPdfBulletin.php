<?php

namespace App\Domaines\Bulletins\Pdf;

use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Bulletins\Modeles\BulletinLigne;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Socle\Fichiers\RangementFichiers;
use Dompdf\Dompdf;
use Dompdf\Options;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Bulletin en PDF avec dompdf (lot 4c, étape 3, décision 082).
 *
 * Règles de l'école :
 *  - UNE page par élève, jamais de 2e page ;
 *  - au moins 15 lignes de matières : 9 matières → 6 lignes vides en dessous ;
 *  - avec le bulletin importé et validé de l'école (lot 4b) quand il a assez
 *    de lignes pour toutes les matières, sinon le bulletin standard FRANCK SCHOOL.
 *
 * Aucune ressource extérieure : le fond est lu sur le disque privé et passé
 * en data URI ; PHP, JavaScript et les adresses distantes sont désactivés.
 */
final class FabriquerPdfBulletin
{
    public const LIGNES_MIN = 15;

    /** Hauteur réservée aux lignes de matières sur le bulletin standard (mm). */
    private const HAUTEUR_TABLEAU_MM = 140;

    private const HAUTEUR_LIGNE_MAX_MM = 8.5;

    /** Largeur d'une page A4 en points PDF. */
    private const LARGEUR_A4_PT = 595.28;

    /**
     * @param  Collection<int, Bulletin>  $bulletins  d'une même classe et d'un même trimestre
     * @return string le contenu du PDF (une page par bulletin)
     */
    public function fabriquer(Collection $bulletins, bool $brouillon = false): string
    {
        if ($bulletins->isEmpty()) {
            throw new RuntimeException('Aucun bulletin à imprimer.');
        }

        $modele = $this->modeleUtilisable($bulletins);

        foreach ([false, true] as $serre) {
            $dompdf = $this->rendre($this->html($bulletins, $modele, $brouillon, $serre), $modele);

            if ($dompdf->getCanvas()->get_page_count() === $bulletins->count()) {
                return (string) $dompdf->output();
            }
        }

        throw new RuntimeException('Le bulletin ne tient pas sur une page.');
    }

    /** HTML du bulletin, avant dompdf (aussi utile pour vérifier le contenu). */
    public function html(Collection $bulletins, ?ModeleBulletin $modele, bool $brouillon, bool $serre = false): string
    {
        self::charger($bulletins);
        $pages = $bulletins->map(fn (Bulletin $b) => $this->page($b))->values()->all();

        if ($modele !== null) {
            return view('bulletins.modele', [
                'pages' => $pages, 'brouillon' => $brouillon, 'fond' => $this->fondEnDataUri($modele),
                'echelle' => self::LARGEUR_A4_PT / $modele->largeur, 'zones' => $modele->zones,
                'hauteurPage' => self::LARGEUR_A4_PT * $modele->hauteur / $modele->largeur,
            ])->render();
        }

        $lignes = max(self::LIGNES_MIN, ...array_map(fn (array $p) => count($p['lignes']), $pages));

        return view('bulletins.standard', [
            'pages' => $pages, 'brouillon' => $brouillon, 'nombreLignes' => $lignes,
            'hauteurLigne' => round(min(self::HAUTEUR_LIGNE_MAX_MM, self::HAUTEUR_TABLEAU_MM / $lignes) * ($serre ? 0.85 : 1), 2),
            'taillePolice' => $lignes > 22 || $serre ? 7 : 8.5,
        ])->render();
    }

    /** Bulletin importé de l'école, s'il convient à tous ces bulletins. */
    public function modeleUtilisable(Collection $bulletins): ?ModeleBulletin
    {
        self::charger($bulletins);
        $modeleId = $bulletins->first()->modele_bulletin_id;

        if ($modeleId === null || $bulletins->contains(fn (Bulletin $b) => $b->modele_bulletin_id !== $modeleId)) {
            return null;
        }

        $modele = ModeleBulletin::find($modeleId);
        $zones = $modele?->zones ?? [];
        $lignesDuModele = count($zones['tableau']['lignes'] ?? []);
        $matieres = $bulletins->max(fn (Bulletin $b) => $b->lignes->count());

        $convient = $modele !== null && $modele->largeur > 0
            && isset($zones['champs']['nom'], $zones['tableau']['colonnes']['matiere'])
            && $lignesDuModele >= $matieres
            && RangementFichiers::estDansLeDossierDe($modele->fond_chemin, $modele->etablissement_id)
            && Storage::disk(RangementFichiers::DISQUE_PRIVE)->exists($modele->fond_chemin);

        return $convient ? $modele : null;
    }

    /** @return array<string, mixed> tout ce que la page affiche, déjà mis en forme */
    private function page(Bulletin $bulletin): array
    {
        $eleve = $bulletin->inscription->eleve;
        $lignes = $bulletin->lignes->map(fn (BulletinLigne $l) => [
            'matiere' => $l->matiere_nom, 'professeur' => $l->professeur_nom ?? '',
            'coefficient' => self::nombre($l->coefficient, 0), 'sequences' => array_map(fn ($n) => self::nombre($n), $l->notes_sequences ?? []),
            'moyenne' => self::nombre($l->moyenne), 'total' => self::nombre($l->total_pondere),
            'rang' => self::rang($l->rang_matiere, false), 'moyenne_classe' => self::nombre($l->moyenne_classe),
            'min' => self::nombre($l->note_min), 'max' => self::nombre($l->note_max),
        ])->values()->all();
        $trimestres = $bulletin->moyennes_trimestres;
        $derniere = $bulletin->periode->numero * PeriodeScolaire::SEQUENCES_PAR_TRIMESTRE;

        return [
            'ecole' => Etablissement::whereKey($bulletin->etablissement_id)->value('nom'),
            'annee' => $bulletin->periode->annee->libelle ?? '',
            'trimestre' => $bulletin->periode->libelle,
            'classe' => $bulletin->classe->nom,
            'eleve' => $eleve->nomComplet(), 'matricule' => $eleve->matricule,
            'naissance' => $eleve->date_naissance?->format('d/m/Y') ?? '',
            'lignes' => $lignes,
            'sequences' => array_map(fn (int $n) => __('Séq. :n', ['n' => $n]), range($derniere - PeriodeScolaire::SEQUENCES_PAR_TRIMESTRE + 1, $derniere)),
            'total_coefficients' => self::nombre($bulletin->total_coefficients, 0),
            'total_points' => self::nombre($bulletin->lignes->sum(fn (BulletinLigne $l) => (float) $l->total_pondere)),
            'moyenne' => self::nombre($bulletin->moyenne_generale),
            'rang' => self::rang($bulletin->rang, $bulletin->ex_aequo),
            'effectif' => $bulletin->effectif_classe,
            'moyenne_classe' => self::nombre($bulletin->moyenne_classe),
            'premier' => self::nombre($bulletin->moyenne_premier), 'dernier' => self::nombre($bulletin->moyenne_dernier),
            'taux_reussite' => self::nombre($bulletin->taux_reussite).' %',
            'appreciation' => $bulletin->appreciation,
            'annuel' => $trimestres === null ? null : [
                'trimestres' => array_map(fn ($m) => $m === null ? '—' : self::nombre($m), $trimestres),
                'moyenne' => $bulletin->moyenne_annuelle === null ? '—' : self::nombre($bulletin->moyenne_annuelle),
                'rang' => $bulletin->rang_annuel === null ? '—' : self::rang($bulletin->rang_annuel, false),
                'decision' => Bulletin::LIBELLES_DECISION[$bulletin->decision] ?? '',
            ],
            'version' => $bulletin->version,
        ];
    }

    /** Tout ce que le bulletin affiche, chargé en une fois. */
    private static function charger(Collection $bulletins): void
    {
        $bulletins->each->loadMissing(['inscription.eleve', 'classe', 'periode.annee', 'lignes']);
    }

    private function rendre(string $html, ?ModeleBulletin $modele): Dompdf
    {
        $cache = storage_path('app/dompdf');
        File::ensureDirectoryExists($cache);

        $dompdf = new Dompdf(new Options([
            'isRemoteEnabled' => false, 'isPhpEnabled' => false, 'isJavascriptEnabled' => false,
            'defaultFont' => 'DejaVu Sans', 'fontCache' => $cache, 'tempDir' => $cache,
            'chroot' => resource_path('views/bulletins'),
        ]));
        $dompdf->loadHtml($html, 'UTF-8');
        $dompdf->setPaper($modele === null ? 'A4' : [0, 0, self::LARGEUR_A4_PT, self::LARGEUR_A4_PT * $modele->hauteur / $modele->largeur]);
        $dompdf->render();

        return $dompdf;
    }

    private function fondEnDataUri(ModeleBulletin $modele): string
    {
        return 'data:image/png;base64,'.base64_encode((string) Storage::disk(RangementFichiers::DISQUE_PRIVE)->get($modele->fond_chemin));
    }

    /** 12.5 → « 12,50 » ; vide si la valeur manque. */
    public static function nombre(float|int|string|null $valeur, int $decimales = 2): string
    {
        return $valeur === null || $valeur === '' ? '' : number_format((float) $valeur, $decimales, ',', ' ');
    }

    /** 1 → « 1er », 3 → « 3e », avec « ex æquo » si besoin. */
    public static function rang(?int $rang, bool $exAequo): string
    {
        if ($rang === null) {
            return '';
        }

        return ($rang === 1 ? '1er' : "{$rang}e").($exAequo ? ' ex æquo' : '');
    }
}
