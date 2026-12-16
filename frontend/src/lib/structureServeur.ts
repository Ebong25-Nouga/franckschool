/**
 * Structure de l'école lue et écrite sur le serveur (lot 1, branchement) :
 * années scolaires, niveaux et séries, classes, matières, enseignants.
 */
import { api, ecole } from './api';

export interface Periode { id: number; numero: number; libelle: string; date_debut: string; date_fin: string; statut: string }
export interface AnneeServeur { id: number; libelle: string; date_debut: string; date_fin: string; statut: string; trimestres: Periode[]; sequences: Periode[] }
export interface NiveauServeur { id: number; libelle: string; sous_systeme: string; enseignement: string; cycle?: string | null; ordre?: number }
export interface SerieServeur { id: number; libelle: string; sous_systeme: string; enseignement: string }

export interface ClasseServeur {
  id: number;
  annee_scolaire_id: number;
  nom: string;
  niveau: NiveauServeur;
  serie: { id: number; libelle: string } | null;
  salle: string | null;
  capacite: number;
  effectif: number;
  professeur_principal: { id: number; nom: string } | null;
  nombre_matieres: number;
  total_coefficients: number;
}

export interface MatiereServeur { id: number; classe_id: number; code: string; nom: string; coefficient: number; groupe: 1 | 2 | 3; ordre_affichage: number }

export interface EnseignantServeur {
  id: number;
  civilite: string | null;
  nom: string;
  prenom: string;
  nom_affiche: string;
  telephone: string | null;
  email: string | null;
  matricule: string | null;
  specialite: string | null;
  type_contrat: string | null;
  heures_par_semaine: number | null;
  date_embauche: string | null;
  statut: string;
  matieres: { matiere: { id: number; code: string; nom: string }; classe: { id: number; nom: string }; depuis: string }[];
  classes_principales: { id: number; nom: string }[];
}

export const chargerAnnees = async () => (await api<{ data: AnneeServeur[] }>(ecole('/annees'))).data;
export const anneeActive = (l: AnneeServeur[]) => l.find((a) => a.statut === 'active') ?? null;
export const chargerNiveaux = async () => (await api<{ data: { niveaux: NiveauServeur[]; series: SerieServeur[] } }>(ecole('/niveaux'))).data;
export const chargerClasses = async () => (await api<{ data: ClasseServeur[] }>(ecole('/classes'))).data;
export const chargerMatieres = async (classeId: number) => (await api<{ data: MatiereServeur[] }>(ecole(`/classes/${classeId}/matieres`))).data;
export const chargerEnseignants = async () => (await api<{ data: EnseignantServeur[] }>(ecole('/enseignants'))).data;

export interface ClasseSaisie {
  annee_scolaire_id?: number;
  niveau_id: number;
  serie_id: number | null;
  nom: string;
  capacite: number;
  salle: string | null;
  professeur_principal_id: number | null;
  prevenir_parents?: boolean;
}

export async function enregistrerClasse(c: ClasseSaisie, id?: number): Promise<ClasseServeur> {
  return (await api<{ data: ClasseServeur }>(ecole(id ? `/classes/${id}` : '/classes'), id ? 'PUT' : 'POST', c)).data;
}

export type MatiereSaisie = Pick<MatiereServeur, 'code' | 'nom' | 'coefficient' | 'groupe'>;

export async function enregistrerMatiere(classeId: number, m: MatiereSaisie, id?: number): Promise<MatiereServeur> {
  const chemin = id ? `/classes/${classeId}/matieres/${id}` : `/classes/${classeId}/matieres`;
  return (await api<{ data: MatiereServeur }>(ecole(chemin), id ? 'PUT' : 'POST', m)).data;
}

export interface EnseignantSaisie {
  civilite: string;
  nom: string;
  prenom: string;
  specialite: string;
  telephone: string | null;
  email: string | null;
  type_contrat: 'permanent' | 'vacataire';
  heures_par_semaine: number;
}

/** Crée ou modifie un enseignant ; « compte_existant » dit si le contact avait déjà un compte dans l'école. */
export async function enregistrerEnseignant(e: EnseignantSaisie, id?: number) {
  return api<{ data: EnseignantServeur; compte_existant?: boolean }>(ecole(id ? `/enseignants/${id}` : '/enseignants'), id ? 'PUT' : 'POST', e);
}
export const changerStatutEnseignant = async (id: number, statut: 'actif' | 'inactif') =>
  (await api<{ data: EnseignantServeur }>(ecole(`/enseignants/${id}`), 'PUT', { statut })).data;
export const confierMatiere = async (id: number, matiereId: number, remplacer = false) =>
  (await api<{ data: EnseignantServeur }>(ecole(`/enseignants/${id}/matieres`), 'POST', { matiere_id: matiereId, remplacer })).data;
export const retirerMatiere = (id: number, matiereId: number) => api<null>(ecole(`/enseignants/${id}/matieres/${matiereId}`), 'DELETE');

/* ---------- Emplois du temps (jour_semaine : 1 = lundi … 6 = samedi) ---------- */
export interface CoursServeur {
  id: number;
  jour_semaine: number;
  heure_debut: string;
  heure_fin: string;
  classe: { id: number; nom: string; salle: string | null };
  matiere: { id: number; code: string; nom: string };
  enseignant: { id: number; nom: string } | null;
}
export interface PauseServeur { id: number; jour_semaine: number; heure_debut: string; heure_fin: string; libelle: string | null }
export interface CoursSaisie { matiere_id: number; jour_semaine: number; heure_debut: string; heure_fin: string; prevenir_parents?: boolean }

export async function chargerEmploi(filtre: { classe_id: number } | { professeur_id: number }) {
  const q = new URLSearchParams(Object.entries(filtre).map(([k, v]) => [k, String(v)]));
  return api<{ data: CoursServeur[]; pauses: PauseServeur[] }>(ecole(`/emplois-du-temps?${q}`));
}
export const enregistrerCours = (c: CoursSaisie, id?: number) => api(ecole(id ? `/emplois-du-temps/${id}` : '/emplois-du-temps'), id ? 'PUT' : 'POST', c);
export const supprimerCours = (id: number) => api<null>(ecole(`/emplois-du-temps/${id}`), 'DELETE');
export const viderJournee = (classeId: number, jour: number) => api<{ supprimes: number }>(ecole('/emplois-du-temps/vider-journee'), 'POST', { classe_id: classeId, jour_semaine: jour });
export const creerPause = (p: { jours: number[]; heure_debut: string; heure_fin: string; libelle: string | null }) => api(ecole('/emplois-du-temps/pauses'), 'POST', p);
export const supprimerPause = (id: number) => api<null>(ecole(`/emplois-du-temps/pauses/${id}`), 'DELETE');
export const chargerPauses = async () => (await api<{ data: PauseServeur[] }>(ecole('/emplois-du-temps/pauses'))).data;
