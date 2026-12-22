/**
 * Assistant IA en mode serveur (décision 112).
 * Les écrans ne parlent jamais à Google : ils parlent à notre serveur, qui garde la clé,
 * compte les demandes et cache les noms dans les questions écrites.
 */
import { api, ecole } from './api';
import type { Lien } from './elevesServeur';

/** Lire une fiche peut prendre près d'une minute ; le serveur s'arrête avant (50 s). */
const DELAI_IA_MS = 60_000;
const COTE_MAX_PX = 2200;
export const FICHE_MAX_OCTETS = 8 * 1024 * 1024;

/** Discussions gardées dans l'onglet seulement, effacées à la déconnexion (ordinateur partagé). */
export const CLE_DISCUSSIONS_IA = 'fs.assistant-ia';

export interface EtatIA { ouvert: boolean; quota: number; periode: 'jour' | 'semaine'; restantes: number }
export interface ReponseIA {
  type: string;
  intro: string;
  tableau: { colonnes: string[]; lignes: string[][]; total?: string } | null;
  brouillon: string | null;
}
export type CaseDouteuse = 'nom' | 'prenom' | 'sexe' | 'date_naissance' | 'classe' | 'parent_nom' | 'parent_telephone' | 'parent_lien';
export interface EleveLu {
  nom: string;
  prenom: string;
  sexe: 'M' | 'F' | '';
  date_naissance: string;
  classe_lue: string;
  classe_id: number | null;
  parents: { nom: string; prenom: string; telephone: string; telephone_valide: boolean; lien: Lien | '' }[];
  a_verifier: CaseDouteuse[];
  existe: { matricule: string | null; date_naissance: string } | null;
}
export interface FicheLue { demande_id: number; annee: { id: number; libelle: string }; il_en_reste: boolean; eleves: EleveLu[] }
export interface LigneAEnregistrer {
  classe_id: number | null;
  eleve: {
    nom: string;
    prenom: string;
    sexe: string;
    date_naissance: string;
    tuteurs: { nom: string; prenom: string | null; telephone: string; lien: Lien | '' }[];
  };
}

export const adresseEtatIA = () => ecole('/assistant');
/** Après un refus : une collègue a peut-être pris la dernière demande. */
export const lireEtatIA = async () => (await api<{ data: EtatIA }>(adresseEtatIA())).data;

export const poserQuestion = (texte: string, precedent?: string) =>
  api<{ data: ReponseIA; compteur: EtatIA }>(ecole('/assistant/question'), 'POST', { texte, precedent }, DELAI_IA_MS);

export function lireFichePapier(fiche: File) {
  const corps = new FormData();
  corps.append('fiche', fiche);
  return api<{ data: FicheLue; compteur: EtatIA }>(ecole('/assistant/fiche'), 'POST', corps, DELAI_IA_MS);
}

export const enregistrerFichePapier = async (demande: number, lignes: LigneAEnregistrer[]) =>
  (await api<{ data: { enregistres: number } }>(ecole(`/assistant/fiche/${demande}/enregistrer`), 'POST', { lignes }, DELAI_IA_MS)).data.enregistres;

/**
 * Photo du téléphone (souvent 5 à 12 Mo) ramenée à une taille lisible et légère.
 * La copie perd aussi les informations cachées de la photo (lieu, appareil).
 * Un PDF, ou une photo que le navigateur ne sait pas ouvrir, part telle quelle.
 */
export async function allegerPhoto(fichier: File): Promise<File> {
  if (!fichier.type.startsWith('image/')) return fichier;
  try {
    const image = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
    const echelle = Math.min(1, COTE_MAX_PX / Math.max(image.width, image.height));
    const toile = document.createElement('canvas');
    toile.width = Math.round(image.width * echelle);
    toile.height = Math.round(image.height * echelle);
    toile.getContext('2d')?.drawImage(image, 0, 0, toile.width, toile.height);
    image.close();
    const blob = await new Promise<Blob | null>((ok) => toile.toBlob(ok, 'image/jpeg', 0.85));
    return blob ? new File([blob], 'fiche.jpg', { type: 'image/jpeg' }) : fichier;
  } catch {
    return fichier;
  }
}

/* ---------- Super Administrateur ---------- */
export interface EcoleIA { id: number; nom: string; ville: string | null; actif: boolean; quota: number; periode: 'jour' | 'semaine'; utilisees: number; mois: number }
export interface PlateformeIA { cle_presente: boolean; active: boolean; ecoles: EcoleIA[] }

export const ADRESSE_IA_PLATEFORME = '/plateforme/ia';
export const allumerIA = async (active: boolean) => (await api<{ data: PlateformeIA }>(ADRESSE_IA_PLATEFORME, 'PUT', { active })).data;
export const reglerEcoleIA = async (e: Pick<EcoleIA, 'id' | 'actif' | 'quota' | 'periode'>) =>
  (await api<{ data: PlateformeIA }>(`${ADRESSE_IA_PLATEFORME}/ecoles/${e.id}`, 'PUT', { actif: e.actif, quota: e.quota, periode: e.periode })).data;
