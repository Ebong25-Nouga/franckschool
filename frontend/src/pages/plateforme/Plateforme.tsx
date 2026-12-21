import { Building2, ChevronRight, CreditCard, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Button, Gauge, PageHeader, Panel, PanelHead, Pill, Segmented, Table, Td } from '../../components/kit';
import { etablissements, journalPlateforme } from '../../data/demo';
import { t } from '@/lib/langue';

const statutTone = { actif: 'valide', essai: 'encre', suspendu: 'stylo' } as const;
const totalEleves = etablissements.reduce((s, e) => s + e.eleves, 0);

export function TableauPlateforme() {
  return (
    <>
      <PageHeader kicker="Lundi 24 novembre 2026" title={t('Toutes les écoles')} actions={<Button icon={Plus}>{t('Nouvel établissement')}</Button>} />
      <section className="seyes relative overflow-hidden rounded-[22px] bg-brand-950 p-6 text-white shadow-leve sm:p-8">
        <div aria-hidden className="absolute -right-20 -top-24 size-96 rounded-full bg-brand-600/35 blur-[90px]" />
        <div className="relative grid gap-8 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Établissements', '5', '3 actifs, 1 en essai, 1 suspendu'],
            ['Élèves gérés', totalEleves.toLocaleString('fr-FR'), 'Dans 4 régions du Cameroun'],
            ['Utilisateurs', String(etablissements.reduce((s, e) => s + e.utilisateurs, 0)), '72 secrétaires et admins'],
            ['Revenus du mois', '200 000', 'FCFA d’abonnements (écoles actives)'],
          ].map(([l, v, d]) => (
            <div key={l}>
              <p className="text-sm font-medium text-brand-200">{t(l)}</p>
              <p className="mt-2 font-display text-[40px] font-extrabold leading-none tracking-[-0.04em] chiffres">{t(v)}</p>
              <p className="mt-2 text-[13px] text-brand-300">{t(d)}</p>
            </div>
          ))}
        </div>
      </section>
      <ListeEtablissements />
      <Panel className="mt-6">
        <PanelHead title={t('Activité récente sur la plateforme')} />
        <JournalTable />
      </Panel>
    </>
  );
}

export function ListeEtablissements({ page = false }: { page?: boolean }) {
  const [vue, setVue] = useState<'tous' | 'actif' | 'essai' | 'suspendu'>('tous');
  const liste = etablissements.filter((e) => vue === 'tous' || e.statut === vue);
  const contenu = (
    <Panel className={page ? '' : 'mt-6'}>
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <h2 className="font-display text-[17px] font-semibold">{t('Établissements clients')}</h2>
        <Segmented label={t('Statut')} value={vue} onChange={setVue} options={[{ value: 'tous', label: 'Tous' }, { value: 'actif', label: 'Actifs' }, { value: 'essai', label: 'Essai' }, { value: 'suspendu', label: 'Suspendus' }]} />
      </div>
      {/* Téléphone : cartes ; ordinateur : tableau. Chaque ligne ouvre la fiche de l'école. */}
      <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 md:hidden">
        {liste.map((e) => (
          <li key={e.id}>
            <Link to={`/plateforme/etablissements?fiche=${e.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-papier/60">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: e.couleur }}><Building2 className="size-5" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{t(e.nom)}</p>
                <p className="text-xs text-encre-doux">{t(e.ville)} · {e.eleves.toLocaleString('fr-FR')} {t('élèves ·')} {t(e.abonnement)}</p>
                <div className="mt-1.5"><Pill tone={statutTone[e.statut as keyof typeof statutTone]}>{e.statut[0].toUpperCase() + e.statut.slice(1)}</Pill></div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-encre-pale" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
      <Table caption="Établissements clients" head={['Établissement', 'Région', { label: 'Élèves', align: 'right' }, 'Recouvrement', 'Abonnement', 'Statut', { label: 'Actions', sr: true }]} minWidth={900}>
        {liste.map((e) => (
          <tr key={e.id} className="hover:bg-papier/60">
            <Td>
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: e.couleur }}><Building2 className="size-5" aria-hidden /></span>
                <div><p className="font-semibold">{t(e.nom)}</p><p className="text-xs text-encre-doux">{t('Client depuis')} {t(e.depuis)}</p></div>
              </div>
            </Td>
            <Td>{t(e.ville)}<span className="block text-xs text-encre-doux">{t(e.region)}</span></Td>
            <Td className="text-right font-semibold chiffres">{e.eleves.toLocaleString('fr-FR')}</Td>
            <Td className="w-[180px]"><Gauge value={e.recouvrement} label={t('Recouvrement {nom}', { nom: e.nom })} /></Td>
            <Td><span className="flex items-center gap-1.5"><CreditCard className="size-4 text-encre-pale" aria-hidden />{t(e.abonnement)}</span></Td>
            <Td><Pill tone={statutTone[e.statut as keyof typeof statutTone]}>{e.statut[0].toUpperCase() + e.statut.slice(1)}</Pill></Td>
            <Td className="text-right"><Link to={`/plateforme/etablissements?fiche=${e.id}`} className="whitespace-nowrap font-semibold text-brand-700 hover:underline" aria-label={t('Voir la fiche de {nom}', { nom: e.nom })}>{t('Voir la fiche')}</Link></Td>
          </tr>
        ))}
      </Table>
      </div>
    </Panel>
  );
  return page ? (
    <>
      <PageHeader title={t('Établissements')} lead="Les données de chaque école restent isolées. Vous seul voyez l’ensemble." actions={<Button icon={Plus}>{t('Nouvel établissement')}</Button>} />
      {contenu}
    </>
  ) : (
    contenu
  );
}

function JournalTable() {
  return (
    <Table caption="Journal d’activités" head={['Date', 'École', 'Auteur', 'Action', 'Détail']} minWidth={760}>
      {journalPlateforme.map((j, i) => (
        <tr key={i}>
          <Td className="whitespace-nowrap font-mono text-xs text-encre-doux">{t(j.quand)}</Td>
          <Td className="font-semibold">{t(j.ecole)}</Td>
          <Td>{t(j.qui)}</Td>
          <Td><Pill tone={j.action.includes('remboursement') ? 'feutre' : j.action === 'Désactivation' ? 'stylo' : 'encre'} dot={false}>{t(j.action)}</Pill></Td>
          <Td className="text-encre-doux">{t(j.detail)}</Td>
        </tr>
      ))}
    </Table>
  );
}
