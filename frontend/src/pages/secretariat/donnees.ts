import { localeDates } from '../../lib/langue';
/**
 * Données de démonstration de l'espace secrétariat.
 * Elles suivent l'audit BD V1. Elles vivent dans le navigateur (localStorage)
 * tant que l'API Laravel n'est pas branchée : chaque action change vraiment l'écran
 * et laisse une trace dans le journal, mais rien n'est envoyé à un serveur.
 */
import { TOUS_DROITS_SECRETAIRE } from '@/lib/permissions';
import { classes as nomsClasses, eleves as elevesDemo, matieresClasse, professeurs, type Eleve, type Mode } from '@/data/demo';

/* ---------------- Masquage et suppression logique ---------------- */
export type EtatElement = 'actif' | 'masque' | 'supprime';
export interface Trace {
  etat: EtatElement;
  motifRetrait?: string;
  retirePar?: string;
  retireLe?: string;
}

/* ---------------- Types ---------------- */
export type TypeDepart = 'Transfert' | 'Abandon' | 'Exclusion' | 'Autre';
export interface EleveS extends Eleve, Trace {
  situation: 'inscrit' | 'parti';
  depart?: { type: TypeDepart; date: string; motif: string; destination?: string };
  parentIds: number[];
  inscritLe: string;
  inscritPar: string;
  adresse: string;
  /** Matricule de l'année passée, pour un élève réinscrit */
  ancienMatricule?: string;
}
export interface Parent extends Trace {
  id: number;
  nom: string;
  lien: string;
  telephone: string;
  telephone2?: string;
  email?: string;
  profession?: string;
  adresse?: string;
  /** Accès à l'espace parent : remise des identifiants (jamais le code lui-même) */
  acces?: { remisLe: string; par: string; canal: 'WhatsApp' | 'En personne'; connecteLe?: string };
}
export interface Enseignant extends Trace {
  id: number;
  civilite: 'M.' | 'Mme';
  nom: string;
  prenom: string;
  specialite: string;
  telephone: string;
  email: string;
  contrat: 'Permanent' | 'Vacataire';
  classes: string[];
  matieres: string[];
  actif: boolean;
  heures: number;
}
export interface Classe extends Trace {
  id: number;
  nom: string;
  niveau: string;
  capacite: number;
  salle: string;
  pp: string | null;
}
export interface Matiere extends Trace {
  id: number;
  classe: string;
  code: string;
  nom: string;
  coef: number;
  groupe: 1 | 2 | 3;
  prof: string;
}
export type StatutAbsence = 'non_justifiee' | 'en_attente' | 'justifiee';
export interface Absence extends Trace {
  id: number;
  eleveId: number;
  type: 'absence' | 'retard';
  date: string;
  creneau: string;
  matiere: string;
  duree?: string;
  statut: StatutAbsence;
  motif?: string;
  auteur: string;
  /** Absence venue de l'appel d'un enseignant (décision 038) */
  appelId?: number;
}
/** Élève signalé pendant un appel : les présents ne sont pas listés. */
export interface Signale {
  eleveId: number;
  statut: 'absent' | 'retard';
  minutes?: number;
}
/**
 * Appel d'un cours (décision 038) : un appel par cours de l'emploi du temps et par date,
 * fait par l'enseignant du cours. Corrigeable le jour même seulement.
 */
export interface Appel {
  id: number;
  creneauId: number;
  date: string;
  classe: string;
  matiere: string;
  salle: string;
  plage: string;
  prof: string;
  valideLe: string;
  modifieLe?: string;
  effectif: number;
  signales: Signale[];
}
export const jours = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'] as const;
/** Heures des cours de départ (données d'exemple). Ensuite, la secrétaire tape les heures qu'elle veut. */
const plagesDeDepart = ['07:30 – 08:25', '08:25 – 09:20', '10:00 – 10:55', '10:55 – 11:50', '13:00 – 13:55', '13:55 – 14:50'];
export interface Creneau {
  id: number;
  classe: string;
  jour: (typeof jours)[number];
  /** Heures du cours, au format « HH:MM – HH:MM » (par exemple « 07:30 – 08:25 ») */
  plage: string;
  matiere: string;
  prof: string;
  salle: string;
  /** Dernière modification visible des parents (date et ce qui a changé) */
  modifieLe?: string;
  changement?: string;
}
/**
 * Pause de l'école (décision 073) : la même pour toutes les classes de l'établissement.
 * Une ligne par jour ; pendant une pause, aucun cours n'est possible.
 */
export interface Pause {
  id: number;
  jour: (typeof jours)[number];
  debut: string;
  fin: string;
  libelle: string;
}
/** Justification d'une absence envoyée par un parent depuis son espace ; la secrétaire l'accepte ou la refuse. */
export interface Justification {
  id: number;
  absenceId: number;
  eleveId: number;
  parent: string;
  motif: string;
  message?: string;
  fichier?: { nom: string; taille: number };
  envoyeLe: string;
  statut: 'en_attente' | 'acceptee' | 'refusee';
  traiteePar?: string;
  traiteeLe?: string;
  motifRefus?: string;
}
/** Message envoyé aux parents (en production : table notifications, avec SMS si l'école l'a activé). */
export interface AvisParent {
  id: number;
  quand: string;
  type: 'emploi' | 'absence' | 'justification' | 'bilan' | 'notes' | 'frais';
  /** Destinataires : les parents d'un élève, ou de toute une classe */
  eleveId?: number;
  classe?: string;
  titre: string;
  texte: string;
  lien: string;
}
export const MOTIFS_JUSTIFICATION = ['Maladie', 'Rendez-vous médical', 'Raison familiale', 'Transport', 'Autre'] as const;
export type TypeOperation = 'recette' | 'depense' | 'remboursement' | 'annulation';
export interface Operation {
  id: number;
  numero: string;
  date: string;
  type: TypeOperation;
  libelle: string;
  eleveId?: number;
  eleve?: string;
  classe?: string;
  mode: Mode;
  montant: number;
  auteur: string;
  reference?: string;
  categorie?: string;
  beneficiaire?: string;
  justificatif?: string;
  annulee?: { par: string; le: string; motif: string; numero: string };
  origine?: string;
}
export type StatutRemboursement = 'en_attente' | 'approuvee' | 'refusee' | 'executee';
export interface DemandeRemboursement {
  id: number;
  eleveId: number;
  eleve: string;
  classe: string;
  montant: number;
  motif: string;
  paiement: string;
  demandeur: string;
  date: string;
  statut: StatutRemboursement;
  decision?: string;
  executeLe?: string;
}
export interface Cloture {
  id: number;
  date: string;
  heure: string;
  attendu: number;
  compte: number;
  ecart: number;
  observation: string;
  auteur: string;
  /** Prise de connaissance d'un écart par l'administrateur */
  vu?: { par: string; le: string; commentaire: string };
}
export interface Annonce extends Trace {
  id: number;
  titre: string;
  message: string;
  destinataires: string;
  auteur: string;
  date: string;
}
export interface DocumentGenere {
  id: number;
  numero: string;
  type: string;
  cible: string;
  auteur: string;
  date: string;
}
export interface EntreeJournal {
  id: number;
  quand: string;
  utilisateur: string;
  role: string;
  etablissement: string;
  operation: string;
  module: string;
  element: string;
  elementId?: number | string;
  avant?: string;
  apres?: string;
  motif?: string;
}
export interface AncienEleve {
  id: number;
  matricule: string;
  nom: string;
  prenom: string;
  sexe: 'M' | 'F';
  classe: string;
  moyenne: number;
  decision: 'Admis' | 'Redouble' | 'Exclu';
  tuteur: string;
  telephone: string;
}
export interface AnneePassee {
  annee: string;
  effectif: number;
  reussite: number;
  recettes: number;
  eleves: AncienEleve[];
}
/** Saisie des notes d'une matière, dans une classe, pour une séquence (1 à 6). */
export type StatutReleve = 'non_commencee' | 'brouillon' | 'correction' | 'soumise' | 'validee';
export interface EtapeValidation {
  quand: string;
  action: 'Soumission' | 'Envoi partiel' | 'Validation' | 'Correction demandée' | 'Nouvelle soumission';
  par: string;
  commentaire?: string;
}
export interface Releve {
  id: number;
  classe: string;
  matiere: string;
  prof: string;
  sequence: number;
  evaluations: string[];
  statut: StatutReleve;
  notes: number;
  attendu: number;
  relance?: string;
  /** Circuit de validation : soumission, correction demandée, nouvelle soumission, validation */
  historique: EtapeValidation[];
  /** Notes saisies par l'enseignant, clé « n° d'évaluation:id de l'élève » (« 12,5 »). Absent = notes d'exemple. */
  valeurs?: Record<string, string>;
  /** Notes déjà envoyées à la secrétaire (mêmes clés) : bloquées pour l'enseignant (décision 083). */
  envoyees?: string[];
  /** Élèves (id) sans note à la fin de la saisie : ils ont reçu 0 automatiquement (décision 083). */
  zerosAuto?: number[];
}
/** État des bulletins d'une classe pour une période (clé « classe|période »). */
export interface EtatBulletin {
  statut: 'genere' | 'publie';
  le: string;
  par: string;
}

