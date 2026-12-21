import { localeDates } from '../../lib/langue';
import { AlertTriangle, Check, Download, Mail, Plus, RotateCcw, Send, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, EmptyState, Modal, PageHeader, Panel, PanelHead, Pill, Segmented, Table, Td, useToast, type PillTone } from '../../components/kit';
import { ErreurApi } from '../../lib/api';
import { chargerAdministrateurs, chargerEtablissements, type AdminServeur } from '../../lib/etablissementsServeur';
import { chargerTarifs } from '../../lib/formulesServeur';
import {
  chargerPaiements, chargerRevenus, LIBELLES_MODES, marquerRembourse, montantAttendu, refuserPaiement, saisirPaiement,
  telechargerJustificatif, validerPaiement, type ModeServeur, type PaiementServeur, type Revenus, type StatutPaiementServeur,
} from '../../lib/paiementsServeur';
import { lienWhatsApp } from '../secretariat/commun';
import type { Ecole } from './Etablissements';
import { t } from '@/lib/langue';

/*
 * Paiements et revenus, mode serveur (lot 7d, décision 095).
 * Le Super Admin saisit un paiement reçu hors du site, le confirme (l'abonnement est prolongé,
 * l'école débloquée) ou le refuse (à rembourser, puis remboursé). Les revenus viennent du serveur.
 */

type Filtre = StatutPaiementServeur | 'tous';
const STATUTS: Record<StatutPaiementServeur, { label: string; ton: PillTone }> = {
  a_verifier: { label: 'À vérifier', ton: 'orange' },
  confirme: { label: 'Confirmé', ton: 'valide' },
  a_rembourser: { label: 'À rembourser', ton: 'stylo' },
  rembourse: { label: 'Remboursé', ton: 'neutre' },
  rejete: { label: 'Refusé', ton: 'neutre' },
};
const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const fr = (n: number) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const fcfa = (n: number) => `${fr(n)} FCFA`;
const jj = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit', year: 'numeric' });
const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);

type Action = { quoi: 'valider' | 'refuser' | 'rembourse'; p: PaiementServeur };

