import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, FileText, Inbox, PauseCircle, Search, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, EmptyState, Modal, PageHeader, Panel, Pill, Segmented, Select, useToast, type PillTone } from '../../components/kit';
import { inviterAdministrateur } from '../../lib/administrateurs';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { fermerNotifications } from '../../lib/notifications';
import { ajouterEtablissement } from './Etablissements';
import { t } from '@/lib/langue';

/*
 * Interface n° 2 du Super Administrateur : Demandes d'inscription (cahier, section 4).
 * Examiner, mettre en examen, accepter (création de l'espace) ou rejeter avec motif obligatoire.
 *
 * Démonstration : données dans le navigateur (clé « fs.demandes »).
 * En production : table demandes_inscription, création de l'établissement et du compte admin
 * côté Laravel, envoi des identifiants par e-mail et SMS, trace dans journal_activites.
 */

type StatutDemande = 'nouvelle' | 'examen' | 'acceptee' | 'rejetee';
interface Demande {
  id: number;
  numero: string;
  recue: string; // ISO
  nom: string;
  type: string;
  ville: string;
  quartier: string;
  region: string;
  eleves: number;
  personnel: number; // admin + secrétaires prévus
  responsable: string;
  fonction: string;
  telephone: string;
  email: string;
  formule: 'Essentiel' | 'Établissement' | 'Premium';
  pieces: string[];
  verifs: boolean[];
  statut: StatutDemande;
  suivi: { quand: string; texte: string }[];
  motif?: string;
  etablissement?: { id: number; identifiant: string };
}

const CLE = 'fs.demandes';
const VERSION = 1;
const VERIFS = ['Le responsable a été appelé', 'L’autorisation d’ouverture est valide', 'L’offre et le prix ont été confirmés avec l’école'];
const MOTIFS = ['Autorisation d’ouverture manquante', 'Informations incomplètes ou fausses', 'Responsable injoignable', 'Établissement déjà inscrit', 'Autre'];
const OFFRES = { Essentiel: { prix: '25 000 FCFA / mois', limite: 500 }, 'Établissement': { prix: '40 000 FCFA / mois', limite: 1000 }, Premium: { prix: 'Sur devis', limite: Infinity } } as const;
const statuts: Record<StatutDemande, { label: string; ton: PillTone }> = {
  nouvelle: { label: 'Nouvelle', ton: 'orange' },
  examen: { label: 'En examen', ton: 'encre' },
  acceptee: { label: 'Acceptée', ton: 'valide' },
  rejetee: { label: 'Rejetée', ton: 'stylo' },
};
const COULEURS = ['#7C3AED', '#0E7490', '#B45309', '#15803D', '#BE123C', '#1D4ED8'];

const jour = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit', year: 'numeric' });
const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
const court = (iso: string) => `${new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' })} · ${heure(iso)}`;
const maintenantIso = () => maintenant().toISOString();
const ilYa = (jours: number, h: number, m: number) => { const d = maintenant(); d.setDate(d.getDate() - jours); d.setHours(h, m, 0, 0); return d.toISOString(); };

