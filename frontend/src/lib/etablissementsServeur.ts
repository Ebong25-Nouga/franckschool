import { localeDates } from './langue';
/**
 * Écoles, administrateurs, lien d'activation et numéro WhatsApp lus et écrits sur le serveur (lot 7b, décision 091).
 * Traduit les noms du serveur (code, cree_le, abonnement…) vers ceux de l'écran (identifiant, inscription, formule…).
 */
import { api } from './api';
import type { Ecole, Statut } from '../pages/plateforme/Etablissements';

export interface AdminServeur {
  id: number;
  etablissement_id: number;
  ecole: string;
  prenom: string;
  nom: string;
  email: string;
  telephone: string;
  statut: 'en_attente' | 'actif' | 'desactive' | 'bloque' | 'suspendu';
  cree_le: string | null;
  derniere_connexion: string | null;
  lien_expire_le: string | null;
}
interface EcoleServeur {
  id: number;
  code: string;
  lien: string;
  nom: string;
  ville: string;
  region: string;
  adresse: string | null;
  telephone: string;
  email: string;
  statut: string;
  cree_le: string | null;
  abonnement: { formule: string; est_essai: boolean; statut: string; date_fin: string; fin_acces?: string } | null;
  administrateurs: AdminServeur[];
  historique?: { ancien_statut: string | null; nouveau_statut: string; motif: string | null; created_at: string; par: string }[];
}

const COULEURS = ['#1d4ed8', '#0f766e', '#b45309', '#7c3aed', '#be123c', '#0369a1'];

function statut(e: EcoleServeur): Statut {
  if (e.statut === 'suspendu') return 'suspendu';
  if (e.statut === 'cloture') return 'cloture';
  if (e.statut === 'expire' || e.abonnement?.statut === 'expire') return 'expire';
  if (e.abonnement?.statut === 'grace') return 'grace';
  return e.abonnement?.est_essai ? 'essai' : 'actif';
}

const LIBELLES: Record<string, string> = {
  essai: 'Essai gratuit commencé',
  active: 'École réactivée',
  suspendue: 'École suspendue',
  rappel: 'Rappel envoyé à la direction',
  grace: 'Abonnement à payer (jours en plus)',
  expire: 'Accès bloqué : abonnement terminé',
  paiement: 'Paiement confirmé',
};

export function versEcole(e: EcoleServeur): Ecole {
  const admin = e.administrateurs[0];
  return {
    id: e.id,
    identifiant: e.code,
    lien: e.lien,
    nom: e.nom,
    ville: e.ville,
    region: e.region,
    adresse: e.adresse ?? '',
    telephone: e.telephone,
    email: e.email,
    responsable: admin ? `${admin.prenom} ${admin.nom}` : '—',
    inscription: e.cree_le ?? new Date().toISOString(),
    formule: e.abonnement?.formule ?? '—',
    statut: statut(e),
    echeance: e.abonnement?.date_fin ?? e.cree_le ?? new Date().toISOString(),
    finAcces: e.abonnement?.fin_acces,
    eleves: 0,
    utilisateurs: e.administrateurs.length,
    connexions7j: 0,
    recouvrement: 0,
    couleur: COULEURS[e.id % COULEURS.length],
    motifSuspension: e.historique?.find((h) => h.nouveau_statut === 'suspendue')?.motif ?? undefined,
    evenements: (e.historique ?? []).map((h) => ({
      quand: new Date(h.created_at).toLocaleString(localeDates(), { dateStyle: 'short', timeStyle: 'short' }),
      texte: [LIBELLES[h.nouveau_statut] ?? h.nouveau_statut, h.motif, h.par && `par ${h.par}`].filter(Boolean).join(' · '),
    })),
  };
}

/* ---------- Écoles ---------- */

export async function chargerEtablissements(): Promise<Ecole[]> {
  const { data } = await api<{ data: EcoleServeur[] }>('/plateforme/etablissements');
  return data.map(versEcole);
}

export async function chargerFiche(id: number): Promise<Ecole> {
  const { data } = await api<{ data: EcoleServeur }>(`/plateforme/etablissements/${id}`);
  return versEcole(data);
}

export interface NouvelleEcole {
  nom: string;
  type: string;
  sous_systeme: string;
  ville: string;
  region: string;
  adresse: string;
  telephone: string;
  email: string;
  plan_id: number;
  admin_prenom: string;
  admin_nom: string;
  admin_email: string;
  admin_telephone: string;
}

