/**
 * Super Admin > Intelligence artificielle, mode serveur (décision 112).
 * Allumer ou éteindre l'assistant, choisir les écoles, régler leur nombre de demandes.
 * La clé Gemini n'est ni affichée ni saisie ici : elle est dans le fichier .env du serveur.
 */
import { Bot, Pencil, Power } from 'lucide-react';
import { useState } from 'react';
import { Button, EmptyState, Modal, PageHeader, Panel, PanelHead, Pill, Table, Td, useToast } from '../../components/kit';
import { ErreurApi } from '../../lib/api';
import { ADRESSE_IA_PLATEFORME, allumerIA, reglerEcoleIA, type EcoleIA, type PlateformeIA } from '../../lib/iaServeur';
import { AttenteServeur, useServeur } from '../../lib/serveur';
import { Champ, Grille, Liste, Note, Saisie } from '../secretariat/commun';
import { t } from '@/lib/langue';

const QUOTA_MAX = 500;
const PERIODES = [{ value: 'jour', label: 'Par jour' }, { value: 'semaine', label: 'Par semaine' }];

export default function IAServeur() {
  const lecture = useServeur<PlateformeIA>(ADRESSE_IA_PLATEFORME);
  return (
    <>
      <PageHeader kicker={t('Plateforme')} title={t('Intelligence artificielle')} lead={t('L’assistant aide les secrétaires. Il lit et prépare ; il ne modifie et ne supprime jamais rien. Vous choisissez les écoles qui l’ont.')} />
      <AttenteServeur {...lecture}>{(d) => <Reglages depart={d} />}</AttenteServeur>
    </>
  );
}

function Reglages({ depart }: { depart: PlateformeIA }) {
  const toast = useToast();
  const [d, setD] = useState(depart);
  const [occupe, setOccupe] = useState(false);
  const [modif, setModif] = useState<EcoleIA | null>(null);
  const [eteindre, setEteindre] = useState(false);

  const envoyer = async (travail: () => Promise<PlateformeIA>, fait: string) => {
    if (occupe) return;
    setOccupe(true);
    try {
      setD(await travail());
      setModif(null);
      setEteindre(false);
      toast(t(fait));
    } catch (e: unknown) {
      toast(t(e instanceof ErreurApi ? e.premier : 'Le changement a échoué.'));
    } finally {
      setOccupe(false);
    }
  };

  return (
    <div className="space-y-6">
      {!d.cle_presente && <Note ton="feutre">{t('La clé Gemini manque sur le serveur : l’assistant reste fermé partout. Collez-la dans le fichier .env, à la ligne GEMINI_API_KEY.')}</Note>}
      <Panel>
        <PanelHead
          icon={Bot}
          title="Assistant IA"
          hint={t(d.active ? 'Allumé pour les écoles choisies ci-dessous.' : 'Éteint pour toutes les écoles.')}
          action={<div className="flex items-center gap-3">
            <Pill tone={d.active ? 'valide' : 'neutre'}>{t(d.active ? 'Allumé' : 'Éteint')}</Pill>
            <Button variant={d.active ? 'danger' : 'primary'} icon={Power} disabled={occupe} onClick={() => (d.active ? setEteindre(true) : void envoyer(() => allumerIA(true), 'Assistant IA allumé.'))}>{t(d.active ? 'Éteindre partout' : 'Allumer')}</Button>
          </div>}
        />
        <div className="pb-2" />
      </Panel>
      <Panel>
        <PanelHead title="Écoles" hint={t('Le nombre de demandes est partagé par toutes les secrétaires de l’école.')} />
        {d.ecoles.length === 0 ? <EmptyState icon={Bot} title="Aucune école" text="Aucune école n’est encore ouverte sur la plateforme." /> : (
          <Table caption="Assistant IA par école" head={['École', 'Assistant', 'Demandes utilisées', 'Ce mois', { label: 'Action', align: 'right' }]} minWidth={680}>
            {d.ecoles.map((e) => (
              <tr key={e.id}>
                <Td><span className="block font-semibold text-encre">{e.nom}</span>{e.ville && <span className="text-xs text-encre-doux">{e.ville}</span>}</Td>
                <Td><Pill tone={e.actif ? 'valide' : 'neutre'}>{t(e.actif ? 'Ouvert' : 'Fermé')}</Pill></Td>
                <Td className="chiffres">{e.actif ? `${e.utilisees} / ${e.quota} ${t(e.periode === 'semaine' ? 'cette semaine' : 'aujourd’hui')}` : '–'}</Td>
                <Td className="chiffres">{e.mois}</Td>
                <Td><div className="flex justify-end"><Button size="sm" variant="ghost" icon={Pencil} onClick={() => setModif(e)} aria-label={t('Régler l’assistant de {nom}', { nom: e.nom })}>{t('Régler')}</Button></div></Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      {modif && <ReglageEcole ecole={modif} occupe={occupe} onClose={() => setModif(null)} onValider={(e) => void envoyer(() => reglerEcoleIA(e), 'Réglage enregistré.')} />}
      {eteindre && (
        <Modal
          title="Éteindre l’assistant partout ?"
          lead="Plus aucune secrétaire ne pourra l’utiliser. Les réglages des écoles sont gardés."
          onClose={() => setEteindre(false)}
          footer={<><Button variant="ghost" onClick={() => setEteindre(false)}>{t('Annuler')}</Button><Button variant="danger" icon={Power} disabled={occupe} onClick={() => void envoyer(() => allumerIA(false), 'Assistant IA éteint.')}>{t('Éteindre partout')}</Button></>}
        >
          <p className="text-sm text-encre-doux">{t('Vous pourrez le rallumer à tout moment.')}</p>
        </Modal>
      )}
    </div>
  );
}

function ReglageEcole({ ecole, occupe, onClose, onValider }: { ecole: EcoleIA; occupe: boolean; onClose: () => void; onValider: (e: EcoleIA) => void }) {
  const [actif, setActif] = useState(ecole.actif);
  const [quota, setQuota] = useState(String(ecole.quota));
  const [periode, setPeriode] = useState(ecole.periode);
  const n = Number(quota);
  const juste = Number.isInteger(n) && n >= 1 && n <= QUOTA_MAX;
  return (
    <Modal
      title={ecole.nom}
      lead="Une question ou une fiche lue compte pour une demande. Une demande ratée n’est pas comptée."
      onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Annuler')}</Button><Button disabled={occupe || !juste} onClick={() => onValider({ ...ecole, actif, quota: n, periode })}>{t('Enregistrer')}</Button></>}
    >
      <label className="mb-4 flex min-h-11 cursor-pointer items-center gap-3 font-semibold text-encre">
        <input type="checkbox" checked={actif} onChange={(e) => setActif(e.target.checked)} className="size-5 accent-brand-700" />
        {t('Cette école peut utiliser l’assistant')}
      </label>
      <Grille>
        <Champ label="Nombre de demandes" erreur={!juste && 'Un nombre entre 1 et 500.'}><Saisie type="number" min={1} max={QUOTA_MAX} value={quota} onChange={(e) => setQuota(e.target.value)} /></Champ>
        <Champ label="Durée"><Liste value={periode} onChange={(e) => setPeriode(e.target.value as EcoleIA['periode'])} options={PERIODES} /></Champ>
      </Grille>
    </Modal>
  );
}
