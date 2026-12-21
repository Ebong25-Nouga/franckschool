import { localeDates } from './langue';
/**
 * Supervision technique (cahier Super Admin, section 11 ; maquette validée le 03/12).
 * En production :
 *  - les mesures en direct (processeur, mémoire, connexions…) sont lues par Laravel à la demande, sans être enregistrées ;
 *  - un relevé toutes les 5 minutes va dans la table mesures (gardée 30 jours) pour la courbe et la disponibilité ;
 *  - les incidents vont dans la table incidents ; les travaux échoués dans failed_jobs (table de Laravel).
 * Démonstration : stockage navigateur (clé « fs.supervision ») ; les incidents SMS, sauvegarde et IA suivent l'état réel
 * des pages Paramètres, Sauvegardes et Intelligence artificielle.
 */
import { maintenant } from './horloge';
import { noterJournal } from './journal';
import { MOI } from './notifications';
import { lireIntegrations, type Integration } from './parametres';
import { derniereTerminee, lireSauvegardes, sauvegardeEnEchec } from './sauvegardes';

export type Gravite = 'critique' | 'haute' | 'normale';
export type StatutIncident = 'ouvert' | 'suivi' | 'resolu';
export type Source = 'sms' | 'sauvegarde' | 'ia' | 'base' | 'paiement' | 'autre';
export interface Incident {
  id: string;
  source: Source;
  titre: string;
  detail: string;
  gravite: Gravite;
  statut: StatutIncident;
  debut: string;
  fin?: string;
  par?: string;
  note?: string;
  lien?: { label: string; to: string };
}
export interface TravailEchoue { id: string; nom: string; ecole: string; quand: string; erreur: string; essais: number }
interface Etat { incidents: Incident[]; echecs: TravailEchoue[]; faits: number }

export const STATUTS: Record<StatutIncident, string> = { ouvert: 'Ouvert', suivi: 'En suivi', resolu: 'Résolu' };
export const GRAVITES: Record<Gravite, string> = { critique: 'Critique', haute: 'Haute', normale: 'Normale' };

const CLE = 'fs.supervision';
const VERSION = 1;
const il = (jours: number, h: number, m: number) => {
  const d = maintenant();
  d.setDate(d.getDate() - jours);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

const LIENS: Record<Source, Incident['lien']> = {
  sms: { label: 'Recharger', to: '/plateforme/parametres?rubrique=integrations' },
  sauvegarde: { label: 'Voir', to: '/plateforme/sauvegardes' },
  ia: { label: 'Voir', to: '/plateforme/ia' },
  base: undefined,
  paiement: { label: 'Voir', to: '/plateforme/paiements' },
  autre: undefined,
};

function defaut(): Etat {
  return {
    incidents: [
      { id: 'INC-0016', source: 'ia', titre: 'DeepSeek lent', detail: 'Réponses en 24 s au lieu de 3 s · 6 échecs', gravite: 'normale', statut: 'suivi', debut: il(0, 7, 25), par: MOI, lien: LIENS.ia },
      { id: 'INC-0015', source: 'sms', titre: 'SMS : crédit épuisé', detail: 'Aucune alerte SMS ne part', gravite: 'haute', statut: 'ouvert', debut: il(0, 3, 4), lien: LIENS.sms },
      { id: 'INC-0014', source: 'sauvegarde', titre: 'Sauvegarde de nuit échouée', detail: 'Espace de stockage plein', gravite: 'critique', statut: 'ouvert', debut: il(0, 3, 0), lien: LIENS.sauvegarde },
      { id: 'INC-0012', source: 'base', titre: 'Base de données lente', detail: 'Requêtes des bulletins à plus de 2 s', gravite: 'haute', statut: 'resolu', debut: il(5, 14, 5), fin: il(5, 14, 17), par: MOI, note: 'Index ajouté sur notes (élève, période).' },
      { id: 'INC-0011', source: 'paiement', titre: 'MTN Mobile Money ne répondait plus', detail: 'Paiements en attente de confirmation', gravite: 'haute', statut: 'resolu', debut: il(9, 19, 40), fin: il(9, 20, 2), par: 'Automatique', note: 'Service MTN revenu ; 3 paiements confirmés ensuite.', lien: LIENS.paiement },
      { id: 'INC-0009', source: 'autre', titre: 'Certificat HTTPS bientôt expiré', detail: 'Expirait dans 7 jours', gravite: 'normale', statut: 'resolu', debut: il(21, 6, 0), fin: il(21, 6, 1), par: 'Automatique', note: 'Renouvelé automatiquement pour 90 jours.' },
    ],
    echecs: [
      { id: 'JOB-4471', nom: 'PDF bulletin · 3e B', ecole: 'Collège Bilingue Les Étoiles', quand: il(0, 8, 12), erreur: 'Délai dépassé (120 s)', essais: 3 },
      { id: 'JOB-4472', nom: 'PDF bulletin · 4e A', ecole: 'Collège Bilingue Les Étoiles', quand: il(0, 8, 12), erreur: 'Délai dépassé (120 s)', essais: 3 },
    ],
    faits: 1482,
  };
}

function lireBrut(): Etat {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.etat;
  } catch {
    /* stockage indisponible */
  }
  return defaut();
}
function ecrire(e: Etat, prevenir = true) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, etat: e }));
  } catch {
    /* rien */
  }
  if (prevenir && typeof window !== 'undefined') window.dispatchEvent(new Event('fs:compteurs'));
}

