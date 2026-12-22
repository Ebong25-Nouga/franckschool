import { langue, t } from './langue';
/**
 * Client du serveur Laravel (décision 084).
 *
 * - Mode démonstration (par défaut) : tout reste dans le navigateur, rien n'est appelé.
 * - Mode serveur (VITE_API=true) : les écrans branchés lisent et écrivent dans MySQL
 *   par l'API. La session est un cookie protégé (httpOnly) posé par Laravel :
 *   aucun jeton n'est gardé dans le navigateur. Les envois portent le jeton CSRF.
 */
export const MODE_API = import.meta.env.VITE_API === 'true';
const BASE = String(import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/** Erreur du serveur, avec son message en français et les champs en faute. */
export class ErreurApi extends Error {
  readonly statut: number;
  readonly champs: Record<string, string[]>;
  constructor(message: string, statut: number, champs: Record<string, string[]> = {}) {
    super(message);
    this.statut = statut;
    this.champs = champs;
  }
  /** Premier message utile : celui d'un champ, sinon le message général. */
  get premier(): string {
    return Object.values(this.champs)[0]?.[0] ?? this.message;
  }
}

function cookie(nom: string): string | null {
  const ligne = document.cookie.split('; ').find((c) => c.startsWith(`${nom}=`));
  return ligne ? decodeURIComponent(ligne.slice(nom.length + 1)) : null;
}

/** Pose le cookie CSRF de Laravel (une fois avant le premier envoi). */
export async function preparerCsrf(): Promise<void> {
  if (cookie('XSRF-TOKEN')) return;
  await fetch(`${BASE}/sanctum/csrf-cookie`, { credentials: 'include' });
}

type Methode = 'GET' | 'POST' | 'PUT' | 'DELETE';

/** Messages clairs pour les refus où Laravel répond en anglais. */
const MESSAGES_STATUT: Record<number, string> = {
  401: 'Votre session a pris fin. Reconnectez-vous.',
  419: 'La page est restée ouverte trop longtemps. Rechargez-la puis réessayez.',
};

/** Au-delà, l'écran s'arrête et le dit (décision 101). Rien n'est renvoyé tout seul : un paiement ne part jamais deux fois. */
const DELAI_MAX_MS = 20_000;

async function envoyer(chemin: string, methode: Methode, corps?: unknown, delaiMs = DELAI_MAX_MS): Promise<Response> {
  const arret = new AbortController();
  const minuteur = setTimeout(() => arret.abort(), delaiMs);
  try {
    return await fetch(`${BASE}/api/v1${chemin}`, {
      method: methode,
      credentials: 'include',
      signal: arret.signal,
      headers: {
        Accept: 'application/json',
        // Lot 10 : le serveur répond dans la langue de l'écran.
        'X-Langue': langue(),
        // FormData (fichier joint) : le navigateur pose lui-même l'en-tête multipart.
        ...(corps === undefined || corps instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(methode === 'GET' ? {} : { 'X-XSRF-TOKEN': cookie('XSRF-TOKEN') ?? '' }),
      },
      body: corps === undefined ? undefined : corps instanceof FormData ? corps : JSON.stringify(corps),
    });
  } catch {
    throw new ErreurApi(
      t(arret.signal.aborted ? 'Le serveur met trop de temps à répondre. Réessayez dans un instant.' : 'Le serveur ne répond pas. Vérifiez votre connexion internet.'),
      0,
    );
  } finally {
    clearTimeout(minuteur);
  }
}

/**
 * Action grave (lot 9d, décision 104) : le serveur répond 423 tant que le mot de passe
 * n'a pas été retapé depuis 10 minutes. La fenêtre « Confirmez votre mot de passe »
 * (branchée par l'application) le demande ; si c'est bon, l'action repart une seule fois.
 */
let demanderConfirmation: (() => Promise<boolean>) | null = null;
export const brancherConfirmation = (f: (() => Promise<boolean>) | null) => {
  demanderConfirmation = f;
};

export async function api<T>(chemin: string, methode: Methode = 'GET', corps?: unknown, delaiMs?: number): Promise<T> {
  if (methode !== 'GET') await preparerCsrf();
  let reponse = await envoyer(chemin, methode, corps, delaiMs);
  // 419 : le jeton CSRF a expiré. On en reprend un neuf et on renvoie une seule fois.
  if (reponse.status === 419) {
    await fetch(`${BASE}/sanctum/csrf-cookie`, { credentials: 'include' });
    reponse = await envoyer(chemin, methode, corps, delaiMs);
  }
  if (reponse.status === 423 && demanderConfirmation) {
    if (!(await demanderConfirmation())) throw new ErreurApi('Action annulée : votre mot de passe n’a pas été confirmé.', 423);
    reponse = await envoyer(chemin, methode, corps, delaiMs);
  }
  const json: unknown = reponse.status === 204 ? null : await reponse.json().catch(() => null);
  if (!reponse.ok) {
    const j = (json ?? {}) as { message?: string; errors?: Record<string, string[]> };
    const message = MESSAGES_STATUT[reponse.status] ?? j.message ?? 'Une erreur est survenue. Réessayez plus tard.';
    throw new ErreurApi(message, reponse.status, j.errors ?? {});
  }
  return json as T;
}

/** Adresse dans l'espace de l'école de la personne connectée : /etoiles/frais… */
let ecoleCourante = '';
export const fixerEcole = (lien: string) => {
  ecoleCourante = lien;
};
export const ecole = (chemin: string) => `/${ecoleCourante}${chemin}`;

/** Lit un fichier protégé (reçu, rendu de bulletin) avec la session. */
export async function lireFichier(chemin: string, quoi = 'Le fichier'): Promise<Blob> {
  const lire = () => fetch(`${BASE}/api/v1${chemin}`, { credentials: 'include', headers: { Accept: 'application/pdf, image/*', 'X-Langue': langue() } });
  let reponse = await lire();
  // Archive d'une école : le mot de passe est redemandé (423), comme pour api().
  if (reponse.status === 423 && demanderConfirmation) {
    if (!(await demanderConfirmation())) throw new ErreurApi('Action annulée : votre mot de passe n’a pas été confirmé.', 423);
    reponse = await lire();
  }
  if (!reponse.ok) throw new ErreurApi(reponse.status === 404 ? `${quoi} est introuvable.` : `${quoi} n’a pas pu être téléchargé.`, reponse.status);
  return reponse.blob();
}

/** Télécharge un fichier protégé (reçu PDF, facture) avec la session, puis l'ouvre. */
export async function telechargerFichier(chemin: string, nom: string, quoi = 'Le reçu'): Promise<void> {
  const url = URL.createObjectURL(await lireFichier(chemin, quoi));
  const lien = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Clé unique d'un envoi : un double clic sur « Encaisser » ne compte qu'une fois. */
export const nouvelleCle = () =>
  typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
