import clsx from 'clsx';
import { Check, Plus, Trash2 } from 'lucide-react';
import { Button, IconButton, Pill } from '@/components/kit';
import type { CaseDouteuse } from '@/lib/iaServeur';
import { LIENS, type Lien } from '@/lib/elevesServeur';
import type { ClasseServeur } from '@/lib/structureServeur';
import { Champ, dateFr, Liste, Saisie } from './commun';
import { nombreDeDoutes, parentVide, toutEstJuste, type LigneFiche, type ParentFiche } from './ficheLignes';
import { t } from '@/lib/langue';

const SEXES = [{ value: '', label: 'Choisir…' }, { value: 'M', label: 'Garçon' }, { value: 'F', label: 'Fille' }];
const CHOIX_LIENS = [{ value: '', label: 'Choisir…' }, ...LIENS];
const PARENTS_MAX = 4;

interface Props { numero: number; ligne: LigneFiche; classes: ClasseServeur[]; erreurs: Record<string, string>; onChange: (l: LigneFiche) => void }

/** Un élève lu sur la fiche : cases modifiables, orange tant qu'elles sont à vérifier. */
export function LigneEleve({ numero, ligne: l, classes, erreurs, onChange }: Props) {
  // Corriger une case vaut vérification.
  const changer = (champ: Partial<LigneFiche>, verifiee: CaseDouteuse) => onChange({ ...l, ...champ, aVerifier: l.aVerifier.filter((c) => c !== verifiee) });
  const changerParent = (i: number, champ: Partial<ParentFiche>, verifiee: CaseDouteuse) =>
    onChange({ ...l, parents: l.parents.map((p, j) => (j === i ? { ...p, ...champ, aVerifier: p.aVerifier.filter((c) => c !== verifiee) } : p)) });
  const props = (c: CaseDouteuse, doutes = l.aVerifier) => ({
    className: clsx(doutes.includes(c) && 'bg-orange-50 ring-2 ring-orange'),
    'aria-description': doutes.includes(c) ? t('À vérifier') : undefined,
  });
  const nomComplet = `${l.nom} ${l.prenom}`.trim() || t('Élève {n}', { n: numero });

  return (
    <li className={clsx('rounded-[22px] bg-white p-4 shadow-feuille sm:p-5', !l.garder && 'opacity-75')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={l.garder} onChange={(e) => onChange({ ...l, garder: e.target.checked })} className="size-5 shrink-0 accent-brand-700" />
          <span className="min-w-0 truncate font-semibold text-encre">{numero}. {nomComplet}</span>
        </label>
        {l.existe && <Pill tone="stylo">{t('Existe déjà ?')}</Pill>}
        {l.garder && nombreDeDoutes(l) > 0 && <Button size="sm" variant="secondary" icon={Check} onClick={() => onChange(toutEstJuste(l))}>{t('Tout est juste')}</Button>}
      </div>
      {l.existe && <p className="mt-1 text-[13px] text-stylo-700">{t('Un élève de ce nom est déjà dans l’école : né(e) le {date}, matricule {matricule}. Cochez seulement si c’est une autre personne.', { date: dateFr(l.existe.date_naissance), matricule: l.existe.matricule ?? '-' })}</p>}
      {!l.garder && <p className="mt-1 text-[13px] text-encre-doux">{t('Cet élève ne sera pas enregistré.')}</p>}
      {erreurs[''] && <p role="alert" className="mt-1 text-[13px] font-medium text-stylo">{t(erreurs[''])}</p>}

      {l.garder && (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Champ label="Nom" erreur={erreurs['eleve.nom']}><Saisie {...props('nom')} value={l.nom} maxLength={100} onChange={(e) => changer({ nom: e.target.value }, 'nom')} /></Champ>
            <Champ label="Prénom" erreur={erreurs['eleve.prenom']}><Saisie {...props('prenom')} value={l.prenom} maxLength={100} onChange={(e) => changer({ prenom: e.target.value }, 'prenom')} /></Champ>
            <Champ label="Sexe" erreur={erreurs['eleve.sexe']}><Liste {...props('sexe')} value={l.sexe} onChange={(e) => changer({ sexe: e.target.value }, 'sexe')} options={SEXES} /></Champ>
            <Champ label="Date de naissance" erreur={erreurs['eleve.date_naissance']}><Saisie {...props('date_naissance')} type="date" value={l.date_naissance} onChange={(e) => changer({ date_naissance: e.target.value }, 'date_naissance')} /></Champ>
            <Champ label="Classe" className="sm:col-span-2" erreur={erreurs.classe_id} aide={!l.classe_id && l.classe_lue ? t('Écrit sur la feuille : « {classe} »', { classe: l.classe_lue }) : undefined}>
              <Liste {...props('classe')} value={l.classe_id} onChange={(e) => changer({ classe_id: e.target.value }, 'classe')} options={[{ value: '', label: 'Choisir…' }, ...classes.map((c) => ({ value: String(c.id), label: c.nom }))]} />
            </Champ>
          </div>
          {l.parents.map((p, i) => (
            <fieldset key={i} className="mt-4 rounded-xl bg-papier/60 p-3">
              <legend className="sr-only">{t('Parent {n}', { n: i + 1 })}</legend>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[13px] font-semibold text-encre-doux">{t('Parent {n}', { n: i + 1 })}</span>
                {l.parents.length > 1 && <IconButton icon={Trash2} label={t('Retirer le parent {n}', { n: i + 1 })} onClick={() => onChange({ ...l, parents: l.parents.filter((_, j) => j !== i) })} />}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Champ label="Nom" erreur={erreurs[`eleve.tuteurs.${i}.nom`]}><Saisie {...props('parent_nom', p.aVerifier)} value={p.nom} maxLength={100} onChange={(e) => changerParent(i, { nom: e.target.value }, 'parent_nom')} /></Champ>
                <Champ label="Prénom" erreur={erreurs[`eleve.tuteurs.${i}.prenom`]}><Saisie value={p.prenom} maxLength={100} onChange={(e) => changerParent(i, { prenom: e.target.value }, 'parent_nom')} /></Champ>
                <Champ label="Téléphone" erreur={erreurs[`eleve.tuteurs.${i}.telephone`]}><Saisie {...props('parent_telephone', p.aVerifier)} type="tel" value={p.telephone} maxLength={30} onChange={(e) => changerParent(i, { telephone: e.target.value }, 'parent_telephone')} /></Champ>
                <Champ label="Lien avec l’élève" erreur={erreurs[`eleve.tuteurs.${i}.lien`]}><Liste {...props('parent_lien', p.aVerifier)} value={p.lien} onChange={(e) => changerParent(i, { lien: e.target.value as Lien | '' }, 'parent_lien')} options={CHOIX_LIENS} /></Champ>
              </div>
            </fieldset>
          ))}
          {l.parents.length < PARENTS_MAX && <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={() => onChange({ ...l, parents: [...l.parents, parentVide] })}>{t('Ajouter un parent')}</Button>}
        </>
      )}
    </li>
  );
}
