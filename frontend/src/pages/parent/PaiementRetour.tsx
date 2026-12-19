/**
 * Page « retour de paiement » (lot 8a) : Nelsius renvoie le parent ici avec
 * ?reference=FS-… Tant que le paiement est en attente, on redemande son état
 * au serveur (qui redemande lui-même à Nelsius) toutes les 4 secondes, 2 minutes au plus.
 */
import { CheckCircle2, Clock, Download, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Titre } from '@/components/espace';
import { Button } from '@/components/kit';
import { ecole, ErreurApi, MODE_API, telechargerFichier } from '@/lib/api';
import { fcfa } from '@/lib/caisseServeur';
import { type PaiementEnLigneServeur, voirPaiement } from '@/lib/paiementEnLigneServeur';

const INTERVALLE = 4000;
const ESSAIS_MAX = 30;
const REFERENCE = /^FS-[0-9A-Z]{26}$/;

export function PaiementRetour() {
  const [params] = useSearchParams();
  const reference = params.get('reference') ?? '';
  return <SuiviPaiement key={reference} reference={reference} />;
}

function SuiviPaiement({ reference }: { reference: string }) {
  const [paiement, setPaiement] = useState<PaiementEnLigneServeur | null>(null);
  const [erreur, setErreur] = useState('');
  const [essais, setEssais] = useState(0);

  useEffect(() => {
    if (!MODE_API || !REFERENCE.test(reference)) return;
    let actif = true;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const lire = () => {
      voirPaiement(reference)
        .then((p) => {
          if (!actif) return;
          setPaiement(p);
          setErreur('');
          n += 1;
          setEssais(n);
          if (p.statut === 'en_attente' && n < ESSAIS_MAX) minuterie = setTimeout(lire, INTERVALLE);
        })
        .catch((e: unknown) => {
          if (!actif) return;
          setErreur(e instanceof ErreurApi ? e.premier : 'L’état du paiement n’a pas pu être lu.');
          n += 1;
          setEssais(n);
          if (n < ESSAIS_MAX) minuterie = setTimeout(lire, INTERVALLE);
        });
    };
    lire();
    return () => {
      actif = false;
      clearTimeout(minuterie);
    };
  }, [reference]);

  const recu = paiement?.recu;
  const telecharger = () => {
    if (!paiement || !recu) return;
    telechargerFichier(ecole(`/parent/eleves/${paiement.eleve.id}/recus/${recu.id}/pdf`), `${recu.numero}.pdf`).catch((e: unknown) =>
      setErreur(e instanceof ErreurApi ? e.message : 'Le reçu n’a pas pu être téléchargé.'),
    );
  };

  let contenu;
  if (!MODE_API) contenu = <p className="text-sm text-encre-doux">Cette page sert au vrai paiement en ligne, avec le serveur de l’école.</p>;
  else if (!REFERENCE.test(reference)) contenu = <p role="alert" className="text-sm font-semibold text-stylo">Ce lien de paiement est incomplet.</p>;
  else if (erreur && !paiement) contenu = <p role="alert" className="text-sm font-semibold text-stylo">{erreur}</p>;
  else if (!paiement) contenu = <p role="status" className="text-sm text-encre-doux">Lecture de l’état du paiement…</p>;
  else if (paiement.statut === 'reussi')
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold text-valide"><CheckCircle2 className="size-6" aria-hidden /> Paiement réussi</p>
        <p className="mt-2 text-sm text-encre-doux">
          {fcfa(paiement.montant)} payés pour {paiement.eleve.prenom} {paiement.eleve.nom}.{recu ? ` Reçu n° ${recu.numero}.` : ''}
        </p>
        {paiement.montant_en_trop > 0 && (
          <p className="mt-2 text-sm font-semibold">{fcfa(paiement.montant_en_trop)} sont arrivés en trop (scolarité déjà soldée). L’école est prévenue : elle les garde pour plus tard ou vous les rembourse.</p>
        )}
        {recu && <Button className="mt-4" variant="ghost" icon={Download} onClick={telecharger}>Télécharger le reçu</Button>}
      </div>
    );
  else if (paiement.statut === 'echoue')
    contenu = (
      <div role="alert">
        <p className="flex items-center gap-2 text-lg font-bold text-stylo"><XCircle className="size-6" aria-hidden /> Paiement non abouti</p>
        <p className="mt-2 text-sm text-encre-doux">Si de l’argent a quand même été pris, il sera enregistré dès que Nelsius le confirme. Vous pouvez réessayer.</p>
      </div>
    );
  else if (paiement.statut === 'expire')
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold"><Clock className="size-6" aria-hidden /> Paiement non terminé</p>
        <p className="mt-2 text-sm text-encre-doux">Le paiement n’a pas été confirmé à temps. Si de l’argent a été pris, il sera enregistré dès que Nelsius le confirme.</p>
      </div>
    );
  else
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold"><Clock className="size-6" aria-hidden /> Paiement en cours…</p>
        <p className="mt-2 text-sm text-encre-doux">
          {essais < ESSAIS_MAX
            ? 'Validez le paiement sur votre téléphone (code secret MTN ou Orange). Cette page se met à jour toute seule.'
            : 'Toujours pas de réponse. Revenez dans quelques minutes : le paiement sera enregistré dès que Nelsius le confirme.'}
        </p>
      </div>
    );

  return (
    <>
      <Titre titre="Paiement en ligne" texte={paiement ? `Référence ${paiement.reference}` : undefined} />
      <section className="max-w-xl rounded-[22px] bg-white p-6 shadow-feuille">
        {contenu}
        {erreur && paiement && <p role="alert" className="mt-3 text-[13px] font-semibold text-stylo">{erreur}</p>}
        <Link to="/parent/paiements" className="mt-6 inline-flex min-h-10 items-center rounded-[10px] bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800">Retour aux paiements</Link>
      </section>
    </>
  );
}
