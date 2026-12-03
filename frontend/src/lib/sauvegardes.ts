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
import { MOI, fermerNotifications } from './notifications';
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
}
export interface TestRestauration { quand: string; resultat: string; par: string }

export const QUOTA_MO = 10 * 1024;
export const EMPLACEMENT = 'Backblaze B2';
export const MOIS_MENSUELLES = 12;
export const TYPES: Record<TypeSauvegarde, string> = { automatique: 'Automatique', mensuelle: 'Mensuelle', manuelle: 'Manuelle' };

const CLE = 'fs.sauvegardes';
const VERSION = 1;
const DUREE_DEMO_MS = 3500;

const jour = (j: number, h: number, m: number) => {
  const d = maintenant();
  d.setDate(d.getDate() - j);
  d.setHours(h, m, 0, 0);
  return d;
};
const plusS = (d: Date, s: number) => new Date(d.getTime() + s * 1000).toISOString();
const empreinte = (n: number) => {
  let x = (n * 2654435761) >>> 0;
  let t = '';
  for (let i = 0; i < 12; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    t += ((x >>> 16) % 16).toString(16);
  }
  return `sha256:${t}…`;
};

function exemples(): { liste: Sauvegarde[]; test: TestRestauration } {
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
      l.push({ type: mensuelle ? 'mensuelle' : 'automatique', statut: 'reussie', debut: d.toISOString(), fin: plusS(d, dur), tailleMo: 0, fichiers: 6 + ((j * 17) % 40), note: mensuelle ? `Copie du mois de ${d.toLocaleDateString('fr-FR', { month: 'long' })}` : undefined });
    }
  }
  // Copies mensuelles des 11 mois précédents (gardées 12 mois)
  for (let k = 1; k <= 11; k++) {
    const d = new Date(auj.getFullYear(), auj.getMonth() - k, 1, 3, 0);
    if (d.getTime() >= jour(29, 0, 0).getTime()) continue;
    l.push({ type: 'mensuelle', statut: 'reussie', debut: d.toISOString(), fin: plusS(d, 200 + k * 3), tailleMo: 214 - k * 2, fichiers: 20 + k, note: `Copie du mois de ${d.toLocaleDateString('fr-FR', { month: 'long' })}` });
  }
  // Sauvegardes manuelles avant les mises à jour
  const avant24 = jour(2, 22, 55);
  l.push({ type: 'manuelle', statut: 'reussie', debut: avant24.toISOString(), fin: plusS(avant24, 280), tailleMo: 312, fichiers: 41, motif: 'Avant la mise à jour 2.4', lancePar: MOI, garderToujours: true });
  const avant23 = jour(46, 21, 10);
  l.push({ type: 'manuelle', statut: 'reussie', debut: avant23.toISOString(), fin: plusS(avant23, 265), tailleMo: 298, fichiers: 33, motif: 'Avant la mise à jour 2.3', lancePar: MOI, garderToujours: true });

  // Tailles des copies récentes : calculées pour que l'offre gratuite soit presque pleine (environ 150 Mo libres)
  const recentes = l.filter((s) => s.statut === 'reussie' && s.tailleMo === 0);
  const fixes = l.reduce((t, s) => t + (s.tailleMo ?? 0), 0);
  const moyenne = (QUOTA_MO - 150 - fixes) / recentes.length;
  let reste = QUOTA_MO - 150 - fixes;
  recentes.forEach((s, i) => {
    const t = i === recentes.length - 1 ? reste : Math.round(moyenne + ((i * 7) % 9) - 4);
    s.tailleMo = t;
    reste -= t;
  });

  l.sort((a, b) => a.debut.localeCompare(b.debut));
  const liste = l.map((s, i) => ({ ...s, id: `SAV-${String(i + 1).padStart(4, '0')}`, empreinte: s.statut === 'reussie' ? empreinte(i + 7) : undefined }));
  // L'échec de cette nuit porte le numéro cité dans la notification
  const ko = liste.find((s) => s.statut === 'echouee');
  if (ko) {
    ko.id = 'SAV-0303';
    ko.erreur = `Espace insuffisant : ${150} Mo libres, ${besoinMo(liste)} Mo nécessaires`;
  }
  return { liste, test: { quand: new Date(2026, 10, 12, 10, 20).toISOString(), resultat: 'Réussi · base restaurée sur un serveur de test en 6 min', par: MOI } };
}

interface Etat { liste: Sauvegarde[]; test: TestRestauration }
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
  const par = (t: TypeSauvegarde) => p.filter((s) => s.type === t).reduce((x, s) => x + (s.tailleMo ?? 0), 0);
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
  return { nombre: s.length, mo: s.reduce((t, x) => t + (x.tailleMo ?? 0), 0) };
}

export const trierRecentes = (l: Sauvegarde[]) => [...l].sort((a, b) => b.debut.localeCompare(a.debut));
export const derniereTerminee = (l: Sauvegarde[]) => trierRecentes(l).find((s) => s.statut !== 'en_cours');
export const derniereReussie = (l: Sauvegarde[]) => trierRecentes(l).find((s) => s.statut === 'reussie');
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
    const h = new Date(fin).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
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
    ['Dernière copie réussie', d ? new Date(d.debut).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(' ', ' à ') : '—'],
  ];
  ecrireIntegrations(ints);
}
