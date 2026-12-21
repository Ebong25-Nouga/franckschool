/**
 * Caisse lue sur le serveur Laravel (étape 5b, décision 085) : ce qu'un élève
 * doit, a payé et doit encore, ses tranches et ses reçus. Même affichage pour la
 * secrétaire et pour le parent.
 */
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Button, Pill, type PillTone, Table, Td } from '../components/kit';
import { ErreurApi, telechargerFichier } from './api';
import { t } from '@/lib/langue';

export interface TrancheServeur {
  numero: number;
  libelle: string;
  montant: number;
  date_limite: string;
  paye: number;
  reste: number;
  statut: 'payee' | 'en_retard' | 'partielle' | 'a_payer';
}

export interface SituationServeur {
  total: number;
  paye: number;
  reste: number;
  tranches: TrancheServeur[];
  prochaine: TrancheServeur | null;
}

export interface PaiementServeur {
  id: number;
  montant: number;
  /** Argent déjà rendu sur ce paiement (remboursements exécutés, décision 087). */
  rembourse?: number;
  date: string;
  mode: string;
  reference: string | null;
  payeur: string;
  encaisse_par: string | null;
  transaction: string;
  recu: { id: number; numero: string } | null;
  repartition: { libelle: string; montant: number }[];
}

export interface DossierServeur {
  inscription: {
    id: number;
    eleve: { id: number; nom: string; prenom: string; matricule: string };
    classe: { id: number; nom: string };
    annee: string;
  };
  situation: SituationServeur | null;
  paiements: PaiementServeur[];
}

// eslint-disable-next-line react-refresh/only-export-components
export const fcfa = (n: number) => `${n.toLocaleString('fr-FR')} FCFA`;
const jour = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

const STATUTS: Record<TrancheServeur['statut'], [string, PillTone]> = {
  payee: ['Payée', 'valide'],
  en_retard: ['En retard', 'stylo'],
  partielle: ['Commencée', 'feutre'],
  a_payer: ['À payer', 'neutre'],
};

/** Total, payé, reste puis chaque tranche avec sa date limite. */
export function Echeancier({ situation }: { situation: SituationServeur }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 rounded-xl bg-papier p-3 text-center text-[13px]">
        <p><span className="block text-encre-doux">{t('À payer')}</span><b className="chiffres">{fcfa(situation.total)}</b></p>
        <p><span className="block text-encre-doux">{t('Payé')}</span><b className="text-valide chiffres">{fcfa(situation.paye)}</b></p>
        <p><span className="block text-encre-doux">{t('Reste')}</span><b className={`chiffres ${situation.reste ? 'text-stylo' : 'text-valide'}`}>{situation.reste ? fcfa(situation.reste) : t('Soldé')}</b></p>
      </div>
      <ul className="divide-y divide-papier-2 rounded-xl border border-papier-2">
        {situation.tranches.map((tv) => (
          <li key={tv.numero} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[13.5px]">
            <span>
              <b>{t(tv.libelle)}</b>
              <span className="block text-xs text-encre-doux">{t('Avant le')} {jour(tv.date_limite)} {t('· payé')} {fcfa(tv.paye)} {t('sur')} {fcfa(tv.montant)}</span>
            </span>
            <Pill tone={STATUTS[tv.statut][1]}>{t(STATUTS[tv.statut][0])}</Pill>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Bouton qui télécharge le reçu PDF (la session suffit, aucun lien public). */
export function BoutonRecu({ chemin, numero }: { chemin: string; numero: string }) {
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const telecharger = async () => {
    setEnvoi(true);
    setErreur('');
    try {
      await telechargerFichier(chemin, `recu-${numero}.pdf`);
    } catch (e) {
      setErreur(e instanceof ErreurApi ? t(e.premier) : t('Le reçu n’a pas pu être téléchargé.'));
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <span className="inline-flex flex-col items-end">
      <Button size="sm" variant="quiet" icon={Download} disabled={envoi} onClick={telecharger} aria-label={t('Télécharger le reçu {numero}', { numero })}>
        {envoi ? t('Téléchargement…') : t('Reçu')}
      </Button>
      {erreur && <span role="alert" className="text-xs font-semibold text-stylo">{t(erreur)}</span>}
    </span>
  );
}

/** Historique des paiements ; `cheminRecu` donne l'adresse du PDF d'un reçu. */
export function ListePaiements({ paiements, cheminRecu }: { paiements: PaiementServeur[]; cheminRecu: (recuId: number) => string }) {
  if (paiements.length === 0) return <p className="rounded-xl bg-papier p-4 text-sm text-encre-doux">{t('Aucun paiement enregistré pour cette année.')}</p>;
  return (
    <Table caption="Paiements" head={['Date', 'Montant', 'Mode', { label: 'Reçu', align: 'right' }]} minWidth={560}>
      {paiements.map((p) => (
        <tr key={p.id}>
          <Td className="whitespace-nowrap text-[13px] chiffres">{jour(p.date)} {p.date.slice(11, 16)}</Td>
          <Td>
            <b className="chiffres">{fcfa(p.montant)}</b>
            <span className="block text-xs text-encre-doux">{p.repartition.map((r) => `${r.libelle} : ${fcfa(r.montant)}`).join(' · ')}</span>
            {!!p.rembourse && <span className="block text-xs font-semibold text-stylo">{t('Remboursé :')} {fcfa(p.rembourse)}</span>}
          </Td>
          <Td className="text-[13px]">{t(p.mode)}{p.reference && <span className="block font-mono text-[11px] text-encre-doux">{t(p.reference)}</span>}</Td>
          <Td className="text-right">{p.recu ? <BoutonRecu chemin={cheminRecu(p.recu.id)} numero={p.recu.numero} /> : '—'}</Td>
        </tr>
      ))}
    </Table>
  );
}
