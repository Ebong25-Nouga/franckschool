import { Check, Info, Minus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { MODE_API } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { lireTarifs } from '@/lib/formules';
import { t } from '@/lib/langue';

/*
 * Offres de la plateforme (décision 040) et IA (décision 041).
 * Une « personne » de l'offre 1 = élève, administrateur ou secrétaire.
 */
type Offre = { id: string; nom: string; pour: string; mensuel: number | null; personnes: string; secretaires: string; recommande?: boolean; inclus: string[]; bloque?: string[] };

const offres: Offre[] = [
  {
    id: 'essentiel',
    nom: 'Essentiel',
    pour: 'Pour une petite école',
    mensuel: 25000,
    personnes: 'Jusqu’à 500 personnes',
    secretaires: '1 secrétaire',
    inclus: ['Élèves, inscriptions et classes', 'Notes, séquences et bulletins PDF', 'Caisse et reçus PDF', 'Espace enseignants', 'Journal des activités et restauration'],
    bloque: ['Espace parents', 'Paiement en ligne', 'Gestion des présences', 'Emploi du temps élèves et parents'],
  },
  {
    id: 'etablissement',
    nom: 'Établissement',
    pour: 'Pour un collège ou un lycée',
    mensuel: 50000,
    personnes: 'De 501 à 1 000 personnes',
    secretaires: 'Plusieurs secrétaires',
    recommande: true,
    inclus: ['Tout ce qui est dans Essentiel', 'Espace parents', 'Paiement en ligne de la scolarité', 'Appels, absences et retards', 'Emploi du temps élèves et parents', 'Droits étendus des secrétaires'],
  },
  {
    id: 'premium',
    nom: 'Premium',
    pour: 'Pour un grand établissement',
    mensuel: null,
    personnes: 'Plus de 1 000 personnes',
    secretaires: 'Plusieurs secrétaires',
    inclus: ['Tout ce qui est dans Établissement', 'Assistant IA des secrétaires : 15 demandes par jour', 'Messages aux parents préparés par l’IA', 'Confirmation avant chaque action de l’IA'],
  },
];

const comparaison: [string, (boolean | string)[]][] = [
  ['Personnes', ['500', '1 000', 'Plus de 1 000']],
  ['Comptes secrétaires', ['1', 'Plusieurs', 'Plusieurs']],
  ['Élèves, notes, bulletins PDF', [true, true, true]],
  ['Caisse et reçus PDF', [true, true, true]],
  ['Espace enseignants', [true, true, true]],
  ['Journal des activités', [true, true, true]],
  ['Espace parents', [false, true, true]],
  ['Paiement en ligne', [false, true, true]],
  ['Gestion des présences', [false, true, true]],
  ['Emploi du temps élèves et parents', [false, true, true]],
  ['Assistant IA (secrétaires)', [false, false, '15 demandes / jour']],
];

const fcfa = (n: number) => new Intl.NumberFormat('fr-FR').format(n);

/** Prix et limites tenus à jour par le Super Administrateur (page Formules et tarifs). */
function offresAJour(): Offre[] {
  const tarifs = lireTarifs();
  return offres.map((o) => {
    const f = tarifs.formules.find((x) => x.id === o.id);
    if (!f) return o;
    const personnes = f.max === null ? t('Plus de {n} personnes', { n: fcfa(f.min - 1) }) : f.min <= 1 ? t('Jusqu’à {n} personnes', { n: fcfa(f.max) }) : t('De {a} à {b} personnes', { a: fcfa(f.min), b: fcfa(f.max) });
    return { ...o, nom: f.nom, mensuel: f.mensuel, personnes };
  });
}

export function Tarifs({ onDemo }: { onDemo: () => void }) {
  const liste = offresAJour();
  const naviguer = useNavigate();
  // Mode serveur : une formule avec prix s'achète en ligne (lot 8b). La démonstration ne change pas.
  const enLigne = (o: Offre) => MODE_API && o.mensuel !== null;
  return (
    <section id="tarifs" className="scroll-mt-20 bg-white py-28">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <h2 className="font-display text-[36px] font-bold leading-[1.05] tracking-[-0.035em] sm:text-[48px]">{t('Des tarifs à la taille de votre école.')}</h2>
            <p className="mt-5 text-lg leading-relaxed text-encre-doux">{t('Un abonnement par établissement et par mois, sans frais d’installation, selon le nombre de personnes de votre école.')}</p>
          </div>
        </div>

        <p className="mt-8 flex items-start gap-2.5 rounded-xl bg-brand-50 px-4 py-3 text-[14px] text-encre">
          <Info className="mt-0.5 size-4 shrink-0 text-brand-700" aria-hidden />
          {t('Une personne, c’est un élève, l’administrateur ou une secrétaire.')}
        </p>

        <div className="mt-8 grid gap-5 lg:grid-cols-3">
          {liste.map((o) => {
            return (
              <article
                key={o.id}
                className={cn(
                  'relative flex flex-col rounded-3xl p-7',
                  o.recommande ? 'seyes bg-brand-950 text-white shadow-leve lg:-my-4 lg:py-11' : 'bg-papier',
                )}
              >
                {o.recommande && <Badge className="absolute -top-3 left-7 h-7 bg-feutre px-3 text-[13px] font-semibold text-encre">{t('Le plus choisi')}</Badge>}
                <h3 className="font-display text-2xl font-bold tracking-[-0.02em]">{t(o.nom)}</h3>
                <p className={cn('mt-1 text-[15px]', o.recommande ? 'text-brand-200' : 'text-encre-doux')}>{t(o.pour)}</p>
                <div className="mt-7">
                  {o.mensuel === null ? (
                    <>
                      <p className="font-display text-[40px] font-extrabold leading-none tracking-[-0.04em]">{t('Sur devis')}</p>
                      <p className={cn('mt-2 text-[14px]', o.recommande ? 'text-brand-200' : 'text-encre-doux')}>{t('Selon la taille de votre établissement')}</p>
                    </>
                  ) : (
                    <p className="flex items-baseline gap-2">
                      <span className="font-display text-[44px] font-extrabold leading-none tracking-[-0.04em] chiffres">{fcfa(o.mensuel)}</span>
                      <span className={cn('text-[15px] font-semibold', o.recommande ? 'text-brand-200' : 'text-encre-doux')}>{t('FCFA / mois')}</span>
                    </p>
                  )}
                </div>
                <p className={cn('mt-6 text-[15px] font-semibold', o.recommande ? 'text-white' : 'text-encre')}>{t(o.personnes)} · {t(o.secretaires)}</p>
                <ul className="mt-4 flex flex-1 flex-col gap-3">
                  {o.inclus.map((i) => (
                    <li key={i} className="flex items-start gap-2.5 text-[15px]">
                      <Check className={cn('mt-0.5 size-4 shrink-0', o.recommande ? 'text-feutre' : 'text-brand-700')} aria-hidden />
                      {t(i)}
                    </li>
                  ))}
                  {o.bloque?.map((i) => (
                    <li key={i} className="flex items-start gap-2.5 text-[15px] text-encre-pale">
                      <Minus className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <span><span className="sr-only">{t('Non inclus :')} </span>{t(i)}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  onClick={enLigne(o) ? () => naviguer('/inscription') : onDemo}
                  variant={o.recommande ? 'default' : 'outline'}
                  className={cn('mt-8 h-12 text-[15px] font-semibold', o.recommande && 'bg-feutre text-encre hover:bg-[#FFD93A]')}
                >
                  {o.mensuel === null ? t('Demander un devis') : enLigne(o) ? t('Inscrire mon école') : t('Demander une démonstration')}
                </Button>
              </article>
            );
          })}
        </div>

        {/* Comparaison détaillée */}
        <div className="mt-16 overflow-x-auto rounded-3xl ring-1 ring-papier-ligne">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <caption className="sr-only">{t('Comparaison des offres')}</caption>
            <thead>
              <tr className="border-b border-papier-ligne bg-papier">
                <th scope="col" className="px-6 py-4 font-semibold">{t('Comparer les offres')}</th>
                {liste.map((o) => <th key={o.id} scope="col" className="px-6 py-4 text-center font-display font-bold">{t(o.nom)}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-papier-ligne">
              {comparaison.map(([ligne, valeurs]) => (
                <tr key={ligne}>
                  <th scope="row" className="px-6 py-3.5 font-medium">{t(ligne)}</th>
                  {valeurs.map((v, i) => (
                    <td key={i} className={cn('px-6 py-3.5 text-center', i === 1 && 'bg-brand-50/50')}>
                      {v === true ? <Check className="mx-auto size-5 text-valide" aria-label={t('Inclus')} /> : v === false ? <Minus className="mx-auto size-5 text-encre-pale" aria-label={t('Non inclus')} /> : <span className="font-semibold chiffres">{t(v)}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
