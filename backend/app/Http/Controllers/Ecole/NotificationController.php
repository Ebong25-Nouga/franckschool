<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Notifications\Actions\Notifier;
use App\Domaines\Notifications\Modeles\Notification;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * La cloche de chaque personne (décision 089), dans l'école courante :
 * ses messages, « lu », « tout lu », « ranger » ; ses préférences
 * d'envoi (e-mail, téléphone) ; l'accord du téléphone pour les notifications.
 * Aucun droit particulier : chacun ne voit et ne touche que SES messages.
 */
class NotificationController extends Controller
{
    private const LIMITE = 50;

    /** Services de notification des navigateurs : le serveur n'envoie jamais vers une autre adresse. */
    private const SERVICES_PUSH = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'];

    private const SUFFIXES_PUSH = ['.notify.windows.com', '.push.apple.com'];

    /** Un compte ne garde pas plus de 10 téléphones ou navigateurs. */
    private const APPAREILS_MAX = 10;

    public function lister(Request $request): JsonResponse
    {
        $moi = $this->utilisateur($request);
        $base = Notification::where('utilisateur_id', $moi->id)->whereNull('archivee_le');

        return response()->json([
            'data' => (clone $base)->latest('created_at')->orderByDesc('id')->limit(self::LIMITE)->get()->map(fn (Notification $n) => [
                'id' => $n->id, 'type' => $n->type, 'categorie' => $n->categorie, 'titre' => $n->titre, 'texte' => $n->texte,
                'lien' => $n->lien, 'lue' => $n->lue_le !== null, 'le' => $n->created_at->toIso8601String(),
            ])->all(),
            'meta' => ['non_lues' => (clone $base)->whereNull('lue_le')->count()],
        ]);
    }

    public function lire(Request $request, string $notification): Response
    {
        $this->sienne($request, $notification)->forceFill(['lue_le' => now()])->save();

        return response()->noContent();
    }

    public function toutLire(Request $request): Response
    {
        Notification::where('utilisateur_id', $this->utilisateur($request)->id)->whereNull('lue_le')->update(['lue_le' => now()]);

        return response()->noContent();
    }

    public function archiver(Request $request, string $notification): Response
    {
        $n = $this->sienne($request, $notification);
        $n->forceFill(['archivee_le' => now(), 'lue_le' => $n->lue_le ?? now()])->save();

        return response()->noContent();
    }

    public function preferences(Request $request): JsonResponse
    {
        $moi = $this->utilisateur($request);

        return response()->json(['data' => [
            'preferences' => Notifier::preferences($moi),
            'email' => $moi->email !== null,
            'telephone_active' => $moi->pushSubscriptions()->exists(),
            'cle_publique' => config('webpush.vapid.public_key'),
        ]]);
    }

    public function enregistrerPreferences(Request $request): JsonResponse
    {
        $regles = ['preferences' => ['required', 'array:'.implode(',', Notifier::CATEGORIES)]];
        foreach (Notifier::CATEGORIES as $c) {
            $regles["preferences.{$c}"] = ['sometimes', 'array:email,push'];
            $regles["preferences.{$c}.email"] = ['sometimes', 'boolean'];
            $regles["preferences.{$c}.push"] = ['sometimes', 'boolean'];
        }
        $d = $request->validate($regles);

        $moi = $this->utilisateur($request);
        $nouvelles = Notifier::preferences($moi);
        foreach ($d['preferences'] as $categorie => $canaux) {
            foreach ($canaux as $canal => $valeur) {
                $nouvelles[$categorie][$canal] = (bool) $valeur;
            }
        }
        $moi->forceFill(['preferences_notifications' => $nouvelles])->save();

        return response()->json(['data' => ['preferences' => $nouvelles]]);
    }

    /** Le téléphone (ou le navigateur) a dit « oui » : on garde son adresse d'envoi. */
    public function abonner(Request $request): Response
    {
        $d = $request->validate([
            'endpoint' => ['required', 'string', 'max:1024', 'url:https', function (string $attribut, mixed $valeur, \Closure $echec) {
                if (! self::adressePushSure((string) $valeur)) {
                    $echec('Ce service de notification n\'est pas reconnu.');
                }
            }],
            'keys.p256dh' => ['required', 'string', 'max:255'],
            'keys.auth' => ['required', 'string', 'max:255'],
            'content_encoding' => ['sometimes', 'nullable', Rule::in(['aesgcm', 'aes128gcm'])],
        ]);

        $moi = $this->utilisateur($request);
        $dejaLa = $moi->pushSubscriptions()->where('endpoint', $d['endpoint'])->exists();
        if (! $dejaLa && $moi->pushSubscriptions()->count() >= self::APPAREILS_MAX) {
            throw ValidationException::withMessages(['endpoint' => __('Vous avez déjà activé :valeur appareils. Désactivez-en un d\'abord.', ['valeur' => self::APPAREILS_MAX])]);
        }
        $moi->updatePushSubscription($d['endpoint'], $d['keys']['p256dh'], $d['keys']['auth'], $d['content_encoding'] ?? 'aes128gcm');

        return response()->noContent();
    }

    public function desabonner(Request $request): Response
    {
        $d = $request->validate(['endpoint' => ['required', 'string', 'max:500']]);
        $this->utilisateur($request)->deletePushSubscription($d['endpoint']);

        return response()->noContent();
    }

    /** Adresse d'envoi sûre : https, port normal, sans identifiant ni caractère piège, chez un service connu. */
    public static function adressePushSure(string $url): bool
    {
        $p = parse_url($url);
        if ($p === false || preg_match('/[\\\\\s]/', $url) || isset($p['user']) || isset($p['pass'])
            || ($p['scheme'] ?? '') !== 'https' || (isset($p['port']) && $p['port'] !== 443)) {
            return false;
        }

        return self::servicePushConnu((string) ($p['host'] ?? ''));
    }

    public static function servicePushConnu(string $hote): bool
    {
        $hote = strtolower($hote);

        return in_array($hote, self::SERVICES_PUSH, true)
            || collect(self::SUFFIXES_PUSH)->contains(fn (string $s) => str_ends_with($hote, $s));
    }

    /** Un message d'une autre personne (ou d'une autre école) n'existe pas pour moi. */
    private function sienne(Request $request, string $id): Notification
    {
        return Notification::whereKey($id)->where('utilisateur_id', $this->utilisateur($request)->id)->first()
            ?? throw new NotFoundHttpException(__('Notification introuvable.'));
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur ? $u : throw new AccessDeniedHttpException;
    }
}
