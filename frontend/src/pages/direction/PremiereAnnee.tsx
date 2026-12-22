import { CalendarPlus } from 'lucide-react';
import { useState } from 'react';
import { Bloc } from '@/components/espace';
import { Button, EmptyState, Modal, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { t } from '@/lib/langue';
import { Champ, Liste, Note, Saisie } from '../secretariat/commun';
import { aujourdhui } from '../secretariat/store';

type Dates = { debut: string; fin: string };

// Dates proposées (jour et mois) : l'admin les ajuste. Les 2 premières séquences sont avant janvier.
const PROPOSITION = [['09-07', '10-16'], ['10-19', '12-11'], ['01-04', '02-12'], ['02-15', '03-26'], ['04-12', '05-14'], ['05-17', '06-18']];
const proposer = (an: number): Dates[] => PROPOSITION.map(([debut, fin], i) => {
  const annee = i < 2 ? an : an + 1;
  return { debut: `${annee}-${debut}`, fin: `${annee}-${fin}` };
});
/** À partir de juillet, l'année qui commence ; avant, celle qui est en cours. */
const anneeDeDepart = () => Number(aujourdhui().slice(0, 4)) - (Number(aujourdhui().slice(5, 7)) >= 7 ? 0 : 1);

/** École neuve : aucune année. L'admin crée la première, avec ses 6 séquences. */
export function PremiereAnnee({ recharger }: { recharger: () => void }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <Bloc>
        <EmptyState
          icon={CalendarPlus}
          title="Aucune année scolaire pour le moment"
          text="Créez la première année de votre école. Vous pourrez ensuite ajouter les classes et inscrire les élèves."
          action={<Button icon={CalendarPlus} onClick={() => setOuvert(true)}>{t('Créer la première année')}</Button>}
        />
      </Bloc>
      {ouvert && <Creation onClose={() => setOuvert(false)} recharger={recharger} />}
    </>
  );
}

function Creation({ onClose, recharger }: { onClose: () => void; recharger: () => void }) {
  const toast = useToast();
  const depart = anneeDeDepart();
  const [an, setAn] = useState(depart);
  const [dates, setDates] = useState<Dates[]>(() => proposer(depart));
  const [envoi, setEnvoi] = useState(false);
  const libelle = `${an}-${an + 1}`;
  const incoherent = dates.some((q, i) => !q.debut || !q.fin || q.fin < q.debut || (i > 0 && q.debut <= dates[i - 1].fin));
  const maj = (i: number, champ: keyof Dates, v: string) => setDates(dates.map((q, j) => (j === i ? { ...q, [champ]: v } : q)));

  const creer = async () => {
    setEnvoi(true);
    try {
      await api(ecole('/annees'), 'POST', { libelle, sequences: dates });
      toast(t('Année {libelle} créée.', { libelle }));
      onClose();
      recharger();
    } catch (x) {
      toast(x instanceof ErreurApi ? x.premier : t('Action impossible. Vérifiez la connexion internet.'));
      setEnvoi(false);
      // Année refusée = elle existe déjà (réponse perdue au premier envoi) : on montre la vraie page.
      if (x instanceof ErreurApi && x.champs.libelle) recharger();
    }
  };

  return (
    <Modal title="Créer la première année" lead="Choisissez l’année, puis vérifiez les dates des 6 séquences." width="max-w-2xl" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={CalendarPlus} disabled={incoherent || envoi} onClick={creer}>{t('Créer l’année {libelle}', { libelle })}</Button></>}>
      <Champ label={t('Année scolaire')}>
        <Liste className="max-w-60" value={String(an)} onChange={(e) => { const v = Number(e.target.value); setAn(v); setDates(proposer(v)); }} options={[depart, depart + 1].map((x) => ({ value: String(x), label: `${x}-${x + 1}` }))} />
      </Champ>
      {[0, 1, 2].map((trimestre) => (
        <fieldset key={trimestre} className="mt-5">
          <legend className="text-sm font-bold text-brand-800">{t(`${trimestre + 1}${trimestre === 0 ? 'er' : 'e'} trimestre`)}</legend>
          <div className="mt-2 space-y-2">
            {[trimestre * 2, trimestre * 2 + 1].map((i) => (
              <div key={i} className="grid grid-cols-2 items-center gap-x-3 gap-y-1.5 rounded-xl bg-papier px-3.5 py-2.5 sm:grid-cols-[7rem_1fr_auto_1fr]">
                <span className="col-span-2 text-sm font-semibold sm:col-span-1">{t(`Séquence ${i + 1}`)}</span>
                <Saisie type="date" aria-label={t('Début {libelle}', { libelle: t(`Séquence ${i + 1}`) })} value={dates[i].debut} onChange={(e) => maj(i, 'debut', e.target.value)} />
                <span className="hidden text-[13px] text-encre-doux sm:inline">{t('au')}</span>
                <Saisie type="date" aria-label={t('Fin {libelle}', { libelle: t(`Séquence ${i + 1}`) })} value={dates[i].fin} onChange={(e) => maj(i, 'fin', e.target.value)} />
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      {incoherent && <p role="alert" className="mt-3 text-[13px] font-medium text-stylo">{t('Les dates se chevauchent ou une séquence finit avant de commencer.')}</p>}
      <div className="mt-5"><Note>{t('Ces dates sont une proposition. Vous pourrez encore changer celles des séquences non terminées.')}</Note></div>
    </Modal>
  );
}
