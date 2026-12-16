/*
 * Notes, relevés et bulletins en mode serveur (branchement du lot 4).
 * Forme des données : MesNotesController, RelevesController, BulletinsController, ModeleBulletinController.
 */
import { useEffect, useState } from 'react';
import { api, ecole } from './api';
import { anneeActive, chargerAnnees, type Periode } from './structureServeur';

export type EtatReleve = 'a_saisir' | 'brouillon' | 'soumise' | 'a_corriger' | 'validee';
export type TypeEvaluation = 'interrogation' | 'devoir' | 'composition' | 'examen' | 'autre';
export const TYPES_EVALUATION: TypeEvaluation[] = ['interrogation', 'devoir', 'composition', 'examen', 'autre'];

export interface SequenceInfo { id: number; numero?: number; libelle: string; saisie_ouverte: boolean; dates_saisie: { debut: string; fin: string } | null }
export interface LigneReleve {
  matiere: { id: number; code: string; nom: string; coefficient: number };
  classe: { id: number; nom: string };
  enseignant: { id: number; nom: string } | null;
  etat: EtatReleve;
  evaluations: number;
  notes_saisies: number;
  notes_envoyees: number;
  notes_attendues: number;
  commentaire: string | null;
  soumis_le: string | null;
  valide_le: string | null;
}
export interface EvaluationServeur {
  id: number;
  matiere_id: number;
  sequence_id: number;
  type: TypeEvaluation;
  libelle: string;
  date_evaluation: string;
  note_sur: number;
  poids: number;
  statut: 'brouillon' | 'soumise' | 'validee' | 'rejetee' | 'verrouillee';
  modifiable: boolean;
  motif_rejet: string | null;
  notes_saisies?: number;
}
export interface EvaluationSaisie { type: TypeEvaluation; libelle: string; date_evaluation: string; note_sur: number; poids: number }
export interface NoteEleve {
  inscription_id: number;
  eleve: { id: number; nom: string; prenom: string };
  statut: 'saisie' | null;
  valeur: number | null;
  appreciation: string | null;
  envoyee: boolean;
  zero_automatique: boolean;
}
export interface NoteEnvoi { inscription_id: number; statut: 'saisie' | 'aucune'; valeur: number | null }

export interface DetailReleve {
  matiere: { id: number; nom: string; coefficient: number };
  classe: { id: number; nom: string };
  sequence: SequenceInfo;
  etat: EtatReleve;
  evaluations: { id: number; type: TypeEvaluation; libelle: string; date_evaluation: string; note_sur: number; poids: number; statut: string; motif_rejet: string | null }[];
  eleves: { inscription_id: number; eleve: { id: number; nom: string; prenom: string }; notes: { evaluation_id: number; statut: string; valeur: number | null; envoyee_le: string | null; zero_automatique: boolean }[] }[];
  historique: { evaluation_id: number; eleve: string | null; ancien: { statut: string | null; valeur: number | null }; nouveau: { statut: string | null; valeur: number | null }; motif: string | null; par: string | null; le: string | null }[];
}

export interface BulletinResume {
  id: number;
  version: number;
  statut: 'brouillon' | 'publie';
  eleve: { id: number; nom: string; prenom: string; matricule: string | null };
  moyenne_generale: number | null;
  rang: number | null;
  ex_aequo: boolean;
  effectif_classe: number;
  appreciation: string | null;
  publie_at: string | null;
}
export interface BulletinDetail extends BulletinResume {
  classe: { id: number; nom: string };
  trimestre: { id: number; numero: number; libelle: string };
  classe_chiffres: { moyenne: number | null; premier: number | null; dernier: number | null; taux_reussite: number | null };
  total_coefficients: number;
  annuel: { moyenne: number | null; rang: number | null; decision_libelle: string | null } | null;
  lignes: { matiere: string; professeur: string | null; coefficient: number; moyenne: number | null; total: number | null; rang: number | null; moyenne_classe: number | null }[];
}
export interface ModeleServeur { version: number; largeur: number; hauteur: number; champs: unknown[]; valide_at: string | null }

