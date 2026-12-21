/**
 * Lot 10 : traductions anglaises. La clé est le texte français exact affiché à l'écran.
 * Un texte absent ici reste en français (rien ne casse).
 */
const en: Record<string, string> = {
  // Bouton de langue
  'Langue : français ou anglais': 'Language: French or English',
  Français: 'French',
  Anglais: 'English',

  // Cadre des espaces
  'Ouvrir le menu': 'Open menu',
  'Fermer le menu': 'Close menu',
  Menu: 'Menu',
  Rechercher: 'Search',
  'Rechercher un établissement…': 'Search for a school…',
  'Rechercher un élève, un matricule, un reçu…': 'Search for a student, an ID number, a receipt…',
  'Menu du compte : {nom}': 'Account menu: {nom}',
  'Mon compte': 'My account',
  'Se déconnecter': 'Sign out',
  'Fil d’Ariane': 'Breadcrumb',
  'La déconnexion n’a pas abouti (connexion internet ?). Vous êtes toujours connecté : réessayez.':
    'Sign-out failed (internet connection?). You are still signed in: try again.',

  // Erreurs de connexion au serveur
  'Le serveur met trop de temps à répondre. Réessayez dans un instant.': 'The server is taking too long to respond. Try again in a moment.',
  'Le serveur ne répond pas. Vérifiez votre connexion internet.': 'The server is not responding. Check your internet connection.',
};

export default en;
