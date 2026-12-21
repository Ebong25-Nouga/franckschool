import { Building2, ChevronRight, CreditCard, Download, Inbox, Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, PageHeader, Panel, PanelHead, Pill, Segmented, Table, Td, type PillTone } from '../../components/kit';
import { AttenteServeur, useServeur } from '../../lib/serveur';
import { Barres, Kpi, Titre, fr, telechargerCsv } from './Statistiques';

/*
 * Lot 9e-5 : les pages du Super Admin qui lisent les vrais chiffres du serveur.
 * GET /plateforme/tableau (écoles, élèves, comptes, revenus du mois, à traiter, échéances),
 * GET /plateforme/etablissements, GET /plateforme/revenus, GET /plateforme/journal.
 * Exemple : « 12 écoles · 1 840 élèves · 2 paiements à vérifier ».
 */

type Echeance = { etablissement_id: number; ecole: string; formule: string; statut: string; date_fin: string; fin_acces: string; jours_avant_fin: number };
export type TableauApi = {
  ecoles: { total: number; par_statut: Record<string, number> };
  eleves: number;
  utilisateurs: number;
  par_ecole: Record<number, { eleves: number; utilisateurs: number }>;
  revenus_mois: number;
  a_traiter: { demandes: number; paiements: number; remboursements: number; echeances: number };
  echeances: Echeance[];
};
type EcoleApi = {
  id: number; nom: string; ville: string; region: string; statut: string; cree_le: string | null;
  abonnement: null | { formule: string; statut: string; est_essai: boolean; date_debut: string; date_fin: string; montant: number; duree_mois: number; fin_acces: string; jours_avant_fin: number; alerte: boolean };
};
type LigneJournal = { id: number; quand: string; ecole: { nom: string } | null; auteur: string; action: string; module: string; description: string };
type Revenus = { annee: number; total: number; par_mois: number[]; par_formule: Record<string, number>; par_mode: Record<string, number> };

const STATUT_ECOLE: Record<string, { label: string; ton: PillTone }> = {
  actif: { label: 'Active', ton: 'valide' },
  suspendu: { label: 'Suspendue', ton: 'stylo' },
  archive: { label: 'Archivée', ton: 'neutre' },
};
const STATUT_ABO: Record<string, { label: string; ton: PillTone }> = {
  essai: { label: 'Essai', ton: 'encre' },
  en_attente_paiement: { label: 'En attente de paiement', ton: 'feutre' },
  actif: { label: 'Actif', ton: 'valide' },
  grace: { label: 'Délai de grâce', ton: 'orange' },
  expire: { label: 'Expiré', ton: 'stylo' },
  suspendu: { label: 'Suspendu', ton: 'stylo' },
  resilie: { label: 'Résilié', ton: 'neutre' },
};
const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const jj = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const statutEcole = (s: string) => STATUT_ECOLE[s] ?? { label: s, ton: 'neutre' as PillTone };
const statutAbo = (s: string) => STATUT_ABO[s] ?? { label: s, ton: 'neutre' as PillTone };
const pluriel = (n: number, mot: string) => `${fr(n)} ${mot}${n > 1 ? 's' : ''}`;
const Rien = () => <p className="mt-3 text-sm text-encre-doux">Pas encore de données.</p>;

/* ---------- Accueil « Toutes les écoles » ---------- */

