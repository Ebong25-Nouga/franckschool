/**
 * Centre de sécurité de la plateforme (cahier Super Admin, section 8 ; maquette validée le 03/12).
 * En production :
 *  - evenements_securite : écrite par Laravel (connexions, limites, changements de droits, anomalies), en ajout seul ;
 *    seuls l'état, la note et les actions faites peuvent s'ajouter ;
 *  - adresses_bloquees : lue par un middleware avant chaque requête (en cache) ;
 *  - bloquer un compte passe par le statut de l'utilisateur ; fermer les sessions et révoquer les jetons
 *    suppriment des lignes de sessions et personal_access_tokens.
 * Démonstration : stockage navigateur (clé « fs.securite »), relié aux comptes de « Administrateurs d'écoles ».
 */
import { etablissements } from '../data/demo';
import { ecrireAdministrateurs, lireAdministrateurs, type Administrateur } from './administrateurs';
import { lireCompte } from './compte';
import { maintenant } from './horloge';
import { noterJournal } from './journal';
import { MOI } from './notifications';
import { lireIntegrations } from './parametres';

export type TypeEvenement = 'echecs' | 'robot' | 'suspecte' | 'droits' | 'anomalie';
export type GraviteEv = 'critique' | 'haute' | 'normale';
export type EtatEv = 'a_verifier' | 'vu' | 'traite' | 'auto';
export interface ActionFaite { quand: string; par: string; texte: string }
export interface EvenementSecurite {
  id: string;
  type: TypeEvenement;
  gravite: GraviteEv;
  etat: EtatEv;
  quand: string;
  titre: string;
  detail: string;
  compte: string; // e-mail, ou « Inconnu »
  nom?: string;
  ecole: string;
  ip: string;
  lieu: string;
  appareil: string;
  appareilNouveau?: boolean;
  essais?: [string, string][];
  habitude?: string;
  sessions?: number;
  jetons?: number;
  actions: ActionFaite[];
  note?: string;
}
export interface AdresseBloquee { ip: string; auto: boolean; motif: string; par: string; debut: string; fin: string | null; lieu: string; debloqueeLe?: string; debloqueePar?: string }
interface Etat { evenements: EvenementSecurite[]; adresses: AdresseBloquee[]; rappels: Record<string, string> }

export const TYPES_EV: Record<TypeEvenement, string> = { echecs: 'Échecs répétés', robot: 'Robot bloqué', suspecte: 'Connexion suspecte', droits: 'Changement de droits', anomalie: 'Anomalie' };
export const GRAVITES_EV: Record<GraviteEv, string> = { critique: 'Critique', haute: 'Haute', normale: 'Normale' };
export const ETATS_EV: Record<EtatEv, string> = { a_verifier: 'À vérifier', vu: 'Vu', traite: 'Traité', auto: 'Bloqué auto' };
export const DUREES = [{ v: 1, l: '1 h' }, { v: 24, l: '24 h' }, { v: 24 * 7, l: '7 jours' }, { v: 0, l: 'Toujours' }] as const;

