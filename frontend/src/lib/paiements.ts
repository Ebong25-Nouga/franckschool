/**
 * Paiements des abonnements des écoles (cahier Super Admin, section 6 ; audit BD v1.3, § 4.8).
 * Mêmes champs et mêmes statuts que la table `paiements_abonnements` ; l'historique de chaque
 * paiement correspond à `paiement_abonnement_evenements`.
 * En production : écrit par le serveur Laravel (confirmation dans une transaction SQL, référence
 * opérateur unique, messages de MTN et Orange enregistrés une seule fois).
 * Démonstration : stockage navigateur (clé « fs.paiements »).
 */
import { maintenant } from './horloge';

export type StatutPaiement = 'en_attente' | 'a_verifier' | 'confirme' | 'rejete' | 'echoue';
export type ModePaiement = 'mtn_momo' | 'orange_money' | 'virement' | 'especes' | 'autre';
export type TypePaiement = 'souscription' | 'renouvellement' | 'changement_formule';
export type RaisonVerification = 'montant_different' | 'justificatif_manquant' | 'reference_inconnue';

export interface EvenementPaiement { quand: string; evenement: string; detail: string; par?: string }
export interface Justificatif { nom: string; taille: number; envoyePar?: string }

export interface Paiement {
  numero: string;
  ecoleId: number;
  type: TypePaiement;
  formule: string;
  dureeMois: number;
  periodeDebut: string;
  periodeFin: string;
  montantAttendu: number;
  montant: number;
  mode: ModePaiement;
  referenceExterne: string;
  telephonePayeur?: string;
  datePaiement: string;
  statut: StatutPaiement;
  raisonVerification?: RaisonVerification;
  raisonEchec?: string;
  justificatif?: Justificatif;
  source: 'operateur' | 'manuel';
  saisiPar?: string;
  traitePar?: string;
  traiteLe?: string;
  motifTraitement?: string;
  recuEnvoyeLe?: string;
  evenements: EvenementPaiement[];
}

const CLE = 'fs.paiements';
const VERSION = 1;

export const MODES: Record<ModePaiement, { label: string; court: string; sigle: string; teinte: string }> = {
  mtn_momo: { label: 'MTN Mobile Money', court: 'MTN MoMo', sigle: 'MTN', teinte: 'bg-[#FFCC00] text-[#1a1a1a]' },
  orange_money: { label: 'Orange Money', court: 'Orange Money', sigle: 'OM', teinte: 'bg-[#FF7900] text-white' },
  virement: { label: 'Virement bancaire', court: 'Virement', sigle: 'VIR', teinte: 'bg-brand-100 text-brand-800' },
  especes: { label: 'Espèces', court: 'Espèces', sigle: 'ESP', teinte: 'bg-valide-50 text-valide-700' },
  autre: { label: 'Autre', court: 'Autre', sigle: '···', teinte: 'bg-papier-2 text-encre-doux' },
};
export const TYPES: Record<TypePaiement, string> = { souscription: 'Abonnement', renouvellement: 'Renouvellement', changement_formule: 'Changement de formule' };
export const RAISONS: Record<RaisonVerification, string> = {
  montant_different: 'montant différent',
  justificatif_manquant: 'justificatif manquant',
  reference_inconnue: 'référence inconnue',
};

const iso = (y: number, m: number, d: number, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi).toISOString();
const fin = (y: number, m: number, d: number) => iso(y, m, d);