const qs = (p: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();

/* ---- Enseignant ---- */
export const mesReleves = (sequenceId: number) => api<{ sequence: SequenceInfo; data: LigneReleve[] }>(ecole(`/mes-releves?${qs({ sequence_id: sequenceId })}`));
export const evaluationsDe = (matiereId: number, sequenceId: number) =>
  api<{ matiere: { id: number; nom: string; classe: { id: number; nom: string } }; sequence: SequenceInfo; effectif: number; data: EvaluationServeur[] }>(ecole(`/matieres/${matiereId}/evaluations?${qs({ sequence_id: sequenceId })}`));
export const creerEvaluation = (matiereId: number, sequenceId: number, e: EvaluationSaisie) =>
  api<{ data: EvaluationServeur }>(ecole(`/matieres/${matiereId}/evaluations`), 'POST', { sequence_id: sequenceId, ...e });
export const supprimerEvaluation = (id: number) => api<void>(ecole(`/evaluations/${id}`), 'DELETE');
export const notesDe = (id: number) => api<{ data: { evaluation: EvaluationServeur; eleves: NoteEleve[] } }>(ecole(`/evaluations/${id}/notes`));
export const enregistrerNotes = (id: number, notes: NoteEnvoi[]) =>
  api<{ data: { evaluation: EvaluationServeur; eleves: NoteEleve[] } }>(ecole(`/evaluations/${id}/notes`), 'PUT', { notes });
export const soumettreReleve = (matiereId: number, sequenceId: number) =>
  api<{ message: string; data: { envoyees: number; manquantes: number; etat: string } }>(ecole(`/releves/${matiereId}/${sequenceId}/soumettre`), 'POST');

/* ---- Direction / secrétariat ---- */
export const releves = (sequenceId: number, classeId?: number) =>
  api<{ sequence: SequenceInfo; data: LigneReleve[] }>(ecole(`/releves?${qs({ sequence_id: sequenceId, classe_id: classeId })}`));
export const detailReleve = (matiereId: number, sequenceId: number) => api<DetailReleve>(ecole(`/releves/${matiereId}/${sequenceId}`));
export const validerReleve = (matiereId: number, sequenceId: number) => api<{ message: string }>(ecole(`/releves/${matiereId}/${sequenceId}/valider`), 'POST');
export const corrigerReleve = (matiereId: number, sequenceId: number, commentaire: string) =>
  api<{ message: string }>(ecole(`/releves/${matiereId}/${sequenceId}/corriger`), 'POST', { commentaire });
export const rouvrirReleve = (matiereId: number, sequenceId: number, motif: string) =>
  api<{ message: string }>(ecole(`/releves/${matiereId}/${sequenceId}/rouvrir`), 'POST', { motif });

export const bulletins = (classeId: number, trimestreId: number) =>
  api<{ brouillons: number; publies: number; data: BulletinResume[] }>(ecole(`/bulletins?${qs({ classe_id: classeId, trimestre_id: trimestreId })}`));
export const bulletin = (id: number) => api<{ data: BulletinDetail }>(ecole(`/bulletins/${id}`));
export const preparerBulletins = (classeId: number, trimestreId: number) =>
  api<{ message: string; nombre: number }>(ecole('/bulletins/preparer'), 'POST', { classe_id: classeId, trimestre_id: trimestreId });
export const publierBulletins = (classeId: number, trimestreId: number) =>
  api<{ message: string; nombre: number }>(ecole('/bulletins/publier'), 'POST', { classe_id: classeId, trimestre_id: trimestreId });
export const changerAppreciation = (id: number, appreciation: string) =>
  api<{ message: string; data: BulletinResume }>(ecole(`/bulletins/${id}/appreciation`), 'PUT', { appreciation });
export const cheminPdfBulletin = (id: number) => ecole(`/bulletins/${id}/pdf`);
export const cheminPdfClasse = (classeId: number, trimestreId: number, statut: 'brouillon' | 'publie') =>
  ecole(`/bulletins/pdf?${qs({ classe_id: classeId, trimestre_id: trimestreId, statut })}`);
export const modeleBulletin = () => api<{ data: ModeleServeur | null }>(ecole('/modele-bulletin'));

export const ETATS_RELEVE: Record<EtatReleve, { label: string; ton: 'neutre' | 'feutre' | 'stylo' | 'valide' | 'encre' }> = {
  a_saisir: { label: 'À saisir', ton: 'neutre' },
  brouillon: { label: 'En saisie', ton: 'encre' },
  soumise: { label: 'À valider', ton: 'feutre' },
  a_corriger: { label: 'À corriger', ton: 'stylo' },
  validee: { label: 'Validé', ton: 'valide' },
};
export const virgule = (n: number | null | undefined) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 }));

/** Séquences de l'année active ; celle du jour est choisie d'abord. */
export function useSequences() {
  const [sequences, setSequences] = useState<Periode[] | null>(null);
  const [choisie, setChoisie] = useState<number | null>(null);
  useEffect(() => {
    let actif = true;
    chargerAnnees().then((l) => {
      if (!actif) return;
      const s = anneeActive(l)?.sequences ?? [];
      const d = new Date();
      const jour = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      setSequences(s);
      setChoisie((s.find((x) => x.date_debut <= jour && jour <= x.date_fin) ?? s[0])?.id ?? null);
    }).catch(() => actif && setSequences([]));
    return () => { actif = false; };
  }, []);
  return { sequences, choisie, setChoisie };
}
