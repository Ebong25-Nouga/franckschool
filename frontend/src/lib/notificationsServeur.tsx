/**
 * La cloche en mode serveur (lot 6, décision 089). Pas de SMS pour l'instant :
 * la cloche dans l'application, l'e-mail, et la notification sur le téléphone.
 * Exemple : Marie est absente en Maths → sa maman voit « Absence de NGONO Marie ».
 */
import { Archive, Bell, BellRing, CheckCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Titre } from '@/components/espace';
import { Button, useToast } from '@/components/kit';
import { cn } from '@/lib/utils';
import { api, ecole, ErreurApi } from './api';

export interface NotificationServeur {
  id: string;
  type: string;
  categorie: Categorie;
  titre: string;
  texte: string;
  lien: string | null;
  lue: boolean;
  le: string;
}
type Categorie = 'absences' | 'notes' | 'paiements' | 'informations';
type Preferences = Record<Categorie, { email: boolean; push: boolean }>;

const CATEGORIES: { code: Categorie; label: string }[] = [
  { code: 'absences', label: 'Absences et retards' },
  { code: 'notes', label: 'Notes et relevés' },
  { code: 'paiements', label: 'Paiements' },
  { code: 'informations', label: 'Informations (salle, emploi du temps)' },
];
const RAFRAICHIR_MS = 60_000;
/** Une page change une notification : la cloche de l'en-tête se met à jour tout de suite. */
const SIGNAL = 'franckschool:notifications';

/** Messages de la cloche, relus toutes les minutes. `actif` = false en démonstration. */
// eslint-disable-next-line react-refresh/only-export-components
export function useClocheServeur(actif = true) {
  const [liste, setListe] = useState<NotificationServeur[]>([]);
  const [nonLues, setNonLues] = useState(0);
  const relire = useCallback(() => {
    api<{ data: NotificationServeur[]; meta: { non_lues: number } }>(ecole('/notifications'))
      .then((r) => {
        setListe(r.data);
        setNonLues(r.meta.non_lues);
      })
      .catch(() => undefined); // la cloche reste telle quelle jusqu'au prochain essai
  }, []);
  useEffect(() => {
    if (!actif) return;
    relire();
    const t = window.setInterval(relire, RAFRAICHIR_MS);
    window.addEventListener(SIGNAL, relire);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(SIGNAL, relire);
    };
  }, [actif, relire]);
  const agir = useCallback(async (chemin: string) => {
    await api(ecole(`/notifications${chemin}`), 'POST');
    window.dispatchEvent(new Event(SIGNAL));
  }, []);
  return {
    liste,
    nonLues,
    lire: (id: string) => agir(`/${id}/lue`),
    toutLire: () => agir('/tout-lu'),
    archiver: (id: string) => agir(`/${id}/archiver`),
  };
}

