<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Plateforme\Modeles\ConfigurationPlateforme;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\RegleTelephone;
use App\Socle\Contacts\Telephone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Numéro WhatsApp de l'équipe FRANCK SCHOOL (décision 091). Le formulaire
 * « Demander une démonstration » de la page d'accueil ouvre WhatsApp vers ce
 * numéro. Il est saisi par le propriétaire dans Paramètres, jamais écrit dans
 * le code : changer le numéro dans Paramètres change aussitôt la destination.
 */
class ContactController extends Controller
{
    private const CLE = 'contact.whatsapp';

    public function __construct(private Journaliser $journal) {}

    public function voir(): JsonResponse
    {
        return response()->json(['data' => ['whatsapp' => self::numero()]]);
    }

    public function modifier(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'whatsapp' => ['present', 'nullable', 'string', 'max:30', new RegleTelephone],
        ]);
        $auteur = $request->user();
        if (! $auteur instanceof Utilisateur) {
            throw new AccessDeniedHttpException;
        }

        $nouveau = Telephone::normaliser($donnees['whatsapp'] ?? null);
        if ($nouveau !== self::numero()) {
            ConfigurationPlateforme::updateOrCreate(['cle' => self::CLE], [
                'valeur' => $nouveau, 'rubrique' => 'contact', 'type' => 'texte',
                'description' => 'Numéro WhatsApp qui reçoit les demandes de démonstration', 'modifie_par' => $auteur->id,
            ]);
            $this->journal->ecrire($auteur, 'modification', 'Paramètres', 'configuration_plateforme', null,
                $nouveau === null ? 'Numéro WhatsApp des demandes retiré' : 'Numéro WhatsApp des demandes modifié');
        }

        return response()->json(['data' => ['whatsapp' => $nouveau]]);
    }

    public static function numero(): ?string
    {
        $valeur = ConfigurationPlateforme::where('cle', self::CLE)->value('valeur');

        return is_string($valeur) && $valeur !== '' ? $valeur : null;
    }
}
