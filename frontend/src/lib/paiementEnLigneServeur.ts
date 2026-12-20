/**
 * Paiement en ligne de la scolarité avec Nelsius (lot 8a, décision 098).
 * Le parent choisit un montant, le serveur le vérifie (minimum, reste dû moins
 * les paiements déjà en cours depuis moins de 15 minutes), puis Nelsius ouvre
 * sa page de paiement. Au retour, le serveur redemande l'état à Nelsius.
 */
import { api, ecole } from './api';

export interface ScolariteEnLigne {
  total: number | null;
  paye: number;
  reste: number | null;
  reserve: number;
  maximum: number;
  minimum: number;
}

export interface PaiementEnCours {
  montant: number;
  expire_a: string;
  mien: boolean;
  reference: string | null;
}

export interface EtatEnLigne {
  actif: boolean;
  /** Clés présentes mais mis en pause par Franck School (décision 099). */
  en_pause: boolean;
  scolarite: ScolariteEnLigne | null;
  en_cours: PaiementEnCours[];
}

export type StatutEnLigne = 'en_attente' | 'reussi' | 'echoue' | 'expire';

export interface PaiementEnLigneServeur {
  reference: string;
  statut: StatutEnLigne;
  montant: number;
  montant_en_trop: number;
  expire_a: string;
  eleve: { id: number; prenom: string; nom: string };
  recu: { id: number; numero: string } | null;
}

export interface ClesNelsius {
  /** Clés enregistrées. */
  actif: boolean;
  /** Mis en pause par Franck School : l'école ne peut pas lever la pause (décision 099). */
  bloque: boolean;
  mode: 'test' | 'reel' | null;
  fin_cle: string | null;
  adresse_webhook: string;
}

export const etatEnLigne = (eleveId: number) => api<{ data: EtatEnLigne }>(ecole(`/parent/eleves/${eleveId}/paiement-en-ligne`)).then((r) => r.data);

export const demarrerPaiement = (eleveId: number, montant: number) =>
  api<{ data: { reference: string; adresse: string } }>(ecole(`/parent/eleves/${eleveId}/paiement-en-ligne`), 'POST', { montant }).then((r) => r.data);

export const voirPaiement = (reference: string) =>
  api<{ data: PaiementEnLigneServeur }>(ecole(`/parent/paiements-en-ligne/${encodeURIComponent(reference)}`)).then((r) => r.data);

export const clesNelsius = () => api<{ data: ClesNelsius }>(ecole('/parametres/paiement-en-ligne')).then((r) => r.data);

export const enregistrerClesNelsius = (cle_secrete: string, secret_webhook: string) =>
  api<{ data: ClesNelsius }>(ecole('/parametres/paiement-en-ligne'), 'PUT', { cle_secrete, secret_webhook }).then((r) => r.data);

export const retirerClesNelsius = () => api<{ data: ClesNelsius }>(ecole('/parametres/paiement-en-ligne'), 'DELETE').then((r) => r.data);

/** La page de paiement s'ouvre seulement en https (le serveur le vérifie aussi). */
export const adresseSure = (adresse: string) => {
  try {
    return new URL(adresse).protocol === 'https:';
  } catch {
    return false;
  }
};

/* Super Admin : pause / reprise du paiement en ligne des écoles (décision 099). */
export interface EcoleEnLigne {
  id: number;
  nom: string;
  statut: string;
  configure: boolean;
  bloque: boolean;
  bloque_a: string | null;
  mode: 'test' | 'reel' | null;
  fin_cle: string | null;
}

export const ecolesEnLigne = () => api<{ data: EcoleEnLigne[] }>('/plateforme/paiements-en-ligne').then((r) => r.data);

export const changerPauseEcole = (id: number, bloquer: boolean) =>
  api<{ data: EcoleEnLigne }>(`/plateforme/paiements-en-ligne/${id}/${bloquer ? 'bloquer' : 'debloquer'}`, 'POST').then((r) => r.data);

export const changerPauseToutes = (bloquer: boolean) =>
  api<{ data: { changees: number } }>(`/plateforme/paiements-en-ligne/${bloquer ? 'bloquer-tout' : 'debloquer-tout'}`, 'POST').then((r) => r.data);
