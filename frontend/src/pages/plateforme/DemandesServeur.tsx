import { localeDates } from '../../lib/langue';
import { Check, Inbox, RotateCcw, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button, EmptyState, Modal, PageHeader, Panel, Pill, Segmented, Table, Td, useToast, type PillTone } from '../../components/kit';
import { ErreurApi } from '../../lib/api';
import { type DemandeInscription, demandeRemboursee, demandesInscription, refuserDemande, type StatutDemande, validerDemande } from '../../lib/abonnementEnLigneServeur';
import { EnvoiLien } from './EnvoiLien';
import { t } from '@/lib/langue';

/*
 * Demandes d'inscription payées en ligne, mode serveur (lot 8b, décision 100).
 * L'argent est déjà sur le compte Nelsius du propriétaire. Il vérifie, puis :
 * - valide : l'école est ouverte (sans essai, période payée à partir d'aujourd'hui) et le lien d'activation s'affiche ;
 * - refuse avec un motif : « à rembourser » ; il rembourse dans Nelsius puis clique « Remboursé ».
 */

type Filtre = 'a_verifier' | 'a_rembourser' | 'tous';
const STATUTS: Record<StatutDemande, { label: string; ton: PillTone }> = {
  paiement_en_cours: { label: 'Paiement en cours', ton: 'neutre' },
  echoue: { label: 'Paiement échoué', ton: 'neutre' },
  a_verifier: { label: 'À vérifier', ton: 'orange' },
  validee: { label: 'Validée', ton: 'valide' },
  a_rembourser: { label: 'À rembourser', ton: 'stylo' },
  rembourse: { label: 'Remboursée', ton: 'neutre' },
};
const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} FCFA`;
const jj = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit', year: 'numeric' });
const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);

/* Pastille du menu : nombre de demandes payées à vérifier (lue sur le serveur). */
let aVerifier = 0;
// eslint-disable-next-line react-refresh/only-export-components
export const demandesAVerifier = () => aVerifier;
const majCompteur = (n: number) => {
  aVerifier = n;
  window.dispatchEvent(new Event('fs:demandes'));
};
// eslint-disable-next-line react-refresh/only-export-components
export const chargerCompteurDemandes = () => demandesInscription('a_verifier').then((r) => majCompteur(r.a_verifier), () => undefined);

type Action = { quoi: 'valider' | 'refuser' | 'rembourse'; d: DemandeInscription };

export default function DemandesServeur() {
  const toast = useToast();
  const [filtre, setFiltre] = useState<Filtre>('a_verifier');
  const [liste, setListe] = useState<DemandeInscription[] | null>(null);
  const [probleme, setProbleme] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const [texte, setTexte] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [ouverte, setOuverte] = useState<{ lien: string; d: DemandeInscription } | null>(null);

  const charger = useCallback(() => {
    demandesInscription(filtre === 'tous' ? undefined : filtre)
      .then((r) => {
        setListe(r.data);
        setProbleme('');
        majCompteur(r.a_verifier);
      })
      .catch((e: unknown) => setProbleme(erreur(e, 'Les demandes n’ont pas pu être chargées.')));
  }, [filtre]);
  useEffect(charger, [charger]);

  const fermer = () => {
    setAction(null);
    setTexte('');
  };

  const confirmer = async () => {
    if (!action || envoi) return;
    setEnvoi(true);
    try {
      if (action.quoi === 'valider') {
        const r = await validerDemande(action.d.id);
        setOuverte({ lien: r.lien_activation, d: r });
        toast(t('{nom_ecole} est ouverte. Envoyez le lien d’activation.', { nom_ecole: r.nom_ecole }));
      } else if (action.quoi === 'refuser') {
        await refuserDemande(action.d.id, texte.trim());
        toast(t('Demande refusée : à rembourser dans Nelsius.'));
      } else {
        await demandeRemboursee(action.d.id, texte.trim());
        toast(t('Remboursement noté.'));
      }
      fermer();
      charger();
    } catch (e: unknown) {
      toast(erreur(e, 'L’action a échoué.'));
    } finally {
      setEnvoi(false);
    }
  };

  const texteRequis = action?.quoi === 'refuser' ? texte.trim().length >= 5 : action?.quoi === 'rembourse' ? texte.trim().length >= 3 : true;

  return (
    <>
      <PageHeader title={t('Demandes d’inscription')} lead="Écoles inscrites et payées depuis le site. L’argent est déjà sur votre compte Nelsius : validez pour ouvrir l’école, ou refusez et remboursez." />
      <div className="mb-4">
        <Segmented
          label={t('Filtrer les demandes')}
          value={filtre}
          onChange={setFiltre}
          options={[
            { value: 'a_verifier', label: 'À vérifier' },
            { value: 'a_rembourser', label: 'À rembourser' },
            { value: 'tous', label: 'Toutes' },
          ]}
        />
      </div>

      <Panel>
        {probleme ? (
          <p role="alert" className="px-6 py-10 text-sm font-semibold text-stylo">{t(probleme)}</p>
        ) : !liste ? (
          <p role="status" className="px-6 py-10 text-sm text-encre-doux">{t('Chargement…')}</p>
        ) : liste.length === 0 ? (
          <EmptyState icon={Inbox} title={t('Aucune demande')} text={filtre === 'a_verifier' ? 'Aucune école payée n’attend votre vérification.' : 'Rien à afficher pour ce filtre.'} />
        ) : (
          <Table caption="Demandes d’inscription" head={['École', 'Responsable', 'Formule', { label: 'Montant', align: 'right' }, 'État', { label: 'Actions', sr: true }]} minWidth={860}>
            {liste.map((d) => (
              <tr key={d.id} className="border-t border-papier-ligne">
                <Td>
                  <p className="font-semibold">{t(d.nom_ecole)}</p>
                  <p className="text-[13px] text-encre-doux">{t(d.ville)}, {t(d.region)} · {d.nombre_eleves} {t('élèves')}</p>
                  <p className="text-[12px] text-encre-pale">{t(d.reference)}</p>
                </Td>
                <Td>
                  <p>{t(d.contact)} <span className="text-encre-doux">({t(d.contact_role)})</span></p>
                  <p className="text-[13px] text-encre-doux">{t(d.telephone)}</p>
                  <p className="text-[13px] text-encre-doux">{t(d.email)}</p>
                </Td>
                <Td>{t(d.formule)} · {d.duree_mois} {t('mois')}</Td>
                <Td className="whitespace-nowrap text-right chiffres">
                  {fcfa(d.montant)}
                  {d.paye_le && <p className="text-[12.5px] text-encre-doux">{t('payé le')} {jj(d.paye_le)}</p>}
                </Td>
                <Td>
                  <Pill tone={STATUTS[d.statut].ton}>{t(STATUTS[d.statut].label)}</Pill>
                  {d.motif_traitement && d.statut !== 'validee' && <p className="mt-1 max-w-[220px] text-[12.5px] text-encre-doux">{t(d.motif_traitement)}</p>}
                  {d.reference_remboursement && <p className="text-[12.5px] text-encre-doux">{t('Réf.')} {t(d.reference_remboursement)}</p>}
                </Td>
                <Td className="text-right">
                  <div className="flex flex-col items-end gap-1.5">
                    {d.statut === 'a_verifier' && (
                      <>
                        <Button size="sm" icon={Check} onClick={() => setAction({ quoi: 'valider', d })}>{t('Valider')}</Button>
                        <Button size="sm" variant="ghost" icon={X} onClick={() => setAction({ quoi: 'refuser', d })}>{t('Refuser')}</Button>
                      </>
                    )}
                    {d.statut === 'a_rembourser' && <Button size="sm" variant="secondary" icon={Undo2} onClick={() => setAction({ quoi: 'rembourse', d })}>{t('Remboursé')}</Button>}
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      {action && (
        <Modal
          title={action.quoi === 'valider' ? t('Ouvrir {nom_ecole} ?', { nom_ecole: action.d.nom_ecole }) : action.quoi === 'refuser' ? t('Refuser la demande ?') : t('Remboursement fait ?')}
          lead={
            action.quoi === 'valider'
              ? `L’école est créée sans essai gratuit : ${action.d.duree_mois} mois payés à partir d’aujourd’hui. Un compte administrateur est préparé pour ${action.d.contact}.`
              : action.quoi === 'refuser'
                ? `${fcfa(action.d.montant)} seront à rembourser à ${action.d.contact} (${action.d.telephone}) dans Nelsius.`
                : `Notez la référence du remboursement fait dans Nelsius (${fcfa(action.d.montant)}).`
          }
          onClose={fermer}
          footer={
            <>
              <Button variant="ghost" onClick={fermer}>{t('Annuler')}</Button>
              <Button variant={action.quoi === 'refuser' ? 'danger' : 'primary'} icon={action.quoi === 'rembourse' ? RotateCcw : action.quoi === 'refuser' ? X : Check} disabled={envoi || !texteRequis} onClick={confirmer}>
                {action.quoi === 'valider' ? t('Valider et ouvrir') : action.quoi === 'refuser' ? t('Refuser') : t('Noter le remboursement')}
              </Button>
            </>
          }
        >
          {action.quoi === 'valider' ? (
            <p className="text-sm text-encre-doux">{t('Vérifiez d’abord que le paiement de')} {fcfa(action.d.montant)} {t('est bien arrivé sur votre compte Nelsius.')}</p>
          ) : (
            <label className="block">
              <span className="field-label">{action.quoi === 'refuser' ? t('Motif (vu dans l’historique)') : t('Référence du remboursement')}</span>
              {action.quoi === 'refuser' ? (
                <textarea rows={3} className="field-input min-h-24 py-2.5" value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={255} />
              ) : (
                <input className="field-input" value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={80} />
              )}
            </label>
          )}
        </Modal>
      )}

      {ouverte && (
        <Modal title={t('{nom_ecole} est ouverte', { nom_ecole: ouverte.d.nom_ecole })} lead="Envoyez maintenant le lien d’activation au responsable." onClose={() => setOuverte(null)} footer={<Button onClick={() => setOuverte(null)}>{t('Terminé')}</Button>}>
          <EnvoiLien lien={ouverte.lien} prenom={ouverte.d.contact.split(' ')[0] ?? ''} ecole={ouverte.d.nom_ecole} telephone={ouverte.d.telephone} />
        </Modal>
      )}
    </>
  );
}
