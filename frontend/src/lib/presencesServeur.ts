/*
 * Appel en classe, suivi des appels et absences en mode serveur (branchement du lot 3).
 * Forme des données : AppelsController et AbsencesController.
 */
import { api, ecole } from './api';

export interface CoursDuJour {
  id: number;
  jour: string;
  heure_debut: string;
  heure_fin: string;
  classe: { id: number; nom: string; salle: string | null };
  matiere: { id: number; nom: string };
  ouvert: boolean;
  appel: { valide_le: string; corrige_le: string | null; effectif: number; absents: number; retards: number } | null;
}
export type StatutAppel = 'present' | 'absent' | 'retard';
export interface LigneAppel { inscription_id: number; eleve: { id: number; nom: string; prenom: string }; statut: StatutAppel; minutes_retard: number | null }
export interface FicheAppel {
  cours: Omit<CoursDuJour, 'ouvert' | 'appel'>;
  date: string;
  appel: { id: number; valide_le: string; corrige_le: string | null; effectif: number } | null;
  eleves: LigneAppel[];
}
export interface SuiviAppel {
  cours_id: number;
  heure_debut: string;
  heure_fin: string;
  classe: string;
  matiere: string;
  enseignant: string | null;
  appel: { valide_le: string; corrige_le: string | null; par: string; effectif: number; absents: number; retards: number } | null;
}
export interface JustificationServeur {
  id: number;
  motif: string;
  libelle_motif: string;
  message: string | null;
  statut: 'en_attente' | 'acceptee' | 'refusee';
  motif_refus: string | null;
  piece_jointe: { nom: string; taille: number } | null;
  envoyee_le: string | null;
  traitee_le: string | null;
}
export interface AbsenceServeur {
  id: number;
  type: 'absence' | 'retard';
  date_absence: string;
  heure_debut: string | null;
  heure_fin: string | null;
  duree_minutes: number | null;
  matiere: string | null;
  motif: string | null;
  statut: 'non_justifiee' | 'en_attente' | 'justifiee';
  depuis_appel: boolean;
  eleve: { id: number; nom: string; prenom: string };
  classe: { id: number; nom: string };
  justification: JustificationServeur | null;
}
export interface AbsenceSaisie {
  inscription_id: number;
  type: 'absence' | 'retard';
  date_absence: string;
  heure_debut: string | null;
  heure_fin: string | null;
  duree_minutes: number | null;
  motif: string | null;
}

const requete = (o: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();

export const coursDuJour = () => api<{ date: string; heure: string; data: CoursDuJour[] }>(ecole('/appels/aujourdhui'));
export const chargerAppel = async (coursId: number) => (await api<{ data: FicheAppel }>(ecole(`/cours/${coursId}/appel`))).data;
export const enregistrerAppel = async (coursId: number, signalements: { inscription_id: number; statut: 'absent' | 'retard'; minutes_retard: number | null }[]) =>
  (await api<{ data: FicheAppel }>(ecole(`/cours/${coursId}/appel`), 'PUT', { signalements })).data;
/** Secrétariat : toute l'école ; titulaire (lot 9e-2) : sa classe principale seulement. */
export const suiviAppels = (date: string, chemin = '/suivi-appels') => api<{ date: string; data: SuiviAppel[] }>(ecole(`${chemin}?date=${date}`));

export const chargerAbsences = (f: { du: string; au: string; classe_id?: number; statut?: string; type?: string }) =>
  api<{ du: string; au: string; data: AbsenceServeur[] }>(ecole(`/absences?${requete(f)}`));
export const saisirAbsence = (a: AbsenceSaisie) => api<{ data: AbsenceServeur }>(ecole('/absences'), 'POST', a);
export const justifierAbsence = (id: number, motif: string) => api<{ data: AbsenceServeur }>(ecole(`/absences/${id}/justifier`), 'POST', { motif });
export const chargerJustifications = () => api<{ data: (JustificationServeur & { absence: AbsenceServeur; parent: string })[] }>(ecole('/justifications'));
export const accepterJustification = (id: number) => api(ecole(`/justifications/${id}/accepter`), 'POST');
export const refuserJustification = (id: number, motif: string) => api(ecole(`/justifications/${id}/refuser`), 'POST', { motif_refus: motif });
export const cheminPiece = (id: number) => ecole(`/justifications/${id}/piece-jointe`);