const CLE = 'fs.securite';
const VERSION = 1;
const il = (j: number, h: number, m: number) => {
  const d = maintenant();
  d.setDate(d.getDate() - j);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const dans = (heures: number, depuis = maintenant()) => new Date(depuis.getTime() + heures * 3600000).toISOString();

function defaut(): Etat {
  const ev = (x: Omit<EvenementSecurite, 'actions'> & { actions?: ActionFaite[] }): EvenementSecurite => ({ actions: [], ...x });
  const SJ = 'Institut Saint-Joseph';
  const ET = 'Collège Bilingue Les Étoiles';
  return {
    evenements: [
      ev({ id: 'SEC-0218', type: 'echecs', gravite: 'haute', etat: 'a_verifier', quand: il(0, 8, 47), titre: '5 essais en 3 min', detail: 'Compte bloqué 15 min, débloqué seul à 08:52',
        compte: 'direction@saintjoseph.cm', nom: 'Sœur Marie Ngo Nkot', ecole: SJ, ip: '102.244.87.31', lieu: 'Douala', appareil: 'Android · Chrome', appareilNouveau: true,
        essais: [['08:44', 'Mauvais mot de passe'], ['08:45', 'Mauvais mot de passe'], ['08:45', 'Mauvais mot de passe'], ['08:46', 'Mauvais mot de passe'], ['08:47', 'Mauvais mot de passe → compte bloqué 15 min']],
        habitude: 'Yaoundé et Douala, Windows · Chrome, entre 7 h et 18 h. Dernière connexion réussie hier à 17:02.', sessions: 2, jetons: 1 }),
      ev({ id: 'SEC-0217', type: 'suspecte', gravite: 'normale', etat: 'a_verifier', quand: il(0, 2, 13), titre: 'Connexion depuis un nouveau pays', detail: 'Lagos (Nigeria), à 02:13 · code de vérification non demandé (pas de double vérification)',
        compte: 'a.essomba@saintjoseph.cm', nom: 'M. Alain Essomba', ecole: SJ, ip: '197.210.54.12', lieu: 'Lagos (Nigeria)', appareil: 'Windows · Edge', appareilNouveau: true,
        essais: [['02:13', 'Connexion réussie']], habitude: 'Douala, Android · Chrome, en journée. Compte activé il y a 5 jours.', sessions: 1, jetons: 0 }),
      ev({ id: 'SEC-0216', type: 'robot', gravite: 'haute', etat: 'auto', quand: il(0, 6, 12), titre: '214 essais en 10 min', detail: '38 adresses e-mail différentes · adresse bloquée 24 h',
        compte: 'Inconnu', ecole: 'Plateforme', ip: '45.155.205.88', lieu: 'Pays-Bas', appareil: 'Script automatique',
        actions: [{ quand: il(0, 6, 12), par: 'Automatique', texte: 'Adresse bloquée 24 h (limite de débit dépassée)' }] }),
      ev({ id: 'SEC-0215', type: 'droits', gravite: 'normale', etat: 'vu', quand: il(1, 16, 30), titre: 'Nadine Ekotto peut décider des remboursements', detail: 'Droit donné par Jean-Pierre Manga (administrateur)',
        compte: 'admin@etoiles.cm', nom: 'Jean-Pierre Manga', ecole: ET, ip: '41.202.10.77', lieu: 'Yaoundé', appareil: 'Windows · Chrome' }),
      ev({ id: 'SEC-0214', type: 'echecs', gravite: 'normale', etat: 'traite', quand: il(2, 7, 58), titre: '3 essais en 1 min', detail: 'Mot de passe oublié, lien demandé ensuite',
        compte: 'p.mbarga@lesetoiles.cm', nom: 'M. Paul Mbarga', ecole: ET, ip: '102.244.12.40', lieu: 'Yaoundé', appareil: 'Android · Chrome',
        note: 'Le fondateur avait oublié son mot de passe ; il l’a changé par le lien.', actions: [{ quand: il(2, 9, 10), par: MOI, texte: 'Marqué vérifié' }] }),
      ev({ id: 'SEC-0213', type: 'droits', gravite: 'haute', etat: 'traite', quand: il(4, 10, 2), titre: 'Compte de M. Jean Fotso suspendu', detail: 'Connexions suspectes · en attente de vérification',
        compte: 'lareussite@gmail.com', nom: 'M. Jean Fotso', ecole: 'Complexe Scolaire La Réussite', ip: '41.202.219.20', lieu: 'Yaoundé', appareil: 'Windows · Chrome', note: 'Suspendu par le Super Admin.' }),
      ev({ id: 'SEC-0212', type: 'suspecte', gravite: 'critique', etat: 'traite', quand: il(6, 22, 14), titre: 'Nouvel appareil hors du Cameroun', detail: 'Mot de passe correct, code de vérification non fourni',
        compte: 'super@franckschool.cm', nom: 'Franck Ebong', ecole: 'Plateforme', ip: '185.220.101.4', lieu: 'Francfort (Allemagne)', appareil: 'Linux · Chrome', appareilNouveau: true,
        essais: [['22:13', 'Mot de passe correct, code demandé'], ['22:14', 'Code non fourni → bloquée']],
        note: 'Ce n’était pas moi. Mot de passe changé, adresse bloquée.', actions: [{ quand: il(6, 22, 31), par: MOI, texte: 'Adresse 185.220.101.4 bloquée (toujours)' }, { quand: il(6, 22, 33), par: MOI, texte: 'Marqué vérifié' }] }),
      ev({ id: 'SEC-0211', type: 'anomalie', gravite: 'normale', etat: 'traite', quand: il(7, 11, 5), titre: '842 fiches élèves exportées en 2 min', detail: 'D’habitude moins de 50 par jour',
        compte: 'paul.b@etoiles.cm', nom: 'Paul Biyong', ecole: ET, ip: '41.202.10.77', lieu: 'Yaoundé', appareil: 'Windows · Firefox', note: 'Export demandé par la direction pour la rentrée.' }),
      ev({ id: 'SEC-0210', type: 'echecs', gravite: 'haute', etat: 'auto', quand: il(4, 3, 40), titre: '30 échecs en 1 h', detail: '12 comptes essayés · adresse bloquée 7 jours',
        compte: 'Inconnu', ecole: 'Plateforme', ip: '196.202.3.15', lieu: 'Kinshasa (RDC)', appareil: 'Script automatique',
        actions: [{ quand: il(4, 3, 40), par: 'Automatique', texte: 'Adresse bloquée 7 jours (30 échecs)' }] }),
    ],
    adresses: [
      { ip: '45.155.205.88', auto: true, motif: 'Robot : 214 essais en 10 min', par: 'Automatique', debut: il(0, 6, 12), fin: dans(24, new Date(il(0, 6, 12))), lieu: 'Pays-Bas' },
      { ip: '185.220.101.4', auto: false, motif: 'Tentative sur le compte Super Admin', par: MOI, debut: il(6, 22, 31), fin: null, lieu: 'Francfort (Allemagne)' },
      { ip: '196.202.3.15', auto: true, motif: '30 échecs sur 12 comptes', par: 'Automatique', debut: il(4, 3, 40), fin: dans(24 * 7, new Date(il(4, 3, 40))), lieu: 'Kinshasa (RDC)' },
    ],
    rappels: {},
  };
}

function lire(): Etat {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v.etat;
  } catch {
    /* stockage indisponible */
  }
  return defaut();
}
function ecrire(e: Etat) {
  try {
    localStorage.setItem(CLE, JSON.stringify({ v: VERSION, etat: e }));
  } catch {
    /* rien */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('fs:compteurs'));
}
const noter = (ecole: string, action: string, detail: string) => noterJournal({ ecole, categorie: 'securite', action, detail, sensible: true });

