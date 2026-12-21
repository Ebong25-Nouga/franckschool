/**
 * Mon compte du Super Administrateur (cahier Super Admin, section 2 ; maquette validée le 03/12).
 * En production : tables sessions, historique_connexions, anciens_mots_de_passe et colonnes de double vérification
 * sur utilisateurs, toutes écrites par Laravel. Le secret de l'application et les codes de secours restent chiffrés
 * côté serveur ; la page ne voit jamais un mot de passe.
 * Démonstration : stockage navigateur (clé « fs.compte »).
 */
import { maintenant } from './horloge';
import { noterJournal } from './journal';
import { lireParametres } from './parametres';

export type TypeAppareil = 'ordinateur' | 'telephone';
export interface SessionOuverte {
  id: string;
  appareil: string; // « Chrome · Windows »
  type: TypeAppareil;
  lieu: string;
  ip: string; // déjà masquée
  debut: string;
  derniere: string;
  actuelle?: boolean;
}
export type ResultatConnexion = 'reussie' | 'echouee' | 'bloquee' | 'inhabituelle';
export interface Connexion {
  id: string;
  quand: string;
  appareil: string;
  lieu: string;
  ip: string;
  resultat: ResultatConnexion;
  raison: string;
}
export interface Compte {
  profil: { nom: string; telephone: string; email: string; photo?: string; depuis: string };
  mdpChangeLe: string;
  double: { application: string; activeeLe: string; smsSecours: string; codesRestants: number; codesCreesLe: string };
  sessions: SessionOuverte[];
  connexions: Connexion[];
}

export const RESULTATS: Record<ResultatConnexion, string> = { reussie: 'Réussie', echouee: 'Échouée', bloquee: 'Bloquée', inhabituelle: 'Inhabituelle' };
export const CODES_TOTAL = 10;
export const MDP_HISTORIQUE = 5;
export const JOURS_HISTORIQUE = 90;

const CLE = 'fs.compte';
const VERSION = 1;

