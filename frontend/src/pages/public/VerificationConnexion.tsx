import { localeDates } from '../../lib/langue';
import { AlertCircle, CheckCircle2, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CadreAuth } from './CadreAuth';
import { api, ErreurApi } from '../../lib/api';
import { t } from '@/lib/langue';

/**
 * Page du lien « Est-ce bien vous ? » (lot 9a, décision 101).
 * Rien n'est validé en ouvrant la page (les antivirus ouvrent parfois les liens) :
 * il faut choisir le nombre affiché sur l'écran de connexion, ou « Ce n'est pas moi ».
 */
type Demande = { choix: number[]; ip: string; appareil: string | null; date: string; expire_le: string };

export default function VerificationConnexion() {
  const { jeton = '' } = useParams();
  const [demande, setDemande] = useState<Demande | null>(null);
  const [fin, setFin] = useState<{ ok: boolean; texte: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    let actif = true;
    api<{ data: Demande }>(`/verification-connexion/${encodeURIComponent(jeton)}`)
      .then((r) => actif && setDemande(r.data))
      .catch((e: unknown) => actif && setFin({ ok: false, texte: e instanceof ErreurApi ? e.premier : 'Ce lien n’est plus valable.' }));
    return () => {
      actif = false;
    };
  }, [jeton]);

  const repondre = async (corps: { nombre: number } | { refus: true }) => {
    setEnvoi(true);
    setErreur('');
    try {
      const r = await api<{ message: string; data: { valide: boolean } }>(`/verification-connexion/${encodeURIComponent(jeton)}`, 'POST', corps);
      setFin({ ok: r.data.valide, texte: r.message });
    } catch (e) {
      // Lien expiré ou déjà utilisé : fin. Réseau : on peut réessayer (rien n'a été validé).
      if (e instanceof ErreurApi && e.statut === 410) setFin({ ok: false, texte: e.premier });
      else setErreur(e instanceof ErreurApi ? t(e.premier) : t('Envoi impossible. Réessayez.'));
    } finally {
      setEnvoi(false);
    }
  };

  const heure = (iso: string) => new Date(iso).toLocaleString(localeDates(), { timeZone: 'Africa/Douala', dateStyle: 'short', timeStyle: 'short' });

  return (
    <CadreAuth titre={t('Administration centrale')} texte={t('Chaque connexion est confirmée depuis votre boîte e-mail.')}>
      {fin ? (
        <>
          <span className={`grid size-14 place-items-center rounded-2xl ${fin.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-stylo-50 text-stylo'}`}>
            {fin.ok ? <CheckCircle2 className="size-7" aria-hidden /> : <ShieldAlert className="size-7" aria-hidden />}
          </span>
          <h1 className="mt-5 font-display text-[30px] font-bold leading-tight tracking-[-0.03em]">{fin.ok ? t('Connexion confirmée') : t('Connexion non confirmée')}</h1>
          <p className="mt-2 text-encre-doux" role="status">{t(fin.texte)}</p>
        </>
      ) : !demande ? (
        <p className="flex items-center gap-2 text-encre-doux"><Loader2 className="size-4 animate-spin" aria-hidden /> {t('Chargement…')}</p>
      ) : (
        <>
          <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-700"><ShieldCheck className="size-7" aria-hidden /></span>
          <h1 className="mt-5 font-display text-[30px] font-bold leading-tight tracking-[-0.03em]">{t('Est-ce bien vous ?')}</h1>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-encre-doux">{t('Heure')}</dt><dd>{heure(demande.date)}</dd>
            <dt className="text-encre-doux">{t('Adresse IP')}</dt><dd>{t(demande.ip)}</dd>
            <dt className="text-encre-doux">{t('Appareil')}</dt><dd>{demande.appareil ?? t('inconnu')}</dd>
          </dl>
          <p className="mt-6 font-semibold">{t('Choisissez le nombre affiché sur votre écran de connexion :')}</p>
          {erreur && (
            <div role="alert" className="mt-3 flex gap-2.5 rounded-xl bg-stylo-50 p-3.5 text-sm text-stylo-700">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t(erreur)}
            </div>
          )}
          <div className="mt-4 grid grid-cols-3 gap-3">
            {demande.choix.map((n) => (
              <button key={n} type="button" disabled={envoi} aria-label={t('Choisir le nombre {n}', { n })} onClick={() => void repondre({ nombre: n })} className="min-h-20 cursor-pointer rounded-2xl bg-white font-display text-[36px] font-bold ring-1 ring-inset ring-papier-ligne transition-colors hover:bg-brand-50 hover:ring-brand-300 focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60">
                {n}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm text-encre-doux">{t('Attention : un mauvais nombre annule la connexion.')}</p>
          <button type="button" disabled={envoi} onClick={() => void repondre({ refus: true })} className="mt-8 flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] font-semibold text-stylo-700 ring-1 ring-inset ring-stylo-200 hover:bg-stylo-50 disabled:opacity-60">
            <ShieldAlert className="size-4" aria-hidden /> {t('Ce n’est pas moi')}
          </button>
        </>
      )}
    </CadreAuth>
  );
}
