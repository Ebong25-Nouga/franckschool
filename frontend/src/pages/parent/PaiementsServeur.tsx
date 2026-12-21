/**
 * Paiements du parent en mode serveur (étape 5b, décision 085) : le prix vient
 * de l'administration de l'école, lu à chaque visite. Quand l'école change le
 * prix, le parent voit tout de suite le nouveau total et le nouveau reste ;
 * ce qui est déjà payé et les reçus ne changent pas.
 * Le paiement en ligne (lot 8a, Nelsius) est dans PayerEnLigneServeur.
 */
import { type ReactNode, useEffect, useState } from 'react';
import { Titre } from '@/components/espace';
import { Segmented } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { type DossierServeur, Echeancier, fcfa, ListePaiements } from '@/lib/caisseServeur';
import { PayerEnLigneServeur } from './PayerEnLigneServeur';
import { t } from '@/lib/langue';

interface Enfant {
  id: number;
  nom: string;
  prenom: string;
  classe: string | null;
}

const message = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);

function Carte({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-[22px] bg-white p-5 shadow-feuille sm:p-6">
      <h2 className="mb-4 font-display text-lg font-bold">{t(titre)}</h2>
      {children}
    </section>
  );
}

const Encadre = ({ children, alerte, statut }: { children: ReactNode; alerte?: boolean; statut?: boolean }) => (
  <p role={alerte ? 'alert' : statut ? 'status' : undefined} className={`rounded-[22px] bg-white p-6 text-sm shadow-feuille ${alerte ? 'font-semibold text-stylo' : 'text-encre-doux'}`}>{children}</p>
);

export function PaiementsServeur() {
  const [enfants, setEnfants] = useState<Enfant[] | null>(null);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [dossier, setDossier] = useState<DossierServeur | null | undefined>(undefined);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    api<{ data: Enfant[] }>(ecole('/parent/eleves'))
      .then((r) => {
        setEnfants(r.data);
        setChoisi(r.data[0]?.id ?? null);
      })
      .catch((e: unknown) => setErreur(message(e, 'La liste de vos enfants n’a pas pu être chargée.')));
  }, []);

  useEffect(() => {
    if (choisi === null) return;
    let annule = false;
    setDossier(undefined);
    setErreur('');
    api<{ data: DossierServeur | null }>(ecole(`/parent/eleves/${choisi}/scolarite`))
      .then((r) => {
        if (!annule) setDossier(r.data);
      })
      .catch((e: unknown) => {
        if (!annule) setErreur(message(e, 'Les paiements n’ont pas pu être chargés.'));
      });
    return () => {
      annule = true;
    };
  }, [choisi]);

  const enfant = enfants?.find((e) => e.id === choisi);
  const situation = dossier?.situation ?? null;
  const texte = enfant
    ? `Scolarité de ${enfant.prenom}${enfant.classe ? ` en ${enfant.classe}` : ''}${situation ? ` : ${fcfa(situation.total)} pour l’année (prix fixé par l’école)` : ''}.`
    : 'Ce que vous devez, ce qui est payé et vos reçus.';

  let contenu: ReactNode;
  if (erreur) contenu = <Encadre alerte>{t(erreur)}</Encadre>;
  else if (enfants === null || (choisi !== null && dossier === undefined)) contenu = <Encadre statut>{t('Chargement…')}</Encadre>;
  else if (enfants.length === 0) contenu = <Encadre>{t('Aucun enfant n’est relié à votre compte. Adressez-vous au secrétariat de l’école.')}</Encadre>;
  else if (!dossier) contenu = <Encadre>{t('Votre enfant n’est pas encore inscrit pour cette année.')}</Encadre>;
  else
    contenu = (
      <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
        <Carte titre={t('Échéancier')}>
          {situation ? (
            <>
              <Echeancier situation={situation} />
              {situation.reste > 0 && enfant ? (
                <PayerEnLigneServeur key={enfant.id} eleveId={enfant.id} prenom={enfant.prenom} />
              ) : (
                <p className="mt-4 text-[13px] text-encre-doux">{t('Toutes les tranches sont réglées. Merci.')}</p>
              )}
            </>
          ) : (
            <p className="text-sm text-encre-doux">{t('L’école n’a pas encore fixé le prix de l’année pour cette classe.')}</p>
          )}
        </Carte>
        <Carte titre={t('Historique des paiements')}>
          <ListePaiements paiements={dossier.paiements} cheminRecu={(id) => ecole(`/parent/eleves/${choisi}/recus/${id}/pdf`)} />
        </Carte>
      </div>
    );

  return (
    <>
      <Titre
        titre={t('Paiements et historique')}
        texte={t(texte)}
        action={enfants && enfants.length > 1 ? <Segmented label={t('Enfant')} value={String(choisi)} onChange={(v) => setChoisi(Number(v))} options={enfants.map((e) => ({ value: String(e.id), label: e.prenom }))} /> : undefined}
      />
      {contenu}
    </>
  );
}