function initial(): Demande[] {
  const d = (x: Omit<Demande, 'suivi' | 'verifs' | 'pieces'> & Partial<Pick<Demande, 'suivi' | 'verifs' | 'pieces'>>): Demande => ({
    pieces: ['Autorisation d’ouverture.pdf', 'Pièce d’identité du responsable.jpg'],
    verifs: [false, false, false],
    suivi: [{ quand: x.recue, texte: 'Demande reçue depuis le site' }],
    ...x,
  });
  return [
    d({ id: 12, numero: 'DEM-0012', recue: ilYa(0, 8, 42), nom: 'Collège Polyvalent La Grâce', type: 'Secondaire (collège et lycée)', ville: 'Yaoundé', quartier: 'Mvog-Mbi', region: 'Centre', eleves: 650, personnel: 3, responsable: 'M. Daniel Essomba', fonction: 'Fondateur', telephone: '+237 6 77 88 12 40', email: 'lagrace.yaounde@gmail.com', formule: 'Établissement', statut: 'nouvelle', pieces: ['Autorisation d’ouverture (MINESEC).pdf', 'Pièce d’identité du responsable.jpg'] }),
    d({ id: 11, numero: 'DEM-0011', recue: ilYa(1, 17, 15), nom: 'École Bilingue Les Lauriers', type: 'Maternelle et primaire', ville: 'Douala', quartier: 'Bonamoussadi', region: 'Littoral', eleves: 280, personnel: 2, responsable: 'Mme Clarisse Ngo Mbock', fonction: 'Directrice', telephone: '+237 6 99 31 54 20', email: 'leslauriers.dla@gmail.com', formule: 'Essentiel', statut: 'nouvelle' }),
    d({ id: 10, numero: 'DEM-0010', recue: ilYa(2, 10, 3), nom: 'Institut Technique du Mungo', type: 'Enseignement technique', ville: 'Nkongsamba', quartier: 'Quartier 8', region: 'Littoral', eleves: 1400, personnel: 6, responsable: 'M. Joseph Ekwalla', fonction: 'Promoteur', telephone: '+237 6 55 10 77 63', email: 'itm.nkongsamba@gmail.com', formule: 'Premium', statut: 'nouvelle' }),
    d({ id: 9, numero: 'DEM-0009', recue: ilYa(4, 14, 30), nom: 'Lycée Privé Saint-Paul', type: 'Secondaire (collège et lycée)', ville: 'Bertoua', quartier: 'Tigaza', region: 'Est', eleves: 720, personnel: 4, responsable: 'Abbé Martin Ndongo', fonction: 'Principal', telephone: '+237 6 70 42 19 88', email: 'stpaul.bertoua@gmail.com', formule: 'Établissement', statut: 'examen', verifs: [true, false, false],
      suivi: [{ quand: ilYa(3, 9, 10), texte: 'Mise en examen · en attente de l’autorisation d’ouverture' }, { quand: ilYa(4, 14, 30), texte: 'Demande reçue depuis le site' }] }),
    d({ id: 8, numero: 'DEM-0008', recue: ilYa(13, 9, 15), nom: 'Lycée Privé Excellence', type: 'Secondaire (collège et lycée)', ville: 'Garoua', quartier: 'Roumdé Adjia', region: 'Nord', eleves: 390, personnel: 3, responsable: 'Mme Aïssatou Bello', fonction: 'Proviseure', telephone: '+237 6 70 33 44 11', email: 'excellence.garoua@gmail.com', formule: 'Établissement', statut: 'acceptee', verifs: [true, true, true],
      etablissement: { id: 4, identifiant: 'ETB-0004' },
      suivi: [{ quand: ilYa(11, 10, 0), texte: 'Acceptée · espace ETB-0004 créé · essai de 30 jours' }, { quand: ilYa(13, 9, 15), texte: 'Demande reçue depuis le site' }] }),
    d({ id: 7, numero: 'DEM-0007', recue: ilYa(19, 11, 50), nom: 'École Le Bon Départ', type: 'Maternelle et primaire', ville: 'Maroua', quartier: 'Domayo', region: 'Extrême-Nord', eleves: 120, personnel: 2, responsable: 'M. Ibrahim Moussa', fonction: 'Fondateur', telephone: '+237 6 94 70 11 05', email: 'bondepart.maroua@gmail.com', formule: 'Essentiel', statut: 'rejetee', motif: 'Autorisation d’ouverture manquante · Merci de joindre l’autorisation et de refaire la demande.',
      suivi: [{ quand: ilYa(18, 15, 20), texte: 'Rejetée · Autorisation d’ouverture manquante' }, { quand: ilYa(19, 11, 50), texte: 'Demande reçue depuis le site' }] }),
  ];
}

function charger(): Demande[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.demandes;
  } catch {
    /* stockage indisponible */
  }
  return initial();
}

/** Demandes en cours (nouvelles ou en examen), lues par l'assistant du Super Admin. */
// eslint-disable-next-line react-refresh/only-export-components
export function demandesEnCours() {
  return charger().filter((d) => d.statut === 'nouvelle' || d.statut === 'examen').map((d) => ({ numero: d.numero, nom: d.nom, ville: d.ville, formule: d.formule, statut: d.statut, recue: d.recue }));
}

/** Nombre de demandes nouvelles, pour la pastille du menu. */
// eslint-disable-next-line react-refresh/only-export-components
export function nombreDemandesNouvelles() {
  return charger().filter((d) => d.statut === 'nouvelle').length;
}

type Filtre = 'traiter' | StatutDemande | 'toutes';

