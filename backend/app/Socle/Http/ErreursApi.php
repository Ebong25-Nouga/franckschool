<?php

namespace App\Socle\Http;

use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/**
 * Erreurs de l'API, en français et toujours au même format (Q3) :
 * { "message": "…" } (+ "errors" pour une erreur de saisie, gérée par Laravel).
 *
 * - Jamais de nom interne : « Élément introuvable. » au lieu de
 *   « No query results for model [App\…\Role] 5 ».
 * - Un message métier en français donné par le code (abort(409, '…')) est gardé.
 * - En production, une panne répond seulement « Une erreur est survenue » ;
 *   le détail est écrit dans le journal du serveur.
 */
final class ErreursApi
{
    public const MESSAGES = [
        400 => 'La demande est incorrecte.',
        401 => 'Vous devez être connecté.',
        403 => 'Vous n\'avez pas le droit de faire cette action.',
        404 => 'Élément introuvable.',
        405 => 'Méthode non autorisée.',
        409 => 'Cette action est en conflit avec l\'état actuel des données.',
        413 => 'Le fichier envoyé est trop volumineux.',
        419 => 'Votre session a expiré. Rechargez la page.',
        429 => 'Trop de demandes. Réessayez dans quelques instants.',
        500 => 'Une erreur est survenue. Réessayez plus tard.',
        503 => 'Le service est momentanément indisponible. Réessayez plus tard.',
    ];

    private const MESSAGE_4XX = 'La demande n\'a pas pu être traitée.';

    /** Codes pour lesquels on ne montre jamais le message d'origine (technique ou en anglais). */
    private const TOUJOURS_GENERIQUE = [401, 404, 405, 419, 429];

    /** Messages par défaut de Laravel et Symfony, en anglais : remplacés. */
    private const MESSAGES_ANGLAIS = ['This action is unauthorized.', 'Forbidden', 'Bad Request', 'Conflict'];

    public static function concerne(Request $request): bool
    {
        return $request->is('api/*') || $request->expectsJson();
    }

    /** Réponse JSON en français, ou null pour laisser Laravel répondre (erreurs de saisie, détail en développement). */
    public static function reponse(Throwable $erreur): ?JsonResponse
    {
        if ($erreur instanceof ValidationException) {
            return null;
        }

        if ($erreur instanceof AuthenticationException) {
            return self::json(401);
        }

        if ($erreur instanceof ErreurExpliquee) {
            return self::json($erreur->getStatusCode(), $erreur->getMessage());
        }

        if ($erreur instanceof HttpExceptionInterface) {
            $statut = $erreur->getStatusCode();

            return self::json($statut, self::messagePour($statut, $erreur->getMessage()), $erreur->getHeaders());
        }

        return config('app.debug') ? null : self::json(500);
    }

    private static function messagePour(int $statut, string $message): string
    {
        $generique = __(self::MESSAGES[$statut] ?? ($statut >= 500 ? self::MESSAGES[500] : self::MESSAGE_4XX));

        if ($statut >= 500 || in_array($statut, self::TOUJOURS_GENERIQUE, true)) {
            return $generique;
        }

        return trim($message) === '' || in_array($message, self::MESSAGES_ANGLAIS, true) ? $generique : __($message);
    }

    /** @param  array<string, string>  $entetes */
    private static function json(int $statut, ?string $message = null, array $entetes = []): JsonResponse
    {
        // Lot 10 : en anglais, le texte français sert de clé dans lang/en.json.
        return new JsonResponse(['message' => $message ?? __(self::MESSAGES[$statut])], $statut, $entetes);
    }
}