/** Compte d'une secrétaire, géré par l'administrateur (droits du catalogue unique). */
export interface CompteSecretaire {
  id: number;
  nom: string;
  email: string;
  telephone: string;
  actif: boolean;
  droits: string[];
  creeLe: string;
  derniereConnexion?: string;
}
export interface AnneeScolaire {
  id: number;
  annee: string;
  statut: 'active' | 'preparation' | 'archivee';
  sequences: { n: number; debut: string; fin: string }[];
  /** Dates de saisie des notes, trimestre par trimestre (décision 083). */
  saisie?: SaisieTrimestre[];
}
/**
 * Dates de saisie des notes d'un trimestre (décision 083), au choix de l'école :
 * par séquence (S1 du 20/10 au 20/11…) ou une seule période pour le trimestre.
 * Le soir du dernier jour, la saisie se ferme d'elle-même.
 */
export interface SaisieTrimestre {
  trimestre: number;
  par: 'sequence' | 'trimestre';
  debut?: string;
  fin?: string;
  sequences?: { debut: string; fin: string }[];
}
/** Les dates de saisie de la séquence n, ou null si l'école n'en a pas fixé. */
export function datesSaisie(annee: AnneeScolaire | undefined, n: number): { debut: string; fin: string } | null {
  const reglage = annee?.saisie?.find((x) => x.trimestre === Math.ceil(n / 2));
  if (!reglage) return null;
  if (reglage.par === 'trimestre') return reglage.debut && reglage.fin ? { debut: reglage.debut, fin: reglage.fin } : null;
  return reglage.sequences?.[(n - 1) % 2] ?? null;
}
/** Partie fixe du bulletin, réglée par l'administrateur. Les données de l'élève sont remplies par le système. */
export interface ModeleBulletin {
  titre: string;
  entete: { paysFr: string; paysEn: string; deviseFr: string; deviseEn: string; ministereFr: string; ministereEn: string; regionFr: string; regionEn: string; departementFr: string; departementEn: string };
  logoPlace: 'gauche' | 'centre' | 'droite';
  colonnes: { enseignant: boolean; sequences: boolean; total: boolean; rang: boolean; moyClasse: boolean; minMax: boolean; appreciation: boolean };
  groupes: boolean;
  photo: boolean;
  assiduite: boolean;
  distinctions: { libelle: string; min: number }[];
  visaParent: string;
  titrePP: string;
  piedPage: string;
}
export const modeleBulletinDefaut: ModeleBulletin = {
  titre: 'Bulletin de notes',
  entete: {
    paysFr: 'République du Cameroun', paysEn: 'Republic of Cameroon', deviseFr: 'Paix – Travail – Patrie', deviseEn: 'Peace – Work – Fatherland',
    ministereFr: 'Ministère des Enseignements Secondaires', ministereEn: 'Ministry of Secondary Education',
    regionFr: 'Délégation régionale du Centre', regionEn: 'Regional Delegation for the Centre',
    departementFr: 'Délégation départementale du Mfoundi', departementEn: 'Divisional Delegation for Mfoundi',
  },
  logoPlace: 'centre',
  colonnes: { enseignant: true, sequences: true, total: true, rang: true, moyClasse: true, minMax: true, appreciation: true },
  groupes: true,
  photo: true,
  assiduite: true,
  distinctions: [{ libelle: 'Tableau d’honneur', min: 12 }, { libelle: 'Encouragements', min: 14 }, { libelle: 'Félicitations', min: 16 }],
  visaParent: 'Visa du parent',
  titrePP: 'Le professeur principal',
  piedPage: 'Aucun duplicata ne sera délivré',
};

export interface Parametres {
  nom: string;
  sigle: string;
  adresse: string;
  ville: string;
  telephone: string;
  email: string;
  devise: string;
  couleur: string;
  logo?: string;
  signataire: string;
  titreSignataire: string;
  autorisation: string;
  mentions: { min: number; libelle: string }[];
  /** Modèle du bulletin trimestriel (page « Modèle de bulletin ») */
  modeleBulletin: ModeleBulletin;
}

/* ---------------- Frais de scolarité (étape 5a, décision 084) ---------------- */
/** Une tranche : un montant à payer avant une date (AAAA-MM-JJ). C'est un repère : le parent paie ce qu'il a. */
export interface TrancheFrais {
  libelle: string;
  montant: number;
  limite: string;
}
/** Trace d'un changement de prix ou de tranches (qui, quand, avant, après). */
export interface ChangementFrais {
  quand: string;
  par: string;
  totalAvant: number;
  totalApres: number;
  tranchesAvant: number;
  tranchesApres: number;
  motif?: string;
}
/** Prix de l'année d'un niveau (toutes ses classes), fixé par l'administration de l'école seulement. */
export interface FraisNiveau {
  id: number;
  niveau: string;
  total: number;
  tranches: TrancheFrais[];
  historique: ChangementFrais[];
}
export const NIVEAUX_FRAIS = ['6ème', '5ème', '4ème', '3ème', '2nde', '1ère', 'Tle'];
/** « 4ème A » → « 4ème » */
export const niveauDe = (classe: string) => classe.split(' ')[0];
export const sommeTranches = (tv: TrancheFrais[]) => tv.reduce((s, x) => s + x.montant, 0);
export const fraisDeClasse = (frais: FraisNiveau[], classe: string) => frais.find((f) => f.niveau === niveauDe(classe));
/** Range l'argent payé tranche par tranche, la plus ancienne d'abord. */
export function repartir(tranches: TrancheFrais[], paye: number) {
  let reste = Math.max(0, paye);
  return tranches.map((tv) => {
    const part = Math.min(tv.montant, reste);
    reste -= part;
    return { ...tv, paye: part };
  });
}
export interface Connexion {
  id: number;
  quand: string;
  appareil: string;
  lieu: string;
  resultat: 'Réussie' | 'Échouée';
}

export interface Etat {
  version: number;
  eleves: EleveS[];
  parents: Parent[];
  enseignants: Enseignant[];
  classes: Classe[];
  matieres: Matiere[];
  absences: Absence[];
  appels: Appel[];
  creneaux: Creneau[];
  pauses: Pause[];
  justifications: Justification[];
  avisParents: AvisParent[];
  operations: Operation[];
  remboursements: DemandeRemboursement[];
  clotures: Cloture[];
  annonces: Annonce[];
  documents: DocumentGenere[];
  journal: EntreeJournal[];
  releves: Releve[];
  bulletins: Record<string, EtatBulletin>;
  annees: AnneePassee[];
  comptes: CompteSecretaire[];
  anneesScolaires: AnneeScolaire[];
  parametres: Parametres;
  connexions: Connexion[];
  frais: FraisNiveau[];
}