export default function PaiementsServeur() {
  const toast = useToast();
  const [filtre, setFiltre] = useState<Filtre>('a_verifier');
  const [page, setPage] = useState(1);
  const [liste, setListe] = useState<PaiementServeur[]>([]);
  const [meta, setMeta] = useState({ page: 1, pages: 1, total: 0 });
  const [chargement, setChargement] = useState(true);
  const [annee, setAnnee] = useState(new Date().getFullYear());
  const [revenus, setRevenus] = useState<Revenus | null>(null);
  const [admins, setAdmins] = useState<AdminServeur[]>([]);
  const [nouveau, setNouveau] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [prevenir, setPrevenir] = useState<PaiementServeur | null>(null);

  // « version » relance les deux chargements ; une réponse arrivée trop tard (onglet déjà changé) est ignorée.
  const [version, setVersion] = useState(0);
  const recharger = () => setVersion((v) => v + 1);

  useEffect(() => {
    let actif = true;
    setChargement(true);
    chargerPaiements(filtre, page)
      .then((r) => { if (actif) { setListe(r.data); setMeta(r.meta); } })
      .catch((e: unknown) => actif && toast(erreur(e, 'Liste des paiements indisponible.')))
      .finally(() => actif && setChargement(false));
    return () => { actif = false; };
  }, [filtre, page, version, toast]);

  useEffect(() => {
    let actif = true;
    chargerRevenus(annee)
      .then((r) => actif && setRevenus(r))
      .catch((e: unknown) => actif && toast(erreur(e, 'Revenus indisponibles.')));
    return () => { actif = false; };
  }, [annee, version, toast]);
  useEffect(() => { chargerAdministrateurs().then(setAdmins).catch(() => setAdmins([])); }, []);

  const apres = (p: PaiementServeur, message: string) => {
    setAction(null);
    toast(t(message));
    if (p.statut === 'confirme') setPrevenir(p);
    recharger();
  };

  return (
    <div>
      <PageHeader
        kicker="Plateforme"
        title={t('Paiements et revenus')}
        lead="Les paiements reçus hors du site (espèces, Mobile Money, virement). Confirmer un paiement prolonge l'abonnement et débloque l'école."
        actions={<Button icon={Plus} onClick={() => setNouveau(true)}>{t('Nouveau paiement')}</Button>}
      />

      {revenus && <Bilan revenus={revenus} annee={annee} setAnnee={setAnnee} />}

      <Panel className="mt-6">
        <PanelHead title={t('Paiements')} hint={`${meta.total} au total`} />
        <div className="px-5 pb-4 sm:px-6">
          <Segmented<Filtre>
            label={t('Filtrer par statut')}
            value={filtre}
            onChange={(v) => { setFiltre(v); setPage(1); }}
            options={[
              { value: 'a_verifier', label: 'À vérifier' },
              { value: 'confirme', label: 'Confirmés' },
              { value: 'a_rembourser', label: 'À rembourser' },
              { value: 'rembourse', label: 'Remboursés' },
              { value: 'rejete', label: 'Refusés' },
              { value: 'tous', label: 'Tous' },
            ]}
          />
        </div>
        {!chargement && liste.length === 0 ? (
          <EmptyState icon={Wallet} title={t('Aucun paiement')} text="Aucun paiement dans cette liste." />
        ) : (
          <Table caption="Paiements des écoles" head={['N°', 'École', 'Formule', 'Montant', 'Mode', 'Date', 'Statut', { label: 'Actions', sr: true }]} minWidth={980}>
            {liste.map((p) => (
              <tr key={p.id} className="border-t border-papier-ligne">
                <Td className="font-mono text-[13px]">{t(p.numero)}</Td>
                <Td className="font-semibold">{t(p.ecole)}</Td>
                <Td>{t(p.formule)} · {p.duree_mois} {t('mois')}</Td>
                <Td>
                  {fcfa(p.montant)}
                  {p.ecart !== 0 && <span className="block text-xs text-stylo">{t('Écart :')} {p.ecart > 0 ? '+' : ''}{fr(p.ecart)}</span>}
                </Td>
                <Td>{t(LIBELLES_MODES[p.mode])}{p.reference_externe && <span className="block text-xs text-encre-doux">{t(p.reference_externe)}</span>}</Td>
                <Td>{jj(p.date_paiement)}</Td>
                <Td><Pill tone={STATUTS[p.statut].ton}>{t(STATUTS[p.statut].label)}</Pill></Td>
                <Td>
                  <div className="flex justify-end gap-1.5">
                    {p.a_justificatif && (
                      <Button size="sm" variant="ghost" icon={Download} aria-label={t('Justificatif {numero}', { numero: p.numero })}
                        onClick={() => telechargerJustificatif(p).catch((e: unknown) => toast(erreur(e, 'Justificatif indisponible.')))} />
                    )}
                    {p.statut === 'a_verifier' && <>
                      <Button size="sm" variant="success" icon={Check} onClick={() => setAction({ quoi: 'valider', p })}>{t('Confirmer')}</Button>
                      <Button size="sm" variant="secondary" icon={X} onClick={() => setAction({ quoi: 'refuser', p })}>{t('Refuser')}</Button>
                    </>}
                    {p.statut === 'a_rembourser' && <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => setAction({ quoi: 'rembourse', p })}>{t('Remboursé')}</Button>}
                    {p.statut === 'confirme' && <Button size="sm" variant="ghost" icon={Send} onClick={() => setPrevenir(p)}>{t('Prévenir')}</Button>}
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
        {meta.pages > 1 && (
          <div className="flex items-center justify-end gap-2 px-6 py-4">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('Précédent')}</Button>
            <span className="text-sm text-encre-doux">{t('Page')} {meta.page} {t('sur')} {meta.pages}</span>
            <Button size="sm" variant="secondary" disabled={page >= meta.pages} onClick={() => setPage(page + 1)}>{t('Suivant')}</Button>
          </div>
        )}
      </Panel>

      {nouveau && <ModalNouveau onClose={() => setNouveau(false)} onFait={() => { setNouveau(false); if (filtre === 'a_verifier' && page === 1) recharger(); else { setFiltre('a_verifier'); setPage(1); } toast(t('Paiement enregistré. Il reste à le confirmer.')); }} />}
      {action && <ModalAction action={action} onClose={() => setAction(null)} onFait={apres} />}
      {prevenir && <ModalPrevenir p={prevenir} admins={admins.filter((a) => a.etablissement_id === prevenir.etablissement_id && a.statut === 'actif')} onClose={() => setPrevenir(null)} />}
    </div>
  );
}

/* ---------- Revenus de l'année ---------- */
function Bilan({ revenus, annee, setAnnee }: { revenus: Revenus; annee: number; setAnnee: (a: number) => void }) {
  const max = Math.max(1, ...revenus.par_mois);
  const ligne = (libelle: string, montant: number) => (
    <li key={libelle} className="flex justify-between gap-3 py-1.5 text-sm"><span>{t(libelle)}</span><span className="font-semibold">{fcfa(montant)}</span></li>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Panel className="lg:col-span-2">
        <PanelHead
          title={t('Revenus {annee}', { annee })}
          hint={`Paiements confirmés : ${fcfa(revenus.total)}`}
          action={
            <div className="flex gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => setAnnee(annee - 1)} aria-label={t('Année précédente')}>‹</Button>
              <Button size="sm" variant="secondary" onClick={() => setAnnee(annee + 1)} aria-label={t('Année suivante')}>›</Button>
            </div>
          }
        />
        <div className="flex h-44 items-end gap-1.5 px-5 pb-5 sm:px-6" role="img" aria-label={t('Revenus par mois en {annee}', { annee })}>
          {revenus.par_mois.map((m, i) => (
            <div key={MOIS[i]} className="flex flex-1 flex-col items-center gap-1" title={`${MOIS[i]} : ${fcfa(m)}`}>
              <div className="w-full rounded-t bg-brand-600" style={{ height: `${Math.round((m / max) * 120)}px` }} />
              <span className="text-[11px] text-encre-doux">{t(MOIS[i])}</span>
            </div>
          ))}
        </div>
        <div className="grid gap-4 border-t border-papier-ligne px-5 py-4 sm:grid-cols-2 sm:px-6">
          <div><p className="field-label">{t('Par formule')}</p><ul>{Object.entries(revenus.par_formule).map(([f, m]) => ligne(f, m))}</ul></div>
          <div><p className="field-label">{t('Par mode')}</p><ul>{Object.entries(revenus.par_mode).map(([k, m]) => ligne(LIBELLES_MODES[k as ModeServeur] ?? k, m ?? 0))}</ul></div>
        </div>
      </Panel>
      <Panel>
        <PanelHead title={t('À suivre')} icon={AlertTriangle} />
        <ul className="space-y-2 px-5 pb-5 text-sm sm:px-6">
          <li>{t('À vérifier :')} <b>{revenus.a_verifier.nombre}</b> ({fcfa(revenus.a_verifier.montant)})</li>
          <li>{t('À rembourser :')} <b>{revenus.a_rembourser.nombre}</b> ({fcfa(revenus.a_rembourser.montant)})</li>
        </ul>
        <p className="field-label px-5 sm:px-6">{t('Écoles à échéance')}</p>
        {revenus.echeances.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-encre-doux sm:px-6">{t('Aucune école à échéance dans les 30 jours.')}</p>
        ) : (
          <ul className="divide-y divide-papier-ligne px-5 pb-5 sm:px-6">
            {revenus.echeances.map((e) => (
              <li key={e.etablissement_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0"><b>{t(e.ecole)}</b><span className="block text-xs text-encre-doux">{t(e.formule)} {t('· fin le')} {jj(e.date_fin)}</span></span>
                {e.statut === 'expire' ? <Pill tone="stylo">{t('Bloquée')}</Pill>
                  : e.statut === 'grace' ? <Pill tone="orange">{t('À payer')}</Pill>
                  : <Pill tone="encre">{e.jours_avant_fin} {t('j')}</Pill>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/* ---------- Saisie d'un paiement reçu hors du site ---------- */
function ModalNouveau({ onClose, onFait }: { onClose: () => void; onFait: () => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [ecoles, setEcoles] = useState<Ecole[]>([]);
  const [formules, setFormules] = useState<{ id: number; nom: string }[]>([]);
  const [f, setF] = useState({ ecole: '', plan: '', duree: '12', montant: '', mode: 'mtn_momo' as ModeServeur, reference: '', date: new Date().toISOString().slice(0, 10), note: '' });
  const [fichier, setFichier] = useState<File | undefined>();
  const [attendu, setAttendu] = useState<number | null>(null);
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    chargerEtablissements().then((e) => setEcoles(e.filter((x) => x.statut !== 'cloture'))).catch((e: unknown) => toast(erreur(e, 'Écoles indisponibles.')));
    chargerTarifs()
      .then((tv) => setFormules(tv.formules.filter((x) => x.active && x.serveurId).map((x) => ({ id: x.serveurId as number, nom: x.nom }))))
      .catch((e: unknown) => toast(erreur(e, 'Formules indisponibles.')));
  }, [toast]);

  // Le prix prévu suit la formule et la durée ; sur devis (null), le champ est vidé pour saisir le montant convenu.
  useEffect(() => {
    let actif = true;
    const demande = f.plan ? montantAttendu(Number(f.plan), Number(f.duree)) : Promise.resolve(null);
    demande
      .then((m) => { if (!actif) return; setAttendu(m); setF((x) => ({ ...x, montant: m === null ? '' : String(m) })); })
      .catch(() => actif && setAttendu(null));
    return () => { actif = false; };
  }, [f.plan, f.duree]);

  const maj = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value });
  const pret = f.ecole && f.plan && Number(f.montant) > 0 && f.date && (f.mode === 'especes' || f.reference.trim());

  const envoyer = async () => {
    if (envoi.current || !pret) return;
    envoi.current = true;
    setOccupe(true);
    try {
      await saisirPaiement({
        etablissement_id: Number(f.ecole), plan_id: Number(f.plan), duree_mois: Number(f.duree), montant: Number(f.montant),
        mode: f.mode, reference_externe: f.mode === 'especes' ? '' : f.reference.trim(), date_paiement: f.date, note: f.note.trim(), justificatif: fichier,
      });
      onFait();
    } catch (e) {
      toast(erreur(e, 'Le paiement n’a pas été enregistré.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  return (
    <Modal
      title={t('Nouveau paiement')}
      lead="Un paiement reçu hors du site. Il sera « à vérifier » jusqu'à sa confirmation."
      onClose={() => !occupe && onClose()}
      width="max-w-2xl"
      footer={<><Button variant="ghost" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button icon={Check} disabled={!pret || occupe} onClick={envoyer}>{t('Enregistrer')}</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2"><span className="field-label">{t('École')}</span>
          <select className="field-input" value={f.ecole} onChange={maj('ecole')}>
            <option value="">{t('Choisir une école')}</option>
            {ecoles.map((e) => <option key={e.id} value={e.id}>{t(e.nom)} ({t(e.ville)})</option>)}
          </select>
        </label>
        <label><span className="field-label">{t('Formule')}</span>
          <select className="field-input" value={f.plan} onChange={maj('plan')}>
            <option value="">{t('Choisir')}</option>
            {formules.map((x) => <option key={x.id} value={x.id}>{t(x.nom)}</option>)}
          </select>
        </label>
        <label><span className="field-label">{t('Durée')}</span>
          <select className="field-input" value={f.duree} onChange={maj('duree')}>
            {['1', '3', '6', '12'].map((d) => <option key={d} value={d}>{t(d)} {t('mois')}</option>)}
          </select>
        </label>
        <label><span className="field-label">{t('Montant reçu (FCFA)')}</span>
          <input className="field-input" inputMode="numeric" value={f.montant} onChange={(ev) => setF({ ...f, montant: ev.target.value.replace(/\D/g, '') })} />
          {attendu !== null && Number(f.montant) !== attendu && <span className="mt-1 block text-xs text-stylo">{t('Prix prévu :')} {fcfa(attendu)}{t('. Un motif sera demandé à la confirmation.')}</span>}
        </label>
        <label><span className="field-label">{t('Mode')}</span>
          <select className="field-input" value={f.mode} onChange={maj('mode')}>
            {(Object.keys(LIBELLES_MODES) as ModeServeur[]).map((m) => <option key={m} value={m}>{t(LIBELLES_MODES[m])}</option>)}
          </select>
        </label>
        {f.mode !== 'especes' && (
          <label><span className="field-label">{t('Référence de la transaction')}</span>
            <input className="field-input" value={f.reference} onChange={maj('reference')} placeholder={t('Ex. : MP240115.1234.A56789')} />
          </label>
        )}
        <label><span className="field-label">{t('Date du paiement')}</span>
          <input type="date" className="field-input" value={f.date} max={new Date().toISOString().slice(0, 10)} onChange={maj('date')} />
        </label>
        <label className="sm:col-span-2"><span className="field-label">{t('Justificatif (photo ou PDF, 5 Mo au plus)')}</span>
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="field-input" onChange={(ev) => setFichier(ev.target.files?.[0])} />
        </label>
        <label className="sm:col-span-2"><span className="field-label">{t('Note (facultatif)')}</span>
          <input className="field-input" value={f.note} onChange={maj('note')} maxLength={500} />
        </label>
      </div>
    </Modal>
  );
}

/* ---------- Confirmer, refuser, marquer remboursé ---------- */
function ModalAction({ action, onClose, onFait }: { action: Action; onClose: () => void; onFait: (p: PaiementServeur, message: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [texte, setTexte] = useState('');
  const [rembourser, setRembourser] = useState(true);
  const [occupe, setOccupe] = useState(false);
  const { quoi, p } = action;

  const exige = quoi === 'refuser' ? texte.trim().length >= 5 : quoi === 'rembourse' ? texte.trim().length > 0 : p.ecart === 0 || texte.trim().length >= 5;
  const envoyer = async () => {
    if (envoi.current || !exige) return;
    envoi.current = true;
    setOccupe(true);
    try {
      if (quoi === 'valider') onFait(await validerPaiement(p.id, texte.trim()), 'Paiement confirmé. L’abonnement est prolongé.');
      else if (quoi === 'refuser') onFait(await refuserPaiement(p.id, texte.trim(), rembourser), rembourser ? 'Paiement refusé, à rembourser.' : 'Paiement refusé.');
      else onFait(await marquerRembourse(p.id, texte.trim()), 'Remboursement enregistré.');
    } catch (e) {
      toast(erreur(e, 'L’action n’a pas été enregistrée.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  const titres = { valider: 'Confirmer le paiement', refuser: 'Refuser le paiement', rembourse: 'Marquer comme remboursé' };
  const champ = {
    valider: p.ecart === 0 ? 'Note (facultatif)' : `Motif de l'écart (${p.ecart > 0 ? '+' : ''}${fr(p.ecart)} FCFA, 5 caractères au moins)`,
    refuser: 'Motif du refus (5 caractères au moins)',
    rembourse: 'Référence du remboursement',
  }[quoi];

  return (
    <Modal
      title={t(titres[quoi])}
      lead={`${p.numero} · ${p.ecole} · ${fcfa(p.montant)} (${p.formule}, ${p.duree_mois} mois)`}
      onClose={() => !occupe && onClose()}
      footer={<><Button variant="ghost" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button>
        <Button variant={quoi === 'refuser' ? 'danger' : 'primary'} disabled={!exige || occupe} onClick={envoyer}>{t(titres[quoi])}</Button></>}
    >
      {quoi === 'valider' && <p className="mb-4 text-sm text-encre-doux">{t('L\'abonnement de l\'école sera prolongé de')} {p.duree_mois} {t('mois et l\'école sera débloquée si besoin.')}</p>}
      <label className="block"><span className="field-label">{t(champ)}</span>
        <input className="field-input" value={texte} onChange={(ev) => setTexte(ev.target.value)} maxLength={500} />
      </label>
      {quoi === 'refuser' && (
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={rembourser} onChange={(ev) => setRembourser(ev.target.checked)} />
          {t('L\'argent a été reçu : il faut le rembourser')}
        </label>
      )}
    </Modal>
  );
}

/* ---------- Prévenir l'école après confirmation (WhatsApp ou e-mail) ---------- */
function ModalPrevenir({ p, admins, onClose }: { p: PaiementServeur; admins: AdminServeur[]; onClose: () => void }) {
  const message = `Bonjour, FRANCK SCHOOL a bien reçu le paiement ${p.numero} de ${fcfa(p.montant)} pour l'abonnement ${p.formule} (${p.duree_mois} mois) de ${p.ecole}. L'abonnement est prolongé. Merci.`;
  return (
    <Modal title={t('Prévenir l\'école')} lead="Envoyez le message par WhatsApp ou par e-mail." onClose={onClose} footer={<Button variant="ghost" onClick={onClose}>{t('Fermer')}</Button>}>
      <p className="mb-4 rounded-lg bg-papier-2 p-3 text-sm">{t(message)}</p>
      {admins.length === 0 ? (
        <p className="text-sm text-encre-doux">{t('Aucun administrateur actif pour cette école.')}</p>
      ) : (
        <ul className="space-y-2">
          {admins.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span><b>{t(a.prenom)} {t(a.nom)}</b></span>
              <span className="flex gap-1.5">
                {a.telephone && <a className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-valide px-3 text-[13px] font-semibold text-white" href={lienWhatsApp(message, a.telephone)} target="_blank" rel="noopener noreferrer"><Send className="size-3.5" aria-hidden />{t('WhatsApp')}</a>}
                {a.email && <a className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-papier-2 px-3 text-[13px] font-semibold" href={`mailto:${encodeURIComponent(a.email)}?subject=${encodeURIComponent('Paiement reçu')}&body=${encodeURIComponent(message)}`}><Mail className="size-3.5" aria-hidden />{t('E-mail')}</a>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
