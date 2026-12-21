import clsx from 'clsx';
import { AlertTriangle, ChevronRight, Download, FileText } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, PageHeader, Panel, Segmented, Select, useToast } from '../../components/kit';
import { listeEtablissements } from './Etablissements';
import { t } from '@/lib/langue';

/*
 * Interface n° 9 du Super Administrateur : Statistiques et rapports globaux (cahier, section 3).
 * Filtres par période, région et formule ; export CSV ; rapports PDF générés par le serveur (DomPDF).
 * Démonstration : chiffres fictifs. En production, ils sont calculés par le serveur à partir des tables réelles.
 */

type Periode = 'jour' | 'semaine' | 'mois' | 'trimestre' | 'annee';
const PERIODES: { value: Periode; label: string }[] = [
  { value: 'jour', label: 'Jour' },
  { value: 'semaine', label: 'Semaine' },
  { value: 'mois', label: 'Mois' },
  { value: 'trimestre', label: 'Trimestre' },
  { value: 'annee', label: 'Année' },
];
// Revenus de la période choisie (FCFA) et libellés, démonstration
const REVENUS: Record<Periode, { titre: string; valeur: number; evol: string }> = {
  jour: { titre: 'Revenus du jour', valeur: 25000, evol: '1 paiement reçu' },
  semaine: { titre: 'Revenus de la semaine', valeur: 75000, evol: '3 paiements reçus' },
  mois: { titre: 'Revenus du mois', valeur: 200000, evol: 'Stable par rapport à octobre' },
  trimestre: { titre: 'Revenus du trimestre', valeur: 575000, evol: '+64 % par rapport au trimestre précédent' },
  annee: { titre: 'Revenus de l’année', valeur: 1075000, evol: 'Depuis décembre 2025' },
};
const PERIODE_LIBELLE: Record<Periode, string> = { jour: 'Lundi 1er décembre 2026', semaine: 'Semaine du 1er décembre', mois: 'Novembre 2026', trimestre: 'Sept. à nov. 2026', annee: 'Déc. 2025 à nov. 2026' };

const evolution = ['Déc.', 'Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.'].map((mois, i) => ({
  mois,
  revenus: [0, 25, 50, 50, 50, 50, 75, 75, 125, 175, 200, 200][i] * 1000,
  ecoles: [0, 1, 2, 2, 2, 2, 3, 3, 4, 5, 5, 5][i],
}));
const inscriptions = [
  { mois: 'Juin', recues: 2, acceptees: 1 },
  { mois: 'Juil.', recues: 1, acceptees: 1 },
  { mois: 'Août', recues: 3, acceptees: 2 },
  { mois: 'Sept.', recues: 4, acceptees: 2 },
  { mois: 'Oct.', recues: 2, acceptees: 1 },
  { mois: 'Nov.', recues: 5, acceptees: 2 },
];
const usage = [
  { label: 'Notes saisies (séquence 2)', valeur: 58 },
  { label: 'Frais payés par Mobile Money', valeur: 49 },
  { label: 'Appels faits par les enseignants', valeur: 81 },
  { label: 'Parents connectés ce mois', valeur: 37, faible: true },
];
// Indicateurs par école absents de la fiche (démonstration)
const notesSaisies: Record<number, number> = { 1: 64, 2: 71, 3: 52, 4: 40 };
const coutIA: Record<number, number> = { 1: 1240, 2: 8450 };
const RAPPORTS = [
  { titre: 'Rapport mensuel d’activité', detail: 'Écoles, utilisateurs, usage' },
  { titre: 'Rapport des abonnements', detail: 'Actifs, à échéance, expirés, renouvellements' },
  { titre: 'Rapport des paiements et revenus', detail: 'Par école, par formule, par mode de paiement' },
  { titre: 'Rapport d’utilisation de l’IA', detail: 'Demandes, annulations et coûts par école' },
];

export const fr = (n: number) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const tooltipStyle = { borderRadius: 12, border: 'none', boxShadow: '0 12px 32px -12px rgba(14,21,51,.3)', fontSize: 13 };