/* ---------------- Heures des cours (libres) ---------------- */
/** « 07:30 » → 450 minutes */
export const enMinutes = (h: string | undefined): number => {
  // Une heure mal écrite (donnée ancienne) ne doit pas faire planter la page
  const [a, b] = (h ?? '').split(':').map(Number);
  return Number.isFinite(a) && Number.isFinite(b) ? a * 60 + b : 0;
};
/** 450 minutes → « 07:30 » */
export const enHeure = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** « 07:30 – 08:25 » → ['07:30', '08:25'] */
export const bornesPlage = (plage: string): [string, string] => {
  const [d, f] = plage.split(' – ');
  return [d ?? '', f ?? d ?? ''];
};
export const plageDe = (debut: string, fin: string): string => `${debut} – ${fin}`;
/** Vrai si les deux moments se chevauchent. Se toucher (08:25 – 08:25) n'est pas un chevauchement. */
export const seCroisent = (d1: string, f1: string, d2: string, f2: string): boolean => enMinutes(d1) < enMinutes(f2) && enMinutes(d2) < enMinutes(f1);
/** Durée en texte : 55 → « 55 min », 120 → « 2 h », 150 → « 2 h 30 » */
export const texteDuree = (minutes: number): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
};
export const dureePlage = (plage: string): number => {
  const [d, f] = bornesPlage(plage);
  return Math.max(0, enMinutes(f) - enMinutes(d));
};

/** Une ligne de la grille : un morceau de la journée entre deux heures où quelque chose commence ou finit. */
export interface LigneHoraire {
  debut: string;
  fin: string;
}
/**
 * Lignes de la grille, tirées des vrais horaires (cours et pauses).
 * Exemple : cours 07:30–08:25 et 07:30–09:20, pause 09:30–10:00 → 07:30–08:25, 08:25–09:20, 09:30–10:00.
 * Un moment où il n'y a rien, aucun jour, ne prend pas de ligne.
 */
export function lignesHoraires(moments: { debut: string; fin: string }[]): LigneHoraire[] {
  const valides = moments.filter((x) => enMinutes(x.fin) > enMinutes(x.debut));
  const heures = [...new Set(valides.flatMap((x) => [enMinutes(x.debut), enMinutes(x.fin)]))].sort((a, b) => a - b);
  return heures
    .slice(0, -1)
    .map((h, i) => ({ debut: enHeure(h), fin: enHeure(heures[i + 1]) }))
    .filter((l) => valides.some((x) => seCroisent(l.debut, l.fin, x.debut, x.fin)));
}
/** Une case d'une colonne (un jour) : un élément sur une ou plusieurs lignes, ou un vide. */
export interface CaseJour<T> {
  ligne: number;
  nb: number;
  element?: T;
}
/**
 * Découpe la colonne d'un jour : chaque élément prend les lignes qu'il couvre,
 * les lignes libres qui se suivent forment une seule case vide.
 */
export function casesDuJour<T>(lignes: LigneHoraire[], elements: { debut: string; fin: string; element: T }[]): CaseJour<T>[] {
  const prises = lignes.map(() => false);
  const cases: CaseJour<T>[] = [];
  [...elements]
    .sort((a, b) => enMinutes(a.debut) - enMinutes(b.debut))
    .forEach((x) => {
      const couvertes = lignes.map((_, i) => i).filter((i) => !prises[i] && seCroisent(lignes[i].debut, lignes[i].fin, x.debut, x.fin));
      if (!couvertes.length) return;
      // Les lignes couvertes se suivent ; on s'arrête au premier trou (données anciennes qui se chevauchent)
      const suite = couvertes.filter((i, k) => i === couvertes[0] + k);
      suite.forEach((i) => (prises[i] = true));
      cases.push({ ligne: suite[0], nb: suite.length, element: x.element });
    });
  lignes.forEach((_, i) => {
    if (prises[i]) return;
    const precedente = cases.find((c) => !c.element && c.ligne + c.nb === i);
    if (precedente) precedente.nb += 1;
    else cases.push({ ligne: i, nb: 1 });
  });
  return cases.sort((a, b) => a.ligne - b.ligne);
}

