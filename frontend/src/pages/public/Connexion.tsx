import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CadreAuth } from './CadreAuth';
import { accueilParEspace, comptesDemo, useAuth } from '../../auth';
import { Avatar } from '../../components/kit';
import { ErreurApi, MODE_API } from '../../lib/api';
import { t } from '@/lib/langue';

const demo = !MODE_API && (import.meta.env.DEV || import.meta.env.VITE_DEMO === 'true');

export default function Connexion() {
  const { connexion, connexionServeur } = useAuth();
  const nav = useNavigate();
  // franckschool.cm/etoiles mène ici avec ?ecole=etoiles : le lien est déjà rempli.
  const [parametres] = useSearchParams();
  const [ecole, setEcole] = useState(() => (parametres.get('ecole') ?? '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 60));
  const [email, setEmail] = useState('');
  const [mdp, setMdp] = useState('');
  const [voir, setVoir] = useState(false);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  // Mode serveur : vraie vérification par Laravel (le mot de passe ne quitte pas ce formulaire autrement).
  const entrerServeur = async () => {
    setEnvoi(true);
    try {
      const s = await connexionServeur(ecole, email, mdp);
      nav(accueilParEspace[s.espace]);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? t(e.premier) : t('Connexion impossible. Réessayez.'));
    } finally {
      setEnvoi(false);
    }
  };

  const entrer = (mail: string) => {
    setEnvoi(true);
    setTimeout(() => {
      const s = connexion(mail);
      setEnvoi(false);
      if (!s) {
        setErreur(t('Identifiant ou mot de passe incorrect. Vérifiez votre saisie, ou cliquez sur « Mot de passe oublié ».'));
        return;
      }
      nav(accueilParEspace[s.espace]);
    }, 450);
  };

  const soumettre = (e: FormEvent) => {
    e.preventDefault();
    setErreur('');
    if (!email.trim() || !mdp) {
      setErreur(t('Saisissez votre e-mail ou téléphone, puis votre mot de passe.'));
      return;
    }
    if (MODE_API) {
      void entrerServeur();
      return;
    }
    entrer(email);
  };

  return (
    <CadreAuth titre={t('Votre école, partout avec vous.')} texte={t('Au bureau, en salle des professeurs ou à la maison : connectez-vous et retrouvez votre espace là où vous l’avez laissé.')}>
          <h1 className="font-display text-[34px] font-bold leading-tight tracking-[-0.03em]">{t('Connexion à votre espace')}</h1>
          <p className="mt-2 text-encre-doux">{t('Utilisez l’e-mail ou le numéro de téléphone enregistré par votre établissement.')}</p>

          <form onSubmit={soumettre} className="mt-9 space-y-5" noValidate>
            {erreur && (
              <div role="alert" className="flex gap-2.5 rounded-xl bg-stylo-50 p-3.5 text-sm text-stylo-700">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                {t(erreur)}
              </div>
            )}
            {MODE_API && (
              <div>
                <label htmlFor="ecole" className="field-label">{t('Lien de votre école')}</label>
                <div className="flex items-center rounded-[10px] ring-1 ring-inset ring-papier-ligne focus-within:ring-2 focus-within:ring-brand-600">
                  <span className="pl-3.5 text-sm text-encre-doux">{t('franckschool.cm/')}</span>
                  <input id="ecole" type="text" autoComplete="organization" value={ecole} onChange={(e) => setEcole(e.target.value.replace(/[^a-zA-Z0-9-]/g, ''))} className="min-h-12 w-full min-w-0 rounded-[10px] bg-transparent px-1 outline-none" placeholder={t('etoiles')} maxLength={60} />
                </div>
              </div>
            )}
            <div>
              <label htmlFor="email" className="field-label">{t('E-mail ou téléphone')}</label>
              <input id="email" type="text" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="field-input" placeholder={t('nom@ecole.cm ou 6XX XX XX XX')} />
            </div>
            <div>
              <div className="flex items-baseline justify-between">
                <label htmlFor="mdp" className="field-label">{t('Mot de passe')}</label>
                <Link to="/mot-de-passe-oublie" className="text-sm font-semibold text-brand-700 hover:underline">{t('Mot de passe oublié')}</Link>
              </div>
              <div className="relative">
                <input id="mdp" type={voir ? 'text' : 'password'} autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input pr-12" />
                <button type="button" onClick={() => setVoir(!voir)} className="absolute inset-y-0 right-0 grid w-12 cursor-pointer place-items-center text-encre-pale hover:text-encre" aria-label={voir ? t('Masquer le mot de passe') : t('Afficher le mot de passe')}>
                  {voir ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                </button>
              </div>
            </div>
            <button type="submit" disabled={envoi} className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-brand-700 font-semibold text-white shadow-encre transition-colors hover:bg-brand-800 disabled:opacity-60">
              {envoi ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              {envoi ? t('Connexion en cours…') : t('Accéder à mon espace')}
            </button>
          </form>

          {demo && (
            <section className="mt-10" aria-labelledby="demo-titre">
              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-papier-ligne" />
                <h2 id="demo-titre" className="text-[13px] font-semibold text-encre-doux">{t('Comptes de test')}</h2>
                <span className="h-px flex-1 bg-papier-ligne" />
              </div>
              <ul className="mt-4 grid gap-2">
                {Object.entries(comptesDemo).map(([mail, s]) => (
                  <li key={mail}>
                    <button
                      type="button"
                      disabled={envoi}
                      onClick={() => {
                        setEmail(mail);
                        setMdp('demo');
                        entrer(mail);
                      }}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left ring-1 ring-inset ring-papier-ligne transition-colors hover:bg-brand-50/50 hover:ring-brand-200"
                    >
                      <Avatar name={s.nom} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{t(s.fonction)}</span>
                        <span className="block truncate text-xs text-encre-doux">{t(s.nom)}</span>
                      </span>
                      <ArrowRight className="size-4 text-encre-pale transition-transform group-hover:translate-x-0.5 group-hover:text-brand-700" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
    </CadreAuth>
  );
}
