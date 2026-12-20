import { Copy, Save } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bloc, Titre } from '@/components/espace';
import { Button, Segmented, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import { teintes } from '@/lib/teintes';
import { cn } from '@/lib/utils';
import { Champ, Grille, Note, Saisie } from '../secretariat/commun';
import { PaiementEnLigneEcole } from './PaiementEnLigneEcole';

type Texte = string | null;
interface ParametresLus {
  ecole: { nom: string; sigle: Texte; slug: string; adresse: Texte; ville: Texte; region: Texte; telephone: Texte; email: Texte; couleur_principale: string };
  parametres: { note_maximale: number | string; seuil_reussite: number | string; prefixe_matricule: Texte; prefixe_recu: Texte; devise: Texte; autorisation_ouverture: Texte };
}
type Formulaire = Record<'nom' | 'sigle' | 'adresse' | 'ville' | 'region' | 'telephone' | 'email' | 'couleur_principale' | 'note_maximale' | 'seuil_reussite' | 'prefixe_matricule' | 'prefixe_recu' | 'devise' | 'autorisation_ouverture', string>;

const versFormulaire = ({ ecole: e, parametres: p }: ParametresLus): Formulaire => ({
  nom: e.nom, sigle: e.sigle ?? '', adresse: e.adresse ?? '', ville: e.ville ?? '', region: e.region ?? '', telephone: e.telephone ?? '', email: e.email ?? '', couleur_principale: e.couleur_principale,
  note_maximale: String(Number(p.note_maximale)), seuil_reussite: String(Number(p.seuil_reussite)), prefixe_matricule: p.prefixe_matricule ?? '', prefixe_recu: p.prefixe_recu ?? '', devise: p.devise ?? '', autorisation_ouverture: p.autorisation_ouverture ?? '',
});

/** Lot 9e : « Paramètres de l'établissement », lus et écrits sur le serveur (GET/PUT {ecole}/parametres). */
export function ParametresServeur() {
  const lecture = useServeur<ParametresLus>(ecole('/parametres'));
  return <AttenteServeur {...lecture}>{(d) => <Formulaire key={JSON.stringify(d)} lus={d} recharger={lecture.recharger} />}</AttenteServeur>;
}

function Formulaire({ lus, recharger }: { lus: ParametresLus; recharger: () => void }) {
  const toast = useToast();
  const depart = versFormulaire(lus);
  const [f, setF] = useState(depart);
  const [onglet, setOnglet] = useState<'identite' | 'scolaires' | 'bulletins' | 'enligne'>('identite');
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState(false);
  const modifies = (Object.keys(f) as (keyof Formulaire)[]).filter((k) => f[k] !== depart[k]);
  const champ = (k: keyof Formulaire) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const lien = `${window.location.origin}${import.meta.env.BASE_URL}${lus.ecole.slug}`;

  const enregistrer = async () => {
    setEnvoi(true);
    setErreurs({});
    // On envoie seulement ce qui a changé ; un champ vidé part comme « rien » (null).
    const corps = Object.fromEntries(modifies.map((k) => [k, f[k].trim() === '' ? null : ['note_maximale', 'seuil_reussite'].includes(k) ? Number(f[k]) : f[k].trim()]));
    try {
      await api(ecole('/parametres'), 'PUT', corps);
      toast('Paramètres enregistrés.');
      recharger();
    } catch (x) {
      if (x instanceof ErreurApi) {
        setErreurs(Object.fromEntries(Object.entries(x.champs).map(([k, v]) => [k, v[0]])));
        toast(x.premier);
      } else toast('Enregistrement impossible. Vérifiez la connexion internet.');
    } finally {
      setEnvoi(false);
    }
  };

  const bouton = <Button icon={Save} disabled={modifies.length === 0 || envoi} onClick={enregistrer}>Enregistrer</Button>;
  return (
    <>
      <Titre titre="Paramètres de l’établissement" texte="Identité de l’école, règles des notes et paiement en ligne." action={onglet === 'identite' || onglet === 'scolaires' ? bouton : undefined} />
      <div className="mb-5"><Segmented label="Rubrique" value={onglet} onChange={setOnglet} options={[{ value: 'identite', label: 'Identité et coordonnées' }, { value: 'scolaires', label: 'Notes et numéros' }, { value: 'bulletins', label: 'Bulletins et frais' }, { value: 'enligne', label: 'Paiement en ligne' }]} /></div>

      {onglet === 'identite' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Bloc titre="Identité et coordonnées">
            <Grille>
              <Champ label="Nom de l’établissement" className="sm:col-span-2" erreur={erreurs.nom}><Saisie {...champ('nom')} /></Champ>
              <Champ label="Sigle" erreur={erreurs.sigle}><Saisie {...champ('sigle')} /></Champ>
              <Champ label="Devise" erreur={erreurs.devise}><Saisie {...champ('devise')} /></Champ>
              <Champ label="Adresse" erreur={erreurs.adresse}><Saisie {...champ('adresse')} /></Champ>
              <Champ label="Ville" erreur={erreurs.ville}><Saisie {...champ('ville')} /></Champ>
              <Champ label="Région" erreur={erreurs.region}><Saisie {...champ('region')} /></Champ>
              <Champ label="Téléphone" erreur={erreurs.telephone}><Saisie inputMode="tel" {...champ('telephone')} /></Champ>
              <Champ label="E-mail" erreur={erreurs.email}><Saisie type="email" {...champ('email')} /></Champ>
              <Champ label="Autorisation d’ouverture" erreur={erreurs.autorisation_ouverture}><Saisie {...champ('autorisation_ouverture')} /></Champ>
            </Grille>
          </Bloc>
          <div className="space-y-6">
            <Bloc titre="Couleur de l’établissement">
              <div className="grid grid-cols-2 gap-2">
                {teintes.map((t) => (
                  <button key={t.hex} type="button" onClick={() => setF({ ...f, couleur_principale: t.hex })} aria-pressed={f.couleur_principale.toLowerCase() === t.hex.toLowerCase()} className={cn('flex cursor-pointer items-center gap-2 rounded-xl p-2.5 text-left text-sm font-semibold ring-1 ring-inset', f.couleur_principale.toLowerCase() === t.hex.toLowerCase() ? 'ring-2 ring-encre' : 'ring-papier-ligne hover:ring-brand-300')}>
                    <span className="size-6 rounded-lg" style={{ background: t.hex }} />{t.nom}
                  </button>
                ))}
              </div>
              {erreurs.couleur_principale && <p className="mt-2 text-[13px] text-stylo">{erreurs.couleur_principale}</p>}
            </Bloc>
            <Bloc titre="Lien de l’école">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-papier px-4 py-3"><span className="min-w-0 break-all font-semibold">{lien}</span><Button size="sm" variant="ghost" icon={Copy} onClick={() => navigator.clipboard?.writeText(lien).then(() => toast('Lien copié.'), () => toast('Copie impossible : sélectionnez le lien à la main.'))}>Copier</Button></div>
              <p className="mt-2 text-xs text-encre-doux">Le lien que le personnel et les parents utilisent pour se connecter. Il est fixé par Franck School.</p>
            </Bloc>
            <Note>Le logo se change bientôt depuis cette page. En attendant, Franck School peut le mettre pour vous.</Note>
          </div>
        </div>
      )}

      {onglet === 'scolaires' && (
        <Bloc titre="Notes et numéros">
          <Grille>
            <Champ label="Note maximale" aide="Exemple : 20." erreur={erreurs.note_maximale}><Saisie type="number" min={1} max={100} {...champ('note_maximale')} /></Champ>
            <Champ label="Seuil de réussite" aide="Exemple : 10 sur 20." erreur={erreurs.seuil_reussite}><Saisie type="number" min={0} step="0.5" {...champ('seuil_reussite')} /></Champ>
            <Champ label="Début des matricules" aide="Lettres, chiffres et tirets. Exemple : ETO." erreur={erreurs.prefixe_matricule}><Saisie {...champ('prefixe_matricule')} /></Champ>
            <Champ label="Début des numéros de reçu" aide="Lettres, chiffres et tirets. Exemple : REC." erreur={erreurs.prefixe_recu}><Saisie {...champ('prefixe_recu')} /></Champ>
          </Grille>
        </Bloc>
      )}

      {onglet === 'bulletins' && (
        <Bloc titre="Bulletins et frais">
          <p className="max-w-2xl text-[15px] text-encre-doux">Le modèle du bulletin se règle dans la page <b className="text-encre">Modèle de bulletin</b>. Le prix de l’année, les tranches et leurs dates limites se règlent dans la page <b className="text-encre">Frais de scolarité</b>.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link to="/direction/modele-bulletin" className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800">Ouvrir le modèle de bulletin</Link>
            <Link to="/direction/frais" className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-white px-4 text-sm font-semibold ring-1 ring-inset ring-papier-ligne hover:ring-brand-300">Ouvrir les frais de scolarité</Link>
          </div>
        </Bloc>
      )}
      {onglet === 'enligne' && <PaiementEnLigneEcole />}
      {modifies.length > 0 && onglet !== 'enligne' && <div className="sticky bottom-4 mt-6 flex items-center justify-between gap-3 rounded-2xl bg-encre px-5 py-3 text-white shadow-leve"><span className="text-sm">Modifications non enregistrées.</span><div className="flex gap-2"><Button size="sm" variant="ghost" className="text-white hover:bg-white/10 hover:text-white" onClick={() => setF(depart)}>Annuler</Button><Button size="sm" variant="success" disabled={envoi} onClick={enregistrer}>Enregistrer</Button></div></div>}
    </>
  );
}
