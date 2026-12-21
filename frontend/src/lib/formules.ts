/**
 * Formules, tarifs par durée et règles d'échéance (décisions 040, 042, 090 qui remplace 045).
 * En production : tables plans_abonnements et configurations_plateforme (API /plateforme/formules).
 * Démonstration : stockage navigateur (clé « fs.formules »), lu aussi par la section Tarifs du site public.
 */

export const FONCTIONS = [
  { id: 'base', label: 'Élèves, classes, notes et bulletins' },
  { id: 'caisse', label: 'Caisse et reçus' },
  { id: 'secretaires', label: 'Plusieurs secrétaires' },
  { id: 'parents', label: 'Espace parents' },
  { id: 'paiement', label: 'Paiement en ligne (MoMo, Orange Money)' },
  { id: 'presences', label: 'Gestion des présences' },
  { id: 'edt', label: 'Emploi du temps élèves et parents' },
  { id: 'ia', label: 'Assistant IA des secrétaires' },
] as const;
export type FonctionId = (typeof FONCTIONS)[number]['id'];

export interface Formule {
  id: string;
  serveurId?: number; // numéro de la formule sur le serveur (mode serveur seulement)
  nom: string;
  mensuel: number | null; // null = sur devis
  baseInterne?: number; // repère interne pour un devis
  min: number;
  max: number | null; // null = sans limite
  fonctions: FonctionId[];
  active: boolean;
}
export interface Reductions { m3: number; m6: number; m12: number; moisOfferts12: number }
/** Décision 094 : 12 mois → rappels 15, 7, 1 et 15 jours en plus ; 6 mois → 5 jours en plus ; autres durées → rappels 7, 1, rien en plus. */
export interface Regles { rappels: number[]; rappelsAutres: number[]; grace: number; grace6: number; essai: number }
export interface Tarifs { v: number; formules: Formule[]; reductions: Reductions; regles: Regles }

const CLE = 'fs.formules';
const VERSION = 3; // 2 : décision 090 (Établissement 40 000, 10/15/20 %, 2 mois offerts) ; 3 : décision 094 (rappels et jours en plus selon la durée)

export const tarifsParDefaut = (): Tarifs => ({
  v: VERSION,
  formules: [
    { id: 'essentiel', nom: 'Essentiel', mensuel: 25000, min: 1, max: 500, fonctions: ['base', 'caisse'], active: true },
    { id: 'etablissement', nom: 'Établissement', mensuel: 40000, min: 501, max: 1000, fonctions: ['base', 'caisse', 'secretaires', 'parents', 'paiement', 'presences', 'edt'], active: true },
    { id: 'premium', nom: 'Premium', mensuel: null, baseInterne: 100000, min: 1001, max: null, fonctions: ['base', 'caisse', 'secretaires', 'parents', 'paiement', 'presences', 'edt', 'ia'], active: true },
  ],
  // Décision 090 : mêmes réductions pour toutes les formules
  reductions: { m3: 10, m6: 15, m12: 20, moisOfferts12: 2 },
  regles: { rappels: [15, 7, 1], rappelsAutres: [7, 1], grace: 15, grace6: 5, essai: 30 },
});

export function lireTarifs(): Tarifs {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v;
  } catch {
    /* stockage indisponible */
  }
  return tarifsParDefaut();
}

export function ecrireTarifs(tv: Tarifs) {
  try {
    localStorage.setItem(CLE, JSON.stringify(tv));
  } catch {
    /* rien */
  }
}

export const tauxDuree = (mois: 1 | 3 | 6 | 12, r: Reductions) => (mois === 3 ? r.m3 : mois === 6 ? r.m6 : mois === 12 ? r.m12 : 0);

/**
 * Total payé en une fois pour une durée, en FCFA (même calcul que le serveur, Tarifs::prix).
 * 12 mois : on retire d'abord les mois offerts, puis la réduction sur le reste.
 * Exemple : 40 000 × (12 − 2) = 400 000, puis −20 % = 320 000.
 */
export function prixDuree(mensuel: number, mois: 1 | 3 | 6 | 12, r: Reductions) {
  const moisPayes = mois === 12 ? 12 - r.moisOfferts12 : mois;
  return Math.floor((mensuel * moisPayes * (100 - tauxDuree(mois, r)) + 50) / 100);
}
