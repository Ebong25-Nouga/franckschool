import { localeDates, t } from './langue';
/**
 * Sauvegardes de la plateforme (cahier Super Admin, section 24 ; audit BD v1.5, § 4.11).
 * En production : table `sauvegardes` remplie par la tâche Laravel (spatie/laravel-backup) chaque nuit à 03:00,
 * copie chiffrée envoyée hors du serveur (Backblaze B2, offre gratuite de 10 Go au départ).
 * La durée de conservation des sauvegardes quotidiennes vient des paramètres (conservation.sauvegardes) ;
 * la copie du 1er de chaque mois est gardée 12 mois ; une sauvegarde manuelle peut être gardée jusqu'à suppression.
 * Démonstration : stockage navigateur (clé « fs.sauvegardes »).
 */
import { maintenant } from './horloge';
import { noterJournal } from './journal';
import { etablissements } from '../data/demo';
import { MOI, ajouterNotification, fermerNotifications } from './notifications';
import { ecrireIntegrations, lireIntegrations, lireParametres } from './parametres';

export type TypeSauvegarde = 'automatique' | 'mensuelle' | 'manuelle';
export type StatutSauvegarde = 'reussie' | 'echouee' | 'en_cours';
export interface Sauvegarde {
  id: string;
  type: TypeSauvegarde;
  statut: StatutSauvegarde;
  debut: string;
  fin?: string;
  tailleMo?: number;
  fichiers: number;
  note?: string;
  motif?: string;
  lancePar?: string;
  erreur?: string;
  garderToujours?: boolean;
  empreinte?: string;
  relanceDe?: string;
  effaceeLe?: string;
  effaceePar?: string;
  /** Copie de sécurité faite juste avant une restauration (numéro de la restauration). Gardée 7 jours. */
  securite?: string;
  ecole?: string;
}

export type Portee = 'tout' | 'ecole' | 'verification';
export type StatutRestauration = 'en_cours' | 'reussie' | 'echouee';
export interface Restauration {
  id: string;
  sauvegardeId: string;
  sauvegardeLe: string;
  portee: Portee;
  ecole?: string;
  motif: string;
  par: string;
  debut: string;
  fin?: string;
  etape: number;
  statut: StatutRestauration;
  erreur?: string;
  copieSecurite?: string;
  prevenir?: boolean;
  pertes?: Pertes;
  annuleeLe?: string;
  annuleePar?: string;
  motifAnnulation?: string;
}
export interface Pertes { heures: number; paiements: number; montant: number; notes: number; inscriptions: number; appels: number; recus: number; bulletins: number }
export const PORTEES: Record<Portee, string> = { tout: 'Toute la plateforme', ecole: 'Une école', verification: 'Vérification' };
export const JOURS_ANNULATION = 7;
export const ECOLES = etablissements.map((e) => ({ nom: e.nom, eleves: e.eleves }));

export const QUOTA_MO = 10 * 1024;
export const EMPLACEMENT = 'Backblaze B2';
export const MOIS_MENSUELLES = 12;
export const TYPES: Record<TypeSauvegarde, string> = { automatique: 'Automatique', mensuelle: 'Mensuelle', manuelle: 'Manuelle' };

const CLE = 'fs.sauvegardes';
const VERSION = 2;
const DUREE_DEMO_MS = 3500;
const ETAPE_DEMO_MS = 1300;

const jour = (j: number, h: number, m: number) => {
  const d = maintenant();
  d.setDate(d.getDate() - j);
  d.setHours(h, m, 0, 0);
  return d;
};
const plusS = (d: Date, s: number) => new Date(d.getTime() + s * 1000).toISOString();
const empreinte = (n: number) => {
  let x = (n * 2654435761) >>> 0;
  let tv = '';
  for (let i = 0; i < 12; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    tv += ((x >>> 16) % 16).toString(16);
  }
  return `sha256:${tv}…`;
};