/* ---------------- Dates ---------------- */
export const VERSION_DONNEES = 16;
const pad = (n: number, l = 2) => String(n).padStart(l, '0');
export const isoJour = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isoMinute = (d: Date) => `${isoJour(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const ilYa = (jours: number, h = 9, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - jours);
  d.setHours(h, m, 0, 0);
  return d;
};

/* ---------------- Construction de l'état de départ ---------------- */
const niveaux: Record<string, string> = { '6ème': 'Premier cycle', '5ème': 'Premier cycle', '4ème': 'Premier cycle', '3ème': 'Premier cycle', '2nde': 'Second cycle', '1ère': 'Second cycle', Tle: 'Second cycle' };
const quartiers = ['Bastos', 'Mvog-Mbi', 'Essos', 'Biyem-Assi', 'Nkolbisson', 'Emana', 'Mimboman'];
const professions = ['Enseignant', 'Commerçante', 'Fonctionnaire', 'Infirmière', 'Chauffeur', 'Comptable', 'Agricultrice', 'Ingénieur'];

function decouperNom(complet: string) {
  const civ = complet.startsWith('Mme') ? 'Mme' : 'M.';
  const reste = complet.replace(/^(M\.|Mme)\s+/, '');
  const morceaux = reste.split(' ');
  const prenom = morceaux.pop() ?? '';
  return { civilite: civ as 'M.' | 'Mme', nom: morceaux.join(' '), prenom };
}

export function etatInitial(): Etat {
  const eleves: EleveS[] = elevesDemo.map((e, i) => ({
    ...e,
    etat: 'actif',
    situation: 'inscrit',
    parentIds: [e.id],
    inscritLe: `2026-09-${pad((i % 20) + 1)}`,
    inscritPar: i % 3 ? 'Nadine Ekotto' : 'Paul Biyong',
    adresse: `${quartiers[i % quartiers.length]}, Yaoundé`,
  }));
  // Les deux enfants de l'espace parent de démonstration (Mme Mbarga Odile) : Marie-Claire (4ème A) et Junior (6ème B)
  Object.assign(eleves[0], { classe: '4ème A', parentIds: [1, 2] });
  Object.assign(eleves[1], { nom: 'MBARGA', prenom: 'Junior', parentIds: [1, 2] });
  const parents: Parent[] = elevesDemo.map((e, i) => ({
    id: e.id,
    nom: e.tuteur,
    lien: e.lien,
    telephone: e.telephone,
    profession: professions[i % professions.length],
    adresse: `${quartiers[i % quartiers.length]}, Yaoundé`,
    email: i % 4 === 0 ? `${e.nom.toLowerCase().replace(/\s/g, '')}.${e.id}@gmail.com` : undefined,
    etat: 'actif',
    // Une partie des parents a déjà reçu son accès ; certains se sont déjà connectés
    acces: i % 3 === 2 ? undefined : { remisLe: isoMinute(ilYa(20 - (i % 15), 10, 15)), par: i % 2 ? 'Nadine Ekotto' : 'Paul Biyong', canal: i % 4 === 0 ? 'En personne' : 'WhatsApp', connecteLe: i % 5 === 1 ? undefined : isoMinute(ilYa(10 - (i % 9), 19, 30)) },
  }));
  Object.assign(parents[1], { nom: 'M. Mbarga Martin', lien: 'Père' });

  const enseignants: Enseignant[] = professeurs.map((p) => {
    const n = decouperNom(p.nom);
    return {
      id: p.id,
      ...n,
      specialite: p.specialite,
      telephone: p.telephone,
      email: `${n.prenom.toLowerCase()}.${n.nom.toLowerCase().replace(/\s/g, '')}@etoiles.cm`,
      contrat: p.contrat as 'Permanent' | 'Vacataire',
      classes: p.classes,
      matieres: [p.specialite],
      actif: true,
      heures: p.heures,
      etat: 'actif',
    };
  });

  const classes: Classe[] = nomsClasses.map((nom, i) => {
    const pp = professeurs.find((p) => p.principal === nom);
    return { id: i + 1, nom, niveau: niveaux[nom.split(' ')[0]] ?? 'Premier cycle', capacite: nom.startsWith('Tle') || nom.startsWith('1ère') ? 45 : 55, salle: `Salle ${[1, 2, 3, 5, 12, 7, 9, 4][i]}`, pp: pp?.nom ?? null, etat: 'actif' };
  });

  let idMat = 1;
  const matieres: Matiere[] = nomsClasses.flatMap((classe) =>
    matieresClasse.map((m) => ({ id: idMat++, classe, code: m.code, nom: m.nom, coef: classe.startsWith('6') || classe.startsWith('5') ? Math.max(1, m.coef - 1) : m.coef, groupe: m.groupe as 1 | 2 | 3, prof: m.prof, etat: 'actif' as const })),
  );

  const absences: Absence[] = [
    { id: 1, eleveId: 5, type: 'absence', date: isoJour(ilYa(0)), creneau: '07:30 – 12:00', matiere: 'Mathématiques, Anglais', statut: 'non_justifiee', auteur: 'Nadine Ekotto', etat: 'actif' },
    { id: 2, eleveId: 10, type: 'retard', date: isoJour(ilYa(0)), creneau: '07:52', matiere: 'Français', duree: '22 min', statut: 'non_justifiee', auteur: 'Nadine Ekotto', etat: 'actif' },
    { id: 3, eleveId: 8, type: 'absence', date: isoJour(ilYa(1)), creneau: 'Journée', matiere: '—', statut: 'justifiee', motif: 'Certificat médical', auteur: 'Paul Biyong', etat: 'actif' },
    { id: 4, eleveId: 15, type: 'absence', date: isoJour(ilYa(1)), creneau: '13:00 – 13:55', matiere: 'SVT', statut: 'en_attente', motif: 'Mot du parent à vérifier', auteur: 'Nadine Ekotto', etat: 'actif' },
    { id: 5, eleveId: 22, type: 'retard', date: isoJour(ilYa(3)), creneau: '07:45', matiere: 'Philosophie', duree: '15 min', statut: 'justifiee', motif: 'Embouteillage signalé', auteur: 'Nadine Ekotto', etat: 'actif' },
    { id: 6, eleveId: 3, type: 'absence', date: isoJour(ilYa(4)), creneau: '07:30 – 08:25', matiere: 'SVT', statut: 'non_justifiee', auteur: 'Paul Biyong', etat: 'actif' },
    { id: 7, eleveId: 31, type: 'absence', date: isoJour(ilYa(6)), creneau: 'Journée', matiere: '—', statut: 'non_justifiee', auteur: 'Nadine Ekotto', etat: 'actif' },
  ];

  // Emplois du temps de départ : deux classes remplies, les autres à créer
  const creneaux: Creneau[] = [];
  let idCr = 1;
  const remplir = (classe: string, decalage: number) => {
    const ms = matieres.filter((m) => m.classe === classe);
    const salle = classes.find((c) => c.nom === classe)!.salle;
    jours.forEach((jour, j) =>
      plagesDeDepart.forEach((plage, p) => {
        const m = ms[(j * plagesDeDepart.length + p + decalage) % ms.length];
        creneaux.push({ id: idCr++, classe, jour, plage, matiere: m.nom, prof: m.prof, salle });
      }),
    );
  };
  remplir('Tle C', 0);
  remplir('3ème A', 3);
  remplir('4ème A', 5);
  // 4ème A : pas de cours le mercredi après-midi ; un cours déplacé la veille (signalé aux parents)
  ['13:00 – 13:55', '13:55 – 14:50'].forEach((plage) => creneaux.splice(creneaux.findIndex((c) => c.classe === '4ème A' && c.jour === 'Mercredi' && c.plage === plage), 1));
  const deplace = creneaux.find((c) => c.classe === '4ème A' && c.jour === 'Jeudi' && c.plage === '13:00 – 13:55')!;
  Object.assign(deplace, { modifieLe: isoMinute(ilYa(1, 16, 40)), changement: 'Avant : vendredi 13:00 – 13:55' });
  // 4ème A : le jeudi matin, un cours long de 07:30 à 09:20 (les heures sont libres)
  const long = creneaux.find((c) => c.classe === '4ème A' && c.jour === 'Jeudi' && c.plage === '07:30 – 08:25')!;
  creneaux.splice(creneaux.findIndex((c) => c.classe === '4ème A' && c.jour === 'Jeudi' && c.plage === '08:25 – 09:20'), 1);
  long.plage = '07:30 – 09:20';
  // Mathématiques : plus d'heures, donc plusieurs cours le même jour pour M. ESSOMBA
  const maths = (classe: string, jour: Creneau['jour'], plage: string) => {
    const c = creneaux.find((x) => x.classe === classe && x.jour === jour && x.plage === plage)!;
    Object.assign(c, { matiere: 'Mathématiques', prof: 'M. ESSOMBA' });
  };
  maths('Tle C', 'Lundi', '10:00 – 10:55');
  maths('Tle C', 'Jeudi', '13:00 – 13:55');
  maths('3ème A', 'Mardi', '13:00 – 13:55');
  // Un enseignant ne peut pas être dans deux classes en même temps : on échange les matières qui se chevauchent
  const memeMoment = (a: Creneau, b: Creneau) => a.id !== b.id && a.jour === b.jour && seCroisent(...bornesPlage(a.plage), ...bornesPlage(b.plage));
  const libre = (c: Creneau, prof: string) => !creneaux.some((x) => x.prof === prof && x.classe !== c.classe && memeMoment(x, c));
  creneaux.forEach((c) => {
    if (libre(c, c.prof)) return;
    const echange = creneaux.find((d) => d.classe === c.classe && d.prof !== c.prof && d !== deplace && libre(c, d.prof) && libre(d, c.prof));
    if (echange) [c.matiere, c.prof, echange.matiere, echange.prof] = [echange.matiere, echange.prof, c.matiere, c.prof];
  });

  // Appels déjà faits les jours passés de la semaine (un cours laissé sans appel, pour l'exemple)
  const appels: Appel[] = [];
  const auj = new Date();
  auj.setHours(0, 0, 0, 0);
  const lundi = new Date(auj);
  lundi.setDate(auj.getDate() - ((auj.getDay() + 6) % 7));
  let idAbs = absences.length + 1;
  jours.forEach((jour, j) => {
    const d = new Date(lundi);
    d.setDate(lundi.getDate() + j);
    if (d >= auj) return;
    creneaux
      .filter((c) => c.jour === jour)
      .forEach((c, k) => {
        if (j === 0 && k === 0) return; // appel oublié
        const inscrits = eleves.filter((e) => e.classe === c.classe);
        const [h, m] = c.plage.split(' – ')[0].split(':').map(Number);
        const valide = new Date(d);
        valide.setHours(h, m + 6 + (k % 9));
        const id = appels.length + 1;
        const signales: Signale[] = (j + k) % 3 === 0 && inscrits.length ? [{ eleveId: inscrits[(j + k) % inscrits.length].id, statut: (j + k) % 2 ? 'retard' : 'absent', minutes: (j + k) % 2 ? 15 : undefined }] : [];
        const profComplet = professeurs.find((p) => p.nom.startsWith(`${c.prof} `))?.nom ?? c.prof;
        appels.push({ id, creneauId: c.id, date: isoJour(d), classe: c.classe, matiere: c.matiere, salle: c.salle, plage: c.plage, prof: profComplet, valideLe: isoMinute(valide), effectif: inscrits.length, signales });
        signales.forEach((s) => absences.push({ id: idAbs++, eleveId: s.eleveId, type: s.statut === 'retard' ? 'retard' : 'absence', date: isoJour(d), creneau: c.plage, matiere: c.matiere, duree: s.minutes ? `${s.minutes} min` : undefined, statut: 'non_justifiee', auteur: profComplet, appelId: id, etat: 'actif' }));
      });
  });

  // Aujourd'hui en 4ème A : les cours déjà commencés ont leur appel ; Marie-Claire est absente au 2e cours
  const maintenant = new Date();
  const jourAuj = jours[(auj.getDay() + 6) % 7] as Creneau['jour'] | undefined;
  creneaux
    .filter((c) => c.classe === '4ème A' && c.jour === jourAuj)
    .sort((a, b) => a.plage.localeCompare(b.plage))
    .forEach((c, k) => {
      const [h, m] = c.plage.split(' – ')[0].split(':').map(Number);
      const valide = new Date(auj);
      valide.setHours(h, m + 4 + k);
      if (valide > maintenant) return;
      const inscrits = eleves.filter((e) => e.classe === c.classe);
      const id = appels.length + 1;
      const signales: Signale[] = k === 1 ? [{ eleveId: 1, statut: 'absent' }] : [];
      const profComplet = professeurs.find((p) => p.nom.startsWith(`${c.prof} `))?.nom ?? c.prof;
      appels.push({ id, creneauId: c.id, date: isoJour(auj), classe: c.classe, matiere: c.matiere, salle: c.salle, plage: c.plage, prof: profComplet, valideLe: isoMinute(valide), effectif: inscrits.length, signales });
      signales.forEach(() => absences.push({ id: idAbs++, eleveId: 1, type: 'absence', date: isoJour(auj), creneau: c.plage, matiere: c.matiere, statut: 'non_justifiee', auteur: profComplet, appelId: id, etat: 'actif' }));
    });

  // Historique de Marie-Claire au 1er trimestre, avec les justifications envoyées depuis l'espace parent
  const histo = (j: number, a: Omit<Absence, 'id' | 'date' | 'auteur' | 'etat'>, auteur = 'M. ESSOMBA Paul') => {
    const id = idAbs++;
    const d = ilYa(j);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1); // jamais un week-end
    absences.push({ id, date: isoJour(d), auteur, etat: 'actif', ...a });
    return id;
  };
  const aRetard = histo(4, { eleveId: 1, type: 'retard', creneau: '07:30 – 08:25', matiere: 'Mathématiques', duree: '15 min', statut: 'en_attente', motif: 'Transport' });
  const aJournee = histo(15, { eleveId: 1, type: 'absence', creneau: 'Journée', matiere: '—', statut: 'justifiee', motif: 'Maladie (certificat médical)' }, 'Nadine Ekotto');
  const aAnglais = histo(24, { eleveId: 1, type: 'absence', creneau: '13:00 – 13:55', matiere: 'Anglais', statut: 'justifiee', motif: 'Raison familiale' }, 'Mme ABENA Lucie');
  const aRefus = histo(32, { eleveId: 1, type: 'retard', creneau: '07:30 – 08:25', matiere: 'Mathématiques', duree: '10 min', statut: 'non_justifiee' });

  // 4ème A : appels des semaines passées depuis la rentrée (le parent revoit chaque semaine)
  const rentree = new Date('2026-09-07T00:00');
  const debutHisto = new Date(lundi);
  debutHisto.setDate(debutHisto.getDate() - 7 * 14);
  for (let d = new Date(Math.max(rentree.getTime(), debutHisto.getTime())); d < lundi; d.setDate(d.getDate() + 1)) {
    const jour = jours[(d.getDay() + 6) % 7] as Creneau['jour'] | undefined;
    if (d.getDay() === 0 || d.getDay() === 6 || !jour) continue;
    creneaux
      .filter((c) => c.classe === '4ème A' && c.jour === jour)
      .forEach((c, k) => {
        const [h, m] = c.plage.split(' – ')[0].split(':').map(Number);
        const valide = new Date(d);
        valide.setHours(h, m + 3 + k);
        const profComplet = professeurs.find((p) => p.nom.startsWith(`${c.prof} `))?.nom ?? c.prof;
        appels.push({ id: appels.length + 1, creneauId: c.id, date: isoJour(d), classe: c.classe, matiere: c.matiere, salle: c.salle, plage: c.plage, prof: profComplet, valideLe: isoMinute(valide), effectif: eleves.filter((e) => e.classe === c.classe).length, signales: [] });
      });
  }
  // Les absences de l'historique apparaissent aussi dans l'appel du cours concerné
  [aRetard, aJournee, aAnglais, aRefus].forEach((idA) => {
    const a = absences.find((x) => x.id === idA)!;
    const classe = eleves.find((e) => e.id === a.eleveId)!.classe;
    appels
      .filter((x) => x.classe === classe && x.date === a.date && (a.creneau === 'Journée' || x.plage === a.creneau))
      .forEach((x) => {
        x.signales = [...x.signales.filter((s) => s.eleveId !== a.eleveId), { eleveId: a.eleveId, statut: a.type === 'retard' ? 'retard' : 'absent', minutes: a.duree ? parseInt(a.duree, 10) : undefined }];
        if (a.creneau !== 'Journée') a.appelId = x.id;
      });
  });

  const justifications: Justification[] = [
    { id: 1, absenceId: aRetard, eleveId: 1, parent: 'Mme Mbarga Odile', motif: 'Transport', message: 'Le taxi est tombé en panne à Mvog-Mbi.', envoyeLe: isoMinute(ilYa(4, 9, 10)), statut: 'en_attente' },
    { id: 2, absenceId: aJournee, eleveId: 1, parent: 'Mme Mbarga Odile', motif: 'Maladie', message: 'Paludisme, elle est restée à la maison.', fichier: { nom: 'certificat-medical.jpg', taille: 1240000 }, envoyeLe: isoMinute(ilYa(15, 18, 2)), statut: 'acceptee', traiteePar: 'Nadine Ekotto', traiteeLe: isoMinute(ilYa(14, 8, 30)) },
    { id: 3, absenceId: aAnglais, eleveId: 1, parent: 'Mme Mbarga Odile', motif: 'Raison familiale', message: 'Deuil dans la famille.', envoyeLe: isoMinute(ilYa(24, 19, 0)), statut: 'acceptee', traiteePar: 'Paul Biyong', traiteeLe: isoMinute(ilYa(23, 9, 0)) },
    { id: 4, absenceId: aRefus, eleveId: 1, parent: 'Mme Mbarga Odile', motif: 'Autre', message: 'Elle s’est réveillée en retard.', envoyeLe: isoMinute(ilYa(32, 12, 0)), statut: 'refusee', traiteePar: 'Nadine Ekotto', traiteeLe: isoMinute(ilYa(31, 10, 0)), motifRefus: 'Ce n’est pas un motif valable.' },
  ];
  const avisParents: AvisParent[] = [
    { id: 1, quand: isoMinute(ilYa(1, 16, 40)), type: 'emploi', classe: '4ème A', titre: 'Emploi du temps modifié', texte: `4ème A : le cours de ${deplace.matiere} du vendredi 13:00 passe au jeudi 13:00.`, lien: '/parent/emploi-du-temps' },
  ];
  // Bilan de la semaine passée, envoyé le vendredi à 18:00 (Marie-Claire)
  {
    // Dernier vendredi 18:00 déjà passé
    const ven = new Date();
    ven.setHours(18, 0, 0, 0);
    while (ven.getDay() !== 5 || ven > new Date()) ven.setDate(ven.getDate() - 1);
    const lun = new Date(ven);
    lun.setDate(ven.getDate() - 4);
    if (ven >= rentree) {
      const appelsSem = appels.filter((x) => x.classe === '4ème A' && x.date >= isoJour(lun) && x.date <= isoJour(ven));
      const sig = appelsSem.flatMap((x) => x.signales.filter((s) => s.eleveId === 1));
      // Minutes réelles de chaque cours (les heures sont libres)
      const absMin = appelsSem.filter((x) => x.signales.some((s) => s.eleveId === 1 && s.statut === 'absent')).reduce((tv, x) => tv + dureePlage(x.plage), 0);
      const ret = sig.filter((s) => s.statut === 'retard');
      const prevuesMin = appelsSem.reduce((tv, x) => tv + dureePlage(x.plage), 0);
      const minRet = ret.reduce((tv, s) => tv + (s.minutes ?? 0), 0);
      const presMin = prevuesMin - absMin - minRet;
      const fmt = (d: Date) => d.toLocaleDateString(localeDates(), { day: 'numeric', month: 'short' });
      ven.setHours(18, 0, 0, 0);
      avisParents.push({ id: 2, quand: isoMinute(ven), type: 'bilan', eleveId: 1, titre: 'Bilan de la semaine', texte: `Semaine du ${fmt(lun)} au ${fmt(ven)} : Marie-Claire a été présente ${texteDuree(presMin)} sur ${texteDuree(prevuesMin)} de cours${absMin ? `, ${texteDuree(absMin)} d’absence` : ', aucune absence'}${ret.length ? `, ${ret.length} retard${ret.length > 1 ? 's' : ''}` : ''}.`, lien: '/parent/presences' });
    }
  }

  const el = (id: number) => eleves.find((e) => e.id === id)!;
  const opEleve = (id: number, n: number, d: Date, libelle: string, mode: Mode, montant: number, auteur: string, reference?: string): Operation => {
    const e = el(id);
    return { id: n, numero: `TR-${pad(n + 470, 6)}`, date: isoMinute(d), type: 'recette', libelle, eleveId: e.id, eleve: `${e.nom} ${e.prenom}`, classe: e.classe, mode, montant, auteur, reference };
  };
  const operations: Operation[] = [
    opEleve(1, 1, ilYa(7, 8, 15), 'Scolarité, 1re tranche', 'Espèces', 50000, 'Paul Biyong'),
    { id: 2, numero: 'TR-000472', date: isoMinute(ilYa(6, 13, 40)), type: 'depense', libelle: 'Réparation photocopieuse', categorie: 'Entretien', beneficiaire: 'Bureautique Services', mode: 'Espèces', montant: 35000, auteur: 'Nadine Ekotto', justificatif: 'facture-0412.pdf' },
    opEleve(9, 3, ilYa(5, 9, 18), 'APE', 'Espèces', 10000, 'Nadine Ekotto'),
    opEleve(14, 4, ilYa(4, 11, 5), 'Scolarité, 2e tranche', 'Orange Money', 50000, 'Paul Biyong', 'OM2311.1105.77Q'),
    opEleve(17, 5, ilYa(3, 10, 2), 'Inscription', 'Banque', 25000, 'Paul Biyong', 'AFB-VIR-55120'),
    { id: 6, numero: 'TR-000476', date: isoMinute(ilYa(3, 15, 44)), type: 'depense', libelle: 'Facture ENEO, électricité', categorie: 'Électricité et eau', beneficiaire: 'ENEO', mode: 'MTN MoMo', montant: 64300, auteur: 'Nadine Ekotto', reference: 'MP2111.1544.K02', justificatif: 'eneo-novembre.jpg' },
    opEleve(25, 7, ilYa(2, 14, 20), 'Scolarité, 2e tranche', 'MTN MoMo', 60000, 'Nadine Ekotto', 'MP2011.1340.Z19'),
    opEleve(2, 8, ilYa(1, 8, 47), "Frais d'examen", 'Espèces', 15000, 'Nadine Ekotto'),
    opEleve(18, 9, ilYa(0, 8, 5), 'Scolarité, 2e tranche', 'Espèces', 50000, 'Nadine Ekotto'),
    opEleve(30, 10, ilYa(0, 8, 41), 'Scolarité, 2e tranche', 'MTN MoMo', 45000, 'Paul Biyong', 'MP2611.0841.B57'),
    { id: 11, numero: 'TR-000481', date: isoMinute(ilYa(0, 9, 3)), type: 'depense', libelle: 'Craies, marqueurs et registres', categorie: 'Fournitures', beneficiaire: 'Librairie Saint-Paul', mode: 'Espèces', montant: 18500, auteur: 'Nadine Ekotto', justificatif: 'ticket-0927.jpg' },
  ];

  const remboursements: DemandeRemboursement[] = [
    { id: 1, eleveId: 6, eleve: `${el(6).nom} ${el(6).prenom}`, classe: el(6).classe, montant: 25000, motif: "Départ de l'établissement (mutation des parents à Garoua).", paiement: 'TR-000402', demandeur: 'Nadine Ekotto', date: isoJour(ilYa(2)), statut: 'en_attente' },
    { id: 2, eleveId: 11, eleve: `${el(11).nom} ${el(11).prenom}`, classe: el(11).classe, montant: 15000, motif: "Frais d'examen payés deux fois (espèces puis MTN MoMo).", paiement: 'TR-000455', demandeur: 'Nadine Ekotto', date: isoJour(ilYa(4)), statut: 'approuvee', decision: 'Approuvé par Jean-Pierre Manga : doublon confirmé.' },
    { id: 3, eleveId: 20, eleve: `${el(20).nom} ${el(20).prenom}`, classe: el(20).classe, montant: 50000, motif: 'Erreur de tranche signalée par le parent.', paiement: 'TR-000398', demandeur: 'Paul Biyong', date: isoJour(ilYa(9)), statut: 'refusee', decision: 'Refusé : la 2e tranche était bien due.' },
  ];

  const clotures: Cloture[] = [
    { id: 1, date: isoJour(ilYa(2)), heure: '17:20', attendu: 412500, compte: 412500, ecart: 0, observation: '', auteur: 'Nadine Ekotto' },
    { id: 2, date: isoJour(ilYa(1)), heure: '17:05', attendu: 427500, compte: 426500, ecart: -1000, observation: 'Pièce de 1 000 FCFA manquante, signalée à l’administrateur.', auteur: 'Nadine Ekotto' },
  ];

  const annonces: Annonce[] = [
    { id: 1, titre: 'Réunion des parents, 1er trimestre', message: 'La réunion des parents d’élèves aura lieu le samedi 6 décembre à 9 h dans la grande salle. Présence vivement souhaitée.', destinataires: 'Tous les parents', auteur: 'Nadine Ekotto', date: isoMinute(ilYa(3, 10, 0)), etat: 'actif' },
    { id: 2, titre: 'Dépôt des notes de la séquence 2', message: 'Les enseignants sont priés de soumettre toutes les notes de la séquence 2 au plus tard le vendredi 5 décembre.', destinataires: 'Tous les enseignants', auteur: 'Paul Biyong', date: isoMinute(ilYa(1, 15, 30)), etat: 'actif' },
  ];

  const documents: DocumentGenere[] = [
    { id: 1, numero: 'CS-2026-0041', type: 'Certificat de scolarité', cible: `${el(4).nom} ${el(4).prenom}`, auteur: 'Nadine Ekotto', date: isoMinute(ilYa(2, 11, 12)) },
    { id: 2, numero: 'LC-2026-0012', type: 'Liste de classe', cible: '3ème A', auteur: 'Paul Biyong', date: isoMinute(ilYa(5, 9, 40)) },
  ];

  // Séquence 1 : tout est validé. Séquence 2 : en cours (6ème A, 5ème A et 4ème A déjà complètes).
  let idRel = 1;
  const releves: Releve[] = nomsClasses.flatMap((classe, ci) =>
    matieres
      .filter((m) => m.classe === classe)
      .flatMap((m, mi) => {
        const attendu = eleves.filter((e) => e.classe === classe).length;
        const k = (ci * 3 + mi) % 7;
        const complete = ['6ème A', '5ème A', '4ème A'].includes(classe);
        const s2: StatutReleve = complete ? 'validee' : k === 0 ? 'non_commencee' : k === 1 ? 'brouillon' : k === 2 ? 'soumise' : 'validee';
        // Une seule évaluation par séquence (décision 083) : plusieurs devoirs → l'enseignant tape une seule note.
        const evals = [mi % 2 ? 'Devoir surveillé' : 'Composition'];
        return [
          { id: idRel++, classe, matiere: m.nom, prof: m.prof, sequence: 1, evaluations: evals, statut: 'validee' as StatutReleve, notes: attendu, attendu, historique: [{ quand: isoMinute(ilYa(48, 17, 10)), action: 'Soumission' as const, par: m.prof }, { quand: isoMinute(ilYa(46, 9, 30)), action: 'Validation' as const, par: 'Jean-Pierre Manga' }] },
          { id: idRel++, classe, matiere: m.nom, prof: m.prof, sequence: 2, evaluations: s2 === 'non_commencee' ? [] : evals, statut: s2, notes: s2 === 'non_commencee' ? 0 : s2 === 'brouillon' ? Math.ceil(attendu / 2) : attendu, attendu, historique: [] },
        ];
      }),
  );
  // Historique de la séquence 2 : soumissions, validations, une correction demandée, une nouvelle soumission
  const s2 = releves.filter((r) => r.sequence === 2);
  // Tle C : toutes les notes sont soumises, il ne manque que la validation de la direction (démonstration de la génération automatique)
  s2.filter((r) => r.classe === 'Tle C' && (r.statut === 'brouillon' || r.statut === 'non_commencee')).forEach((r) => Object.assign(r, { statut: 'soumise', notes: r.attendu, evaluations: r.evaluations.length ? r.evaluations : ['Composition'] }));
  s2.forEach((r, i) => {
    if (r.statut === 'soumise') r.historique = [{ quand: isoMinute(ilYa(i % 3, 8 + (i % 8), 15)), action: 'Soumission', par: r.prof }];
    if (r.statut === 'validee') r.historique = [{ quand: isoMinute(ilYa(6, 17, 0)), action: 'Soumission', par: r.prof }, { quand: isoMinute(ilYa(5, 10, 20)), action: 'Validation', par: 'Jean-Pierre Manga' }];
  });
  // Relevés en cours : la première moitié des notes est déjà envoyée à la secrétaire (envoi en plusieurs fois).
  s2.filter((r) => r.statut === 'brouillon').forEach((r) => {
    r.envoyees = eleves.filter((e) => e.classe === r.classe).slice(0, r.notes).map((e) => `0:${e.id}`);
    r.historique = [{ quand: isoMinute(ilYa(1, 17, 5)), action: 'Envoi partiel', par: r.prof, commentaire: `${r.notes}/${r.attendu} notes envoyées` }];
  });
  // Exemple de fin de saisie : un élève sans note a reçu 0 automatiquement, le relevé est parti à l'administration.
  const finDeSaisie = s2.find((r) => r.statut === 'soumise' && r.classe !== 'Tle C');
  const sansNote = finDeSaisie && eleves.filter((e) => e.classe === finDeSaisie.classe).sort((a, b) => a.nom.localeCompare(b.nom)).at(-1);
  if (finDeSaisie && sansNote) finDeSaisie.zerosAuto = [sansNote.id];
  const aCorriger = s2.find((r) => r.statut === 'brouillon' && r.classe === '1ère D') ?? s2.find((r) => r.statut === 'brouillon');
  if (aCorriger) {
    aCorriger.statut = 'correction';
    aCorriger.notes = aCorriger.attendu;
    aCorriger.historique = [
      { quand: isoMinute(ilYa(3, 16, 40)), action: 'Soumission', par: aCorriger.prof },
      { quand: isoMinute(ilYa(2, 9, 5)), action: 'Correction demandée', par: 'Jean-Pierre Manga', commentaire: 'Deux notes semblent inversées (lignes 7 et 8). Merci de vérifier avec les copies.' },
    ];
  }
  // M. ESSOMBA (profil de démonstration) : son relevé de 3ème A lui est revenu avec un commentaire
  const essomba = s2.find((r) => r.classe === '3ème A' && r.prof === 'M. ESSOMBA');
  if (essomba) {
    Object.assign(essomba, { statut: 'correction', notes: essomba.attendu, evaluations: essomba.evaluations.length ? essomba.evaluations : ['Composition'] });
    essomba.historique = [
      { quand: isoMinute(ilYa(2, 17, 25)), action: 'Soumission', par: essomba.prof },
      { quand: isoMinute(ilYa(1, 10, 15)), action: 'Correction demandée', par: 'Jean-Pierre Manga', commentaire: 'Les notes des lignes 2 et 3 semblent inversées. Merci de vérifier avec les copies.' },
    ];
  }
  const resoumise = s2.find((r) => r.statut === 'soumise' && r.classe === 'Tle C') ?? s2.find((r) => r.statut === 'soumise');
  if (resoumise)
    resoumise.historique = [
      { quand: isoMinute(ilYa(4, 15, 0)), action: 'Soumission', par: resoumise.prof },
      { quand: isoMinute(ilYa(3, 11, 30)), action: 'Correction demandée', par: 'Jean-Pierre Manga', commentaire: 'La note de la ligne 5 semble être 1,5 au lieu de 15.' },
      { quand: isoMinute(ilYa(1, 18, 10)), action: 'Nouvelle soumission', par: resoumise.prof, commentaire: 'Corrigé : 15 pour la ligne 5.' },
    ];

  const comptes: CompteSecretaire[] = [
    { id: 1, nom: 'Nadine Ekotto', email: 'secretaire@etoiles.cm', telephone: '+237 677 41 22 90', actif: true, droits: TOUS_DROITS_SECRETAIRE.filter((d) => d !== 'supprimer'), creeLe: '2026-08-25', derniereConnexion: isoMinute(ilYa(0, 7, 52)) },
    { id: 2, nom: 'Paul Biyong', email: 'paul.b@etoiles.cm', telephone: '+237 690 15 63 07', actif: true, droits: ['eleves', 'classes', 'bulletins', 'caisse'], creeLe: '2026-09-01', derniereConnexion: isoMinute(ilYa(0, 8, 30)) },
    { id: 3, nom: 'Carine Tagne', email: 'carine.t@etoiles.cm', telephone: '+237 655 70 48 12', actif: false, droits: ['eleves'], creeLe: '2026-09-01', derniereConnexion: isoMinute(ilYa(23, 16, 0)) },
  ];
  const anneesScolaires: AnneeScolaire[] = [
    { id: 1, annee: '2026-2027', statut: 'active', sequences: [['2026-09-08', '2026-10-10'], ['2026-10-13', '2026-12-05'], ['2027-01-05', '2027-02-13'], ['2027-02-16', '2027-03-27'], ['2027-04-13', '2027-05-15'], ['2027-05-18', '2027-06-12']].map(([debut, fin], i) => ({ n: i + 1, debut, fin })),
      saisie: [{ trimestre: 1, par: 'sequence', sequences: [{ debut: '2026-09-08', fin: '2026-10-17' }, { debut: '2026-10-13', fin: '2026-12-19' }] }] },
    { id: 2, annee: '2025-2026', statut: 'archivee', sequences: [] },
    { id: 3, annee: '2024-2025', statut: 'archivee', sequences: [] },
  ];
  const parametres: Parametres = {
    nom: 'Collège Bilingue Les Étoiles', sigle: 'CBE', adresse: 'Rue 1.234, Bastos', ville: 'Yaoundé', telephone: '+237 222 20 30 40', email: 'contact@etoiles.cm', devise: 'Travail · Discipline · Réussite', couleur: '#1C32A5',
    signataire: 'Jean-Pierre Manga', titreSignataire: 'Le Principal', autorisation: 'Arrêté n° 2014/0457/MINESEC',
    mentions: [{ min: 18, libelle: 'Excellent' }, { min: 16, libelle: 'Très bien' }, { min: 14, libelle: 'Bien' }, { min: 12, libelle: 'Assez bien' }, { min: 10, libelle: 'Passable' }, { min: 8, libelle: 'Insuffisant' }, { min: 0, libelle: 'Faible' }],
    modeleBulletin: modeleBulletinDefaut,
  };
  const connexions: Connexion[] = [
    { id: 1, quand: isoMinute(ilYa(0, 7, 40)), appareil: 'Chrome · Windows', lieu: 'Yaoundé', resultat: 'Réussie' },
    { id: 2, quand: isoMinute(ilYa(1, 21, 12)), appareil: 'Application · Android', lieu: 'Yaoundé', resultat: 'Réussie' },
    { id: 3, quand: isoMinute(ilYa(2, 6, 58)), appareil: 'Chrome · Android', lieu: 'Douala', resultat: 'Échouée' },
    { id: 4, quand: isoMinute(ilYa(2, 7, 1)), appareil: 'Chrome · Android', lieu: 'Douala', resultat: 'Réussie' },
    { id: 5, quand: isoMinute(ilYa(4, 18, 30)), appareil: 'Chrome · Windows', lieu: 'Yaoundé', resultat: 'Réussie' },
  ];

  // Bulletins trimestriels uniquement (décision 033) : le 1er trimestre de la 4ème A est déjà publié
  const bulletins: Record<string, EtatBulletin> = {
    '4ème A|1er trimestre': { statut: 'publie', le: isoMinute(ilYa(2, 11, 5)), par: 'Jean-Pierre Manga' },
  };

  const anciens: AncienEleve[] = Array.from({ length: 14 }, (_, i) => {
    const f = i % 2 === 1;
    const noms = ['NJOYA', 'EBOUA', 'MOUKOURI', 'BELLA', 'NDONGO', 'FOUDA', 'ESSAMA', 'MEKONGO', 'ZANGA', 'AMOUGOU', 'NGONO', 'ONANA', 'TSALA', 'ELOUNDOU'];
    const anciennes = ['6ème A', '6ème B', '5ème A', '4ème A', '3ème A', '2nde C', '1ère D'];
    const moyenne = [12.4, 9.1, 14.7, 10.2, 8.3, 11.9, 15.6, 13.1, 7.8, 10.6, 12.9, 9.6, 16.2, 11.3][i];
    return {
      id: i + 1,
      matricule: `CBE25-${pad(300 + i, 4)}`,
      nom: noms[i],
      prenom: f ? ['Sandrine', 'Laure', 'Mireille', 'Carole', 'Estelle', 'Rita', 'Diane'][i % 7] : ['Kevin', 'Hervé', 'Patrick', 'Désiré', 'Arnold', 'Rodrigue', 'Samuel'][i % 7],
      sexe: f ? 'F' : 'M',
      classe: anciennes[i % anciennes.length],
      moyenne,
      decision: moyenne >= 10 ? 'Admis' : i === 8 ? 'Exclu' : 'Redouble',
      tuteur: `${f ? 'Mme' : 'M.'} ${noms[i]} ${['Jeanne', 'Robert', 'Claire', 'Thomas'][i % 4]}`,
      telephone: `+237 6${77 - i} ${pad(110 + i * 9, 3)} ${pad(400 + i * 11, 3)}`,
    };
  });
  const annees: AnneePassee[] = [
    { annee: '2025-2026', effectif: 796, reussite: 81, recettes: 98_400_000, eleves: anciens },
    {
      annee: '2024-2025',
      effectif: 731,
      reussite: 77,
      recettes: 87_150_000,
      eleves: anciens.slice(0, 6).map((a, i) => ({ ...a, id: 100 + i, matricule: a.matricule.replace('CBE25', 'CBE24'), classe: ['6ème A', '6ème B', '5ème A', '4ème A', '3ème A', '2nde C'][i], moyenne: Math.max(7, a.moyenne - 1.2), decision: a.moyenne - 1.2 >= 10 ? 'Admis' : 'Redouble' })),
    },
  ];

  const journal: EntreeJournal[] = [
    { id: 1, quand: isoMinute(ilYa(0, 8, 5)), utilisateur: 'Nadine Ekotto', role: 'Secrétaire', etablissement: 'Les Étoiles', operation: 'Encaissement', module: 'Caisse', element: `TR-000479 · 50 000 FCFA · ${el(18).nom} ${el(18).prenom}` },
    { id: 2, quand: isoMinute(ilYa(0, 8, 41)), utilisateur: 'Paul Biyong', role: 'Secrétaire', etablissement: 'Les Étoiles', operation: 'Encaissement', module: 'Caisse', element: `TR-000480 · 45 000 FCFA · ${el(30).nom} ${el(30).prenom}` },
    { id: 3, quand: isoMinute(ilYa(0, 9, 3)), utilisateur: 'Nadine Ekotto', role: 'Secrétaire', etablissement: 'Les Étoiles', operation: 'Dépense', module: 'Dépenses', element: 'TR-000481 · 18 500 FCFA · Craies, marqueurs et registres' },
    { id: 4, quand: isoMinute(ilYa(1, 17, 5)), utilisateur: 'Nadine Ekotto', role: 'Secrétaire', etablissement: 'Les Étoiles', operation: 'Clôture', module: 'Clôture de caisse', element: 'Écart : −1 000 FCFA', motif: 'Pièce de 1 000 FCFA manquante, signalée à l’administrateur.' },
    { id: 5, quand: isoMinute(ilYa(2, 11, 12)), utilisateur: 'Nadine Ekotto', role: 'Secrétaire', etablissement: 'Les Étoiles', operation: 'Impression', module: 'Documents', element: `CS-2026-0041 · Certificat de scolarité · ${el(4).nom} ${el(4).prenom}` },
    { id: 6, quand: isoMinute(ilYa(2, 15, 30)), utilisateur: 'Nadine Ekotto', role: 'Secrétaire', etablissement: 'Les Étoiles', operation: 'Demande', module: 'Remboursements', element: `25 000 FCFA · ${el(6).nom} ${el(6).prenom}`, motif: "Départ de l'établissement (mutation des parents à Garoua)." },
  ];

  // Quelques éléments déjà retirés par les secrétaires (visibles dans l'historique de l'administrateur)
  const retirer = <T extends Trace>(x: T | undefined, etat: 'masque' | 'supprime', par: string, motif: string, jours: number) => x && Object.assign(x, { etat, retirePar: par, motifRetrait: motif, retireLe: isoMinute(ilYa(jours, 11, 20)) });
  retirer(parents.find((p) => p.id === 33), 'supprime', 'Paul Biyong', 'Doublon créé par erreur', 1);
  retirer(absences.find((a) => a.id === 7), 'masque', 'Nadine Ekotto', 'Absence saisie deux fois', 2);
  journal.push(
    { id: 7, quand: isoMinute(ilYa(1, 11, 20)), utilisateur: 'Paul Biyong', role: 'Secrétaire', etablissement: 'Les Étoiles', operation: 'Suppression', module: 'Parents et tuteurs', element: parents.find((p) => p.id === 33)?.nom ?? 'Parent', elementId: 33, motif: 'Doublon créé par erreur' },
    { id: 8, quand: isoMinute(ilYa(2, 11, 20)), utilisateur: 'Nadine Ekotto', role: 'Secrétaire', etablissement: 'Les Étoiles', operation: 'Masquage', module: 'Absences', element: 'Absence du ' + absences[6].date, elementId: 7, motif: 'Absence saisie deux fois' },
    { id: 9, quand: isoMinute(ilYa(5, 10, 20)), utilisateur: 'Jean-Pierre Manga', role: 'Administrateur', etablissement: 'Les Étoiles', operation: 'Validation', module: 'Notes', element: 'Notes de la 6ème A, séquence 2' },
    { id: 10, quand: isoMinute(ilYa(3, 9, 0)), utilisateur: 'M. ESSOMBA Paul', role: 'Enseignant', etablissement: 'Les Étoiles', operation: 'Soumission', module: 'Notes', element: 'Mathématiques, 3ème A, séquence 2' },
  );

  // Pauses de départ : récréation et pause de midi, du lundi au vendredi
  const pauses: Pause[] = jours.flatMap((jour, j) => [
    { id: j * 2 + 1, jour, debut: '09:30', fin: '10:00', libelle: 'Récréation' },
    { id: j * 2 + 2, jour, debut: '12:00', fin: '13:00', libelle: 'Pause de midi' },
  ]);
  // Prix de l'année par niveau ; le montant dû de chaque élève suit le prix de son niveau
  const tranchesDe = (m: [number, number, number, number]): TrancheFrais[] =>
    ['Inscription', '1re tranche', '2e tranche', '3e tranche'].map((libelle, i) => ({ libelle, montant: m[i], limite: ['2026-09-05', '2026-09-30', '2026-11-30', '2027-01-15'][i] }));
  const frais: FraisNiveau[] = NIVEAUX_FRAIS.map((niveau, i) => {
    const tranches = tranchesDe(niveau === '1ère' || niveau === 'Tle' ? [25000, 70000, 60000, 30000] : [25000, 50000, 50000, 25000]);
    return { id: i + 1, niveau, total: sommeTranches(tranches), tranches, historique: [] };
  });
  for (const el of eleves) {
    const f = fraisDeClasse(frais, el.classe);
    if (f) Object.assign(el, { du: f.total, paye: Math.min(el.paye, f.total) });
  }

  return { version: VERSION_DONNEES, frais, eleves, parents, enseignants, classes, matieres, absences, appels, creneaux, pauses, justifications, avisParents, operations, remboursements, clotures, annonces, documents, journal, releves, bulletins, annees, comptes, anneesScolaires, parametres, connexions };
}
