import { Copy, Eye, KeyRound, Loader2, MessageCircle, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, IconButton, Modal, Pill, SearchInput, Table, Td, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { useAuth } from '@/auth';
import { lienWhatsApp, Note, Pagination } from './commun';
import { t } from '@/lib/langue';

/**
 * Parents et tuteurs en mode serveur (lot 9c, décisions 103 et 106).
 * La secrétaire donne l'accès : le serveur crée un code de 6 chiffres qui ne change
 * pas de lui-même. Exemple : Mme Mbarga reçoit par WhatsApp le lien de l'école, son
 * numéro et le code 482913. Si elle l'oublie, « Voir le code » le remontre (mot de
 * passe de la secrétaire redemandé, chaque affichage écrit au journal).
 */
type Etat = 'aucun' | 'bloque' | 'code_expire' | 'actif' | 'personnel';
interface TuteurServeur {
  id: number;
  nom: string;
  prenom: string | null;
  telephone: string;
  email: string | null;
  acces: { etat: Etat; code_visible: boolean };
  enfants: { id: number; nom: string; prenom: string }[];
}
interface AccesDonne { code: string; telephone: string; tuteur: TuteurServeur; nouveau: boolean }

const ETATS: Record<Etat, { label: string; tone: 'valide' | 'stylo' | 'neutre' | 'feutre' }> = {
  aucun: { label: 'Pas encore d’accès', tone: 'neutre' },
  bloque: { label: 'Bloqué : donner un nouveau code', tone: 'stylo' },
  code_expire: { label: 'Ancien code expiré', tone: 'stylo' },
  actif: { label: 'Code remis', tone: 'valide' },
  personnel: { label: 'Compte du personnel', tone: 'neutre' },
};
const PAR_PAGE = 25;
const nomTuteur = (tv: Pick<TuteurServeur, 'nom' | 'prenom'>) => [tv.nom, tv.prenom].filter(Boolean).join(' ');

export function ParentsServeur() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [donnees, setDonnees] = useState<{ liste: TuteurServeur[]; total: number } | null>(null);
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState<number | null>(null);
  const [acces, setAcces] = useState<AccesDonne | null>(null);
  const [aConfirmer, setAConfirmer] = useState<TuteurServeur | null>(null);

  useEffect(() => {
    let actif = true;
    const minuteur = setTimeout(() => {
      const params = new URLSearchParams({ page: String(page), par_page: String(PAR_PAGE) });
      if (q.trim()) params.set('recherche', q.trim());
      api<{ data: TuteurServeur[]; meta: { total: number } }>(ecole(`/tuteurs?${params}`))
        .then((r) => {
          if (!actif) return;
          setDonnees({ liste: r.data, total: r.meta.total });
          setErreur('');
        })
        .catch((x) => actif && setErreur(x instanceof ErreurApi ? t(x.premier) : t('Chargement impossible. Vérifiez la connexion internet.')));
    }, 250);
    return () => {
      actif = false;
      clearTimeout(minuteur);
    };
  }, [q, page]);

  const donner = async (tv: TuteurServeur) => {
    setEnCours(tv.id);
    try {
      const r = await api<{ data: Omit<AccesDonne, 'nouveau'> }>(ecole(`/tuteurs/${tv.id}/acces`), 'POST');
      setAcces({ ...r.data, nouveau: true });
      setDonnees((d) => d && { ...d, liste: d.liste.map((x) => (x.id === tv.id ? r.data.tuteur : x)) });
    } catch (x) {
      toast(x instanceof ErreurApi ? t(x.premier) : t('Action impossible. Réessayez.'));
    } finally {
      setEnCours(null);
    }
  };

  const voir = async (tv: TuteurServeur) => {
    setEnCours(tv.id);
    try {
      const r = await api<{ data: Omit<AccesDonne, 'nouveau'> }>(ecole(`/tuteurs/${tv.id}/code`), 'POST');
      setAcces({ ...r.data, nouveau: false });
    } catch (x) {
      toast(x instanceof ErreurApi ? t(x.premier) : t('Action impossible. Réessayez.'));
    } finally {
      setEnCours(null);
    }
  };

  return (
    <>
      <Titre titre={t('Parents et tuteurs')} texte={t('Donnez à chaque parent son accès à l’espace parent : un code de 6 chiffres, à remettre à lui seul. S’il l’oublie, « Voir le code » vous le remontre.')} />
      <div className="mb-4 max-w-md">
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={t('Nom ou numéro de téléphone')} label={t('Rechercher un parent')} />
      </div>
      {erreur && <Note ton="feutre">{t(erreur)}</Note>}
      {!donnees ? (
        <p className="flex items-center gap-2 p-6 text-sm text-encre-doux"><Loader2 className="size-4 animate-spin" aria-hidden /> {t('Chargement…')}</p>
      ) : donnees.liste.length === 0 ? (
        <EmptyState icon={Users} title={t('Aucun parent trouvé')} text={q ? 'Essayez un autre nom ou numéro.' : 'Les parents apparaissent ici quand un élève est inscrit avec ses tuteurs.'} />
      ) : (
        <>
          <Table caption="Parents et tuteurs" head={['Parent ou tuteur', 'Téléphone', 'Enfants', 'Accès à l’espace parent', { label: 'Actions', sr: true }]} minWidth={900}>
            {donnees.liste.map((tv) => {
              const e = ETATS[tv.acces.etat];
              const deja = tv.acces.etat !== 'aucun';
              return (
                <tr key={tv.id}>
                  <Td className="font-semibold">{nomTuteur(tv)}</Td>
                  <Td>{t(tv.telephone)}</Td>
                  <Td>{tv.enfants.map((x) => `${x.prenom} ${x.nom}`).join(', ') || '—'}</Td>
                  <Td><Pill tone={e.tone}>{t(e.label)}</Pill></Td>
                  <Td className="text-right">
                    {tv.acces.etat !== 'personnel' && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {tv.acces.etat === 'actif' && (tv.acces.code_visible ? (
                          <Button size="sm" variant="secondary" icon={enCours === tv.id ? Loader2 : Eye} disabled={enCours !== null} onClick={() => voir(tv)}>
                            {t('Voir le code')}
                          </Button>
                        ) : (
                          <span className="text-[13px] text-encre-doux">{t('Code pas encore visible : cliquez sur Nouveau code')}</span>
                        ))}
                        <Button size="sm" variant={deja ? 'ghost' : 'primary'} icon={KeyRound} disabled={enCours !== null} onClick={() => (tv.acces.etat === 'actif' ? setAConfirmer(tv) : donner(tv))}>
                          {deja ? t('Nouveau code') : t('Donner l’accès')}
                        </Button>
                      </div>
                    )}
                  </Td>
                </tr>
              );
            })}
          </Table>
          <Pagination page={page} total={donnees.total} parPage={PAR_PAGE} onPage={setPage} quoi="parents" />
        </>
      )}
      {acces && <AccesParent acces={acces} onClose={() => setAcces(null)} />}
      {aConfirmer && (
        <Modal
          title={t('Donner un nouveau code ?')}
          lead={`Le code actuel de ${nomTuteur(aConfirmer)} ne marchera plus et ses appareils seront déconnectés.`}
          onClose={() => setAConfirmer(null)}
          width="max-w-md"
          footer={
            <>
              <Button variant="secondary" onClick={() => setAConfirmer(null)}>{t('Annuler')}</Button>
              <Button icon={KeyRound} onClick={() => { const tv = aConfirmer; setAConfirmer(null); donner(tv); }}>{t('Oui, nouveau code')}</Button>
            </>
          }
        >
          <p className="text-sm text-encre-doux">{t('Si le parent a seulement oublié son code, utilisez plutôt « Voir le code ». Donnez un nouveau code si quelqu’un d’autre a pu le voir.')}</p>
        </Modal>
      )}
    </>
  );
}

