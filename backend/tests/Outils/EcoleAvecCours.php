<?php

namespace Tests\Outils;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\VieScolaire\Modeles\Cours;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;

/**
 * Décor commun aux tests du lot 3 (vie scolaire). Numéros inventés.
 *
 * Collège Les Étoiles, année 2026-2027, classe 4e A (Salle 12) :
 *  - M. KAMGA Paul enseigne les Mathématiques : lundi 07:30 – 09:30 ;
 *  - BELLA Rose enseigne l'Anglais : lundi 10:00 – 11:00 ;
 *  - élèves : ABENA Luc, NGONO Marie (sa maman a un compte parent), OWONA Paul.
 * Une autre école, le Lycée du Lundi, sert aux tests d'isolement.
 *
 * Lundi 14/09/2026 ; les heures sont celles de Douala (UTC+1).
 */
trait EcoleAvecCours
{
    public Etablissement $etoiles;

    public Etablissement $lundi;

    public AnneeScolaire $annee;

    public Utilisateur $admin;

    public Utilisateur $kamga;

    public Utilisateur $bella;

    public Utilisateur $parentMarie;

    public array $quatriemeA;

    public Cours $maths;

    public Cours $anglais;

    /** @var array<string, int> prénom → inscription_id */
    public array $inscriptions = [];

    /** @var array<string, int> prénom → eleve_id */
    public array $eleves = [];

    protected function preparerEcoleAvecCours(): void
    {
        preparerCatalogue();
        $this->alHeureDeDouala('07:40');
        $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'code' => 'CBE', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
        $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'code' => 'LDL', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
        $this->annee = ecole()->dans($this->etoiles->id, fn () => app(CreerAnneeScolaire::class)->executer('2026-2027', [
            ['debut' => '2026-09-07', 'fin' => '2026-10-16'], ['debut' => '2026-10-19', 'fin' => '2026-12-11'],
            ['debut' => '2027-01-04', 'fin' => '2027-02-12'], ['debut' => '2027-02-15', 'fin' => '2027-03-26'],
            ['debut' => '2027-04-12', 'fin' => '2027-05-14'], ['debut' => '2027-05-17', 'fin' => '2027-06-18'],
        ]));

        // La maman de Marie a déjà un compte parent : sa fiche y sera rattachée.
        $this->parentMarie = membreDe($this->etoiles, 'parent', ['nom' => 'NGONO', 'prenom' => 'Pauline', 'telephone' => '+237699111222']);

        $this->admin = membreDe($this->etoiles, 'administrateur');
        $this->connecter($this->admin);

        $niveauId = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
        $this->quatriemeA = test()->postJson('/api/v1/etoiles/classes', [
            'annee_scolaire_id' => $this->annee->id, 'niveau_id' => $niveauId, 'nom' => '4e A', 'capacite' => 50, 'salle' => 'Salle 12',
        ])->assertCreated()->json('data');

        $this->kamga = $this->enseignant('KAMGA', 'Paul', '677123456', 'MATH', 'Mathématiques');
        $this->bella = $this->enseignant('BELLA', 'Rose', '655000111', 'ANG', 'Anglais');

        [$this->maths, $this->anglais] = ecole()->dans($this->etoiles->id, fn () => [
            Cours::create(['classe_id' => $this->quatriemeA['id'], 'matiere_id' => $this->matiereId('MATH'), 'jour_semaine' => 1, 'heure_debut' => '07:30', 'heure_fin' => '09:30']),
            Cours::create(['classe_id' => $this->quatriemeA['id'], 'matiere_id' => $this->matiereId('ANG'), 'jour_semaine' => 1, 'heure_debut' => '10:00', 'heure_fin' => '11:00']),
        ]);

        foreach ([['Abena', 'Luc', '677000001'], ['Ngono', 'Marie', '699111222'], ['Owona', 'Paul', '677000003']] as [$nom, $prenom, $tel]) {
            $data = test()->postJson('/api/v1/etoiles/inscriptions', [
                'annee_scolaire_id' => $this->annee->id, 'classe_id' => $this->quatriemeA['id'],
                'eleve' => ['nom' => $nom, 'prenom' => $prenom, 'sexe' => 'F', 'date_naissance' => '2013-03-12',
                    'tuteurs' => [['nom' => strtoupper($nom), 'prenom' => 'Parent', 'telephone' => $tel, 'lien' => 'mere']]],
            ])->assertCreated()->json('data');
            $this->inscriptions[$prenom] = $data['id'];
            $this->eleves[$prenom] = $data['eleve']['id'];
        }
    }

    /** Fixe l'horloge : « 07:40 » le lundi 14/09/2026 à Douala (06:40 UTC). */
    protected function alHeureDeDouala(string $heure, string $date = '2026-09-14'): void
    {
        $this->travelTo(CarbonImmutable::parse("$date $heure", 'Africa/Douala')->utc());
    }

    protected function connecter(Utilisateur $u): void
    {
        Sanctum::actingAs($u);
        nouvelleDemande();
    }

    protected function donnerDroit(Utilisateur $u, string $code): void
    {
        DB::table('utilisateur_permissions')->insert([
            'etablissement_id' => $u->etablissement_id, 'utilisateur_id' => $u->id,
            'permission_id' => DB::table('permissions')->where('code', $code)->value('id'),
        ]);
    }

    private function matiereId(string $code): int
    {
        return (int) DB::table('matieres')->where('classe_id', $this->quatriemeA['id'])->where('code', $code)->value('id');
    }

    /** Crée l'enseignant, sa matière en 4e A, et rend son compte. */
    private function enseignant(string $nom, string $prenom, string $tel, string $code, string $matiere): Utilisateur
    {
        $m = test()->postJson("/api/v1/etoiles/classes/{$this->quatriemeA['id']}/matieres", [
            'code' => $code, 'nom' => $matiere, 'coefficient' => 4, 'groupe' => 1,
        ])->assertCreated()->json('data');
        $prof = test()->postJson('/api/v1/etoiles/enseignants', [
            'civilite' => 'M.', 'nom' => $nom, 'prenom' => $prenom, 'telephone' => $tel, 'email' => null,
            'specialite' => $matiere, 'type_contrat' => 'permanent', 'heures_par_semaine' => 18,
        ])->assertCreated()->json('data');
        test()->postJson("/api/v1/etoiles/enseignants/{$prof['id']}/matieres", ['matiere_id' => $m['id'], 'remplacer' => false])->assertOk();

        return ecole()->dans($this->etoiles->id, fn () => Professeur::findOrFail($prof['id'])->compte()->firstOrFail());
    }
}