/** Les incidents liés aux autres pages s'ouvrent et se ferment tout seuls. */
function probleme(source: Source, integrations: Integration[]): boolean | null {
  if (source === 'sms') return integrations.find((i) => i.code === 'sms')?.etat === 'erreur';
  if (source === 'sauvegarde') return sauvegardeEnEchec();
  if (source === 'ia') return integrations.find((i) => i.code === 'ia')?.etat !== 'connectee';
  return null;
}
const RESOLUTION: Partial<Record<Source, string>> = {
  sms: 'Résolu automatiquement : crédit SMS rechargé.',
  sauvegarde: 'Résolu automatiquement : une sauvegarde a réussi.',
  ia: 'Résolu automatiquement : le fournisseur IA répond normalement.',
};
const NOUVEAU: Partial<Record<Source, Pick<Incident, 'titre' | 'detail' | 'gravite'>>> = {
  sms: { titre: 'SMS : crédit épuisé', detail: 'Aucune alerte SMS ne part', gravite: 'haute' },
  sauvegarde: { titre: 'Sauvegarde échouée', detail: 'Voir la page Sauvegardes', gravite: 'critique' },
  ia: { titre: 'Fournisseur IA lent', detail: 'Réponses plus lentes que d’habitude', gravite: 'normale' },
};

export function lireSupervision(): Etat {
  const e = lireBrut();
  const integrations = lireIntegrations();
  let change = false;
  for (const source of ['sms', 'sauvegarde', 'ia'] as Source[]) {
    const pb = probleme(source, integrations);
    const actif = e.incidents.find((i) => i.source === source && i.statut !== 'resolu');
    if (actif && !pb) {
      Object.assign(actif, { statut: 'resolu', fin: maintenant().toISOString(), par: 'Automatique', note: RESOLUTION[source] });
      change = true;
    } else if (!actif && pb) {
      const n = Math.max(0, ...e.incidents.map((i) => Number(i.id.slice(4)))) + 1;
      e.incidents.unshift({ id: `INC-${String(n).padStart(4, '0')}`, source, ...NOUVEAU[source]!, statut: 'ouvert', debut: maintenant().toISOString(), lien: LIENS[source] });
      change = true;
    }
  }
  // Écrit sans prévenir les autres composants : la lecture se fait pendant l'affichage
  if (change) ecrire(e, false);
  return e;
}

export const incidentsActifs = (e: Etat) => e.incidents.filter((i) => i.statut !== 'resolu').sort((a, b) => b.debut.localeCompare(a.debut));
export const incidentsResolus = (e: Etat) => e.incidents.filter((i) => i.statut === 'resolu').sort((a, b) => (b.fin ?? '').localeCompare(a.fin ?? ''));
export const nombreIncidents = () => incidentsActifs(lireSupervision()).length;
/** Un incident lié à une autre page ne se ferme qu'en réglant le problème là-bas. */
export const fermableAlaMain = (i: Incident) => probleme(i.source, lireIntegrations()) !== true;

