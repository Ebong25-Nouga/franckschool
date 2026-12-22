import { localeDates } from '../../lib/langue';
import { CheckCircle2, Clock, UserCheck, UserX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Pill, useToast } from '@/components/kit';
import { useAuth } from '@/auth';
import { ErreurApi } from '@/lib/api';
import { appareilGarde, ecrireBrouillon, lireBrouillon, oublierAnciensAppels, proprietaireDe } from '@/lib/brouillon';
import { chargerAppel, coursDuJour, enregistrerAppel, type CoursDuJour, type FicheAppel, type StatutAppel } from '@/lib/presencesServeur';
import { AttenteServeur } from '@/lib/serveur';
import { cn } from '@/lib/utils';
import { t } from '@/lib/langue';

/* « Faire l'appel » en mode serveur (branchement du lot 3a) : les cours du jour de l'enseignant connecté. */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });

export function AppelServeur() {
  const [cours, setCours] = useState<CoursDuJour[] | null>(null);
  const [panne, setPanne] = useState('');
  const [choisi, setChoisi] = useState<number | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let actif = true;
    coursDuJour()
      .then((r) => {
        if (!actif) return;
        setCours(r.data);
        setPanne('');
        // Par défaut : le premier cours commencé sans appel, sinon le premier commencé.
        setChoisi((x) => x ?? (r.data.find((c) => c.ouvert && !c.appel) ?? r.data.find((c) => c.ouvert))?.id ?? null);
      })
      .catch((e: unknown) => { if (actif) setPanne(erreur(e, 'Cours du jour indisponibles.')); });
    return () => { actif = false; };
  }, [version]);

  return (
    <>
      <Titre titre={t('Faire l’appel')} texte={t('Choisissez le cours, puis marquez les absents et les retards. Tous les élèves sont présents par défaut.')} />
      {cours === null ? <AttenteServeur donnees={null} erreur={panne} recharger={() => setVersion((v) => v + 1)}>{() => null}</AttenteServeur> : cours.length === 0 ? (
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

type Lignes = Record<number, { statut: StatutAppel; minutes: string }>;
/** Choix gardés sur l'appareil tant que l'appel n'est pas validé (décision 114). « base » : l'appel qu'ils corrigent. */
interface BrouillonAppel { base: string | null; lignes: Lignes }
const nomAppel = (f: FicheAppel) => `appel:${f.date}:${f.cours.id}`;
const versionAppel = (f: FicheAppel) => (f.appel ? f.appel.corrige_le ?? f.appel.valide_le : null);
const lignesDe = (f: FicheAppel): Lignes => Object.fromEntries(f.eleves.map((e) => [e.inscription_id, { statut: e.statut, minutes: e.minutes_retard ? String(e.minutes_retard) : '' }]));
const memesLignes = (a: Lignes, b: Lignes) => Object.keys(a).every((id) => a[Number(id)].statut === b[Number(id)]?.statut && (a[Number(id)].statut !== 'retard' || a[Number(id)].minutes === b[Number(id)].minutes));

function FeuilleAppel({ coursId, onFait }: { coursId: number; onFait: () => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [fiche, setFiche] = useState<FicheAppel | null>(null);
  const [panne, setPanne] = useState('');
  const [tour, setTour] = useState(0);
  const [lignes, setLignes] = useState<Lignes>({});
  const proprietaire = proprietaireDe(useAuth().session);
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    let actif = true;
    chargerAppel(coursId).then((f) => {
      if (!actif) return;
      oublierAnciensAppels(proprietaire, f.date);
      const serveur = lignesDe(f);
      const garde = lireBrouillon<BrouillonAppel>(proprietaire, nomAppel(f));
      const gardees = { ...serveur, ...Object.fromEntries(Object.entries(garde?.lignes ?? {}).filter(([id]) => Number(id) in serveur)) };
      setFiche(f);
      setPanne('');
      setLignes(gardees);
      if (!garde || garde.base === versionAppel(f)) return;
      // L'appel a été validé depuis (réponse perdue, autre appareil) : on montre les choix gardés, sans les valider.
      const memes = memesLignes(gardees, serveur);
      ecrireBrouillon(proprietaire, nomAppel(f), memes ? null : { base: versionAppel(f), lignes: gardees });
      if (!memes) toast(t('Cet appel a déjà été validé, mais vos choix gardés sur cet appareil sont différents : vérifiez avant de corriger.'));
    }).catch((e: unknown) => actif && setPanne(erreur(e, 'Appel indisponible.')));
    return () => { actif = false; };
  }, [coursId, proprietaire, toast, tour]);

  if (!fiche) return <AttenteServeur donnees={null} erreur={panne} recharger={() => setTour((x) => x + 1)}>{() => null}</AttenteServeur>;
  const valeurs = Object.values(lignes);
  const nonValide = !memesLignes(lignes, lignesDe(fiche));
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
      const f = await enregistrerAppel(coursId, signalements);
      ecrireBrouillon(proprietaire, nomAppel(f), null);
      setFiche(f);
      setLignes(lignesDe(f));
      toast(fiche.appel ? t('Appel corrigé.') : t('Appel enregistré. Les parents des absents sont prévenus.'));
      onFait();
    } catch (e) {
      toast(erreur(e, 'L’appel n’a pas été enregistré.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  const changer = (id: number, suite: Partial<Lignes[number]>) => {
    const apres = { ...lignes, [id]: { ...lignes[id], ...suite } };
    setLignes(apres);
    const brouillon: BrouillonAppel = { base: versionAppel(fiche), lignes: apres };
    ecrireBrouillon(proprietaire, nomAppel(fiche), memesLignes(apres, lignesDe(fiche)) ? null : brouillon);
  };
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
                    <button key={s} type="button" aria-pressed={l?.statut === s} disabled={occupe} onClick={() => changer(e.inscription_id, { statut: s })}
                      className={cn('inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-sm font-semibold ring-1 ring-inset', l?.statut === s ? actif : 'bg-white text-encre-doux ring-papier-ligne hover:ring-brand-300')}>
                      <Icone className="size-4" aria-hidden />{t(label)}
                    </button>
                  ))}
                  {l?.statut === 'retard' && (
                    <label className="flex items-center gap-1.5 text-sm">
                      <input type="number" min={1} max={240} value={l.minutes} disabled={occupe} onChange={(x) => changer(e.inscription_id, { minutes: x.target.value })} className="field-input w-20" aria-label={t('Minutes de retard de {nom}', { nom: e.eleve.nom })} />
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
        <span role="status" className="mr-auto text-sm text-encre-doux">
          {nonValide && (appareilGarde() ? t('Appel pas encore validé : vos choix sont gardés sur cet appareil.') : t('Appel pas encore validé : ne fermez pas cette page.'))}
        </span>
        {retardIncomplet && <span className="text-sm text-stylo-700">{t('Indiquez les minutes de chaque retard (1 à 240).')}</span>}
        <Button icon={CheckCircle2} disabled={occupe || retardIncomplet} onClick={valider}>{fiche.appel ? t('Corriger l’appel') : t('Valider l’appel')}</Button>
      </div>
    </section>
  );
}
