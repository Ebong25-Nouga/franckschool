import { useSyncExternalStore } from 'react';
import en from './textes/en';

/**
 * Lot 10 : bouton « FR | EN ».
 * Le texte français écrit dans les écrans sert de clé : t('Se déconnecter') donne
 * « Sign out » en anglais. Un texte pas encore traduit reste en français.
 * Exemple : un parent de Buea choisit EN une fois ; ce choix est gardé sur son
 * téléphone et dans son compte (mode serveur), donc retrouvé sur ses autres appareils.
 */
export type Langue = 'fr' | 'en';

const CLE = 'fs.langue';

/** Choix fait sur CET appareil (bouton cliqué), ou null s'il n'a jamais été fait. */
export function choixDeCetAppareil(): Langue | null {
  try {
    const v = localStorage.getItem(CLE);
    return v === 'fr' || v === 'en' ? v : null;
  } catch {
    return null;
  }
}

let courante: Langue = choixDeCetAppareil() ?? 'fr';
const abonnes = new Set<() => void>();
document.documentElement.lang = courante;

/** Change la langue des écrans, sans la garder (langue venue du compte). */
export function adopterLangue(l: Langue) {
  if (l === courante) return;
  courante = l;
  document.documentElement.lang = l;
  abonnes.forEach((f) => f());
}

/** Clic sur « FR | EN » : gardé sur cet appareil. */
export function choisirLangue(l: Langue) {
  try {
    localStorage.setItem(CLE, l);
  } catch {
    /* stockage indisponible : choix gardé jusqu'au rechargement */
  }
  adopterLangue(l);
}

export const langue = (): Langue => courante;
/** Pour les dates (mois, jours) dans la langue choisie ; les nombres restent au format français (50 000 FCFA). */
export const localeDates = (): string => (courante === 'en' ? 'en-GB' : 'fr-FR');

export function useLangue(): Langue {
  return useSyncExternalStore(
    (f) => {
      abonnes.add(f);
      return () => abonnes.delete(f);
    },
    langue,
  );
}

/** Le texte dans la langue choisie. Les {nom} sont remplacés : t('Bonjour {nom}', { nom: 'Awa' }). */
export function t(fr: string, valeurs?: Record<string, string | number>): string {
  const texte = courante === 'en' ? (en[fr] ?? fr) : fr;
  // Développement seulement : note les textes encore sans traduction (outil du lot 10c).
  if (import.meta.env.DEV && courante === 'en' && !(fr in en)) ((globalThis as { __manquants?: Set<string> }).__manquants ??= new Set()).add(fr);
  return valeurs ? texte.replace(/\{(\w+)\}/g, (m, cle: string) => (cle in valeurs ? String(valeurs[cle]) : m)) : texte;
}