function exemples(): Etat {
  const l: Omit<Sauvegarde, 'id'>[] = [];
  const auj = maintenant();
  // Sauvegardes de 03:00 sur les 29 derniers jours (aujourd'hui : échec, espace plein)
  for (let j = 29; j >= 0; j--) {
    const d = jour(j, 3, 0);
    const mensuelle = d.getDate() === 1;
    if (j === 0) {
      l.push({ type: 'automatique', statut: 'echouee', debut: d.toISOString(), fin: plusS(d, 108), fichiers: 12, erreur: 'Espace insuffisant', note: 'Base + 12 nouveaux fichiers' });
    } else {
      const dur = 220 + ((j * 13) % 40);
      l.push({ type: mensuelle ? 'mensuelle' : 'automatique', statut: 'reussie', debut: d.toISOString(), fin: plusS(d, dur), tailleMo: 0, fichiers: 6 + ((j * 17) % 40), note: mensuelle ? `Copie du mois de ${d.toLocaleDateString(localeDates(), { month: 'long' })}` : undefined });
    }
  }
  // Copies mensuelles des 11 mois précédents (gardées 12 mois)
  for (let k = 1; k <= 11; k++) {
    const d = new Date(auj.getFullYear(), auj.getMonth() - k, 1, 3, 0);
    if (d.getTime() >= jour(29, 0, 0).getTime()) continue;
    l.push({ type: 'mensuelle', statut: 'reussie', debut: d.toISOString(), fin: plusS(d, 200 + k * 3), tailleMo: 214 - k * 2, fichiers: 20 + k, note: `Copie du mois de ${d.toLocaleDateString(localeDates(), { month: 'long' })}` });
  }
  // Sauvegardes manuelles avant les mises à jour
  const avant24 = jour(2, 22, 55);
  l.push({ type: 'manuelle', statut: 'reussie', debut: avant24.toISOString(), fin: plusS(avant24, 280), tailleMo: 312, fichiers: 41, motif: 'Avant la mise à jour 2.4', lancePar: MOI, garderToujours: true });
  const avant23 = jour(46, 21, 10);
  l.push({ type: 'manuelle', statut: 'reussie', debut: avant23.toISOString(), fin: plusS(avant23, 265), tailleMo: 298, fichiers: 33, motif: 'Avant la mise à jour 2.3', lancePar: MOI, garderToujours: true });

  // Tailles des copies récentes : calculées pour que l'offre gratuite soit presque pleine (environ 150 Mo libres)
  const recentes = l.filter((s) => s.statut === 'reussie' && s.tailleMo === 0);
  const fixes = l.reduce((tv, s) => tv + (s.tailleMo ?? 0), 0);
  const moyenne = (QUOTA_MO - 150 - fixes) / recentes.length;
  let reste = QUOTA_MO - 150 - fixes;
  recentes.forEach((s, i) => {
    const tv = i === recentes.length - 1 ? reste : Math.round(moyenne + ((i * 7) % 9) - 4);
    s.tailleMo = tv;
    reste -= tv;
  });

  l.sort((a, b) => a.debut.localeCompare(b.debut));
  const liste = l.map((s, i) => ({ ...s, id: `SAV-${String(i + 1).padStart(4, '0')}`, empreinte: s.statut === 'reussie' ? empreinte(i + 7) : undefined }));
  // L'échec de cette nuit porte le numéro cité dans la notification
  const ko = liste.find((s) => s.statut === 'echouee');
  if (ko) {
    ko.id = 'SAV-0303';
    ko.erreur = `Espace insuffisant : ${150} Mo libres, ${besoinMo(liste)} Mo nécessaires`;
  }
  // Restaurations passées : deux tests mensuels et une école remise en état
  const du = (j: number, m: number, h: number, mi: number) => new Date(2026, m - 1, j, h, mi).toISOString();
  const s1211 = liste.find((x) => new Date(x.debut).getDate() === 12 && new Date(x.debut).getMonth() === 10 && x.statut === 'reussie');
  const restaurations: Restauration[] = [
    { id: 'RES-0001', sauvegardeId: 'SAV-0238', sauvegardeLe: du(2, 10, 3, 0), portee: 'ecole', ecole: 'Institut Saint-Joseph', motif: 'Classe de 4e C supprimée par erreur', par: MOI, debut: du(2, 10, 16, 10), fin: du(2, 10, 16, 12), etape: 5, statut: 'reussie', copieSecurite: 'SAV-0239', prevenir: true },
    { id: 'RES-0002', sauvegardeId: 'SAV-0250', sauvegardeLe: du(14, 10, 3, 0), portee: 'verification', motif: 'Test mensuel', par: MOI, debut: du(14, 10, 9, 55), fin: du(14, 10, 9, 58), etape: 2, statut: 'echouee', erreur: 'Empreinte différente : archive abîmée pendant l’envoi' },
    { id: 'RES-0003', sauvegardeId: s1211?.id ?? 'SAV-0281', sauvegardeLe: s1211?.debut ?? du(12, 11, 3, 0), portee: 'verification', motif: 'Test mensuel', par: MOI, debut: du(12, 11, 10, 20), fin: du(12, 11, 10, 26), etape: 5, statut: 'reussie' },
  ];
  return { liste, restaurations };
}

