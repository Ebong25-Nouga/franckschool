/**
 * Comptes administrateurs des établissements (cahier Super Admin, section 7).
 * Le Super Administrateur invite, suspend, réactive, ferme les sessions ou envoie un lien de réinitialisation.
 * Il ne crée, ne voit et ne connaît jamais aucun mot de passe : l'administrateur choisit le sien
 * via un lien d'activation à usage unique, valable 72 heures.
 *
 * En production : tables users (rôle admin_etablissement), invitations, sessions, connexions, journal_activites.
 * Démonstration : stockage navigateur (clé « fs.administrateurs »).
 */
import { maintenant } from './horloge';

export type Canal = 'email' | 'sms' | 'whatsapp'; // décision 091 : WhatsApp seulement pour les nouveaux liens
export type StatutCompte = 'actif' | 'invitation' | 'suspendu';
export interface SessionOuverte { appareil: string; lieu: string; quand: string }
export interface Connexion { quand: string; ok: boolean; texte: string }
export interface Trace { quand: string; texte: string }
export interface Administrateur {
  id: number;
  ecoleId: number;
  nom: string;
  prenom?: string; // mode serveur : sert au message WhatsApp
  fonction: string;
  email: string;
  telephone: string;
  statut: StatutCompte;
  creeLe: string;
  invitation?: { envoyee: string; canaux: Canal[] };
  activeLe?: string;
  deuxFA: '' | 'SMS' | 'Application';
  motifSuspension?: string;
  sessions: SessionOuverte[];
  connexions: Connexion[];
  activites: Trace[];
  historique: Trace[];
}

const CLE = 'fs.administrateurs';
const VERSION = 1;
export const DUREE_LIEN_HEURES = 72;

/** Date relative à l'horloge de démonstration : il y a `j` jours, à h:m. */
const il = (j: number, h: number, m: number) => {
  const d = maintenant();
  d.setDate(d.getDate() - j);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const le = (iso: string, h: number, m: number) => {
  const d = new Date(iso);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

function exemples(): Administrateur[] {
  const base = { sessions: [], connexions: [], activites: [], historique: [] };
  return [
    {
      ...base, id: 1, ecoleId: 1, nom: 'M. Paul Mbarga', fonction: 'Fondateur', email: 'p.mbarga@lesetoiles.cm', telephone: '+237 6 77 12 34 56',
      statut: 'actif', creeLe: le('2026-09-02', 10, 0), activeLe: le('2026-09-02', 14, 20), deuxFA: 'SMS',
      sessions: [{ appareil: 'Téléphone · Chrome · Android', lieu: 'Yaoundé · 102.244.x.x', quand: il(0, 8, 12) }, { appareil: 'Ordinateur · Edge · Windows', lieu: 'Yaoundé · 154.72.x.x', quand: il(1, 17, 2) }],
      connexions: [{ quand: il(0, 8, 12), ok: true, texte: 'Réussie · Android' }, { quand: il(1, 17, 2), ok: true, texte: 'Réussie · Windows' }, { quand: il(1, 16, 58), ok: false, texte: 'Échec · mot de passe incorrect' }, { quand: il(3, 7, 45), ok: true, texte: 'Réussie · Android' }],
      activites: [{ quand: il(1, 10, 30), texte: 'A créé le compte secrétaire de Mme Ngono' }, { quand: il(4, 9, 12), texte: 'A modifié les frais de la 6ème A' }, { quand: il(17, 15, 40), texte: 'A changé son mot de passe' }],
      historique: [{ quand: le('2026-09-02', 14, 20), texte: 'Compte activé par l’administrateur' }, { quand: le('2026-09-02', 10, 0), texte: 'Invitation envoyée par e-mail et SMS' }],
    },
    {
      ...base, id: 2, ecoleId: 2, nom: 'Sœur Marie Ngo Nkot', fonction: 'Directrice', email: 'direction@saintjoseph.cm', telephone: '+237 6 99 45 12 78',
      statut: 'actif', creeLe: le('2026-08-18', 10, 0), activeLe: le('2026-08-18', 11, 5), deuxFA: 'Application',
      sessions: [{ appareil: 'Ordinateur · Chrome · Windows', lieu: 'Douala · 102.244.x.x', quand: il(1, 17, 40) }],
      connexions: [{ quand: il(1, 17, 40), ok: true, texte: 'Réussie · Windows' }, { quand: il(0, 8, 47), ok: false, texte: '5 échecs · compte bloqué 15 min' }, { quand: il(2, 7, 50), ok: true, texte: 'Réussie · Windows' }],
      activites: [{ quand: il(0, 8, 59), texte: 'A clôturé la caisse du jour' }, { quand: il(5, 11, 0), texte: 'A ajouté M. Alain Essomba comme administrateur adjoint' }],
      historique: [{ quand: le('2026-08-18', 11, 5), texte: 'Compte activé par l’administratrice' }],
    },
    {
      ...base, id: 3, ecoleId: 2, nom: 'M. Alain Essomba', fonction: 'Directeur adjoint', email: 'a.essomba@saintjoseph.cm', telephone: '+237 6 75 30 18 44',
      statut: 'actif', creeLe: il(5, 11, 0), activeLe: il(5, 15, 30), deuxFA: '',
      connexions: [{ quand: il(3, 10, 5), ok: true, texte: 'Réussie · Android' }, { quand: il(5, 15, 30), ok: true, texte: 'Première connexion' }],
      activites: [{ quand: il(3, 10, 20), texte: 'A consulté les impayés de la 4ème B' }],
      historique: [{ quand: il(5, 15, 30), texte: 'Compte activé' }, { quand: il(5, 11, 0), texte: 'Invitation envoyée par e-mail' }],
    },
    {
      ...base, id: 4, ecoleId: 3, nom: 'M. Jean Fotso', fonction: 'Promoteur', email: 'lareussite@gmail.com', telephone: '+237 6 55 87 21 09',
      statut: 'suspendu', motifSuspension: 'Connexions suspectes · en attente de vérification', creeLe: le('2026-09-10', 10, 0), activeLe: le('2026-09-10', 12, 0), deuxFA: '',
      connexions: [{ quand: il(8, 9, 31), ok: true, texte: 'Réussie · appareil inconnu · Lagos' }, { quand: il(8, 9, 29), ok: false, texte: 'Échec · mot de passe incorrect' }, { quand: il(9, 18, 10), ok: true, texte: 'Réussie · Windows' }],
      activites: [{ quand: il(8, 9, 40), texte: 'A tenté d’exporter la liste des parents' }],
      historique: [{ quand: il(8, 10, 15), texte: 'Compte suspendu · Connexions suspectes · en attente de vérification' }, { quand: le('2026-09-10', 12, 0), texte: 'Compte activé' }],
    },
    {
      ...base, id: 5, ecoleId: 4, nom: 'Mme Aïssatou Bello', fonction: 'Directrice', email: 'excellence.garoua@gmail.com', telephone: '+237 6 70 33 44 11',
      statut: 'invitation', creeLe: le('2026-11-20', 10, 0), invitation: { envoyee: le('2026-11-20', 10, 0), canaux: ['email', 'sms'] }, deuxFA: '',
      historique: [{ quand: le('2026-11-20', 10, 0), texte: 'Invitation envoyée par e-mail et SMS' }],
    },
    {
      ...base, id: 6, ecoleId: 6, nom: 'M. Serge Obiang', fonction: 'Fondateur', email: 'horizon.ebolowa@gmail.com', telephone: '+237 6 94 22 10 03',
      statut: 'actif', creeLe: le('2026-02-03', 10, 0), activeLe: le('2026-02-03', 16, 0), deuxFA: 'SMS',
      connexions: [{ quand: le('2026-11-30', 18, 22), ok: true, texte: 'Réussie · Android' }, { quand: il(0, 7, 5), ok: false, texte: 'Refusée · abonnement expiré' }],
      historique: [{ quand: le('2026-02-03', 16, 0), texte: 'Compte activé' }],
    },
    {
      ...base, id: 7, ecoleId: 5, nom: 'Mrs Grace Ndi', fonction: 'Head teacher', email: 'bourgeons.bamenda@gmail.com', telephone: '+237 6 51 09 88 77',
      statut: 'actif', creeLe: le('2026-01-12', 10, 0), activeLe: le('2026-01-12', 13, 0), deuxFA: '',
      connexions: [{ quand: le('2026-10-31', 16, 2), ok: true, texte: 'Réussie · Windows' }],
      historique: [{ quand: le('2026-01-12', 13, 0), texte: 'Compte activé' }],
    },
  ];
}

export function lireAdministrateurs(): Administrateur[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.admins;
  } catch {
    /* stockage indisponible */
  }
  return exemples();
}

export function ecrireAdministrateurs(admins: Administrateur[]) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, admins }));
  } catch {
    /* rien */
  }
}

