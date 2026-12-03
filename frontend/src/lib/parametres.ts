/**
 * Paramètres généraux de la plateforme (cahier Super Admin, section 21 ; audit BD v1.4, § 4.8).
 * En production : une ligne par réglage dans `configurations_plateforme` (cle, valeur JSON, rubrique, sensible,
 * type, modifie_par), les modèles d'e-mails dans `modeles_emails` et les services extérieurs dans `integrations`
 * (clé chiffrée côté serveur, jamais renvoyée ; seuls les 4 derniers caractères sont lisibles).
 * Chaque changement est revérifié par le serveur et noté dans `journal_activites` (avant / après).
 * Démonstration : stockage navigateur (clés « fs.parametres » et « fs.integrations »).
 */
import { maintenant } from './horloge';
import type { CategorieNotif, Priorite } from './notifications';

export interface Regle { email: boolean; sms: boolean; seuil: Priorite }
export interface ModeleEmail { cle: string; nom: string; quand: string; objet: string; corps: string; variables: string[]; modifieLe?: string }
export interface Parametres {
  general: { nom: string; slogan: string; raisonSociale: string; niu: string; email: string; telephone: string; adresse: string; site: string; logo?: string };
  regional: { langue: string; fuseau: string; formatDate: string; devise: string };
  regles: Record<CategorieNotif, Regle>;
  expediteur: string;
  securite: { doubleSuper: boolean; doubleAdmins: boolean; tentatives: number; inactivite: number; longueurMdp: number; renouvellement: number };
  conservation: { journaux: number; connexions: number; sauvegardes: number; notifications: number };
  options: { maintenance: boolean; inscriptions: boolean; essai: boolean; paiementParents: boolean; ia: boolean; appParents: boolean };
  modeles: ModeleEmail[];
  modifieLe: string;
  modifiePar: string;
}

/** Les réglages qui demandent un motif et le mot de passe (cahier : « changements sensibles confirmés »). */
export const SENSIBLES = new Set([
  'securite.doubleSuper', 'securite.doubleAdmins', 'securite.tentatives', 'securite.longueurMdp',
  'conservation.journaux', 'conservation.sauvegardes',
  'options.maintenance', 'options.paiementParents',
]);

/** Libellés et mise en forme des valeurs, pour le récapitulatif, la confirmation et le journal. */
export const LIBELLES: Record<string, string> = {
  'general.nom': 'Nom affiché', 'general.slogan': 'Slogan', 'general.raisonSociale': 'Raison sociale', 'general.niu': 'Numéro contribuable (NIU)',
  'general.email': 'E-mail de support', 'general.telephone': 'Téléphone / WhatsApp', 'general.adresse': 'Adresse', 'general.site': 'Site web', 'general.logo': 'Logo',
  'regional.langue': 'Langue', 'regional.fuseau': 'Fuseau horaire', 'regional.formatDate': 'Format de date', 'regional.devise': 'Devise',
  expediteur: 'Expéditeur des e-mails',
  'securite.doubleSuper': 'Double vérification des Super Admins', 'securite.doubleAdmins': 'Double vérification des administrateurs d’école',
  'securite.tentatives': 'Tentatives avant blocage', 'securite.inactivite': 'Déconnexion après inactivité', 'securite.longueurMdp': 'Longueur minimale du mot de passe',
  'securite.renouvellement': 'Renouvellement du mot de passe',
  'conservation.journaux': 'Conservation des journaux d’activité', 'conservation.connexions': 'Conservation des journaux de connexion',
  'conservation.sauvegardes': 'Conservation des sauvegardes', 'conservation.notifications': 'Conservation des notifications archivées',
  'options.maintenance': 'Mode maintenance', 'options.inscriptions': 'Inscriptions en ligne', 'options.essai': 'Essai gratuit de 30 jours',
  'options.paiementParents': 'Paiement en ligne des parents', 'options.ia': 'Assistant IA', 'options.appParents': 'Application parents',
};