interface Etat { liste: Sauvegarde[]; restaurations: Restauration[] }
function lireEtat(): Etat {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v;
  } catch {
    /* rien */
  }
  return exemples();
}
function ecrireEtat(e: Etat) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, ...e }));
  } catch {
    /* rien */
  }
  synchroniserIntegration(e.liste);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('fs:sauvegardes'));
    window.dispatchEvent(new Event('fs:compteurs'));
  }
}

/** Date d'effacement automatique (null : gardée jusqu'à suppression). */
export function expiration(s: Sauvegarde, jours = lireParametres().conservation.sauvegardes): Date | null {
  if (s.type === 'manuelle' && s.garderToujours) return null;
  const d = new Date(s.debut);
  if (s.securite) {
    d.setDate(d.getDate() + JOURS_ANNULATION);
    return d;
  }
  if (s.type === 'mensuelle') d.setMonth(d.getMonth() + MOIS_MENSUELLES);
  else d.setDate(d.getDate() + jours);
  return d;
}

/** Applique la conservation : ce qui a dépassé sa durée est effacé (comme la tâche de nuit). */
function purger(e: Etat, jours: number, par = 'Tâche de nettoyage'): { etat: Etat; effacees: Sauvegarde[] } {
  const now = maintenant();
  const effacees: Sauvegarde[] = [];
  const liste = e.liste.map((s) => {
    if (s.effaceeLe || s.statut === 'en_cours') return s;
    const x = expiration(s, jours);
    if (x && x.getTime() <= now.getTime()) {
      effacees.push(s);
      return { ...s, effaceeLe: (x.getTime() < now.getTime() - 86400000 ? x : now).toISOString(), effaceePar: par };
    }
    return s;
  });
  return { etat: { ...e, liste }, effacees };
}

export function lireSauvegardes(): Etat {
  const e = lireEtat();
  const { etat, effacees } = purger(e, lireParametres().conservation.sauvegardes);
  if (effacees.length) ecrireEtat(etat);
  return etat;
}

export const presentes = (l: Sauvegarde[]) => l.filter((s) => s.statut === 'reussie' && !s.effaceeLe);
export function espace(l: Sauvegarde[]) {
  const p = presentes(l);
  const par = (tv: TypeSauvegarde) => p.filter((s) => s.type === tv).reduce((x, s) => x + (s.tailleMo ?? 0), 0);
  const r = { automatique: par('automatique'), mensuelle: par('mensuelle'), manuelle: par('manuelle') };
  const total = r.automatique + r.mensuelle + r.manuelle;
  return { ...r, total, libre: Math.max(0, QUOTA_MO - total), pourcent: Math.round((total / QUOTA_MO) * 100) };
}
/** Taille estimée de la prochaine sauvegarde : la dernière réussie + 3 %. */
export function besoinMo(l: Sauvegarde[]) {
  const d = [...l].sort((a, b) => b.debut.localeCompare(a.debut)).find((s) => s.statut === 'reussie' && s.type !== 'manuelle');
  return Math.round((d?.tailleMo ?? 210) * 1.03);
}
/** Espace libéré si l'on garde les quotidiennes `jours` jours. */
export function liberable(l: Sauvegarde[], jours: number) {
  const now = maintenant().getTime();
  const s = presentes(l).filter((x) => {
    const e = expiration(x, jours);
    return e && e.getTime() <= now;
  });
  return { nombre: s.length, mo: s.reduce((tv, x) => tv + (x.tailleMo ?? 0), 0) };
}