export function prendreEnCharge(id: string) {
  const e = lireBrut();
  const i = e.incidents.find((x) => x.id === id);
  if (!i || i.statut !== 'ouvert') return;
  Object.assign(i, { statut: 'suivi', par: MOI });
  ecrire(e);
  noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action: 'Incident pris en charge', detail: `${i.id} · ${i.titre}` });
}
export function clore(id: string, note: string) {
  const e = lireBrut();
  const i = e.incidents.find((x) => x.id === id);
  if (!i || i.statut === 'resolu') return;
  Object.assign(i, { statut: 'resolu', fin: maintenant().toISOString(), par: MOI, note });
  ecrire(e);
  noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action: 'Incident résolu', detail: `${i.id} · ${i.titre} · ${note}` });
}
export function relancerTravail(id: string) {
  const e = lireBrut();
  const tv = e.echecs.find((x) => x.id === id);
  if (!tv) return;
  e.echecs = e.echecs.filter((x) => x.id !== id);
  e.faits += 1;
  ecrire(e);
  noterJournal({ ecole: tv.ecole, categorie: 'parametre', action: 'Travail relancé', detail: `${tv.nom} · ${tv.id} · réussi` });
}

/* ------------------------------ Mesures (démonstration) ------------------------------ */
/** Petite variation à chaque actualisation, toujours la même pour une graine donnée. */
const bruit = (graine: number, n: number) => {
  const x = Math.sin(graine * 12.9898 + n * 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
};
export function mesures(graine: number) {
  const b = (n: number, amp: number) => Math.round(bruit(graine, n) * amp);
  const h = maintenant().getHours();
  // Temps de réponse sur 24 h (une barre par heure, la dernière = l'heure en cours) ; pic de 16:00 (bulletins)
  const courbe = Array.from({ length: 24 }, (_, i) => {
    const heureBarre = (h - 23 + i + 24) % 24;
    const base = heureBarre >= 7 && heureBarre <= 18 ? 190 : 150;
    const pic = heureBarre === 16 ? 610 : heureBarre === 15 || heureBarre === 17 ? 420 : 0;
    return { heure: heureBarre, ms: pic || base + Math.round(bruit(7, i) * 40) };
  });
  return {
    disponibilite: 99.94,
    arretMin: 26,
    objectif: 99.5,
    reponseMs: 182 + b(1, 14),
    courbe,
    erreurs24h: 24,
    erreursGraves: 4,
    partErreurs: '0,02',
    connectes: 214 + b(2, 18),
    ecolesConnectees: 5,
    cpu: 34 + b(3, 10),
    charge: (1.2 + bruit(graine, 4) * 0.4).toFixed(1).replace('.', ','),
    memoire: 61 + b(5, 4),
    memoireGo: 8,
    disque: 72,
    disqueGo: [57, 80],
    fichiersGo: 41,
    allumeJours: 18,
    bd: { taille: '3,8 Go', connexions: 23 + b(6, 6), max: 150, moyenneMs: 4, lentes: 3, erreurs: 0, grosse: 'notes · 1,1 Go' },
    enAttente: Math.max(0, b(8, 4)),
  };
}

export interface Service { code: Integration['code']; nom: string; sous: string; etat: 'ok' | 'ko' | 'alerte'; etatTexte: string; temps: string }
const SIGLES: Record<Integration['code'], string> = { mtn_momo: 'MTN', orange_money: 'OM', smtp: '@', sms: 'SMS', stockage: 'SAV', ia: 'IA' };
export const sigle = (c: Integration['code']) => SIGLES[c];
export function services(): Service[] {
  const sous: Record<Integration['code'], (i: Integration) => string> = {
    mtn_momo: (i) => `Dernier paiement ${i.lignes[0]?.[1] ?? ''}`,
    orange_money: (i) => `Dernier paiement ${i.lignes[0]?.[1] ?? ''}`,
    smtp: (i) => (i.lignes[1]?.[1] ?? '').replace(' · ', ' ce mois · '),
    sms: (i) => (i.etat === 'erreur' ? `Crédit épuisé · dernier échec ${i.lignes[1]?.[1] ?? ''}` : `${i.lignes[0]?.[1] ?? ''}`),
    stockage: (i) => i.lignes[0]?.[1] ?? '',
    ia: (i) => (i.etat === 'connectee' ? 'Répond normalement' : `Lent depuis ${i.lignes[1]?.[1] ?? ''} · 6 échecs`),
  };
  const temps: Record<Integration['code'], (i: Integration) => string> = {
    mtn_momo: () => '420 ms', orange_money: () => '510 ms', smtp: () => '230 ms',
    sms: (i) => (i.etat === 'erreur' ? '—' : '380 ms'), stockage: () => '310 ms',
    ia: (i) => (i.etat === 'connectee' ? '3 s' : '24 s'),
  };
  return lireIntegrations().map((i) => ({
    code: i.code,
    nom: i.code === 'ia' ? 'DeepSeek' : i.code === 'stockage' ? 'Stockage des sauvegardes' : i.nom,
    sous: sous[i.code](i),
    etat: i.etat === 'connectee' ? 'ok' : i.etat === 'erreur' ? 'ko' : 'alerte',
    etatTexte: i.etat === 'connectee' ? 'Normal' : i.etat === 'erreur' ? 'En panne' : i.etatTexte,
    temps: temps[i.code](i),
  }));
}

export interface Tache { nom: string; quand: string; statut: 'reussie' | 'echouee' | 'en_cours'; dernier: string; lien?: string }
export function taches(): Tache[] {
  const s = derniereTerminee(lireSauvegardes().liste);
  const encours = lireSauvegardes().liste.some((x) => x.statut === 'en_cours');
  const h = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
  const jour = (iso: string) => (new Date(iso).toDateString() === maintenant().toDateString() ? 'Aujourd’hui' : new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' }));
  const sauvegarde: Tache = encours
    ? { nom: 'Sauvegarde de nuit', quand: 'Chaque jour à 03:00', statut: 'en_cours', dernier: 'En cours…', lien: '/plateforme/sauvegardes' }
    : { nom: 'Sauvegarde de nuit', quand: 'Chaque jour à 03:00', statut: s?.statut === 'echouee' ? 'echouee' : 'reussie', dernier: s ? `${jour(s.debut)} ${h(s.debut)}${s.statut === 'echouee' ? ' · espace insuffisant' : ''}` : '—', lien: '/plateforme/sauvegardes' };
  const m = maintenant();
  const avant = (min: number) => `Il y a ${min} min`;
  return [
    sauvegarde,
    { nom: 'Rappels d’échéance', quand: 'Chaque jour à 07:00', statut: 'reussie', dernier: m.getHours() >= 7 ? 'Aujourd’hui 07:00 · 18 e-mails' : 'Hier 07:00 · 21 e-mails' },
    { nom: 'Vérification des services', quand: 'Toutes les 15 minutes', statut: 'reussie', dernier: avant(4) },
    { nom: 'Nettoyage des journaux', quand: 'Chaque jour à 02:00', statut: 'reussie', dernier: 'Aujourd’hui 02:00 · 1 204 lignes' },
    { nom: 'Calcul des statistiques', quand: 'Chaque heure', statut: 'reussie', dernier: avant(22) },
  ];
}

export const ERREURS = [
  { code: 500, quoi: 'Création du PDF de bulletin', route: '/api/bulletins/pdf', fois: 4, derniere: '08:12' },
  { code: 429, quoi: 'Trop de demandes à l’IA', route: '/api/ia/demande', fois: 6, derniere: '07:31' },
  { code: 404, quoi: 'Page introuvable', route: '/eleves/fiche/…', fois: 11, derniere: '09:02' },
  { code: 419, quoi: 'Session expirée (formulaire)', route: '/caisse/encaisser', fois: 3, derniere: 'Hier 17:45' },
];
export const SENS_CODES: Record<number, string> = { 500: 'erreur grave du serveur', 429: 'trop de demandes', 404: 'page introuvable', 419: 'session expirée' };
