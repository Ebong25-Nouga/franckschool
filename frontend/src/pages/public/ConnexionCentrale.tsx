import { AlertCircle, Eye, EyeOff, KeyRound, Loader2, MailCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CadreAuth } from './CadreAuth';
import { accueilParEspace, useAuth, type ProfilServeur } from '../../auth';
import { api, ErreurApi } from '../../lib/api';
import { t } from '@/lib/langue';

/**
 * Connexion de l'administration centrale (lot 9a, décision 101), à l'adresse secrète.
 * 1. E-mail + mot de passe. 2. Un e-mail « Est-ce bien vous ? » part ; cet écran montre
 * un nombre. 3. Sur la page du lien, choisir ce nombre : cet écran entre tout seul.
 * Sans accès à l'e-mail : un code de secours noté sur papier.
 */
type Attente = { nombre: number; expireLe: number; emailParti: boolean };
type Reponse<T> = { data: T };
type Profil = ProfilServeur & { codes_secours_restants?: number | null };
const INTERVALLE_MS = 3000;

const message = (e: unknown) => (e instanceof ErreurApi ? e.premier : 'Connexion impossible. Réessayez.');

export default function ConnexionCentrale({ adresse }: { adresse: string }) {
  const { ouvrirSession } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [mdp, setMdp] = useState('');
  const [voir, setVoir] = useState(false);
  const [attente, setAttente] = useState<Attente | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  // L'attente et le code de secours peuvent répondre en même temps : on n'entre qu'une fois.
  const dejaEntre = useRef(false);

  const entrer = (profil: Profil) => {
    if (dejaEntre.current) return;
    dejaEntre.current = true;
    const s = ouvrirSession(profil);
    const reste = profil.codes_secours_restants;
    if (typeof reste === 'number' && reste <= 3) {
      window.alert(`Il ne vous reste que ${reste} code(s) de secours sur papier. Gardez-les précieusement.`);
    }
    nav(accueilParEspace[s.espace], { replace: true });
  };

  const soumettre = async (e: FormEvent) => {
    e.preventDefault();
    setErreur('');
    if (!email.trim() || !mdp) {
      setErreur(t('Saisissez votre e-mail et votre mot de passe.'));
      return;
    }
    setEnvoi(true);
    try {
      const r = await api<Reponse<{ nombre: number; expire_le: string; email_parti: boolean }>>('/connexion-centrale', 'POST', { adresse, email: email.trim(), mot_de_passe: mdp });
      setMdp('');
      setAttente({ nombre: r.data.nombre, expireLe: Date.parse(r.data.expire_le), emailParti: r.data.email_parti });
    } catch (err) {
      setErreur(message(err));
    } finally {
      setEnvoi(false);
    }
  };

  const recommencer = (texte: string) => {
    setAttente(null);
    setErreur(t(texte));
  };

  return (
    <CadreAuth titre={t('Administration centrale')} texte={t('Chaque connexion est confirmée depuis votre boîte e-mail.')}>
      {attente ? (
        <EcranAttente attente={attente} onEntrer={entrer} onRecommencer={recommencer} />
      ) : (
        <>
          <h1 className="font-display text-[34px] font-bold leading-tight tracking-[-0.03em]">{t('Connexion')}</h1>
          <p className="mt-2 text-encre-doux">{t('Administration centrale FRANCK SCHOOL.')}</p>
          <form onSubmit={soumettre} className="mt-9 space-y-5" noValidate>
            {erreur && <Alerte texte={t(erreur)} />}
            <div>
              <label htmlFor="email" className="field-label">{t('E-mail')}</label>
              <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="field-input" maxLength={190} />
            </div>
            <div>
              <label htmlFor="mdp" className="field-label">{t('Mot de passe')}</label>
              <div className="relative">
                <input id="mdp" type={voir ? 'text' : 'password'} autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input pr-12" maxLength={200} />
                <button type="button" onClick={() => setVoir(!voir)} className="absolute inset-y-0 right-0 grid w-12 cursor-pointer place-items-center text-encre-pale hover:text-encre" aria-label={voir ? t('Masquer le mot de passe') : t('Afficher le mot de passe')}>
                  {voir ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                </button>
              </div>
            </div>
            <button type="submit" disabled={envoi} className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-brand-700 font-semibold text-white shadow-encre transition-colors hover:bg-brand-800 disabled:opacity-60">
              {envoi && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {envoi ? t('Vérification…') : t('Continuer')}
            </button>
          </form>
        </>
      )}
    </CadreAuth>
  );
}

function EcranAttente({ attente, onEntrer, onRecommencer }: { attente: Attente; onEntrer: (p: Profil) => void; onRecommencer: (texte: string) => void }) {
  const [reste, setReste] = useState(() => Math.max(0, attente.expireLe - Date.now()));
  const [code, setCode] = useState('');
  const [erreurCode, setErreurCode] = useState('');
  const [envoi, setEnvoi] = useState(false);
  // Les fonctions du parent changent à chaque rendu : on garde la dernière sans relancer l'attente.
  const rappels = useRef({ onEntrer, onRecommencer });
  useEffect(() => {
    rappels.current = { onEntrer, onRecommencer };
  });

  // Toutes les 3 secondes : le lien de l'e-mail a-t-il été validé ?
  useEffect(() => {
    let actif = true;
    let enCours = false;
    const demander = async () => {
      if (enCours) return;
      enCours = true;
      try {
        const r = await api<Reponse<Profil | { etape: 'attente' }>>('/connexion-centrale/attente');
        if (actif && 'espace' in r.data) rappels.current.onEntrer(r.data);
      } catch (e) {
        // Refus, lien expiré ou compte bloqué : on recommence. Réseau coupé, serveur occupé (429, 5xx) : on réessaie au tour suivant.
        if (actif && e instanceof ErreurApi && [401, 403, 410, 422].includes(e.statut)) rappels.current.onRecommencer(e.premier);
      } finally {
        enCours = false;
      }
    };
    const id = setInterval(() => {
      setReste(Math.max(0, attente.expireLe - Date.now()));
      void demander();
    }, INTERVALLE_MS);
    return () => {
      actif = false;
      clearInterval(id);
    };
  }, [attente.expireLe]);

  const secours = async (e: FormEvent) => {
    e.preventDefault();
    setErreurCode('');
    if (!code.trim()) {
      setErreurCode('Tapez un de vos codes de secours (exemple : 4827-1935).');
      return;
    }
    setEnvoi(true);
    try {
      const r = await api<Reponse<Profil>>('/connexion-centrale/secours', 'POST', { code: code.trim() });
      onEntrer(r.data);
    } catch (err) {
      if (err instanceof ErreurApi && err.statut === 410) onRecommencer(err.premier);
      else setErreurCode(message(err));
    } finally {
      setEnvoi(false);
    }
  };

  const minutes = Math.floor(reste / 60000);
  const secondes = Math.floor((reste % 60000) / 1000);

  return (
    <>
      <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-700"><MailCheck className="size-7" aria-hidden /></span>
      <h1 className="mt-5 font-display text-[30px] font-bold leading-tight tracking-[-0.03em]">{t('Est-ce bien vous ?')}</h1>
      {attente.emailParti ? (
        <p className="mt-2 text-encre-doux">{t('Un e-mail vient de partir. Ouvrez le lien, puis choisissez ce nombre :')}</p>
      ) : (
        <Alerte texte={t('L’e-mail de vérification n’a pas pu partir. Entrez avec un code de secours ci-dessous, ou cliquez « Recommencer » dans un instant.')} />
      )}
      <p className="mt-6 rounded-2xl bg-brand-50 py-6 text-center font-display text-[64px] font-bold leading-none tracking-[-0.02em] text-brand-800">
        <span className="sr-only">{t('Nombre à choisir :')} </span>
        {attente.nombre}
      </p>
      {/* Le compte à rebours n'est pas lu à voix haute toutes les 3 secondes. */}
      <p className="mt-4 flex items-center gap-2 text-sm text-encre-doux">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        <span role="status">{t('En attente de votre confirmation…')}</span>
        <span>{reste > 0 ? t('lien valable {minutes} min {v2} s', { minutes, v2: String(secondes).padStart(2, '0') }) : t('lien expiré')}</span>
      </p>
      <p className="mt-2 text-sm text-encre-doux">{t('Cette page s’ouvre toute seule dès que vous avez choisi le bon nombre.')}</p>

      <details open={!attente.emailParti} className="mt-8 rounded-xl ring-1 ring-inset ring-papier-ligne">
        <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-semibold"><KeyRound className="size-4" aria-hidden /> {t('Pas d’accès à votre e-mail ?')}</summary>
        <form onSubmit={secours} className="space-y-3 px-4 pb-4" noValidate>
          <p className="text-sm text-encre-doux">{t('Tapez un des 10 codes de secours notés sur papier. Chaque code sert une seule fois.')}</p>
          {erreurCode && <Alerte texte={t(erreurCode)} />}
          <label htmlFor="code" className="field-label">{t('Code de secours')}</label>
          <input id="code" type="text" inputMode="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className="field-input" placeholder="4827-1935" maxLength={20} />
          <button type="submit" disabled={envoi} className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-encre font-semibold text-white disabled:opacity-60">
            {envoi && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {t('Entrer avec ce code')}
          </button>
        </form>
      </details>

      <button type="button" onClick={() => onRecommencer('')} className="mt-6 cursor-pointer text-sm font-semibold text-brand-700 hover:underline">{t('Recommencer')}</button>
    </>
  );
}

function Alerte({ texte }: { texte: string }) {
  return (
    <div role="alert" className="flex gap-2.5 rounded-xl bg-stylo-50 p-3.5 text-sm text-stylo-700">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {t(texte)}
    </div>
  );
}
