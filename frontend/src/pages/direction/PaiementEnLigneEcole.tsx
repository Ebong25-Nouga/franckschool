/**
 * Paramètres > Paiement en ligne (lot 8a, décision 098), mode serveur seulement.
 * L'école colle sa clé secrète Nelsius et son secret webhook : le serveur les garde
 * chiffrés et ne les renvoie jamais (on voit seulement les 4 derniers caractères).
 * Sans clé, les parents voient « payez au secrétariat ».
 */
import { Copy, KeyRound, Power, Save } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Bloc } from '@/components/espace';
import { Button, Modal, Pill, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import { clesProprietaire, enregistrerClesProprietaire, retirerClesProprietaire } from '@/lib/abonnementEnLigneServeur';
import { type ClesNelsius, clesNelsius, enregistrerClesNelsius, retirerClesNelsius } from '@/lib/paiementEnLigneServeur';
import { Champ, Grille, Note, Saisie } from '../secretariat/commun';
import { t } from '@/lib/langue';

const message = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);

/* Même écran pour l'école (lot 8a) et pour le propriétaire qui reçoit les abonnements (lot 8b). */
const ECOLE = {
  charger: clesNelsius, enregistrer: enregistrerClesNelsius, retirer: retirerClesNelsius,
  titre: 'Clés Nelsius de l’école', active: 'Paiement en ligne activé. Les parents peuvent payer depuis leur espace.',
  desactive: 'Paiement en ligne désactivé. Les parents paient au secrétariat.',
  aide: 'Nelsius prévient ainsi l’école dès qu’un parent a payé.',
  argent: 'L’argent arrive dans le compte Nelsius de l’école ; les frais Mobile Money sont payés par le parent.',
  consequence: 'Les parents devront payer au secrétariat jusqu’à ce que vous colliez de nouvelles clés.',
};
const PROPRIETAIRE = {
  charger: clesProprietaire, enregistrer: enregistrerClesProprietaire, retirer: retirerClesProprietaire,
  titre: 'Clés Nelsius de Franck School', active: 'Paiement en ligne des abonnements activé.',
  desactive: 'Paiement en ligne des abonnements désactivé.',
  aide: 'Nelsius prévient ainsi Franck School dès qu’une école a payé son abonnement.',
  argent: 'L’argent des abonnements arrive dans votre compte Nelsius ; les frais Mobile Money sont payés par Franck School.',
  consequence: 'Les écoles ne pourront plus payer leur abonnement en ligne ni s’inscrire depuis le site, jusqu’à ce que vous colliez de nouvelles clés.',
};

