import { localeDates } from '../lib/langue';
import { AlertCircle, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Modal, PageHeader, Panel, PanelHead, Pill, Table, Td, useToast } from './kit';
import { api, ErreurApi } from '../lib/api';
import { useAuth, type Espace, type ProfilServeur } from '../auth';
import { t } from '@/lib/langue';

/**
 * « Mon compte » en mode serveur (lot 9d) : profil, mot de passe, dernières connexions,
 * et pour le Super Admin les codes de secours. Exemple : la directrice change son mot de
 * passe ici ; ses autres appareils (le téléphone resté au bureau) sont déconnectés.
 */
interface Connexion { le: string; ip: string | null; appareil: string | null; resultat: string }
type Compte = ProfilServeur & {
  telephone: string | null;
  mot_de_passe_change_le: string | null;
  autres_appareils: number;
  codes_secours_restants: number | null;
  connexions: Connexion[];
};

const RESULTATS: Record<string, { label: string; tone: 'valide' | 'stylo' | 'neutre' }> = {
  reussie: { label: 'Connexion réussie', tone: 'valide' },
  echouee: { label: 'Mot de passe faux', tone: 'stylo' },
  code_envoye: { label: 'Code envoyé par e-mail', tone: 'neutre' },
  code_refuse: { label: 'Code refusé', tone: 'stylo' },
  confirmation_refusee: { label: 'Confirmation refusée', tone: 'stylo' },
  validation_envoyee: { label: 'Lien envoyé', tone: 'neutre' },
  validation_refusee: { label: 'Lien refusé', tone: 'stylo' },
  codes_secours_recrees: { label: 'Codes de secours recréés', tone: 'neutre' },
};

