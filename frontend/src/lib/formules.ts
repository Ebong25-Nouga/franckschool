/**
 * Formules, tarifs par durée et règles d'échéance (décisions 040, 042, 045).
 * En production : tables formules, formule_fonctions, reductions_duree et configurations_plateforme.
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
  nom: string;
  mensuel: number | null; // null = sur devis
  baseInterne?: number; // repère interne pour un devis
  min: number;
  max: number | null; // null = sans limite
  fonctions: FonctionId[];
  active: boolean;
}
export interface Reductions { m3: number; m6: number; m12: number; moisOfferts12: number }
export interface Regles { rappels: number[]; grace: number; essai: number }
export interface Tarifs { v: number; formules: Formule[]; reductions: Reductions; regles: Regles }

const CLE = 'fs.formules';
const VERSION = 1;

export const tarifsParDefaut = (): Tarifs => ({
  v: VERSION,
  formules: [
    { id: 'essentiel', nom: 'Essentiel', mensuel: 25000, min: 1, max: 500, fonctions: ['base', 'caisse'], active: true },
    { id: 'etablissement', nom: 'Établissement', mensuel: 50000, min: 501, max: 1000, fonctions: ['base', 'caisse', 'secretaires', 'parents', 'paiement', 'presences', 'edt'], active: true },
    { id: 'premium', nom: 'Premium', mensuel: null, baseInterne: 100000, min: 1001, max: null, fonctions: ['base', 'caisse', 'secretaires', 'parents', 'paiement', 'presences', 'edt', 'ia'], active: true },
  ],
  // Décision 045 : mêmes réductions pour toutes les formules
  reductions: { m3: 5, m6: 10, m12: 15, moisOfferts12: 1 },
  regles: { rappels: [15, 7, 1], grace: 15, essai: 30 },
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

export function ecrireTarifs(t: Tarifs) {
  try {
    localStorage.setItem(CLE, JSON.stringify(t));
  } catch {
    /* rien */
  }
}

/** Total payé en une fois pour une durée, en FCFA. */
export function prixDuree(mensuel: number, mois: 1 | 3 | 6 | 12, r: Reductions) {
  const taux = mois === 3 ? r.m3 : mois === 6 ? r.m6 : mois === 12 ? r.m12 : 0;
  return Math.round(mensuel * mois * (1 - taux / 100));
}

export const tauxDuree = (mois: 1 | 3 | 6 | 12, r: Reductions) => (mois === 3 ? r.m3 : mois === 6 ? r.m6 : mois === 12 ? r.m12 : 0);