export function PaiementEnLigneEcole({ proprietaire = false }: { proprietaire?: boolean }) {
  const tv = proprietaire ? PROPRIETAIRE : ECOLE;
  const toast = useToast();
  const [etat, setEtat] = useState<ClesNelsius | null>(null);
  const [erreur, setErreur] = useState('');
  const [cle, setCle] = useState('');
  const [secret, setSecret] = useState('');
  const [champs, setChamps] = useState<Record<string, string[]>>({});
  const [envoi, setEnvoi] = useState(false);
  const [confirmer, setConfirmer] = useState(false);

  useEffect(() => {
    tv.charger()
      .then(setEtat)
      .catch((e: unknown) => setErreur(message(e, 'Les réglages du paiement en ligne n’ont pas pu être chargés.')));
  }, [tv]);

  const enregistrer = async (ev: FormEvent) => {
    ev.preventDefault();
    if (envoi) return;
    setEnvoi(true);
    setChamps({});
    try {
      setEtat(await tv.enregistrer(cle.trim(), secret.trim()));
      setCle('');
      setSecret('');
      toast(t(tv.active));
    } catch (e: unknown) {
      if (e instanceof ErreurApi && Object.keys(e.champs).length) setChamps(e.champs);
      else toast(message(e, 'Les clés n’ont pas pu être enregistrées.'));
    } finally {
      setEnvoi(false);
    }
  };

  const desactiver = async () => {
    setEnvoi(true);
    try {
      setEtat(await tv.retirer());
      toast(t(tv.desactive));
    } catch (e: unknown) {
      toast(message(e, 'La désactivation a échoué.'));
    } finally {
      setEnvoi(false);
      setConfirmer(false);
    }
  };

  if (erreur) return <Bloc titre={t('Paiement en ligne')}><p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p></Bloc>;
  if (!etat) return <Bloc titre={t('Paiement en ligne')}><p role="status" className="text-sm text-encre-doux">{t('Chargement…')}</p></Bloc>;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr]">
      <Bloc titre={t(tv.titre)}>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {etat.bloque ? <Pill tone="stylo">{t('En pause par Franck School')}</Pill> : etat.actif ? <Pill tone="valide">{t('Activé')}</Pill> : <Pill tone="neutre">{t('Désactivé')}</Pill>}
          {etat.actif && <Pill tone={etat.mode === 'test' ? 'feutre' : 'encre'}>{etat.mode === 'test' ? t('Mode test (pas de vrai argent)') : t('Mode réel')}</Pill>}
          {etat.fin_cle && <span className="text-sm text-encre-doux">{t('Clé enregistrée : …')}{t(etat.fin_cle)}</span>}
        </div>
        {etat.bloque && (
          <p role="status" className="mb-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo-700">
            {t('Franck School a mis le paiement en ligne en pause. Les parents paient au secrétariat en attendant. Vous pouvez quand même changer vos clés ; la pause sera levée par Franck School.')}
          </p>
        )}
        <form onSubmit={enregistrer} className="space-y-4">
          <Grille>
            <Champ label={t('Clé secrète (sk_test_… ou sk_live_…)')} className="sm:col-span-2" erreur={champs.cle_secrete?.[0]}>
              <Saisie type="password" autoComplete="new-password" spellCheck={false} value={cle} onChange={(e) => setCle(e.target.value)} placeholder={t('sk_test_…')} required />
            </Champ>
            <Champ label={t('Secret webhook')} className="sm:col-span-2" erreur={champs.secret_webhook?.[0]}>
              <Saisie type="password" autoComplete="new-password" spellCheck={false} value={secret} onChange={(e) => setSecret(e.target.value)} required />
            </Champ>
          </Grille>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" icon={Save} disabled={envoi || !cle.trim() || !secret.trim()}>{etat.actif ? t('Remplacer les clés') : t('Activer le paiement en ligne')}</Button>
            {etat.actif && <Button type="button" variant="ghost" icon={Power} disabled={envoi} onClick={() => setConfirmer(true)}>{t('Désactiver')}</Button>}
          </div>
        </form>
      </Bloc>

      <div className="space-y-6">
        <Bloc titre={t('Adresse à donner à Nelsius')}>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-papier px-4 py-3">
            <span className="min-w-0 break-all text-sm font-semibold">{t(etat.adresse_webhook)}</span>
            <Button size="sm" variant="ghost" icon={Copy} onClick={() => void navigator.clipboard?.writeText(etat.adresse_webhook)?.then(() => toast(t('Adresse copiée.')), () => undefined)}>{t('Copier')}</Button>
          </div>
          <p className="mt-2 text-xs text-encre-doux">{t('Dans le tableau de bord Nelsius, collez cette adresse dans « Webhook ».')} {t(tv.aide)}</p>
        </Bloc>
        <Note>
          <span className="inline-flex items-center gap-1.5 font-semibold"><KeyRound className="size-3.5" aria-hidden /> {t('Ne partagez jamais ces clés')}</span> {t('(ni WhatsApp, ni e-mail). Elles sont gardées chiffrées.')} {t(tv.argent)}
        </Note>
      </div>

      {confirmer && (
        <Modal
          title={t('Désactiver le paiement en ligne ?')}
          lead={`Les clés seront effacées. ${tv.consequence}`}
          onClose={() => setConfirmer(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmer(false)}>{t('Annuler')}</Button>
              <Button variant="danger" icon={Power} disabled={envoi} onClick={desactiver}>{t('Désactiver')}</Button>
            </>
          }
        >
          <p className="text-sm text-encre-doux">{t('Les paiements déjà faits et les reçus ne changent pas.')}</p>
        </Modal>
      )}
    </div>
  );
}