const REGLE: Record<Espace, string> = {
  parent: 'Exactement 6 chiffres. Évitez 123456 ou 000000.',
  super: 'Au moins 12 caractères.',
  admin: 'Au moins 8 caractères, avec lettres, chiffres et un symbole (@, !, #…).',
  secretaire: 'Au moins 8 caractères, avec lettres, chiffres et un symbole (@, !, #…).',
  prof: 'Au moins 8 caractères, avec lettres, chiffres et un symbole (@, !, #…).',
};

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(localeDates(), { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export default function MonCompteServeur() {
  const { session } = useAuth();
  const toast = useToast();
  const [compte, setCompte] = useState<Compte | null>(null);
  const [erreurChargement, setErreurChargement] = useState('');
  const [form, setForm] = useState({ actuel: '', mot_de_passe: '', mot_de_passe_confirmation: '' });
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [recreation, setRecreation] = useState(false);

  const charger = (estActif: () => boolean = () => true) => {
    setErreurChargement('');
    return api<{ data: Compte }>('/compte')
      .then((r) => estActif() && setCompte(r.data))
      .catch((x) => estActif() && setErreurChargement(x instanceof ErreurApi ? x.premier : 'Chargement impossible. Vérifiez la connexion internet.'));
  };

  useEffect(() => {
    let actif = true;
    charger(() => actif);
    return () => {
      actif = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chargement une seule fois à l'ouverture
  }, []);

  const espace = compte?.espace ?? session?.espace ?? 'admin';
  const parent = espace === 'parent';

  const changer = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.actuel || !form.mot_de_passe) return setErreur(t('Remplissez les trois champs.'));
    if (form.mot_de_passe !== form.mot_de_passe_confirmation) return setErreur(t('Les deux nouveaux ne sont pas identiques.'));
    setEnvoi(true);
    setErreur('');
    try {
      const r = await api<{ message: string }>('/compte/mot-de-passe', 'PUT', form);
      setForm({ actuel: '', mot_de_passe: '', mot_de_passe_confirmation: '' });
      toast(t(r.message));
      charger();
    } catch (x) {
      if (x instanceof ErreurApi && x.statut === 401) {
        window.location.assign(`${import.meta.env.BASE_URL}connexion`);
        return;
      }
      setErreur(x instanceof ErreurApi ? t(x.premier) : t('Changement impossible. Réessayez.'));
    } finally {
      setEnvoi(false);
    }
  };

  const recreerCodes = async () => {
    setRecreation(true);
    try {
      const r = await api<{ data: { codes: string[] } }>('/compte/codes-secours', 'POST');
      setCodes(r.data.codes);
      charger();
    } catch (x) {
      toast(x instanceof ErreurApi ? t(x.premier) : t('Action impossible. Réessayez.'));
    } finally {
      setRecreation(false);
    }
  };

  const champ = (id: keyof typeof form, label: string, auto: string) => (
    <div>
      <label htmlFor={`mdp-${id}`} className="field-label">{t(label)}</label>
      <input
        id={`mdp-${id}`}
        type="password"
        autoComplete={auto}
        inputMode={parent ? 'numeric' : undefined}
        maxLength={parent ? 6 : 200}
        value={form[id]}
        onChange={(e) => setForm((f) => ({ ...f, [id]: e.target.value }))}
        className="field-input"
      />
    </div>
  );

  if (erreurChargement) {
    return (
      <p role="alert" className="flex gap-2.5 rounded-xl bg-stylo-50 p-4 text-sm text-stylo-700">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span className="flex-1">{t(erreurChargement)}</span>
        <Button size="sm" variant="secondary" onClick={() => charger()}>{t('Réessayer')}</Button>
      </p>
    );
  }
  if (!compte) return <p className="flex items-center gap-2 p-6 text-sm text-encre-doux"><Loader2 className="size-4 animate-spin" aria-hidden /> {t('Chargement du compte…')}</p>;

  return (
    <div className="space-y-6">
      <PageHeader title={t('Mon compte')} lead="Vos informations, votre mot de passe et les dernières connexions à votre compte." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <PanelHead title={t('Mes informations')} />
          <dl className="grid gap-3 p-5 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-encre-doux">{t('Nom')}</dt>
            <dd className="font-medium">{t(compte.nom)}</dd>
            {compte.email && (<><dt className="text-encre-doux">{t('E-mail')}</dt><dd>{t(compte.email)}</dd></>)}
            {compte.telephone && (<><dt className="text-encre-doux">{t('Téléphone')}</dt><dd>{t(compte.telephone)}</dd></>)}
            {compte.ecole && (<><dt className="text-encre-doux">{t('Établissement')}</dt><dd>{t(compte.ecole.nom)}</dd></>)}
            {!parent && (<><dt className="text-encre-doux">{t('Mot de passe changé le')}</dt><dd>{date(compte.mot_de_passe_change_le)}</dd></>)}
            <dt className="text-encre-doux">{t('Autres appareils')}</dt>
            <dd>{compte.autres_appareils === 0 ? t('Aucun autre appareil connecté') : t('{autres_appareils} autre(s) appareil(s) connecté(s)', { autres_appareils: compte.autres_appareils })}</dd>
          </dl>
        </Panel>

        <Panel>
          <PanelHead title={parent ? t('Mon code') : t('Changer mon mot de passe')} icon={KeyRound} hint={parent ? undefined : REGLE[espace]} />
          {parent ? (
            // Décision 106 : le code du parent est donné par le secrétariat, qui peut le revoir ou en donner un nouveau.
            <p className="p-5 text-sm leading-relaxed text-encre-doux">
              {t('Votre code de 6 chiffres vous a été remis par le secrétariat de l’école. Il ne change pas. Si vous l’oubliez, ou si quelqu’un d’autre l’a vu, demandez au secrétariat : il peut vous le redonner ou vous en donner un nouveau.')}
            </p>
          ) : (
          <form onSubmit={changer} className="space-y-4 p-5" noValidate>
            {erreur && (
              <p role="alert" className="flex gap-2.5 rounded-xl bg-stylo-50 p-3.5 text-sm text-stylo-700">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                {t(erreur)}
              </p>
            )}
            {champ('actuel', parent ? 'Code actuel' : 'Mot de passe actuel', 'current-password')}
            {champ('mot_de_passe', parent ? 'Nouveau code' : 'Nouveau mot de passe', 'new-password')}
            {champ('mot_de_passe_confirmation', 'Retapez le nouveau', 'new-password')}
            <p className="text-xs text-encre-doux">{t('Après le changement, vos autres appareils seront déconnectés.')}</p>
            <Button type="submit" icon={envoi ? Loader2 : KeyRound} disabled={envoi}>{envoi ? t('Enregistrement…') : t('Changer')}</Button>
          </form>
          )}
        </Panel>
      </div>

      {compte.codes_secours_restants !== null && (
        <Panel>
          <PanelHead
            title={t('Codes de secours')}
            icon={ShieldCheck}
            hint={`Il vous reste ${compte.codes_secours_restants} code(s). Chaque code sert une seule fois si vous ne recevez pas l’e-mail.`}
            action={<Button variant="secondary" size="sm" onClick={recreerCodes} disabled={recreation} icon={recreation ? Loader2 : undefined}>{t('Recréer les codes')}</Button>}
          />
        </Panel>
      )}

      <Panel>
        <PanelHead title={t('Dernières connexions')} hint={parent ? 'Si une ligne ne vient pas de vous, demandez tout de suite un nouveau code au secrétariat.' : 'Si une ligne ne vient pas de vous, changez votre mot de passe tout de suite.'} />
        {compte.connexions.length === 0 ? (
          <p className="p-5 text-sm text-encre-doux">{t('Aucune connexion enregistrée pour le moment.')}</p>
        ) : (
          <Table caption="Dernières connexions au compte" head={['Date', 'Résultat', 'Appareil', 'Adresse IP']} minWidth={600}>
            {compte.connexions.map((c, i) => {
              const r = RESULTATS[c.resultat] ?? { label: c.resultat, tone: 'neutre' as const };
              return (
                <tr key={`${i}-${c.le}`}>
                  <Td>{date(c.le)}</Td>
                  <Td><Pill tone={r.tone}>{t(r.label)}</Pill></Td>
                  <Td className="max-w-[16rem] truncate">{c.appareil ?? '—'}</Td>
                  <Td>{c.ip ?? '—'}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>

      {codes && (
        <Modal title={t('Vos nouveaux codes de secours')} lead="Notez-les sur papier maintenant : ils ne seront plus jamais affichés. Les anciens ne marchent plus." onClose={() => setCodes(null)} width="max-w-md">
          <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
            {codes.map((c) => <li key={c} className="rounded-lg bg-papier-2 px-3 py-2 text-center">{t(c)}</li>)}
          </ul>
          <div className="mt-5 flex justify-end"><Button onClick={() => setCodes(null)}>{t('J’ai noté les codes')}</Button></div>
        </Modal>
      )}
    </div>
  );
}