const il = (jours: number, h: number, m: number) => {
  const d = maintenant();
  d.setDate(d.getDate() - jours);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const ilYaMin = (min: number) => new Date(maintenant().getTime() - min * 60000).toISOString();

function defaut(): Compte {
  const c = (j: number, h: number, m: number, appareil: string, lieu: string, ip: string, resultat: ResultatConnexion, raison: string): Connexion => ({
    id: '', quand: il(j, h, m), appareil, lieu, ip, resultat, raison,
  });
  const connexions = [
    c(0, 7, 58, 'Chrome · Windows', 'Yaoundé', '41.202.219.xx', 'reussie', 'Code de l’application'),
    c(1, 18, 40, 'Firefox · Ubuntu', 'Douala', '102.244.1.xx', 'reussie', 'Code de l’application'),
    c(1, 9, 3, 'Application · Samsung A54', 'Yaoundé', '165.210.33.xx', 'reussie', 'Appareil déjà connu'),
    // La même tentative que la notification NOT-2026-0421 (il y a 6 jours, 22:14)
    c(6, 22, 14, 'Chrome · Linux', 'Francfort (Allemagne)', '185.220.101.xx', 'bloquee', 'Nouvel appareil hors du Cameroun, code non fourni'),
    c(6, 22, 13, 'Chrome · Linux', 'Francfort (Allemagne)', '185.220.101.xx', 'inhabituelle', 'Mot de passe correct, code demandé'),
    c(7, 8, 2, 'Chrome · Windows', 'Yaoundé', '41.202.219.xx', 'reussie', 'Code de l’application'),
    c(8, 7, 51, 'Chrome · Windows', 'Yaoundé', '41.202.219.xx', 'echouee', 'Mauvais mot de passe'),
    c(8, 7, 52, 'Chrome · Windows', 'Yaoundé', '41.202.219.xx', 'reussie', 'Code de l’application'),
    c(12, 19, 26, 'Firefox · Ubuntu', 'Douala', '102.244.1.xx', 'reussie', 'Code de l’application'),
    c(15, 7, 49, 'Chrome · Windows', 'Yaoundé', '41.202.219.xx', 'reussie', 'Code de l’application'),
    c(21, 14, 10, 'Safari · iPhone', 'Kribi', '154.72.168.xx', 'echouee', 'Code de vérification faux'),
    c(21, 14, 11, 'Safari · iPhone', 'Kribi', '154.72.168.xx', 'reussie', 'Code SMS de secours'),
    c(34, 8, 5, 'Chrome · Windows', 'Yaoundé', '41.202.219.xx', 'reussie', 'Code de l’application'),
  ].map((x, i) => ({ ...x, id: `CNX-${String(900 - i).padStart(4, '0')}` }));
  return {
    profil: { nom: 'Franck Ebong', telephone: '+237 6 99 41 21 84', email: 'super@franckschool.cm', depuis: il(9, 10, 0) },
    mdpChangeLe: il(87, 9, 30),
    double: { application: 'Google Authenticator', activeeLe: il(9, 10, 5), smsSecours: '+237 6 99 41 21 84', codesRestants: 3, codesCreesLe: il(9, 10, 6) },
    sessions: [
      { id: 'SES-1', appareil: 'Chrome · Windows', type: 'ordinateur', lieu: 'Yaoundé', ip: '41.202.219.xx', debut: il(0, 7, 58), derniere: ilYaMin(0), actuelle: true },
      { id: 'SES-2', appareil: 'Application · Samsung A54', type: 'telephone', lieu: 'Yaoundé', ip: '165.210.33.xx', debut: il(1, 9, 3), derniere: ilYaMin(124) },
      { id: 'SES-3', appareil: 'Firefox · Ubuntu', type: 'ordinateur', lieu: 'Douala', ip: '102.244.1.xx', debut: il(1, 18, 40), derniere: il(1, 18, 40) },
    ],
    connexions,
  };
}

export function lireCompte(): Compte {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.compte;
  } catch {
    /* stockage indisponible */
  }
  return defaut();
}
function ecrire(c: Compte) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, compte: c }));
  } catch {
    /* rien : la photo peut dépasser la place disponible */
    return false;
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('fs:compte'));
  return true;
}
const noter = (action: string, detail: string, sensible = true) => noterJournal({ ecole: 'Plateforme', categorie: 'securite', action, detail, sensible });

/* ------------------------------ Lecture ------------------------------ */
export function joursDepuis(iso: string) {
  return Math.floor((maintenant().getTime() - new Date(iso).getTime()) / 86400000);
}
export function renouvelerAvant(c: Compte) {
  const d = new Date(c.mdpChangeLe);
  d.setDate(d.getDate() + lireParametres().securite.renouvellement);
  return d;
}
export function masquerEmail(e: string) {
  const [u, dom] = e.split('@');
  return `${u.slice(0, 1)}${'•'.repeat(Math.max(3, Math.min(6, u.length - 1)))}@${dom}`;
}
export function masquerTel(tv: string) {
  const ch = tv.replace(/\D/g, '');
  return `+${ch.slice(0, 3)} ${ch.slice(3, 4)} •• •• ${ch.slice(-4, -2)} ${ch.slice(-2)}`;
}
export const connexionsRecentes = (c: Compte) => {
  const limite = maintenant().getTime() - JOURS_HISTORIQUE * 86400000;
  return [...c.connexions].filter((x) => new Date(x.quand).getTime() >= limite).sort((a, b) => b.quand.localeCompare(a.quand));
};
export const estEchec = (x: Connexion) => x.resultat !== 'reussie';

/** Solidité d'un mot de passe : 0 à 4, avec les règles non respectées. */
export function solidite(mdp: string) {
  const min = lireParametres().securite.longueurMdp;
  const regles = [
    { ok: mdp.length >= min, texte: `${min} caractères minimum` },
    { ok: /[a-z]/.test(mdp) && /[A-Z]/.test(mdp), texte: 'majuscules et minuscules' },
    { ok: /\d/.test(mdp), texte: 'un chiffre' },
    { ok: /[^A-Za-z0-9]/.test(mdp), texte: 'un symbole' },
  ];
  const score = mdp ? regles.filter((r) => r.ok).length : 0;
  return { score, regles, min, libelle: ['Trop court', 'Faible', 'Moyen', 'Bon', 'Très bon'][score] };
}

