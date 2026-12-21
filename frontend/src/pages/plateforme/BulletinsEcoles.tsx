import clsx from 'clsx';
import { AlertTriangle, Check, FileUp, RefreshCw, ServerCog } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Button, PageHeader, Panel, useToast } from '../../components/kit';
import { etablissements } from '../../data/demo';
import { api, ErreurApi, lireFichier, MODE_API } from '../../lib/api';
import { useServeur } from '../../lib/serveur';
import { t } from '@/lib/langue';

/*
 * Super Admin : Bulletins des écoles (décision 081).
 * 1. Choisir une école. 2. Importer son bulletin (PDF, PNG, JPG).
 * 3. Le serveur le lit (Tesseract) et le remplit avec un élève d'exemple : case « Rendu du serveur ».
 * 4. Valider : seule la secrétaire de cette école reçoit ce bulletin.
 *
 * Serveur : GET  /api/v1/plateforme/bulletins-ecoles
 *           POST /api/v1/plateforme/bulletins-ecoles/{ecole}           (fichier)
 *           GET  /api/v1/plateforme/bulletins-ecoles/modeles/{id}/rendu
 *           POST /api/v1/plateforme/bulletins-ecoles/modeles/{id}/valider
 * La démonstration n'a pas de serveur : la case 2 l'explique, « Valider » reste grisé.
 * Avec le serveur (MODE_API), le fichier part dès qu'il est choisi et le rendu revient dans la case 2.
 */

type EcoleApi = { id: number; nom: string; version_validee: number | null };
type ModeleApi = { id: number; version: number; statut: string; manquants: string[]; a_un_rendu: boolean };
const ECOLES_DEMO: EcoleApi[] = etablissements.map((e) => ({ id: e.id, nom: e.nom, version_validee: null }));
const messageErreur = (x: unknown) => (x instanceof ErreurApi ? x.premier : 'Le serveur ne répond pas. Réessayez.');

const TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const TAILLE_MAX = 10 * 1024 * 1024;
/** Format A4 tant que rien n'est importé. */
const RAPPORT_A4 = 210 / 297;
/** Bornes de la forme affichée : une bande de 1 pixel ne doit pas déformer la page. */
const RAPPORT_MIN = 0.3;
const RAPPORT_MAX = 3;

type Fichier = { nom: string; type: string; url: string; rapport: number };

const borner = (r: number) => (Number.isFinite(r) && r > 0 ? Math.min(RAPPORT_MAX, Math.max(RAPPORT_MIN, r)) : RAPPORT_A4);

