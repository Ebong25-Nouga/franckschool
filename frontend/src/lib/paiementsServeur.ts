/**
 * Paiements des écoles et revenus, lus et écrits sur le serveur (lot 7d, décision 095).
 * Le Super Admin saisit un paiement reçu hors du site, puis le confirme
 * (l'abonnement est prolongé) ou le refuse (à rembourser → remboursé).
 */
import { api, telechargerFichier } from './api';

export type StatutPaiementServeur = 'a_verifier' | 'confirme' | 'rejete' | 'a_rembourser' | 'rembourse';
export type ModeServeur = 'especes' | 'mtn_momo' | 'orange_money' | 'virement';

export const LIBELLES_MODES: Record<ModeServeur, string> = {
  especes: 'Espèces',
  mtn_momo: 'MTN Mobile Money',
  orange_money: 'Orange Money',
  virement: 'Virement',
};

export interface PaiementServeur {
  id: number;
  numero: string;
  etablissement_id: number;
  ecole: string;
  plan_id: number;
  formule: string;
  duree_mois: number;
  montant_attendu: number;
  montant: number;
  ecart: number;
  mode: ModeServeur;
  reference_externe: string | null;
  date_paiement: string;
  statut: StatutPaiementServeur;
  a_justificatif: boolean;
  note: string | null;
  motif_traitement: string | null;
  traite_le: string | null;
  rembourse_le: string | null;
  reference_remboursement: string | null;
  abonnement_id: number | null;
}

export interface Echeance {
  etablissement_id: number;
  ecole: string;
  formule: string;
  statut: string;
  date_fin: string;
  fin_acces: string;
  jours_avant_fin: number;
}

export interface Revenus {
  total: number;
  par_mois: number[];
  par_formule: Record<string, number>;
  par_mode: Partial<Record<ModeServeur, number>>;
  a_verifier: { nombre: number; montant: number };
  a_rembourser: { nombre: number; montant: number };
  echeances: Echeance[];
}

const URL = '/plateforme/paiements-abonnements';

export async function chargerPaiements(statut: StatutPaiementServeur | 'tous', page: number) {
  const params = new URLSearchParams({ page: String(page) });
  if (statut !== 'tous') params.set('statut', statut);
  return api<{ data: PaiementServeur[]; meta: { page: number; pages: number; total: number } }>(`${URL}?${params}`);
}

/** null = formule sur devis : le montant convenu fait foi. */
export async function montantAttendu(planId: number, duree: number): Promise<number | null> {
  return (await api<{ data: { montant_attendu: number | null } }>(`${URL}/montant?plan_id=${planId}&duree_mois=${duree}`)).data.montant_attendu;
}

export interface NouveauPaiement {
  etablissement_id: number;
  plan_id: number;
  duree_mois: number;
  montant: number;
  mode: ModeServeur;
  reference_externe: string;
  date_paiement: string;
  note: string;
  justificatif?: File;
}

export async function saisirPaiement(n: NouveauPaiement): Promise<PaiementServeur> {
  const corps = new FormData();
  Object.entries(n).forEach(([cle, valeur]) => {
    if (valeur !== undefined && valeur !== '') corps.append(cle, valeur instanceof File ? valeur : String(valeur));
  });
  return (await api<{ data: PaiementServeur }>(URL, 'POST', corps)).data;
}

export async function validerPaiement(id: number, motif: string): Promise<PaiementServeur> {
  return (await api<{ data: PaiementServeur }>(`${URL}/${id}/valider`, 'POST', { motif: motif || null })).data;
}

export async function refuserPaiement(id: number, motif: string, rembourser: boolean): Promise<PaiementServeur> {
  return (await api<{ data: PaiementServeur }>(`${URL}/${id}/refuser`, 'POST', { motif, rembourser })).data;
}

export async function marquerRembourse(id: number, reference: string): Promise<PaiementServeur> {
  return (await api<{ data: PaiementServeur }>(`${URL}/${id}/rembourse`, 'POST', { reference_remboursement: reference })).data;
}

export const telechargerJustificatif = (p: PaiementServeur) =>
  telechargerFichier(`${URL}/${p.id}/justificatif`, `Justificatif ${p.numero}`, 'Le justificatif');

export async function chargerRevenus(annee: number): Promise<Revenus> {
  return (await api<{ data: Revenus }>(`/plateforme/revenus?annee=${annee}`)).data;
}
