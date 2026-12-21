import { localeDates } from '../../lib/langue';
import { CheckCircle2, Clock, UserCheck, UserX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Pill, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import { chargerAppel, coursDuJour, enregistrerAppel, type CoursDuJour, type FicheAppel, type StatutAppel } from '@/lib/presencesServeur';
import { cn } from '@/lib/utils';
import { t } from '@/lib/langue';

/* « Faire l'appel » en mode serveur (branchement du lot 3a) : les cours du jour de l'enseignant connecté. */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });

export function AppelServeur() {
  const toast = useToast();
  const [cours, setCours] = useState<CoursDuJour[] | null>(null);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let actif = true;
    coursDuJour()
      .then((r) => {
        if (!actif) return;
        setCours(r.data);
        // Par défaut : le premier cours commencé sans appel, sinon le premier commencé.
        setChoisi((x) => x ?? (r.data.find((c) => c.ouvert && !c.appel) ?? r.data.find((c) => c.ouvert))?.id ?? null);
      })
      .catch((e: unknown) => { if (actif) { setCours([]); toast(erreur(e, 'Cours du jour indisponibles.')); } });
    return () => { actif = false; };
  }, [version, toast]);

  return (
    <>
      <Titre titre={t('Faire l’appel')} texte={t('Choisissez le cours, puis marquez les absents et les retards. Tous les élèves sont présents par défaut.')} />
      {cours === null ? <p className="text-sm text-encre-doux">{t('Chargement…')}</p> : cours.length === 0 ? (
        <section className="rounded-[22px] bg-white shadow-feuille">
          <EmptyState icon={UserCheck} title={t('Aucun cours aujourd’hui')} text="L’appel se fait sur les cours placés dans votre emploi du temps. Rien n’y figure pour aujourd’hui." />
        </section>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
          <ul className="space-y-2" aria-label={t('Cours du jour')}>
            {cours.map((c) => (
              <li key={c.id}>
                <button type="button" disabled={!c.ouvert} aria-pressed={choisi === c.id} onClick={() => setChoisi(c.id)}
                  className={cn('w-full cursor-pointer rounded-2xl bg-white p-4 text-left shadow-feuille ring-1 ring-inset transition-colors disabled:cursor-not-allowed disabled:opacity-60', choisi === c.id ? 'ring-brand-700' : 'ring-transparent hover:ring-brand-300')}>
                  <span className="block font-semibold chiffres">{t(c.heure_debut)} – {t(c.heure_fin)} · {t(c.classe.nom)}</span>
                  <span className="block text-sm text-encre-doux">{t(c.matiere.nom)}{c.classe.salle ? ` · ${c.classe.salle}` : ''}</span>
                  <span className="mt-2 block">
                    {!c.ouvert ? <Pill tone="neutre">{t('S’ouvre à')} {t(c.heure_debut)}</Pill> : c.appel ? <Pill tone="valide">{t('Fait ·')} {c.appel.absents} {t('abs. ·')} {c.appel.retards} {t('ret.')}</Pill> : <Pill tone="stylo">{t('À faire')}</Pill>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {choisi !== null ? <FeuilleAppel key={choisi} coursId={choisi} onFait={() => setVersion((v) => v + 1)} /> : <p className="text-sm text-encre-doux">{t('Aucun cours n’a encore commencé.')}</p>}
        </div>
      )}
    </>
  );
}

function FeuilleAppel({ coursId, onFait }: { coursId: number; onFait: () => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [fiche, setFiche] = useState<FicheAppel | null>(null);
  const [lignes, setLignes] = useState<Record<number, { statut: StatutAppel; minutes: string }>>({});
  const [occupe, setOccupe] = useState(false);

  const remplir = (f: FicheAppel) => {
    setFiche(f);
    setLignes(Object.fromEntries(f.eleves.map((e) => [e.inscription_id, { statut: e.statut, minutes: e.minutes_retard ? String(e.minutes_retard) : '' }])));
  };
  useEffect(() => {
    let actif = true;
    chargerAppel(coursId).then((f) => actif && remplir(f)).catch((e: unknown) => actif && toast(erreur(e, 'Appel indisponible.')));
    return () => { actif = false; };
  }, [coursId, toast]);

  if (!fiche) return <p className="text-sm text-encre-doux">{t('Chargement…')}</p>;
  const valeurs = Object.values(lignes);
  const absents = valeurs.filter((l) => l.statut === 'absent').length;
  const retards = valeurs.filter((l) => l.statut === 'retard').length;
  const retardIncomplet = valeurs.some((l) => l.statut === 'retard' && !(Number(l.minutes) >= 1 && Number(l.minutes) <= 240));

  const valider = async () => {
    if (envoi.current || retardIncomplet) return;
    envoi.current = true;
    setOccupe(true);
    try {
      const signalements = Object.entries(lignes)
        .filter(([, l]) => l.statut !== 'present')
        .map(([id, l]) => ({ inscription_id: Number(id), statut: l.statut as 'absent' | 'retard', minutes_retard: l.statut === 'retard' ? Number(l.minutes) : null }));
      remplir(await enregistrerAppel(coursId, signalements));
      toast(fiche.appel ? t('Appel corrigé.') : t('Appel enregistré. Les parents des absents sont prévenus.'));
      onFait();
    } catch (e) {
      toast(erreur(e, 'L’appel n’a pas été enregistré.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  const changer = (id: number, statut: StatutAppel) => setLignes((l) => ({ ...l, [id]: { ...l[id], statut } }));
  const boutons: { s: StatutAppel; label: string; icone: typeof UserCheck; actif: string }[] = [
    { s: 'present', label: 'Présent', icone: UserCheck, actif: 'bg-valide-50 text-valide-700 ring-valide' },
    { s: 'absent', label: 'Absent', icone: UserX, actif: 'bg-stylo-50 text-stylo-700 ring-stylo' },
    { s: 'retard', label: 'Retard', icone: Clock, actif: 'bg-feutre-50 text-feutre-700 ring-feutre-700' },
  ];
  return (
    <section className="rounded-[22px] bg-white shadow-feuille">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-papier-ligne/70 p-5 sm:p-6">
        <div>
          <h2 className="font-display text-xl font-bold">{t(fiche.cours.classe.nom)} · {t(fiche.cours.matiere.nom)}</h2>
          <p className="text-sm text-encre-doux chiffres">{t(fiche.cours.heure_debut)} – {t(fiche.cours.heure_fin)}{fiche.appel ? t(' · appel fait à {v1}{v2}', { v1: heure(fiche.appel.valide_le), v2: fiche.appel.corrige_le ? `, corrigé à ${heure(fiche.appel.corrige_le)}` : '' }) : ''}</p>
        </div>
        <p className="text-sm"><b className="chiffres">{fiche.eleves.length - absents}</b> {t('présents ·')} <b className="chiffres text-stylo-700">{absents}</b> {t('absents ·')} <b className="chiffres text-feutre-700">{retards}</b> {t('retards')}</p>
      </div>
      {fiche.eleves.length === 0 ? <EmptyState icon={UserCheck} title={t('Aucun élève inscrit')} text="Cette classe n’a pas encore d’élève inscrit." /> : (
        <ul className="divide-y divide-papier-ligne/70">
          {fiche.eleves.map((e) => {
            const l = lignes[e.inscription_id];
            return (
              <li key={e.inscription_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-6">
                <span className="font-semibold">{t(e.eleve.nom)} {t(e.eleve.prenom)}</span>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Présence de {nom} {prenom}', { nom: e.eleve.nom, prenom: e.eleve.prenom })}>
                  {boutons.map(({ s, label, icone: Icone, actif }) => (
                    <button key={s} type="button" aria-pressed={l?.statut === s} onClick={() => changer(e.inscription_id, s)}
                      className={cn('inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-sm font-semibold ring-1 ring-inset', l?.statut === s ? actif : 'bg-white text-encre-doux ring-papier-ligne hover:ring-brand-300')}>
                      <Icone className="size-4" aria-hidden />{t(label)}
                    </button>
                  ))}
                  {l?.statut === 'retard' && (
                    <label className="flex items-center gap-1.5 text-sm">
                      <input type="number" min={1} max={240} value={l.minutes} onChange={(x) => setLignes((v) => ({ ...v, [e.inscription_id]: { ...v[e.inscription_id], minutes: x.target.value } }))} className="field-input w-20" aria-label={t('Minutes de retard de {nom}', { nom: e.eleve.nom })} />
                      {t('min')}
                    </label>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-papier-ligne/70 p-5 sm:p-6">
        {retardIncomplet && <span className="text-sm text-stylo-700">{t('Indiquez les minutes de chaque retard (1 à 240).')}</span>}
        <Button icon={CheckCircle2} disabled={occupe || retardIncomplet} onClick={valider}>{fiche.appel ? t('Corriger l’appel') : t('Valider l’appel')}</Button>
      </div>
    </section>
  );
}
