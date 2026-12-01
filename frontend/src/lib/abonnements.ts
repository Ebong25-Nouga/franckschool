/**
 * Abonnements des écoles (cahier Super Admin, section 5 ; décision 045).
 * La formule, l'échéance et le statut viennent de la fiche établissement ; ce module garde
 * la durée, le montant, le renouvellement en attente de paiement et l'historique.
 * En production : table abonnements (+ historique), écrite par le serveur.
 * Démonstration : stockage navigateur (clé « fs.abonnements »).
 */
import { maintenant } from './horloge';

export type Duree = 1 | 3 | 6 | 12 | 'essai';
export interface Ligne { quand: string; texte: string }
export interface EnAttente { formule: string; duree: Exclude<Duree, 'essai'>; montant: number; debut: string; fin: string; offerts: number }
export interface Abonnement {
  ecoleId: number;
  duree: Duree;
  debut: string; // ISO
  montant: number | null; // null = gratuit (essai)
  enAttente?: EnAttente;
  formuleSuivante?: string; // changement prévu à la prochaine échéance
  historique: Ligne[];
}

const CLE = 'fs.abonnements';
const VERSION = 1;
const iso = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();

function exemples(): Record<number, Abonnement> {
  const h = (...l: [string, string][]) => l.map(([quand, texte]) => ({ quand, texte }));
  return {
    1: { ecoleId: 1, duree: 3, debut: iso(2026, 10, 1), montant: 142500, historique: h(['30/11/2026', 'Rappel envoyé · échéance dans 30 jours'], ['01/10/2026', 'Renouvelé · 3 mois · 142 500 FCFA'], ['02/09/2026', 'Espace créé · formule Établissement · 1 mois']) },
    2: { ecoleId: 2, duree: 12, debut: iso(2026, 2, 1), montant: 1020000, historique: h(['01/02/2026', 'Renouvelé · 12 mois · 1 020 000 FCFA (devis)']) },
    3: { ecoleId: 3, duree: 1, debut: iso(2026, 11, 16), montant: 50000, historique: h(['30/11/2026', 'Rappel envoyé · échéance dans 15 jours'], ['16/11/2026', 'Renouvelé · 1 mois · 50 000 FCFA']) },
    4: { ecoleId: 4, duree: 'essai', debut: iso(2026, 11, 20), montant: null, historique: h(['20/11/2026', 'Essai gratuit de 30 jours · formule Établissement']) },
    5: { ecoleId: 5, duree: 1, debut: iso(2026, 10, 1), montant: 25000, historique: h(['05/11/2026', 'Suspendu · abonnement impayé depuis le 31/10'], ['31/10/2026', 'Échu sans paiement'], ['01/10/2026', 'Renouvelé · 1 mois · 25 000 FCFA']) },
    6: { ecoleId: 6, duree: 6, debut: iso(2026, 6, 1), montant: 135000, historique: h(['30/11/2026', 'Échu · délai de grâce de 15 jours'], ['15/11/2026', 'Rappel envoyé · échéance dans 15 jours'], ['01/06/2026', 'Renouvelé · 6 mois · 135 000 FCFA']) },
  };
}

export function lireAbonnements(): Record<number, Abonnement> {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.abonnements;
  } catch {
    /* stockage indisponible */
  }
  return exemples();
}

export function ecrireAbonnements(a: Record<number, Abonnement>) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, abonnements: a }));
  } catch {
    /* rien */
  }
}

export const aujourdhui = () => {
  const d = maintenant();
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

/** Jours entre aujourd'hui et une date (négatif si passée). */
export function joursAvant(isoFin: string) {
  const a = maintenant();
  a.setHours(0, 0, 0, 0);
  const b = new Date(isoFin);
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** Dernier jour d'une période de n mois commençant à « debut » (inclus). */
export function finPeriode(debut: Date, mois: number) {
  const f = new Date(debut);
  f.setMonth(f.getMonth() + mois);
  f.setDate(f.getDate() - 1);
  f.setHours(12, 0, 0, 0);
  return f;
}