export const trierRecentes = (l: Sauvegarde[]) => [...l].sort((a, b) => b.debut.localeCompare(a.debut));
/** Les copies de sécurité (avant une restauration) ne comptent pas comme sauvegardes de la plateforme. */
export const derniereTerminee = (l: Sauvegarde[]) => trierRecentes(l).find((s) => s.statut !== 'en_cours' && !s.securite);
export const derniereReussie = (l: Sauvegarde[]) => trierRecentes(l).find((s) => s.statut === 'reussie' && !s.securite);
/** Pastille du menu : la dernière sauvegarde terminée a échoué. */
export const sauvegardeEnEchec = () => derniereTerminee(lireSauvegardes().liste)?.statut === 'echouee';

export function prochaine(): Date {
  const n = maintenant();
  const d = new Date(n);
  d.setHours(3, 0, 0, 0);
  if (d.getTime() <= n.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

/** Lance une sauvegarde (manuelle ou relance). Le résultat arrive quelques secondes plus tard. */
export function lancer(o: { motif?: string; garderToujours?: boolean; relanceDe?: string }): Sauvegarde {
  const e = lireSauvegardes();
  const max = Math.max(0, ...e.liste.map((s) => Number(s.id.slice(4)) || 0));
  const debut = maintenant().toISOString();
  const s: Sauvegarde = {
    id: `SAV-${String(max + 1).padStart(4, '0')}`,
    type: o.relanceDe ? 'automatique' : 'manuelle',
    statut: 'en_cours',
    debut,
    fichiers: 0,
    motif: o.motif,
    lancePar: MOI,
    garderToujours: o.relanceDe ? undefined : !!o.garderToujours,
    relanceDe: o.relanceDe,
    note: o.relanceDe ? `Relance de ${o.relanceDe}` : undefined,
  };
  ecrireEtat({ ...e, liste: [...e.liste, s] });
  noterJournal({ ecole: 'Toute la plateforme', categorie: 'parametre', action: o.relanceDe ? 'Sauvegarde relancée' : 'Sauvegarde manuelle lancée', detail: `${s.id}${o.motif ? ` · ${o.motif}` : ''}${o.relanceDe ? ` · après l’échec de ${o.relanceDe}` : ''}` });
  setTimeout(() => terminer(s.id), DUREE_DEMO_MS);
  return s;
}

function terminer(id: string) {
  const e = lireSauvegardes();
  const s = e.liste.find((x) => x.id === id);
  if (!s || s.statut !== 'en_cours') return;
  const besoin = besoinMo(e.liste);
  const { libre } = espace(e.liste);
  const nouveaux = 4 + (Number(id.slice(4)) % 9);
  // Démonstration : la copie dure quelques secondes ; on affiche une durée réaliste (4 à 5 minutes)
  const fin = new Date(new Date(s.debut).getTime() + (225 + nouveaux * 3) * 1000).toISOString();
  let maj: Sauvegarde;
  if (libre < besoin) {
    maj = { ...s, statut: 'echouee', fin, fichiers: nouveaux, erreur: `Espace insuffisant : ${libre} Mo libres, ${besoin} Mo nécessaires` };
  } else {
    maj = { ...s, statut: 'reussie', fin, tailleMo: besoin - 4 + (nouveaux % 5), fichiers: nouveaux, empreinte: empreinte(Number(id.slice(4)) + 3) };
  }
  const liste = e.liste.map((x) => (x.id === id ? maj : x));
  ecrireEtat({ ...e, liste });
  if (maj.statut === 'reussie') {
    // Les alertes d'échec encore ouvertes se ferment d'elles-mêmes
    const h = new Date(fin).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
    for (const k of liste.filter((x) => x.statut === 'echouee')) fermerNotifications('sauvegarde', k.id, `Nouvelle sauvegarde réussie à ${h} (${maj.id})`);
  }
  noterJournal({ ecole: 'Toute la plateforme', categorie: 'parametre', action: maj.statut === 'reussie' ? 'Sauvegarde réussie' : 'Sauvegarde échouée', detail: `${maj.id}${maj.tailleMo ? ` · ${maj.tailleMo} Mo` : ''}${maj.erreur ? ` · ${maj.erreur}` : ''}`, sensible: maj.statut === 'echouee' });
}

/** Après une baisse de la durée de conservation (déjà enregistrée dans les paramètres). */
export function appliquerConservation(jours: number, par = MOI) {
  const { etat, effacees } = purger(lireEtat(), jours, par);
  if (effacees.length) ecrireEtat(etat);
  return effacees;
}

export function supprimer(id: string, motif: string) {
  const e = lireSauvegardes();
  const quand = maintenant().toISOString();
  ecrireEtat({ ...e, liste: e.liste.map((s) => (s.id === id ? { ...s, effaceeLe: quand, effaceePar: MOI } : s)) });
  const s = e.liste.find((x) => x.id === id);
  noterJournal({ ecole: 'Toute la plateforme', categorie: 'parametre', action: 'Sauvegarde supprimée', detail: `${id}${s?.tailleMo ? ` · ${s.tailleMo} Mo` : ''} · ${motif}`, sensible: true });
}

/** La fiche « Stockage des sauvegardes » des paramètres suit l'espace réel. */
function synchroniserIntegration(l: Sauvegarde[]) {
  const es = espace(l);
  const d = derniereReussie(l);
  const ints = lireIntegrations();
  const i = ints.find((x) => x.code === 'stockage');
  if (!i) return;
  const go = (mo: number) => (mo / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  const etat = es.pourcent >= 95 ? 'alerte' : 'connectee';
  i.etat = etat;
  i.etatTexte = es.pourcent >= 95 ? 'Presque plein' : 'Connectée';
  i.lignes = [
    ['Utilisé', `${go(es.total)} Go sur 10 Go gratuits (${es.pourcent} %)`, es.pourcent >= 95 ? 'ko' : undefined],
    ['Dernière copie réussie', d ? new Date(d.debut).toLocaleString(localeDates(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/,? /, ` ${t('à')} `) : '—'],
  ];
  ecrireIntegrations(ints);
}

/* =========================================================
 * Restaurations (audit BD v1.5, table `restaurations`)
 * ======================================================= */
export const trierRestaurations = (l: Restauration[]) => [...l].sort((a, b) => b.debut.localeCompare(a.debut));
export const dernierTest = (l: Restauration[]) => trierRestaurations(l).find((r) => r.portee === 'verification' && r.statut !== 'en_cours');
export const restaurationEnCours = (l: Restauration[]) => l.find((r) => r.statut === 'en_cours');

/** Ce qui sera perdu : tout ce qui a été saisi depuis la sauvegarde (calculé, jamais stocké). */
export function pertes(s: Sauvegarde, portee: Portee, ecole?: string): Pertes {
  const heures = Math.max(0, Math.round((maintenant().getTime() - new Date(s.debut).getTime()) / 3600000));
  const vide = { heures, paiements: 0, montant: 0, notes: 0, inscriptions: 0, appels: 0, recus: 0, bulletins: 0 };
  if (portee === 'verification') return vide;
  const ecoles = portee === 'tout' ? ECOLES : ECOLES.filter((e) => e.nom === ecole);
  const f = (base: number) => ecoles.reduce((tv, e) => tv + Math.round((base * e.eleves * heures) / (842 * 25)), 0);
  const paiements = f(14);
  return { heures, paiements, montant: paiements * 29464 - (paiements % 3) * 1500, notes: f(112), inscriptions: f(3), appels: f(2), recus: f(9), bulletins: Math.min(f(1), ecoles.length) };
}

export function etapesRestauration(r: Pick<Restauration, 'portee' | 'sauvegardeId' | 'ecole'>): string[] {
  if (r.portee === 'verification')
    return ['Préparation du serveur de test', `Téléchargement et déchiffrement de ${r.sauvegardeId}`, 'Vérification de l’empreinte', 'Remise des données sur le serveur de test', 'Contrôle : 5 écoles ouvertes au hasard'];
  return ['Copie de sécurité de l’état actuel', `Téléchargement et déchiffrement de ${r.sauvegardeId}`, 'Vérification de l’empreinte', r.portee === 'ecole' ? 'Remise des données de l’école' : 'Remise de toutes les données', 'Contrôle final et fin de la maintenance'];
}

/** Taille de la copie de sécurité : toute la plateforme, ou la part de l'école. */
export function tailleCopie(l: Sauvegarde[], portee: Portee, ecole?: string) {
  if (portee === 'verification') return 0;
  const besoin = besoinMo(l);
  if (portee === 'tout') return besoin;
  const total = ECOLES.reduce((tv, e) => tv + e.eleves, 0);
  const e = ECOLES.find((x) => x.nom === ecole);
  return Math.max(8, Math.round((besoin * (e?.eleves ?? 500)) / total));
}

const DUREES_S: Record<Portee, number> = { ecole: 192, tout: 524, verification: 362 };

/** Lance une restauration. Renvoie un message d'erreur si elle ne peut pas commencer. */
export function lancerRestauration(o: { sauvegardeId: string; portee: Portee; ecole?: string; motif: string; prevenir: boolean }): Restauration | string {
  const e = lireSauvegardes();
  if (restaurationEnCours(e.restaurations)) return 'Une restauration est déjà en cours.';
  if (e.liste.some((x) => x.statut === 'en_cours')) return 'Une sauvegarde est en cours : attendez qu’elle se termine.';
  const s = e.liste.find((x) => x.id === o.sauvegardeId);
  if (!s || s.statut !== 'reussie' || s.effaceeLe) return 'Cette sauvegarde n’est plus disponible.';
  const copie = tailleCopie(e.liste, o.portee, o.ecole);
  const { libre } = espace(e.liste);
  if (copie > libre) return `Pas assez d’espace pour la copie de sécurité : ${copie} Mo nécessaires, ${libre} Mo libres. Réduisez d’abord la conservation.`;
  const max = Math.max(0, ...e.restaurations.map((r) => Number(r.id.slice(4)) || 0));
  const r: Restauration = {
    id: `RES-${String(max + 1).padStart(4, '0')}`,
    sauvegardeId: s.id,
    sauvegardeLe: s.debut,
    portee: o.portee,
    ecole: o.portee === 'ecole' ? o.ecole : undefined,
    motif: o.motif,
    par: MOI,
    debut: maintenant().toISOString(),
    etape: 0,
    statut: 'en_cours',
    prevenir: o.portee === 'verification' ? undefined : o.prevenir,
    pertes: pertes(s, o.portee, o.ecole),
  };
  ecrireEtat({ ...e, restaurations: [...e.restaurations, r] });
  noterJournal({
    ecole: r.ecole ?? 'Toute la plateforme', categorie: 'parametre', sensible: o.portee !== 'verification',
    action: o.portee === 'verification' ? 'Test de restauration lancé' : 'Restauration lancée',
    detail: `${r.id} · ${s.id} du ${new Date(s.debut).toLocaleString(localeDates(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${r.ecole ?? PORTEES[r.portee]} · ${o.motif}`,
    infos: [['Sauvegarde', s.id], ['Portée', r.ecole ? `Une école : ${r.ecole}` : PORTEES[r.portee]], ['Motif', o.motif], ...(o.portee !== 'verification' ? [['Saisie annulée', `${r.pertes!.heures} h`] as [string, string]] : []), ...(r.prevenir ? [['Administrateur prévenu', 'Oui, par e-mail'] as [string, string]] : [])],
  });
  setTimeout(() => avancer(r.id), ETAPE_DEMO_MS);
  return r;
}

function avancer(id: string) {
  const e = lireSauvegardes();
  const r = e.restaurations.find((x) => x.id === id);
  if (!r || r.statut !== 'en_cours') return;
  let liste = e.liste;
  let maj: Restauration = { ...r, etape: r.etape + 1 };
  // Étape 1 terminée : la copie de sécurité existe
  if (r.etape === 0 && r.portee !== 'verification') {
    const max = Math.max(0, ...liste.map((x) => Number(x.id.slice(4)) || 0));
    const debut = r.debut;
    const copie: Sauvegarde = {
      id: `SAV-${String(max + 1).padStart(4, '0')}`, type: 'manuelle', statut: 'reussie', debut, fin: new Date(new Date(debut).getTime() + 40000).toISOString(),
      tailleMo: tailleCopie(liste, r.portee, r.ecole), fichiers: 0, motif: `Copie de sécurité avant ${r.id}`, lancePar: MOI, securite: r.id, ecole: r.ecole, empreinte: undefined,
    };
    liste = [...liste, copie];
    maj = { ...maj, copieSecurite: copie.id };
  }
  const fini = maj.etape >= 5;
  if (fini) maj = { ...maj, statut: 'reussie', fin: new Date(new Date(r.debut).getTime() + DUREES_S[r.portee] * 1000).toISOString() };
  ecrireEtat({ ...e, liste, restaurations: e.restaurations.map((x) => (x.id === id ? maj : x)) });
  if (!fini) {
    setTimeout(() => avancer(id), ETAPE_DEMO_MS);
    return;
  }
  const quoi = maj.portee === 'verification' ? `Test de restauration réussi (${maj.sauvegardeId})` : maj.portee === 'ecole' ? `${maj.ecole} restauré` : 'Plateforme restaurée';
  noterJournal({ ecole: maj.ecole ?? 'Toute la plateforme', categorie: 'parametre', sensible: maj.portee !== 'verification', action: maj.portee === 'verification' ? 'Test de restauration réussi' : 'Restauration réussie', detail: `${maj.id} · ${maj.sauvegardeId} · ${maj.ecole ?? PORTEES[maj.portee]}` });
  ajouterNotification({
    type: 'restauration.reussie', categorie: 'technique', priorite: maj.portee === 'verification' ? 'info' : 'normale',
    titre: quoi,
    message: maj.portee === 'verification'
      ? `La sauvegarde ${maj.sauvegardeId} a été remise sur le serveur de test et 5 écoles ont été ouvertes sans erreur. Prochain test dans 30 jours.`
      : `Les données ${maj.ecole ? `de ${maj.ecole}` : 'de toutes les écoles'} sont revenues à la sauvegarde ${maj.sauvegardeId}. Copie de sécurité ${maj.copieSecurite} gardée ${JOURS_ANNULATION} jours.${maj.prevenir ? ' L’administrateur de l’école a été prévenu par e-mail.' : ''}`,
    ecole: maj.ecole ?? 'Toute la plateforme', sujet: { type: 'restauration', id: maj.id, libelle: maj.id, detail: 'Réussie' },
    action: { label: 'Voir la restauration', lien: `/plateforme/sauvegardes/restauration?id=${maj.id}` },
    origine: 'Créée par la restauration',
  });
}

/** Peut-on encore revenir en arrière grâce à la copie de sécurité ? */
export function annulable(r: Restauration, l: Sauvegarde[]) {
  if (r.portee === 'verification' || r.statut !== 'reussie' || r.annuleeLe || !r.copieSecurite || !r.fin) return false;
  const c = l.find((x) => x.id === r.copieSecurite);
  return !!c && !c.effaceeLe && maintenant().getTime() - new Date(r.fin).getTime() < JOURS_ANNULATION * 86400000;
}

export function annulerRestauration(id: string, motif: string) {
  const e = lireSauvegardes();
  const quand = maintenant().toISOString();
  const r = e.restaurations.find((x) => x.id === id);
  if (!r) return;
  ecrireEtat({ ...e, restaurations: e.restaurations.map((x) => (x.id === id ? { ...x, annuleeLe: quand, annuleePar: MOI, motifAnnulation: motif } : x)) });
  noterJournal({ ecole: r.ecole ?? 'Toute la plateforme', categorie: 'parametre', sensible: true, action: 'Restauration annulée', detail: `${id} · retour à la copie de sécurité ${r.copieSecurite} · ${motif}` });
}