/* ------------------------------ Actions ------------------------------ */
export function enregistrerProfil(nom: string, telephone: string) {
  const c = lireCompte();
  const avant = c.profil;
  c.profil = { ...c.profil, nom, telephone };
  ecrire(c);
  const champs = [avant.nom !== nom && 'nom', avant.telephone !== telephone && 'téléphone'].filter(Boolean).join(' et ');
  noter('Profil modifié', `Mon compte · ${champs}`, false);
}
/** Renvoie false si l'image ne tient pas dans le stockage du navigateur. */
export function changerPhoto(photo: string | undefined) {
  const c = lireCompte();
  c.profil = { ...c.profil, photo };
  const ok = ecrire(c);
  if (ok) noter(photo ? 'Photo de profil changée' : 'Photo de profil retirée', 'Mon compte', false);
  return ok;
}
/** En production : un lien est envoyé à la nouvelle adresse ; l'e-mail ne change qu'après le clic. */
export function demanderChangementEmail(nouveau: string) {
  noter('Changement d’e-mail demandé', `Lien de confirmation envoyé à ${masquerEmail(nouveau)}`);
}
export function changerMotDePasse(deconnecterAutres: boolean) {
  const c = lireCompte();
  c.mdpChangeLe = maintenant().toISOString();
  const n = deconnecterAutres ? c.sessions.filter((s) => !s.actuelle).length : 0;
  if (deconnecterAutres) c.sessions = c.sessions.filter((s) => s.actuelle);
  ecrire(c);
  noter('Mot de passe changé', `Mon compte${n ? ` · ${n} autre${n > 1 ? 's' : ''} appareil${n > 1 ? 's' : ''} déconnecté${n > 1 ? 's' : ''}` : ''}`);
  return n;
}
export function deconnecterSession(id: string) {
  const c = lireCompte();
  const s = c.sessions.find((x) => x.id === id);
  if (!s || s.actuelle) return;
  c.sessions = c.sessions.filter((x) => x.id !== id);
  ecrire(c);
  noter('Appareil déconnecté', `${s.appareil} · ${s.lieu}`);
}
export function deconnecterAutres() {
  const c = lireCompte();
  const n = c.sessions.filter((s) => !s.actuelle).length;
  c.sessions = c.sessions.filter((s) => s.actuelle);
  ecrire(c);
  noter('Autres appareils déconnectés', `${n} session${n > 1 ? 's' : ''} fermée${n > 1 ? 's' : ''}`);
  return n;
}
/** Génère 10 nouveaux codes ; les anciens ne marchent plus. Ils ne sont montrés qu'une fois. */
export function nouveauxCodes(): string[] {
  const c = lireCompte();
  const alea = () => {
    const tv = new Uint32Array(1);
    crypto.getRandomValues(tv);
    return String(tv[0] % 100000000).padStart(8, '0');
  };
  const codes = Array.from({ length: CODES_TOTAL }, () => alea()).map((x) => `${x.slice(0, 4)}-${x.slice(4)}`);
  c.double = { ...c.double, codesRestants: CODES_TOTAL, codesCreesLe: maintenant().toISOString() };
  ecrire(c);
  noter('Codes de secours renouvelés', `${CODES_TOTAL} nouveaux codes · les anciens ne marchent plus`);
  return codes;
}
export function changerApplication(nom: string) {
  const c = lireCompte();
  c.double = { ...c.double, application: nom, activeeLe: maintenant().toISOString() };
  ecrire(c);
  noter('Application de vérification changée', nom);
}
export function changerSmsSecours(tel: string) {
  const c = lireCompte();
  c.double = { ...c.double, smsSecours: tel };
  ecrire(c);
  noter('Numéro SMS de secours changé', masquerTel(tel));
}
