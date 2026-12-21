import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { AlertTriangle, Building2, Download, Link2, ChevronRight, Mail, MapPin, Pencil, Phone, Play, Plus, Search, ShieldOff, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Drawer, EmptyState, Gauge, Modal, PageHeader, Panel, Pill, Segmented, Select, Table, Td, useToast, type PillTone } from '../../components/kit';
import { etablissements as base } from '../../data/demo';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { ErreurApi, MODE_API, telechargerFichier } from '../../lib/api';
import { changerLienEcole, changerStatutEcole, chargerEtablissements, chargerFiche, modifierEcole } from '../../lib/etablissementsServeur';
import { t } from '@/lib/langue';

/*
 * Interface n° 4 du Super Administrateur : Gestion des établissements (cahier, section 4).
 * Liste, recherche, filtres, fiche complète, modification, suspension et réactivation.
 * La suspension bloque l'accès mais ne supprime jamais les données scolaires.
 *
 * Démonstration : données dans le navigateur (clé « fs.etablissements »).
 * Mode serveur (lot 7b) : table etablissements, abonnements, historique_abonnements et journal.
 * Suspendre et réactiver demandent toujours un motif, écrit dans l'historique.
 */

/** « grace » : abonnement fini, jours en plus en cours (décision 094) ; tout marche encore. */
export type Statut = 'actif' | 'essai' | 'grace' | 'suspendu' | 'expire' | 'cloture';
interface Evenement { quand: string; texte: string }
export interface Ecole {
  id: number;
  identifiant: string;
  nom: string;
  ville: string;
  region: string;
  adresse: string;
  telephone: string;
  email: string;
  responsable: string;
  inscription: string;
  formule: string;
  statut: Statut;
  echeance: string;
  eleves: number;
  utilisateurs: number;
  connexions7j: number;
  recouvrement: number;
  couleur: string;
  motifSuspension?: string;
  /** Lien de l'école (mode serveur), ex. « etoiles-be6 ». */
  lien?: string;
  /** Dernier jour d'accès (fin + jours en plus), en mode serveur. */
  finAcces?: string;
  evenements: Evenement[];
}

const CLE = 'fs.etablissements';
const VERSION = 1;
const LIMITES: Record<string, number | null> = { Essentiel: 500, 'Établissement': 1000, Premium: null };
const statuts: Record<Statut, { label: string; ton: PillTone }> = {
  actif: { label: 'Actif', ton: 'valide' },
  essai: { label: 'En essai', ton: 'encre' },
  grace: { label: 'À payer', ton: 'orange' },
  suspendu: { label: 'Suspendu', ton: 'stylo' },
  expire: { label: 'Abonnement expiré', ton: 'orange' },
  cloture: { label: 'Clôturé', ton: 'neutre' },
};
const date = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit', year: 'numeric' });
const horodatage = () => { const d = maintenant(); return `${date(d.toISOString())} ${d.toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' })}`; };

const extras: Record<number, Omit<Ecole, 'id' | 'nom' | 'ville' | 'region' | 'eleves' | 'utilisateurs' | 'recouvrement' | 'couleur' | 'formule' | 'statut' | 'evenements'>> = {
  1: { identifiant: 'ETB-0001', adresse: 'Quartier Bastos, rue 1.792', telephone: '+237 6 77 12 34 56', email: 'contact@lesetoiles.cm', responsable: 'M. Paul Mbarga', inscription: '2026-09-02', echeance: '2026-12-31', connexions7j: 412 },
  2: { identifiant: 'ETB-0002', adresse: 'Akwa, boulevard de la Liberté', telephone: '+237 6 99 45 12 78', email: 'direction@saintjoseph.cm', responsable: 'Sœur Marie Ngo Nkot', inscription: '2026-08-18', echeance: '2027-01-31', connexions7j: 655 },
  3: { identifiant: 'ETB-0003', adresse: 'Tamdja, face marché B', telephone: '+237 6 55 87 21 09', email: 'lareussite@gmail.com', responsable: 'M. Jean Fotso', inscription: '2026-09-10', echeance: '2026-12-15', connexions7j: 198 },
  4: { identifiant: 'ETB-0004', adresse: 'Quartier Roumdé Adjia', telephone: '+237 6 70 33 44 11', email: 'excellence.garoua@gmail.com', responsable: 'Mme Aïssatou Bello', inscription: '2026-11-20', echeance: '2026-12-20', connexions7j: 87 },
  5: { identifiant: 'ETB-0005', adresse: 'Commercial Avenue', telephone: '+237 6 51 09 88 77', email: 'bourgeons.bamenda@gmail.com', responsable: 'Mrs Grace Ndi', inscription: '2026-01-12', echeance: '2026-10-31', connexions7j: 0 },
};

