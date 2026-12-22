/**
 * Fiche papier en cours de relecture, gardée en mémoire hors de la page :
 * la secrétaire peut ouvrir « Élèves » pour vérifier un nom, puis revenir finir.
 * Jamais écrite sur le disque ; effacée à la déconnexion et à la fermeture de l'onglet.
 */
import { useSyncExternalStore } from 'react';
import type { LigneFiche } from '@/pages/secretariat/ficheLignes';
import type { FicheLue } from './iaServeur';
import type { ClasseServeur } from './structureServeur';

export interface FicheEnCours {
  /** Compte et école : une autre personne ne voit jamais cette fiche. */
  proprietaire: string;
  photo: File | null;
  occupe: 'photo' | 'lecture' | 'envoi' | null;
  lue: FicheLue | null;
  lignes: LigneFiche[];
  classes: ClasseServeur[];
  /** Erreurs du serveur, rangées par élève (LigneFiche.cle). */
  erreurs: Record<number, Record<string, string>>;
  probleme: string;
}

const vide = (proprietaire: string): FicheEnCours => ({ proprietaire, photo: null, occupe: null, lue: null, lignes: [], classes: [], erreurs: {}, probleme: '' });

let fiche = vide('');
const abonnes = new Set<() => void>();
const abonner = (f: () => void) => { abonnes.add(f); return () => { abonnes.delete(f); }; };

function remplacer(suite: FicheEnCours) {
  fiche = suite;
  abonnes.forEach((f) => f());
}

/** Fermer l'onglet ferait perdre la lecture ou les corrections : le navigateur demande d'abord. */
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => { if (fiche.lue || fiche.occupe === 'lecture') e.preventDefault(); });
}

export const lireFiche = (proprietaire: string): FicheEnCours => (fiche.proprietaire === proprietaire ? fiche : vide(proprietaire));
export const viderFiche = (proprietaire = '') => remplacer(vide(proprietaire));

/** Sans effet si, entre-temps, une autre personne s'est connectée ou si la fiche a été effacée. */
export function changerFiche(proprietaire: string, suite: Partial<FicheEnCours>) {
  if (fiche.proprietaire === proprietaire) remplacer({ ...fiche, ...suite });
}

export function useFiche(proprietaire: string): FicheEnCours {
  const actuelle = useSyncExternalStore(abonner, () => fiche);
  return actuelle.proprietaire === proprietaire ? actuelle : vide(proprietaire);
}