export const DEFAUT_MODELES: ModeleEmail[] = [
  { cle: 'bienvenue', nom: 'Bienvenue', quand: 'Compte d’école créé', objet: 'Bienvenue sur Franck School, {{ecole}}', variables: ['ecole', 'responsable', 'lien_activation'], modifieLe: '2026-11-28T17:42:00',
    corps: 'Bonjour {{responsable}},\n\nL’espace de {{ecole}} est prêt. Pour choisir votre mot de passe, ouvrez ce lien (valable 72 heures) :\n{{lien_activation}}\n\nL’équipe Franck School' },
  { cle: 'rappel_echeance', nom: 'Rappel d’échéance', quand: '15, 7 et 1 jour avant', objet: 'Votre abonnement expire le {{date_echeance}}', variables: ['ecole', 'responsable', 'date_echeance', 'montant'], modifieLe: '2026-11-12T10:05:00',
    corps: 'Bonjour {{responsable}},\n\nL’abonnement de {{ecole}} arrive à échéance le {{date_echeance}}. Montant du renouvellement : {{montant}} FCFA.\nVous pouvez payer par MTN MoMo ou Orange Money depuis votre espace.\n\nL’équipe Franck School' },
  { cle: 'recu_paiement', nom: 'Reçu de paiement', quand: 'Paiement confirmé', objet: 'Reçu {{numero}} – {{montant}} FCFA', variables: ['ecole', 'numero', 'montant', 'date_echeance'], modifieLe: '2026-12-02T09:30:00',
    corps: 'Bonjour,\n\nNous confirmons la réception de {{montant}} FCFA pour {{ecole}} (paiement {{numero}}).\nVotre abonnement court jusqu’au {{date_echeance}}. Le reçu est joint à ce message.\n\nL’équipe Franck School' },
  { cle: 'paiement_rejete', nom: 'Paiement rejeté', quand: 'Avec le motif', objet: 'Votre paiement {{numero}} n’a pas été validé', variables: ['ecole', 'numero', 'montant', 'motif'],
    corps: 'Bonjour,\n\nLe paiement {{numero}} de {{montant}} FCFA pour {{ecole}} n’a pas pu être validé.\nMotif : {{motif}}\n\nMerci de nous contacter ou de refaire le paiement.\n\nL’équipe Franck School' },
];

/** Valeurs d'exemple pour l'aperçu des modèles. */
export const EXEMPLES_VARIABLES: Record<string, string> = {
  ecole: 'Collège Bilingue Les Étoiles', responsable: 'M. Paul Mbarga', lien_activation: 'https://franckschool.cm/activer/••••••',
  date_echeance: '31/03/2027', montant: '142 500', numero: 'PAY-2026-0148', motif: 'Montant différent du montant attendu',
};
export const remplir = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (m, k) => EXEMPLES_VARIABLES[k] ?? m);

function defaut(): Parametres {
  return {
    general: { nom: 'Franck School', slogan: 'La gestion scolaire, simplement', raisonSociale: 'FRANCK SCHOOL SARL', niu: 'M092412345678Z', email: 'support@franckschool.cm', telephone: '+237 6 99 12 34 56', adresse: 'Bastos, rue 1.839, Yaoundé', site: 'www.franckschool.cm' },
    regional: { langue: 'Français', fuseau: 'Afrique/Douala (UTC+1)', formatDate: 'JJ/MM/AAAA', devise: 'Franc CFA (FCFA)' },
    regles: {
      financier: { email: true, sms: true, seuil: 'haute' },
      securite: { email: true, sms: true, seuil: 'haute' },
      technique: { email: true, sms: true, seuil: 'critique' },
      ia: { email: true, sms: false, seuil: 'haute' },
      commercial: { email: true, sms: false, seuil: 'normale' },
      systeme: { email: false, sms: false, seuil: 'info' },
    },
    expediteur: 'Franck School <noreply@franckschool.cm>',
    // La durée de session a été passée de 30 à 20 minutes hier (voir le journal)
    securite: { doubleSuper: true, doubleAdmins: true, tentatives: 5, inactivite: 20, longueurMdp: 10, renouvellement: 180 },
    conservation: { journaux: 60, connexions: 12, sauvegardes: 30, notifications: 24 },
    options: { maintenance: false, inscriptions: true, essai: true, paiementParents: true, ia: true, appParents: true },
    modeles: DEFAUT_MODELES,
    modifieLe: (() => { const d = maintenant(); d.setDate(d.getDate() - 1); d.setHours(17, 40, 0, 0); return d.toISOString(); })(),
    modifiePar: 'Franck Ebong',
  };
}

const CLE = 'fs.parametres';
const VERSION = 2;
export function lireParametres(): Parametres {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.parametres;
  } catch {
    /* stockage indisponible */
  }
  return defaut();
}
export function ecrireParametres(p: Parametres) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, parametres: p }));
  } catch {
    /* rien */
  }
}

/** Valeur d'un réglage par son chemin (« securite.tentatives »). */
export function valeur(p: Parametres, chemin: string): unknown {
  return chemin.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], p);
}
export function avecValeur(p: Parametres, chemin: string, v: unknown): Parametres {
  const [a, b] = chemin.split('.');
  if (!b) return { ...p, [a]: v } as Parametres;
  return { ...p, [a]: { ...(p[a as keyof Parametres] as object), [b]: v } } as Parametres;
}