/* ------------------------------ Lecture ------------------------------ */
export function lireSecurite() {
  return lire();
}
export const trierEvenements = (l: EvenementSecurite[]) => [...l].sort((a, b) => b.quand.localeCompare(a.quand));
export const nombreAVerifierSecurite = () => lire().evenements.filter((e) => e.etat === 'a_verifier').length;
export const masquerIp = (ip: string) => (ip.includes('.') ? ip.split('.').slice(0, 3).join('.') + '.xx' : ip);
export const ipValide = (ip: string) => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip.trim());
export const actives = (l: AdresseBloquee[]) => l.filter((a) => !a.debloqueeLe && (!a.fin || new Date(a.fin) > maintenant()));
export const ecoles = () => ['Plateforme', ...etablissements.map((e) => e.nom)];

/** Personnes légitimes vues sur une adresse cette semaine (démonstration ; en production : historique_connexions). */
const LEGITIMES: Record<string, { n: number; ecole: string }> = {
  '102.244.87.31': { n: 2, ecole: 'Saint-Joseph' },
  '41.202.10.77': { n: 6, ecole: 'Les Étoiles' },
};
export const legitimes = (ip: string) => LEGITIMES[ip.trim()];

/** Double vérification des comptes à privilèges : Super Admin + administrateurs d'écoles. */
export function doubleVerification() {
  const admins = lireAdministrateurs();
  const avec = admins.filter((a) => a.deuxFA);
  const sans = admins.filter((a) => !a.deuxFA);
  const ecole = (a: Administrateur) => etablissements.find((e) => e.id === a.ecoleId)?.nom ?? 'École';
  return {
    superOk: !!lireCompte().double.activeeLe,
    admins: admins.length,
    adminsOk: avec.length,
    total: admins.length + 1,
    ok: avec.length + 1,
    sans: sans.map((a) => ({ id: a.id, nom: a.nom, email: a.email, ecole: ecole(a), statut: a.statut })),
  };
}