/** Historique de démonstration : cohérent avec les abonnements et les écoles de la démo. */
function exemples(): Paiement[] {
  type Brut = Omit<Paiement, 'numero' | 'evenements' | 'source'> & { source?: Paiement['source']; evenements?: EvenementPaiement[] };
  const ok = (ecoleId: number, formule: string, dureeMois: number, montant: number, mode: ModePaiement, date: string, debut: string, periodeFin: string, ref: string, type: TypePaiement = 'renouvellement'): Brut => ({
    ecoleId, type, formule, dureeMois, periodeDebut: debut, periodeFin, montantAttendu: montant, montant, mode, referenceExterne: ref, datePaiement: date, statut: 'confirme',
    source: mode === 'especes' || mode === 'virement' ? 'manuel' : 'operateur',
    traitePar: mode === 'especes' || mode === 'virement' ? 'Franck Ebong' : undefined, traiteLe: date, recuEnvoyeLe: date,
    motifTraitement: mode === 'especes' ? 'Remis à Franck School, reçu signé' : mode === 'virement' ? 'Virement reçu sur le compte de Franck School' : undefined,
    telephonePayeur: mode === 'mtn_momo' || mode === 'orange_money' ? '+237 6 •• •• •• ' + String(10 + ecoleId * 7).slice(-2) : undefined,
  });
  const bruts: Brut[] = [
    // École Les Bourgeons (Essentiel, au mois) — janvier à octobre
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((m) => ok(5, 'Essentiel', 1, 25000, m % 3 === 0 ? 'orange_money' : 'mtn_momo', iso(2026, m, m === 1 ? 12 : 1, 9, 10 + m), iso(2026, m, 1), fin(2026, m + 1, 0), `MP2026${String(m).padStart(2, '0')}01.BG${m}`, m === 1 ? 'souscription' : 'renouvellement')),
    // Institut Saint-Joseph (Premium, devis annuel)
    ok(2, 'Premium', 12, 1020000, 'virement', iso(2026, 1, 28, 15, 5), iso(2026, 2, 1), fin(2027, 1, 31), 'VIR-SGC-204417'),
    // Groupe Scolaire Horizon (Essentiel)
    ok(6, 'Essentiel', 3, 71250, 'mtn_momo', iso(2026, 2, 3, 10, 40), iso(2026, 2, 3), fin(2026, 5, 2), 'MP260203.1040.H01', 'souscription'),
    ok(6, 'Essentiel', 1, 25000, 'orange_money', iso(2026, 5, 3, 8, 12), iso(2026, 5, 3), fin(2026, 5, 31), 'OM-7712009834'),
    ok(6, 'Essentiel', 6, 135000, 'especes', iso(2026, 6, 1, 11, 0), iso(2026, 6, 1), fin(2026, 11, 30), 'REÇU-0041'),
    // Collège Bilingue Les Étoiles (Établissement)
    ok(1, 'Établissement', 1, 50000, 'orange_money', iso(2026, 9, 2, 10, 30), iso(2026, 9, 2), fin(2026, 9, 30), 'OM-8802113457', 'souscription'),
    ok(1, 'Établissement', 3, 142500, 'mtn_momo', iso(2026, 10, 1, 9, 2), iso(2026, 10, 1), fin(2026, 12, 31), 'MP261001.0902.E2'),
    // Complexe Scolaire La Réussite (Établissement, au mois)
    ok(3, 'Établissement', 1, 50000, 'mtn_momo', iso(2026, 9, 10, 14, 20), iso(2026, 9, 10), fin(2026, 10, 9), 'MP260910.1420.R1', 'souscription'),
    ok(3, 'Établissement', 1, 50000, 'orange_money', iso(2026, 10, 16, 8, 45), iso(2026, 10, 16), fin(2026, 11, 15), 'OM-8790244100'),
    ok(3, 'Établissement', 1, 50000, 'orange_money', iso(2026, 11, 16, 11, 2), iso(2026, 11, 16), fin(2026, 12, 15), 'OM-8813402291'),
    // Paiements perdus
    { ...ok(6, 'Essentiel', 1, 25000, 'mtn_momo', iso(2026, 4, 30, 19, 5), iso(2026, 5, 3), fin(2026, 5, 31), 'MP260430.1905.H02'), statut: 'echoue', raisonEchec: 'Délai dépassé : le payeur n’a pas validé', traitePar: undefined, recuEnvoyeLe: undefined },
    { ...ok(5, 'Essentiel', 1, 25000, 'virement', iso(2026, 11, 26, 17, 30), iso(2026, 11, 1), fin(2026, 11, 30), 'VIR-UBA-55120'), statut: 'rejete', motifTraitement: 'Référence introuvable sur le relevé du compte', recuEnvoyeLe: undefined, justificatif: { nom: 'ordre-virement-bourgeons.jpg', taille: 412000, envoyePar: 'Mrs Grace Ndi' } },
    // En cours (cohérent avec les renouvellements en attente des abonnements)
    {
      ecoleId: 6, type: 'renouvellement', formule: 'Essentiel', dureeMois: 3, periodeDebut: iso(2026, 12, 1), periodeFin: fin(2027, 2, 28), montantAttendu: 71250, montant: 71250,
      mode: 'mtn_momo', referenceExterne: 'MP261201.0825.77C1', telephonePayeur: '+237 6 94 •• •• 03', datePaiement: iso(2026, 12, 1, 8, 25), statut: 'echoue', raisonEchec: 'Solde insuffisant', source: 'operateur',
    },
    {
      ecoleId: 2, type: 'renouvellement', formule: 'Premium', dureeMois: 12, periodeDebut: iso(2027, 2, 1), periodeFin: fin(2028, 1, 31), montantAttendu: 1020000, montant: 1020000,
      mode: 'especes', referenceExterne: 'REÇU-0092', datePaiement: iso(2026, 11, 30, 15, 12), statut: 'en_attente', source: 'manuel', saisiPar: 'Franck Ebong',
      evenements: [
        { quand: iso(2026, 11, 30, 15, 12), evenement: 'Enregistré', detail: 'Remise en espèces annoncée par l’école, reçu n° REÇU-0092 à récupérer', par: 'Franck Ebong' },
      ],
    },
    {
      ecoleId: 4, type: 'souscription', formule: 'Établissement', dureeMois: 1, periodeDebut: iso(2026, 12, 21), periodeFin: fin(2027, 1, 20), montantAttendu: 50000, montant: 50000,
      mode: 'virement', referenceExterne: 'VIR-AFB-118842', datePaiement: iso(2026, 12, 1, 16, 40), statut: 'a_verifier', raisonVerification: 'justificatif_manquant', source: 'operateur',
      evenements: [
        { quand: iso(2026, 12, 1, 16, 40), evenement: 'Reçu', detail: 'Avis de virement reçu de la banque' },
        { quand: iso(2026, 12, 1, 16, 40), evenement: 'Rattaché', detail: 'Rattaché à la conversion de l’essai (Établissement · 1 mois)' },
        { quand: iso(2026, 12, 1, 16, 41), evenement: 'Mis à vérifier', detail: 'Justificatif manquant : l’ordre de virement n’a pas été envoyé' },
      ],
    },
    {
      ecoleId: 1, type: 'renouvellement', formule: 'Établissement', dureeMois: 3, periodeDebut: iso(2027, 1, 1), periodeFin: fin(2027, 3, 31), montantAttendu: 142500, montant: 140000,
      mode: 'mtn_momo', referenceExterne: 'MP261202.0914.A3F2', telephonePayeur: '+237 6 77 •• •• 56', datePaiement: iso(2026, 12, 2, 9, 14), statut: 'a_verifier', raisonVerification: 'montant_different', source: 'operateur',
      justificatif: { nom: 'capture-momo-0912.pdf', taille: 188000, envoyePar: 'M. Paul Mbarga' },
      evenements: [
        { quand: iso(2026, 12, 2, 9, 14), evenement: 'Reçu', detail: 'Notification MTN reçue, signature vérifiée' },
        { quand: iso(2026, 12, 2, 9, 14), evenement: 'Rattaché', detail: 'Rattaché au renouvellement en attente (Établissement · 3 mois)' },
        { quand: iso(2026, 12, 2, 9, 14), evenement: 'Mis à vérifier', detail: 'Montant différent : attendu 142 500 FCFA, reçu 140 000 FCFA' },
        { quand: iso(2026, 12, 2, 9, 20), evenement: 'Justificatif ajouté', detail: 'capture-momo-0912.pdf, envoyé par l’école' },
      ],
    },
  ];
  return bruts
    .sort((a, b) => a.datePaiement.localeCompare(b.datePaiement))
    .map((b, i) => ({
      ...b,
      source: b.source ?? 'operateur',
      numero: `PAY-2026-${String(i + 1).padStart(4, '0')}`,
      evenements: b.evenements ?? evenementsParDefaut({ ...b, source: b.source ?? 'operateur' }),
    }))
    .reverse();
}