export function TableauServeur() {
  const tableau = useServeur<TableauApi>('/plateforme/tableau');
  const ecoles = useServeur<EcoleApi[]>('/plateforme/etablissements');
  const journal = useServeur<LigneJournal[]>('/plateforme/journal');
  const navigate = useNavigate();
  const aujourdhui = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <>
      <PageHeader kicker={aujourdhui[0].toUpperCase() + aujourdhui.slice(1)} title="Toutes les écoles" actions={<Button icon={Plus} onClick={() => navigate('/plateforme/etablissements/nouveau')}>Nouvel établissement</Button>} />
      <AttenteServeur {...tableau}>
        {(t) => (
          <>
            <section className="seyes relative overflow-hidden rounded-[22px] bg-brand-950 p-6 text-white shadow-leve sm:p-8">
              <div aria-hidden className="absolute -right-20 -top-24 size-96 rounded-full bg-brand-600/35 blur-[90px]" />
              <div className="relative grid gap-8 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  ['Établissements', fr(t.ecoles.total), `${t.ecoles.par_statut.actif ?? 0} actives, ${t.ecoles.par_statut.suspendu ?? 0} suspendues`],
                  ['Élèves inscrits', fr(t.eleves), 'Année scolaire en cours'],
                  ['Comptes actifs', fr(t.utilisateurs), 'Personnel et parents des écoles'],
                  ['Revenus du mois', fr(t.revenus_mois), 'FCFA d’abonnements confirmés'],
                ].map(([l, v, d]) => (
                  <div key={l}>
                    <p className="text-sm font-medium text-brand-200">{l}</p>
                    <p className="mt-2 font-display text-[40px] font-extrabold leading-none tracking-[-0.04em] chiffres">{v}</p>
                    <p className="mt-2 text-[13px] text-brand-300">{d}</p>
                  </div>
                ))}
              </div>
            </section>
            <ATraiter t={t} />
          </>
        )}
      </AttenteServeur>
      <Panel className="mt-6">
        <PanelHead title="Établissements clients" action={<Link to="/plateforme/etablissements" className="text-sm font-semibold text-brand-700 hover:underline">Tout gérer</Link>} />
        <AttenteServeur {...ecoles}>{(liste) => <ListeEcoles liste={liste} parEcole={tableau.donnees?.par_ecole} />}</AttenteServeur>
      </Panel>
      <Panel className="mt-6">
        <PanelHead title="Activité récente sur la plateforme" action={<Link to="/plateforme/journal" className="text-sm font-semibold text-brand-700 hover:underline">Tout le journal</Link>} />
        <AttenteServeur {...journal}>
          {(lignes) => (
            <Table caption="Activité récente" head={['Date', 'École', 'Auteur', 'Détail']} minWidth={720}>
              {lignes.slice(0, 8).map((j) => (
                <tr key={j.id}>
                  <Td className="whitespace-nowrap font-mono text-xs text-encre-doux">{j.quand.slice(0, 16).replace('T', ' ')}</Td>
                  <Td className="font-semibold">{j.ecole?.nom ?? 'Plateforme'}</Td>
                  <Td>{j.auteur}</Td>
                  <Td className="text-encre-doux">{j.description}</Td>
                </tr>
              ))}
            </Table>
          )}
        </AttenteServeur>
      </Panel>
    </>
  );
}