export async function ouvrirEcole(n: NouvelleEcole): Promise<{ ecole: Ecole; lien: string }> {
  const { data } = await api<{ data: EcoleServeur & { lien_activation: string } }>('/plateforme/etablissements', 'POST', n);
  return { ecole: versEcole(data), lien: data.lien_activation };
}

export async function modifierEcole(e: Ecole, motif: string): Promise<Ecole> {
  const corps = { nom: e.nom, ville: e.ville, region: e.region, adresse: e.adresse || null, telephone: e.telephone, email: e.email, motif };
  const { data } = await api<{ data: EcoleServeur }>(`/plateforme/etablissements/${e.id}`, 'PUT', corps);
  return ficheOuReponse(e.id, data);
}

/** Suspendre ou réactiver : toujours avec un motif (écrit dans l'historique). */
export async function changerStatutEcole(id: number, action: 'suspendre' | 'reactiver', motif: string): Promise<Ecole> {
  const { data } = await api<{ data: EcoleServeur }>(`/plateforme/etablissements/${id}/${action}`, 'POST', { motif });
  return ficheOuReponse(id, data);
}

/**
 * Le changement est déjà enregistré : si la relecture de la fiche (pour
 * l'historique) échoue, on garde la réponse du serveur au lieu d'annoncer
 * un échec qui pousserait à recommencer.
 */
function ficheOuReponse(id: number, data: EcoleServeur): Promise<Ecole> {
  return chargerFiche(id).catch(() => versEcole(data));
}

/* ---------- Administrateurs ---------- */

export async function chargerAdministrateurs(): Promise<AdminServeur[]> {
  return (await api<{ data: AdminServeur[] }>('/plateforme/administrateurs')).data;
}

type AvecLien = AdminServeur & { lien_activation: string };

export async function inviterAdmin(ecoleId: number, a: { prenom: string; nom: string; email: string; telephone: string }): Promise<AvecLien> {
  const corps = { admin_prenom: a.prenom, admin_nom: a.nom, admin_email: a.email, admin_telephone: a.telephone };
  return (await api<{ data: AvecLien }>(`/plateforme/etablissements/${ecoleId}/administrateurs`, 'POST', corps)).data;
}

export async function renvoyerLien(id: number): Promise<AvecLien> {
  return (await api<{ data: AvecLien }>(`/plateforme/administrateurs/${id}/lien`, 'POST')).data;
}

/** Lot 9d : suspendre ou réactiver un seul administrateur (mot de passe redemandé par le serveur). */
export async function changerStatutAdmin(id: number, action: 'suspendre' | 'reactiver', motif: string): Promise<AdminServeur> {
  return (await api<{ data: AdminServeur }>(`/plateforme/administrateurs/${id}/${action}`, 'POST', { motif })).data;
}

/** Lot 9b : nouveau lien d'une école. Sans lien choisi, le serveur en fabrique un avec un petit code. */
export async function changerLienEcole(id: number, lien: string | null): Promise<string> {
  return (await api<{ data: { lien: string } }>(`/plateforme/etablissements/${id}/lien`, 'PUT', lien ? { lien } : {})).data.lien;
}

export async function annulerInvitation(id: number, motif: string): Promise<AdminServeur> {
  return (await api<{ data: AdminServeur }>(`/plateforme/administrateurs/${id}/annuler`, 'POST', { motif })).data;
}

/* ---------- Numéro WhatsApp du propriétaire (Paramètres) ---------- */

export async function chargerContact(): Promise<string | null> {
  return (await api<{ data: { whatsapp: string | null } }>('/contact')).data.whatsapp;
}

export async function enregistrerContact(whatsapp: string | null): Promise<string | null> {
  return (await api<{ data: { whatsapp: string | null } }>('/plateforme/contact', 'PUT', { whatsapp })).data.whatsapp;
}

/* ---------- Activation du compte (page publique) ---------- */

export interface InfosActivation {
  prenom: string;
  email: string;
  ecole: string;
  lien_ecole: string;
  expire_le: string;
}

export async function lireActivation(jeton: string): Promise<InfosActivation> {
  return (await api<{ data: InfosActivation }>(`/activer/${encodeURIComponent(jeton)}`)).data;
}

export async function activerCompte(jeton: string, motDePasse: string, confirmation: string): Promise<string> {
  const corps = { mot_de_passe: motDePasse, mot_de_passe_confirmation: confirmation };
  return (await api<{ data: { lien_ecole: string } }>(`/activer/${encodeURIComponent(jeton)}`, 'POST', corps)).data.lien_ecole;
}
