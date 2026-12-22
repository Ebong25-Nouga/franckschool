import { MODE_API } from './lib/api';
import { PageNotificationsServeur } from './lib/notificationsServeur';
import type { ReactNode } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, accueilParEspace, useAuth, type Espace } from './auth';
import AppShell from './components/AppShell';
import { ToastProvider } from './components/kit';
import { Toaster } from './components/ui/sonner';
import { EnAttenteValidation, MoyennesMatiere, ResultatsClasse, SuiviSaisies } from './pages/enseignant/ClassePrincipale';
import EspaceEnseignant from './pages/enseignant/EspaceEnseignant';
import * as Ens from './pages/enseignant/PagesEnseignant';
import * as EnsServeur from './pages/enseignant/EnseignantServeur';
import FaireAppel, { AppelsClasse } from './pages/enseignant/Appel';
import { ListeEleves as ListeElevesEns, MesClasses as MesClassesEns, MesNotes as MesNotesEns } from './pages/enseignant/MesNotes';
import EspaceParent from './pages/parent/EspaceParent';
import { PaiementRetour } from './pages/parent/PaiementRetour';
import { AbonnementEnLigne, AbonnementRetour } from './pages/direction/AbonnementEnLigne';
import { Inscription, InscriptionRetour } from './pages/public/Inscription';
import { Accueil as AccueilParent, InformationsScolaires, MesEnfants, NotesBulletins, Notifications as NotificationsParent, PaiementsHistorique, ParametresCompte, Recus } from './pages/parent/PagesParent';
import { TableauPlateforme } from './pages/plateforme/Plateforme';
import { AbonnementsServeur, NotificationsServeur, StatistiquesServeur, TableauServeur } from './pages/plateforme/PlateformeServeur';
import IA from './pages/plateforme/IA';
import IAServeur from './pages/plateforme/IAServeur';
import { AssistantServeur } from './pages/secretariat/AssistantServeur';
import Demandes from './pages/plateforme/Demandes';
import DemandesServeur from './pages/plateforme/DemandesServeur';
import Statistiques from './pages/plateforme/Statistiques';
import Journal from './pages/plateforme/Journal';
import Formules from './pages/plateforme/Formules';
import Niveaux from './pages/plateforme/Niveaux';
import BulletinsEcoles from './pages/plateforme/BulletinsEcoles';
import Abonnements from './pages/plateforme/Abonnements';
import Paiements from './pages/plateforme/Paiements';
import PaiementsEnLigne from './pages/plateforme/PaiementsEnLigne';
import NotificationsPlateforme from './pages/plateforme/Notifications';
import Parametres from './pages/plateforme/Parametres';
import Sauvegardes from './pages/plateforme/Sauvegardes';
import CompteSuper from './pages/plateforme/Compte';
import Supervision from './pages/plateforme/Supervision';
import Securite from './pages/plateforme/Securite';
import { Restaurer, SuiviRestauration } from './pages/plateforme/Restauration';
import GestionEtablissements from './pages/plateforme/Etablissements';
import EspaceDirection from './pages/direction/EspaceDirection';
import ModeleBulletin from './pages/direction/ModeleBulletin';
import Historique from './pages/direction/Historique';
import NotesValidation from './pages/direction/NotesValidation';
import { AnneesScolaires, MonProfil, NotificationsDirection, Parametres as ParametresDirection } from './pages/direction/PagesDirection';
import FraisScolarite from './pages/direction/FraisScolarite';
import Secretaires from './pages/direction/Secretaires';
import { SecretairesServeur } from './pages/direction/SecretairesServeur';
import TableauDeBordDirection from './pages/direction/TableauDeBord';
import Accueil from './pages/public/Accueil';
import AccueilSecretariat from './pages/secretariat/Accueil';
import { AccueilSecretariatServeur, TableauDeBordServeur } from './pages/secretariat/AccueilsServeur';
import { AccueilParentServeur } from './pages/parent/ParentServeur';
import { Annonces, Documents, Statistiques as StatistiquesSecretariat } from './pages/secretariat/Communication';
import { MonActivite, MonCompte } from './pages/secretariat/Compte';
import ElevesSecretariat from './pages/secretariat/Eleves';
import EspaceSecretaire, { Garde } from './pages/secretariat/EspaceSecretaire';
import { NotesBulletins as NotesBulletinsSecretariat } from './pages/secretariat/Evaluations';
import { Caisse as CaisseSecretariat, Cloture, Depenses, Remboursements as RemboursementsSecretariat } from './pages/secretariat/Finances';
import Inscriptions from './pages/secretariat/Inscriptions';
import { Enseignants, Parents } from './pages/secretariat/Personnes';
import { Annees, Classes as ClassesSecretariat, Matieres } from './pages/secretariat/Structure';
import { Absences as AbsencesSecretariat, EmploisDuTemps } from './pages/secretariat/VieScolaire';
import { EmploiDuTempsParent, PresencesParent } from './pages/parent/ScolariteParent';
import { AppelsEnseignants } from './pages/secretariat/Appels';
import AssistantSecretariat from './pages/secretariat/Assistant';
import Administrateurs from './pages/plateforme/Administrateurs';
import AssistantPlateforme from './pages/plateforme/Assistant';
import NouvelEtablissement from './pages/plateforme/NouvelEtablissement';
import Connexion from './pages/public/Connexion';
import ConnexionEcole from './pages/public/ConnexionEcole';
import Adresse from './pages/public/Adresse';
import VerificationConnexion from './pages/public/VerificationConnexion';
import MotDePasseOublie from './pages/public/MotDePasseOublie';
import { DemandeServeur, ReinitialiserServeur } from './pages/public/MotDePasseOublieServeur';
import Activation from './pages/public/Activation';
import ConfirmationMotDePasse from './components/ConfirmationMotDePasse';
import MonCompteServeur from './components/MonCompteServeur';
import { useLangue } from './lib/langue';
import { t } from '@/lib/langue';