// eslint-disable-next-line react-refresh/only-export-components
export const quandNotification = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Page « Notifications » des espaces direction, enseignant et parent en mode serveur. */
export function PageNotificationsServeur() {
  const { liste, nonLues, lire, toutLire, archiver } = useClocheServeur();
  const toast = useToast();
  const essayer = (action: Promise<unknown>) => action.catch((e) => toast(e instanceof ErreurApi ? e.premier : 'Action impossible.'));
  return (
    <>
      <Titre titre="Notifications" texte="Les messages de l’école pour vous. Choisissez plus bas ce qui arrive aussi par e-mail ou sur votre téléphone." />
      <section className="rounded-[22px] bg-white shadow-feuille">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-papier-ligne/70 px-5 py-4 sm:px-6">
          <p className="font-semibold">{nonLues > 0 ? `${nonLues} non lue(s)` : 'Tout est lu'}</p>
          {nonLues > 0 && <Button variant="secondary" icon={CheckCheck} onClick={() => essayer(toutLire())}>Tout marquer comme lu</Button>}
        </div>
        {liste.length === 0 ? (
          <p className="p-8 text-center text-sm text-encre-doux">Aucune notification.</p>
        ) : (
          <ul className="divide-y divide-papier-ligne/70">
            {liste.map((n) => (
              <li key={n.id} className={cn('flex items-start gap-3 px-5 py-4 sm:px-6', !n.lue && 'bg-brand-50/40')}>
                <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Bell className="size-4" aria-hidden /></span>
                <Link to={n.lien ?? '#'} onClick={() => !n.lue && essayer(lire(n.id))} className="min-w-0 flex-1">
                  <span className="block font-semibold">{n.titre}{!n.lue && <span className="sr-only"> (non lue)</span>}</span>
                  <span className="block text-[13.5px] text-encre-doux">{n.texte}</span>
                  <span className="mt-1 block text-xs text-encre-pale">{quandNotification(n.le)}</span>
                </Link>
                <button onClick={() => essayer(archiver(n.id))} aria-label={`Ranger « ${n.titre} »`} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl text-encre-doux hover:bg-papier hover:text-encre">
                  <Archive className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ChoixEnvoi />
    </>
  );
}

/** Clé publique VAPID (texte base64url) → octets, comme l'attend PushManager. */
function octets(cle: string): Uint8Array<ArrayBuffer> {
  const b64 = (cle + '='.repeat((4 - (cle.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

interface Reglages {
  preferences: Preferences;
  email: boolean;
  telephone_active: boolean;
  cle_publique: string | null;
}

function ChoixEnvoi() {
  const toast = useToast();
  const [d, setD] = useState<Reglages | null>(null);
  useEffect(() => {
    api<{ data: Reglages }>(ecole('/notifications/preferences')).then((r) => setD(r.data)).catch(() => undefined);
  }, []);
  if (!d) return null;

  const changer = async (c: Categorie, canal: 'email' | 'push', valeur: boolean) => {
    const avant = d.preferences;
    setD((x) => (x ? { ...x, preferences: { ...x.preferences, [c]: { ...x.preferences[c], [canal]: valeur } } } : x)); // coché tout de suite
    try {
      const r = await api<{ data: { preferences: Preferences } }>(ecole('/notifications/preferences'), 'PUT', { preferences: { [c]: { [canal]: valeur } } });
      setD((x) => (x ? { ...x, preferences: r.data.preferences } : x));
    } catch (e) {
      setD((x) => (x ? { ...x, preferences: avant } : x));
      toast(e instanceof ErreurApi ? e.premier : 'Choix non enregistré.');
    }
  };
  const telephonePossible = 'serviceWorker' in navigator && 'PushManager' in window && !!d.cle_publique;
  const activerTelephone = async () => {
    try {
      if ((await Notification.requestPermission()) !== 'granted') {
        toast('Le téléphone a refusé les notifications. Autorisez-les dans les réglages du navigateur.');
        return;
      }
      await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
      const sw = await navigator.serviceWorker.ready;
      const abonnement = await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(d.cle_publique!) });
      await api(ecole('/notifications/telephone'), 'POST', abonnement.toJSON());
      setD((x) => (x ? { ...x, telephone_active: true } : x));
      toast('Ce téléphone recevra les notifications.');
    } catch (e) {
      toast(e instanceof ErreurApi ? e.premier : 'Impossible d’activer les notifications sur cet appareil.');
    }
  };

  return (
    <section className="mt-6 rounded-[22px] bg-white p-5 shadow-feuille sm:p-6">
      <h2 className="font-display text-lg font-semibold">Recevoir aussi</h2>
      <p className="mt-1 text-[13.5px] text-encre-doux">
        Tout arrive dans la cloche. Cochez ce qui doit aussi partir par e-mail ou sur ce téléphone.
        {!d.email && ' Aucune adresse e-mail n’est enregistrée pour votre compte : l’e-mail ne partira pas.'}
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[300px] text-sm">
          <caption className="sr-only">Envoi par catégorie</caption>
          <thead>
            <tr className="text-left text-encre-doux"><th className="py-2 font-medium">Catégorie</th><th className="w-20 py-2 text-center font-medium">E-mail</th><th className="w-20 py-2 text-center font-medium">Téléphone</th></tr>
          </thead>
          <tbody className="divide-y divide-papier-ligne/70">
            {CATEGORIES.map(({ code, label }) => (
              <tr key={code}>
                <td className="py-2.5 pr-2">{label}</td>
                {(['email', 'push'] as const).map((canal) => (
                  <td key={canal} className="py-2.5 text-center">
                    <input
                      type="checkbox"
                      className="size-5 cursor-pointer accent-brand-600"
                      aria-label={`${label} : ${canal === 'email' ? 'e-mail' : 'téléphone'}`}
                      checked={d.preferences[code][canal]}
                      onChange={(e) => changer(code, canal, e.target.checked)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4">
        {d.telephone_active ? (
          <p className="flex items-center gap-2 text-sm font-semibold text-valide-700"><BellRing className="size-4" aria-hidden /> Notifications activées sur un appareil.</p>
        ) : telephonePossible ? (
          <Button icon={BellRing} onClick={activerTelephone}>Activer sur ce téléphone</Button>
        ) : (
          <p className="text-[13px] text-encre-pale">Ce navigateur ne peut pas recevoir de notifications.</p>
        )}
      </div>
    </section>
  );
}
