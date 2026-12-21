import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { AlertTriangle, Ban, Check, ChevronRight, Download, FileText, Lock, Paperclip, Plus, RotateCcw, Send, SlidersHorizontal, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth';
import { Button, Drawer, EmptyState, Feuille, Figure, Modal, PageHeader, Panel, Pill, SearchInput, Segmented, Table, Td, useToast, type PillTone } from '../../components/kit';
import { MODE_API } from '../../lib/api';
import PaiementsServeur from './PaiementsServeur';
import { aujourdhui, ecrireAbonnements, lireAbonnements, type Abonnement } from '../../lib/abonnements';
import { maintenant } from '../../lib/horloge';
import { imprimerDocument } from '../../lib/imprimer';
import { noterJournal } from '../../lib/journal';
import {
  ecrirePaiements, lirePaiements, MODES, numeroSuivant, RAISONS, referenceUtilisee, TYPES,
  type EvenementPaiement, type ModePaiement, type Paiement, type StatutPaiement,
} from '../../lib/paiements';
import { listeEtablissements, majEtablissement, type Ecole } from './Etablissements';
import { t } from '@/lib/langue';

/*
 * Interface n° 8 du Super Administrateur : Paiements et revenus (cahier, section 6 ; audit BD v1.3, § 4.8).
 * Toutes les transactions des écoles, leur vérification (confirmer ou rejeter avec un motif, une seule fois),
 * l'enregistrement d'un paiement reçu hors application, et les revenus par période, formule, école et méthode.
 * Confirmer un paiement active le renouvellement en attente de l'école (page Abonnements).
 */

const STATUTS: Record<StatutPaiement, { label: string; ton: PillTone; court: string }> = {
  a_verifier: { label: 'À vérifier', court: 'À vérifier', ton: 'orange' },
  en_attente: { label: 'En attente', court: 'En attente', ton: 'encre' },
  confirme: { label: 'Confirmé', court: 'Confirmés', ton: 'valide' },
  rejete: { label: 'Rejeté', court: 'Rejetés', ton: 'stylo' },
  echoue: { label: 'Échoué', court: 'Échoués', ton: 'neutre' },
};
const PERIODES = { '30j': '30 derniers jours', mois: 'Ce mois-ci', '3m': '3 derniers mois', '12m': '12 derniers mois', tout: 'Toute la période' } as const;
type Periode = keyof typeof PERIODES;
type Filtre = 'tous' | StatutPaiement;
const FORMULES = ['Essentiel', 'Établissement', 'Premium'] as const;
const TEINTES_FORMULE: Record<string, string> = { Essentiel: '#9DB0F5', 'Établissement': '#3B55D9', Premium: '#16257A' };

const fr = (n: number) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const jj = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit', year: 'numeric' });
const jjCourt = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' });
const hh = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
const debutMois = (d: Date, decalage = 0) => new Date(d.getFullYear(), d.getMonth() + decalage, 1);
const libDuree = (m: number) => `${m} mois`;

function depuis(periode: Periode) {
  const n = maintenant();
  if (periode === 'tout') return null;
  if (periode === 'mois') return debutMois(n);
  if (periode === '3m') return debutMois(n, -2);
  if (periode === '12m') return debutMois(n, -11);
  return new Date(n.getTime() - 30 * 864e5);
}

function Methode({ mode, children }: { mode: ModePaiement; children?: ReactNode }) {
  const m = MODES[mode];
  return (
    <span className="inline-flex min-w-0 items-center gap-2 whitespace-nowrap">
      <span className={clsx('grid h-[22px] w-[26px] shrink-0 place-items-center rounded-md text-[9px] font-extrabold', m.teinte)} aria-hidden>{t(m.sigle)}</span>
      {children ?? t(m.court)}
    </span>
  );
}

export default function Paiements() {
  return MODE_API ? <PaiementsServeur /> : <PaiementsDemo />;
}

function PaiementsDemo() {
  const toast = useToast();
  const { session } = useAuth();
  const moi = session?.nom ?? 'Super Administrateur';
  const [params, setParams] = useSearchParams();
  const onglet = params.get('onglet') === 'revenus' ? 'revenus' : 'transactions';
  const [paiements, setPaiements] = useState<Paiement[]>(lirePaiements);
  const [abos, setAbos] = useState<Record<number, Abonnement>>(lireAbonnements);
  const [ecoles, setEcoles] = useState<Ecole[]>(listeEtablissements);
  const [q, setQ] = useState(params.get('q') ?? '');
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [ecoleF, setEcoleF] = useState('toutes');
  const [modeF, setModeF] = useState<'tous' | ModePaiement>('tous');
  const [periode, setPeriode] = useState<Periode>('30j');
  const [periodeRev, setPeriodeRev] = useState<Periode>('12m');
  const [nbVisibles, setNbVisibles] = useState(10);
  const [filtresOuverts, setFiltresOuverts] = useState(false);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [traitement, setTraitement] = useState<{ numero: string; action: 'confirmer' | 'rejeter' } | null>(null);
  const [saisie, setSaisie] = useState(false);
  useEffect(() => ecrirePaiements(paiements), [paiements]);
  useEffect(() => ecrireAbonnements(abos), [abos]);

  const ecole = (id: number) => ecoles.find((e) => e.id === id);
  const n = maintenant();
  const ceMois = debutMois(n);

  // ---- Chiffres
  const confirmesMois = paiements.filter((p) => p.statut === 'confirme' && new Date(p.datePaiement) >= ceMois);
  const aVerifier = paiements.filter((p) => p.statut === 'a_verifier');
  const plusAncien = aVerifier.reduce<string | null>((m, p) => (!m || p.datePaiement < m ? p.datePaiement : m), null);
  const ageAncien = plusAncien ? Math.max(0, Math.floor((n.getTime() - new Date(plusAncien).getTime()) / 864e5)) : 0;
  const enAttente = ecoles.filter((e) => abos[e.id]?.enAttente && e.statut !== 'cloture');
  const mrr = Math.round(ecoles.filter((e) => ['actif', 'expire'].includes(e.statut) && abos[e.id]?.montant && typeof abos[e.id]?.duree === 'number').reduce((s, e) => s + (abos[e.id].montant as number) / (abos[e.id].duree as number), 0));
  const somme = (l: Paiement[]) => l.reduce((s, p) => s + p.montant, 0);

  // ---- Filtres
  const tv = q.trim().toLowerCase();
  const limite = depuis(periode);
  const dansFiltresHorsStatut = paiements.filter((p) => {
    const e = ecole(p.ecoleId);
    if (limite && new Date(p.datePaiement) < limite) return false;
    if (ecoleF !== 'toutes' && String(p.ecoleId) !== ecoleF) return false;
    if (modeF !== 'tous' && p.mode !== modeF) return false;
    if (tv && ![p.numero, p.referenceExterne, e?.nom ?? '', e?.identifiant ?? ''].some((x) => x.toLowerCase().includes(tv))) return false;
    return true;
  });
  const visibles = dansFiltresHorsStatut.filter((p) => filtre === 'tous' || p.statut === filtre).sort((a, b) => b.datePaiement.localeCompare(a.datePaiement));
  const nbStatut = (s: StatutPaiement) => dansFiltresHorsStatut.filter((p) => p.statut === s).length;
  const nbFiltres = (ecoleF !== 'toutes' ? 1 : 0) + (modeF !== 'tous' ? 1 : 0) + (periode !== '30j' ? 1 : 0) + (filtre !== 'tous' ? 1 : 0);
  const voirAVerifier = () => { setFiltre('a_verifier'); setPeriode('tout'); setEcoleF('toutes'); setModeF('tous'); setQ(''); };

  // ---- Actions
  const evenement = (p: Paiement, ev: Omit<EvenementPaiement, 'quand'>): Paiement => ({ ...p, evenements: [{ quand: maintenant().toISOString(), ...ev }, ...p.evenements] });
  const maj = (numero: string, f: (p: Paiement) => Paiement) => setPaiements((l) => l.map((p) => (p.numero === numero ? f(p) : p)));

  /** Le renouvellement en attente de l'école devient actif (même règle que la page Abonnements). */
  const activer = (p: Paiement) => {
    const a = abos[p.ecoleId];
    const e = ecole(p.ecoleId);
    if (!a?.enAttente || !e) return false;
    const r = a.enAttente;
    setAbos((x) => ({
      ...x,
      [p.ecoleId]: { ...a, duree: r.duree, debut: r.debut, montant: p.montant, enAttente: undefined, formuleSuivante: undefined, historique: [{ quand: aujourdhui(), texte: `Paiement confirmé (${p.numero}) · ${r.duree} mois · ${fr(p.montant)} FCFA · jusqu’au ${jj(r.fin)}` }, ...a.historique] },
    }));
    majEtablissement(e.id, { formule: r.formule, echeance: r.fin, statut: 'actif', motifSuspension: undefined }, `Abonnement ${p.type === 'souscription' ? 'activé' : 'renouvelé'} · ${r.formule} · jusqu’au ${jj(r.fin)}`);
    setEcoles(listeEtablissements());
    return true;
  };

  const confirmer = (numero: string, motif: string) => {
    const p = paiements.find((x) => x.numero === numero);
    if (!p || !['en_attente', 'a_verifier'].includes(p.statut)) return toast(t('Ce paiement a déjà été traité.'));
    if (paiements.some((x) => x.numero !== numero && x.statut === 'confirme' && x.mode === p.mode && x.referenceExterne.toUpperCase() === p.referenceExterne.toUpperCase())) return toast(t('Cette référence a déjà été confirmée sur un autre paiement.'));
    const quand = maintenant().toISOString();
    maj(numero, (x) => evenement(evenement({ ...x, statut: 'confirme', traitePar: moi, traiteLe: quand, motifTraitement: motif, recuEnvoyeLe: quand }, { evenement: 'Confirmé', detail: motif, par: moi }), { evenement: 'Reçu envoyé', detail: 'Reçu envoyé au responsable de l’école' }));
    const active = activer(p);
    const e = ecole(p.ecoleId);
    noterJournal({ ecole: e?.nom ?? '—', categorie: 'paiement', action: 'Paiement confirmé', detail: `${p.numero} · ${fr(p.montant)} FCFA · ${MODES[p.mode].court} · réf. ${p.referenceExterne} · motif : ${motif}`, sensible: true });
    toast(active ? t('Paiement confirmé : {nom} est abonnée jusqu’au {v2}.', { nom: String(e?.nom), v2: jj(abos[p.ecoleId]!.enAttente!.fin) }) : t('Paiement confirmé.'));
  };

  const rejeter = (numero: string, motif: string) => {
    const p = paiements.find((x) => x.numero === numero);
    if (!p || !['en_attente', 'a_verifier'].includes(p.statut)) return toast(t('Ce paiement a déjà été traité.'));
    maj(numero, (x) => evenement({ ...x, statut: 'rejete', traitePar: moi, traiteLe: maintenant().toISOString(), motifTraitement: motif }, { evenement: 'Rejeté', detail: motif, par: moi }));
    noterJournal({ ecole: ecole(p.ecoleId)?.nom ?? '—', categorie: 'paiement', action: 'Paiement rejeté', detail: `${p.numero} · ${fr(p.montant)} FCFA · réf. ${p.referenceExterne} · motif : ${motif}`, sensible: true });
    toast(t('Paiement rejeté. Le renouvellement de l’école reste en attente de paiement.'));
  };

  const relancer = (p: Paiement) => {
    const e = ecole(p.ecoleId);
    maj(p.numero, (x) => evenement(x, { evenement: 'École relancée', detail: 'E-mail et SMS au responsable : nouveau paiement demandé', par: moi }));
    noterJournal({ ecole: e?.nom ?? '—', categorie: 'paiement', action: 'Relance après paiement échoué', detail: `${p.numero} · ${fr(p.montantAttendu)} FCFA · e-mail et SMS au responsable` });
    toast(t('Relance envoyée à {v1}.', { v1: e?.responsable ?? 'l’école' }));
  };

  const renvoyerRecu = (p: Paiement) => {
    maj(p.numero, (x) => evenement({ ...x, recuEnvoyeLe: maintenant().toISOString() }, { evenement: 'Reçu envoyé', detail: 'Reçu renvoyé au responsable de l’école', par: moi }));
    toast(t('Reçu renvoyé au responsable de l’école.'));
  };

  const joindre = (p: Paiement, f: File) => {
    if (f.size > 5 * 1024 * 1024) return toast(t('Le justificatif dépasse 5 Mo.'));
    if (!/\.(pdf|png|jpe?g)$/i.test(f.name)) return toast(t('Format accepté : PDF, PNG ou JPG.'));
    maj(p.numero, (x) => evenement({ ...x, justificatif: { nom: f.name, taille: f.size, envoyePar: moi } }, { evenement: 'Justificatif ajouté', detail: f.name, par: moi }));
    noterJournal({ ecole: ecole(p.ecoleId)?.nom ?? '—', categorie: 'paiement', action: 'Justificatif ajouté', detail: `${p.numero} · ${f.name}` });
    toast(t('Justificatif ajouté. Vous pouvez maintenant confirmer le paiement.'));
  };

  const enregistrer = (d: NouveauPaiement) => {
    const e = ecole(d.ecoleId)!;
    const r = abos[d.ecoleId].enAttente!;
    const quand = maintenant().toISOString();
    const numero = numeroSuivant(paiements);
    const p: Paiement = {
      numero, ecoleId: d.ecoleId, type: abos[d.ecoleId].duree === 'essai' ? 'souscription' : 'renouvellement', formule: r.formule, dureeMois: r.duree, periodeDebut: r.debut, periodeFin: r.fin,
      montantAttendu: r.montant, montant: d.montant, mode: d.mode, referenceExterne: d.reference.trim(), datePaiement: new Date(`${d.date}T12:00:00`).toISOString(), statut: 'confirme',
      justificatif: d.justificatif, source: 'manuel', saisiPar: moi, traitePar: moi, traiteLe: quand, motifTraitement: d.motif, recuEnvoyeLe: quand,
      evenements: [
        { quand, evenement: 'Reçu envoyé', detail: 'Reçu envoyé au responsable de l’école' },
        { quand, evenement: 'Confirmé', detail: d.motif + (d.montant !== r.montant ? ` · écart de ${fr(Math.abs(r.montant - d.montant))} FCFA accepté` : ''), par: moi },
        { quand, evenement: 'Enregistré', detail: `Paiement manuel · ${MODES[d.mode].court} · réf. ${d.reference.trim()}${d.justificatif ? ` · justificatif ${d.justificatif.nom}` : ''}`, par: moi },
      ],
    };
    setPaiements((l) => [p, ...l]);
    activer(p);
    noterJournal({ ecole: e.nom, categorie: 'paiement', action: 'Paiement manuel enregistré et confirmé', detail: `${numero} · ${fr(d.montant)} FCFA · ${MODES[d.mode].court} · réf. ${d.reference.trim()} · motif : ${d.motif}`, sensible: true });
    setSaisie(false);
    toast(t('Paiement {numero} enregistré : {nom} est abonnée jusqu’au {v3}.', { numero, nom: e.nom, v3: jj(r.fin) }));
  };

  const rapport = () => {
    const lignes = onglet === 'revenus' ? paiements.filter((p) => p.statut === 'confirme' && (!depuis(periodeRev) || new Date(p.datePaiement) >= depuis(periodeRev)!)) : visibles;
    const total = lignes.filter((p) => p.statut === 'confirme').reduce((s, p) => s + p.montant, 0);
    const titre = onglet === 'revenus' ? `Rapport des revenus · ${PERIODES[periodeRev]}` : `Rapport des paiements · ${PERIODES[periode]}`;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    imprimerDocument(`<!doctype html><html lang="fr"><head><meta charset="utf-8"/><title>${esc(titre)}</title><style>
      @page{size:A4;margin:14mm} body{font-family:Arial,sans-serif;color:#0E1533;font-size:11.5px} h1{font-size:18px;color:#1C32A5;margin:0}
      p{margin:4px 0 14px;color:#4A5170} table{width:100%;border-collapse:collapse} th,td{border:1px solid #C9CEE0;padding:5px 7px;text-align:left} th{background:#EEF1FB} .d{text-align:right}
      </style></head><body><h1>FRANCK SCHOOL · ${esc(titre)}</h1><p>Édité le ${esc(jj(maintenant().toISOString()))} par ${esc(moi)} · ${lignes.length} paiement${lignes.length > 1 ? 's' : ''} · total confirmé : ${fr(total)} FCFA</p>
      <table><thead><tr><th>Date</th><th>N°</th><th>Établissement</th><th>Motif</th><th>Méthode</th><th>Référence</th><th>Statut</th><th class="d">Montant (FCFA)</th></tr></thead><tbody>
      ${lignes.map((p) => `<tr><td>${jj(p.datePaiement)}</td><td>${p.numero}</td><td>${esc(ecole(p.ecoleId)?.nom ?? '—')}</td><td>${esc(`${TYPES[p.type]} · ${p.formule} · ${libDuree(p.dureeMois)}`)}</td><td>${esc(MODES[p.mode].court)}</td><td>${esc(p.referenceExterne)}</td><td>${STATUTS[p.statut].label}</td><td class="d">${fr(p.montant)}</td></tr>`).join('')}
      </tbody></table></body></html>`);
    noterJournal({ ecole: 'Plateforme', categorie: 'paiement', action: 'Rapport de paiements édité', detail: titre });
  };

  const fiche = paiements.find((p) => p.numero === ouvert) ?? null;
  const aTraiter = traitement ? paiements.find((p) => p.numero === traitement.numero) ?? null : null;
  const changerOnglet = (o: 'transactions' | 'revenus') => setParams(o === 'revenus' ? { onglet: 'revenus' } : {}, { replace: true });

  const lienAction = (p: Paiement) => <button onClick={(ev) => (ev.stopPropagation(), setOuvert(p.numero))} className="cursor-pointer whitespace-nowrap font-semibold text-brand-700 hover:underline" aria-label={t('{v1} le paiement {numero}', { v1: ['a_verifier', 'en_attente'].includes(p.statut) ? 'Vérifier' : 'Voir', numero: p.numero })}>{['a_verifier', 'en_attente'].includes(p.statut) ? t('Vérifier') : t('Voir')}</button>;

  const selectEcoles = (
    <label className="block min-w-0">
      <span className="field-label lg:sr-only">{t('Établissement')}</span>
      <select value={ecoleF} onChange={(e) => setEcoleF(e.target.value)} className="field-input lg:min-h-10 lg:text-[14px]">
        <option value="toutes">{t('Toutes les écoles')}</option>
        {ecoles.map((e) => <option key={e.id} value={e.id}>{t(e.nom)}</option>)}
      </select>
    </label>
  );
  const selectPeriode = (
    <label className="block min-w-0">
      <span className="field-label lg:sr-only">{t('Période')}</span>
      <select value={periode} onChange={(e) => setPeriode(e.target.value as Periode)} className="field-input lg:min-h-10 lg:text-[14px]">
        {Object.entries(PERIODES).map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
      </select>
    </label>
  );
  const selectMode = (
    <label className="block min-w-0">
      <span className="field-label lg:sr-only">{t('Méthode')}</span>
      <select value={modeF} onChange={(e) => setModeF(e.target.value as 'tous' | ModePaiement)} className="field-input lg:min-h-10 lg:text-[14px]">
        <option value="tous">{t('Toutes les méthodes')}</option>
        {(Object.keys(MODES) as ModePaiement[]).map((m) => <option key={m} value={m}>{t(MODES[m].label)}</option>)}
      </select>
    </label>
  );
  const statutOptions: { value: Filtre; label: string; count?: number }[] = [
    { value: 'tous', label: 'Tous', count: dansFiltresHorsStatut.length },
    ...(['a_verifier', 'en_attente', 'confirme', 'rejete', 'echoue'] as StatutPaiement[]).map((s) => ({ value: s as Filtre, label: STATUTS[s].court, count: nbStatut(s) })),
  ];

  return (
    <>
      <PageHeader
        title={t('Paiements et revenus')}
        lead="Toutes les transactions des écoles, leur vérification et les revenus de la plateforme."
        actions={
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="secondary" icon={Download} onClick={rapport} className="max-sm:px-3" aria-label={t('Rapport')}><span className="max-sm:sr-only">{t('Rapport')}</span></Button>
            <Button icon={Plus} onClick={() => setSaisie(true)} className="flex-1 sm:flex-none">{t('Enregistrer un paiement')}</Button>
          </div>
        }
      />

      <div className="mb-5 max-w-full">
        <Segmented label={t('Vue')} value={onglet} onChange={changerOnglet} options={[{ value: 'transactions', label: 'Transactions' }, { value: 'revenus', label: 'Revenus' }]} />
      </div>

      {onglet === 'transactions' ? (
        <>
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
            <Panel className="p-4 sm:p-5"><Figure label={t('Encaissé en {v1}', { v1: n.toLocaleDateString(localeDates(), { month: 'long' }) })} value={fr(somme(confirmesMois))} unit="FCFA" detail={`${confirmesMois.length} paiement${confirmesMois.length > 1 ? 's' : ''} confirmé${confirmesMois.length > 1 ? 's' : ''}`} /></Panel>
            <Panel className={clsx('p-4 sm:p-5', aVerifier.length && 'bg-orange-50/60 ring-1 ring-orange/30')}>
              <Figure label={t('À vérifier')} value={String(aVerifier.length)} tone={aVerifier.length ? 'stylo' : 'valide'} detail={aVerifier.length ? `${fr(somme(aVerifier))} FCFA · le plus ancien ${ageAncien ? `depuis ${ageAncien} j` : `du ${jjCourt(plusAncien!)}`}` : 'Rien à vérifier'} />
            </Panel>
            <Panel className="p-4 sm:p-5"><Figure label={t('Renouvellements en attente')} value={String(enAttente.length)} detail={`${fr(enAttente.reduce((s, e) => s + abos[e.id].enAttente!.montant, 0))} FCFA attendus`} /></Panel>
            <Panel className="p-4 sm:p-5"><Figure label={t('Revenu mensuel récurrent')} value={fr(mrr)} unit="FCFA" detail="abonnements payants en cours, ramenés au mois" /></Panel>
          </div>

          {aVerifier.length > 0 && filtre !== 'a_verifier' && (
            <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-orange-50 px-4 py-3 text-[14px] text-[#6E3E00] ring-1 ring-inset ring-orange/25 sm:flex-row sm:items-center sm:px-5" role="status">
              <p className="flex min-w-0 flex-1 items-start gap-2.5"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /><span><b>{aVerifier.length} {t('paiement')}{aVerifier.length > 1 ? 's' : ''} {t('à vérifier :')}</b> {aVerifier.map((p) => `${ecole(p.ecoleId)?.nom} (${p.raisonVerification ? RAISONS[p.raisonVerification] : 'à contrôler'})`).join(', ')}.</span></p>
              <Button size="sm" variant="secondary" onClick={voirAVerifier} className="self-start sm:self-auto">{t('Voir')} {aVerifier.length > 1 ? t('les {length}', { length: aVerifier.length }) : t('le paiement')}</Button>
            </div>
          )}

          <Panel className="mt-4 overflow-hidden">
            <div className="flex flex-col gap-3 p-4 sm:p-5 lg:px-6">
              <div className="flex gap-2">
                <SearchInput label={t('Chercher un paiement')} value={q} onChange={(v) => (setQ(v), setNbVisibles(10))} placeholder={t('N°, référence ou école')} className="min-w-0 flex-1 lg:max-w-xs" />
                <button type="button" onClick={() => setFiltresOuverts(true)} className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-[10px] bg-white px-3.5 text-[14px] font-semibold text-encre ring-1 ring-inset ring-papier-ligne hover:bg-papier lg:hidden">
                  <SlidersHorizontal className="size-4" aria-hidden />{t('Filtres')}{nbFiltres ? <span className="grid min-w-5 place-items-center rounded-full bg-brand-700 px-1.5 text-[11px] leading-5 text-white">{nbFiltres}</span> : null}
                </button>
                <div className="hidden min-w-0 flex-1 items-center gap-2 lg:flex">
                  <div className="min-w-0 max-w-[220px] flex-1">{selectEcoles}</div>
                  <div className="min-w-0 max-w-[190px] flex-1">{selectPeriode}</div>
                  <div className="min-w-0 max-w-[210px] flex-1">{selectMode}</div>
                </div>
              </div>
              <div className="hidden lg:block"><Segmented label={t('Statut')} value={filtre} onChange={(v) => (setFiltre(v), setNbVisibles(10))} options={statutOptions} /></div>
              {nbFiltres > 0 && (
                <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-encre-doux lg:hidden">
                  {[filtre !== 'tous' && STATUTS[filtre as StatutPaiement].label, ecoleF !== 'toutes' && ecole(+ecoleF)?.nom, PERIODES[periode], modeF !== 'tous' && MODES[modeF].court].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>

            {!visibles.length ? (
              <EmptyState icon={Wallet} title={t('Aucun paiement')} text="Aucune transaction ne correspond à la recherche ou aux filtres." />
            ) : (
              <>
                <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 md:hidden">
                  {visibles.slice(0, nbVisibles).map((p) => (
                    <li key={p.numero}>
                      <button onClick={() => setOuvert(p.numero)} className={clsx('flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left hover:bg-papier/60 sm:px-5', p.statut === 'a_verifier' && 'bg-orange-50/40')} aria-label={t('Paiement {numero} de {nom}', { numero: p.numero, nom: String(ecole(p.ecoleId)?.nom) })}>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3">
                            <p className="min-w-0 font-semibold leading-snug">{ecole(p.ecoleId)?.nom}</p>
                            <b className="shrink-0 chiffres">{fr(p.montant)}</b>
                          </div>
                          <p className="mt-0.5 text-[13px] text-encre-doux">{t(TYPES[p.type])} · {libDuree(p.dureeMois)}</p>
                          <div className="mt-2 flex items-center justify-between gap-3 text-[12.5px] text-encre-doux">
                            <Methode mode={p.mode}>{jjCourt(p.datePaiement)} · {hh(p.datePaiement)}</Methode>
                            <Pill tone={STATUTS[p.statut].ton}>{t(STATUTS[p.statut].label)}</Pill>
                          </div>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-encre-pale" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="hidden md:block">
                  <Table caption="Transactions" head={['Date', 'Référence', 'Établissement', 'Motif', 'Méthode', { label: 'Montant (FCFA)', align: 'right' }, 'Statut', { label: 'Actions', sr: true }]} minWidth={1020}>
                    {visibles.slice(0, nbVisibles).map((p) => (
                      <tr key={p.numero} className={clsx('cursor-pointer hover:bg-papier/60', p.statut === 'a_verifier' && 'bg-orange-50/30')} onClick={() => setOuvert(p.numero)}>
                        <Td className="whitespace-nowrap chiffres">{jjCourt(p.datePaiement)}<span className="block text-xs text-encre-pale">{hh(p.datePaiement)}</span></Td>
                        <Td className="whitespace-nowrap"><p className="font-semibold chiffres">{t(p.numero)}</p><p className="max-w-[170px] truncate text-xs text-encre-pale">{t(p.referenceExterne)}</p></Td>
                        <Td className="min-w-[210px]"><p className="font-semibold leading-snug">{ecole(p.ecoleId)?.nom}</p><p className="text-xs text-encre-pale">{ecole(p.ecoleId)?.identifiant} · {ecole(p.ecoleId)?.ville}</p></Td>
                        <Td className="whitespace-nowrap text-[13.5px]">{t(TYPES[p.type])}<span className="block text-xs text-encre-pale">{t(p.formule)} · {libDuree(p.dureeMois)}</span></Td>
                        <Td><Methode mode={p.mode} /></Td>
                        <Td className="whitespace-nowrap text-right font-bold chiffres">{fr(p.montant)}</Td>
                        <Td className="whitespace-nowrap"><Pill tone={STATUTS[p.statut].ton}>{t(STATUTS[p.statut].label)}</Pill>{(p.raisonEchec || p.raisonVerification) && <span className="mt-0.5 block text-xs text-encre-pale">{p.raisonEchec ?? t(RAISONS[p.raisonVerification!])}</span>}</Td>
                        <Td className="text-right">{lienAction(p)}</Td>
                      </tr>
                    ))}
                  </Table>
                </div>
                <div className="flex flex-col gap-2 border-t border-papier-ligne/70 px-4 py-3 text-[13px] text-encre-doux sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <span>{Math.min(nbVisibles, visibles.length)} {t('sur')} {visibles.length} {t('· confirmés :')} <b className="text-encre chiffres">{fr(somme(visibles.filter((p) => p.statut === 'confirme')))} {t('FCFA')}</b></span>
                  {visibles.length > nbVisibles && <Button size="sm" variant="secondary" onClick={() => setNbVisibles((x) => x + 10)}>{t('Voir 10 de plus')}</Button>}
                </div>
              </>
            )}
          </Panel>
          <p className="mt-3 flex items-start gap-1.5 text-[12.5px] text-encre-doux"><Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />{t('Un paiement confirmé ou rejeté ne se modifie plus, et une même référence ne peut être confirmée qu’une seule fois. Démonstration : les paiements MTN et Orange sont simulés.')}</p>
        </>
      ) : (
        <Revenus paiements={paiements} ecoles={ecoles} periode={periodeRev} onPeriode={setPeriodeRev} />
      )}

      {filtresOuverts && (
        <Feuille
          titre={t('Filtres')}
          onClose={() => setFiltresOuverts(false)}
          pied={
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => { setFiltre('tous'); setEcoleF('toutes'); setModeF('tous'); setPeriode('30j'); }}>{t('Effacer')}</Button>
              <Button className="flex-[2]" onClick={() => setFiltresOuverts(false)}>{t('Voir')} {visibles.length} {t('transaction')}{visibles.length > 1 ? 's' : ''}</Button>
            </div>
          }
        >
          <div className="space-y-4 px-4 pb-4 pt-2">
            <fieldset>
              <legend className="field-label">{t('Statut')}</legend>
              <div className="flex flex-wrap gap-2">
                {statutOptions.map((o) => (
                  <button key={o.value} type="button" onClick={() => setFiltre(o.value)} aria-pressed={filtre === o.value} className={clsx('inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold', filtre === o.value ? 'bg-brand-700 text-white' : 'bg-papier-2 text-encre-doux hover:text-encre')}>
                    {filtre === o.value && <Check className="size-3.5" aria-hidden />}{t(o.label)}<span className="text-[11.5px] opacity-80 chiffres">{o.count}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            {selectEcoles}
            {selectPeriode}
            {selectMode}
          </div>
        </Feuille>
      )}

      {fiche && (
        <Fiche
          p={fiche}
          e={ecole(fiche.ecoleId)}
          abo={abos[fiche.ecoleId]}
          doublon={fiche.statut !== 'confirme' && paiements.some((x) => x.numero !== fiche.numero && x.statut === 'confirme' && x.mode === fiche.mode && x.referenceExterne.toUpperCase() === fiche.referenceExterne.toUpperCase())}
          onClose={() => setOuvert(null)}
          onConfirmer={() => setTraitement({ numero: fiche.numero, action: 'confirmer' })}
          onRejeter={() => setTraitement({ numero: fiche.numero, action: 'rejeter' })}
          onRelancer={() => relancer(fiche)}
          onRecu={() => renvoyerRecu(fiche)}
          onJoindre={(f) => joindre(fiche, f)}
        />
      )}
      {aTraiter && traitement && (
        <ModalTraitement
          p={aTraiter}
          e={ecole(aTraiter.ecoleId)}
          action={traitement.action}
          onClose={() => setTraitement(null)}
          onValider={(motif) => {
            if (traitement.action === 'confirmer') confirmer(aTraiter.numero, motif);
            else rejeter(aTraiter.numero, motif);
            setTraitement(null);
          }}
        />
      )}
      {saisie && <ModalPaiement ecoles={enAttente} abos={abos} paiements={paiements} onClose={() => setSaisie(false)} onValider={enregistrer} />}
    </>
  );
}

/* ------------------------------------------------------------------ Fiche d'un paiement */

function Fiche({ p, e, abo, doublon, onClose, onConfirmer, onRejeter, onRelancer, onRecu, onJoindre }: {
  p: Paiement; e?: Ecole; abo?: Abonnement; doublon: boolean; onClose: () => void; onConfirmer: () => void; onRejeter: () => void; onRelancer: () => void; onRecu: () => void; onJoindre: (f: File) => void;
}) {
  const champ = useRef<HTMLInputElement>(null);
  const ecart = p.montantAttendu - p.montant;
  const aTraiter = p.statut === 'a_verifier' || p.statut === 'en_attente';
  const lie = abo?.enAttente && abo.enAttente.debut.slice(0, 10) === p.periodeDebut.slice(0, 10);
  return (
    <Drawer onClose={onClose} label={t('Paiement {numero}', { numero: p.numero })}>
      <div className="flex items-start justify-between gap-3 border-b border-papier-ligne/70 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="font-display text-[21px] font-bold tracking-[-0.02em] chiffres">{t(p.numero)}</h2>
          <p className="mt-0.5 text-[13.5px] text-encre-doux">{e?.nom} · {jj(p.datePaiement)} {t('à')} {hh(p.datePaiement)}</p>
        </div>
        <button onClick={onClose} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[11px] text-encre-doux ring-1 ring-papier-ligne hover:bg-papier" aria-label={t('Fermer')} autoFocus><X className="size-5" /></button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-5 text-sm sm:px-6">
        <Pill tone={STATUTS[p.statut].ton}>{t(STATUTS[p.statut].label)}{p.raisonVerification && p.statut === 'a_verifier' ? ` · ${RAISONS[p.raisonVerification]}` : ''}</Pill>
        <p className="mt-2 font-display text-[30px] font-bold leading-none tracking-[-0.02em] chiffres">{fr(p.montant)} <span className="text-base font-semibold text-encre-doux">{t('FCFA')}</span></p>
        <dl className="mt-4 grid grid-cols-[minmax(0,130px)_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[13.5px]">
          {[
            ['Méthode', MODES[p.mode].label],
            ['Référence', p.referenceExterne],
            p.telephonePayeur ? ['Numéro du payeur', p.telephonePayeur] : null,
            ['Motif', `${TYPES[p.type]} · ${p.formule} · ${libDuree(p.dureeMois)}`],
            ['Période couverte', `${jj(p.periodeDebut)} → ${jj(p.periodeFin)}`],
            ['Origine', p.source === 'manuel' ? `Saisi par ${p.saisiPar ?? 'le Super Admin'}` : 'Reçu de l’opérateur'],
            p.traitePar ? [p.statut === 'rejete' ? 'Rejeté par' : 'Confirmé par', `${p.traitePar}, le ${jj(p.traiteLe!)}`] : p.statut === 'confirme' ? ['Confirmé', 'automatiquement (montant conforme)'] : null,
            p.motifTraitement ? ['Motif', p.motifTraitement] : null,
          ].filter((x): x is string[] => !!x).map(([k, v], i) => <div key={i} className="contents"><dt className="text-encre-doux">{t(k)}</dt><dd className="min-w-0 break-words font-semibold">{t(v)}</dd></div>)}
        </dl>

        {aTraiter && ecart !== 0 && (
          <p className="mt-4 rounded-xl bg-orange-50 px-4 py-3 text-[13.5px] leading-relaxed text-[#6E3E00] ring-1 ring-inset ring-orange/25">
            <b>{t('Écart de')} {fr(Math.abs(ecart))} {t('FCFA.')}</b> {t('Montant attendu :')} {fr(p.montantAttendu)} {t('FCFA (')}{t(p.formule)}, {libDuree(p.dureeMois)}{t('), reçu :')} {fr(p.montant)} {t('FCFA. Vous pouvez confirmer en notant le motif (geste commercial, par exemple), ou rejeter et demander')} {ecart > 0 ? t('le complément') : t('un nouveau paiement')}.
          </p>
        )}
        {p.statut === 'echoue' && <p className="mt-4 rounded-xl bg-papier px-4 py-3 text-[13.5px]"><b>{t('Paiement non abouti :')}</b> {p.raisonEchec}{t('. Rien n’a été encaissé ;')} {lie ? t('le renouvellement de l’école reste en attente de paiement.') : t('aucun abonnement n’a changé.')}</p>}
        {aTraiter && lie && <p className="mt-4 rounded-xl bg-brand-50 px-4 py-3 text-[13px] text-brand-900">{t('À la confirmation, l’abonnement de l’école devient actif jusqu’au')} <b>{jj(abo!.enAttente!.fin)}</b> {t('et un reçu est envoyé au responsable.')}</p>}
        {doublon && <p className="mt-4 rounded-xl bg-stylo-50 px-4 py-3 text-[13px] text-stylo-700"><b>{t('Doublon :')}</b> {t('cette référence a déjà été confirmée sur un autre paiement. Ce paiement ne peut qu’être rejeté.')}</p>}

        <h3 className="mb-2 mt-6 text-[15px] font-bold">{t('Justificatif')}</h3>
        {p.justificatif ? (
          <div className="flex items-center gap-3 rounded-xl p-2.5 ring-1 ring-papier-ligne">
            <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-stylo text-white"><FileText className="size-4" aria-hidden /></span>
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{t(p.justificatif.nom)}</span><span className="text-xs text-encre-doux">{p.justificatif.envoyePar ? t('envoyé par {envoyePar} · ', { envoyePar: p.justificatif.envoyePar }) : ''}{Math.max(1, Math.round(p.justificatif.taille / 1024))} {t('Ko')}</span></span>
          </div>
        ) : (
          <div className="rounded-xl border-[1.5px] border-dashed border-papier-ligne px-4 py-3 text-[13px] text-encre-doux">
            {t('Aucun justificatif.')}
            {aTraiter && (
              <>
                <input ref={champ} type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden" onChange={(ev) => (ev.target.files?.[0] && onJoindre(ev.target.files[0]), (ev.target.value = ''))} />
                <button type="button" onClick={() => champ.current?.click()} className="ml-1 cursor-pointer font-semibold text-brand-700 hover:underline"><Paperclip className="mr-1 inline size-3.5" aria-hidden />{t('Ajouter le justificatif')}</button>
              </>
            )}
          </div>
        )}

        <h3 className="mb-2 mt-6 text-[15px] font-bold">{t('Historique')}</h3>
        <ol className="space-y-2.5">
          {p.evenements.map((h, i) => (
            <li key={i} className="border-l-2 border-brand-200 pl-3">
              <p className="text-xs text-encre-doux chiffres">{jj(h.quand)} · {hh(h.quand)}{h.par ? ` · ${h.par}` : ''}</p>
              <p><b className="font-semibold">{t(h.evenement)}</b> · {t(h.detail)}</p>
            </li>
          ))}
        </ol>
        <p className="mt-5 flex items-start gap-1.5 text-xs text-encre-pale"><Lock className="mt-0.5 size-3 shrink-0" aria-hidden />{t('Protégé contre le double traitement : une même référence ne peut être confirmée qu’une seule fois.')}</p>
      </div>
      {(aTraiter || p.statut === 'echoue' || p.statut === 'confirme') && (
        <div className="grid grid-cols-2 gap-2 border-t border-papier-ligne/70 bg-papier/60 px-5 py-4 sm:flex sm:justify-end sm:px-6">
          {aTraiter && (
            <>
              <Button variant="danger" icon={Ban} onClick={onRejeter} className="sm:order-1">{t('Rejeter')}</Button>
              <Button variant="success" icon={Check} onClick={onConfirmer} disabled={doublon} className="sm:order-2">{t('Confirmer')}</Button>
            </>
          )}
          {p.statut === 'echoue' && <Button icon={Send} onClick={onRelancer} className="col-span-2">{t('Relancer l’école')}</Button>}
          {p.statut === 'confirme' && <Button variant="secondary" icon={RotateCcw} onClick={onRecu} className="col-span-2">{t('Renvoyer le reçu')}</Button>}
        </div>
      )}
    </Drawer>
  );
}

/* ------------------------------------------------------------------ Confirmer ou rejeter (motif obligatoire) */

const MOTIFS = {
  confirmer: ['Montant vérifié sur le relevé', 'Écart accepté (geste commercial)', 'Justificatif reçu et vérifié', 'Espèces remises contre reçu', 'Autre (préciser)'],
  rejeter: ['Référence introuvable sur le relevé', 'Montant insuffisant, complément demandé', 'Justificatif illisible ou douteux', 'Doublon d’un autre paiement', 'Autre (préciser)'],
};

function ModalTraitement({ p, e, action, onClose, onValider }: { p: Paiement; e?: Ecole; action: 'confirmer' | 'rejeter'; onClose: () => void; onValider: (motif: string) => void }) {
  const [motif, setMotif] = useState('');
  const [precision, setPrecision] = useState('');
  const [essai, setEssai] = useState(false);
  const autre = motif === 'Autre (préciser)';
  const erreurMotif = !motif ? 'Choisissez un motif.' : autre && precision.trim().length < 5 ? 'Précisez le motif (5 caractères au moins).' : null;
  const ecart = p.montantAttendu - p.montant;
  const valider = () => {
    setEssai(true);
    if (erreurMotif) return;
    onValider(autre ? precision.trim() : precision.trim() ? `${motif} · ${precision.trim()}` : motif);
  };
  return (
    <Modal
      title={action === 'confirmer' ? t('Confirmer le paiement') : t('Rejeter le paiement')}
      lead={`${p.numero} · ${e?.nom} · ${fr(p.montant)} FCFA`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button variant={action === 'confirmer' ? 'success' : 'danger'} icon={action === 'confirmer' ? Check : Ban} onClick={valider}>{action === 'confirmer' ? t('Confirmer') : t('Rejeter')}</Button></>}
    >
      <div className="space-y-4">
        {action === 'confirmer' && ecart !== 0 && <p className="rounded-xl bg-orange-50 px-4 py-3 text-[13.5px] text-[#6E3E00]">{t('Écart de')} <b>{fr(Math.abs(ecart))} {t('FCFA')}</b> {t('avec le montant attendu (')}{fr(p.montantAttendu)} {t('FCFA). Il sera noté avec votre motif.')}</p>}
        {action === 'rejeter' && <p className="rounded-xl bg-papier px-4 py-3 text-[13.5px] text-encre-doux">{t('Rien n’est encaissé. Le renouvellement de l’école reste en attente de paiement, et l’école est prévenue du motif.')}</p>}
        <label className="block">
          <span className="field-label">{t('Motif')} <span className="text-stylo">*</span></span>
          <select value={motif} onChange={(ev) => setMotif(ev.target.value)} className="field-input" aria-invalid={essai && !motif}>
            <option value="">{t('Choisir un motif…')}</option>
            {MOTIFS[action].map((m) => <option key={m} value={m}>{t(m)}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="field-label">{t('Précisions')}{autre && <span className="text-stylo"> *</span>}</span>
          <textarea value={precision} onChange={(ev) => setPrecision(ev.target.value)} rows={2} className="field-input min-h-20 py-2.5" placeholder={t('Ex. : vérifié sur le relevé MTN du 02/12')} />
        </label>
        {essai && erreurMotif && <p className="text-[13px] font-semibold text-stylo" role="alert">{t(erreurMotif)}</p>}
        <p className="text-[12.5px] text-encre-doux">{t('Votre nom, la date, la référence et le motif sont notés au journal. Cette décision ne pourra plus être modifiée.')}</p>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ Paiement manuel */

interface NouveauPaiement { ecoleId: number; mode: ModePaiement; montant: number; reference: string; date: string; justificatif?: { nom: string; taille: number }; motif: string }

function ModalPaiement({ ecoles, abos, paiements, onClose, onValider }: { ecoles: Ecole[]; abos: Record<number, Abonnement>; paiements: Paiement[]; onClose: () => void; onValider: (d: NouveauPaiement) => void }) {
  const [ecoleId, setEcoleId] = useState<number | null>(ecoles[0]?.id ?? null);
  const attente = ecoleId ? abos[ecoleId]?.enAttente : undefined;
  const [mode, setMode] = useState<ModePaiement>('especes');
  const [montant, setMontant] = useState(String(attente?.montant ?? ''));
  const [reference, setReference] = useState('');
  const aujourdHui = maintenant().toISOString().slice(0, 10);
  const [date, setDate] = useState(aujourdHui);
  const [justificatif, setJustificatif] = useState<{ nom: string; taille: number } | undefined>();
  const [motif, setMotif] = useState('');
  const [essai, setEssai] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const toast = useToast();
  useEffect(() => setMontant(String(attente?.montant ?? '')), [attente?.montant]);

  const m = Number(montant.replace(/\s/g, ''));
  const utilisee = referenceUtilisee(paiements, mode, reference);
  const erreurs = {
    montant: !m || m <= 0 ? 'Indiquez le montant reçu.' : null,
    reference: reference.trim().length < 3 ? 'Indiquez la référence (n° de reçu, de virement…).' : utilisee ? 'Cette référence est déjà enregistrée pour ce moyen de paiement.' : null,
    date: !date ? 'Indiquez la date.' : date > aujourdHui ? 'La date ne peut pas être dans le futur.' : null,
    motif: motif.trim().length < 5 ? 'Indiquez le motif de la validation.' : null,
  };
  const valider = () => {
    setEssai(true);
    if (!ecoleId || !attente || Object.values(erreurs).some(Boolean)) {
      const premier = Object.entries(erreurs).find(([, v]) => v)?.[0];
      if (premier) document.getElementById(`pm-${premier}`)?.focus();
      return;
    }
    onValider({ ecoleId, mode, montant: m, reference, date, justificatif, motif: motif.trim() });
  };
  const err = (k: keyof typeof erreurs) => essai && erreurs[k] ? <p className="mt-1 text-[12.5px] font-semibold text-stylo">{t(erreurs[k])}</p> : null;

  if (!ecoles.length) {
    return (
      <Modal title={t('Enregistrer un paiement')} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button>}>
        <p className="text-[14px] text-encre-doux">{t('Aucune école n’a de renouvellement en attente de paiement. Créez d’abord le renouvellement dans')} <Link to="/plateforme/abonnements" className="font-semibold text-brand-700 underline">{t('Abonnements')}</Link>{t(', puis revenez enregistrer le paiement.')}</p>
      </Modal>
    );
  }
  return (
    <Modal
      title={t('Enregistrer un paiement')}
      lead="Espèces, virement ou dépôt reçu hors application."
      onClose={onClose}
      width="max-w-2xl"
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={Check} onClick={valider}>{t('Enregistrer et confirmer')}</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="field-label">{t('Établissement')}</span>
          <select value={ecoleId ?? ''} onChange={(ev) => setEcoleId(+ev.target.value)} className="field-input">
            {ecoles.map((e) => <option key={e.id} value={e.id}>{t(e.nom)} · {t(e.identifiant)}</option>)}
          </select>
        </label>
        {attente && (
          <div className="rounded-xl bg-brand-50 px-4 py-3 text-[13.5px] text-brand-900 ring-1 ring-brand-200 sm:col-span-2">
            <p className="font-semibold">{abos[ecoleId!].duree === 'essai' ? t('Conversion de l’essai') : t('Renouvellement')} {t('en attente ·')} {t(attente.formule)} · {attente.duree} {t('mois')}{attente.offerts ? t(' dont {offerts} offerts', { offerts: attente.offerts }) : ''}</p>
            <p className="mt-0.5">{fr(attente.montant)} {t('FCFA · du')} {jj(attente.debut)} {t('au')} {jj(attente.fin)}</p>
          </div>
        )}
        <label className="block">
          <span className="field-label">{t('Méthode')}</span>
          <select value={mode} onChange={(ev) => setMode(ev.target.value as ModePaiement)} className="field-input">
            {(['especes', 'virement', 'mtn_momo', 'orange_money', 'autre'] as ModePaiement[]).map((x) => <option key={x} value={x}>{t(MODES[x].label)}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="field-label">{t('Montant reçu (FCFA)')}</span>
          <input id="pm-montant" inputMode="numeric" value={montant} onChange={(ev) => setMontant(ev.target.value.replace(/[^\d\s]/g, ''))} className="field-input chiffres" aria-invalid={essai && !!erreurs.montant} />
          {err('montant')}
          {attente && m > 0 && m !== attente.montant && <p className="mt-1 text-[12.5px] font-semibold text-orange">{t('Écart de')} {fr(Math.abs(attente.montant - m))} {t('FCFA avec le montant attendu.')}</p>}
        </label>
        <label className="block">
          <span className="field-label">{t('Référence (n° de reçu, de virement…)')}</span>
          <input id="pm-reference" value={reference} onChange={(ev) => setReference(ev.target.value)} className="field-input" placeholder={t('Ex. : REÇU-0093')} aria-invalid={essai && !!erreurs.reference} />
          {err('reference') ?? (reference.trim().length >= 3 && !utilisee && <p className="mt-1 text-[12.5px] font-semibold text-valide-700">{t('✓ Référence jamais utilisée')}</p>)}
        </label>
        <label className="block">
          <span className="field-label">{t('Date du paiement')}</span>
          <input id="pm-date" type="date" value={date} max={aujourdHui} onChange={(ev) => setDate(ev.target.value)} className="field-input" aria-invalid={essai && !!erreurs.date} />
          {err('date')}
        </label>
        <div className="sm:col-span-2">
          <p className="field-label">{t('Justificatif')} <span className="font-normal text-encre-doux">{t('(conseillé · PDF ou image, 5 Mo max)')}</span></p>
          <input ref={champ} type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden" onChange={(ev) => {
            const f = ev.target.files?.[0];
            ev.target.value = '';
            if (!f) return;
            if (f.size > 5 * 1024 * 1024) return toast(t('Le justificatif dépasse 5 Mo.'));
            if (!/\.(pdf|png|jpe?g)$/i.test(f.name)) return toast(t('Format accepté : PDF, PNG ou JPG.'));
            setJustificatif({ nom: f.name, taille: f.size });
          }} />
          {justificatif ? (
            <div className="flex items-center gap-3 rounded-xl p-2.5 ring-1 ring-papier-ligne">
              <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-stylo text-white"><FileText className="size-4" aria-hidden /></span>
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{t(justificatif.nom)}</span>
              <button type="button" onClick={() => setJustificatif(undefined)} className="grid size-9 cursor-pointer place-items-center rounded-lg text-encre-doux hover:bg-papier" aria-label={t('Retirer le justificatif')}><X className="size-4" /></button>
            </div>
          ) : (
            <button type="button" onClick={() => champ.current?.click()} className="w-full cursor-pointer rounded-xl border-[1.5px] border-dashed border-papier-ligne px-4 py-3 text-[13.5px] text-encre-doux hover:border-brand-300 hover:bg-brand-50/40">
              <Paperclip className="mr-1.5 inline size-4" aria-hidden />{t('Joindre le reçu ou l’ordre de virement')}
            </button>
          )}
        </div>
        <label className="block sm:col-span-2">
          <span className="field-label">{t('Motif de la validation')}</span>
          <input id="pm-motif" value={motif} onChange={(ev) => setMotif(ev.target.value)} className="field-input" placeholder={t('Ex. : remis en main propre à la direction le 30/11')} aria-invalid={essai && !!erreurs.motif} />
          {err('motif')}
        </label>
      </div>
      {attente && (
        <p className="mt-4 rounded-xl bg-papier px-4 py-3 text-[13px] leading-relaxed text-encre-doux">
          <b className="text-encre">{t('À la validation :')}</b> {t('le paiement est confirmé, l’abonnement de l’école devient actif jusqu’au')} <b className="text-encre">{jj(attente.fin)}</b> {t('et un reçu est envoyé au responsable. Votre nom, la date, la référence et le motif sont notés au journal.')}
        </p>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ Revenus */

function Revenus({ paiements, ecoles, periode, onPeriode }: { paiements: Paiement[]; ecoles: Ecole[]; periode: Periode; onPeriode: (p: Periode) => void }) {
  const n = maintenant();
  const limite = depuis(periode);
  const dans = (p: Paiement) => !limite || new Date(p.datePaiement) >= limite;
  const confirmes = paiements.filter((p) => p.statut === 'confirme' && dans(p));
  const total = confirmes.reduce((s, p) => s + p.montant, 0);
  const perdus = paiements.filter((p) => (p.statut === 'echoue' || p.statut === 'rejete') && dans(p) && !paiements.some((x) => x.statut === 'confirme' && x.ecoleId === p.ecoleId && x.periodeDebut.slice(0, 10) === p.periodeDebut.slice(0, 10)));

  // 12 derniers mois (ou moins selon la période)
  const nbMois = periode === 'mois' ? 1 : periode === '3m' || periode === '30j' ? 3 : 12;
  const mois = Array.from({ length: nbMois }, (_, i) => debutMois(n, i - nbMois + 1));
  const parMois = mois.map((m) => {
    const fin = debutMois(m, 1);
    const l = paiements.filter((p) => p.statut === 'confirme' && new Date(p.datePaiement) >= m && new Date(p.datePaiement) < fin);
    const parFormule = Object.fromEntries(FORMULES.map((f) => [f, l.filter((p) => p.formule === f).reduce((s, p) => s + p.montant, 0)])) as Record<string, number>;
    return { m, total: l.reduce((s, p) => s + p.montant, 0), parFormule, nb: l.length };
  });
  const max = Math.max(1, ...parMois.map((x) => x.total));
  const meilleur = parMois.reduce((a, b) => (b.total > a.total ? b : a), parMois[0]);
  const parFormule = FORMULES.map((f) => ({ f, v: confirmes.filter((p) => p.formule === f).reduce((s, p) => s + p.montant, 0) }));
  const parMode = (Object.keys(MODES) as ModePaiement[]).map((m) => ({ m, v: confirmes.filter((p) => p.mode === m).reduce((s, p) => s + p.montant, 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const parEcole = ecoles
    .map((e) => {
      const l = confirmes.filter((p) => p.ecoleId === e.id);
      const dernier = paiements.filter((p) => p.ecoleId === e.id).sort((a, b) => b.datePaiement.localeCompare(a.datePaiement))[0];
      return { e, nb: l.length, v: l.reduce((s, p) => s + p.montant, 0), dernier };
    })
    .sort((a, b) => b.v - a.v);
  const libMois = (d: Date) => d.toLocaleDateString(localeDates(), { month: 'short' });

  return (
    <>
      <div className="mb-4 max-w-full">
        <Segmented label={t('Période des revenus')} value={periode} onChange={onPeriode} options={[{ value: 'mois', label: 'Ce mois' }, { value: '3m', label: '3 mois' }, { value: '12m', label: '12 mois' }, { value: 'tout', label: 'Tout' }]} />
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
        <Panel className="p-4 sm:p-5"><Figure label={t('Encaissé')} value={fr(total)} unit="FCFA" detail={`${confirmes.length} paiement${confirmes.length > 1 ? 's' : ''} confirmé${confirmes.length > 1 ? 's' : ''}`} /></Panel>
        <Panel className="p-4 sm:p-5"><Figure label={t('Meilleur mois')} value={fr(meilleur.total)} unit="FCFA" detail={meilleur.m.toLocaleDateString(localeDates(), { month: 'long', year: 'numeric' })} /></Panel>
        <Panel className="p-4 sm:p-5"><Figure label={t('Paiement moyen')} value={fr(confirmes.length ? Math.round(total / confirmes.length) : 0)} unit="FCFA" detail="par paiement confirmé" /></Panel>
        <Panel className="p-4 sm:p-5"><Figure label={t('Paiements perdus')} value={fr(perdus.reduce((s, p) => s + p.montant, 0))} unit="FCFA" tone={perdus.length ? 'stylo' : 'valide'} detail={`${perdus.filter((p) => p.statut === 'echoue').length} échoué${perdus.filter((p) => p.statut === 'echoue').length > 1 ? 's' : ''}, ${perdus.filter((p) => p.statut === 'rejete').length} rejeté${perdus.filter((p) => p.statut === 'rejete').length > 1 ? 's' : ''} sans paiement ensuite`} /></Panel>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel className="min-w-0 p-4 sm:p-6">
          <h2 className="text-[16px] font-bold">{t('Encaissé par mois et par formule')}</h2>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-encre-doux">{FORMULES.map((f) => <span key={f} className="inline-flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-[3px]" style={{ background: TEINTES_FORMULE[f] }} aria-hidden />{t(f)}</span>)}</p>
          <div className="mt-4 overflow-x-auto">
            <div className={clsx('flex h-[220px] items-end gap-1.5 border-b border-papier-ligne sm:gap-3', nbMois <= 3 && 'max-w-md')} role="img" aria-label={t('Encaissé par mois : {v1}', { v1: parMois.map((x) => `${libMois(x.m)} ${fr(x.total)} FCFA`).join(', ') })} style={{ minWidth: nbMois * 24 }}>
              {parMois.map((x) => (
                <div key={x.m.toISOString()} className="group relative flex h-full min-w-0 flex-1 flex-col-reverse gap-[2px]" title={t('{v1} : {v2} FCFA · {nb} paiement{v4}', { v1: x.m.toLocaleDateString(localeDates(), { month: 'long', year: 'numeric' }), v2: fr(x.total), nb: x.nb, v4: x.nb > 1 ? 's' : '' })}>
                  {FORMULES.map((f) => x.parFormule[f] > 0 && <i key={f} className="block rounded-[4px]" style={{ height: `${(x.parFormule[f] / max) * 100}%`, minHeight: 3, background: TEINTES_FORMULE[f] }} />)}
                  <span className="pointer-events-none absolute bottom-full left-1/2 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-encre px-2 py-1 text-[11px] font-semibold text-white group-hover:block">{fr(x.total)}</span>
                </div>
              ))}
            </div>
            <div className={clsx('flex gap-1.5 pt-1.5 sm:gap-3', nbMois <= 3 && 'max-w-md')} style={{ minWidth: nbMois * 24 }}>
              {parMois.map((x, i) => <span key={i} className="min-w-0 flex-1 truncate text-center text-[11px] text-encre-pale">{libMois(x.m)}</span>)}
            </div>
          </div>
          <p className="mt-2 text-xs text-encre-pale">{t('Le mois en cours est compté jusqu’au')} {jj(n.toISOString())}{t('. Survolez une barre pour voir le montant.')}</p>
        </Panel>
        <Panel className="min-w-0 p-4 sm:p-6">
          <h2 className="text-[16px] font-bold">{t('Par formule')}</h2>
          <ul className="mt-2">
            {parFormule.map(({ f, v }) => (
              <li key={f} className="border-t border-papier-ligne/70 py-2.5 first:border-0">
                <p className="flex justify-between gap-3 text-[13.5px]"><span>{t(f)}{f === 'Premium' && <span className="text-encre-pale"> {t('(devis)')}</span>}</span><b className="chiffres">{fr(v)}</b></p>
                <div className="mt-1.5 h-[7px] overflow-hidden rounded-full bg-papier-2"><i className="block h-full rounded-full" style={{ width: `${total ? (v / total) * 100 : 0}%`, background: TEINTES_FORMULE[f] }} /></div>
              </li>
            ))}
          </ul>
          <h2 className="mt-5 text-[16px] font-bold">{t('Par méthode')}</h2>
          <ul className="mt-2">
            {parMode.map(({ m, v }) => <li key={m} className="flex items-center justify-between gap-3 border-t border-papier-ligne/70 py-2.5 text-[13.5px] first:border-0"><Methode mode={m} /><b className="chiffres">{Math.round((v / total) * 100)} %</b></li>)}
            {!parMode.length && <li className="py-2 text-[13.5px] text-encre-doux">{t('Aucun paiement confirmé sur la période.')}</li>}
          </ul>
        </Panel>
      </div>

      <Panel className="mt-4 overflow-hidden">
        <div className="px-4 pt-4 sm:px-6"><h2 className="text-[16px] font-bold">{t('Par établissement')}</h2></div>
        <ul className="mt-2 divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 md:hidden">
          {parEcole.map(({ e, nb, v, dernier }) => (
            <li key={e.id} className="px-4 py-3">
              <div className="flex justify-between gap-3"><p className="min-w-0 font-semibold">{t(e.nom)}</p><b className="shrink-0 chiffres">{fr(v)}</b></div>
              <p className="mt-0.5 text-[12.5px] text-encre-doux">{t(e.formule)} · {nb} {t('paiement')}{nb > 1 ? 's' : ''} {t('· échéance')} {jj(e.echeance)}{dernier ? t(' · dernier : {v1} ({v2})', { v1: jjCourt(dernier.datePaiement), v2: STATUTS[dernier.statut].label.toLowerCase() }) : ''}</p>
            </li>
          ))}
        </ul>
        <div className="mt-2 hidden md:block">
          <Table caption="Revenus par établissement" head={['Établissement', 'Formule', { label: 'Paiements', align: 'right' }, { label: 'Encaissé (FCFA)', align: 'right' }, 'Dernier paiement', 'Échéance']} minWidth={760}>
            {parEcole.map(({ e, nb, v, dernier }) => (
              <tr key={e.id}>
                <Td><p className="font-semibold">{t(e.nom)}</p><p className="text-xs text-encre-pale">{t(e.identifiant)}</p></Td>
                <Td>{t(e.formule)}</Td>
                <Td className="text-right chiffres">{nb}</Td>
                <Td className="text-right font-bold chiffres">{fr(v)}</Td>
                <Td className="whitespace-nowrap">{dernier ? <>{jj(dernier.datePaiement)} <Pill tone={STATUTS[dernier.statut].ton} dot={false}>{t(STATUTS[dernier.statut].label)}</Pill></> : <span className="text-encre-pale">—</span>}</Td>
                <Td className="whitespace-nowrap chiffres">{jj(e.echeance)}</Td>
              </tr>
            ))}
          </Table>
        </div>
      </Panel>
    </>
  );
}