function Protege({ espaces, children }: { espaces: Espace[]; children: ReactNode }) {
  const { session, pret } = useAuth();
  if (!pret) return <p className="grid min-h-dvh place-items-center text-encre-doux" role="status">{t('Chargement…')}</p>;
  if (!session) return <Navigate to="/connexion" replace />;
  if (!espaces.includes(session.espace)) return <Navigate to={accueilParEspace[session.espace]} replace />;
  return children;
}

// La démo en ligne (page unique) utilise des adresses en « #/… »
const Router = import.meta.env.VITE_ROUTER === 'hash' ? HashRouter : BrowserRouter;

export default function App() {
  // Lot 10 : au changement de langue, les pages sont redessinées (la connexion reste ouverte).
  const langue = useLangue();
  return (
    <AuthProvider>
      <ToastProvider>
        <Router>
          <Routes key={langue}>
            {/* Interface 1 — Accueil public et authentification */}
            <Route path="/" element={<Accueil />} />
            <Route path="/connexion" element={<Connexion />} />
            <Route path="/mot-de-passe-oublie" element={MODE_API ? <DemandeServeur /> : <MotDePasseOublie />} />
            {MODE_API && <Route path="/reinitialiser/:jeton" element={<ReinitialiserServeur />} />}
            <Route path="/reinitialiser" element={<MotDePasseOublie key="lien" depuisLien />} />
            <Route path="/activer/:jeton" element={<Activation />} />
            {MODE_API && <Route path="/inscription" element={<Inscription />} />}
            {MODE_API && <Route path="/inscription/retour" element={<InscriptionRetour />} />}

            {/* Interface 2 — Administration centrale */}
            <Route element={<Protege espaces={['super']}><AppShell /></Protege>}>
              <Route path="/plateforme" element={MODE_API ? <TableauServeur /> : <TableauPlateforme />} />
              <Route path="/plateforme/niveaux" element={<Niveaux />} />
              <Route path="/plateforme/bulletins-ecoles" element={<BulletinsEcoles />} />
              <Route path="/plateforme/demandes" element={MODE_API ? <DemandesServeur /> : <Demandes />} />
              <Route path="/plateforme/etablissements" element={<GestionEtablissements />} />
              <Route path="/plateforme/etablissements/nouveau" element={<NouvelEtablissement />} />
              <Route path="/plateforme/administrateurs" element={<Administrateurs />} />
              <Route path="/plateforme/assistant" element={<AssistantPlateforme />} />
              <Route path="/plateforme/statistiques" element={MODE_API ? <StatistiquesServeur /> : <Statistiques />} />
              <Route path="/plateforme/journal" element={<Journal />} />
              <Route path="/plateforme/formules" element={<Formules />} />
              <Route path="/plateforme/abonnements" element={MODE_API ? <AbonnementsServeur /> : <Abonnements />} />
              <Route path="/plateforme/paiements" element={<Paiements />} />
              {MODE_API && <Route path="/plateforme/paiements-en-ligne" element={<PaiementsEnLigne />} />}
              <Route path="/plateforme/notifications" element={MODE_API ? <NotificationsServeur /> : <NotificationsPlateforme />} />
              <Route path="/plateforme/parametres" element={<Parametres />} />
              <Route path="/plateforme/securite" element={<Securite />} />
              <Route path="/plateforme/supervision" element={<Supervision />} />
              <Route path="/plateforme/compte" element={MODE_API ? <MonCompteServeur /> : <CompteSuper />} />
              <Route path="/plateforme/sauvegardes" element={<Sauvegardes />} />
              <Route path="/plateforme/sauvegardes/restaurer" element={<Restaurer />} />
              <Route path="/plateforme/sauvegardes/restauration" element={<SuiviRestauration />} />
              <Route path="/plateforme/ia" element={MODE_API ? <IAServeur /> : <IA />} />
            </Route>

            {/* Interface 3a — Espace secrétariat (séparé, chaque page protégée par son droit) */}
            <Route element={<Protege espaces={['secretaire']}><EspaceSecretaire /></Protege>}>
              <Route path="/secretariat" element={MODE_API ? <AccueilSecretariatServeur /> : <AccueilSecretariat />} />
              <Route path="/secretariat/eleves" element={<Garde droit="eleves"><ElevesSecretariat /></Garde>} />
              <Route path="/secretariat/inscriptions" element={<Garde droit="inscriptions"><Inscriptions /></Garde>} />
              <Route path="/secretariat/parents" element={<Garde droit="parents"><Parents /></Garde>} />
              <Route path="/secretariat/enseignants" element={<Garde droit="enseignants"><Enseignants /></Garde>} />
              <Route path="/secretariat/classes" element={<Garde droit="classes"><ClassesSecretariat /></Garde>} />
              <Route path="/secretariat/matieres" element={<Garde droit="matieres"><Matieres /></Garde>} />
              <Route path="/secretariat/annees" element={<Garde droit="archives"><Annees /></Garde>} />
              <Route path="/secretariat/appels" element={<Garde droit="absences"><AppelsEnseignants /></Garde>} />
              <Route path="/secretariat/absences" element={<Garde droit="absences"><AbsencesSecretariat /></Garde>} />
              <Route path="/secretariat/emplois-du-temps" element={<Garde droit="emplois"><EmploisDuTemps /></Garde>} />
              <Route path="/secretariat/notes-bulletins" element={<Garde droit={['notes', 'bulletins']}><NotesBulletinsSecretariat /></Garde>} />
              <Route path="/secretariat/notes" element={<Navigate to="/secretariat/notes-bulletins" replace />} />
              <Route path="/secretariat/bulletins" element={<Navigate to="/secretariat/notes-bulletins" replace />} />
              <Route path="/secretariat/caisse" element={<Garde droit="caisse"><CaisseSecretariat /></Garde>} />
              <Route path="/secretariat/depenses" element={<Garde droit="depenses"><Depenses /></Garde>} />
              <Route path="/secretariat/remboursements" element={<Garde droit="remboursements"><RemboursementsSecretariat /></Garde>} />
              <Route path="/secretariat/cloture" element={<Garde droit="clotures"><Cloture /></Garde>} />
              <Route path="/secretariat/documents" element={<Garde droit="documents"><Documents /></Garde>} />
              <Route path="/secretariat/annonces" element={<Garde droit="annonces"><Annonces /></Garde>} />
              <Route path="/secretariat/statistiques" element={<Garde droit="statistiques"><StatistiquesSecretariat /></Garde>} />
              <Route path="/secretariat/assistant" element={MODE_API ? <AssistantServeur /> : <AssistantSecretariat />} />
              <Route path="/secretariat/activite" element={<MonActivite />} />
              <Route path="/secretariat/compte" element={MODE_API ? <MonCompteServeur /> : <MonCompte />} />
            </Route>

            {/* Interface 3b — Espace direction (administrateur de l'établissement, cahier du 28/11/2026) */}
            <Route element={<Protege espaces={['admin']}><EspaceDirection /></Protege>}>
              <Route path="/direction" element={MODE_API ? <TableauDeBordServeur /> : <TableauDeBordDirection />} />
              <Route path="/direction/eleves" element={<ElevesSecretariat />} />
              <Route path="/direction/enseignants" element={<Enseignants />} />
              <Route path="/direction/secretaires" element={MODE_API ? <SecretairesServeur /> : <Secretaires />} />
              <Route path="/direction/classes" element={<ClassesSecretariat />} />
              <Route path="/direction/matieres" element={<Matieres />} />
              <Route path="/direction/parents" element={<Parents />} />
              <Route path="/direction/notes" element={<NotesValidation />} />
              <Route path="/direction/resultats" element={<NotesBulletinsSecretariat direction />} />
              <Route path="/direction/modele-bulletin" element={<ModeleBulletin />} />
              <Route path="/direction/caisse" element={<CaisseSecretariat />} />
              <Route path="/direction/frais" element={<FraisScolarite />} />
              <Route path="/direction/annees-scolaires" element={<AnneesScolaires />} />
              <Route path="/direction/notifications" element={MODE_API ? <PageNotificationsServeur /> : <NotificationsDirection />} />
              <Route path="/direction/historique" element={<Historique />} />
              <Route path="/direction/parametres" element={<ParametresDirection />} />
              <Route path="/direction/profil" element={MODE_API ? <MonCompteServeur /> : <MonProfil />} />
              {MODE_API && <Route path="/direction/abonnement" element={<AbonnementEnLigne />} />}
              {MODE_API && <Route path="/direction/abonnement/retour" element={<AbonnementRetour />} />}
              <Route path="/direction/inscriptions" element={<Inscriptions />} />
              <Route path="/direction/appels" element={<AppelsEnseignants lectureSeule />} />
              <Route path="/direction/absences" element={<AbsencesSecretariat />} />
              <Route path="/direction/emplois-du-temps" element={<EmploisDuTemps lectureSeule />} />
              <Route path="/direction/depenses" element={<Depenses />} />
              <Route path="/direction/remboursements" element={<RemboursementsSecretariat />} />
              <Route path="/direction/cloture" element={<Cloture />} />
              <Route path="/direction/documents" element={<Documents />} />
              <Route path="/direction/statistiques" element={<StatistiquesSecretariat />} />
              <Route path="/direction/annees" element={<Annees />} />
            </Route>
            {/* Ancien espace commun remplacé par /direction */}
            <Route path="/etablissement/*" element={<Navigate to="/direction" replace />} />

            {/* Interface 4 — Espace enseignant (structure validée le 25/11/2026) */}
            <Route element={<Protege espaces={['prof']}><EspaceEnseignant /></Protege>}>
              <Route path="/enseignant" element={MODE_API ? <EnsServeur.AccueilEnseignantServeur /> : <Ens.Accueil />} />
              <Route path="/enseignant/profil" element={MODE_API ? <MonCompteServeur /> : <Ens.MonProfil />} />
              <Route path="/enseignant/classes" element={MODE_API ? <EnsServeur.MesClassesPageServeur /> : <MesClassesEns />} />
              <Route path="/enseignant/eleves" element={MODE_API ? <EnsServeur.ListeElevesPageServeur /> : <ListeElevesEns />} />
              <Route path="/enseignant/notes" element={<MesNotesEns />} />
              {/* Anciennes adresses : pages regroupées dans « Mes classes » et « Mes notes » (décision 061) */}
              <Route path="/enseignant/matieres" element={<Navigate to="/enseignant/classes" replace />} />
              <Route path="/enseignant/notes-soumises" element={<Navigate to="/enseignant/notes" replace />} />
              <Route path="/enseignant/corrections" element={<Navigate to="/enseignant/notes" replace />} />
              <Route path="/enseignant/appel" element={<FaireAppel />} />
              <Route path="/enseignant/emploi-du-temps" element={MODE_API ? <EnsServeur.EmploiDuTempsPageServeur /> : <Ens.EmploiDuTemps />} />
              <Route path="/enseignant/notifications" element={MODE_API ? <PageNotificationsServeur /> : <Ens.Notifications />} />
              {/* Mode serveur : coordonnées, mot de passe et notifications sont dans « Mon compte » (lot 9d). */}
              <Route path="/enseignant/parametres" element={MODE_API ? <Navigate to="/enseignant/profil" replace /> : <Ens.Parametres />} />
              {/* Professeur titulaire : visible selon les permissions */}
              <Route path="/enseignant/classe-principale" element={MODE_API ? <EnsServeur.ResultatsClasseServeur /> : <ResultatsClasse />} />
              <Route path="/enseignant/classe-principale/moyennes" element={MODE_API ? <EnsServeur.MoyennesMatiereServeur /> : <MoyennesMatiere />} />
              <Route path="/enseignant/classe-principale/saisies" element={MODE_API ? <EnsServeur.SuiviSaisiesServeur /> : <SuiviSaisies />} />
              <Route path="/enseignant/classe-principale/appels" element={<AppelsClasse />} />
              <Route path="/enseignant/classe-principale/attente" element={MODE_API ? <EnsServeur.EnAttenteValidationServeur /> : <EnAttenteValidation />} />
            </Route>

            {/* Interface 5 — Espace parent (structure validée le 25/11/2026) */}
            <Route element={<Protege espaces={['parent']}><EspaceParent /></Protege>}>
              <Route path="/parent" element={MODE_API ? <AccueilParentServeur /> : <AccueilParent />} />
              <Route path="/parent/enfants" element={<MesEnfants />} />
              <Route path="/parent/informations" element={<InformationsScolaires />} />
              <Route path="/parent/emploi-du-temps" element={<EmploiDuTempsParent />} />
              <Route path="/parent/presences" element={<PresencesParent />} />
              <Route path="/parent/notes" element={<NotesBulletins />} />
              <Route path="/parent/paiements" element={<PaiementsHistorique />} />
              <Route path="/parent/paiements/retour" element={<PaiementRetour />} />
              <Route path="/parent/recus" element={<Recus />} />
              <Route path="/parent/notifications" element={MODE_API ? <PageNotificationsServeur /> : <NotificationsParent />} />
              <Route path="/parent/compte" element={MODE_API ? <MonCompteServeur /> : <ParametresCompte />} />
            </Route>

            {/* Lien propre à chaque école, partagé dans le groupe WhatsApp des parents (décision 022) */}
            {MODE_API && <Route path="/verification-connexion/:jeton" element={<VerificationConnexion />} />}
            {/* Mode serveur : le serveur dit si l'adresse est une école ou l'administration centrale (lot 9a). */}
            <Route path="/:ecole" element={MODE_API ? <Adresse /> : <ConnexionEcole />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Router>
        <Toaster position="bottom-right" theme="light" />
        {MODE_API && <ConfirmationMotDePasse />}
      </ToastProvider>
    </AuthProvider>
  );
}
