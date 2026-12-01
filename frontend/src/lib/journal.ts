/**
 * Journal d'activités de la plateforme (cahier Super Admin, section 9).
 * En production : table journal_activites, écrite par le serveur Laravel, jamais modifiable ni supprimable.
 * Démonstration : stockage navigateur (clé « fs.journal ») ; exemples + vraies actions faites dans les pages.
 * Ne jamais y mettre de mot de passe, clé ou jeton.
 */
import { maintenant } from './horloge';

export type Categorie = 'connexion' | 'etablissement' | 'utilisateur' | 'demande' | 'paiement' | 'securite' | 'ia' | 'parametre';
export interface Evenement {
  id: string;
  quand: string; // ISO
  auteur: string;
  role: string;
  ecole: string;
  categorie: Categorie;
  action: string;
  detail: string;
  sensible?: boolean;
  infos?: [string, string][];
  lies?: string[];
}

const CLE = 'fs.journal';
const VERSION = 1;

const il = (jours: number, h: number, m: number, s = 0) => {
  const d = maintenant();
  d.setDate(d.getDate() - jours);
  d.setHours(h, m, s, 0);
  return d.toISOString();
};

function exemples(): Evenement[] {
  const SA = ['Super Administrateur', 'Plateforme'] as const;
  const e = (j: number, h: number, m: number, auteur: string, role: string, ecole: string, categorie: Categorie, action: string, detail: string, extra: Partial<Evenement> = {}): Evenement => ({
    id: '', quand: il(j, h, m, (h * 7 + m) % 60), auteur, role, ecole, categorie, action, detail, ...extra,
  });
  const liste: Evenement[] = [
    e(0, 9, 12, 'Nadine Ekotto', 'Secrétaire', 'Collège Bilingue Les Étoiles', 'paiement', 'Encaissement', '50 000 FCFA · MTN MoMo · TR-000482', { infos: [['Élève', 'NANA Linda · 3ème A'], ['Reçu', 'REC-2026-0482'], ['Appareil', 'Ordinateur · Chrome · Windows']] }),
    e(0, 8, 59, 'Admin S.-J.', 'Administrateur', 'Institut Saint-Joseph', 'paiement', 'Clôture de caisse', 'Écart espèces : 0 FCFA', { infos: [['Total du jour', '412 500 FCFA'], ['Espèces', '137 500 FCFA'], ['Mobile Money', '275 000 FCFA']] }),
    e(0, 8, 47, 'Inconnu', 'Non connecté', 'Institut Saint-Joseph', 'securite', 'Échecs de connexion', '5 essais sur « direction@saintjoseph.cm » · compte bloqué 15 min', {
      sensible: true,
      infos: [['Objet', 'Compte « direction@saintjoseph.cm »'], ['Résultat', 'Compte bloqué 15 minutes'], ['Adresse IP', '102.244.xx.18 · Douala'], ['Appareil', 'Ordinateur · Chrome 131 · Windows'], ['Tentatives', '5 en 3 minutes']],
      lies: ['08:52 · Compte débloqué automatiquement', '09:05 · Connexion réussie (même appareil)'],
    }),
    e(0, 8, 31, 'Secrétaire R.', 'Secrétaire', 'Complexe Scolaire La Réussite', 'utilisateur', 'Compte désactivé', 'Compte « Secrétaire 3 »', { sensible: true, infos: [['Motif', 'Départ de l’employée'], ['Droits retirés', 'Caisse, inscriptions']] }),
    e(0, 7, 58, 'M. Essomba', 'Enseignant', 'Collège Bilingue Les Étoiles', 'connexion', 'Connexion', 'Téléphone Android · Yaoundé', { infos: [['Adresse IP', '41.202.xx.77 · Yaoundé'], ['Appareil', 'Téléphone · Chrome · Android']] }),
    e(0, 7, 40, 'Admin S.-J.', 'Administrateur', 'Institut Saint-Joseph', 'connexion', 'Connexion', 'Ordinateur · Douala'),
    e(0, 7, 22, 'Nadine Ekotto', 'Secrétaire', 'Collège Bilingue Les Étoiles', 'connexion', 'Connexion', 'Ordinateur · Yaoundé'),
    e(1, 18, 2, ...SA, 'École Les Bourgeons', 'etablissement', 'Établissement suspendu', 'Motif : abonnement impayé depuis le 31/10', { sensible: true }),
    e(1, 17, 40, ...SA, 'Plateforme', 'parametre', 'Paramètre modifié', 'Durée de session : 30 → 20 minutes', { sensible: true, infos: [['Avant', '30 minutes'], ['Après', '20 minutes']] }),
    e(1, 16, 15, 'M. Fotso', 'Secrétaire', 'Institut Saint-Joseph', 'ia', 'Demande à l’IA', 'Lister les élèves de 4ème B en retard de paiement · confirmée'),
    e(1, 11, 5, 'Mme Ngo Bassa', 'Secrétaire', 'Institut Saint-Joseph', 'utilisateur', 'Élève inscrit', 'MBARGA Junior · 6ème B · matricule SJ-26-0412'),
    e(1, 10, 30, 'M. ESSOMBA', 'Enseignant', 'Collège Bilingue Les Étoiles', 'utilisateur', 'Notes soumises', 'Mathématiques · 3ème A · Séquence 2'),
    e(2, 15, 20, 'Admin Étoiles', 'Administrateur', 'Collège Bilingue Les Étoiles', 'utilisateur', 'Droits modifiés', 'Secrétaire « Nadine Ekotto » : + remboursements', { sensible: true, infos: [['Avant', 'Caisse, inscriptions'], ['Après', 'Caisse, inscriptions, remboursements']] }),
    e(2, 9, 0, 'Nadine Ekotto', 'Secrétaire', 'Collège Bilingue Les Étoiles', 'paiement', 'Demande de remboursement', '25 000 FCFA · NANA Linda'),
    e(3, 14, 10, ...SA, 'Lycée Privé Excellence', 'paiement', 'Abonnement payé', '50 000 FCFA · Orange Money · décembre 2026'),
    e(4, 9, 10, ...SA, 'Lycée Privé Saint-Paul', 'demande', 'Demande mise en examen', 'DEM-0009 · en attente de l’autorisation d’ouverture'),
    e(6, 22, 14, 'Inconnu', 'Non connecté', 'Plateforme', 'securite', 'Connexion inhabituelle bloquée', 'Compte Super Administrateur · nouvel appareil hors Cameroun', { sensible: true, infos: [['Adresse IP', '185.220.xx.4 · étranger'], ['Résultat', 'Code de vérification demandé, non fourni']] }),
    e(11, 10, 0, ...SA, 'Lycée Privé Excellence', 'demande', 'Demande acceptée', 'DEM-0008 → espace ETB-0004 créé · essai 30 jours', { sensible: true }),
    e(12, 16, 20, ...SA, 'Institut Saint-Joseph', 'ia', 'Quota IA modifié', '12 / jour → 15 / jour'),
    e(18, 15, 20, ...SA, 'École Le Bon Départ', 'demande', 'Demande rejetée', 'DEM-0007 · Autorisation d’ouverture manquante', { sensible: true }),
  ];
  return liste.map((x, i) => ({ ...x, id: `EVT-${String(120140 - i).padStart(6, '0')}` }));
}

function lire(): Evenement[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.evenements;
  } catch {
    /* stockage indisponible */
  }
  return exemples();
}

export function evenementsJournal(): Evenement[] {
  return lire().sort((a, b) => b.quand.localeCompare(a.quand));
}

/** Ajoute une ligne au journal. Ignore un doublon exact dans les 3 secondes (double rendu en développement). */
export function noterJournal(e: Omit<Evenement, 'id' | 'quand' | 'auteur' | 'role'> & Partial<Pick<Evenement, 'auteur' | 'role'>>) {
  const liste = lire();
  const quand = maintenant().toISOString();
  const recent = liste.find((x) => x.action === e.action && x.detail === e.detail && Math.abs(new Date(x.quand).getTime() - new Date(quand).getTime()) < 3000);
  if (recent) return;
  const max = Math.max(120140, ...liste.map((x) => Number(x.id.slice(4)) || 0));
  liste.push({ auteur: 'Super Administrateur', role: 'Plateforme', ...e, id: `EVT-${String(max + 1).padStart(6, '0')}`, quand });
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, evenements: liste }));
  } catch {
    /* rien */
  }
}
