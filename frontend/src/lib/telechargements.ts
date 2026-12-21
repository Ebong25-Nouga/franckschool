/**
 * Téléchargement d'une sauvegarde par lien temporaire (maquette validée le 03/12 ; audit BD v1.8, § 4.15 ; décision 057).
 * En production : table `telechargements_sauvegardes`. Le serveur récupère la copie sur Backblaze B2, la déchiffre,
 * extrait au besoin une seule école, puis la rechiffre dans un ZIP (AES-256) avec le mot de passe choisi par le Super Admin.
 * Ce mot de passe n'est jamais enregistré. Le lien est signé, à usage unique, valable 15 minutes et lié à l'adresse IP
 * de la demande ; seul son jeton haché est gardé. Le fichier temporaire est effacé après usage, expiration ou annulation.
 * Démonstration : stockage navigateur (clé « fs.telechargements »).
 */
import { maintenant } from './horloge';
import { noterJournal } from './journal';
import { MOI, ajouterNotification } from './notifications';
import { ECOLES, lireSauvegardes, type Sauvegarde } from './sauvegardes';

export type PorteeTelechargement = 'tout' | 'ecole';
export type StatutTelechargement = 'preparation' | 'pret' | 'utilise' | 'expire' | 'annule';
export interface Telechargement {
  id: string;
  sauvegardeId: string;
  portee: PorteeTelechargement;
  ecole?: string;
  motif: string;
  par: string;
  demandeLe: string;
  adresseIp: string;
  tailleMo: number;
  etape: number;
  statut: StatutTelechargement;
  pretLe?: string;
  expireLe?: string;
  empreinte?: string;
  utiliseLe?: string;
  annuleLe?: string;
}

export const MINUTES_LIEN = 15;
export const MDP_FICHIER_MIN = 12;
/** Adresse de l'appareil de démonstration (en production : celle de la requête). */
export const MON_IP = '41.202.219.37';
export const ETAPES_ECOLE = ['Copie récupérée et vérifiée (empreinte)', 'Données déchiffrées sur le serveur', 'Extraction des données de l’école', 'Chiffrement avec votre mot de passe', 'Création du lien'];
export const STATUTS: Record<StatutTelechargement, string> = { preparation: 'En préparation', pret: 'Lien actif', utilise: 'Téléchargé', expire: 'Expiré, pas utilisé', annule: 'Annulé' };

const CLE = 'fs.telechargements';
const VERSION = 1;
const ETAPE_DEMO_MS = 1400;

const hache = (n: number) => {
  let x = (n * 2246822519) >>> 0;
  let tv = '';
  for (let i = 0; i < 8; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    tv += ((x >>> 16) % 16).toString(16);
  }
  return `${tv.slice(0, 4)}…${tv.slice(4)}`;
};

function exemples(): Telechargement[] {
  const l = lireSauvegardes().liste;
  const du = (jours: number, h: number, m: number) => {
    const d = maintenant();
    d.setDate(d.getDate() - jours);
    d.setHours(h, m, 0, 0);
    return d;
  };
  const sauvegardeDu = (d: Date) => l.find((s) => s.statut === 'reussie' && !s.securite && new Date(s.debut).toDateString() === d.toDateString());
  const res: Telechargement[] = [];
  const d1 = du(7, 9, 40);
  const s1 = sauvegardeDu(d1);
  if (s1) res.push({ id: 'TEL-0001', sauvegardeId: s1.id, portee: 'tout', motif: 'Test de la copie hors ligne', par: MOI, demandeLe: d1.toISOString(), adresseIp: MON_IP, tailleMo: s1.tailleMo ?? 0, etape: 5, statut: 'expire', pretLe: d1.toISOString(), expireLe: new Date(d1.getTime() + MINUTES_LIEN * 60000).toISOString(), empreinte: hache(1) });
  const d2 = du(5, 15, 8);
  const s2 = sauvegardeDu(d2);
  if (s2) {
    const pret = new Date(d2.getTime() + 190000);
    res.push({ id: 'TEL-0002', sauvegardeId: s2.id, portee: 'ecole', ecole: 'Institut Saint-Joseph', motif: 'Copie demandée par l’école qui part', par: MOI, demandeLe: d2.toISOString(), adresseIp: MON_IP, tailleMo: tailleEcole(s2, 'Institut Saint-Joseph'), etape: 5, statut: 'utilise', pretLe: pret.toISOString(), expireLe: new Date(pret.getTime() + MINUTES_LIEN * 60000).toISOString(), empreinte: hache(2), utiliseLe: new Date(pret.getTime() + 64000).toISOString() });
  }
  return res;
}

function lire(): Telechargement[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION && Array.isArray(v.liste)) return v.liste;
  } catch {
    /* rien */
  }
  return exemples();
}
function ecrire(liste: Telechargement[]) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, liste }));
  } catch {
    /* rien */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('fs:telechargements'));
}