/** Les chemins dont la valeur diffère (réglages simples ; les règles et modèles sont comparés à part). */
export const CHEMINS = Object.keys(LIBELLES);
export function differences(avant: Parametres, apres: Parametres): string[] {
  const d = CHEMINS.filter((c) => JSON.stringify(valeur(avant, c)) !== JSON.stringify(valeur(apres, c)));
  if (JSON.stringify(avant.regles) !== JSON.stringify(apres.regles)) d.push('regles');
  return d;
}

export function texteValeur(chemin: string, v: unknown): string {
  if (chemin === 'regles') return '—';
  if (chemin === 'general.logo') return v ? 'Nouveau logo' : 'Logo par défaut';
  if (typeof v === 'boolean') return v ? 'Activé' : 'Désactivé';
  if (chemin === 'securite.tentatives') return `${v} tentatives`;
  if (chemin === 'securite.inactivite') return `${v} minutes`;
  if (chemin === 'securite.longueurMdp') return `${v} caractères`;
  if (chemin === 'securite.renouvellement') return v ? `Tous les ${v} jours` : 'Jamais';
  if (chemin === 'conservation.journaux') return Number(v) % 12 === 0 ? `${Number(v) / 12} ans` : `${v} mois`;
  if (chemin === 'conservation.sauvegardes') return `${v} jours`;
  if (chemin.startsWith('conservation.')) return `${v} mois`;
  return String(v ?? '') || '(vide)';
}

/* ---------------------------------------------------------------------------
 * Intégrations (services extérieurs)
 * ------------------------------------------------------------------------- */
export type EtatIntegration = 'connectee' | 'erreur' | 'alerte';
export interface Integration {
  code: 'mtn_momo' | 'orange_money' | 'smtp' | 'sms' | 'stockage' | 'ia';
  nom: string;
  role: string;
  etat: EtatIntegration;
  etatTexte: string;
  mode?: 'Production' | 'Test';
  cle4?: string;
  lignes: [string, string, ('ok' | 'ko')?][];
  verifieeLe: string;
  credit?: number;
}

const ilYa = (min: number) => new Date(maintenant().getTime() - min * 60000).toISOString();
function integrationsDefaut(): Integration[] {
  return [
    { code: 'mtn_momo', nom: 'MTN Mobile Money', role: 'Paiement des abonnements', etat: 'connectee', etatTexte: 'Connectée', mode: 'Production', cle4: '7F2A', verifieeLe: ilYa(4),
      lignes: [['Dernier paiement reçu', '02/12 à 09:14'], ['Adresse de retour', 'api.franckschool.cm/mtn']] },
    { code: 'orange_money', nom: 'Orange Money', role: 'Paiement des abonnements', etat: 'connectee', etatTexte: 'Connectée', mode: 'Production', cle4: 'C019', verifieeLe: ilYa(4),
      lignes: [['Dernier paiement reçu', '01/12 à 11:02'], ['Adresse de retour', 'api.franckschool.cm/orange']] },
    { code: 'smtp', nom: 'Envoi d’e-mails', role: 'Serveur SMTP', etat: 'connectee', etatTexte: 'Connectée', cle4: 'k9Q2', verifieeLe: ilYa(6),
      lignes: [['Serveur', 'smtp.franckschool.cm:587'], ['Envoyés ce mois', '412 · 0 échec']] },
    { code: 'sms', nom: 'Envoi de SMS', role: 'Fournisseur local', etat: 'erreur', etatTexte: 'Crédit épuisé', cle4: '55D1', verifieeLe: ilYa(9), credit: 0,
      lignes: [['Crédit restant', '0 SMS', 'ko'], ['Dernier échec', 'aujourd’hui à 03:04', 'ko']] },
    { code: 'stockage', nom: 'Stockage des sauvegardes (hors serveur)', role: 'Backblaze B2 · offre gratuite', etat: 'alerte', etatTexte: 'Presque plein', cle4: 'Z7m0', verifieeLe: ilYa(12),
      lignes: [['Utilisé', '9,9 Go sur 10 Go gratuits (99 %)', 'ko'], ['Dernière copie réussie', 'hier à 03:00']] },
    { code: 'ia', nom: 'Fournisseur IA', role: 'DeepSeek · réglé dans « Intelligence artificielle »', etat: 'alerte', etatTexte: 'Lent', verifieeLe: ilYa(3),
      lignes: [['Temps de réponse', '24 s (3 s d’habitude)', 'ko'], ['Depuis', '07:25']] },
  ];
}
const CLE_I = 'fs.integrations';
export function lireIntegrations(): Integration[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE_I) ?? 'null');
    if (v && v.v === VERSION) return v.integrations;
  } catch {
    /* rien */
  }
  return integrationsDefaut();
}
export function ecrireIntegrations(l: Integration[]) {
  try {
    localStorage.setItem(CLE_I, JSON.stringify({ v: VERSION, integrations: l }));
  } catch {
    /* rien */
  }
}
