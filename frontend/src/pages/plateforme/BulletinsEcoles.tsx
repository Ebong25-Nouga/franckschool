import clsx from 'clsx';
import { AlertTriangle, Check, FileUp, RefreshCw, ServerCog } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Button, PageHeader, Panel, useToast } from '../../components/kit';
import { etablissements } from '../../data/demo';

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
 */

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

  // Libère l'adresse temporaire du fichier quand il est remplacé ou quand on quitte la page.
  const url = fichier?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  // Après un import, le focus passe sur « Changer » (le bouton « Choisir » a disparu).
  useEffect(() => { if (url) document.getElementById(idChanger)?.focus(); }, [url, idChanger]);

  const rapport = fichier?.rapport ?? RAPPORT_A4;
  const nomEcole = etablissements.find((e) => String(e.id) === ecole)?.nom;

  const choisir = (f: File | undefined) => {
    if (!f) return;
    if (!TYPES.includes(f.type)) return toast('Le bulletin doit être un PDF, une image PNG ou une image JPG.');
    if (f.size > TAILLE_MAX) return toast('Le bulletin ne doit pas dépasser 10 Mo.');
    // La forme réelle d'une image est lue quand elle s'affiche (onLoad) : A4 en attendant.
    setFichier({ nom: f.name, type: f.type, url: URL.createObjectURL(f), rapport: RAPPORT_A4 });
  };

  const changerEcole = (valeur: string) => {
    setEcole(valeur);
    setFichier(null); // un bulletin choisi pour une école ne passe pas à une autre
  };

  const deposer = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setSurvol(false);
    if (ecole) choisir(e.dataTransfer.files[0]);
  };

  return (
    <>
      <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-feutre-50 px-4 py-2.5 text-[13.5px] font-semibold text-feutre-700">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        Démonstration — le fichier reste dans ce navigateur. Le rendu est préparé par le serveur : il s’affiche quand le serveur est branché.
      </div>
      <PageHeader title="Bulletins des écoles" lead="Importez le bulletin d’une école. Après validation, il remplace le bulletin de cette école seulement." />

      <label htmlFor={idEcole} className="field-label">École</label>
      <select id={idEcole} value={ecole} onChange={(e) => changerEcole(e.target.value)} className="field-input mb-6 max-w-md">
        <option value="">Choisir une école…</option>
        {etablissements.map((e) => (
          <option key={e.id} value={e.id}>{e.nom}</option>
        ))}
      </select>

      <div className="grid gap-5 md:grid-cols-2">
        <Panel className="p-4 sm:p-5">
          <EnTete numero={1} titre="Importer" action={fichier && (
            <Button id={idChanger} variant="secondary" size="sm" icon={RefreshCw} onClick={() => champ.current?.click()}>Changer</Button>
          )} />
          <div style={{ aspectRatio: rapport }} className="w-full overflow-hidden rounded-lg">
            {fichier ? (
              fichier.type === 'application/pdf'
                ? <iframe title={`Bulletin importé : ${fichier.nom}`} src={fichier.url} referrerPolicy="no-referrer" className="size-full border border-papier-ligne bg-white" />
                : (
                  <img
                    src={fichier.url}
                    alt={`Bulletin importé : ${fichier.nom}`}
                    onLoad={(e) => {
                      const r = borner(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight);
                      setFichier((f) => (f && f.url === fichier.url ? { ...f, rapport: r } : f));
                    }}
                    onError={() => {
                      setFichier((f) => (f && f.url === fichier.url ? null : f));
                      toast('Cette image n’a pas pu être ouverte.');
                    }}
                    className="size-full border border-papier-ligne bg-white object-contain"
                  />
                )
            ) : (
              <div
                role="group"
                aria-label="Zone de dépôt du bulletin"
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
                <p className="font-semibold">Déposez le bulletin ici</p>
                <p className="text-[13px] text-encre-doux">PDF, PNG ou JPG · 10 Mo au plus</p>
                <Button size="sm" onClick={() => champ.current?.click()} disabled={!ecole}>Choisir un fichier</Button>
                {!ecole && <p className="text-[13px] text-encre-doux">Choisissez d’abord une école.</p>}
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
            {fichier ? `Bulletin chargé : ${fichier.nom}` : ''}
          </p>
        </Panel>

        <Panel className="p-4 sm:p-5">
          <EnTete numero={2} titre="Rendu du serveur" />
          <div style={{ aspectRatio: rapport }} className="flex w-full flex-col items-center justify-center gap-3 rounded-lg border border-papier-ligne bg-papier px-6 text-center">
            <ServerCog className="size-9 text-encre-pale" aria-hidden />
            {fichier ? (
              <>
                <p className="font-semibold">Pas de serveur dans la démonstration</p>
                <p className="max-w-xs text-[13px] text-encre-doux">
                  Avec le serveur, le bulletin importé apparaît ici, rempli avec un élève d’exemple aux places trouvées (nom, classe, notes, moyenne, rang).
                </p>
              </>
            ) : (
              <p className="max-w-xs text-[13px] text-encre-doux">Le bulletin préparé par le serveur s’affichera ici.</p>
            )}
          </div>
        </Panel>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        <p id={idAide} className="text-[13px] text-encre-doux">
          {nomEcole ? `Après validation, seule l’école « ${nomEcole} » reçoit ce bulletin.` : 'Choisissez une école et importez son bulletin.'}
          {' '}Disponible quand le serveur est branché.
        </p>
        <Button icon={Check} disabled aria-describedby={idAide} className="bg-valide text-white">Valider</Button>
      </div>
    </>
  );
}

function EnTete({ numero, titre, action }: { numero: number; titre: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2.5 text-[17px] font-semibold">
        <span className="grid size-7 place-items-center rounded-full bg-brand-600 text-[13px] text-white">{numero}</span>
        {titre}
      </h2>
      {action}
    </div>
  );
}