/** Liste à jour : un lien dont le délai est passé devient « expiré ». */
export function lireTelechargements(): Telechargement[] {
  const now = maintenant().getTime();
  return lire().map((tv) => (tv.statut === 'pret' && tv.expireLe && new Date(tv.expireLe).getTime() <= now ? { ...tv, statut: 'expire' as const } : tv));
}
export const telechargementsDe = (sauvegardeId: string) => lireTelechargements().filter((tv) => tv.sauvegardeId === sauvegardeId).sort((a, b) => b.demandeLe.localeCompare(a.demandeLe));
export const lienEnCours = (sauvegardeId: string) => telechargementsDe(sauvegardeId).find((tv) => tv.statut === 'preparation' || tv.statut === 'pret');
export const lireTelechargement = (id: string) => lireTelechargements().find((tv) => tv.id === id);
export const secondesRestantes = (tv: Telechargement) => (tv.expireLe ? Math.max(0, Math.ceil((new Date(tv.expireLe).getTime() - maintenant().getTime()) / 1000)) : 0);
export const masquerIp = (ip: string) => ip.split('.').slice(0, 3).join('.') + '.xx';
export const nomFichier = (tv: Pick<Telechargement, 'sauvegardeId' | 'portee' | 'ecole'>) =>
  `franckschool-${tv.sauvegardeId}${tv.portee === 'ecole' && tv.ecole ? `-${tv.ecole.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()}` : ''}.zip`;

/** Taille de la copie d'une école : sa part de la sauvegarde, selon son nombre d'élèves. */
export function tailleEcole(s: Sauvegarde, ecole: string) {
  const total = ECOLES.reduce((tv, e) => tv + e.eleves, 0);
  const e = ECOLES.find((x) => x.nom === ecole);
  return Math.max(4, Math.round(((s.tailleMo ?? 0) * (e?.eleves ?? 500)) / total));
}
export const elevesDe = (ecole: string) => ECOLES.find((e) => e.nom === ecole)?.eleves ?? 0;

export interface Demande { sauvegardeId: string; portee: PorteeTelechargement; ecole?: string; motif: string; mdpFichier: string; mdpFichierBis: string; mdp: string; code: string }
export type Erreurs = Partial<Record<'ecole' | 'motif' | 'mdpFichier' | 'mdpFichierBis' | 'mdp' | 'code' | 'general', string>>;

export function verifier(d: Demande): Erreurs {
  const e: Erreurs = {};
  if (d.portee === 'ecole' && !d.ecole) e.ecole = 'Choisissez l’école.';
  if (d.motif.trim().length < 5) e.motif = 'Motif obligatoire (5 caractères minimum).';
  if (d.mdpFichier.length < MDP_FICHIER_MIN) e.mdpFichier = `${MDP_FICHIER_MIN} caractères minimum.`;
  else if (!/[A-Za-z]/.test(d.mdpFichier) || !/\d/.test(d.mdpFichier)) e.mdpFichier = 'Mélangez des lettres et des chiffres.';
  if (!e.mdpFichier && d.mdpFichierBis !== d.mdpFichier) e.mdpFichierBis = 'Les deux mots de passe ne sont pas identiques.';
  if (d.mdp.length < 6) e.mdp = 'Mot de passe obligatoire.';
  if (!/^\d{6}$/.test(d.code)) e.code = 'Le code a 6 chiffres.';
  return e;
}

/** Crée la demande. Toute la plateforme : lien prêt tout de suite. Une école : préparation de quelques minutes. */
export function demander(d: Demande): Telechargement | Erreurs {
  const err = verifier(d);
  if (Object.keys(err).length) return err;
  const s = lireSauvegardes().liste.find((x) => x.id === d.sauvegardeId);
  if (!s || s.statut !== 'reussie' || s.effaceeLe) return { general: 'Cette sauvegarde n’est plus disponible.' };
  const liste = lireTelechargements();
  if (liste.some((tv) => tv.sauvegardeId === s.id && (tv.statut === 'preparation' || tv.statut === 'pret'))) return { general: 'Un lien est déjà actif pour cette sauvegarde : utilisez-le ou annulez-le d’abord.' };
  const max = Math.max(0, ...liste.map((tv) => Number(tv.id.slice(4)) || 0));
  const now = maintenant();
  const ecole = d.portee === 'ecole' ? d.ecole : undefined;
  const base: Telechargement = {
    id: `TEL-${String(max + 1).padStart(4, '0')}`, sauvegardeId: s.id, portee: d.portee, ecole, motif: d.motif.trim(), par: MOI,
    demandeLe: now.toISOString(), adresseIp: MON_IP, tailleMo: ecole ? tailleEcole(s, ecole) : s.tailleMo ?? 0, etape: 0, statut: 'preparation',
  };
  const tv: Telechargement = d.portee === 'tout' ? pret(base, now) : base;
  ecrire([...liste, tv]);
  noterJournal({
    ecole: ecole ?? 'Toute la plateforme', categorie: 'parametre', sensible: true, action: 'Téléchargement de sauvegarde demandé',
    detail: `${tv.id} · ${s.id} · ${ecole ?? 'Toute la plateforme'} · ${tv.motif}`,
    infos: [['Sauvegarde', s.id], ['Contenu', ecole ? `Une école : ${ecole}` : 'Toute la plateforme'], ['Motif', tv.motif], ['Adresse', masquerIp(MON_IP)], ['Validité du lien', `${MINUTES_LIEN} minutes, un seul usage`]],
  });
  if (d.portee === 'ecole') setTimeout(() => avancer(tv.id), ETAPE_DEMO_MS);
  return tv;
}