export default function BulletinsEcoles() {
  const toast = useToast();
  const idEcole = useId();
  const idAide = useId();
  const idChanger = useId();
  const champ = useRef<HTMLInputElement>(null);
  const [ecole, setEcole] = useState('');
  const [fichier, setFichier] = useState<Fichier | null>(null);
  const [survol, setSurvol] = useState(false);
  const serveur = useServeur<EcoleApi[]>(MODE_API ? '/plateforme/bulletins-ecoles' : null);
  const ecoles = MODE_API ? (serveur.donnees ?? []) : ECOLES_DEMO;
  const [modele, setModele] = useState<ModeleApi | null>(null);
  const [rendu, setRendu] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  useEffect(() => () => { if (rendu) URL.revokeObjectURL(rendu); }, [rendu]);

  // Libère l'adresse temporaire du fichier quand il est remplacé ou quand on quitte la page.
  const url = fichier?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  // Après un import, le focus passe sur « Changer » (le bouton « Choisir » a disparu).
  useEffect(() => { if (url) document.getElementById(idChanger)?.focus(); }, [url, idChanger]);

  const rapport = fichier?.rapport ?? RAPPORT_A4;
  const choisie = ecoles.find((e) => String(e.id) === ecole);
  const nomEcole = choisie?.nom;

  const choisir = (f: File | undefined) => {
    if (!f) return;
    if (!TYPES.includes(f.type)) return toast(t('Le bulletin doit être un PDF, une image PNG ou une image JPG.'));
    if (f.size > TAILLE_MAX) return toast(t('Le bulletin ne doit pas dépasser 10 Mo.'));
    // La forme réelle d'une image est lue quand elle s'affiche (onLoad) : A4 en attendant.
    setFichier({ nom: f.name, type: f.type, url: URL.createObjectURL(f), rapport: RAPPORT_A4 });
    if (MODE_API) void envoyer(f);
  };

  // On ignore une réponse arrivée après un changement d'école, un autre fichier ou un départ de la page.
  const tour = useRef(0);
  useEffect(() => () => { tour.current += 1; }, []);
  const envoyer = async (f: File) => {
    const moi = ++tour.current;
    setModele(null);
    setRendu(null);
    setErreur('');
    setEnvoi(true);
    const corps = new FormData();
    corps.append('fichier', f);
    try {
      const r = await api<{ data: ModeleApi }>(`/plateforme/bulletins-ecoles/${ecole}`, 'POST', corps);
      if (moi !== tour.current) return;
      setModele(r.data);
      if (r.data.a_un_rendu) {
        const image = await lireFichier(`/plateforme/bulletins-ecoles/modeles/${r.data.id}/rendu`, 'Le rendu');
        if (moi === tour.current) setRendu(URL.createObjectURL(image));
      }
    } catch (x) {
      if (moi === tour.current) setErreur(messageErreur(x));
    } finally {
      if (moi === tour.current) setEnvoi(false);
    }
  };

  const valider = async () => {
    if (!modele) return;
    setEnvoi(true);
    try {
      const r = await api<{ data: ModeleApi }>(`/plateforme/bulletins-ecoles/modeles/${modele.id}/valider`, 'POST');
      setModele(r.data);
      toast(t('Bulletin validé : l’école « {nomEcole} » utilise maintenant la version {version}.', { nomEcole: String(nomEcole), version: r.data.version }));
      serveur.recharger();
    } catch (x) {
      setErreur(messageErreur(x));
    } finally {
      setEnvoi(false);
    }
  };

  const changerEcole = (valeur: string) => {
    tour.current += 1;
    setEnvoi(false);
    setEcole(valeur);
    setFichier(null); // un bulletin choisi pour une école ne passe pas à une autre
    setModele(null);
    setRendu(null);
    setErreur('');
  };

  const deposer = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setSurvol(false);
    if (ecole) choisir(e.dataTransfer.files[0]);
  };

  return (
    <>
      {!MODE_API && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-feutre-50 px-4 py-2.5 text-[13.5px] font-semibold text-feutre-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('Démonstration — le fichier reste dans ce navigateur. Le rendu est préparé par le serveur : il s’affiche quand le serveur est branché.')}
        </div>
      )}
      <PageHeader title={t('Bulletins des écoles')} lead="Importez le bulletin d’une école. Après validation, il remplace le bulletin de cette école seulement." />

      <label htmlFor={idEcole} className="field-label">{t('École')}</label>
      <select id={idEcole} value={ecole} onChange={(e) => changerEcole(e.target.value)} disabled={envoi} className="field-input mb-6 max-w-md">
        <option value="">{t('Choisir une école…')}</option>
        {ecoles.map((e) => (
          <option key={e.id} value={e.id}>{t(e.nom)}{e.version_validee ? t(' (version {version_validee} en service)', { version_validee: e.version_validee }) : ''}</option>
        ))}
      </select>
      {serveur.erreur && <p role="alert" className="-mt-4 mb-6 text-[13px] text-stylo-700">{t(serveur.erreur)}</p>}

      <div className="grid gap-5 md:grid-cols-2">
        <Panel className="p-4 sm:p-5">
          <EnTete numero={1} titre={t('Importer')} action={fichier && (
            <Button id={idChanger} variant="secondary" size="sm" icon={RefreshCw} disabled={envoi} onClick={() => champ.current?.click()}>{t('Changer')}</Button>
          )} />
          <div style={{ aspectRatio: rapport }} className="w-full overflow-hidden rounded-lg">
            {fichier ? (
              fichier.type === 'application/pdf'
                ? <iframe title={t('Bulletin importé : {nom}', { nom: fichier.nom })} src={fichier.url} referrerPolicy="no-referrer" className="size-full border border-papier-ligne bg-white" />
                : (
                  <img
                    src={fichier.url}
                    alt={t('Bulletin importé : {nom}', { nom: fichier.nom })}
                    onLoad={(e) => {
                      const r = borner(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight);
                      setFichier((f) => (f && f.url === fichier.url ? { ...f, rapport: r } : f));
                    }}
                    onError={() => {
                      setFichier((f) => (f && f.url === fichier.url ? null : f));
                      toast(t('Cette image n’a pas pu être ouverte.'));
                    }}
                    className="size-full border border-papier-ligne bg-white object-contain"
                  />
                )
            ) : (
              <div
                role="group"
                aria-label={t('Zone de dépôt du bulletin')}
                onDragOver={(e) => { e.preventDefault(); if (ecole) setSurvol(true); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSurvol(false); }}
                onDrop={deposer}
                className={clsx(
                  'flex size-full flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-6 text-center transition-colors',
                  survol ? 'border-brand-500 bg-brand-50' : 'border-papier-ligne bg-papier',
                  !ecole && 'opacity-60',
                )}
              >
                <FileUp className="size-9 text-brand-500" aria-hidden />
                <p className="font-semibold">{t('Déposez le bulletin ici')}</p>
                <p className="text-[13px] text-encre-doux">{t('PDF, PNG ou JPG · 10 Mo au plus')}</p>
                <Button size="sm" onClick={() => champ.current?.click()} disabled={!ecole}>{t('Choisir un fichier')}</Button>
                {!ecole && <p className="text-[13px] text-encre-doux">{t('Choisissez d’abord une école.')}</p>}
              </div>
            )}
          </div>
          <input
            ref={champ}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
            hidden
            onChange={(e) => { choisir(e.target.files?.[0]); e.target.value = ''; }}
          />
          <p role="status" className="mt-2 truncate text-[13px] text-encre-doux">
            {fichier ? t('Bulletin chargé : {nom}', { nom: fichier.nom }) : ''}
          </p>
        </Panel>

        <Panel className="p-4 sm:p-5">
          <EnTete numero={2} titre={t('Rendu du serveur')} />
          {MODE_API ? (
            <div style={{ aspectRatio: rapport }} className="w-full overflow-hidden rounded-lg">
              {rendu ? (
                <img src={rendu} alt={t('Rendu du serveur, version {v1}', { v1: modele?.version ?? '' })} className="size-full border border-papier-ligne bg-white object-contain" />
              ) : (
                <div className="flex size-full flex-col items-center justify-center gap-3 rounded-lg border border-papier-ligne bg-papier px-6 text-center">
                  <ServerCog className="size-9 text-encre-pale" aria-hidden />
                  <p role="status" className="max-w-xs text-[13px] text-encre-doux">
                    {envoi ? t('Le serveur lit le bulletin… (quelques secondes)') : erreur ? '' : modele ? t('Le serveur n’a pas pu préparer de rendu pour ce fichier.') : t('Le bulletin préparé par le serveur s’affichera ici.')}
                  </p>
                </div>
              )}
            </div>
          ) : (
          <div style={{ aspectRatio: rapport }} className="flex w-full flex-col items-center justify-center gap-3 rounded-lg border border-papier-ligne bg-papier px-6 text-center">
            <ServerCog className="size-9 text-encre-pale" aria-hidden />
            {fichier ? (
              <>
                <p className="font-semibold">{t('Pas de serveur dans la démonstration')}</p>
                <p className="max-w-xs text-[13px] text-encre-doux">
                  {t('Avec le serveur, le bulletin importé apparaît ici, rempli avec un élève d’exemple aux places trouvées (nom, classe, notes, moyenne, rang).')}
                </p>
              </>
            ) : (
              <p className="max-w-xs text-[13px] text-encre-doux">{t('Le bulletin préparé par le serveur s’affichera ici.')}</p>
            )}
          </div>
          )}
          {modele && modele.manquants.length > 0 && (
            <p className="mt-2 text-[13px] text-feutre-700">{t('Places non trouvées :')} {modele.manquants.join(', ')}.</p>
          )}
          {erreur && <p role="alert" className="mt-2 text-[13px] text-stylo-700">{t(erreur)}</p>}
        </Panel>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        <p id={idAide} className="text-[13px] text-encre-doux">
          {nomEcole ? t('Après validation, seule l’école « {nomEcole} » reçoit ce bulletin.', { nomEcole }) : t('Choisissez une école et importez son bulletin.')}
          {MODE_API ? (modele?.statut === 'valide' ? t(' Ce bulletin est validé.') : '') : t(' Disponible quand le serveur est branché.')}
        </p>
        <Button
          icon={Check}
          disabled={!MODE_API || envoi || modele?.statut !== 'a_valider'}
          onClick={() => void valider()}
          aria-describedby={idAide}
          className="bg-valide text-white"
        >
          {t('Valider')}
        </Button>
      </div>
    </>
  );
}

function EnTete({ numero, titre, action }: { numero: number; titre: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2.5 text-[17px] font-semibold">
        <span className="grid size-7 place-items-center rounded-full bg-brand-600 text-[13px] text-white">{numero}</span>
        {t(titre)}
      </h2>
      {action}
    </div>
  );
}