function evenementsParDefaut(p: Omit<Paiement, 'numero' | 'evenements'>): EvenementPaiement[] {
  const l: EvenementPaiement[] = [];
  const operateur = p.mode === 'mtn_momo' ? 'MTN' : p.mode === 'orange_money' ? 'Orange' : null;
  l.push({ quand: p.datePaiement, evenement: 'Reçu', detail: operateur ? `Notification ${operateur} reçue, signature vérifiée` : 'Paiement enregistré par le Super Admin', par: operateur ? undefined : p.traitePar });
  if (p.statut === 'confirme') {
    l.push({ quand: p.datePaiement, evenement: 'Confirmé', detail: operateur ? 'Montant conforme : confirmé automatiquement' : p.motifTraitement ?? 'Confirmé', par: operateur ? undefined : p.traitePar });
    l.push({ quand: p.datePaiement, evenement: 'Reçu envoyé', detail: 'Reçu envoyé au responsable de l’école' });
  }
  if (p.statut === 'echoue') l.push({ quand: p.datePaiement, evenement: 'Échoué', detail: p.raisonEchec ?? 'Paiement non abouti' });
  if (p.statut === 'rejete') l.push({ quand: p.datePaiement, evenement: 'Rejeté', detail: p.motifTraitement ?? 'Rejeté', par: 'Franck Ebong' });
  return l.reverse();
}

export function lirePaiements(): Paiement[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.paiements;
  } catch {
    /* stockage indisponible */
  }
  return exemples();
}

export function ecrirePaiements(p: Paiement[]) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, paiements: p }));
  } catch {
    /* rien */
  }
  // Prévient le menu (pastille « à vérifier »)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('fs:compteurs'));
}

/** Nombre de paiements à vérifier (pastille du menu). */
export const nombreAVerifier = () => lirePaiements().filter((p) => p.statut === 'a_verifier').length;

/** Numéro suivant, sans trou (en production : table `compteurs`). */
export function numeroSuivant(liste: Paiement[]) {
  const an = maintenant().getFullYear();
  const max = liste.filter((p) => p.numero.startsWith(`PAY-${an}-`)).reduce((m, p) => Math.max(m, Number(p.numero.slice(-4))), 0);
  return `PAY-${an}-${String(max + 1).padStart(4, '0')}`;
}

/** Une même référence ne peut être utilisée qu'une fois par moyen de paiement (UNIQUE (mode, reference_externe)). */
export const normaliserReference = (r: string) => r.trim().toUpperCase().replace(/\s+/g, '');
export function referenceUtilisee(liste: Paiement[], mode: ModePaiement, ref: string, sauf?: string) {
  const r = normaliserReference(ref);
  return !!r && liste.some((p) => p.numero !== sauf && p.mode === mode && normaliserReference(p.referenceExterne) === r);
}
