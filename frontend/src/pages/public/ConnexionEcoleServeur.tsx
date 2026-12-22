import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, MailCheck } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { accueilParEspace, useAuth, type ProfilServeur } from '../../auth';
import { Segmented } from '../../components/kit';
import { api, ErreurApi } from '../../lib/api';
import { CadreAuth } from './CadreAuth';
import { t } from '@/lib/langue';

/**
 * Page de connexion d'une école, mode serveur (lots 9b et 9c, décisions 102, 103 et 106).
 * franckschool.cm/etoiles-k7m :
 *  - Parent : son téléphone + le code de 6 chiffres donné par le secrétariat (il ne
 *    change pas de lui-même) ; 5 codes faux : 15 minutes d'attente ; 10 en 24 h :
 *    compte bloqué jusqu'au « Nouveau code » (décision 115).
 *  - Personnel : e-mail + mot de passe ; après des essais faux, un code part par e-mail.
 */
type Qui = 'parent' | 'personnel';
type Etape = 'connexion' | 'code';

const bouton = 'flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-brand-700 font-semibold text-white shadow-encre hover:bg-brand-800 disabled:opacity-60';
const six = (v: string) => v.replace(/\D/g, '').slice(0, 6);

export default function ConnexionEcoleServeur({ lien, nom }: { lien: string; nom: string }) {
  const { ouvrirSession } = useAuth();
  const nav = useNavigate();
  const [qui, setQui] = useState<Qui>('parent');
  const [etape, setEtape] = useState<Etape>('connexion');
  const [tel, setTel] = useState('');
  const [email, setEmail] = useState('');
  const [secret, setSecret] = useState('');
  const [voir, setVoir] = useState(false);
  const [codeEmail, setCodeEmail] = useState('');
  const [emailMasque, setEmailMasque] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const entrer = (profil: ProfilServeur) => nav(accueilParEspace[ouvrirSession(profil).espace]);
  const recommencer = () => {
    setErreur('');
    setEtape('connexion');
    setSecret('');
    setCodeEmail('');
  };

  /** Envoie, montre l'erreur du serveur ; 410 (code périmé) ramène au début. */
  const envoyer = async (action: () => Promise<void>) => {
    setErreur('');
    setEnvoi(true);
    try {
      await action();
    } catch (e) {
      if (e instanceof ErreurApi && e.statut === 410) recommencer();
      setErreur(e instanceof ErreurApi ? t(e.premier) : t('Connexion impossible. Réessayez.'));
    } finally {
      setEnvoi(false);
    }
  };

  const connexionParent = (ev: FormEvent) => {
    ev.preventDefault();
    if (!/^(\+?237)?6\d{8}$/.test(tel.replace(/[\s.-]/g, ''))) return setErreur(t('Saisissez le numéro enregistré par l’école (6XX XX XX XX).'));
    if (!/^\d{6}$/.test(secret)) return setErreur(t('Le code a 6 chiffres.'));
    void envoyer(async () => {
      const r = await api<{ data: ProfilServeur }>('/connexion-parent', 'POST', { ecole: lien, telephone: tel, code: secret });
      entrer(r.data);
    });
  };

  const connexionPersonnel = (ev: FormEvent) => {
    ev.preventDefault();
    if (!email.trim() || !secret) return setErreur(t('Saisissez votre e-mail et votre mot de passe.'));
    void envoyer(async () => {
      const r = await api<{ data: ProfilServeur | { code_requis: true; email: string } }>('/connexion', 'POST', { ecole: lien, email: email.trim(), mot_de_passe: secret });
      if ('code_requis' in r.data) {
        setEmailMasque(r.data.email);
        setSecret('');
        setEtape('code');
        return;
      }
      entrer(r.data);
    });
  };

  const entrerAvecCode = (ev: FormEvent) => {
    ev.preventDefault();
    if (!/^\d{6}$/.test(codeEmail)) return setErreur(t('Le code a 6 chiffres.'));
    void envoyer(async () => {
      const r = await api<{ data: ProfilServeur }>('/connexion/code', 'POST', { code: codeEmail });
      entrer(r.data);
    });
  };

  return (
    <CadreAuth titre={t(nom)} texte={t('Notes, absences, emplois du temps et paiements : tout votre établissement, où que vous soyez.')} retour={{ to: '/', label: 'Franck School' }}>
      <div className="flex items-center gap-3 rounded-2xl bg-brand-50/70 p-3.5 ring-1 ring-inset ring-brand-100">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-700 font-display text-[15px] font-extrabold text-white" aria-hidden>{nom.replace(/[^A-ZÀ-Ý]/g, '').slice(0, 3) || nom.slice(0, 2).toUpperCase()}</span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate font-semibold">{t(nom)}</span>
          <span className="block truncate text-[13px] text-encre-doux">{t('franckschool.cm/')}{t(lien)}</span>
        </span>
      </div>

      {etape === 'connexion' && (
        <>
          <h1 className="mt-8 font-display text-[32px] font-bold leading-tight tracking-[-0.03em]">{t('Connexion')}</h1>
          <div className="mt-5">
            <Segmented<Qui>
              label={t('Je suis')}
              value={qui}
              onChange={(v) => {
                setQui(v);
                setErreur('');
                setSecret('');
              }}
              options={[{ value: 'parent', label: 'Parent' }, { value: 'personnel', label: 'Personnel de l’école' }]}
            />
          </div>

          {qui === 'parent' ? (
            <form onSubmit={connexionParent} className="mt-6 space-y-5" noValidate>
              <Erreur texte={t(erreur)} />
              <Champ id="tel" label={t('Numéro de téléphone')}>
                <input id="tel" type="tel" inputMode="tel" autoComplete="username" value={tel} onChange={(x) => setTel(x.target.value)} className="field-input" placeholder={t('6XX XX XX XX')} />
              </Champ>
              <Champ id="code" label={t('Code à 6 chiffres')} aide={t('Code oublié ? Le secrétariat de l’école peut vous le redonner.')}>
                <input id="code" type="password" inputMode="numeric" autoComplete="current-password" value={secret} onChange={(x) => setSecret(six(x.target.value))} className="field-input tracking-[0.3em]" maxLength={6} />
              </Champ>
              <button type="submit" disabled={envoi} className={bouton}>{envoi && <Loader2 className="size-4 animate-spin" aria-hidden />}{envoi ? t('Connexion…') : t('Accéder à mon espace')}</button>
            </form>
          ) : (
            <form onSubmit={connexionPersonnel} className="mt-6 space-y-5" noValidate>
              <Erreur texte={t(erreur)} />
              <Champ id="email" label={t('E-mail')}>
                <input id="email" type="email" autoComplete="username" value={email} onChange={(x) => setEmail(x.target.value)} className="field-input" placeholder={t('nom@ecole.cm')} />
              </Champ>
              <div>
                <div className="flex items-baseline justify-between">
                  <label htmlFor="mdp" className="field-label">{t('Mot de passe')}</label>
                  <Link to={`/mot-de-passe-oublie?ecole=${encodeURIComponent(lien)}`} className="text-sm font-semibold text-brand-700 hover:underline">{t('Mot de passe oublié')}</Link>
                </div>
                <div className="relative">
                  <input id="mdp" type={voir ? 'text' : 'password'} autoComplete="current-password" value={secret} onChange={(x) => setSecret(x.target.value)} className="field-input pr-12" />
                  <button type="button" onClick={() => setVoir(!voir)} className="absolute inset-y-0 right-0 grid w-12 cursor-pointer place-items-center text-encre-pale hover:text-encre" aria-label={voir ? t('Masquer le mot de passe') : t('Afficher le mot de passe')}>
                    {voir ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                  </button>
                </div>
              </div>
              <button type="submit" disabled={envoi} className={bouton}>{envoi && <Loader2 className="size-4 animate-spin" aria-hidden />}{envoi ? t('Connexion…') : t('Accéder à mon espace')}</button>
            </form>
          )}
        </>
      )}

      {etape === 'code' && (
        <>
          <span className="mt-8 grid size-14 place-items-center rounded-2xl bg-valide-50 text-valide"><MailCheck className="size-7" aria-hidden /></span>
          <h1 className="mt-5 font-display text-[30px] font-bold leading-tight tracking-[-0.03em]">{t('Un code vous a été envoyé')}</h1>
          <p className="mt-2 text-encre-doux">{t('Après plusieurs essais faux sur ce compte, nous vérifions que c’est bien vous. Tapez le code de 6 chiffres envoyé à')} <strong className="text-encre">{t(emailMasque)}</strong>{t('. Il est valable 10 minutes.')}</p>
          <form onSubmit={entrerAvecCode} className="mt-8 space-y-5" noValidate>
            <Erreur texte={t(erreur)} />
            <Champ id="code-email" label={t('Code reçu par e-mail')}>
              <input id="code-email" inputMode="numeric" autoComplete="one-time-code" value={codeEmail} onChange={(x) => setCodeEmail(six(x.target.value))} className="field-input tracking-[0.3em]" maxLength={6} />
            </Champ>
            <button type="submit" disabled={envoi} className={bouton}>{envoi && <Loader2 className="size-4 animate-spin" aria-hidden />}{t('Valider le code')}</button>
          </form>
          <button type="button" onClick={recommencer} className="mt-5 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"><ArrowLeft className="size-4" aria-hidden />{t('Recommencer')}</button>
        </>
      )}
    </CadreAuth>
  );
}

function Erreur({ texte }: { texte: string }) {
  if (!texte) return null;
  return (
    <p role="alert" className="flex gap-2.5 rounded-xl bg-stylo-50 p-3.5 text-sm text-stylo-700">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {t(texte)}
    </p>
  );
}

function Champ({ id, label, aide, children }: { id: string; label: string; aide?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="field-label">{t(label)}</label>
      {children}
      {aide && <p className="mt-1.5 text-[13px] text-encre-doux">{t(aide)}</p>}
    </div>
  );
}
