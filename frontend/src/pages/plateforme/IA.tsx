import clsx from 'clsx';
import { AlertTriangle, Bot, Building2, Gift, Power, Search } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, Modal, PageHeader, Panel, PanelHead, Pill, Segmented, Select, Table, Td, useToast } from '../../components/kit';
import { etablissements } from '../../data/demo';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';

/*
 * Page « Intelligence artificielle » du Super Administrateur (décisions 041 et 044).
 * Une seule IA pour toute la plateforme, utilisée uniquement par les secrétaires.
 * Quota partagé par école (15 par jour par défaut), confirmation avant chaque demande,
 * essais gratuits pour les offres 1 et 2, seuils anti-abus en FCFA par mois.
 *
 * Démonstration : tout est stocké dans le navigateur (clé « fs.ia »).
 * En production : tables ia_acces, ia_demandes, configurations_plateforme et journal_activites (B37, B38).
 */

type Periode = 'jour' | 'semaine';
interface Acces {
  ecoleId: number;
  type: 'offre' | 'essai';
  quota: number;
  periode: Periode;
  utilise: number;
  cout: number; // FCFA, mois en cours
  alerte: number;
  ralenti: number;
  finEssai?: string; // ISO
  atteint: number; // fois où le quota a été atteint cette semaine
}
interface Ligne { quand: string; qui: string; action: string; detail: string }
interface Etat {
  v: number;
  actif: boolean;
  modele: string;
  defaut: { quota: number; periode: Periode };
  essai: { jours: number; quota: number };
  seuils: { alerte: number; ralenti: number };
  acces: Acces[];
  essaisDonnes: number[];
  journal: Ligne[];
}

const CLE = 'fs.ia';
const VERSION = 2;
// Décision 046 : DeepSeek, crédit prépayé ; le modèle léger par défaut, Pro pour les demandes difficiles
const MODELES = ['DeepSeek léger', 'DeepSeek Pro'];
const fcfa = (n: number) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const jj = (d: Date) => d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
const plusJours = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const horodatage = () => { const d = maintenant(); return `${jj(d)} ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`; };
const nomEcole = (id: number) => etablissements.find((e) => e.id === id)?.nom ?? '—';

function etatInitial(): Etat {
  const auj = maintenant();
  return {
    v: VERSION,
    actif: true,
    modele: MODELES[0],
    defaut: { quota: 15, periode: 'jour' },
    essai: { jours: 14, quota: 10 },
    seuils: { alerte: 50000, ralenti: 70000 },
    acces: [
      { ecoleId: 2, type: 'offre', quota: 15, periode: 'jour', utilise: 11, cout: 8450, alerte: 50000, ralenti: 70000, atteint: 4 },
      { ecoleId: 1, type: 'essai', quota: 10, periode: 'jour', utilise: 3, cout: 1240, alerte: 10000, ralenti: 15000, finEssai: plusJours(auj, 13).toISOString(), atteint: 0 },
    ],
    essaisDonnes: [1],
    journal: [
      { quand: jj(plusJours(auj, -1)) + ' 10:04', qui: 'Super Administrateur', action: 'Essai donné', detail: 'Collège Bilingue Les Étoiles · 14 jours · 10 / jour · Démonstration commerciale' },
      { quand: jj(plusJours(auj, -12)) + ' 16:20', qui: 'Super Administrateur', action: 'Quota modifié', detail: 'Institut Saint-Joseph · 12 → 15 / jour' },
      { quand: jj(plusJours(auj, -30)) + ' 09:00', qui: 'Super Administrateur', action: 'IA activée', detail: 'Modèle : DeepSeek léger' },
    ],
  };
}

function charger(): Etat {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v;
  } catch {
    /* stockage indisponible */
  }
  return etatInitial();
}

/** Droits IA d'une école, lus par l'assistant de la secrétaire (même stockage que cette page). */
// eslint-disable-next-line react-refresh/only-export-components
export function accesIA(ecoleId: number) {
  const e = charger();
  return { actif: e.actif, modele: e.modele, acces: e.acces.find((a) => a.ecoleId === ecoleId) ?? null };
}

/** Une demande confirmée par une secrétaire : décompte du quota et coût estimé (FCFA). */
// eslint-disable-next-line react-refresh/only-export-components
export function compterDemandeIA(ecoleId: number, cout: number) {
  const e = charger();
  const acces = e.acces.map((a) => (a.ecoleId === ecoleId ? { ...a, utilise: a.utilise + 1, cout: a.cout + cout } : a));
  try {
    localStorage.setItem(CLE, JSON.stringify({ ...e, acces }));
  } catch {
    /* rien */
  }
}

/* Demandes des secrétaires (démonstration) */
const demandes = [
  ['09:41', 2, 'Mme Ngo Bassa', 'Préparer le message aux parents pour la réunion du 6 décembre', 'Confirmée', 620],
  ['09:18', 2, 'M. Fotso', 'Lister les élèves de 4ème B en retard de paiement', 'Confirmée', 410],
  ['09:02', 1, 'Nadine Ekotto', 'Rédiger un rappel de scolarité pour les parents de 6ème', 'Annulée', 0],
  ['08:47', 2, 'Mme Ngo Bassa', 'Résumer les absences de la semaine par classe', 'Confirmée', 540],
  ['08:30', 1, 'Nadine Ekotto', 'Préparer la liste des élèves sans photo', 'Confirmée', 380],
  ['08:12', 2, 'M. Fotso', 'Corriger l’orthographe de l’annonce du conseil de classe', 'Confirmée', 290],
  ['07:55', 2, 'Mme Ngo Bassa', 'Classer les inscriptions de la semaine par classe', 'Annulée', 0],
] as const;

