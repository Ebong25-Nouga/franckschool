import clsx from 'clsx';
import { useState } from 'react';
import { useAuth } from '@/auth';
import { Discussion, type Reponse, type Suggestion } from '@/components/assistant/Discussion';
import { Segmented } from '@/components/kit';
import { adresseEtatIA, CLE_DISCUSSIONS_IA, lireEtatIA, poserQuestion, type EtatIA } from '@/lib/iaServeur';
import { lireFiche } from '@/lib/ficheEnCours';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import { useDroit } from './commun';
import { FichePapier } from './FichePapier';
import { t } from '@/lib/langue';

/*
 * Assistant IA de la secrétaire, mode serveur (décision 112).
 * L'IA répond et prépare. Elle ne modifie, ne supprime et n'enregistre jamais rien :
 * seule la secrétaire enregistre, après avoir relu.
 */

const SUGGESTIONS: Suggestion[] = [
  { categorie: 'Paiements', question: 'Quels élèves ont encore un reste à payer ?' },
  { categorie: 'Absences', question: 'Résume les absences non justifiées par classe' },
  { categorie: 'Caisse', question: 'Combien la caisse a-t-elle encaissé ce mois ?' },
  { categorie: 'Rédiger', question: 'Rédige un rappel de paiement pour les parents' },
];
const PRECEDENT_MAX = 6000;

export function AssistantServeur() {
  const etat = useServeur<EtatIA>(adresseEtatIA());
  return <AttenteServeur {...etat}>{(e) => <Assistant depart={e} />}</AttenteServeur>;
}

function Assistant({ depart }: { depart: EtatIA }) {
  const { session } = useAuth();
  const peut = useDroit();
  const [etat, setEtat] = useState(depart);
  const moi = `${session?.ecole ?? ''}.${session?.email ?? ''}`;
  // Une fiche attend d'être relue : on la montre tout de suite.
  const [onglet, setOnglet] = useState<'question' | 'fiche'>(() => { const f = lireFiche(moi); return f.photo || f.lue ? 'fiche' : 'question'; });
  const { quota, restantes } = etat;
  const periode = t(etat.periode === 'semaine' ? 'cette semaine' : 'aujourd’hui');
  const bloque = !etat.ouvert
    ? 'L’assistant IA n’est pas encore disponible dans votre école.'
    : restantes === 0
      ? etat.periode === 'semaine' ? 'Votre école a utilisé toutes ses demandes de la semaine. Le compteur repart lundi.' : 'Votre école a utilisé toutes ses demandes d’aujourd’hui. Le compteur repart demain.'
      : null;

  const cout = t('Cela utilisera 1 demande. Il en restera {n} {periode} pour toute l’école.', { n: Math.max(0, restantes - 1), periode });
  const compteur = (
    <span className={clsx('chiffres shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold', restantes === 0 ? 'bg-stylo-50 text-stylo-700' : restantes <= 3 ? 'bg-orange-50 text-orange' : 'bg-brand-50 text-brand-800')} title={t('Demandes restantes {periode} pour toute l’école', { periode })}>
      {restantes} / {quota}<span className="hidden sm:inline"> {periode}</span>
    </span>
  );

  const repondre = async (texte: string, precedent?: string): Promise<Reponse> => {
    const { data, compteur: apres } = await poserQuestion(texte, precedent?.slice(0, PRECEDENT_MAX)).catch((e: unknown) => {
      lireEtatIA().then(setEtat, () => undefined);
      throw e;
    });
    setEtat(apres);
    return { intro: data.intro, tableau: data.tableau ?? undefined, brouillon: data.brouillon ?? undefined, sources: data.tableau ? 'Chiffres lus dans la base de l’école, pas par l’IA' : undefined };
  };

  return (
    <>
      {peut('inscriptions') && (
        <div className="mb-4">
          <Segmented label="Assistant IA" value={onglet} onChange={setOnglet} options={[{ value: 'question', label: 'Poser une question' }, { value: 'fiche', label: 'Lire une fiche papier' }]} />
        </div>
      )}
      {/* Les deux parties restent en place : changer d'onglet ne perd ni une question à moitié écrite, ni un défilement. */}
      <div className={clsx(onglet !== 'question' && 'hidden')}>
        <Discussion
          bord="h-[calc(100dvh-190px)] rounded-[22px] shadow-feuille lg:h-[calc(100dvh-170px)]"
          cle={`${CLE_DISCUSSIONS_IA}.${moi}`}
          version={1}
          stockage={sessionStorage}
          exemples={() => []}
          prenom={session?.nom.split(' ')[0] ?? ''}
          texteAccueil="Je réponds sur les restes à payer, les absences et l’argent reçu, et j’écris vos textes. Je ne peux rien modifier ni supprimer."
          suggestions={SUGGESTIONS}
          preparer={() => ({ plan: [t('envoyer votre demande à l’assistant, avec les noms cachés')] })}
          repondre={repondre}
          bloque={bloque}
          compteur={compteur}
          cout={cout}
          onConfirmer={() => undefined}
          confidentialite="Les noms des élèves et des parents sont remplacés par des codes avant l’envoi. Un nom que le logiciel ne connaît pas n’est pas caché."
          noteDemo="Vos discussions s’effacent quand vous vous déconnectez."
        />
      </div>
      {peut('inscriptions') && (
        <div className={clsx(onglet !== 'fiche' && 'hidden')}>
          <FichePapier proprietaire={moi} bloque={bloque} compteur={compteur} cout={cout} onCompteur={setEtat} />
        </div>
      )}
    </>
  );
}
