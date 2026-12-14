<?php

namespace App\Domaines\Journal;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use LogicException;

/**
 * Écrit une ligne du journal. À appeler DANS la transaction de l'action :
 * si l'action est annulée, la ligne l'est aussi ; si l'écriture du journal
 * échoue, l'action est annulée (jamais de changement sans trace).
 */
final class Journaliser
{
    public function __construct(private EcoleCourante $ecole, private Request $request) {}

    /**
     * @param  array<string, mixed>  $proprietes  avant / après, motif…
     */
    public function ecrire(
        Utilisateur $auteur,
        string $action,
        string $module,
        string $sujetType,
        ?int $sujetId,
        string $description,
        array $proprietes = [],
    ): JournalActivite {
        if (! in_array($action, JournalActivite::ACTIONS, true)) {
            throw new LogicException("Action de journal inconnue : {$action}.");
        }

        return JournalActivite::create([
            'etablissement_id' => $this->ecole->id(),
            'utilisateur_id' => $auteur->id,
            'action' => $action,
            'module' => $module,
            'sujet_type' => $sujetType,
            'sujet_id' => $sujetId,
            'description' => Str::limit($description, 250),
            'proprietes' => $proprietes === [] ? null : $proprietes,
            'adresse_ip' => $this->request->ip(),
            'navigateur' => Str::limit((string) $this->request->userAgent(), 250, ''),
        ]);
    }
}
