import { Camera, Check, ExternalLink, FileText, Loader2, Lock, RotateCcw, ScanText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bloc } from '@/components/espace';
import { Button, Modal, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import { changerFiche, lireFiche, useFiche, viderFiche } from '@/lib/ficheEnCours';
import { allegerPhoto, enregistrerFichePapier, FICHE_MAX_OCTETS, lireEtatIA, lireFichePapier, type EtatIA } from '@/lib/iaServeur';
import { chargerClasses } from '@/lib/structureServeur';
import { Note } from './commun';
import { nombreDeDoutes, versEnvoi, versLignes, type LigneFiche } from './ficheLignes';
import { LigneEleve } from './LigneEleve';
import { t } from '@/lib/langue';

/*
 * Fiche papier : photo -> l'IA lit -> la secrétaire compare, corrige, retire -> elle confirme.
 * Rien n'est enregistré avant « Oui, enregistrer ». La photo n'est pas gardée sur le serveur.
 */

const FORMATS = 'image/jpeg,image/png,image/webp,application/pdf';
const message = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);

interface Props { proprietaire: string; bloque: string | null; compteur: ReactNode; cout: string; onCompteur: (e: EtatIA) => void }

export function FichePapier({ proprietaire, bloque, compteur, cout, onCompteur }: Props) {
  const toast = useToast();
  const champ = useRef<HTMLInputElement>(null);
  const { photo, occupe, lue, lignes, classes, erreurs, probleme } = useFiche(proprietaire);
  const changer = (suite: Parameters<typeof changerFiche>[1]) => changerFiche(proprietaire, suite);
  const [confirme, setConfirme] = useState(false);
  const [recommence, setRecommence] = useState(false);

  const apercu = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (apercu) URL.revokeObjectURL(apercu); }, [apercu]);

  const vider = () => {
    viderFiche(proprietaire);
    setConfirme(false);
    setRecommence(false);
  };

  const choisir = async (f: File | undefined) => {
    if (!f) return;
    viderFiche(proprietaire);
    if (!FORMATS.split(',').includes(f.type)) return changer({ probleme: 'La fiche doit être une photo (JPG, PNG, WebP) ou un PDF.' });
    changer({ occupe: 'photo' });
    const legere = await allegerPhoto(f);
    changer({ occupe: null, ...(legere.size > FICHE_MAX_OCTETS ? { probleme: 'La fiche ne doit pas dépasser 8 Mo.' } : { photo: legere }) });
  };

  /** Une seule action à la fois, même avec un double clic. */
  const faire = async (quoi: 'lecture' | 'envoi', travail: () => Promise<void>, siErreur: (e: unknown) => void) => {
    if (lireFiche(proprietaire).occupe) return;
    changer({ occupe: quoi, probleme: '', erreurs: {} });
    try {
      await travail();
    } catch (e: unknown) {
      siErreur(e);
    } finally {
      changer({ occupe: null });
    }
  };

  const lire = () => faire('lecture', async () => {
    if (!photo) return;
    // Les classes d'abord : sans elles, la relecture est impossible et la demande serait perdue.
    const lesClasses = await chargerClasses();
    const { data, compteur: apres } = await lireFichePapier(photo);
    onCompteur(apres);
    if (data.eleves.length === 0) return changer({ probleme: 'Aucun élève trouvé sur cette fiche. Reprenez la photo bien à plat, avec de la lumière.' });
    changer({ lue: data, lignes: versLignes(data.eleves), classes: lesClasses });
  }, (e) => {
    changer({ probleme: message(e, 'La fiche n’a pas pu être lue. Réessayez.') });
    lireEtatIA().then(onCompteur, () => undefined);
  });

  const gardees = lignes.filter((l) => l.garder);
  const douteuses = gardees.reduce((n, l) => n + nombreDeDoutes(l), 0);

  const enregistrer = () => faire('envoi', async () => {
    if (!lue) return;
    const n = await enregistrerFichePapier(lue.demande_id, versEnvoi(gardees));
    toast(t('{n} élève(s) enregistré(s). La fiche est terminée.', { n }));
    vider();
  }, (e) => {
    setConfirme(false);
    changer({
      probleme: message(e, 'L’enregistrement a échoué. Aucun élève n’a été ajouté.'),
      erreurs: e instanceof ErreurApi ? erreursParLigne(e.champs, gardees) : {},
    });
  });

  const corriger = (avant: LigneFiche, apres: LigneFiche) => changer({
    lignes: lignes.map((x) => (x.cle === avant.cle ? apres : x)),
    // Un parent retiré : les autres changent de numéro, les anciennes erreurs ne veulent plus rien dire.
    ...(apres.parents.length < avant.parents.length && { erreurs: { ...erreurs, [avant.cle]: {} } }),
  });

  const alerte = probleme && <p role="alert" className="rounded-xl bg-stylo-50 px-4 py-3 text-sm font-semibold text-stylo-700">{t(probleme)}</p>;

  if (!lue) {
    return (
      <Bloc titre="Lire une fiche papier" action={compteur} icone={ScanText}>
        <div className="max-w-2xl space-y-4">
          <p className="text-[15px] leading-relaxed text-encre-doux">{t('Prenez en photo votre feuille d’inscription. L’assistant recopie les noms des élèves et des parents dans un tableau. Vous comparez avec la feuille, vous corrigez, puis vous enregistrez.')}</p>
          {bloque ? (
            <p role="status" className="flex items-start gap-2 rounded-xl bg-papier px-3.5 py-3 text-[14px] text-encre-doux"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden />{t(bloque)}</p>
          ) : (
            <>
              <input ref={champ} type="file" accept={FORMATS} className="hidden" aria-label={t('Choisir la fiche papier')} onChange={(e) => { void choisir(e.target.files?.[0]); e.target.value = ''; }} />
              {!photo && <Button icon={occupe ? undefined : Camera} disabled={occupe !== null} onClick={() => champ.current?.click()}>{t(occupe ? 'Préparation de la photo…' : 'Choisir la fiche papier')}</Button>}
              {photo && apercu && (
                <>
                  <Apercu photo={photo} url={apercu} className="max-h-80" />
                  <Note ton="feutre">{t('Les noms écrits sur la feuille seront vus par Google, qui la lit pour nous. La photo n’est pas gardée sur notre serveur.')}</Note>
                  <p className="text-sm text-encre-doux">{cout}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button icon={occupe === 'lecture' ? undefined : Check} disabled={occupe !== null} onClick={() => void lire()}>{occupe === 'lecture' ? <><Loader2 className="size-4 animate-spin" aria-hidden />{t('Lecture en cours…')}</> : t('Envoyer et lire')}</Button>
                    <Button variant="ghost" disabled={occupe !== null} onClick={vider}>{t('Annuler')}</Button>
                  </div>
                  {occupe === 'lecture' && <p role="status" className="text-sm text-encre-doux">{t('Cela peut prendre jusqu’à une minute. Restez sur cette page.')}</p>}
                </>
              )}
            </>
          )}
          {alerte}
        </div>
      </Bloc>
    );
  }

  return (
    <div className="space-y-4">
      <Bloc titre="Comparez avec la feuille" icone={ScanText} action={<Button size="sm" variant="ghost" icon={RotateCcw} disabled={occupe !== null} onClick={() => setRecommence(true)}>{t('Tout annuler')}</Button>}>
        <p className="text-[15px] leading-relaxed text-encre-doux">{t('{n} élève(s) lu(s) pour l’année {annee}. Rien n’est encore enregistré. Les cases orange sont à vérifier.', { n: lignes.length, annee: lue.annee.libelle })}</p>
        {lue.il_en_reste && <div className="mt-3"><Note ton="feutre">{t('La feuille contient d’autres élèves qui ne sont pas dans cette liste. Après l’enregistrement, envoyez une photo de la suite.')}</Note></div>}
      </Bloc>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {photo && apercu && <div className="rounded-[22px] bg-white p-3 shadow-feuille xl:sticky xl:top-20"><Apercu photo={photo} url={apercu} className="max-h-72 xl:max-h-[calc(100dvh-160px)]" /></div>}
        <ol className="min-w-0 space-y-4">
          {lignes.map((l, i) => (
            <LigneEleve
              key={l.cle}
              numero={i + 1}
              ligne={l}
              classes={classes}
              erreurs={erreurs[l.cle] ?? {}}
              onChange={(suite) => corriger(l, suite)}
            />
          ))}
        </ol>
      </div>
      <div className="sticky bottom-0 z-10 -mx-1 space-y-2 rounded-[18px] bg-white p-3 shadow-leve ring-1 ring-papier-ligne">
        {alerte}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-encre-doux">{t('{n} élève(s) à enregistrer', { n: gardees.length })}{douteuses > 0 && <> · <b className="font-semibold text-orange">{t('{n} case(s) à vérifier', { n: douteuses })}</b></>}</p>
          <Button icon={Check} disabled={gardees.length === 0 || occupe !== null} onClick={() => setConfirme(true)}>{t('Enregistrer')}</Button>
        </div>
      </div>

      {confirme && (
        <Modal
          title={t('Enregistrer ces {n} élève(s) ?', { n: gardees.length })}
          lead="C’est vous qui validez : votre nom reste dans le journal de l’école."
          onClose={() => occupe === null && setConfirme(false)}
          footer={<>
            <Button variant="ghost" disabled={occupe !== null} onClick={() => setConfirme(false)}>{t('Non, je relis encore')}</Button>
            <Button icon={Check} disabled={occupe !== null} onClick={() => void enregistrer()}>{t(occupe === 'envoi' ? 'Enregistrement…' : 'Oui, enregistrer')}</Button>
          </>}
        >
          {douteuses > 0 && <div className="mb-3"><Note ton="feutre">{t('Il reste {n} case(s) orange que vous n’avez pas vérifiée(s).', { n: douteuses })}</Note></div>}
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {gardees.map((l) => <li key={l.cle}><b className="font-semibold text-encre">{l.nom} {l.prenom}</b> <span className="text-encre-doux">· {classes.find((c) => String(c.id) === l.classe_id)?.nom ?? t('classe à choisir')}</span></li>)}
          </ul>
        </Modal>
      )}
      {recommence && (
        <Modal
          title="Tout annuler ?"
          lead="La lecture et vos corrections seront perdues. Aucun élève ne sera enregistré."
          onClose={() => setRecommence(false)}
          footer={<><Button variant="ghost" onClick={() => setRecommence(false)}>{t('Non')}</Button><Button variant="danger" onClick={vider}>{t('Oui, tout annuler')}</Button></>}
        >
          <p className="text-sm text-encre-doux">{t('La demande déjà utilisée n’est pas rendue.')}</p>
        </Modal>
      )}
    </div>
  );
}

/** « lignes.2.eleve.nom » -> « eleve.nom », rangé sous l'élève envoyé en 3e. */
function erreursParLigne(champs: Record<string, string[]>, envoyees: LigneFiche[]): Record<number, Record<string, string>> {
  return Object.fromEntries(envoyees.map((l, i) => {
    const debut = `lignes.${i}`;
    return [l.cle, Object.fromEntries(Object.entries(champs).filter(([k]) => k === debut || k.startsWith(`${debut}.`)).map(([k, v]) => [k.slice(debut.length + 1), v[0]]))];
  }));
}

function Apercu({ photo, url, className }: { photo: File; url: string; className: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="block overflow-auto rounded-xl ring-1 ring-papier-ligne" title={t('Ouvrir la feuille en grand')}>
      {photo.type === 'application/pdf'
        ? <span className="flex items-center gap-2 p-4 text-sm font-semibold text-brand-700"><FileText className="size-5" aria-hidden />{t('Ouvrir la feuille en grand')}<ExternalLink className="size-4" aria-hidden /></span>
        : <img src={url} alt={t('Votre fiche papier')} className={`mx-auto object-contain ${className}`} />}
    </a>
  );
}