function initial(): Ecole[] {
  const ecoles: Ecole[] = base.map((e) => ({
    ...extras[e.id],
    id: e.id,
    nom: e.nom,
    ville: e.ville,
    region: e.region,
    eleves: e.eleves,
    utilisateurs: e.utilisateurs,
    recouvrement: e.recouvrement,
    couleur: e.couleur,
    formule: e.abonnement === 'Essai 30 j' ? 'Établissement' : e.abonnement,
    statut: e.statut as Statut,
    motifSuspension: e.statut === 'suspendu' ? 'Abonnement impayé depuis le 31/10' : undefined,
    evenements: [
      ...(e.statut === 'suspendu' ? [{ quand: '05/11/2026 09:30', texte: 'Établissement suspendu · Abonnement impayé depuis le 31/10' }] : []),
      { quand: date(extras[e.id].inscription) + ' 10:00', texte: e.statut === 'essai' ? 'Espace créé · essai de 30 jours' : `Espace créé · formule ${e.abonnement}` },
      { quand: date(extras[e.id].inscription) + ' 09:15', texte: 'Demande d’inscription acceptée' },
    ],
  }));
  ecoles.push({
    id: 6, identifiant: 'ETB-0006', nom: 'Groupe Scolaire Horizon', ville: 'Ebolowa', region: 'Sud', adresse: 'Quartier Mvog-Betsi', telephone: '+237 6 94 22 10 03', email: 'horizon.ebolowa@gmail.com',
    responsable: 'M. Serge Obiang', inscription: '2026-02-03', formule: 'Essentiel', statut: 'expire', echeance: '2026-11-30', eleves: 302, utilisateurs: 12, connexions7j: 0, recouvrement: 58, couleur: '#0369A1',
    evenements: [{ quand: '30/11/2026 23:59', texte: 'Abonnement expiré · accès bloqué, données conservées' }, { quand: '03/02/2026 10:00', texte: 'Espace créé · formule Essentiel' }],
  });
  return ecoles;
}

function charger(): Ecole[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.ecoles;
  } catch {
    /* stockage indisponible */
  }
  return initial();
}

/** Liste actuelle des établissements (démonstration : stockage navigateur). */
// eslint-disable-next-line react-refresh/only-export-components
export function listeEtablissements(): Ecole[] {
  return charger();
}

/** Ajoute un établissement (après acceptation d'une demande ou création manuelle). Démonstration : stockage navigateur. */
// eslint-disable-next-line react-refresh/only-export-components
export function ajouterEtablissement(e: Omit<Ecole, 'id' | 'identifiant'>): Pick<Ecole, 'id' | 'identifiant'> {
  const ecoles = charger();
  const id = Math.max(0, ...ecoles.map((x) => x.id)) + 1;
  const identifiant = `ETB-${String(id).padStart(4, '0')}`;
  ecoles.push({ ...e, id, identifiant });
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, ecoles }));
  } catch {
    /* rien */
  }
  return { id, identifiant };
}

/** Met à jour un établissement depuis une autre page (abonnement renouvelé, formule changée). */
// eslint-disable-next-line react-refresh/only-export-components
export function majEtablissement(id: number, patch: Partial<Ecole>, evenement: string) {
  const ecoles = charger().map((e) => (e.id === id ? { ...e, ...patch, evenements: [{ quand: horodatage(), texte: evenement }, ...e.evenements] } : e));
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, ecoles }));
  } catch {
    /* rien */
  }
}

type Filtre = 'tous' | 'echeance' | Statut;

