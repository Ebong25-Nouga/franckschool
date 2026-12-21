import { Archive, BookMarked, Lock, Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Bloc, Chiffre, Titre } from '@/components/espace';
import { EmptyState, Pill, SearchInput, Table, Td } from '@/components/kit';
import { ecole } from '@/lib/api';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import { t } from '@/lib/langue';

/**
 * Anciennes années en mode serveur (lot 9e, décision 074) : années archivées, lecture seule.
 * Exemple : en 2026-2027, la secrétaire ouvre 2025-2026 et retrouve la décision de fin
 * d'année de Luc et sa classe de réinscription.
 */
interface AnneeArchivee { id: number; libelle: string; effectif: number; taux_reussite: number | null; recettes: number | null }
interface EleveArchive { eleve_id: number; matricule: string; nom: string; prenom: string; classe: string; decision: string | null; reinscrit: boolean; classe_suivante: string | null }

const DECISIONS: Record<string, { label: string; tone: 'valide' | 'stylo' | 'orange' }> = {
  admis: { label: 'Admis', tone: 'valide' },
  redouble: { label: 'Redouble', tone: 'orange' },
  exclu: { label: 'Exclu', tone: 'stylo' },
};

export function AnneesServeur() {
  const annees = useServeur<AnneeArchivee[]>(ecole('/anciennes-annees'));
  const [choisie, setChoisie] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [recherche, setRecherche] = useState('');

  useEffect(() => {
    const minuteur = setTimeout(() => setRecherche(q.trim()), 250);
    return () => clearTimeout(minuteur);
  }, [q]);

  const id = choisie ?? annees.donnees?.[0]?.id ?? null;
  const detail = useServeur<{ annee: AnneeArchivee; eleves: EleveArchive[] }>(
    id === null ? null : ecole(`/anciennes-annees/${id}${recherche ? `?recherche=${encodeURIComponent(recherche)}` : ''}`),
  );

  return (
    <>
      <Titre titre={t('Anciennes années')} texte={t('Consultez les années scolaires passées. Elles sont archivées : rien ne peut y être modifié.')} action={<Pill tone="neutre"><Lock className="size-3" aria-hidden /> {t('Lecture seule')}</Pill>} />
      <AttenteServeur {...annees}>
        {(liste) => liste.length === 0 ? (
          <EmptyState icon={Archive} title={t('Aucune année archivée')} text="Une année apparaît ici quand l’administrateur la clôture et en ouvre une nouvelle." />
        ) : (
          <>
            <div className="mb-5 flex flex-wrap gap-2">
              {liste.map((x) => (
                <button key={x.id} type="button" onClick={() => setChoisie(x.id)} aria-pressed={x.id === id} className={`min-h-11 cursor-pointer rounded-xl px-4 text-sm font-semibold ring-1 ring-inset ${x.id === id ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-papier-ligne hover:ring-brand-300'}`}>
                  <Archive className="mr-1.5 inline size-4" aria-hidden />{t('Année')} {t(x.libelle)}
                </button>
              ))}
            </div>
            {/* Hors du chargement : la case garde le curseur pendant que la liste se recharge. */}
            <SearchInput value={q} onChange={setQ} placeholder={t('Nom ou matricule')} label={t('Rechercher un élève')} className="mb-4 w-64 max-w-full" />
            <AttenteServeur {...detail}>
              {({ annee, eleves }) => (
                <>
                  <div className="mb-6 grid gap-4 sm:grid-cols-3">
                    <Chiffre label={t('Effectif')} valeur={annee.effectif.toLocaleString('fr-FR')} icone={BookMarked} />
                    <Chiffre label={t('Taux de réussite')} valeur={annee.taux_reussite === null ? '—' : `${annee.taux_reussite.toLocaleString('fr-FR')} %`} icone={Star} ton="valide" detail={annee.taux_reussite === null ? 'Aucune décision de fin d’année' : undefined} />
                    <Chiffre label={t('Recettes de l’année')} valeur={annee.recettes === null ? '—' : annee.recettes.toLocaleString('fr-FR')} unite={annee.recettes === null ? undefined : 'FCFA'} icone={Archive} />
                  </div>
                  <Bloc titre={t('Élèves de {libelle}', { libelle: annee.libelle })}>
                    {eleves.length === 0 ? (
                      <p className="text-sm text-encre-doux">{recherche ? t('Aucun élève ne correspond à cette recherche.') : t('Aucun élève inscrit cette année-là.')}</p>
                    ) : (
                      <div className="-mx-5 sm:-mx-6">
                        <Table caption={`Élèves de ${annee.libelle}`} head={['Matricule', 'Élève', 'Classe', 'Décision', 'Réinscrit']} minWidth={640}>
                          {eleves.map((e) => {
                            const d = e.decision ? DECISIONS[e.decision] : undefined;
                            return (
                              <tr key={e.eleve_id}>
                                <Td className="chiffres text-[13px]">{t(e.matricule)}</Td>
                                <Td className="font-semibold">{t(e.nom)} {t(e.prenom)}</Td>
                                <Td>{t(e.classe)}</Td>
                                <Td>{d ? <Pill tone={d.tone}>{t(d.label)}</Pill> : <span className="text-sm text-encre-pale">{t('Pas de décision')}</span>}</Td>
                                <Td>{e.reinscrit ? <span className="text-sm">{e.classe_suivante}</span> : <span className="text-sm text-encre-pale">{t('Non')}</span>}</Td>
                              </tr>
                            );
                          })}
                        </Table>
                      </div>
                    )}
                  </Bloc>
                </>
              )}
            </AttenteServeur>
          </>
        )}
      </AttenteServeur>
    </>
  );
}
