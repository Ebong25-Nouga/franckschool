/*
 * Élèves et inscriptions en mode serveur (branchement du lot 2).
 * Forme des données : ElevesController::presenter et InscriptionsController::presenter.
 */
import { api, ecole } from './api';

export type Lien = 'pere' | 'mere' | 'tuteur' | 'tutrice' | 'oncle' | 'tante' | 'grand_parent' | 'frere_soeur' | 'autre';
export const LIENS: { value: Lien; label: string }[] = [
  { value: 'pere', label: 'Père' }, { value: 'mere', label: 'Mère' }, { value: 'tuteur', label: 'Tuteur' }, { value: 'tutrice', label: 'Tutrice' },
  { value: 'oncle', label: 'Oncle' }, { value: 'tante', label: 'Tante' }, { value: 'grand_parent', label: 'Grand-parent' }, { value: 'frere_soeur', label: 'Frère ou sœur' }, { value: 'autre', label: 'Autre' },
];
export const libelleLien = (l: string) => LIENS.find((x) => x.value === l)?.label ?? l;

export interface ParentServeur { id: number; nom: string; prenom: string | null; telephone: string; lien: Lien; est_principal: boolean; acces_espace_parent: boolean }
export interface EleveServeur {
  id: number;
  matricule: string | null;
  nom: string;
  prenom: string;
  sexe: 'M' | 'F';
  date_naissance: string;
  lieu_naissance: string | null;
  statut: 'actif' | 'ancien' | 'transfere' | 'exclu';
  a_photo: boolean;
  tuteur_principal: ParentServeur | null;
  classe_actuelle: { id: number; nom: string } | null;
}
export interface FicheEleve extends EleveServeur {
  nationalite: string | null;
  adresse: string | null;
  informations_medicales: string | null;
  tuteurs: ParentServeur[];
  scolarite: { annee: string; classe: string; statut_eleve: string; statut: string; decision_fin_annee: string | null; date_sortie: string | null; motif_sortie: string | null; changements: { date_effet: string; de: string; vers: string; motif: string }[] }[];
}
export interface Page<T> { data: T[]; meta: { total: number; page: number; par_page: number } }

export interface InscriptionServeur {
  id: number;
  eleve: { id: number; matricule: string | null; nom: string; prenom: string; sexe: 'M' | 'F' };
  annee: { id: number; libelle: string };
  classe: { id: number; nom: string };
  statut_eleve: 'nouveau' | 'ancien' | 'redoublant';
  statut: 'en_attente' | 'active' | 'transferee' | 'abandon' | 'exclue' | 'terminee';
  date_inscription: string;
  inscrit_par: string | null;
  date_sortie: string | null;
  motif_sortie: string | null;
}
export interface AReinscrire {
  eleve: InscriptionServeur['eleve'];
  ancienne_classe: { id: number; nom: string };
  decision_fin_annee: string | null;
  deja_reinscrit: boolean;
  nouvelle_classe: { id: number; nom: string } | null;
}

export interface FicheSaisie {
  nom: string;
  prenom: string;
  sexe: 'M' | 'F';
  date_naissance: string;
  lieu_naissance: string | null;
  nationalite: string | null;
  adresse: string | null;
  informations_medicales: string | null;
}
export interface ParentSaisie { nom: string; prenom: string | null; telephone: string; lien: Lien; est_principal: boolean; acces_espace_parent: boolean }

const requete = (o: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();

export const chargerEleves = (f: { recherche?: string; statut?: string; page: number }) => api<Page<EleveServeur>>(ecole(`/eleves?${requete(f)}`));
export const chargerFiche = async (id: number) => (await api<{ data: FicheEleve }>(ecole(`/eleves/${id}`))).data;
export const modifierFiche = async (id: number, f: Partial<FicheSaisie>) => (await api<{ data: FicheEleve }>(ecole(`/eleves/${id}`), 'PUT', f)).data;
export const envoyerPhoto = (id: number, fichier: File) => {
  const corps = new FormData();
  corps.append('photo', fichier);
  return api(ecole(`/eleves/${id}/photo`), 'POST', corps);
};
export const urlPhoto = (id: number) => `${String(import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')}/api/v1${ecole(`/eleves/${id}/photo`)}`;

export const chargerInscriptions = (f: { classe_id?: number; statut?: string; recherche?: string; page: number; par_page?: number }) =>
  api<Page<InscriptionServeur> & { annee: { id: number; libelle: string } | null }>(ecole(`/inscriptions?${requete(f)}`));
export const chargerAReinscrire = (anneeId: number) => api<{ data: AReinscrire[]; annee: string; annee_precedente: string | null }>(ecole(`/inscriptions/a-reinscrire?annee_scolaire_id=${anneeId}`));
export const inscrire = (c: { annee_scolaire_id: number; classe_id: number; statut_eleve?: string; eleve_id?: number; eleve?: FicheSaisie & { tuteurs: ParentSaisie[] } }) =>
  api<{ data: InscriptionServeur; parents_repris: unknown }>(ecole('/inscriptions'), 'POST', c);
export const changerClasse = (id: number, classeId: number, motif: string) => api(ecole(`/inscriptions/${id}/changer-classe`), 'POST', { classe_id: classeId, motif });
export const enregistrerDepart = (id: number, type: 'transferee' | 'abandon' | 'exclue', motif: string) => api(ecole(`/inscriptions/${id}/depart`), 'POST', { type, motif_sortie: motif });
export const annulerDepart = (id: number) => api(ecole(`/inscriptions/${id}/depart`), 'DELETE');