/** Un e-mail ne peut servir qu'à un seul compte administrateur. */
export function emailPris(email: string, sauf?: number) {
  const e = email.trim().toLowerCase();
  return lireAdministrateurs().some((a) => a.id !== sauf && a.email.toLowerCase() === e);
}

export const libCanaux = (c: Canal[]) => (c.includes('whatsapp') ? 'WhatsApp' : c.length === 2 ? 'e-mail et SMS' : c[0] === 'sms' ? 'SMS' : 'e-mail');

/** Invite un administrateur : compte « en attente d'activation », lien envoyé. Aucun mot de passe n'est créé ici. */
export function inviterAdministrateur(a: { ecoleId: number; nom: string; fonction: string; email: string; telephone: string; canaux: Canal[] }): Administrateur {
  const admins = lireAdministrateurs();
  const quand = maintenant().toISOString();
  const nouveau: Administrateur = {
    id: Math.max(0, ...admins.map((x) => x.id)) + 1,
    ecoleId: a.ecoleId, nom: a.nom.trim(), fonction: a.fonction.trim() || 'Administrateur', email: a.email.trim().toLowerCase(), telephone: a.telephone.trim(),
    statut: 'invitation', creeLe: quand, invitation: { envoyee: quand, canaux: a.canaux }, deuxFA: '',
    sessions: [], connexions: [], activites: [],
    historique: [{ quand, texte: `Invitation envoyée par ${libCanaux(a.canaux)}` }],
  };
  ecrireAdministrateurs([...admins, nouveau]);
  return nouveau;
}

/** Le lien d'activation est-il encore valable ? */
export function lienValable(a: Administrateur) {
  if (a.statut !== 'invitation' || !a.invitation) return false;
  return maintenant().getTime() - new Date(a.invitation.envoyee).getTime() < DUREE_LIEN_HEURES * 3600 * 1000;
}

export function finLien(a: Administrateur) {
  return new Date(new Date(a.invitation?.envoyee ?? a.creeLe).getTime() + DUREE_LIEN_HEURES * 3600 * 1000).toISOString();
}