const parJour = (() => {
  const auj = maintenant();
  const v = [6, 9, 12, 8, 15, 14, 3, 0, 11, 13, 10, 15, 12, 4, 0, 9, 14, 15, 13, 11, 5, 0, 12, 10, 14, 15, 9, 6, 0, 14];
  return v.map((n, i) => ({ jour: jj(plusJours(auj, i - 29)), demandes: n }));
})();
const parMois = [
  { mois: 'Sept.', cout: 2100 },
  { mois: 'Oct.', cout: 6800 },
  { mois: 'Nov.', cout: 9690 },
];

const ongletsListe = [
  { value: 'vue', label: 'Vue générale' },
  { value: 'ecoles', label: 'Écoles' },
  { value: 'couts', label: 'Coûts' },
  { value: 'reglages', label: 'Réglages' },
  { value: 'historique', label: 'Historique' },
] as const;
type Onglet = (typeof ongletsListe)[number]['value'];

export default function IA() {
  const toast = useToast();
  const [etat, setEtat] = useState<Etat>(charger);
  const [onglet, setOnglet] = useState<Onglet>('vue');
  const [modif, setModif] = useState<Acces | null>(null);
  const [retrait, setRetrait] = useState<Acces | null>(null);
  const [essaiPour, setEssaiPour] = useState<number | 'choix' | null>(null);
  const [couper, setCouper] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(CLE, JSON.stringify(etat));
    } catch {
      /* rien */
    }
  }, [etat]);

  const noter = (e: Etat, action: string, detail: string): Etat => {
    const ecole = etablissements.find((x) => detail.startsWith(x.nom))?.nom ?? 'Plateforme';
    noterJournal({ ecole, categorie: 'ia', action: action === 'Réglages modifiés' ? 'Réglages IA modifiés' : action, detail, sensible: /coupée|retiré|Réglages/.test(action) });
    return { ...e, journal: [{ quand: horodatage(), qui: 'Super Administrateur', action, detail }, ...e.journal] };
  };

  const actions: ActionsEcole = {
    modifier: setModif,
    retirer: setRetrait,
    essai: (id) => setEssaiPour(id),
  };

  return (
    <>
      <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-feutre-50 px-4 py-2.5 text-[13.5px] font-semibold text-feutre-700">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        Démonstration — données fictives. Les chiffres réels viendront du serveur.
      </div>
      <PageHeader
        title="Intelligence artificielle"
        lead="Une seule IA pour toutes les écoles, utilisée par les secrétaires."
        actions={
          <span className={clsx('inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold', etat.actif ? 'bg-valide-50 text-valide-700' : 'bg-stylo-50 text-stylo-700')}>
            <span className={clsx('size-2 rounded-full', etat.actif ? 'bg-valide' : 'bg-stylo')} aria-hidden />
            {etat.actif ? `Service actif · ${etat.modele}` : 'Service coupé pour toutes les écoles'}
          </span>
        }
      />
      <Segmented label="Sections de la page IA" value={onglet} onChange={setOnglet} options={ongletsListe.map((o) => ({ ...o }))} />

      <div className="mt-5">
        {onglet === 'vue' && <VueGenerale etat={etat} actions={actions} onEssai={() => setEssaiPour('choix')} />}
        {onglet === 'ecoles' && <Ecoles etat={etat} actions={actions} onEssai={() => setEssaiPour('choix')} />}
        {onglet === 'couts' && <Couts etat={etat} />}
        {onglet === 'reglages' && (
          <Reglages
            etat={etat}
            onCouper={() => setCouper(true)}
            onRallumer={() => { setEtat((e) => noter({ ...e, actif: true }, 'IA réactivée', 'Toutes les écoles autorisées retrouvent l’IA')); toast('L’IA est de nouveau active.'); }}
            onEnregistrer={(r) => {
              setEtat((e) => {
                const changes: string[] = [];
                if (r.modele !== e.modele) changes.push(`Modèle : ${e.modele} → ${r.modele}`);
                if (r.defaut.quota !== e.defaut.quota || r.defaut.periode !== e.defaut.periode) changes.push(`Quota par défaut : ${r.defaut.quota} / ${r.defaut.periode}`);
                if (r.essai.jours !== e.essai.jours || r.essai.quota !== e.essai.quota) changes.push(`Essai : ${r.essai.jours} jours · ${r.essai.quota} / jour`);
                if (r.seuils.alerte !== e.seuils.alerte || r.seuils.ralenti !== e.seuils.ralenti) changes.push(`Seuils : ${fcfa(r.seuils.alerte)} · ${fcfa(r.seuils.ralenti)} FCFA`);
                return changes.length ? noter({ ...e, ...r }, 'Réglages modifiés', changes.join(' · ')) : e;
              });
              toast('Réglages enregistrés. Le changement est noté au journal.');
            }}
          />
        )}
        {onglet === 'historique' && <Historique etat={etat} />}
      </div>

      {modif && (
        <ModalModifier
          acces={modif}
          onClose={() => setModif(null)}
          onValider={(a) => {
            setEtat((e) => noter({ ...e, acces: e.acces.map((x) => (x.ecoleId === a.ecoleId ? a : x)) }, 'Quota modifié', `${nomEcole(a.ecoleId)} · ${modif.quota} / ${modif.periode} → ${a.quota} / ${a.periode} · seuils ${fcfa(a.alerte)} · ${fcfa(a.ralenti)} FCFA`));
            setModif(null);
            toast(`Quota de ${nomEcole(a.ecoleId)} mis à jour.`);
          }}
        />
      )}
      {retrait && (
        <ModalRetirer
          acces={retrait}
          onClose={() => setRetrait(null)}
          onValider={(motif) => {
            setEtat((e) => noter({ ...e, acces: e.acces.filter((x) => x.ecoleId !== retrait.ecoleId) }, 'Essai retiré', `${nomEcole(retrait.ecoleId)} · ${motif}`));
            setRetrait(null);
            toast(`L’essai de ${nomEcole(retrait.ecoleId)} est arrêté.`);
          }}
        />
      )}
      {essaiPour !== null && (
        <ModalEssai
          etat={etat}
          ecoleId={essaiPour === 'choix' ? null : essaiPour}
          onClose={() => setEssaiPour(null)}
          onValider={(id, jours, quota, motif) => {
            const fin = plusJours(maintenant(), jours - 1);
            setEtat((e) =>
              noter(
                {
                  ...e,
                  acces: [...e.acces, { ecoleId: id, type: 'essai', quota, periode: 'jour', utilise: 0, cout: 0, alerte: 10000, ralenti: 15000, finEssai: fin.toISOString(), atteint: 0 }],
                  essaisDonnes: [...e.essaisDonnes, id],
                },
                'Essai donné',
                `${nomEcole(id)} · ${jours} jours · ${quota} / jour · ${motif}`,
              ),
            );
            setEssaiPour(null);
            toast(`Essai donné à ${nomEcole(id)} jusqu’au ${jj(fin)}.`);
          }}
        />
      )}
      {couper && (
        <Modal
          title="Couper l’IA pour toutes les écoles ?"
          lead="À utiliser en cas d’incident. Les secrétaires ne pourront plus faire de demande jusqu’à la réactivation."
          onClose={() => setCouper(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setCouper(false)}>Annuler</Button>
              <Button
                variant="danger"
                icon={Power}
                onClick={() => {
                  setEtat((e) => noter({ ...e, actif: false }, 'IA coupée', 'Coupure générale, toutes les écoles'));
                  setCouper(false);
                  toast('L’IA est coupée pour toutes les écoles.');
                }}
              >
                Couper l’IA
              </Button>
            </>
          }
        >
          <p className="text-sm text-encre-doux">Les quotas et les essais sont conservés. Rien n’est supprimé.</p>
        </Modal>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- Vue générale */

interface ActionsEcole {
  modifier: (a: Acces) => void;
  retirer: (a: Acces) => void;
  essai: (ecoleId: number) => void;
}

function Chiffre({ label, valeur, detail }: { label: string; valeur: string; detail: string }) {
  return (
    <Panel className="p-5">
      <p className="text-[13.5px] font-medium text-encre-doux">{label}</p>
      <p className="mt-2 font-display text-[30px] font-extrabold leading-none tracking-[-0.03em] text-encre chiffres">{valeur}</p>
      <p className="mt-2 text-[12.5px] text-encre-doux">{detail}</p>
    </Panel>
  );
}

function VueGenerale({ etat, actions, onEssai }: { etat: Etat; actions: ActionsEcole; onEssai: () => void }) {
  const parJourAcces = etat.acces.filter((a) => a.periode === 'jour');
  const utilise = parJourAcces.reduce((s, a) => s + a.utilise, 0);
  const autorise = parJourAcces.reduce((s, a) => s + a.quota, 0);
  const cout = etat.acces.reduce((s, a) => s + a.cout, 0);
  const nOffre = etat.acces.filter((a) => a.type === 'offre').length;
  const nEssai = etat.acces.length - nOffre;
  const annulees = demandes.filter((d) => d[4] === 'Annulée').length + 1;
  return (
    <>
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <Chiffre label="Écoles avec l’IA" valeur={String(etat.acces.length)} detail={`${nOffre} en Premium · ${nEssai} en essai`} />
        <Chiffre label="Demandes aujourd’hui" valeur={String(utilise)} detail={`sur ${autorise} autorisées`} />
        <Chiffre label="Coût du mois (estimé)" valeur={fcfa(cout)} detail="FCFA · payé par Franck School" />
        <Chiffre label="Demandes annulées" valeur={String(annulees)} detail="non décomptées du quota" />
      </div>
      <TableauEcoles etat={etat} actions={actions} onEssai={onEssai} className="mt-5" />
      <div className="mt-5 grid gap-3.5 lg:grid-cols-[1.4fr_1fr]">
        <Panel>
          <PanelHead title="Demandes par jour, toutes les écoles (30 jours)" hint="Les jours à zéro sont les dimanches. Les demandes annulées ne sont pas comptées." />
          <div className="h-56 px-3 pb-5" role="img" aria-label="Demandes par jour sur 30 jours">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={parJour} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#E4E9F3" strokeDasharray="3 4" />
                <XAxis dataKey="jour" tickLine={false} axisLine={false} tick={{ fill: '#4A5578', fontSize: 11 }} interval={6} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: '#8790AD', fontSize: 12 }} width={30} allowDecimals={false} />
                <Tooltip cursor={{ fill: 'rgb(var(--brand-50))' }} contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 12px 32px -12px rgba(14,21,51,.3)' }} />
                <Bar dataKey="demandes" name="Demandes" fill="rgb(var(--brand-700))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Alertes etat={etat} />
      </div>
    </>
  );
}

function Alertes({ etat }: { etat: Etat }) {
  const auj = maintenant();
  const liste: { t: string; d?: string; ton: 'orange' | 'encre' | 'valide' | 'stylo' }[] = [];
  if (!etat.actif) liste.push({ t: 'L’IA est coupée pour toutes les écoles.', d: 'Réactivez-la dans l’onglet Réglages.', ton: 'stylo' });
  for (const a of etat.acces) {
    if (a.atteint >= 3) liste.push({ t: `${nomEcole(a.ecoleId)} a atteint son quota ${a.atteint} fois cette semaine.`, d: `Vous pouvez l’augmenter (actuellement ${a.quota} / ${a.periode}).`, ton: 'orange' });
    if (a.type === 'essai' && a.finEssai) {
      const n = Math.ceil((new Date(a.finEssai).getTime() - auj.getTime()) / 86400000);
      liste.push({ t: `L’essai de ${nomEcole(a.ecoleId)} se termine dans ${Math.max(n, 0)} jour${n > 1 ? 's' : ''}.`, d: 'L’école sera prévenue 3 jours avant.', ton: 'encre' });
    }
    if (a.cout >= a.ralenti) liste.push({ t: `${nomEcole(a.ecoleId)} a dépassé le seuil de ralentissement.`, ton: 'stylo' });
    else if (a.cout >= a.alerte) liste.push({ t: `${nomEcole(a.ecoleId)} a dépassé le seuil d’alerte.`, ton: 'orange' });
  }
  if (!etat.acces.some((a) => a.cout >= a.alerte)) liste.push({ t: 'Aucun dépassement de seuil de coût ce mois-ci.', ton: 'valide' });
  const tons = { orange: 'bg-orange-50 text-orange', encre: 'bg-brand-50 text-brand-800', valide: 'bg-valide-50 text-valide-700', stylo: 'bg-stylo-50 text-stylo-700' };
  return (
    <Panel>
      <PanelHead title="Alertes" />
      <ul className="space-y-2.5 px-5 pb-5 sm:px-6">
        {liste.map((a) => (
          <li key={a.t} className={clsx('rounded-xl px-3.5 py-3 text-[13.5px] font-semibold leading-snug', tons[a.ton])}>
            {a.t}
            {a.d && <span className="block font-medium opacity-90">{a.d}</span>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ---------------------------------------------------------------- Écoles */

function Barre({ u, m }: { u: number; m: number }) {
  const p = m ? Math.min(100, Math.round((u / m) * 100)) : 0;
  return (
    <div className="flex items-center gap-2.5" role="progressbar" aria-valuenow={u} aria-valuemin={0} aria-valuemax={m} aria-label={`${u} demandes utilisées sur ${m}`}>
      <div className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-papier-2">
        <div className={clsx('h-full rounded-full', p >= 70 ? 'bg-orange' : 'bg-brand-700')} style={{ width: `${Math.max(p, 2)}%` }} />
      </div>
      <b className="whitespace-nowrap text-[13.5px] chiffres">{u} / {m}</b>
    </div>
  );
}

function infoEcole(etat: Etat, id: number) {
  const e = etablissements.find((x) => x.id === id)!;
  const a = etat.acces.find((x) => x.ecoleId === id);
  const dejaEssai = etat.essaisDonnes.includes(id);
  const peutEssai = !a && e.statut !== 'suspendu' && e.abonnement !== 'Premium' && !dejaEssai;
  return { e, a, dejaEssai, peutEssai };
}

function PastilleAcces({ a }: { a?: Acces }) {
  if (!a) return <Pill tone="neutre" dot={false}>Pas d’IA</Pill>;
  if (a.type === 'offre') return <Pill tone="encre" dot={false}>Inclus dans l’offre</Pill>;
  return <Pill tone="orange" dot={false}>Essai jusqu’au {jj(new Date(a.finEssai!))}</Pill>;
}

function LiensActions({ etat, id, actions }: { etat: Etat; id: number; actions: ActionsEcole }) {
  const { e, a, dejaEssai, peutEssai } = infoEcole(etat, id);
  const lien = 'cursor-pointer font-semibold text-brand-700 hover:underline';
  if (a)
    return (
      <span className="flex items-center gap-3 whitespace-nowrap">
        <button className={lien} onClick={() => actions.modifier(a)} aria-label={`Modifier le quota de ${e.nom}`}>Modifier</button>
        {a.type === 'essai' && <button className={clsx(lien, 'text-stylo-700')} onClick={() => actions.retirer(a)} aria-label={`Retirer l’essai de ${e.nom}`}>Retirer</button>}
      </span>
    );
  if (peutEssai) return <button className={clsx(lien, 'whitespace-nowrap')} onClick={() => actions.essai(id)} aria-label={`Donner un essai à ${e.nom}`}>Donner un essai</button>;
  return <span className="whitespace-nowrap text-[13px] text-encre-pale">{e.statut === 'suspendu' ? 'École suspendue' : dejaEssai ? 'Essai déjà utilisé' : '—'}</span>;
}

function TableauEcoles({ etat, actions, onEssai, ids, className }: { etat: Etat; actions: ActionsEcole; onEssai: () => void; ids?: number[]; className?: string }) {
  const liste = (ids ?? etablissements.map((e) => e.id)).map((id) => infoEcole(etat, id));
  return (
    <Panel className={clsx('overflow-hidden', className)}>
      <PanelHead
        title="Écoles et quotas"
        hint="Le quota est partagé entre les secrétaires de l’école. Il se recharge chaque jour à minuit."
        action={<Button icon={Gift} onClick={onEssai}>Donner un essai</Button>}
      />
      {/* Téléphone : cartes */}
      <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 md:hidden">
        {liste.map(({ e, a }) => (
          <li key={e.id} className="px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="font-semibold">{e.nom}</p><p className="text-xs text-encre-doux">{e.abonnement}{e.statut === 'suspendu' ? ' · suspendue' : ''}</p></div>
              <PastilleAcces a={a} />
            </div>
            {a && <div className="mt-3"><Barre u={a.utilise} m={a.quota} /><p className="mt-1 text-xs text-encre-doux">Quota : {a.quota} / {a.periode}</p></div>}
            <div className="mt-2.5 flex items-center justify-between gap-3 text-[13px] text-encre-doux">
              <span>Coût du mois : <b className="text-encre">{a ? `${fcfa(a.cout)} FCFA` : '—'}</b></span>
              <LiensActions etat={etat} id={e.id} actions={actions} />
            </div>
          </li>
        ))}
      </ul>
      {/* Ordinateur : tableau */}
      <div className="hidden md:block">
        <Table caption="Écoles et quotas d’IA" head={['École', 'Offre', 'Accès', 'Quota', 'Utilisé', 'Coût du mois', 'Seuils (FCFA)', { label: 'Actions', sr: true }]} minWidth={980}>
          {liste.map(({ e, a }) => (
            <tr key={e.id} className="hover:bg-papier/60">
              <Td className="min-w-[210px] font-semibold">{e.nom}</Td>
              <Td className="text-encre-doux">{e.abonnement}{e.statut === 'suspendu' ? ' · suspendue' : ''}</Td>
              <Td><PastilleAcces a={a} /></Td>
              <Td className="whitespace-nowrap">{a ? `${a.quota} / ${a.periode}` : '—'}</Td>
              <Td className="min-w-[170px]">{a ? <Barre u={a.utilise} m={a.quota} /> : '—'}</Td>
              <Td className="whitespace-nowrap chiffres">{a ? `${fcfa(a.cout)} FCFA` : '—'}</Td>
              <Td className="whitespace-nowrap text-encre-doux chiffres">{a ? `${fcfa(a.alerte)} · ${fcfa(a.ralenti)}` : '—'}</Td>
              <Td><LiensActions etat={etat} id={e.id} actions={actions} /></Td>
            </tr>
          ))}
        </Table>
      </div>
    </Panel>
  );
}

function Ecoles({ etat, actions, onEssai }: { etat: Etat; actions: ActionsEcole; onEssai: () => void }) {
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<'toutes' | 'avec' | 'essai' | 'sans'>('toutes');
  const ids = etablissements
    .filter((e) => e.nom.toLowerCase().includes(q.trim().toLowerCase()))
    .filter((e) => {
      const a = etat.acces.find((x) => x.ecoleId === e.id);
      return filtre === 'toutes' || (filtre === 'avec' && a) || (filtre === 'essai' && a?.type === 'essai') || (filtre === 'sans' && !a);
    })
    .map((e) => e.id);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Chercher une école</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-encre-pale" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher une école" className="field-input pl-10" />
        </label>
        <Segmented label="Filtrer les écoles" value={filtre} onChange={setFiltre} options={[{ value: 'toutes', label: 'Toutes' }, { value: 'avec', label: 'Avec l’IA' }, { value: 'essai', label: 'En essai' }, { value: 'sans', label: 'Sans IA' }]} />
      </div>
      {ids.length ? (
        <TableauEcoles etat={etat} actions={actions} onEssai={onEssai} ids={ids} />
      ) : (
        <Panel className="px-6 py-14 text-center text-sm text-encre-doux"><Building2 className="mx-auto mb-3 size-6" aria-hidden />Aucune école ne correspond.</Panel>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- Coûts */

function Couts({ etat }: { etat: Etat }) {
  const total = etat.acces.reduce((s, a) => s + a.cout, 0);
  const confirmees = 246; // démonstration : demandes confirmées ce mois-ci
  return (
    <>
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <Chiffre label="Coût du mois (estimé)" valeur={fcfa(total)} detail="FCFA · toutes les écoles" />
        <Chiffre label="Demandes confirmées" valeur={String(confirmees)} detail="ce mois-ci" />
        <Chiffre label="Coût moyen d’une demande" valeur={fcfa(Math.round(total / confirmees))} detail="FCFA" />
        <Chiffre label="Mois dernier" valeur={fcfa(6800)} detail="FCFA · octobre" />
      </div>
      <div className="mt-5 grid gap-3.5 lg:grid-cols-[1fr_1.2fr]">
        <Panel>
          <PanelHead title="Coût par mois" hint="Ce que l’IA coûte à Franck School." />
          <div className="h-56 px-3 pb-5" role="img" aria-label={parMois.map((m) => `${m.mois} ${m.cout} FCFA`).join(', ')}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={parMois} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#E4E9F3" strokeDasharray="3 4" />
                <XAxis dataKey="mois" tickLine={false} axisLine={false} tick={{ fill: '#4A5578', fontSize: 12 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: '#8790AD', fontSize: 12 }} width={48} />
                <Tooltip formatter={(v) => `${fcfa(Number(v))} FCFA`} cursor={{ fill: 'rgb(var(--brand-50))' }} contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 12px 32px -12px rgba(14,21,51,.3)' }} />
                <Bar dataKey="cout" name="Coût" fill="rgb(var(--brand-700))" radius={[6, 6, 0, 0]} maxBarSize={64} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel>
          <PanelHead title="Coût par école ce mois-ci" hint="La barre montre où en est l’école par rapport à son seuil d’alerte." />
          <ul className="space-y-4 px-5 pb-5 sm:px-6">
            {etat.acces.map((a) => {
              const p = Math.min(100, Math.round((a.cout / a.alerte) * 100));
              return (
                <li key={a.ecoleId}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <b>{nomEcole(a.ecoleId)}</b>
                    <span className="chiffres">{fcfa(a.cout)} FCFA</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-papier-2"><div className={clsx('h-full rounded-full', p >= 100 ? 'bg-stylo' : p >= 70 ? 'bg-orange' : 'bg-brand-700')} style={{ width: `${Math.max(p, 2)}%` }} /></div>
                  <p className="mt-1 text-xs text-encre-doux">{p} % du seuil d’alerte ({fcfa(a.alerte)} FCFA) · ralentissement à {fcfa(a.ralenti)} FCFA</p>
                </li>
              );
            })}
            {!etat.acces.length && <li className="text-sm text-encre-doux">Aucune école n’utilise l’IA.</li>}
          </ul>
        </Panel>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- Réglages */

type ReglagesValeurs = Pick<Etat, 'modele' | 'defaut' | 'essai' | 'seuils'>;

function Champ({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="field-label">{label}</span>
      {children}
      {note && <span className="mt-1.5 block text-[12.5px] text-encre-doux">{note}</span>}
    </label>
  );
}

function Reglages({ etat, onCouper, onRallumer, onEnregistrer }: { etat: Etat; onCouper: () => void; onRallumer: () => void; onEnregistrer: (r: ReglagesValeurs) => void }) {
  const depart: ReglagesValeurs = useMemo(() => ({ modele: etat.modele, defaut: etat.defaut, essai: etat.essai, seuils: etat.seuils }), [etat]);
  const [r, setR] = useState<ReglagesValeurs>(depart);
  useEffect(() => setR(depart), [depart]);
  const nombre = (v: string) => Math.max(0, Math.round(Number(v) || 0));
  const erreur =
    r.defaut.quota < 1 ? 'Le quota par défaut doit être d’au moins 1 demande.' :
    r.essai.quota < 1 || r.essai.jours < 1 ? 'L’essai doit durer au moins 1 jour avec au moins 1 demande.' :
    r.seuils.ralenti <= r.seuils.alerte ? 'Le seuil de ralentissement doit être plus haut que le seuil d’alerte.' : '';
  const change = JSON.stringify(r) !== JSON.stringify(depart);
  return (
    <>
      <div className="grid gap-3.5 lg:grid-cols-2">
        <Panel className="p-5 sm:p-6">
          <h2 className="text-[17px] font-semibold">Service</h2>
          <div className="mt-4 flex items-center justify-between gap-4 rounded-xl bg-papier-2 p-4">
            <div>
              <p className="font-semibold">IA activée pour toute la plateforme</p>
              <p className="mt-1 text-[13px] text-encre-doux">La couper arrête l’IA dans toutes les écoles (en cas d’incident).</p>
            </div>
            <button
              role="switch"
              aria-checked={etat.actif}
              aria-label="IA activée pour toute la plateforme"
              onClick={etat.actif ? onCouper : onRallumer}
              className={clsx('relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors', etat.actif ? 'bg-valide' : 'bg-encre-pale')}
            >
              <span className={clsx('absolute top-1 size-5 rounded-full bg-white transition-[left]', etat.actif ? 'left-6' : 'left-1')} />
            </button>
          </div>
          <div className="mt-4">
            <Select label="Modèle utilisé" value={r.modele} onChange={(v) => setR({ ...r, modele: v })} options={MODELES} />
            <p className="mt-1.5 text-[12.5px] text-encre-doux">Vous pouvez changer de modèle ici. Le changement est noté au journal.</p>
          </div>
        </Panel>
        <Panel className="p-5 sm:p-6">
          <h2 className="text-[17px] font-semibold">Quota par défaut (offre Premium)</h2>
          <div className="mt-4 grid grid-cols-2 gap-3.5">
            <Champ label="Nombre de demandes"><input type="number" min={1} className="field-input" value={r.defaut.quota} onChange={(e) => setR({ ...r, defaut: { ...r.defaut, quota: nombre(e.target.value) } })} /></Champ>
            <Select label="Période" value={r.defaut.periode === 'jour' ? 'Par jour' : 'Par semaine'} onChange={(v) => setR({ ...r, defaut: { ...r.defaut, periode: v === 'Par jour' ? 'jour' : 'semaine' } })} options={['Par jour', 'Par semaine']} />
          </div>
          <p className="mt-3 text-[13px] text-encre-doux">Partagé entre toutes les secrétaires de l’école. Modifiable école par école dans l’onglet Écoles.</p>
        </Panel>
        <Panel className="p-5 sm:p-6">
          <h2 className="text-[17px] font-semibold">Essais gratuits (offres Essentiel et Établissement)</h2>
          <div className="mt-4 grid grid-cols-2 gap-3.5">
            <Champ label="Durée par défaut (jours)"><input type="number" min={1} className="field-input" value={r.essai.jours} onChange={(e) => setR({ ...r, essai: { ...r.essai, jours: nombre(e.target.value) } })} /></Champ>
            <Champ label="Quota pendant l’essai (par jour)"><input type="number" min={1} className="field-input" value={r.essai.quota} onChange={(e) => setR({ ...r, essai: { ...r.essai, quota: nombre(e.target.value) } })} /></Champ>
          </div>
          <p className="mt-3 text-[13px] text-encre-doux">Un essai par école. L’école est prévenue 3 jours avant la fin ; l’IA se coupe toute seule.</p>
        </Panel>
        <Panel className="p-5 sm:p-6">
          <h2 className="text-[17px] font-semibold">Protection anti-abus (par défaut)</h2>
          <div className="mt-4 grid grid-cols-2 gap-3.5">
            <Champ label="Alerte à (FCFA / mois)"><input type="number" min={0} step={1000} className="field-input" value={r.seuils.alerte} onChange={(e) => setR({ ...r, seuils: { ...r.seuils, alerte: nombre(e.target.value) } })} /></Champ>
            <Champ label="Ralentissement à (FCFA / mois)"><input type="number" min={0} step={1000} className="field-input" value={r.seuils.ralenti} onChange={(e) => setR({ ...r, seuils: { ...r.seuils, ralenti: nombre(e.target.value) } })} /></Champ>
          </div>
          <p className="mt-3 text-[13px] text-encre-doux">Coût de l’IA pour une école dans le mois. Réglable école par école.</p>
        </Panel>
      </div>
      {erreur && <p role="alert" className="mt-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm font-semibold text-stylo-700">{erreur}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={!change} onClick={() => setR(depart)}>Annuler</Button>
        <Button disabled={!change || !!erreur} onClick={() => onEnregistrer(r)}>Enregistrer les réglages</Button>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- Historique */

function Historique({ etat }: { etat: Etat }) {
  const [vue, setVue] = useState<'demandes' | 'reglages'>('demandes');
  const [ecole, setEcole] = useState('Toutes les écoles');
  const ecoles = ['Toutes les écoles', ...etablissements.filter((e) => demandes.some((d) => d[1] === e.id)).map((e) => e.nom)];
  const liste = demandes.filter((d) => ecole === 'Toutes les écoles' || nomEcole(d[1]) === ecole);
  return (
    <Panel>
      <div className="flex flex-wrap items-end justify-between gap-3 p-5 sm:px-6">
        <Segmented label="Type d’historique" value={vue} onChange={setVue} options={[{ value: 'demandes', label: 'Demandes des secrétaires' }, { value: 'reglages', label: 'Changements de réglages', count: etat.journal.length }]} />
        {vue === 'demandes' && <Select label="École" hideLabel value={ecole} onChange={setEcole} options={ecoles} className="w-full sm:w-72" />}
      </div>
      {vue === 'demandes' ? (
        <Table caption="Demandes faites à l’IA aujourd’hui" head={['Heure', 'École', 'Secrétaire', 'Demande', 'Statut', { label: 'Coût', align: 'right' }]} minWidth={860}>
          {liste.map((d, i) => (
            <tr key={i}>
              <Td className="font-mono text-xs text-encre-doux">{d[0]}</Td>
              <Td className="whitespace-nowrap font-semibold">{nomEcole(d[1])}</Td>
              <Td className="whitespace-nowrap">{d[2]}</Td>
              <Td className="text-encre-doux">{d[3]}</Td>
              <Td><Pill tone={d[4] === 'Confirmée' ? 'valide' : 'neutre'}>{d[4]}</Pill></Td>
              <Td className="whitespace-nowrap text-right chiffres">{d[5] ? `${fcfa(d[5])} FCFA` : '—'}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <Table caption="Changements de réglages de l’IA" head={['Date', 'Auteur', 'Action', 'Détail']} minWidth={760}>
          {etat.journal.map((j, i) => (
            <tr key={i}>
              <Td className="whitespace-nowrap font-mono text-xs text-encre-doux">{j.quand}</Td>
              <Td className="whitespace-nowrap">{j.qui}</Td>
              <Td><Pill tone={j.action.includes('coupée') || j.action.includes('retiré') ? 'stylo' : 'encre'} dot={false}>{j.action}</Pill></Td>
              <Td className="text-encre-doux">{j.detail}</Td>
            </tr>
          ))}
        </Table>
      )}
      <p className="border-t border-papier-ligne/70 px-5 py-3 text-xs text-encre-doux sm:px-6">Une demande annulée par la secrétaire au moment de la confirmation n’est pas comptée dans le quota.</p>
    </Panel>
  );
}

/* ---------------------------------------------------------------- Fenêtres */

function ModalModifier({ acces, onClose, onValider }: { acces: Acces; onClose: () => void; onValider: (a: Acces) => void }) {
  const [a, setA] = useState(acces);
  const nombre = (v: string) => Math.max(0, Math.round(Number(v) || 0));
  const erreur = a.quota < 1 ? 'Le quota doit être d’au moins 1 demande.' : a.ralenti <= a.alerte ? 'Le seuil de ralentissement doit être plus haut que le seuil d’alerte.' : '';
  return (
    <Modal
      title={`Modifier l’IA · ${nomEcole(acces.ecoleId)}`}
      lead={acces.type === 'essai' ? `Essai jusqu’au ${jj(new Date(acces.finEssai!))}.` : 'IA incluse dans l’offre Premium.'}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={!!erreur} onClick={() => onValider(a)}>Enregistrer</Button></>}
    >
      <div className="grid grid-cols-2 gap-3.5">
        <Champ label="Nombre de demandes"><input type="number" min={1} className="field-input" value={a.quota} onChange={(e) => setA({ ...a, quota: nombre(e.target.value) })} /></Champ>
        <Select label="Période" value={a.periode === 'jour' ? 'Par jour' : 'Par semaine'} onChange={(v) => setA({ ...a, periode: v === 'Par jour' ? 'jour' : 'semaine' })} options={['Par jour', 'Par semaine']} />
        <Champ label="Alerte à (FCFA / mois)"><input type="number" min={0} step={1000} className="field-input" value={a.alerte} onChange={(e) => setA({ ...a, alerte: nombre(e.target.value) })} /></Champ>
        <Champ label="Ralentissement à (FCFA / mois)"><input type="number" min={0} step={1000} className="field-input" value={a.ralenti} onChange={(e) => setA({ ...a, ralenti: nombre(e.target.value) })} /></Champ>
      </div>
      <p className="mt-3 text-[13px] text-encre-doux">Le quota est partagé entre toutes les secrétaires de l’école. Le changement est noté au journal.</p>
      {erreur && <p role="alert" className="mt-3 text-sm font-semibold text-stylo-700">{erreur}</p>}
    </Modal>
  );
}

function ModalRetirer({ acces, onClose, onValider }: { acces: Acces; onClose: () => void; onValider: (motif: string) => void }) {
  const [motif, setMotif] = useState('');
  return (
    <Modal
      title={`Retirer l’essai de ${nomEcole(acces.ecoleId)} ?`}
      lead="Les secrétaires de l’école ne pourront plus utiliser l’IA. L’école ne pourra pas recevoir un nouvel essai."
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button variant="danger" disabled={!motif.trim()} onClick={() => onValider(motif.trim())}>Retirer l’essai</Button></>}
    >
      <Champ label="Motif" note="Obligatoire. Noté au journal."><input className="field-input" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : utilisation abusive" /></Champ>
    </Modal>
  );
}

function ModalEssai({ etat, ecoleId, onClose, onValider }: { etat: Etat; ecoleId: number | null; onClose: () => void; onValider: (id: number, jours: number, quota: number, motif: string) => void }) {
  const possibles = etablissements.filter((e) => infoEcole(etat, e.id).peutEssai);
  const [id, setId] = useState<number | null>(ecoleId ?? possibles[0]?.id ?? null);
  const [jours, setJours] = useState(etat.essai.jours);
  const [quota, setQuota] = useState(etat.essai.quota);
  const [motif, setMotif] = useState('');
  const e = etablissements.find((x) => x.id === id);
  const auj = maintenant();
  const ok = id !== null && jours >= 1 && quota >= 1 && motif.trim();
  return (
    <Modal
      title="Donner un essai de l’IA"
      lead="Gratuit. L’IA se coupe toute seule à la fin de l’essai."
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button icon={Gift} disabled={!ok} onClick={() => id !== null && onValider(id, jours, quota, motif.trim())}>Donner l’essai</Button></>}
    >
      {!possibles.length ? (
        <p className="flex items-start gap-2 text-sm text-encre-doux"><Bot className="mt-0.5 size-4 shrink-0" aria-hidden />Aucune école ne peut recevoir d’essai : elles ont déjà l’IA, ont déjà eu un essai, sont en Premium ou sont suspendues.</p>
      ) : (
        <div className="grid gap-4">
          <div>
            <Select label="École" value={e?.nom ?? ''} onChange={(v) => setId(etablissements.find((x) => x.nom === v)?.id ?? null)} options={possibles.map((x) => x.nom)} />
            {e && <p className="mt-1.5 text-[12.5px] text-encre-doux">Offre {e.abonnement} · aucun essai déjà donné</p>}
          </div>
          <div className="grid grid-cols-2 gap-3.5">
            <Champ label="Durée (jours)" note={`Du ${jj(auj)} au ${jj(plusJours(auj, Math.max(jours, 1) - 1))}`}>
              <input type="number" min={1} max={90} className="field-input" value={jours} onChange={(ev) => setJours(Math.max(0, Math.round(Number(ev.target.value) || 0)))} />
            </Champ>
            <Champ label="Demandes par jour"><input type="number" min={1} className="field-input" value={quota} onChange={(ev) => setQuota(Math.max(0, Math.round(Number(ev.target.value) || 0)))} /></Champ>
          </div>
          <Champ label="Motif" note="Obligatoire. Noté au journal."><input className="field-input" value={motif} onChange={(ev) => setMotif(ev.target.value)} placeholder="Ex. : démonstration commerciale" /></Champ>
        </div>
      )}
    </Modal>
  );
}
