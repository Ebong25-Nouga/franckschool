/**
 * Notifications globales du Super Admin (cahier Super Admin, section 22 ; audit BD v1.4, § 4.7).
 * En production : table `notifications` (format Laravel, complétée par categorie, priorite, sujet, lien,
 * archivee_le, traitee_par, traitee_le, resultat) et table `notification_envois` (un envoi e-mail ou SMS,
 * avec statut, tentatives et erreur). Elles sont créées par le serveur (paiement à vérifier, demande
 * d'inscription, échec de sauvegarde…) et se ferment d'elles-mêmes quand l'action est faite.
 * Démonstration : stockage navigateur (clé « fs.notifications »).
 */
import { maintenant } from './horloge';
import { lirePaiements } from './paiements';

export type CategorieNotif = 'financier' | 'securite' | 'technique' | 'ia' | 'commercial' | 'systeme';
export type Priorite = 'critique' | 'haute' | 'normale' | 'info';
export type Canal = 'application' | 'email' | 'sms';
export type StatutEnvoi = 'envoye' | 'echoue' | 'en_attente';

export interface Envoi { canal: Canal; statut: StatutEnvoi; quand: string; destinataire: string; erreur?: string; tentatives: number }
export interface Lecture { par: string; quand: string }
export interface Notif {
  id: string;
  type: string;
  categorie: CategorieNotif;
  priorite: Priorite;
  titre: string;
  message: string;
  ecole: string;
  creeLe: string;
  sujet?: { type: 'paiement' | 'demande' | 'sauvegarde' | 'restauration' | 'compte' | 'abonnement' | 'ia' | 'version'; id: string; libelle: string; detail?: string };
  action?: { label: string; lien: string };
  lectures: Lecture[];
  archiveeLe?: string;
  traitee?: { par: string; quand: string; resultat: string };
  envois: Envoi[];
  historique: { quand: string; texte: string }[];
}

export const CATEGORIES: Record<CategorieNotif, { label: string }> = {
  financier: { label: 'Financier' },
  securite: { label: 'Sécurité' },
  technique: { label: 'Technique' },
  ia: { label: 'IA' },
  commercial: { label: 'Commercial' },
  systeme: { label: 'Système' },
};
export const PRIORITES: Record<Priorite, { label: string; rang: number }> = {
  critique: { label: 'Critique', rang: 0 },
  haute: { label: 'Haute', rang: 1 },
  normale: { label: 'Normale', rang: 2 },
  info: { label: 'Info', rang: 3 },
};
export const CANAUX: Record<Canal, string> = { application: 'App', email: 'E-mail', sms: 'SMS' };

const CLE = 'fs.notifications';
const VERSION = 3;
/** Le compte Super Admin de la démonstration. */
export const MOI = 'Franck Ebong';
const EMAIL = 'f••••@franckschool.cm';
const TEL = '+237 6 99 •• •• 56';