export interface Protection { ok: boolean; titre: string; detail: string; lien?: { label: string; to: string } }
export function protections(): Protection[] {
  const e = lire();
  const smtp = lireIntegrations().find((i) => i.code === 'smtp');
  const smtpAncienne = smtp?.cle4 === 'k9Q2'; // clé de départ, créée il y a 14 mois
  const robots = e.evenements.filter((x) => x.type === 'robot' && new Date(x.quand).toDateString() === maintenant().toDateString()).length;
  return [
    { ok: true, titre: 'HTTPS partout', detail: 'Certificat valable jusqu’au 02/03/2027, renouvelé seul' },
    { ok: true, titre: 'Limite des tentatives', detail: '5 essais puis blocage 15 min · 30 échecs = adresse bloquée 7 jours' },
    { ok: true, titre: 'Limite de débit', detail: `60 requêtes par minute et par adresse${robots ? ` · ${robots} robot arrêté aujourd’hui` : ''}` },
    { ok: true, titre: 'Injections, XSS, CSRF', detail: 'Protections de Laravel actives · aucune tentative passée (30 j)' },
    { ok: true, titre: 'Isolation des écoles', detail: 'Vérifiée à chaque requête · 4 accès refusés (30 j), tous des liens d’une autre école' },
    { ok: true, titre: 'Secrets chiffrés', detail: 'Clés des services jamais affichées, mot de passe haché' },
    smtpAncienne
      ? { ok: false, titre: 'Clé SMTP ancienne', detail: 'Créée il y a 14 mois · à remplacer (conseillé : tous les 12 mois)', lien: { label: 'Remplacer', to: '/plateforme/parametres?rubrique=integrations' } }
      : { ok: true, titre: 'Clé SMTP', detail: 'Remplacée récemment' },
    { ok: true, titre: 'Mode débogage', detail: 'Désactivé en production' },
  ];
}

/* ------------------------------ Actions ------------------------------ */
function surEvenement(id: string, f: (ev: EvenementSecurite, e: Etat) => void) {
  const e = lire();
  const ev = e.evenements.find((x) => x.id === id);
  if (!ev) return;
  f(ev, e);
  ecrire(e);
}
const ajouter = (ev: EvenementSecurite, texte: string) => ev.actions.push({ quand: maintenant().toISOString(), par: MOI, texte });

/** Renvoie une erreur ou null. */
export function bloquerIp(o: { ip: string; heures: number; motif: string; lieu?: string; evenement?: string }): string | null {
  const ip = o.ip.trim();
  if (!ipValide(ip)) return 'Adresse IP non valable (ex. : 102.244.87.31).';
  const e = lire();
  if (actives(e.adresses).some((a) => a.ip === ip)) return 'Cette adresse est déjà bloquée.';
  const ev = o.evenement ? e.evenements.find((x) => x.id === o.evenement) : undefined;
  e.adresses.unshift({ ip, auto: false, motif: o.motif, par: MOI, debut: maintenant().toISOString(), fin: o.heures ? dans(o.heures) : null, lieu: o.lieu ?? ev?.lieu ?? 'Inconnu' });
  const duree = DUREES.find((d) => d.v === o.heures)?.l ?? `${o.heures} h`;
  if (ev) ajouter(ev, `Adresse ${ip} bloquée (${duree.toLowerCase()})`);
  ecrire(e);
  noter(ev?.ecole ?? 'Plateforme', 'Adresse IP bloquée', `${masquerIp(ip)} · ${duree} · ${o.motif}`);
  return null;
}
export function debloquerIp(ip: string, motif: string) {
  const e = lire();
  const a = actives(e.adresses).find((x) => x.ip === ip);
  if (!a) return;
  Object.assign(a, { debloqueeLe: maintenant().toISOString(), debloqueePar: MOI });
  ecrire(e);
  noter('Plateforme', 'Adresse IP débloquée', `${masquerIp(ip)} · ${motif}`);
}

