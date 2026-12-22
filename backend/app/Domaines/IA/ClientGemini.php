<?php

namespace App\Domaines\IA;

use App\Socle\Http\ErreurExpliquee;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Seul endroit qui parle à Google Gemini. Il envoie une consigne et reçoit
 * des données rangées (JSON) : il ne connaît ni la base ni les élèves, et
 * Gemini ne reçoit aucun moyen d'agir sur le logiciel.
 */
final class ClientGemini
{
    /** Réflexion + réponse ; Google conseille au moins 32 768 pour ne pas couper la réponse. */
    private const JETONS_MAX = 32768;

    public static function configure(): bool
    {
        return trim((string) config('gemini.cle')) !== '';
    }

    /**
     * @param  list<array<string, mixed>>  $parties  textes et images de la demande
     * @param  array<string, mixed>  $schema  forme exacte de la réponse attendue
     */
    public function demander(string $consigne, array $parties, array $schema): ReponseGemini
    {
        try {
            $reponse = Http::baseUrl(rtrim((string) config('gemini.url'), '/').'/')
                ->withHeaders(['x-goog-api-key' => trim((string) config('gemini.cle'))])
                ->acceptJson()->asJson()
                ->connectTimeout(10)->timeout((int) config('gemini.delai_secondes'))
                ->post('models/'.config('gemini.modele').':generateContent', [
                    'systemInstruction' => ['parts' => [['text' => $consigne]]],
                    'contents' => [['role' => 'user', 'parts' => $parties]],
                    'generationConfig' => [
                        'responseMimeType' => 'application/json',
                        'responseJsonSchema' => $schema,
                        'maxOutputTokens' => self::JETONS_MAX,
                        'thinkingConfig' => ['thinkingLevel' => 'LOW'],
                    ],
                    // Google ne garde pas la demande dans le journal du projet.
                    'store' => false,
                ]);
        } catch (ConnectionException) {
            throw new ErreurExpliquee(503, __('L\'assistant ne répond pas. Réessayez dans quelques minutes : cette demande n\'est pas comptée.'));
        }

        if ($reponse->failed()) {
            $this->refuser($reponse);
        }

        return $this->lire($reponse);
    }

    private function refuser(Response $reponse): never
    {
        // Le code seulement : jamais la clé ni le corps (il peut répéter la demande).
        Log::warning('Gemini a refusé une demande.', ['statut' => $reponse->status()]);

        throw new ErreurExpliquee(502, match ($reponse->status()) {
            400, 401, 403, 404 => __('L\'assistant est mal réglé. Prévenez Franck School : cette demande n\'est pas comptée.'),
            default => __('L\'assistant est très demandé en ce moment. Réessayez dans quelques minutes : cette demande n\'est pas comptée.'),
        });
    }

    private function lire(Response $reponse): ReponseGemini
    {
        $texte = collect((array) $reponse->json('candidates.0.content.parts'))
            ->reject(fn (mixed $p) => (bool) data_get($p, 'thought'))
            ->map(fn (mixed $p) => (string) data_get($p, 'text'))->implode('');
        $donnees = json_decode($texte, true);
        $fin = $reponse->json('candidates.0.finishReason');

        if ($fin !== 'STOP' || ! is_array($donnees)) {
            Log::warning('Réponse de Gemini inutilisable.', ['fin' => $fin, 'blocage' => $reponse->json('promptFeedback.blockReason')]);

            throw new ErreurExpliquee(502, __('L\'assistant n\'a pas pu répondre. Posez la question autrement : cette demande n\'est pas comptée.'));
        }

        return new ReponseGemini($donnees, (int) $reponse->json('usageMetadata.promptTokenCount'),
            (int) $reponse->json('usageMetadata.candidatesTokenCount') + (int) $reponse->json('usageMetadata.thoughtsTokenCount'));
    }
}