const ilYa = (jours: number, h: number, m: number) => {
  const d = maintenant();
  d.setDate(d.getDate() - jours);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const le = (j: number, mois: number, h: number, m: number) => new Date(2026, mois - 1, j, h, m).toISOString();
const plus = (iso: string, min: number) => new Date(new Date(iso).getTime() + min * 60000).toISOString();

function exemples(): Notif[] {
  const n = (x: Omit<Notif, 'lectures' | 'envois' | 'historique'> & { canaux: Canal[]; lu?: number; smsKo?: string; histo?: { quand: string; texte: string }[]; historiqueCreation: string }): Notif => {
    const { canaux, lu, smsKo, histo, historiqueCreation, ...reste } = x;
    const envois: Envoi[] = canaux.map((c) => ({
      canal: c,
      statut: c === 'sms' && smsKo ? 'echoue' : 'envoye',
      quand: x.creeLe,
      destinataire: c === 'application' ? 'Super Administrateurs' : c === 'email' ? EMAIL : TEL,
      erreur: c === 'sms' ? smsKo : undefined,
      tentatives: c === 'sms' && smsKo ? 3 : 1,
    }));
    const envoisTexte = canaux.filter((c) => c !== 'application').map((c) => `${c === 'email' ? 'E-mail' : 'SMS'} ${c === 'sms' && smsKo ? 'non envoyé' : 'envoyé'}`).join(' · ');
    return {
      ...reste,
      envois,
      lectures: lu !== undefined ? [{ par: MOI, quand: plus(x.creeLe, lu) }] : [],
      historique: [
        { quand: x.creeLe, texte: historiqueCreation },
        ...(envoisTexte ? [{ quand: x.creeLe, texte: envoisTexte }] : []),
        ...(histo ?? []),
        ...(lu !== undefined ? [{ quand: plus(x.creeLe, lu), texte: 'Lue par vous' }] : []),
      ],
    };
  };
  const liste: Parameters<typeof n>[0][] = [
    {
      id: 'NOT-2026-0431', type: 'sauvegarde.echec', categorie: 'technique', priorite: 'critique', creeLe: ilYa(0, 3, 4),
      titre: 'Échec de la sauvegarde automatique de 03:00',
      message: 'L’espace de stockage des sauvegardes est plein (99 % des 10 Go gratuits). La dernière sauvegarde réussie date d’hier à 03:00.',
      ecole: 'Toute la plateforme', sujet: { type: 'sauvegarde', id: 'SAV-0303', libelle: 'Sauvegarde complète de 03:00', detail: 'Échouée · stockage plein à 99 %' },
      action: { label: 'Voir les sauvegardes', lien: '/plateforme/sauvegardes' },
      canaux: ['application', 'email', 'sms'], smsKo: 'Crédit SMS épuisé', historiqueCreation: 'Créée par la tâche de sauvegarde',
    },
    {
      id: 'NOT-2026-0430', type: 'securite.compte_bloque', categorie: 'securite', priorite: 'haute', creeLe: ilYa(0, 8, 47),
      titre: 'Compte bloqué après 5 tentatives de connexion',
      message: 'Le compte « direction@saintjoseph.cm » a été bloqué 15 minutes : 5 essais en 3 minutes depuis une adresse inconnue (Douala).',
      ecole: 'Institut Saint-Joseph', sujet: { type: 'compte', id: 'direction@saintjoseph.cm', libelle: 'direction@saintjoseph.cm', detail: 'Débloqué automatiquement à 08:52' },
      action: { label: 'Voir le journal', lien: '/plateforme/journal?q=saintjoseph' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par la protection des connexions',
      histo: [{ quand: ilYa(0, 8, 52), texte: 'Compte débloqué automatiquement' }],
    },
    {
      id: 'NOT-2026-0429', type: 'demande.nouvelle', categorie: 'commercial', priorite: 'normale', creeLe: ilYa(0, 8, 42),
      titre: 'Nouvelle demande d’inscription',
      message: 'Collège Polyvalent La Grâce (Yaoundé) demande la formule Établissement pour environ 650 élèves.',
      ecole: 'Collège Polyvalent La Grâce', sujet: { type: 'demande', id: 'DEM-0012', libelle: 'DEM-0012', detail: 'Nouvelle · reçue ce matin' },
      action: { label: 'Voir la demande', lien: '/plateforme/demandes?q=DEM-0012' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par le formulaire d’inscription en ligne',
    },
    {
      id: 'NOT-2026-0428', type: 'ia.lenteur', categorie: 'ia', priorite: 'haute', creeLe: ilYa(0, 7, 31),
      titre: 'DeepSeek répond très lentement',
      message: 'Temps de réponse moyen de 24 s depuis 07:25 (3 s d’habitude). 6 demandes des secrétaires ont échoué ; elles n’ont pas été décomptées des quotas.',
      ecole: 'Toute la plateforme', sujet: { type: 'ia', id: 'deepseek', libelle: 'Fournisseur DeepSeek', detail: 'Dégradé depuis 07:25' },
      action: { label: 'Ouvrir l’IA', lien: '/plateforme/ia' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par la surveillance de l’IA',
    },
    {
      id: 'NOT-2026-0427', type: 'demande.nouvelle', categorie: 'commercial', priorite: 'normale', creeLe: ilYa(1, 17, 15),
      titre: 'Nouvelle demande d’inscription',
      message: 'École Bilingue Les Lauriers (Douala) demande la formule Essentiel pour environ 280 élèves.',
      ecole: 'École Bilingue Les Lauriers', sujet: { type: 'demande', id: 'DEM-0011', libelle: 'DEM-0011', detail: 'Nouvelle' },
      action: { label: 'Voir la demande', lien: '/plateforme/demandes?q=DEM-0011' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par le formulaire d’inscription en ligne',
    },
    {
      id: 'NOT-2026-0426', type: 'paiement.a_verifier', categorie: 'financier', priorite: 'haute', creeLe: le(2, 12, 9, 14),
      titre: 'Paiement à vérifier : montant différent',
      message: 'MTN MoMo de 140 000 FCFA reçu pour un renouvellement Établissement de 3 mois attendu à 142 500 FCFA (écart de 2 500 FCFA).',
      ecole: 'Collège Bilingue Les Étoiles', sujet: { type: 'paiement', id: 'MP261202.0914.A3F2', libelle: 'MTN MoMo · MP261202.0914.A3F2', detail: 'À vérifier · 140 000 FCFA' },
      action: { label: 'Vérifier le paiement', lien: '/plateforme/paiements?q=MP261202.0914.A3F2' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par le paiement reçu de MTN',
    },
    {
      id: 'NOT-2026-0425', type: 'paiement.a_verifier', categorie: 'financier', priorite: 'haute', creeLe: le(1, 12, 16, 41),
      titre: 'Paiement à vérifier : justificatif manquant',
      message: 'Virement de 50 000 FCFA annoncé par la banque, sans l’ordre de virement de l’école.',
      ecole: 'Lycée Privé Excellence', sujet: { type: 'paiement', id: 'VIR-AFB-118842', libelle: 'Virement · VIR-AFB-118842', detail: 'À vérifier · 50 000 FCFA' },
      action: { label: 'Vérifier le paiement', lien: '/plateforme/paiements?q=VIR-AFB-118842' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par l’avis de virement de la banque',
    },
    {
      id: 'NOT-2026-0424', type: 'paiement.echoue', categorie: 'financier', priorite: 'normale', creeLe: le(1, 12, 8, 26), lu: 95,
      titre: 'Paiement échoué : solde insuffisant',
      message: 'Le renouvellement Essentiel de 3 mois (71 250 FCFA) par MTN MoMo n’a pas abouti. L’école a été prévenue automatiquement.',
      ecole: 'Groupe Scolaire Horizon', sujet: { type: 'paiement', id: 'MP261201.0825.77C1', libelle: 'MTN MoMo · MP261201.0825.77C1', detail: 'Échoué · solde insuffisant' },
      action: { label: 'Voir le paiement', lien: '/plateforme/paiements?q=MP261201.0825.77C1' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par la réponse de MTN',
    },
    {
      id: 'NOT-2026-0423', type: 'systeme.mise_a_jour', categorie: 'systeme', priorite: 'info', creeLe: le(1, 12, 23, 10), lu: 560,
      titre: 'Mise à jour 2.4 installée',
      message: 'Nouvelle page Paiements et revenus, assistant IA revu sur téléphone. Aucune interruption de service.',
      ecole: 'Toute la plateforme', sujet: { type: 'version', id: '2.4', libelle: 'Version 2.4' }, canaux: ['application'], historiqueCreation: 'Créée par le déploiement',
    },
    {
      id: 'NOT-2026-0422', type: 'abonnement.echeance', categorie: 'financier', priorite: 'normale', creeLe: le(30, 11, 6, 0), lu: 180,
      titre: 'Abonnement bientôt échu',
      message: 'L’abonnement arrive à échéance le 15/12 (dans 15 jours). Le rappel J-15 a été envoyé à l’école par e-mail et SMS.',
      ecole: 'Complexe Scolaire La Réussite', sujet: { type: 'abonnement', id: 'ETB-0003', libelle: 'Abonnement ETB-0003', detail: 'Échéance le 15/12/2026' },
      action: { label: 'Voir l’abonnement', lien: '/plateforme/abonnements?q=R%C3%A9ussite' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par les rappels d’échéance',
    },
    {
      id: 'NOT-2026-0421', type: 'securite.connexion_inhabituelle', categorie: 'securite', priorite: 'haute', creeLe: ilYa(6, 22, 14), lu: 600,
      titre: 'Connexion inhabituelle bloquée sur votre compte',
      message: 'Un nouvel appareil hors du Cameroun a essayé de se connecter au compte Super Administrateur. Le code de vérification n’a pas été fourni.',
      ecole: 'Plateforme', sujet: { type: 'compte', id: 'super', libelle: 'Compte Super Administrateur', detail: 'Tentative bloquée' },
      action: { label: 'Voir mes connexions', lien: '/plateforme/compte#connexions' },
      canaux: ['application', 'email', 'sms'], historiqueCreation: 'Créée par la double vérification',
    },
    {
      id: 'NOT-2026-0420', type: 'demande.nouvelle', categorie: 'commercial', priorite: 'normale', creeLe: ilYa(13, 9, 15), lu: 40,
      titre: 'Nouvelle demande d’inscription',
      message: 'Lycée Privé Excellence (Garoua) demande la formule Établissement pour environ 390 élèves.',
      ecole: 'Lycée Privé Excellence', sujet: { type: 'demande', id: 'DEM-0008', libelle: 'DEM-0008', detail: 'Acceptée' },
      action: { label: 'Voir la demande', lien: '/plateforme/demandes?q=DEM-0008' },
      canaux: ['application', 'email'], historiqueCreation: 'Créée par le formulaire d’inscription en ligne',
      traitee: { par: MOI, quand: ilYa(11, 10, 0), resultat: 'Acceptée · espace ETB-0004 créé' },
      histo: [{ quand: ilYa(11, 10, 0), texte: 'Fermée : demande acceptée par vous' }],
    },
  ];
  return liste.map(n);
}

export function lireNotifications(): Notif[] {
  let liste: Notif[] | null = null;
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) liste = v.notifications;
  } catch {
    /* stockage indisponible */
  }
  return synchroniser(liste ?? exemples()).sort((a, b) => b.creeLe.localeCompare(a.creeLe));
}

export function ecrireNotifications(l: Notif[]) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, notifications: l }));
  } catch {
    /* rien */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('fs:compteurs'));
}

/** Une notification « paiement à vérifier » se ferme quand le paiement a été confirmé ou rejeté ailleurs. */
function synchroniser(l: Notif[]): Notif[] {
  const paiements = lirePaiements();
  return l.map((n) => {
    if (n.traitee || n.type !== 'paiement.a_verifier' || !n.sujet) return n;
    const p = paiements.find((x) => x.referenceExterne === n.sujet!.id);
    if (!p || p.statut === 'a_verifier' || p.statut === 'en_attente') return n;
    const resultat = p.statut === 'confirme' ? 'Paiement confirmé' : 'Paiement rejeté';
    return fermee(n, p.traitePar ?? 'Super Administrateur', p.traiteLe ?? maintenant().toISOString(), resultat);
  });
}

function fermee(n: Notif, par: string, quand: string, resultat: string): Notif {
  return {
    ...n,
    traitee: { par, quand, resultat },
    lectures: n.lectures.some((l) => l.par === MOI) ? n.lectures : [...n.lectures, { par: MOI, quand }],
    historique: [...n.historique, { quand, texte: `Fermée : ${resultat.toLowerCase()}${par === MOI ? ' par vous' : ` par ${par}`}` }],
  };
}

/** Nouvelle notification créée par la plateforme (fin d'une restauration…). Envoyée dans l'application et par e-mail. */
export function ajouterNotification(x: Pick<Notif, 'type' | 'categorie' | 'priorite' | 'titre' | 'message' | 'ecole' | 'sujet' | 'action'> & { origine: string }) {
  const l = lireNotifications();
  const max = Math.max(431, ...l.map((n) => Number(n.id.slice(9)) || 0));
  const quand = maintenant().toISOString();
  const { origine, ...reste } = x;
  const n: Notif = {
    ...reste,
    id: `NOT-2026-${String(max + 1).padStart(4, '0')}`,
    creeLe: quand,
    lectures: [],
    envois: [
      { canal: 'application', statut: 'envoye', quand, destinataire: 'Super Administrateurs', tentatives: 1 },
      { canal: 'email', statut: 'envoye', quand, destinataire: EMAIL, tentatives: 1 },
    ],
    historique: [{ quand, texte: origine }, { quand, texte: 'E-mail envoyé' }],
  };
  ecrireNotifications([n, ...l]);
  return n;
}

/** Appelée par une autre page quand l'action liée est faite (demande acceptée ou rejetée, paiement traité). */
export function fermerNotifications(sujetType: NonNullable<Notif['sujet']>['type'], sujetId: string, resultat: string, par = MOI) {
  const quand = maintenant().toISOString();
  const l = lireNotifications();
  if (!l.some((n) => !n.traitee && n.sujet?.type === sujetType && n.sujet.id === sujetId)) return;
  ecrireNotifications(l.map((n) => (!n.traitee && n.sujet?.type === sujetType && n.sujet.id === sujetId ? fermee(n, par, quand, resultat) : n)));
}

export const estLue = (n: Notif, qui = MOI) => n.lectures.some((l) => l.par === qui);
/** Pastille du menu et de la cloche : non lues et non archivées. */
export const nombreNonLues = () => lireNotifications().filter((n) => !n.archiveeLe && !estLue(n)).length;

/** Après une recharge du crédit SMS : les SMS non partis sont renvoyés. */
export function renvoyerSmsEchoues(): number {
  const quand = maintenant().toISOString();
  let total = 0;
  const l = lireNotifications().map((n) => {
    if (!n.envois.some((e) => e.canal === 'sms' && e.statut === 'echoue')) return n;
    total++;
    return {
      ...n,
      envois: n.envois.map((e) => (e.canal === 'sms' && e.statut === 'echoue' ? { ...e, statut: 'envoye' as const, quand, erreur: undefined, tentatives: e.tentatives + 1 } : e)),
      historique: [...n.historique, { quand, texte: 'SMS renvoyé après la recharge du crédit' }],
    };
  });
  if (total) ecrireNotifications(l);
  return total;
}