/** Les actions sur le compte touchent aussi la fiche de l'administrateur d'école correspondante. */
function surAdmin(email: string, f: (a: Administrateur) => void) {
  const l = lireAdministrateurs();
  const a = l.find((x) => x.email === email);
  if (!a) return false;
  f(a);
  ecrireAdministrateurs(l);
  return true;
}
export type ActionCompte = 'bloquer' | 'sessions' | 'jetons' | 'lien';
export const ACTIONS: Record<ActionCompte, { titre: string; fait: string; mdp: boolean }> = {
  bloquer: { titre: 'Bloquer le compte', fait: 'Compte bloqué', mdp: true },
  sessions: { titre: 'Fermer ses sessions', fait: 'Sessions fermées', mdp: false },
  jetons: { titre: 'Révoquer ses jetons', fait: 'Jetons révoqués', mdp: false },
  lien: { titre: 'Envoyer un lien de nouveau mot de passe', fait: 'Lien de nouveau mot de passe envoyé (valable 1 h)', mdp: false },
};
export function agirSurCompte(id: string, action: ActionCompte, motif: string, prevenir: boolean) {
  let ecole = 'Plateforme';
  let compte = '';
  surEvenement(id, (ev) => {
    ecole = ev.ecole;
    compte = ev.compte;
    const n = action === 'sessions' ? ev.sessions ?? 0 : action === 'jetons' ? ev.jetons ?? 0 : 0;
    ajouter(ev, `${ACTIONS[action].fait}${n ? ` (${n})` : ''} · ${motif}`);
    if (action === 'sessions') ev.sessions = 0;
    if (action === 'jetons') ev.jetons = 0;
  });
  const quand = maintenant().toISOString();
  surAdmin(compte, (a) => {
    if (action === 'bloquer') Object.assign(a, { statut: 'suspendu', motifSuspension: `Centre de sécurité : ${motif}` });
    if (action === 'bloquer' || action === 'sessions' || action === 'lien') a.sessions = [];
    a.historique.unshift({ quand, texte: `${ACTIONS[action].fait} par ${MOI} (Centre de sécurité) · ${motif}` });
  });
  noter(ecole, ACTIONS[action].fait, `${compte} · ${motif}${prevenir ? ' · administrateur de l’école prévenu' : ''}`);
}
export function marquerVerifie(id: string, note: string) {
  let ecole = 'Plateforme';
  let titre = '';
  surEvenement(id, (ev) => {
    ecole = ev.ecole;
    titre = ev.titre;
    ev.etat = 'traite';
    ev.note = note;
    ajouter(ev, 'Marqué vérifié');
  });
  noter(ecole, 'Événement de sécurité vérifié', `${id} · ${titre} · ${note}`);
}
export function marquerVu(id: string) {
  surEvenement(id, (ev) => {
    if (ev.etat === 'a_verifier') {
      ev.etat = 'vu';
      ajouter(ev, 'Marqué vu');
    }
  });
}
export function rappelerDouble(adminId: number) {
  const e = lire();
  const a = lireAdministrateurs().find((x) => x.id === adminId);
  if (!a) return;
  e.rappels[String(adminId)] = maintenant().toISOString();
  ecrire(e);
  surAdmin(a.email, (x) => x.historique.unshift({ quand: maintenant().toISOString(), texte: `Rappel de double vérification envoyé par ${MOI}` }));
  noter('Plateforme', 'Rappel de double vérification', `${a.nom} · ${a.email}`);
}