function ListeEcoles({ liste, parEcole }: { liste: EcoleApi[]; parEcole?: TableauApi['par_ecole'] }) {
  const [vue, setVue] = useState<'tous' | 'actif' | 'suspendu'>('tous');
  const choisies = liste.filter((e) => vue === 'tous' || e.statut === vue);
  if (liste.length === 0) return <p className="px-5 pb-5 text-sm text-encre-doux">Aucune école pour l’instant.</p>;
  return (
    <>
      <div className="px-5 pb-3"><Segmented label="Statut" value={vue} onChange={setVue} options={[{ value: 'tous', label: 'Toutes' }, { value: 'actif', label: 'Actives' }, { value: 'suspendu', label: 'Suspendues' }]} /></div>
      <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
        {choisies.map((e) => {
          const s = statutEcole(e.statut);
          return (
            <li key={e.id}>
              <Link to={`/plateforme/etablissements?fiche=${e.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-papier/60" aria-label={`Voir la fiche de ${e.nom}`}>
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-700 text-white"><Building2 className="size-5" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{e.nom}</p>
                  <p className="text-xs text-encre-doux">
                    {e.ville}
                    {parEcole && <> · {pluriel(parEcole[e.id]?.eleves ?? 0, 'élève')} · {pluriel(parEcole[e.id]?.utilisateurs ?? 0, 'compte')}</>}
                    {e.abonnement && <> · <CreditCard className="inline size-3.5" aria-hidden /> {e.abonnement.formule}</>}
                  </p>
                </div>
                <Pill tone={s.ton}>{s.label}</Pill>
                <ChevronRight className="size-4 shrink-0 text-encre-pale" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function ATraiter({ t }: { t: TableauApi }) {
  const lignes: [number, string, string, string][] = [
    [t.a_traiter.demandes, 'demande d’inscription à vérifier', 'demandes d’inscription à vérifier', '/plateforme/demandes'],
    [t.a_traiter.paiements, 'paiement d’école à vérifier', 'paiements d’école à vérifier', '/plateforme/paiements'],
    [t.a_traiter.remboursements, 'remboursement à faire', 'remboursements à faire', '/plateforme/paiements'],
    [t.a_traiter.echeances, 'abonnement qui finit bientôt', 'abonnements qui finissent bientôt', '/plateforme/abonnements'],
  ];
  const restantes = lignes.filter(([n]) => n > 0);
  return (
    <Panel className="mt-6 p-5">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold"><Inbox className="size-5 text-brand-700" aria-hidden />À traiter</h2>
      {restantes.length === 0 ? (
        <p className="mt-2 text-sm text-encre-doux">Rien à traiter pour le moment.</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2">
          {restantes.map(([n, un, plusieurs, lien]) => (
            <li key={un}>
              <Link to={lien} className="inline-flex items-center gap-2 rounded-full bg-feutre-50 px-3.5 py-2 text-[13.5px] font-semibold text-feutre-700 hover:bg-feutre-100">
                {n} {n > 1 ? plusieurs : un} <ChevronRight className="size-3.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ---------- Notifications : ce qui attend une action ---------- */

export function NotificationsServeur() {
  const tableau = useServeur<TableauApi>('/plateforme/tableau');
  return (
    <>
      <PageHeader title="Notifications" lead="Ce qui attend une action sur la plateforme. Chaque ligne disparaît quand l’action est faite." />
      <AttenteServeur {...tableau}>
        {(t) => (
          <>
            <ATraiter t={t} />
            {t.echeances.length > 0 && <Echeances liste={t.echeances} />}
          </>
        )}
      </AttenteServeur>
    </>
  );
}

function Echeances({ liste }: { liste: Echeance[] }) {
  return (
    <Panel className="mt-6">
      <PanelHead title="Abonnements qui finissent bientôt" />
      <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
        {liste.map((e) => {
          const s = statutAbo(e.statut);
          return (
            <li key={e.etablissement_id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{e.ecole}</p>
                <p className="text-xs text-encre-doux">{e.formule} · fin le {jj(e.date_fin)} · {e.jours_avant_fin >= 0 ? `dans ${pluriel(e.jours_avant_fin, 'jour')}` : `dépassé de ${pluriel(-e.jours_avant_fin, 'jour')}`}</p>
              </div>
              <Pill tone={s.ton}>{s.label}</Pill>
              <Link to="/plateforme/paiements" className="text-sm font-semibold text-brand-700 hover:underline">Enregistrer un paiement</Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/* ---------- Abonnements : le contrat de chaque école ---------- */

export function AbonnementsServeur() {
  const ecoles = useServeur<EcoleApi[]>('/plateforme/etablissements');
  const navigate = useNavigate();
  return (
    <>
      <PageHeader
        title="Abonnements"
        lead="Le contrat de chaque école. Pour renouveler ou changer de formule, enregistrez le paiement de l’école : la période continue dès qu’il est confirmé."
        actions={<Button icon={Plus} onClick={() => navigate('/plateforme/paiements')}>Enregistrer un paiement</Button>}
      />
      <AttenteServeur {...ecoles}>
        {(liste) => {
          const avec = liste.flatMap((e) => (e.abonnement ? [{ e, a: e.abonnement }] : []));
          const compte = (f: (a: NonNullable<EcoleApi['abonnement']>) => boolean) => avec.filter(({ a }) => f(a)).length;
          return (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi label="Abonnements actifs" valeur={fr(compte((a) => a.statut === 'actif'))} detail="Écoles à jour" />
                <Kpi label="En essai" valeur={fr(compte((a) => a.est_essai))} detail="Période d’essai gratuite" />
                <Kpi label="Finissent dans 30 jours" valeur={fr(compte((a) => a.jours_avant_fin >= 0 && a.jours_avant_fin <= 30))} detail={<span className="text-feutre-700">À relancer</span>} />
                <Kpi label="Expirés ou en grâce" valeur={fr(compte((a) => a.statut === 'grace' || a.statut === 'expire'))} detail={<span className="text-stylo-700">Accès bientôt bloqué</span>} />
              </div>
              <Panel className="mt-6">
                <Table caption="Abonnements des écoles" head={['École', 'Formule', 'Période', { label: 'Montant', align: 'right' }, 'État', { label: 'Fiche', sr: true }]} minWidth={820}>
                  {avec.map(({ e, a }) => {
                    const s = statutAbo(a.statut);
                    return (
                      <tr key={e.id} className="hover:bg-papier/60">
                        <Td><p className="font-semibold">{e.nom}</p><p className="text-xs text-encre-doux">{e.ville}</p></Td>
                        <Td>{a.formule}<span className="block text-xs text-encre-doux">{a.est_essai ? 'Essai' : `${a.duree_mois} mois`}</span></Td>
                        <Td className="whitespace-nowrap">{jj(a.date_debut)} → {jj(a.date_fin)}<span className="block text-xs text-encre-doux">{a.jours_avant_fin >= 0 ? `Reste ${pluriel(a.jours_avant_fin, 'jour')}` : `Accès jusqu’au ${jj(a.fin_acces)}`}</span></Td>
                        <Td className="text-right font-semibold chiffres">{fr(a.montant)} FCFA</Td>
                        <Td><Pill tone={a.alerte ? 'feutre' : s.ton}>{s.label}</Pill></Td>
                        <Td className="text-right"><Link to={`/plateforme/etablissements?fiche=${e.id}`} className="whitespace-nowrap font-semibold text-brand-700 hover:underline" aria-label={`Voir la fiche de ${e.nom}`}>Voir la fiche</Link></Td>
                      </tr>
                    );
                  })}
                </Table>
                {avec.length === 0 && <p className="p-5 text-sm text-encre-doux">Aucun abonnement pour l’instant.</p>}
              </Panel>
            </>
          );
        }}
      </AttenteServeur>
    </>
  );
}

/* ---------- Statistiques ---------- */

export function StatistiquesServeur() {
  const annee = new Date().getFullYear();
  const tableau = useServeur<TableauApi>('/plateforme/tableau');
  const ecoles = useServeur<EcoleApi[]>('/plateforme/etablissements');
  const revenus = useServeur<Revenus>(`/plateforme/revenus?annee=${annee}`);
  return (
    <>
      <PageHeader title="Statistiques et rapports" lead={`Chiffres réels de la plateforme. Revenus de l’année ${annee}.`} />
      <AttenteServeur {...tableau}>
        {(t) => (
          <AttenteServeur {...revenus}>
            {(r) => <AttenteServeur {...ecoles}>{(liste) => <Stats t={t} r={r} liste={liste} />}</AttenteServeur>}
          </AttenteServeur>
        )}
      </AttenteServeur>
    </>
  );
}

function Stats({ t, r, liste }: { t: TableauApi; r: Revenus; liste: EcoleApi[] }) {
  const parMois = r.par_mois.map((v, i) => ({ mois: MOIS[i], revenus: v }));
  const eleves = liste.map((e) => ({ label: e.nom, valeur: t.par_ecole[e.id]?.eleves ?? 0 })).sort((a, b) => b.valeur - a.valeur);
  const exporter = () =>
    telechargerCsv(`statistiques-ecoles-${r.annee}.csv`, [
      ['École', 'Ville', 'Statut', 'Élèves inscrits', 'Comptes actifs', 'Formule', 'Fin de période'],
      ...liste.map((e) => [e.nom, e.ville, statutEcole(e.statut).label, t.par_ecole[e.id]?.eleves ?? 0, t.par_ecole[e.id]?.utilisateurs ?? 0, e.abonnement?.formule ?? '', e.abonnement ? jj(e.abonnement.date_fin) : '']),
    ]);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Écoles" valeur={fr(t.ecoles.total)} detail={`${t.ecoles.par_statut.actif ?? 0} actives`} />
        <Kpi label="Élèves inscrits" valeur={fr(t.eleves)} detail="Année en cours" />
        <Kpi label={`Revenus ${r.annee}`} valeur={fr(r.total)} unite="FCFA" detail="Paiements confirmés" />
        <Kpi label="Revenus du mois" valeur={fr(t.revenus_mois)} unite="FCFA" detail="Paiements confirmés" />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Panel className="min-w-0 p-5">
          <Titre t="Revenus par mois" s="FCFA, abonnements confirmés" />
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={parMois}>
                <CartesianGrid vertical={false} stroke="#e7e9f2" />
                <XAxis dataKey="mois" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis tickLine={false} axisLine={false} fontSize={12} width={64} tickFormatter={(v: number) => fr(v)} />
                <Tooltip formatter={(v) => `${fr(Number(v))} FCFA`} />
                <Bar dataKey="revenus" name="Revenus" fill="#2f4fd8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel className="min-w-0 p-5">
          <Titre t="Revenus par formule" />
          {Object.keys(r.par_formule).length ? <Barres lignes={Object.entries(r.par_formule).map(([label, valeur]) => ({ label, valeur, suffixe: ' FCFA' }))} /> : <Rien />}
        </Panel>
      </div>
      <Panel className="mt-6 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><Titre t="Élèves par école" s="Inscriptions de l’année en cours" /></div>
          <Button variant="secondary" size="sm" icon={Download} onClick={exporter}>Exporter (CSV)</Button>
        </div>
        {eleves.length ? <Barres lignes={eleves} /> : <Rien />}
      </Panel>
    </>
  );
}
