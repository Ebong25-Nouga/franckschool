import { AlertCircle, Loader2, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Modal } from './kit';
import { api, brancherConfirmation, ErreurApi } from '../lib/api';
import { t } from '@/lib/langue';

/**
 * « Confirmez votre mot de passe » (lot 9d, décision 104).
 * Avant une action grave (clés Nelsius, suspendre un compte, codes de secours), le
 * serveur répond 423 ; cette fenêtre demande le mot de passe, puis l'action repart.
 * Exemple : un écran de direction resté ouvert ne permet pas à un passant de changer
 * le compte qui reçoit l'argent des familles.
 */
export default function ConfirmationMotDePasse() {
  const [ouverte, setOuverte] = useState(false);
  const reponse = useRef<((ok: boolean) => void) | null>(null);
  const [mdp, setMdp] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const enCours = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    // Deux actions graves en même temps : une seule fenêtre, la même réponse pour les deux.
    brancherConfirmation(() => {
      enCours.current ??= new Promise<boolean>((resoudre) => {
        reponse.current = resoudre;
        setMdp('');
        setErreur('');
        setOuverte(true);
      }).finally(() => {
        enCours.current = null;
      });
      return enCours.current;
    });
    return () => {
      brancherConfirmation(null);
      reponse.current?.(false);
      reponse.current = null;
    };
  }, []);

  const finir = (ok: boolean) => {
    reponse.current?.(ok);
    reponse.current = null;
    setOuverte(false);
    setMdp('');
  };

  const confirmer = async (e: FormEvent) => {
    e.preventDefault();
    if (!mdp) return setErreur(t('Tapez votre mot de passe.'));
    setEnvoi(true);
    setErreur('');
    try {
      const attendue = reponse.current;
      await api('/compte/confirmer', 'POST', { mot_de_passe: mdp });
      // Fenêtre fermée pendant l'envoi : ne pas relancer l'action.
      if (reponse.current === attendue) finir(true);
    } catch (x) {
      // 401 : trop d'essais, le serveur a fermé la session.
      if (x instanceof ErreurApi && x.statut === 401) {
        finir(false);
        window.location.assign(`${import.meta.env.BASE_URL}connexion`);
        return;
      }
      setErreur(x instanceof ErreurApi ? t(x.premier) : t('Vérification impossible. Réessayez.'));
    } finally {
      setEnvoi(false);
    }
  };

  if (!ouverte) return null;
  return (
    <Modal
      title={t('Confirmez votre mot de passe')}
      lead="Pour cette action importante, retapez votre mot de passe. Il ne sera plus demandé pendant 10 minutes."
      onClose={() => finir(false)}
      width="max-w-md"
    >
      <form onSubmit={confirmer} className="space-y-4" noValidate>
        {erreur && (
          <p role="alert" className="flex gap-2.5 rounded-xl bg-stylo-50 p-3.5 text-sm text-stylo-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t(erreur)}
          </p>
        )}
        <div>
          <label htmlFor="mdp-confirmation" className="field-label">{t('Mot de passe')}</label>
          <input id="mdp-confirmation" type="password" autoComplete="current-password" autoFocus value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input" />
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={() => finir(false)}>{t('Annuler')}</Button>
          <Button type="submit" icon={envoi ? Loader2 : ShieldCheck} disabled={envoi}>{envoi ? t('Vérification…') : t('Confirmer')}</Button>
        </div>
      </form>
    </Modal>
  );
}
