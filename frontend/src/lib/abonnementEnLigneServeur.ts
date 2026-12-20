/**
 * Abonnements payés en ligne au propriétaire de Franck School (lot 8b, décision 100).
 * - Le propriétaire colle ses clés Nelsius (Plateforme > Paramètres).
 * - Une école renouvelle depuis son espace : prolongée dès que Nelsius confirme.
 * - Une nouvelle école s'inscrit et paie sur le site public : le propriétaire valide ou rembourse.
 * Le prix est toujours recalculé par le serveur.
 */
import { api, ecole } from './api';
import type { ClesNelsius } from './paiementEnLigneServeur';

export type Duree = 1 | 3 | 6 | 12;
export const DUREES: Duree[] = [1, 3, 6, 12];
export type PrixParDuree = Record<Duree, number>;

/* Clés du propriétaire (mêmes réponses que les clés d'une école, sans pause). */
export const clesProprietaire = () => api<{ data: ClesNelsius }>('/plateforme/nelsius').then((r) => r.data);
export const enregistrerClesProprietaire = (cle_secrete: string, secret_webhook: string) =>
  api<{ data: ClesNelsius }>('/plateforme/nelsius', 'PUT', { cle_secrete, secret_webhook }).then((r) => r.data);
export const retirerClesProprietaire = () => api<{ data: ClesNelsius }>('/plateforme/nelsius', 'DELETE').then((r) => r.data);

/* École : renouveler en ligne. */
export interface FormuleEnLigne {
  id: number;
  nom: string;
  prix: PrixParDuree;
}

export interface RenouvellementEnLigne {
  disponible: boolean;
  abonnement: { statut: string; est_essai: boolean; date_fin: string; jours_avant_fin: number; plan_id: number } | null;
  formules: FormuleEnLigne[];
}

export interface SuiviRenouvellement {
  reference: string;
  numero: string | null;
  statut: 'en_attente' | 'a_verifier' | 'confirme' | 'rejete' | 'a_rembourser' | 'rembourse' | 'echoue';
  montant: number;
  duree_mois: number;
  date_debut: string | null;
  date_fin: string | null;
}

export const renouvellement = () => api<{ data: RenouvellementEnLigne }>(ecole('/abonnement/en-ligne')).then((r) => r.data);
export const demarrerRenouvellement = (plan_id: number, duree_mois: Duree) =>
  api<{ data: { reference: string; adresse: string } }>(ecole('/abonnement/en-ligne'), 'POST', { plan_id, duree_mois }).then((r) => r.data);
export const suivreRenouvellement = (reference: string) =>
  api<{ data: SuiviRenouvellement }>(ecole(`/abonnement/en-ligne/${encodeURIComponent(reference)}`)).then((r) => r.data);

/* Site public : s'inscrire et payer. */
export interface FormulePublique {
  id: number;
  nom: string;
  prix: PrixParDuree;
}

export const formulesPubliques = () =>
  api<{ data: { formules: (Omit<FormulePublique, 'prix'> & { prix: PrixParDuree | null })[] } }>('/tarifs').then((r) =>
    r.data.formules.filter((f): f is FormulePublique => f.prix !== null),
  );

export interface FormulaireInscription {
  nom_ecole: string;
  type: string;
  sous_systeme: string;
  ville: string;
  region: string;
  contact_prenom: string;
  contact_nom: string;
  contact_role: string;
  email: string;
  telephone: string;
  nombre_eleves: number;
  plan_id: number;
  duree_mois: Duree;
  /** Champ caché : rempli seulement par les robots, le serveur refuse alors. */
  site_web: string;
}

export type StatutDemande = 'paiement_en_cours' | 'echoue' | 'a_verifier' | 'validee' | 'a_rembourser' | 'rembourse';

export const inscrire = (formulaire: FormulaireInscription) => {
  // Le champ caché n'est envoyé que s'il est rempli (un humain le laisse vide).
  const { site_web, ...reste } = formulaire;
  return api<{ data: { reference: string; adresse: string } }>('/inscription-en-ligne', 'POST', site_web ? formulaire : reste).then((r) => r.data);
};
export const suivreInscription = (reference: string) =>
  api<{ data: { reference: string; statut: StatutDemande; nom_ecole: string; montant: number } }>(`/inscription-en-ligne/${encodeURIComponent(reference)}`).then(
    (r) => r.data,
  );

/* Super Admin : demandes d'inscription payées. */
export interface DemandeInscription {
  id: number;
  reference: string;
  statut: StatutDemande;
  nom_ecole: string;
  type: string;
  sous_systeme: string;
  ville: string;
  region: string;
  contact: string;
  contact_role: string;
  email: string;
  telephone: string;
  nombre_eleves: number;
  formule: string;
  duree_mois: number;
  montant: number;
  cree_le: string;
  paye_le: string | null;
  etablissement_id: number | null;
  motif_traitement: string | null;
  traite_le: string | null;
  rembourse_le: string | null;
  reference_remboursement: string | null;
}

export const demandesInscription = (statut?: StatutDemande) =>
  api<{ data: DemandeInscription[]; a_verifier: number }>(`/plateforme/demandes-inscription${statut ? `?statut=${statut}` : ''}`);
export const validerDemande = (id: number) =>
  api<{ data: DemandeInscription & { lien_activation: string } }>(`/plateforme/demandes-inscription/${id}/valider`, 'POST').then((r) => r.data);
export const refuserDemande = (id: number, motif: string) =>
  api<{ data: DemandeInscription }>(`/plateforme/demandes-inscription/${id}/refuser`, 'POST', { motif }).then((r) => r.data);
export const demandeRemboursee = (id: number, reference_remboursement: string) =>
  api<{ data: DemandeInscription }>(`/plateforme/demandes-inscription/${id}/rembourse`, 'POST', { reference_remboursement }).then((r) => r.data);
