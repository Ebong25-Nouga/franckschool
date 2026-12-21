import { AlertCircle, CheckCircle2, Loader2, MailCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ErreurApi } from '../../lib/api';
import { CadreAuth } from './CadreAuth';
import { t } from '@/lib/langue';

/**
 * Mot de passe oublié, mode serveur (lot 9d, décision 104).
 * Personnel seulement : un lien d'une heure part par e-mail. Les parents demandent
 * un nouveau code au secrétariat (pas de SMS). La réponse est toujours la même, que
 * l'e-mail existe ou non : on ne peut pas deviner qui a un compte.
 */
const bouton = 'flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-brand-700 font-semibold text-white shadow-encre hover:bg-brand-800 disabled:opacity-60';
// eslint-disable-next-line react-refresh/only-export-components
export const REGLE_PERSONNEL = '8 caractères au moins, avec des lettres, des chiffres et un symbole (ex. @, !, #).';
// eslint-disable-next-line react-refresh/only-export-components
export const motDePasseSolide = (v: string) => v.length >= 8 && /\p{L}/u.test(v) && /\d/.test(v) && /[^\p{L}\d]/u.test(v);

function Erreur({ texte }: { texte: string }) {
  if (!texte) return null;
  return (
    <p role="alert" className="flex gap-2.5 rounded-xl bg-stylo-50 p-3.5 text-sm text-stylo-700">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {t(texte)}
    </p>
  );
}

