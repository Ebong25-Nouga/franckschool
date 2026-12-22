import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, fixerEcole, MODE_API } from './lib/api';
import { viderFiche } from './lib/ficheEnCours';
import { CLE_DISCUSSIONS_IA } from './lib/iaServeur';
import { TOUS_DROITS_SECRETAIRE } from './lib/permissions';
import type { EtatAbonnement } from './components/BandeauAbonnement';
import { adopterLangue, choixDeCetAppareil, t, type Langue } from './lib/langue';

/**
 * Authentification de démonstration (sans API).
 * Sera remplacée par Laravel Sanctum : le rôle et les permissions viendront du backend.
 */
export type Espace = 'super' | 'admin' | 'secretaire' | 'prof' | 'parent';

export interface Session {
  espace: Espace;
  email?: string;
  nom: string;
  fonction: string;
  permissions: string[];
  /** Lien de l'école (« etoiles »), en mode serveur. */
  ecole?: string;
  /** Direction seulement : fin d'abonnement proche ou « à payer » (bandeau, décision 094). */
  abonnement?: EtatAbonnement | null;
}

/** Profil rendu par Laravel (POST /connexion, GET /moi). */
export interface ProfilServeur {
  nom: string;
  email: string | null;
  espace: Espace;
  ecole: { lien: string; nom: string } | null;
  droits: string[];
  abonnement?: EtatAbonnement | null;
  /** Lot 10 : langue gardée dans le compte. */
  langue?: Langue;
}

const FONCTION: Record<Espace, string> = {
  super: 'Super Administrateur',
  admin: "Administrateur d'établissement",
  secretaire: 'Secrétaire',
  prof: 'Professeur',
  parent: 'Parent',
};

/**
 * Lot 10 : après une connexion, le bouton cliqué sur CET appareil (page de connexion) gagne
 * et part dans le compte ; sinon l'appareil prend la langue du compte (nouveau téléphone).
 */
function accorderLangue(compte?: Langue) {
  const ici = choixDeCetAppareil();
  if (ici && ici !== compte) void api('/compte/langue', 'PUT', { langue: ici }).catch(() => undefined);
  else if (compte) adopterLangue(compte);
}

function depuisServeur(p: ProfilServeur): Session {
  fixerEcole(p.ecole?.lien ?? '');
  return { espace: p.espace, email: p.email ?? undefined, nom: p.nom, fonction: p.ecole ? `${FONCTION[p.espace]} · ${p.ecole.nom}` : FONCTION[p.espace], permissions: p.droits, ecole: p.ecole?.lien, abonnement: p.abonnement ?? null };
}

const TOUTES = ['eleves', 'classes', 'professeurs', 'notes', 'bulletins', 'caisse', 'remboursements.decider', 'utilisateurs', 'parametres', 'emplois', 'absences'];

export const comptesDemo: Record<string, Session> = {
  'super@franckschool.cm': { espace: 'super', nom: 'Franck Ebong', fonction: 'Super Administrateur', permissions: [] },
  'admin@etoiles.cm': { espace: 'admin', nom: 'Jean-Pierre Manga', fonction: "Administrateur d'établissement", permissions: TOUTES },
  // Secrétaire avec presque tous les droits (sauf « Supprimer »)
  'secretaire@etoiles.cm': { espace: 'secretaire', nom: 'Nadine Ekotto', fonction: 'Secrétaire', permissions: TOUS_DROITS_SECRETAIRE.filter((d) => d !== 'supprimer') },
  // Seconde secrétaire, droits limités : sert à tester les permissions
  'paul.b@etoiles.cm': { espace: 'secretaire', nom: 'Paul Biyong', fonction: 'Secrétaire (droits limités)', permissions: ['eleves', 'classes', 'bulletins', 'caisse'] },
  'prof@etoiles.cm': { espace: 'prof', nom: 'M. ESSOMBA Paul', fonction: 'Professeur titulaire, Tle C', permissions: ['profil:essomba', 'classe_principale:Tle C'] },
  'prof.fotso@etoiles.cm': { espace: 'prof', nom: 'M. FOTSO Alain', fonction: 'Professeur', permissions: ['profil:fotso'] },
  'parent@etoiles.cm': { espace: 'parent', nom: 'Mme Mbarga Odile', fonction: 'Parent', permissions: [] },
};

export const accueilParEspace: Record<Espace, string> = {
  super: '/plateforme',
  admin: '/direction',
  secretaire: '/secretariat',
  prof: '/enseignant',
  parent: '/parent',
};

interface ContexteAuth {
  session: Session | null;
  /** false tant que le serveur n'a pas dit si une session existe (mode serveur). */
  pret: boolean;
  connexion: (email: string) => Session | null;
  connexionServeur: (ecole: string, email: string, motDePasse: string) => Promise<Session>;
  /** Connexion de l'administration centrale : le serveur a validé, il rend le profil (lot 9a). */
  ouvrirSession: (profil: ProfilServeur) => Session;
  /** true si la session est fermée ; false si le serveur n'a pas pu la fermer (on reste connecté). */
  deconnexion: () => Promise<boolean>;
}
const Ctx = createContext<ContexteAuth>(null!);

