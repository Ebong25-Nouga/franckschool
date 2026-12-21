<?php

namespace App\Domaines\Acces\Notifications;

use App\Domaines\Acces\Modeles\ValidationConnexion;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * E-mail « Est-ce bien vous ? » (lot 9a, décision 101). Envoyé tout de suite,
 * pas en file d'attente : l'écran de connexion attend cet e-mail.
 * Le lien ouvre une page (aucun clic dans l'e-mail ne valide quoi que ce soit :
 * les antivirus de messagerie ouvrent parfois les liens tout seuls).
 */
class VerifierConnexion extends Notification
{
    public function __construct(public string $jeton, public ValidationConnexion $demande) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $lien = rtrim((string) config('app.frontend_url'), '/').'/verification-connexion/'.$this->jeton;

        return (new MailMessage)
            ->subject(__('FRANCK SCHOOL : est-ce bien vous ?'))
            ->greeting(__('Bonjour,'))
            ->line(__('Quelqu\'un vient de taper votre e-mail et votre mot de passe sur la page de l\'administration centrale.'))
            ->line(__('Heure : :valeur', ['valeur' => $this->demande->created_at->timezone('Africa/Douala')->format('d/m/Y à H:i')]))
            ->line(__('Adresse IP : :ip', ['ip' => $this->demande->ip]))
            ->line(__('Appareil : :valeur', ['valeur' => $this->demande->appareil ?? 'inconnu']))
            ->action(__('Vérifier cette connexion'), $lien)
            ->line(__('Sur la page, choisissez le nombre affiché sur votre écran de connexion. Le lien est valable :valeur minutes, une seule fois.', ['valeur' => ValidationConnexion::DUREE_MINUTES]))
            ->line(__('Si ce n\'est pas vous : ouvrez le lien, cliquez « Ce n\'est pas moi », puis changez votre mot de passe.'))
            ->salutation(__('FRANCK SCHOOL'));
    }
}
