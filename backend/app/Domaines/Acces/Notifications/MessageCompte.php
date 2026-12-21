<?php

namespace App\Domaines\Acces\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * E-mails du compte (lots 9b à 9d) : code de connexion, lien d'activation,
 * lien « mot de passe oublié ». Envoyé tout de suite (pas en file d'attente) :
 * la personne attend ce message devant son écran.
 */
class MessageCompte extends Notification
{
    /** @param  list<string>  $lignes */
    private function __construct(
        public string $sujet,
        public array $lignes,
        public ?string $bouton = null,
        public ?string $lien = null,
    ) {}

    public static function code(string $code, string $ecole): self
    {
        return new self('FRANCK SCHOOL : votre code de connexion', [
            "Votre code pour entrer dans l'espace de {$ecole} : {$code}",
            'Il est valable 10 minutes, une seule fois.',
            'Il vous est demandé parce que plusieurs mots de passe faux ont été tapés sur votre compte.',
            'Si vous n\'essayez pas de vous connecter, ne donnez ce code à personne et changez votre mot de passe.',
        ]);
    }

    public static function activation(string $lien, string $ecole): self
    {
        return new self('FRANCK SCHOOL : choisissez votre mot de passe', [
            "Un compte vous a été ouvert dans l'espace de {$ecole}.",
            'Ouvrez le lien pour choisir vous-même votre mot de passe. Personne d\'autre ne le connaîtra.',
            'Le lien est valable 72 heures, une seule fois.',
        ], 'Choisir mon mot de passe', $lien);
    }

    public static function reinitialisation(string $lien, string $ecole): self
    {
        return new self('FRANCK SCHOOL : nouveau mot de passe', [
            "Quelqu'un a demandé un nouveau mot de passe pour votre compte de {$ecole}.",
            'Le lien est valable 60 minutes, une seule fois. Après le changement, vos autres appareils sont déconnectés.',
            'Si ce n\'est pas vous, ne faites rien : votre mot de passe ne change pas.',
        ], 'Choisir un nouveau mot de passe', $lien);
    }

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $message = (new MailMessage)->subject($this->sujet)->greeting(__('Bonjour,'));
        foreach ($this->lignes as $i => $ligne) {
            $message->line($ligne);
            if ($i === 1 && $this->lien !== null) {
                $message->action((string) $this->bouton, $this->lien);
            }
        }

        return $message->salutation(__('FRANCK SCHOOL'));
    }
}