export function telechargerCsv(nom: string, lignes: (string | number)[][]) {
  const csv = '\ufeff' + lignes.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = nom;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function Statistiques() {
  const toast = useToast();
  const nav = useNavigate();
  const [periode, setPeriode] = useState<Periode>('mois');
  const [region, setRegion] = useState('Toutes les régions');
  const [formule, setFormule] = useState('Toutes les formules');
  const toutes = useMemo(() => listeEtablissements(), []);
  const regions = useMemo(() => ['Toutes les régions', ...Array.from(new Set(toutes.map((e) => e.region))).sort()], [toutes]);
  const ecoles = toutes
    .filter((e) => region === 'Toutes les régions' || e.region === region)
    .filter((e) => formule === 'Toutes les formules' || e.formule === formule)
    .sort((a, b) => b.eleves - a.eleves);

  const eleves = ecoles.reduce((s, e) => s + e.eleves, 0);
  const comptes = ecoles.reduce((s, e) => s + e.utilisateurs, 0);
  // Démonstration : parents ≈ 0,87 par élève ; enseignants ≈ 6,8 % ; secrétaires et admins pris dans les comptes
  const parents = Math.round(eleves * 0.874);
  const admins = ecoles.length;
  const secretaires = Math.max(0, Math.round(comptes * 0.15));
  const enseignants = Math.max(0, comptes - admins - secretaires);
  const personnes = eleves + parents + enseignants + secretaires + admins;
  const actifs = ecoles.filter((e) => e.statut === 'actif' || e.statut === 'essai').length;
  const expires = ecoles.filter((e) => e.statut === 'expire').length;
  const echeance = ecoles.filter((e) => (e.statut === 'actif' || e.statut === 'essai') && (new Date(e.echeance).getTime() - Date.now()) / 86400000 <= 30).length;
  const parFormule = ['Établissement', 'Premium', 'Essentiel'].map((f) => ({ label: f, valeur: ecoles.filter((e) => e.formule === f).length }));
  const parRegion = Array.from(new Set(ecoles.map((e) => e.region))).map((r) => ({ label: r, valeur: ecoles.filter((e) => e.region === r).reduce((s, e) => s + e.eleves, 0) })).sort((a, b) => b.valeur - a.valeur);
  const filtre = region !== 'Toutes les régions' || formule !== 'Toutes les formules';
  const rev = REVENUS[periode];

  const exporterCsv = () => {
    telechargerCsv(`franck-school-statistiques-${periode}.csv`, [
      ['Établissement', 'Identifiant', 'Région', 'Formule', 'Statut', 'Élèves', 'Recouvrement (%)', 'Notes saisies (%)', 'Connexions 7 j', 'Coût IA du mois (FCFA)'],
      ...ecoles.map((e) => [e.nom, e.identifiant, e.region, e.formule, e.statut, e.eleves, e.recouvrement, notesSaisies[e.id] ?? '', e.connexions7j, coutIA[e.id] ?? 0]),
    ]);
    toast(t('Fichier CSV préparé.'));
  };
  const pdf = (titre: string) => toast(t('Démonstration : « {titre} » en PDF sera généré par le serveur.', { titre }));

  return (
    <>
      <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-feutre-50 px-4 py-2.5 text-[13.5px] font-semibold text-feutre-700">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t('Démonstration — données fictives. Les chiffres réels viendront du serveur.')}
      </div>
      <PageHeader
        title={t('Statistiques et rapports')}
        lead="Toute l’activité de la plateforme, filtrée par période. Exportable en PDF ou CSV."
        actions={
          <>
            <Button variant="secondary" icon={Download} onClick={exporterCsv}>{t('Exporter CSV')}</Button>
            <Button icon={FileText} onClick={() => pdf('Statistiques de la plateforme')}>{t('Exporter PDF')}</Button>
          </>
        }
      />

      {/* Filtres */}
      <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-center">
        <Segmented label={t('Période')} value={periode} onChange={setPeriode} options={PERIODES} />
        <div className="grid gap-3 sm:grid-cols-2 xl:flex">
          <Select label={t('Région')} hideLabel value={region} onChange={setRegion} options={regions} className="xl:w-52" />
          <Select label={t('Formule')} hideLabel value={formule} onChange={setFormule} options={['Toutes les formules', 'Essentiel', 'Établissement', 'Premium']} className="xl:w-52" />
        </div>
        <p className="text-[13px] font-medium text-encre-doux xl:ml-auto">{t(PERIODE_LIBELLE[periode])}</p>
      </div>

      {/* Chiffres clés */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label={t(rev.titre)} valeur={fr(rev.valeur)} unite="FCFA" detail={<span className="text-encre-doux">{t(rev.evol)}</span>} className="col-span-2 md:col-span-1" />
        <Kpi label={t('Établissements actifs')} valeur={String(actifs)} unite={`sur ${ecoles.length}`} detail={<span className="text-valide-700">{expires ? t('{expires} expiré{v2}', { expires, v2: expires > 1 ? 's' : '' }) : t('Aucun expiré')}</span>} />
        <Kpi label={t('Personnes gérées')} valeur={fr(personnes)} detail={<span className="text-encre-doux">{fr(eleves)} {t('élèves')}</span>} />
        <Kpi label={t('Renouvellements')} valeur={ecoles.length ? String(Math.round((actifs / ecoles.length) * 100)) : '0'} unite="%" detail={<span className="text-encre-doux">{actifs} {t('sur')} {ecoles.length} {t('écoles')}</span>} />
        <Kpi label={t('Paiements en attente')} valeur="2" detail={<span className="font-semibold text-orange">{t('75 000 FCFA à vérifier')}</span>} />
      </div>

      {/* Évolutions */}
      <div className="mt-4 grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <Panel className="min-w-0 p-5 sm:p-6">
          <Titre tv="Revenus et écoles abonnées (12 mois)" s="Barres : revenus en FCFA · ligne : nombre d’écoles abonnées" />
          <div className="mt-4 h-64 sm:h-72" role="img" aria-label={t('Revenus de décembre à novembre : {v1}', { v1: evolution.map((m) => `${m.mois} ${fr(m.revenus)} FCFA`).join(', ') })}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={evolution} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#E4E9F3" strokeDasharray="3 4" />
                <XAxis dataKey="mois" tickLine={false} axisLine={false} tick={{ fill: '#4A5578', fontSize: 11 }} interval="preserveStartEnd" minTickGap={8} />
                <YAxis yAxisId="r" tickLine={false} axisLine={false} tick={{ fill: '#8790AD', fontSize: 11 }} width={44} tickFormatter={(v) => `${v / 1000}k`} />
                <YAxis yAxisId="e" orientation="right" tickLine={false} axisLine={false} tick={{ fill: '#C2610C', fontSize: 11 }} width={22} allowDecimals={false} domain={[0, 6]} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => (n === 'Revenus' ? `${fr(Number(v))} FCFA` : v)} cursor={{ fill: 'rgb(var(--brand-50))' }} />
                <Legend iconType="circle" iconSize={9} wrapperStyle={{ fontSize: 12.5 }} formatter={(v) => <span style={{ color: '#4A5578' }}>{v}</span>} />
                <Bar yAxisId="r" dataKey="revenus" name="Revenus" fill="#8C9BE0" radius={[4, 4, 0, 0]} maxBarSize={36} />
                <Line yAxisId="e" dataKey="ecoles" name="Écoles abonnées" stroke="#C2610C" strokeWidth={2.5} dot={{ r: 3.5, fill: '#fff', strokeWidth: 2 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel className="min-w-0 p-5 sm:p-6">
          <Titre tv="Nouvelles écoles" s="Demandes reçues et acceptées, 6 derniers mois" />
          <div className="mt-4 h-56" role="img" aria-label={inscriptions.map((m) => `${m.mois} : ${m.recues} reçues, ${m.acceptees} acceptées`).join(', ')}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={inscriptions} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#E4E9F3" strokeDasharray="3 4" />
                <XAxis dataKey="mois" tickLine={false} axisLine={false} tick={{ fill: '#4A5578', fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: '#8790AD', fontSize: 11 }} allowDecimals={false} width={36} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgb(var(--brand-50))' }} />
                <Legend iconType="circle" iconSize={9} wrapperStyle={{ fontSize: 12.5 }} formatter={(v) => <span style={{ color: '#4A5578' }}>{v}</span>} />
                <Bar dataKey="recues" name="Reçues" fill="#D5DBF5" radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar dataKey="acceptees" name="Acceptées" fill="rgb(var(--brand-700))" radius={[4, 4, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 text-[13px] text-encre-doux">{t('Taux d’acceptation :')} <b className="text-encre">53 %</b> {t('· délai moyen de traitement :')} <b className="text-encre">{t('2,4 jours')}</b></p>
        </Panel>
      </div>

      {/* Répartitions */}
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Panel className="p-5 sm:p-6">
          <Titre tv="Personnes par rôle" s={filtre ? 'Selon les filtres choisis' : undefined} />
          <Barres lignes={[{ label: 'Élèves', valeur: eleves }, { label: 'Parents', valeur: parents }, { label: 'Enseignants', valeur: enseignants }, { label: 'Secrétaires', valeur: secretaires }, { label: 'Administrateurs', valeur: admins }]} />
        </Panel>
        <Panel className="p-5 sm:p-6">
          <Titre tv="Élèves par région" />
          {parRegion.length ? <Barres lignes={parRegion} /> : <Vide />}
        </Panel>
        <Panel className="p-5 sm:p-6 md:col-span-2 xl:col-span-1">
          <Titre tv="Écoles par formule" />
          <Barres lignes={parFormule} />
          <p className="mt-4 border-t border-papier-ligne/70 pt-3.5 text-[13px] text-encre-doux">
            {t('Abonnements :')} <b className="text-encre">{actifs} {t('actifs')}</b> · <b className="text-orange">{echeance} {t('à échéance sous 30 j')}</b> · <b className="text-stylo-700">{expires} {t('expiré')}{expires > 1 ? 's' : ''}</b>
          </p>
        </Panel>
      </div>

      {/* Usage et rapports */}
      <div className="mt-4 grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <Panel className="p-5 sm:p-6">
          <Titre tv="Utilisation des fonctionnalités" s="Moyenne de toutes les écoles, ce mois-ci" />
          <Barres lignes={usage.map((u) => ({ label: u.label, valeur: u.valeur, max: 100, suffixe: ' %', ton: u.faible ? 'bg-orange' : undefined }))} />
        </Panel>
        <Panel className="p-5 sm:p-6">
          <Titre tv="Rapports prêts" s={`Pour la période : ${PERIODE_LIBELLE[periode]}`} />
          <ul className="mt-3 space-y-2.5">
            {RAPPORTS.map((r) => (
              <li key={r.titre} className="flex items-center justify-between gap-3 rounded-xl px-4 py-3 ring-1 ring-inset ring-papier-ligne">
                <div className="min-w-0"><p className="font-semibold">{t(r.titre)}</p><p className="text-[12.5px] text-encre-doux">{t(r.detail)}</p></div>
                <div className="flex shrink-0 gap-3 text-[13px] font-semibold text-brand-700">
                  <button className="cursor-pointer hover:underline" onClick={() => pdf(r.titre)} aria-label={t('{titre} en PDF', { titre: r.titre })}>{t('PDF')}</button>
                  <button className="cursor-pointer hover:underline" onClick={exporterCsv} aria-label={t('{titre} en CSV', { titre: r.titre })}>{t('CSV')}</button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {/* Comparaison */}
      <Panel className="mt-4 overflow-hidden">
        <div className="p-5 sm:px-6"><Titre tv="Comparaison des établissements" s="Classés par nombre d’élèves · touchez une école pour voir sa fiche" /></div>
        {!ecoles.length ? (
          <div className="border-t border-papier-ligne/70 p-6"><Vide /></div>
        ) : (
          <>
            <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 lg:hidden">
              {ecoles.map((e, i) => (
                <li key={e.id}>
                  <button onClick={() => nav(`/plateforme/etablissements?fiche=${e.id}`)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left hover:bg-papier/60">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"><b>{i + 1}. {t(e.nom)}</b><span className="text-xs text-encre-doux">{t(e.formule)}</span></p>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-encre-doux">
                        <span>{t('Élèves')}<b className="block text-sm text-encre chiffres">{fr(e.eleves)}</b></span>
                        <span>{t('Recouvrement')}<b className="block text-sm text-encre chiffres">{e.recouvrement} %</b></span>
                        <span>{t('Connexions 7 j')}<b className="block text-sm text-encre chiffres">{fr(e.connexions7j)}</b></span>
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-encre-pale" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <div className="relative hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <caption className="sr-only">{t('Comparaison des établissements')}</caption>
                <thead><tr className="border-y border-papier-ligne/80 bg-papier/60 text-xs text-encre-doux">
                  {['#', 'Établissement', 'Formule', 'Élèves', 'Recouvrement', 'Notes saisies', 'Connexions 7 j', 'Coût IA du mois'].map((h) => <th key={h} scope="col" className="whitespace-nowrap px-5 py-2.5 font-semibold first:pl-6 last:pr-6">{t(h)}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-papier-ligne/70">
                  {ecoles.map((e, i) => (
                    <tr key={e.id} onClick={() => nav(`/plateforme/etablissements?fiche=${e.id}`)} className="cursor-pointer hover:bg-papier/60">
                      <td className="px-5 py-3.5 pl-6 text-encre-pale">{i + 1}</td>
                      <td className="px-5 py-3.5 font-semibold"><button className="cursor-pointer text-left hover:underline" onClick={(ev) => { ev.stopPropagation(); nav(`/plateforme/etablissements?fiche=${e.id}`); }}>{t(e.nom)}</button></td>
                      <td className="px-5 py-3.5 text-encre-doux">{t(e.formule)}</td>
                      <td className="px-5 py-3.5 chiffres">{fr(e.eleves)}</td>
                      <td className="px-5 py-3.5 chiffres">{e.recouvrement} %</td>
                      <td className="px-5 py-3.5 chiffres">{notesSaisies[e.id] !== undefined ? `${notesSaisies[e.id]} %` : '—'}</td>
                      <td className="px-5 py-3.5 chiffres">{fr(e.connexions7j)}</td>
                      <td className="px-5 py-3.5 pr-6 text-encre-doux chiffres">{coutIA[e.id] ? t('{v1} FCFA', { v1: fr(coutIA[e.id]) }) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>
    </>
  );
}

export function Kpi({ label, valeur, unite, detail, className }: { label: string; valeur: string; unite?: string; detail: ReactNode; className?: string }) {
  return (
    <Panel className={clsx('min-w-0 p-4 sm:p-5', className)}>
      <p className="text-[13px] font-medium text-encre-doux">{t(label)}</p>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 font-display font-extrabold leading-none tracking-[-0.03em] text-encre chiffres">
        <span className="text-[26px] sm:text-[30px]">{t(valeur)}</span>
        {unite && <span className="text-[13px] font-semibold tracking-normal text-encre-doux">{t(unite)}</span>}
      </p>
      <p className="mt-2 text-[12.5px] font-medium leading-snug">{detail}</p>
    </Panel>
  );
}

export function Titre({ tv, s }: { tv: string; s?: string }) {
  return (
    <>
      <h2 className="text-[17px] font-semibold leading-tight">{t(tv)}</h2>
      {s && <p className="mt-1 text-[13px] text-encre-doux">{t(s)}</p>}
    </>
  );
}

export function Barres({ lignes }: { lignes: { label: string; valeur: number; max?: number; suffixe?: string; ton?: string }[] }) {
  const max = Math.max(1, ...lignes.map((l) => l.max ?? l.valeur));
  return (
    <ul className="mt-2">
      {lignes.map((l) => (
        <li key={l.label} className="mt-3">
          <div className="flex justify-between gap-3 text-[13.5px]"><span className="min-w-0">{t(l.label)}</span><b className="chiffres">{fr(l.valeur)}{l.suffixe ?? ''}</b></div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-papier-2">
            <div className={clsx('h-full rounded-full', l.ton ?? 'bg-brand-700')} style={{ width: `${Math.max(l.valeur ? 2 : 0, ((l.valeur) / (l.max ?? max)) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Vide() {
  return <p className="mt-3 text-sm text-encre-doux">{t('Aucune école ne correspond aux filtres.')}</p>;
}
