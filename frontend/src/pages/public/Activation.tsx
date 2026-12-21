import { localeDates } from '../../lib/langue';
import { AlertCircle, Check, CheckCircle2, Eye, EyeOff, Link2Off, Loader2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ErreurApi, MODE_API } from '@/lib/api';
import { activerCompte, lireActivation, type InfosActivation } from '@/lib/etablissementsServeur';
import { cn } from '@/lib/utils';
import { CadreAuth } from './CadreAuth';
import { t } from '@/lib/langue';

/*
 * « Choisir mon mot de passe » (lot 7b, décision 091).
 * L'administrateur d'une nouvelle école ouvre le lien reçu par WhatsApp (valable 72 h, une seule fois),
 * choisit son mot de passe, puis se connecte. Personne d'autre ne connaît ce mot de passe.
 * Démonstration : rien n'est envoyé, le compte d'exemple est « activé » à l'écran seulement.
 */

const regles = [
  { id: 'long', label: 'Au moins 8 caractères', test: (v: string) => v.length >= 8 },
  { id: 'lettre', label: 'Au moins une lettre', test: (v: string) => /\p{L}/u.test(v) },
  { id: 'chiffre', label: 'Au moins un chiffre', test: (v: string) => /\d/.test(v) },
  // Symbole exigé seulement avec le serveur (décision 102) : la démonstration garde ses règles.
  ...(MODE_API ? [{ id: 'symbole', label: 'Au moins un symbole (@, !, #…)', test: (v: string) => /[^\p{L}\d]/u.test(v) }] : []),
];
const bouton = 'flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-brand-700 font-semibold text-white shadow-encre transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50';
const DEMO: InfosActivation = { prenom: 'Aïssatou', email: 'directrice@exemple.cm', ecole: 'Collège de démonstration', lien_ecole: 'demonstration', expire_le: '' };

type Etat = { etape: 'chargement' } | { etape: 'invalide'; message: string } | { etape: 'formulaire'; infos: InfosActivation } | { etape: 'termine'; lienEcole: string };

export default function Activation() {
  const { jeton = '' } = useParams();
  const [etat, setEtat] = useState<Etat>(MODE_API ? { etape: 'chargement' } : { etape: 'formulaire', infos: DEMO });

  useEffect(() => {
    if (!MODE_API) return;
    lireActivation(jeton)
      .then((infos) => setEtat({ etape: 'formulaire', infos }))
      .catch((e: unknown) => setEtat({ etape: 'invalide', message: e instanceof ErreurApi && e.statut !== 0 ? e.message : 'Le serveur ne répond pas. Réessayez dans un moment.' }));
  }, [jeton]);

  return (
    <CadreAuth titre={t('Bienvenue sur FRANCK SCHOOL.')} texte={t('Votre école est ouverte. Choisissez votre mot de passe : vous seul le connaîtrez, même l’équipe FRANCK SCHOOL ne le voit pas.')}>
      {etat.etape === 'chargement' && <p className="flex items-center gap-2 text-encre-doux"><Loader2 className="size-4 animate-spin" aria-hidden />{t('Vérification du lien…')}</p>}
      {etat.etape === 'invalide' && <LienInvalide message={t(etat.message)} />}
      {etat.etape === 'formulaire' && <Formulaire jeton={jeton} infos={etat.infos} onFini={(lienEcole) => setEtat({ etape: 'termine', lienEcole })} />}
      {etat.etape === 'termine' && <Termine lienEcole={etat.lienEcole} />}
    </CadreAuth>
  );
}

