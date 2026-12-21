import { localeDates } from '../../lib/langue';
/**
 * Paiement en ligne des écoles, vu par le Super Admin (décision 099), mode serveur seulement.
 * Chaque école colle elle-même ses clés Nelsius (Direction > Paramètres > Paiement en ligne).
 * Ici, Franck School voit qui est prêt et peut tout mettre en pause le jour où il travaille
 * sur le paiement en ligne. Une pause n'efface jamais les clés ; les paiements déjà lancés
 * sont quand même enregistrés.
 */
import { CreditCard, Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, EmptyState, Modal, PageHeader, Panel, PanelHead, Pill, Table, Td, useToast } from '../../components/kit';
import { ErreurApi } from '../../lib/api';
import { changerPauseEcole, changerPauseToutes, ecolesEnLigne, type EcoleEnLigne } from '../../lib/paiementEnLigneServeur';
import { Note } from '../secretariat/commun';
import { t } from '@/lib/langue';

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const depuis = (iso: string) => new Date(iso).toLocaleString(localeDates(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function Etat({ e }: { e: EcoleEnLigne }) {
  if (e.bloque) return <Pill tone="stylo">{t('En pause')}</Pill>;
  if (!e.configure) return <Pill tone="neutre">{t('Pas de clés')}</Pill>;
  return <Pill tone="valide">{t('Ouvert aux parents')}</Pill>;
}

function Compteur({ nombre, texte, couleur }: { nombre: number; texte: string; couleur: string }) {
  return (
    <li className="rounded-xl2 bg-white px-5 py-4 shadow-feuille">
      <span className={`block text-2xl font-bold ${couleur}`}>{nombre}</span>
      <span className="text-sm text-encre-doux">{t(texte)}</span>
    </li>
  );
}

export default function PaiementsEnLigne() {
  const toast = useToast();
  const [ecoles, setEcoles] = useState<EcoleEnLigne[] | null>(null);
  const [probleme, setProbleme] = useState('');
  const [envoi, setEnvoi] = useState<number | 'tout' | null>(null);
  const [confirmer, setConfirmer] = useState<'bloquer' | 'debloquer' | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let actif = true;
    ecolesEnLigne()
      .then((l) => { if (actif) { setEcoles(l); setProbleme(''); } })
      .catch((e: unknown) => actif && setProbleme(erreur(e, 'La liste des écoles n’a pas pu être chargée.')));
    return () => { actif = false; };
  }, [version]);

  const changerEcole = async (e: EcoleEnLigne) => {
    if (envoi !== null) return;
    setEnvoi(e.id);
    try {
      const maj = await changerPauseEcole(e.id, !e.bloque);
      setEcoles((l) => l?.map((x) => (x.id === maj.id ? maj : x)) ?? l);
      toast(maj.bloque ? t('Paiement en ligne de {nom} mis en pause.', { nom: maj.nom }) : t('Paiement en ligne de {nom} repris.', { nom: maj.nom }));
    } catch (err: unknown) {
      toast(erreur(err, 'Le changement a échoué.'));
    } finally {
      setEnvoi(null);
    }
  };

  const changerToutes = async () => {
    if (!confirmer || envoi !== null) return;
    const bloquer = confirmer === 'bloquer';
    setEnvoi('tout');
    try {
      const { changees } = await changerPauseToutes(bloquer);
      toast(changees === 0 ? t('Rien à changer.') : t('{changees} école(s) {v2}.', { changees, v2: bloquer ? 'mise(s) en pause' : 'reprise(s)' }));
      // Recharge avant de rendre la main : une liste ancienne ne peut pas écraser un clic suivant.
      await ecolesEnLigne().then(
        (l) => { setEcoles(l); setProbleme(''); },
        (e: unknown) => setProbleme(erreur(e, 'Le changement est fait, mais la liste n’a pas pu être rechargée.')),
      );
    } catch (err: unknown) {
      toast(erreur(err, 'Le changement a échoué.'));
    } finally {
      setEnvoi(null);
      setConfirmer(null);
    }
  };

  const enPause = ecoles?.filter((e) => e.bloque).length ?? 0;
  const ouvertes = ecoles?.filter((e) => e.configure && !e.bloque).length ?? 0;
  const sansCles = ecoles?.filter((e) => !e.configure && !e.bloque).length ?? 0;

  return (
    <>
      <PageHeader
        kicker="Plateforme"
        title={t('Paiement en ligne des écoles')}
        lead="Chaque école colle ses clés Nelsius dans ses Paramètres. Ici, vous pouvez mettre en pause une école, ou toutes, le temps d’un travail. Les clés ne sont jamais effacées."
        actions={
          <>
            <Button variant="danger" icon={Pause} disabled={!ecoles || envoi !== null || enPause === ecoles.length} onClick={() => setConfirmer('bloquer')}>{t('Tout mettre en pause')}</Button>
            <Button variant="secondary" icon={Play} disabled={!ecoles || envoi !== null || enPause === 0} onClick={() => setConfirmer('debloquer')}>{t('Tout reprendre')}</Button>
          </>
        }
      />

      {ecoles && (
        <ul className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label={t('Résumé')}>
          <Compteur nombre={ouvertes} texte={t('ouverte(s) aux parents')} couleur="text-valide-700" />
          <Compteur nombre={enPause} texte={t('en pause')} couleur="text-stylo-700" />
          <Compteur nombre={sansCles} texte={t('sans clés (paiement au secrétariat)')} couleur="text-encre-doux" />
        </ul>
      )}

      <Panel>
        <PanelHead title={t('Écoles')} hint={ecoles ? `${ecoles.length} au total` : undefined} />
        {probleme && (
          <div role="alert" className="mx-6 mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-stylo-50 px-4 py-3 text-sm font-semibold text-stylo-700">
            {t(probleme)}
            <Button size="sm" variant="ghost" onClick={() => setVersion((v) => v + 1)}>{t('Réessayer')}</Button>
          </div>
        )}
        {!ecoles ? (
          !probleme && 
<p role="status" className="px-6 pb-6 text-sm text-encre-doux">{t('Chargement…')}</p>
        ) : ecoles.length === 0 ? (
          <EmptyState icon={CreditCard} title={t('Aucune école')} text="Aucune école n’est encore ouverte sur la plateforme." />
        ) : (
          <Table caption="Paiement en ligne par école" head={['École', 'Clés Nelsius', 'État', { label: 'Action', align: 'right' }]} minWidth={640}>
            {ecoles.map((e) => (
              <tr key={e.id} className="border-t border-papier-ligne">
                <Td className="font-semibold">{t(e.nom)}</Td>
                <Td>
                  {e.configure ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <Pill tone={e.mode === 'test' ? 'feutre' : 'encre'} dot={false}>{e.mode === 'test' ? t('Test') : t('Réel')}</Pill>
                      <span className="text-encre-doux">…{e.fin_cle}</span>
                    </span>
                  ) : (
                    <span className="text-encre-doux">{t('Pas encore collées')}</span>
                  )}
                </Td>
                <Td>
                  <Etat e={e} />
                  {e.bloque && e.bloque_a && <span className="mt-1 block text-xs text-encre-doux">{t('Depuis le')} {depuis(e.bloque_a)}</span>}
                </Td>
                <Td>
                  <div className="flex justify-end">
                    <Button size="sm" variant={e.bloque ? 'primary' : 'ghost'} icon={e.bloque ? Play : Pause} disabled={envoi !== null} onClick={() => void changerEcole(e)} aria-label={t('{v1} le paiement en ligne de {nom}', { v1: e.bloque ? 'Reprendre' : 'Mettre en pause', nom: e.nom })}>
                      {e.bloque ? t('Reprendre') : t('Mettre en pause')}
                    </Button>
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <div className="mt-6">
        <Note>
          {t('Pendant une pause, les parents voient « en pause, payez au secrétariat » et l’école voit « En pause par Franck School » : elle peut changer ses clés mais pas lever la pause. Un paiement commencé avant la pause est quand même enregistré, avec son reçu. Chaque pause et chaque reprise est notée dans le journal.')}
        </Note>
      </div>

      {confirmer && (
        <Modal
          title={confirmer === 'bloquer' ? t('Mettre en pause toutes les écoles ?') : t('Reprendre toutes les écoles ?')}
          lead={confirmer === 'bloquer'
            ? 'Plus aucun parent ne pourra lancer un paiement en ligne, dans aucune école. Les clés restent enregistrées.'
            : 'Toutes les écoles en pause repartent, même celles mises en pause une par une. Celles qui ont des clés seront de nouveau ouvertes aux parents.'}
          onClose={() => setConfirmer(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmer(null)}>{t('Annuler')}</Button>
              <Button variant={confirmer === 'bloquer' ? 'danger' : 'primary'} icon={confirmer === 'bloquer' ? Pause : Play} disabled={envoi !== null} onClick={() => void changerToutes()}>
                {confirmer === 'bloquer' ? t('Tout mettre en pause') : t('Tout reprendre')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-encre-doux">{t('Les paiements déjà faits et les reçus ne changent pas.')}</p>
        </Modal>
      )}
    </>
  );
}