/** Bientôt à échéance : encore ouverte, fin dans 30 jours au plus (ou déjà dans les jours en plus). */
const aEcheance = (e: Ecole) => e.statut === 'grace' || ((e.statut === 'actif' || e.statut === 'essai') && new Date(e.echeance).getTime() - maintenant().getTime() <= 30 * 86_400_000);

export default function Etablissements() {
  const toast = useToast();
  const enCours = useRef(false);
  const navigate = useNavigate();
  const [ecoles, setEcoles] = useState<Ecole[]>(() => (MODE_API ? [] : charger()));
  const [chargement, setChargement] = useState(MODE_API);
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [formule, setFormule] = useState('Toutes les formules');
  const [params, setParams] = useSearchParams();
  const [ouverte, setOuverteBrut] = useState<number | null>(() => Number(params.get('fiche')) || null);
  const setOuverte = (id: number | null) => { setOuverteBrut(id); if (!id && params.has('fiche')) setParams({}, { replace: true }); };
  const [edition, setEdition] = useState<Ecole | null>(null);
  const [suspension, setSuspension] = useState<Ecole | null>(null);
  const [reactivation, setReactivation] = useState<Ecole | null>(null);
  const [changeLien, setChangeLien] = useState<Ecole | null>(null);

  useEffect(() => {
    if (!MODE_API) return;
    chargerEtablissements()
      .then(setEcoles)
      .catch((e: unknown) => toast(e instanceof ErreurApi ? t(e.premier) : t('Liste des écoles indisponible.')))
      .finally(() => setChargement(false));
  }, [toast]);

  // Mode serveur : la fiche ouverte est relue pour avoir son historique.
  useEffect(() => {
    if (!MODE_API || !ouverte) return;
    chargerFiche(ouverte).then(remplacer).catch(() => undefined);
  }, [ouverte]);

  useEffect(() => {
    if (MODE_API) return;
    try {
      localStorage.setItem(CLE, JSON.stringify({ v: VERSION, ecoles }));
    } catch {
      /* rien */
    }
  }, [ecoles]);

  const remplacer = (n: Ecole) => setEcoles((l) => l.map((e) => (e.id === n.id ? n : e)));
  /** Mode serveur : envoie, remplace la ligne, et renvoie false si le serveur refuse (message affiché). */
  const envoyer = async (action: () => Promise<Ecole>, ok: string) => {
    if (enCours.current) return false; // double clic : une seule demande
    enCours.current = true;
    try {
      remplacer(await action());
      toast(t(ok));
      return true;
    } catch (e) {
      toast(e instanceof ErreurApi ? t(e.premier) : t('Le changement n’a pas été enregistré.'));
      return false;
    } finally {
      enCours.current = false;
    }
  };

  const maj = (id: number, f: (e: Ecole) => Ecole, evenement: string) => {
    const [action, ...reste] = evenement.split(' · ');
    noterJournal({ ecole: ecoles.find((e) => e.id === id)?.nom ?? '—', categorie: 'etablissement', action, detail: reste.join(' · '), sensible: /suspendu|réactivé/i.test(action) });
    setEcoles((l) => l.map((e) => (e.id === id ? { ...f(e), evenements: [{ quand: horodatage(), texte: evenement }, ...e.evenements] } : e)));
  };

  // Archive .zip (Excel + copie complète) : surtout quand une école arrête (décision 094).
  const archiveEnCours = useRef(false);
  const archive = async (e: Ecole) => {
    if (!MODE_API) {
      toast(t('Démonstration : l’archive (.zip avec les fichiers Excel) se télécharge avec le serveur.'));
      return;
    }
    if (archiveEnCours.current) return; // un seul .zip à la fois (double clic)
    archiveEnCours.current = true;
    toast(t('Préparation de l’archive… cela peut prendre quelques secondes.'));
    try {
      await telechargerFichier(`/plateforme/etablissements/${e.id}/archive`, `archive-${e.identifiant}.zip`, 'L’archive');
    } catch (err: unknown) {
      toast(err instanceof ErreurApi ? t(err.premier) : t('L’archive n’a pas pu être téléchargée.'));
    } finally {
      archiveEnCours.current = false;
    }
  };

  const tv = q.trim().toLowerCase();
  const liste = ecoles
    .filter((e) => filtre === 'tous' || (filtre === 'echeance' ? aEcheance(e) : e.statut === filtre))
    .filter((e) => formule === 'Toutes les formules' || e.formule === formule)
    .filter((e) => !tv || [e.nom, e.identifiant, e.ville, e.region].some((x) => x.toLowerCase().includes(tv)));
  const compte = (s: Statut) => ecoles.filter((e) => e.statut === s).length;
  const fiche = ecoles.find((e) => e.id === ouverte) ?? null;

  return (
    <>
      <PageHeader
        title={t('Gestion des établissements')}
        lead="Les données de chaque école restent isolées. Suspendre bloque l’accès, mais ne supprime jamais les données."
        actions={<Button icon={Plus} onClick={() => navigate('/plateforme/etablissements/nouveau')}>{t('Nouvel établissement')}</Button>}
      />
      <Panel>
        <div className="flex flex-col gap-3 p-5 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative block w-full sm:w-80">
              <span className="sr-only">{t('Chercher un établissement')}</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-encre-pale" aria-hidden />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Nom, identifiant, ville ou région')} className="field-input pl-10" />
            </label>
            <Select label={t('Formule')} hideLabel value={formule} onChange={setFormule} options={['Toutes les formules', 'Essentiel', 'Établissement', 'Premium']} className="w-full sm:w-56" />
          </div>
          <Segmented
            label={t('Statut')}
            value={filtre}
            onChange={setFiltre}
            options={[
              { value: 'tous', label: 'Tous', count: ecoles.length },
              { value: 'actif', label: 'Actifs', count: compte('actif') },
              { value: 'echeance', label: 'Bientôt à échéance', count: ecoles.filter(aEcheance).length },
              { value: 'essai', label: 'En essai', count: compte('essai') },
              { value: 'grace', label: 'À payer', count: compte('grace') },
              { value: 'suspendu', label: 'Suspendus', count: compte('suspendu') },
              { value: 'expire', label: 'Expirés', count: compte('expire') },
              { value: 'cloture', label: 'Clôturés', count: compte('cloture') },
            ]}
          />
        </div>
        {chargement ? (
          <p className="border-t border-papier-ligne/70 px-6 py-8 text-sm text-encre-doux">{t('Chargement des écoles…')}</p>
        ) : !liste.length ? (
          <EmptyState icon={Building2} title={t('Aucun établissement')} text="Aucun établissement ne correspond à la recherche ou au filtre." />
        ) : (
          <>
            <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 md:hidden">
              {liste.map((e) => (
                <li key={e.id}>
                  <button onClick={() => setOuverte(e.id)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left hover:bg-papier/60">
                    <Pastille e={e} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{t(e.nom)}</p>
                      <p className="text-xs text-encre-doux">{t(e.identifiant)} · {t(e.ville)} · {t(e.formule)}</p>
                      <div className="mt-1.5"><Pill tone={statuts[e.statut].ton}>{t(statuts[e.statut].label)}</Pill></div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-encre-pale" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
              <Table caption="Établissements" head={['Établissement', 'Ville', 'Formule', 'Personnes', 'Statut', 'Échéance', { label: 'Actions', sr: true }]} minWidth={940}>
                {liste.map((e) => (
                  <tr key={e.id} className="cursor-pointer hover:bg-papier/60" onClick={() => setOuverte(e.id)}>
                    <Td>
                      <div className="flex min-w-[230px] items-center gap-3">
                        <Pastille e={e} />
                        <div><p className="font-semibold">{t(e.nom)}</p><p className="font-mono text-xs text-encre-doux">{t(e.identifiant)}</p></div>
                      </div>
                    </Td>
                    <Td>{t(e.ville)}<span className="block text-xs text-encre-doux">{t(e.region)}</span></Td>
                    <Td>{t(e.formule)}</Td>
                    <Td className="whitespace-nowrap chiffres"><Personnes e={e} /></Td>
                    <Td><Pill tone={statuts[e.statut].ton}>{t(statuts[e.statut].label)}</Pill></Td>
                    <Td className={clsx('whitespace-nowrap chiffres', new Date(e.echeance) < maintenant() && 'font-semibold text-stylo-700')}>{date(e.echeance)}</Td>
                    <Td className="text-right">
                      <button onClick={(ev) => { ev.stopPropagation(); setOuverte(e.id); }} className="cursor-pointer whitespace-nowrap font-semibold text-brand-700 hover:underline" aria-label={t('Voir la fiche de {nom}', { nom: e.nom })}>{t('Voir la fiche')}</button>
                    </Td>
                  </tr>
                ))}
              </Table>
            </div>
          </>
        )}
      </Panel>

      {fiche && (
        <Fiche
          e={fiche}
          onClose={() => setOuverte(null)}
          onModifier={() => setEdition(fiche)}
          onSuspendre={() => setSuspension(fiche)}
          onReactiver={() => setReactivation(fiche)}
          onArchive={() => archive(fiche)}
          onLien={() => setChangeLien(fiche)}
        />
      )}
      {edition && (
        <ModalEdition
          e={edition}
          onClose={() => setEdition(null)}
          onValider={async (n, motif) => {
            if (MODE_API) {
              if (await envoyer(() => modifierEcole(n, motif), 'Informations enregistrées. Le changement est noté au journal.')) setEdition(null);
              return;
            }
            const champs = (['nom', 'adresse', 'ville', 'telephone', 'email', 'responsable'] as const).filter((k) => n[k] !== edition[k]);
            if (champs.length) maj(edition.id, () => n, `Informations modifiées · ${champs.map((k) => libelles[k]).join(', ')} · ${motif}`);
            setEdition(null);
            toast(champs.length ? t('Informations enregistrées. Le changement est noté au journal.') : t('Aucun changement.'));
          }}
        />
      )}
      {suspension && (
        <ModalSuspension
          e={suspension}
          onClose={() => setSuspension(null)}
          onValider={async (motif) => {
            if (MODE_API) {
              if (await envoyer(() => changerStatutEcole(suspension.id, 'suspendre', motif), `${suspension.nom} est suspendu. Ses données sont conservées.`)) setSuspension(null);
              return;
            }
            maj(suspension.id, (e) => ({ ...e, statut: 'suspendu', motifSuspension: motif }), `Établissement suspendu · ${motif}`);
            setSuspension(null);
            toast(t('{nom} est suspendu. Ses données sont conservées.', { nom: suspension.nom }));
          }}
        />
      )}
      {changeLien && (
        <ModalLien
          e={changeLien}
          onClose={() => setChangeLien(null)}
          onValider={async (lien) => {
            const avant = changeLien;
            if (await envoyer(async () => ({ ...avant, lien: await changerLienEcole(avant.id, lien) }), 'Nouveau lien enregistré. L’ancien ne marche plus : prévenez l’école.')) setChangeLien(null);
          }}
        />
      )}
      {reactivation && (
        <ModalSuspension
          e={reactivation}
          reactiver
          onClose={() => setReactivation(null)}
          onValider={async (motif) => {
            if (MODE_API) {
              if (await envoyer(() => changerStatutEcole(reactivation.id, 'reactiver', motif), `${reactivation.nom} est réactivé.`)) setReactivation(null);
              return;
            }
            maj(reactivation.id, (e) => ({ ...e, statut: 'actif', motifSuspension: undefined }), `Établissement réactivé · ${motif}`);
            setReactivation(null);
            toast(t('{nom} est réactivé.', { nom: reactivation.nom }));
          }}
        />
      )}
    </>
  );
}

function Pastille({ e }: { e: Ecole }) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: e.couleur }}><Building2 className="size-5" aria-hidden /></span>;
}

function Personnes({ e }: { e: Ecole }) {
  const n = e.eleves + e.utilisateurs;
  const lim = LIMITES[e.formule];
  return (
    <span className={clsx(lim && n > lim && 'font-semibold text-stylo-700')}>
      {n.toLocaleString('fr-FR')}
      <span className="text-encre-doux"> / {lim ? lim.toLocaleString('fr-FR') : t('sans limite')}</span>
    </span>
  );
}

function Fiche({ e, onClose, onModifier, onSuspendre, onReactiver, onArchive, onLien }: { e: Ecole; onClose: () => void; onModifier: () => void; onSuspendre: () => void; onReactiver: () => void; onArchive: () => void; onLien: () => void }) {
  const [onglet, setOnglet] = useState<'fiche' | 'utilisation' | 'historique'>('fiche');
  return (
    <Drawer onClose={onClose} label={t('Fiche de {nom}', { nom: e.nom })}>
      <div className="relative bg-brand-950 px-6 pb-6 pt-5 text-white seyes">
        <div className="flex justify-end">
          <button onClick={onClose} className="grid size-10 cursor-pointer place-items-center rounded-lg text-brand-200 hover:bg-white/10" aria-label={t('Fermer la fiche')} autoFocus>
            <X className="size-5" />
          </button>
        </div>
        <div className="flex items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl text-white ring-4 ring-white/10" style={{ background: e.couleur }}><Building2 className="size-7" aria-hidden /></span>
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold leading-tight tracking-[-0.02em]">{t(e.nom)}</h2>
            <p className="mt-0.5 font-mono text-sm text-brand-200">{t(e.identifiant)}{e.lien && <> · /{t(e.lien)}</>}</p>
            <div className="mt-2"><Pill tone={statuts[e.statut].ton}>{t(statuts[e.statut].label)}</Pill></div>
          </div>
        </div>
      </div>
      <div className="border-b border-papier-ligne/70 px-6 py-4">
        <Segmented label={t('Sections de la fiche')} value={onglet} onChange={setOnglet} options={[{ value: 'fiche', label: 'Fiche' }, { value: 'utilisation', label: 'Utilisation' }, { value: 'historique', label: 'Historique', count: e.evenements.length }]} />
      </div>
      <div className="flex-1 overflow-y-auto px-6 py-6 text-sm">
        {e.statut === 'suspendu' && (
          <p className="mb-5 flex items-start gap-2 rounded-xl bg-stylo-50 px-3.5 py-3 font-semibold text-stylo-700">
            <ShieldOff className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t('Accès bloqué. Motif :')} {e.motifSuspension}<span className="block font-medium">{t('Les données de l’école sont conservées.')}</span></span>
          </p>
        )}
        {e.statut === 'grace' && (
          <p className="mb-5 flex items-start gap-2 rounded-xl bg-orange-50 px-3.5 py-3 font-semibold text-orange">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t('Abonnement terminé le')} {date(e.echeance)}{t('. Jours en plus : tout marche jusqu’au')} {date(e.finAcces ?? e.echeance)}{t(', avec le bandeau « Abonnement à payer ».')}</span>
          </p>
        )}
        {e.statut === 'expire' && (
          <p className="mb-5 flex items-start gap-2 rounded-xl bg-orange-50 px-3.5 py-3 font-semibold text-orange">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t('Abonnement expiré le')} {date(e.echeance)}{t('. Accès bloqué jusqu’au renouvellement ; les données sont conservées.')}</span>
          </p>
        )}
        {onglet === 'fiche' && (
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
              {[
                ['Responsable', e.responsable],
                ['Date d’inscription', date(e.inscription)],
                ['Formule', e.formule],
                ['Échéance', date(e.echeance)],
                ['Ville', `${e.ville} (${e.region})`],
                ['Personnes', <Personnes key="p" e={e} />],
              ].map(([k, v]) => (
                <div key={String(k)}><dt className="text-encre-doux">{k}</dt><dd className="mt-0.5 font-semibold">{v}</dd></div>
              ))}
            </dl>
            <Link to={`/plateforme/administrateurs?q=${encodeURIComponent(e.nom)}`} className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-papier px-4 py-2.5 font-semibold text-brand-700 hover:bg-brand-50">
              {t('Comptes administrateurs de l’école')} <ChevronRight className="size-4" aria-hidden />
            </Link>
            <div>
              <h3 className="text-[13px] font-semibold text-encre-doux">{t('Coordonnées')}</h3>
              <ul className="mt-2 space-y-2 rounded-xl bg-papier p-3.5">
                <li className="flex items-center gap-2.5"><MapPin className="size-4 shrink-0 text-encre-pale" aria-hidden />{[e.adresse, e.ville].filter(Boolean).join(', ')}</li>
                <li className="flex items-center gap-2.5"><Phone className="size-4 shrink-0 text-encre-pale" aria-hidden />{t(e.telephone)}</li>
                <li className="flex items-center gap-2.5 break-all"><Mail className="size-4 shrink-0 text-encre-pale" aria-hidden />{t(e.email)}</li>
              </ul>
            </div>
          </div>
        )}
        {onglet === 'utilisation' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              {[
                ['Élèves', e.eleves.toLocaleString('fr-FR')],
                ['Comptes (admin, secrétaires, enseignants)', String(e.utilisateurs)],
                ['Connexions sur 7 jours', e.connexions7j.toLocaleString('fr-FR')],
                ['Formule', e.formule],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-papier p-3.5"><p className="text-[12.5px] text-encre-doux">{t(k)}</p><p className="mt-1 font-display text-xl font-bold chiffres">{t(v)}</p></div>
              ))}
            </div>
            <div><p className="mb-1.5 text-encre-doux">{t('Recouvrement des frais de scolarité')}</p><Gauge value={e.recouvrement} label={t('Recouvrement {nom}', { nom: e.nom })} /></div>
            <p className="text-[12.5px] text-encre-doux">{t('Démonstration : les chiffres réels viendront du serveur.')}</p>
          </div>
        )}
        {onglet === 'historique' && (
          <ol className="space-y-3">
            {e.evenements.map((ev, i) => (
              <li key={i} className="border-l-2 border-brand-200 pl-3.5">
                <p className="font-mono text-xs text-encre-doux">{t(ev.quand)}</p>
                <p className="mt-0.5 font-medium">{t(ev.texte)}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-papier-ligne/70 bg-papier/60 px-6 py-4">
        <Button variant="secondary" icon={Download} onClick={onArchive}>{t('Télécharger l’archive')}</Button>
        <Button variant="secondary" icon={Pencil} onClick={onModifier}>{t('Modifier les informations')}</Button>
        {e.lien && <Button variant="secondary" icon={Link2} onClick={onLien}>{t('Changer le lien')}</Button>}
        {e.statut === 'suspendu' ? (
          <Button variant="success" icon={Play} onClick={onReactiver}>{t('Réactiver')}</Button>
        ) : e.statut !== 'cloture' && e.statut !== 'expire' ? (
          <Button variant="danger" icon={ShieldOff} onClick={onSuspendre}>{t('Suspendre')}</Button>
        ) : null}
      </div>
    </Drawer>
  );
}

const libelles = { nom: 'nom', adresse: 'adresse', ville: 'ville', region: 'région', telephone: 'téléphone', email: 'e-mail', responsable: 'responsable' } as const;

function ModalEdition({ e, onClose, onValider }: { e: Ecole; onClose: () => void; onValider: (n: Ecole, motif: string) => void }) {
  const [n, setN] = useState(e);
  const [motif, setMotif] = useState('');
  const vide = (['nom', 'ville', 'telephone', 'responsable'] as const).some((k) => !n[k].trim());
  const emailKo = !!n.email.trim() && !/^\S+@\S+\.\S+$/.test(n.email.trim());
  const champ = (k: keyof typeof libelles, label: string, type = 'text') => (
    <label className="block min-w-0">
      <span className="field-label">{t(label)}</span>
      <input type={type} className="field-input" value={n[k]} onChange={(ev) => setN({ ...n, [k]: ev.target.value })} />
    </label>
  );
  return (
    <Modal
      title={t('Modifier les informations')}
      lead={`${e.nom} · ${e.identifiant}. L’identifiant, la formule et le statut ne se changent pas ici.`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button disabled={vide || emailKo || motif.trim().length < 5} onClick={() => onValider({ ...n, nom: n.nom.trim(), email: n.email.trim() }, motif.trim())}>{t('Enregistrer')}</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">{champ('nom', 'Nom de l’établissement')}</div>
        {MODE_API ? champ('region', 'Région') : champ('responsable', 'Responsable')}
        {champ('telephone', 'Téléphone', 'tel')}
        {champ('adresse', 'Adresse')}
        {champ('ville', 'Ville')}
        <div className="sm:col-span-2">{champ('email', 'E-mail', 'email')}</div>
        <label className="block sm:col-span-2">
          <span className="field-label">{t('Motif du changement')}</span>
          <input className="field-input" value={motif} onChange={(ev) => setMotif(ev.target.value)} placeholder={t('Ex. : nouveau numéro de l’école')} />
          <span className="mt-1.5 block text-[12.5px] text-encre-doux">{t('Obligatoire (5 caractères au moins). Noté au journal.')}</span>
        </label>
      </div>
      {(vide || emailKo) && <p role="alert" className="mt-3 text-sm font-semibold text-stylo-700">{vide ? t('Le nom, le responsable, le téléphone et la ville sont obligatoires.') : t('L’adresse e-mail n’est pas valide.')}</p>}
      <p className="mt-3 text-[13px] text-encre-doux">{t('Le changement est noté dans l’historique de l’établissement.')}</p>
    </Modal>
  );
}

function ModalSuspension({ e, reactiver = false, onClose, onValider }: { e: Ecole; reactiver?: boolean; onClose: () => void; onValider: (motif: string) => void }) {
  const [motif, setMotif] = useState('');
  const pret = motif.trim().length >= 5;
  return (
    <Modal
      title={reactiver ? t('Réactiver {nom} ?', { nom: e.nom }) : t('Suspendre {nom} ?', { nom: e.nom })}
      lead={reactiver
        ? 'Tout le monde dans l’école pourra de nouveau se connecter. Les données sont intactes.'
        : 'Plus personne de l’école ne pourra se connecter (admin, secrétaires, enseignants, parents). Les données ne sont jamais supprimées.'}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button>{reactiver
        ? <Button variant="success" icon={Play} disabled={!pret} onClick={() => onValider(motif.trim())}>{t('Réactiver')}</Button>
        : <Button variant="danger" icon={ShieldOff} disabled={!pret} onClick={() => onValider(motif.trim())}>{t('Suspendre')}</Button>}</>}
    >
      <label className="block">
        <span className="field-label">{t('Motif')}</span>
        <input className="field-input" value={motif} onChange={(ev) => setMotif(ev.target.value)} placeholder={reactiver ? t('Ex. : paiement reçu') : t('Ex. : abonnement impayé')} />
        <span className="mt-1.5 block text-[12.5px] text-encre-doux">{t('Obligatoire (5 caractères au moins). Noté dans l’historique de l’établissement.')}</span>
      </label>
    </Modal>
  );
}

/** Lot 9b : nouveau lien de l'école. Vide = le serveur fabrique un lien avec un nouveau petit code. */
function ModalLien({ e, onClose, onValider }: { e: Ecole; onClose: () => void; onValider: (lien: string | null) => void }) {
  const [lien, setLien] = useState('');
  const propre = lien.trim().toLowerCase();
  const valide = !propre || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(propre);
  return (
    <Modal
      title={t('Changer le lien de l’école')}
      lead={`Lien actuel : /${e.lien}. Dès l’enregistrement, l’ancien lien ne marche plus.`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={Link2} disabled={!valide} onClick={() => onValider(propre || null)}>{t('Enregistrer le nouveau lien')}</Button></>}
    >
      <label className="block">
        <span className="field-label">{t('Nouveau lien (facultatif)')}</span>
        <input className="field-input" value={lien} onChange={(ev) => setLien(ev.target.value)} placeholder={t('Ex. : lycee-etoiles-douala')} maxLength={60} />
        <span className="mt-1.5 block text-[12.5px] text-encre-doux">
          {valide ? t('Laissez vide : un nouveau lien avec un petit code est créé (utile si l’ancien a circulé). Lettres sans accents, chiffres et tirets.') : t('Seulement des lettres sans accents, des chiffres et des tirets (ex. : lycee-etoiles).')}
        </span>
      </label>
    </Modal>
  );
}