function Formulaire({ jeton, infos, onFini }: { jeton: string; infos: InfosActivation; onFini: (lienEcole: string) => void }) {
  const [mdp, setMdp] = useState('');
  const [confirm, setConfirm] = useState('');
  const [voir, setVoir] = useState(false);
  const [essai, setEssai] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const ok = regles.every((r) => r.test(mdp));
  const identiques = mdp === confirm && confirm.length > 0;

  const enregistrer = async (e: FormEvent) => {
    e.preventDefault();
    setEssai(true);
    setErreur('');
    if (!ok || !identiques) return;
    if (!MODE_API) return onFini(infos.lien_ecole);
    setEnvoi(true);
    try {
      onFini(await activerCompte(jeton, mdp, confirm));
    } catch (err) {
      setErreur(err instanceof ErreurApi ? t(err.premier) : t('Le mot de passe n’a pas été enregistré. Réessayez.'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <>
      <h1 className="font-display text-[34px] font-bold leading-tight tracking-[-0.03em]">{t('Choisir mon mot de passe')}</h1>
      <p className="mt-2 text-encre-doux">
        {t('Bonjour')} {t(infos.prenom)}{t(', vous êtes administrateur de')} <b className="text-encre">{t(infos.ecole)}</b>{t('. Votre identifiant de connexion :')} <b className="break-all text-encre">{t(infos.email)}</b>.
      </p>
      {infos.expire_le && <p className="mt-1 text-[13px] text-encre-doux">{t('Ce lien marche jusqu’au')} {new Date(infos.expire_le).toLocaleString(localeDates(), { dateStyle: 'long', timeStyle: 'short' })}{t(', une seule fois.')}</p>}
      <form onSubmit={(e) => void enregistrer(e)} className="mt-8 flex flex-col gap-5" noValidate>
        {erreur && (
          <div role="alert" className="flex gap-2.5 rounded-xl bg-stylo-50 p-3.5 text-sm text-stylo-700"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />{t(erreur)}</div>
        )}
        <div>
          <label htmlFor="a-mdp" className="field-label">{t('Mot de passe')}</label>
          <div className="relative">
            <input id="a-mdp" type={voir ? 'text' : 'password'} autoComplete="new-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input pr-12" aria-describedby="a-regles" aria-invalid={essai && !ok} autoFocus />
            <button type="button" onClick={() => setVoir(!voir)} className="absolute inset-y-0 right-0 grid w-12 cursor-pointer place-items-center text-encre-pale hover:text-encre" aria-label={voir ? t('Masquer le mot de passe') : t('Afficher le mot de passe')}>
              {voir ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
            </button>
          </div>
          <ul id="a-regles" className="mt-3 flex flex-col gap-1.5 text-[13px]">
            {regles.map((r) => {
              const v = r.test(mdp);
              return (
                <li key={r.id} className={cn('flex items-center gap-2', v ? 'text-valide' : essai ? 'text-stylo' : 'text-encre-doux')}>
                  {v ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
                  {t(r.label)}
                  <span className="sr-only">{v ? t(' : respecté') : t(' : pas encore respecté')}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div>
          <label htmlFor="a-confirm" className="field-label">{t('Retaper le mot de passe')}</label>
          <input id="a-confirm" type={voir ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="field-input" aria-invalid={essai && !identiques} aria-describedby="a-confirm-aide" />
          <p id="a-confirm-aide" className={cn('field-hint', essai && !identiques && 'font-semibold text-stylo')}>
            {confirm && identiques ? t('✓ Les deux mots de passe sont identiques.') : essai && !identiques ? t('Les deux mots de passe ne sont pas identiques.') : t('Retapez le même mot de passe.')}
          </p>
        </div>
        <button type="submit" disabled={envoi} className={bouton}>
          {envoi && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {envoi ? t('Enregistrement…') : t('Enregistrer et activer mon compte')}
        </button>
        {!MODE_API && <p className="text-[13px] text-encre-doux">{t('Démonstration : rien n’est envoyé.')}</p>}
      </form>
    </>
  );
}

function LienInvalide({ message }: { message: string }) {
  return (
    <div role="alert">
      <span className="grid size-14 place-items-center rounded-2xl bg-stylo-50 text-stylo"><Link2Off className="size-7" aria-hidden /></span>
      <h1 className="mt-6 font-display text-[34px] font-bold leading-tight tracking-[-0.03em]">{t('Ce lien ne marche plus')}</h1>
      <p className="mt-3 text-encre-doux">{t(message)}</p>
      <p className="mt-3 text-encre-doux">{t('Le nouveau lien arrivera par WhatsApp.')}</p>
    </div>
  );
}

function Termine({ lienEcole }: { lienEcole: string }) {
  return (
    <div role="status">
      <span className="grid size-14 place-items-center rounded-2xl bg-valide-50 text-valide"><CheckCircle2 className="size-7" aria-hidden /></span>
      <h1 className="mt-6 font-display text-[34px] font-bold leading-tight tracking-[-0.03em]">{t('Votre compte est prêt')}</h1>
      <p className="mt-3 text-encre-doux">{t('Votre mot de passe est enregistré. Gardez-le pour vous.')}</p>
      <p className="mt-3 rounded-xl bg-papier px-4 py-3 text-sm">{t('Adresse de votre école :')} <b className="break-all font-mono">{t('franckschool.cm/')}{t(lienEcole)}</b></p>
      <Link to="/connexion" className={cn(bouton, 'mt-8')}>{t('Se connecter')}</Link>
    </div>
  );
}