function pret(tv: Telechargement, quand: Date): Telechargement {
  return { ...tv, etape: ETAPES_ECOLE.length, statut: 'pret', pretLe: quand.toISOString(), expireLe: new Date(quand.getTime() + MINUTES_LIEN * 60000).toISOString(), empreinte: hache(Number(tv.id.slice(4)) + 7) };
}

function avancer(id: string) {
  const liste = lireTelechargements();
  const tv = liste.find((x) => x.id === id);
  if (!tv || tv.statut !== 'preparation') return;
  const fini = tv.etape + 1 >= ETAPES_ECOLE.length;
  const maj = fini ? pret(tv, maintenant()) : { ...tv, etape: tv.etape + 1 };
  ecrire(liste.map((x) => (x.id === id ? maj : x)));
  if (!fini) {
    setTimeout(() => avancer(id), ETAPE_DEMO_MS);
    return;
  }
  ajouterNotification({
    type: 'sauvegarde.telechargement_pret', categorie: 'technique', priorite: 'normale',
    titre: `Copie prête : ${maj.ecole}`,
    message: `La copie de ${maj.ecole} (depuis ${maj.sauvegardeId}, ${maj.tailleMo} Mo) est prête. Le lien est valable ${MINUTES_LIEN} minutes, une seule fois, depuis l’appareil qui l’a demandé.`,
    ecole: maj.ecole ?? 'Toute la plateforme', sujet: { type: 'sauvegarde', id: maj.sauvegardeId, libelle: maj.id, detail: 'Lien prêt' },
    action: { label: 'Télécharger', lien: `/plateforme/sauvegardes?fiche=${maj.sauvegardeId}&lien=${maj.id}` },
    origine: 'Créée par la préparation du téléchargement',
  });
}

/** Le lien est utilisé : il ne marchera plus. Renvoie un message si ce n'est plus possible. */
export function utiliser(id: string, ip = MON_IP): string | Telechargement {
  const liste = lireTelechargements();
  const tv = liste.find((x) => x.id === id);
  if (!tv || tv.statut !== 'pret') return tv?.statut === 'expire' ? 'Le lien a expiré. Faites une nouvelle demande.' : 'Ce lien n’est plus valable.';
  if (ip !== tv.adresseIp) return 'Ce lien ne marche que depuis l’appareil qui l’a demandé.';
  const maj: Telechargement = { ...tv, statut: 'utilise', utiliseLe: maintenant().toISOString() };
  ecrire(liste.map((x) => (x.id === id ? maj : x)));
  noterJournal({ ecole: tv.ecole ?? 'Toute la plateforme', categorie: 'parametre', sensible: true, action: 'Sauvegarde téléchargée', detail: `${tv.id} · ${tv.sauvegardeId} · ${tv.ecole ?? 'Toute la plateforme'} · ${tv.tailleMo} Mo` });
  return maj;
}

export function annuler(id: string) {
  const liste = lireTelechargements();
  const tv = liste.find((x) => x.id === id);
  if (!tv || (tv.statut !== 'pret' && tv.statut !== 'preparation')) return;
  ecrire(liste.map((x) => (x.id === id ? { ...x, statut: 'annule' as const, annuleLe: maintenant().toISOString() } : x)));
  noterJournal({ ecole: tv.ecole ?? 'Toute la plateforme', categorie: 'parametre', sensible: false, action: 'Lien de téléchargement annulé', detail: `${tv.id} · ${tv.sauvegardeId} · fichier temporaire effacé` });
}

/**
 * Démonstration : le vrai fichier (ZIP chiffré de plusieurs centaines de Mo) est servi par le serveur.
 * Ici, on remet un petit fichier texte qui décrit ce que contiendrait l'archive.
 */
export function fichierDemo(tv: Telechargement): { nom: string; contenu: string } {
  return {
    nom: nomFichier(tv).replace(/\.zip$/, '-demonstration.txt'),
    contenu: [
      'FRANCK SCHOOL : fichier de démonstration',
      '',
      `En production, ce lien télécharge ${nomFichier(tv)} (${tv.tailleMo} Mo),`,
      'une archive ZIP chiffrée (AES-256) qui ne s’ouvre qu’avec le mot de passe choisi lors de la demande.',
      '',
      `Sauvegarde : ${tv.sauvegardeId}`,
      `Contenu : ${tv.ecole ? `données de ${tv.ecole}` : 'toute la plateforme'}`,
      `Demandé par : ${tv.par}, motif : ${tv.motif}`,
      `Empreinte SHA-256 : ${tv.empreinte ?? ''}`,
      '',
      'Contient des données personnelles d’élèves mineurs : à garder sur un support chiffré.',
    ].join('\r\n'),
  };
}