/**
 * Démo : les comptes secrétaires sont gérés par l'administrateur (données de l'école, dans le navigateur).
 * Ses droits et l'état actif / désactivé remplacent ceux du compte de test.
 * Avec Laravel, le serveur renverra directement les droits à la connexion.
 */
function compteEcole(email: string): { actif: boolean; droits: string[] } | null {
  try {
    const v = localStorage.getItem('fs.secretariat');
    if (!v) return null;
    const c = (JSON.parse(v) as { comptes?: { email: string; actif: boolean; droits: string[] }[] }).comptes?.find((x) => x.email === email);
    return c ? { actif: c.actif, droits: c.droits } : null;
  } catch {
    return null;
  }
}
function avecDroitsEcole(email: string, s: Session): Session | null {
  if (s.espace !== 'secretaire') return { ...s, email };
  const c = compteEcole(email);
  if (!c) return { ...s, email };
  return c.actif ? { ...s, email, permissions: c.droits } : null;
}

function lire(): Session | null {
  try {
    const v = localStorage.getItem('fs.session');
    if (!v) return null;
    const s = JSON.parse(v) as Session;
    // Démo : on reprend les droits à jour (l'administrateur a pu les changer depuis la dernière connexion)
    const email = s.email ?? Object.entries(comptesDemo).find(([, c]) => c.nom === s.nom && c.espace === s.espace)?.[0];
    const base = email ? comptesDemo[email] : undefined;
    return email && base ? avecDroitsEcole(email, base) : s;
  } catch {
    return null;
  }
}

/** Adresse de l'abonnement aux notifications de ce navigateur, s'il y en a un (jamais d'erreur). */
async function adresseNotifications(): Promise<string | null> {
  try {
    if (!('serviceWorker' in navigator)) return null;
    const sw = await Promise.race([navigator.serviceWorker.getRegistration(`${import.meta.env.BASE_URL}sw.js`), new Promise<undefined>((r) => setTimeout(r, 1500))]);
    return (await sw?.pushManager.getSubscription())?.endpoint ?? null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => (MODE_API ? null : lire()));
  const [pret, setPret] = useState(!MODE_API);
  // Mode serveur : la session vit dans un cookie protégé ; on demande au serveur qui est connecté.
  useEffect(() => {
    if (!MODE_API) return;
    let actif = true;
    api<{ data: ProfilServeur }>('/moi')
      // Une connexion faite pendant ce temps garde la main : /moi ne l'écrase pas.
      .then((r) => {
        if (!actif) return;
        if (r.data.langue) adopterLangue(r.data.langue);
        setSession((avant) => avant ?? depuisServeur(r.data));
      })
      .catch(() => undefined)
      .finally(() => actif && setPret(true));
    return () => {
      actif = false;
    };
  }, []);
  const connexionServeur = async (ecole: string, email: string, motDePasse: string) => {
    const r = await api<{ data: ProfilServeur }>('/connexion', 'POST', { ecole: ecole.trim().toLowerCase() || null, email: email.trim(), mot_de_passe: motDePasse });
    const s = depuisServeur(r.data);
    accorderLangue(r.data.langue);
    setSession(s);
    return s;
  };
  const ouvrirSession = (profil: ProfilServeur) => {
    const s = depuisServeur(profil);
    accorderLangue(profil.langue);
    setSession(s);
    return s;
  };
  const connexion = (email: string) => {
    const cle = email.trim().toLowerCase();
    const s = comptesDemo[cle] ? avecDroitsEcole(cle, comptesDemo[cle]) : null;
    setSession(s);
    try {
      if (s) localStorage.setItem('fs.session', JSON.stringify(s));
    } catch {
      /* stockage indisponible : session en mémoire seulement */
    }
    return s;
  };
  const deconnexion = async () => {
    if (MODE_API) {
      try {
        // Lot 9d : on donne l'adresse des notifications de ce téléphone, pour que le serveur
        // arrête d'y envoyer des messages après la sortie (téléphone prêté ou partagé).
        const endpoint = await adresseNotifications();
        await api('/deconnexion', 'POST', endpoint ? { endpoint } : undefined);
      } catch {
        // Sur un ordinateur partagé, croire qu'on est sorti alors que le cookie reste actif serait dangereux.
        window.alert(t('La déconnexion n’a pas abouti (connexion internet ?). Vous êtes toujours connecté : réessayez.'));
        return false;
      }
      try {
        // Discussions avec l'assistant IA : la personne suivante sur cet ordinateur ne les voit pas.
        Object.keys(sessionStorage).filter((c) => c.startsWith(CLE_DISCUSSIONS_IA)).forEach((c) => sessionStorage.removeItem(c));
      } catch {
        /* stockage indisponible : rien n'y était gardé */
      }
      viderFiche();
      fixerEcole('');
      setSession(null);
      return true;
    }
    setSession(null);
    try {
      localStorage.removeItem('fs.session');
    } catch {
      /* rien */
    }
    return true;
  };
  return <Ctx.Provider value={{ session, pret, connexion, connexionServeur, ouvrirSession, deconnexion }}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(Ctx);

// eslint-disable-next-line react-refresh/only-export-components
export const peut = (s: Session | null, permission: string) => !!s && (s.espace === 'admin' || s.permissions.includes(permission));