function AccesParent({ acces, onClose }: { acces: AccesDonne; onClose: () => void }) {
  const toast = useToast();
  const { session } = useAuth();
  const lien = `${window.location.origin}${import.meta.env.BASE_URL}${session?.ecole ?? ''}`;
  const enfants = acces.tuteur.enfants.map((e) => e.prenom).join(', ');
  const message = `Bonjour ${nomTuteur(acces.tuteur)}, voici votre accès à l’espace parent${enfants ? ` (${enfants})` : ''}.\n\nLien : ${lien}\nNuméro : ${acces.telephone}\nCode : ${acces.code}\n\nGardez ce code pour vos prochaines connexions. Ne le partagez avec personne.`;
  const lignes: [string, string][] = [['Lien de l’école', lien], ['Numéro (identifiant)', acces.telephone], ['Code', acces.code]];

  return (
    <Modal
      title={t('Accès du parent')}
      lead={nomTuteur(acces.tuteur)}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button>
          <a href={lienWhatsApp(message, acces.telephone)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[#128C4A] px-4 text-sm font-semibold text-white hover:bg-[#0E7A40]">
            <MessageCircle className="size-4" aria-hidden /> {t('Envoyer par WhatsApp')}
          </a>
        </>
      }
    >
      <div className="space-y-3">
        {lignes.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-3 rounded-xl bg-papier px-4 py-3">
            <span className="min-w-0">
              <span className="block text-[13px] text-encre-doux">{t(k)}</span>
              <span className={k === 'Code' ? 'font-mono text-[22px] font-bold tracking-[0.2em]' : 'break-all font-semibold'}>{t(v)}</span>
            </span>
            <IconButton icon={Copy} label={t('Copier : {k}', { k })} onClick={() => navigator.clipboard?.writeText(v).then(() => toast(t('Copié.')), () => toast(t('Copie impossible : notez-le à la main.')))} />
          </div>
        ))}
        <p className="text-[13px] leading-relaxed text-encre-doux">
          {t('Remettez ces informations')} <b>{t('à ce parent uniquement')}</b> {t(': en message WhatsApp privé, ou en personne.')}
          {acces.nouveau ? t(' L’ancien code ne marche plus.') : t(' Cet affichage est écrit au journal.')} {t('Ce code reste le même : vous pourrez le revoir avec « Voir le code ».')}
        </p>
      </div>
    </Modal>
  );
}