export function DemandeServeur() {
  const [parametres] = useSearchParams();
  const [ecole, setEcole] = useState(() => (parametres.get('ecole') ?? '').replace(/[^a-z0-9-]/g, '').slice(0, 60));
  const [email, setEmail] = useState('');
  const [envoye, setEnvoye] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const demander = async (e: FormEvent) => {
    e.preventDefault();
    setErreur('');
    if (!ecole || !email.includes('@')) return setErreur(t('Saisissez le lien de votre école et votre e-mail.'));
    setEnvoi(true);
    try {
      const r = await api<{ message: string }>('/mot-de-passe-oublie', 'POST', { ecole, email: email.trim() });
      setEnvoye(r.message);
    } catch (x) {
      setErreur(x instanceof ErreurApi ? t(x.premier) : t('Envoi impossible. Réessayez.'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <CadreAuth titre={t('Pas de panique.')} texte={t('Un oubli arrive à tout le monde. Vous recevez un lien par e-mail et vous choisissez un nouveau mot de passe.')} retour={{ to: ecole ? `/${ecole}` : '/connexion', label: 'Retour à la connexion' }}>
      {envoye ? (
        <div role="status">
          <span className="grid size-14 place-items-center rounded-2xl bg-valide-50 text-valide"><MailCheck className="size-7" aria-hidden /></span>
          <h1 className="mt-5 font-display text-[30px] font-bold leading-tight tracking-[-0.03em]">{t('Regardez vos e-mails')}</h1>
          <p className="mt-2 text-encre-doux">{t(envoye)}</p>
          <p className="mt-2 text-[13px] text-encre-doux">{t('Le lien est valable 60 minutes. Pensez au dossier des courriers indésirables.')}</p>
        </div>
      ) : (
        <>
          <h1 className="font-display text-[34px] font-bold leading-tight tracking-[-0.03em]">{t('Mot de passe oublié')}</h1>
          <p className="mt-2 text-encre-doux">{t('Pour le personnel de l’école.')} <strong className="text-encre">{t('Parent ?')}</strong> {t('Demandez un nouveau code au secrétariat de l’école.')}</p>
          <form onSubmit={demander} className="mt-8 space-y-5" noValidate>
            <Erreur texte={t(erreur)} />
            <div>
              <label htmlFor="ecole" className="field-label">{t('Lien de votre école')}</label>
              <div className="flex items-center rounded-[10px] ring-1 ring-inset ring-papier-ligne focus-within:ring-2 focus-within:ring-brand-600">
                <span className="pl-3.5 text-sm text-encre-doux">{t('franckschool.cm/')}</span>
                <input id="ecole" value={ecole} onChange={(x) => setEcole(x.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} className="min-h-12 w-full min-w-0 rounded-[10px] bg-transparent px-1 outline-none" placeholder={t('etoiles-k7m')} maxLength={60} />
              </div>
            </div>
            <div>
              <label htmlFor="email" className="field-label">{t('E-mail')}</label>
              <input id="email" type="email" autoComplete="username" value={email} onChange={(x) => setEmail(x.target.value)} className="field-input" placeholder={t('nom@ecole.cm')} />
            </div>
            <button type="submit" disabled={envoi} className={bouton}>{envoi && <Loader2 className="size-4 animate-spin" aria-hidden />}{envoi ? t('Envoi…') : t('Recevoir le lien')}</button>
          </form>
        </>
      )}
    </CadreAuth>
  );
}

export function ReinitialiserServeur() {
  const { jeton = '' } = useParams();
  const nav = useNavigate();
  const [infos, setInfos] = useState<{ prenom: string; ecole: string; lien_ecole: string } | null>(null);
  const [invalide, setInvalide] = useState('');
  const [mdp, setMdp] = useState({ un: '', deux: '' });
  const [fini, setFini] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let actif = true;
    api<{ data: { prenom: string; ecole: string; lien_ecole: string } }>(`/reinitialiser/${encodeURIComponent(jeton)}`)
      .then((r) => actif && setInfos(r.data))
      .catch((x: unknown) => actif && setInvalide(x instanceof ErreurApi ? x.premier : 'Lien invalide.'));
    return () => {
      actif = false;
    };
  }, [jeton]);

  const enregistrer = async (e: FormEvent) => {
    e.preventDefault();
    setErreur('');
    if (!motDePasseSolide(mdp.un)) return setErreur(t(REGLE_PERSONNEL));
    if (mdp.un !== mdp.deux) return setErreur(t('Les deux mots de passe ne sont pas identiques.'));
    setEnvoi(true);
    try {
      const r = await api<{ data: { lien_ecole: string } }>(`/reinitialiser/${encodeURIComponent(jeton)}`, 'POST', { mot_de_passe: mdp.un, mot_de_passe_confirmation: mdp.deux });
      setFini(r.data.lien_ecole);
    } catch (x) {
      if (x instanceof ErreurApi && x.statut === 410) setInvalide(x.premier);
      else setErreur(x instanceof ErreurApi ? t(x.premier) : t('Enregistrement impossible. Réessayez.'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <CadreAuth titre={t('Choisissez un mot de passe solide.')} texte={t('Évitez votre date de naissance, votre nom ou celui de l’école. Une phrase courte est plus facile à retenir.')} retour={{ to: '/', label: 'Franck School' }}>
      {invalide ? (
        <>
          <h1 className="font-display text-[30px] font-bold leading-tight tracking-[-0.03em]">{t('Lien expiré')}</h1>
          <p className="mt-2 text-encre-doux">{t(invalide)}</p>
          <Link to="/mot-de-passe-oublie" className="mt-8 inline-flex min-h-12 items-center rounded-[10px] bg-brand-700 px-5 font-semibold text-white hover:bg-brand-800">{t('Demander un nouveau lien')}</Link>
        </>
      ) : fini ? (
        <div role="status">
          <span className="grid size-14 place-items-center rounded-2xl bg-valide-50 text-valide"><CheckCircle2 className="size-7" aria-hidden /></span>
          <h1 className="mt-5 font-display text-[30px] font-bold leading-tight tracking-[-0.03em]">{t('C’est fait')}</h1>
          <p className="mt-2 text-encre-doux">{t('Votre mot de passe est changé. Pour votre sécurité, vos autres appareils ont été déconnectés.')}</p>
          <button type="button" onClick={() => nav(`/${fini}`)} className={`${bouton} mt-8`}>{t('Se connecter')}</button>
        </div>
      ) : !infos ? (
        <p className="flex items-center gap-2 text-encre-doux" role="status"><Loader2 className="size-4 animate-spin" aria-hidden /> {t('Chargement…')}</p>
      ) : (
        <>
          <h1 className="font-display text-[32px] font-bold leading-tight tracking-[-0.03em]">{t('Bonjour')} {t(infos.prenom)}</h1>
          <p className="mt-2 text-encre-doux">{t('Nouveau mot de passe pour votre compte à')} {t(infos.ecole)}.</p>
          <form onSubmit={enregistrer} className="mt-8 space-y-5" noValidate>
            <Erreur texte={t(erreur)} />
            <div>
              <label htmlFor="m1" className="field-label">{t('Nouveau mot de passe')}</label>
              <input id="m1" type="password" autoComplete="new-password" value={mdp.un} onChange={(x) => setMdp({ ...mdp, un: x.target.value })} className="field-input" />
              <p className="mt-1.5 text-[13px] text-encre-doux">{t(REGLE_PERSONNEL)}</p>
            </div>
            <div>
              <label htmlFor="m2" className="field-label">{t('Retapez-le')}</label>
              <input id="m2" type="password" autoComplete="new-password" value={mdp.deux} onChange={(x) => setMdp({ ...mdp, deux: x.target.value })} className="field-input" />
            </div>
            <button type="submit" disabled={envoi} className={bouton}>{envoi && <Loader2 className="size-4 animate-spin" aria-hidden />}{t('Enregistrer')}</button>
          </form>
        </>
      )}
    </CadreAuth>
  );
}