export default function Demandes() {
  const toast = useToast();
  const [demandes, setDemandes] = useState<Demande[]>(charger);
  const [filtre, setFiltre] = useState<Filtre>('traiter');
  const [params] = useSearchParams();
  const [q, setQ] = useState(() => params.get('q') ?? '');
  const [choisie, setChoisie] = useState<number | null>(() => charger()[0]?.id ?? null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [accepter, setAccepter] = useState<Demande | null>(null);
  const [rejeter, setRejeter] = useState<Demande | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CLE, JSON.stringify({ v: VERSION, demandes }));
      window.dispatchEvent(new Event('fs:demandes'));
    } catch {
      /* rien */
    }
  }, [demandes]);

  const maj = (id: number, f: (d: Demande) => Partial<Demande>, texte?: string) => {
    if (texte) {
      const d = demandes.find((x) => x.id === id);
      const [etape, ...reste] = texte.split(' · ');
      const action = etape === 'Acceptée' ? 'Demande acceptée' : etape === 'Rejetée' ? 'Demande rejetée' : 'Demande mise en examen';
      noterJournal({ ecole: d?.nom ?? '—', categorie: 'demande', action, detail: [d?.numero, ...reste].filter(Boolean).join(' · '), sensible: etape !== 'Mise en examen' });
      if (d && (etape === 'Acceptée' || etape === 'Rejetée')) fermerNotifications('demande', d.numero, etape === 'Acceptée' ? 'Demande acceptée' : 'Demande rejetée');
    }
    setDemandes((l) => l.map((d) => (d.id === id ? { ...d, ...f(d), suivi: texte ? [{ quand: maintenantIso(), texte }, ...d.suivi] : d.suivi } : d)));
  };

  const tv = q.trim().toLowerCase();
  const correspond = (d: Demande) => filtre === 'toutes' || (filtre === 'traiter' ? d.statut === 'nouvelle' || d.statut === 'examen' : d.statut === filtre);
  const liste = demandes.filter(correspond).filter((d) => !tv || [d.nom, d.ville, d.region, d.responsable, d.numero].some((x) => x.toLowerCase().includes(tv)));
  const n = (s: StatutDemande) => demandes.filter((d) => d.statut === s).length;
  const active = liste.find((d) => d.id === choisie) ?? liste[0] ?? null;

  const ouvrir = (id: number) => {
    setChoisie(id);
    setMobileDetail(true);
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <div className={clsx(mobileDetail && 'hidden lg:block')}>
        <PageHeader title={t('Demandes d’inscription')} lead="Les écoles qui veulent utiliser Franck School. Vous acceptez ou rejetez chaque demande ; un rejet demande toujours un motif." />
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">{t('Chercher une demande')}</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-encre-pale" aria-hidden />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Nom, ville ou responsable')} className="field-input pl-10" />
          </label>
          <Segmented
            label={t('Filtrer les demandes')}
            value={filtre}
            onChange={setFiltre}
            options={[
              { value: 'traiter', label: 'À traiter', count: n('nouvelle') + n('examen') },
              { value: 'nouvelle', label: 'Nouvelles', count: n('nouvelle') },
              { value: 'examen', label: 'En examen', count: n('examen') },
              { value: 'acceptee', label: 'Acceptées', count: n('acceptee') },
              { value: 'rejetee', label: 'Rejetées', count: n('rejetee') },
              { value: 'toutes', label: 'Toutes', count: demandes.length },
            ]}
          />
        </div>
      </div>

      {!liste.length ? (
        <Panel><EmptyState icon={Inbox} title={t('Aucune demande')} text={filtre === 'traiter' ? 'Toutes les demandes ont été traitées.' : 'Aucune demande ne correspond.'} /></Panel>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[360px_1fr]">
          <Panel className={clsx('overflow-hidden', mobileDetail && 'hidden lg:block')}>
            <ul className="divide-y divide-papier-ligne/70">
              {liste.map((d) => (
                <li key={d.id}>
                  <button
                    onClick={() => ouvrir(d.id)}
                    aria-current={active?.id === d.id ? 'true' : undefined}
                    className={clsx('w-full cursor-pointer px-5 py-4 text-left transition-colors hover:bg-papier/60', active?.id === d.id && 'lg:bg-brand-50/60 lg:shadow-[inset_3px_0_0_rgb(var(--brand-700))]')}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="font-semibold text-encre">{t(d.nom)}</span>
                      <Pill tone={statuts[d.statut].ton} dot={false}>{t(statuts[d.statut].label)}</Pill>
                    </span>
                    <span className="mt-1 block text-[13px] text-encre-doux">{t(d.ville)} · {t(d.region)} · ~ {d.eleves.toLocaleString('fr-FR')} {t('élèves')}</span>
                    <span className="mt-1 block text-[12.5px] text-encre-doux">{t('Reçue le')} {court(d.recue)} {t('· souhaite')} <b className="text-encre">{t(d.formule)}{d.formule === 'Premium' ? t(' (devis)') : ''}</b></span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          {active && (
            <div className={clsx('min-w-0', !mobileDetail && 'hidden lg:block')}>
              <button onClick={() => setMobileDetail(false)} className="mb-3 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand-700 lg:hidden">
                <ArrowLeft className="size-4" aria-hidden />{t('Toutes les demandes')}
              </button>
              <Detail
                d={active}
                onVerif={(i) => maj(active.id, (d) => ({ verifs: d.verifs.map((v, j) => (j === i ? !v : v)) }))}
                onExamen={() => { maj(active.id, () => ({ statut: 'examen' }), 'Mise en examen'); toast(t('{nom} est en examen.', { nom: active.nom })); }}
                onAccepter={() => setAccepter(active)}
                onRejeter={() => setRejeter(active)}
                onPiece={(p) => toast(t('Démonstration : « {p} » s’ouvrira quand le serveur sera branché.', { p }))}
              />
            </div>
          )}
        </div>
      )}

      {accepter && (
        <ModalAccepter
          d={accepter}
          onClose={() => setAccepter(null)}
          onValider={(formule, essai) => {
            const auj = maintenant();
            const fin = new Date(auj);
            if (essai) fin.setDate(fin.getDate() + 30);
            else fin.setMonth(fin.getMonth() + 1);
            const etab = ajouterEtablissement({
              nom: accepter.nom, ville: accepter.ville, region: accepter.region, adresse: `Quartier ${accepter.quartier}`, telephone: accepter.telephone, email: accepter.email,
              responsable: accepter.responsable, inscription: auj.toISOString(), formule, statut: essai ? 'essai' : 'actif', echeance: fin.toISOString(),
              eleves: 0, utilisateurs: 1, connexions7j: 0, recouvrement: 0, couleur: COULEURS[accepter.id % COULEURS.length],
              evenements: [
                { quand: `${jour(auj.toISOString())} ${heure(auj.toISOString())}`, texte: `Espace créé · formule ${formule}${essai ? ' · essai de 30 jours' : ''}` },
                { quand: `${jour(auj.toISOString())} ${heure(auj.toISOString())}`, texte: `Demande ${accepter.numero} acceptée` },
              ],
            });
            const admin = inviterAdministrateur({ ecoleId: etab.id, nom: accepter.responsable, fonction: 'Responsable', email: accepter.email, telephone: accepter.telephone, canaux: ['email', 'sms'] });
            noterJournal({ ecole: accepter.nom, categorie: 'utilisateur', action: 'Administrateur invité', detail: `${admin.nom} · ${admin.email} · lien envoyé par e-mail et SMS` });
            maj(accepter.id, () => ({ statut: 'acceptee', formule, etablissement: etab }), `Acceptée · espace ${etab.identifiant} créé · ${formule}${essai ? ' · essai de 30 jours' : ''}`);
            setAccepter(null);
            toast(t('Espace créé pour {nom} ({identifiant}). Lien d’activation envoyé au responsable.', { nom: accepter.nom, identifiant: etab.identifiant }));
          }}
        />
      )}
      {rejeter && (
        <ModalRejeter
          d={rejeter}
          onClose={() => setRejeter(null)}
          onValider={(motif) => {
            maj(rejeter.id, () => ({ statut: 'rejetee', motif }), `Rejetée · ${motif.split(' · ')[0]}`);
            setRejeter(null);
            toast(t('Demande de {nom} rejetée. Le motif est envoyé au responsable.', { nom: rejeter.nom }));
          }}
        />
      )}
    </>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return <div className="min-w-0"><dt className="text-[13px] text-encre-doux">{t(k)}</dt><dd className="mt-0.5 break-words font-semibold">{t(v)}</dd></div>;
}

function Detail({ d, onVerif, onExamen, onAccepter, onRejeter, onPiece }: { d: Demande; onVerif: (i: number) => void; onExamen: () => void; onAccepter: () => void; onRejeter: () => void; onPiece: (p: string) => void }) {
  const ouverte = d.statut === 'nouvelle' || d.statut === 'examen';
  const offre = OFFRES[d.formule];
  const personnes = d.eleves + d.personnel;
  const tout = d.verifs.every(Boolean);
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-papier-ligne/70 px-5 py-5 sm:px-6">
        <div className="min-w-0">
          <h2 className="font-display text-[22px] font-bold leading-tight tracking-[-0.02em]">{t(d.nom)}</h2>
          <p className="mt-1 text-[13.5px] text-encre-doux">{t('Demande n°')} {t(d.numero)} {t('· reçue le')} {jour(d.recue)} {t('à')} {heure(d.recue)} {t('· depuis le site')}</p>
        </div>
        <Pill tone={statuts[d.statut].ton} dot={false}>{t(statuts[d.statut].label)}</Pill>
      </div>
      <div className="grid gap-6 px-5 py-5 text-sm sm:px-6">
        {d.statut === 'acceptee' && d.etablissement && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-valide-50 px-4 py-3 font-semibold text-valide-700">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />{t('Espace créé :')} {t(d.etablissement.identifiant)}.
            <Link to={`/plateforme/etablissements?fiche=${d.etablissement.id}`} className="underline">{t('Voir la fiche de l’établissement')}</Link>
          </p>
        )}
        {d.statut === 'rejetee' && (
          <p className="flex items-start gap-2 rounded-xl bg-stylo-50 px-4 py-3 font-semibold text-stylo-700"><XCircle className="mt-0.5 size-4 shrink-0" aria-hidden /><span>{t('Rejetée. Motif :')} {d.motif}</span></p>
        )}
        <section>
          <h3 className="mb-3 text-[15px] font-bold">{t('L’établissement')}</h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2">
            <Info k="Type" v={d.type} /><Info k="Ville" v={`${d.ville}, quartier ${d.quartier}`} />
            <Info k="Élèves (estimation)" v={`~ ${d.eleves.toLocaleString('fr-FR')} élèves`} /><Info k="Personnel prévu" v={`1 admin · ${d.personnel - 1} secrétaire${d.personnel > 2 ? 's' : ''}`} />
          </dl>
        </section>
        <section>
          <h3 className="mb-3 text-[15px] font-bold">{t('Le responsable')}</h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2">
            <Info k="Nom" v={d.responsable} /><Info k="Fonction" v={d.fonction} /><Info k="Téléphone" v={d.telephone} /><Info k="E-mail" v={d.email} />
          </dl>
        </section>
        <section>
          <h3 className="mb-3 text-[15px] font-bold">{t('Offre souhaitée')}</h3>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-papier px-4 py-3">
            <span className="font-semibold">{t(d.formule)} · {t(offre.prix)}</span>
            {personnes <= offre.limite ? (
              <span className="inline-flex items-center gap-1 text-[13px] font-medium text-valide-700"><Check className="size-3.5" aria-hidden />{personnes.toLocaleString('fr-FR')} {t('personnes')}{Number.isFinite(offre.limite) ? ` ≤ ${offre.limite.toLocaleString('fr-FR')}` : ''}</span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-stylo-700"><AlertTriangle className="size-3.5" aria-hidden />{personnes.toLocaleString('fr-FR')} {t('personnes : dépasse')} {offre.limite.toLocaleString('fr-FR')}</span>
            )}
          </div>
        </section>
        <section>
          <h3 className="mb-3 text-[15px] font-bold">{t('Pièces jointes')}</h3>
          <ul className="space-y-2">
            {d.pieces.map((p) => (
              <li key={p} className="flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 ring-1 ring-inset ring-papier-ligne">
                <span className="flex min-w-0 items-center gap-2"><FileText className="size-4 shrink-0 text-encre-pale" aria-hidden /><span className="truncate">{t(p)}</span></span>
                <button onClick={() => onPiece(p)} className="cursor-pointer font-semibold text-brand-700 hover:underline" aria-label={t('Voir {p}', { p })}>{t('Voir')}</button>
              </li>
            ))}
          </ul>
        </section>
        {ouverte && (
          <section>
            <h3 className="mb-2 text-[15px] font-bold">{t('Vérifications avant d’accepter')}</h3>
            <ul>
              {VERIFS.map((v, i) => (
                <li key={v}>
                  <label className="flex cursor-pointer items-center gap-3 py-1.5">
                    <input type="checkbox" checked={d.verifs[i]} onChange={() => onVerif(i)} className="size-5 shrink-0 cursor-pointer accent-[rgb(var(--brand-700))]" />
                    {t(v)}
                  </label>
                </li>
              ))}
            </ul>
            {!tout && <p className="mt-1 text-[12.5px] text-encre-doux">{t('Cochez les trois vérifications pour pouvoir accepter.')}</p>}
          </section>
        )}
        <section>
          <h3 className="mb-2 text-[15px] font-bold">{t('Suivi')}</h3>
          <ol className="space-y-2.5">
            {d.suivi.map((s, i) => (
              <li key={i} className="border-l-2 border-brand-200 pl-3"><p className="font-mono text-xs text-encre-doux">{court(s.quand)}</p><p className="font-medium">{t(s.texte)}</p></li>
            ))}
          </ol>
        </section>
      </div>
      {ouverte && (
        <div className="flex flex-wrap justify-end gap-2 border-t border-papier-ligne/70 bg-papier/60 px-5 py-4 sm:px-6">
          <Button variant="secondary" className="text-stylo-700 ring-stylo-100" icon={XCircle} onClick={onRejeter}>{t('Rejeter')}</Button>
          {d.statut === 'nouvelle' && <Button variant="secondary" icon={PauseCircle} onClick={onExamen}>{t('Mettre en examen')}</Button>}
          <Button variant="success" icon={CheckCircle2} disabled={!tout} onClick={onAccepter}>{t('Accepter et créer l’espace')}</Button>
        </div>
      )}
    </Panel>
  );
}

function ModalAccepter({ d, onClose, onValider }: { d: Demande; onClose: () => void; onValider: (formule: Demande['formule'], essai: boolean) => void }) {
  const [formule, setFormule] = useState<Demande['formule']>(d.formule);
  const [debut, setDebut] = useState('Essai gratuit de 30 jours');
  const personnes = d.eleves + d.personnel;
  const trop = personnes > OFFRES[formule].limite;
  return (
    <Modal
      title={t('Accepter et créer l’espace')}
      lead={`${d.nom} sera ajouté à vos établissements.`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button variant="success" disabled={trop} onClick={() => onValider(formule, debut.startsWith('Essai'))}>{t('Créer l’espace')}</Button></>}
    >
      <div className="grid gap-4">
        <Select label={t('Formule')} value={`${formule} · ${OFFRES[formule].prix}`} onChange={(v) => setFormule(v.split(' · ')[0] as Demande['formule'])} options={(Object.keys(OFFRES) as Demande['formule'][]).map((f) => `${f} · ${OFFRES[f].prix}`)} />
        {trop && <p role="alert" className="-mt-2 text-sm font-semibold text-stylo-700">{personnes.toLocaleString('fr-FR')} {t('personnes : cette formule est limitée à')} {OFFRES[formule].limite.toLocaleString('fr-FR')}.</p>}
        <Select label={t('Début')} value={debut} onChange={setDebut} options={['Essai gratuit de 30 jours', 'Abonnement payant dès aujourd’hui']} />
        <div>
          <span className="field-label">{t('Compte administrateur')}</span>
          <p className="rounded-xl bg-papier px-4 py-3 font-medium">{t(d.responsable)} · {t(d.email)}</p>
        </div>
        <p className="rounded-xl bg-valide-50 px-4 py-3 text-[13.5px] text-valide-700">{t('Le responsable reçoit un lien d’activation par e-mail et SMS, valable 72 heures. Il choisit lui-même son mot de passe ; vous ne le voyez jamais.')}</p>
      </div>
    </Modal>
  );
}

function ModalRejeter({ d, onClose, onValider }: { d: Demande; onClose: () => void; onValider: (motif: string) => void }) {
  const [motif, setMotif] = useState('— Choisir un motif —');
  const [precisions, setPrecisions] = useState('');
  const choisi = motif !== '— Choisir un motif —';
  const ok = choisi && (motif !== 'Autre' || precisions.trim());
  return (
    <Modal
      title={t('Rejeter la demande ?')}
      lead={`${d.nom}. Le responsable recevra le motif par e-mail et SMS.`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button variant="danger" disabled={!ok} onClick={() => onValider(precisions.trim() ? `${motif} · ${precisions.trim()}` : motif)}>{t('Rejeter la demande')}</Button></>}
    >
      <div className="grid gap-4">
        <Select label={t('Motif')} value={motif} onChange={setMotif} options={['— Choisir un motif —', ...MOTIFS]} />
        <label className="block">
          <span className="field-label">{t('Précisions')}{motif === 'Autre' ? '' : t(' (facultatif)')}</span>
          <textarea rows={3} className="field-input min-h-24 py-3" value={precisions} onChange={(e) => setPrecisions(e.target.value)} placeholder={t('Ex. : merci de joindre l’autorisation et de refaire la demande.')} />
        </label>
        <p className="text-[12.5px] text-encre-doux">{t('Le motif est obligatoire et noté au journal. L’école pourra refaire une demande.')}</p>
      </div>
    </Modal>
  );
}
