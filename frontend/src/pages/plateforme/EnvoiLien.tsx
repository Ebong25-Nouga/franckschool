import { Copy, MessageCircle } from 'lucide-react';
import { Button, useToast } from '../../components/kit';
import { DUREE_LIEN_HEURES } from '../../lib/administrateurs';
import { lienWhatsApp } from '../secretariat/commun';
import { t } from '@/lib/langue';

/*
 * Envoi du lien d'activation (décision 091) : par WhatsApp seulement pour l'instant.
 * Le bouton ouvre WhatsApp avec le message déjà écrit vers le téléphone de l'administrateur ;
 * le Super Admin n'a plus qu'à appuyer sur « Envoyer ». Les e-mails viendront au lot 9.
 */

/** Lien de démonstration (rien n'est envoyé au serveur) : il ouvre la page « Choisir mon mot de passe » de la démo. */
// eslint-disable-next-line react-refresh/only-export-components
export function lienDemo(): string {
  const jeton = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
  const { origin, pathname } = window.location;
  return import.meta.env.VITE_ROUTER === 'hash' ? `${origin}${pathname}#/activer/${jeton}` : `${origin}/activer/${jeton}`;
}

export function EnvoiLien({ lien, prenom, ecole, telephone }: { lien: string; prenom: string; ecole: string; telephone: string }) {
  const toast = useToast();
  const message = `Bonjour ${prenom}, l’espace de ${ecole} est ouvert sur FRANCK SCHOOL. Ouvrez ce lien pour choisir votre mot de passe (valable ${DUREE_LIEN_HEURES} heures) : ${lien}`;
  const copier = async () => {
    try {
      await navigator.clipboard.writeText(lien);
      toast(t('Lien copié.'));
    } catch {
      toast(t('Copie impossible : sélectionnez le lien et copiez-le à la main.'));
    }
  };
  return (
    <div className="rounded-xl bg-papier p-4 text-left">
      <p className="text-[13px] font-semibold text-encre-doux">{t('Lien d’activation (valable')} {DUREE_LIEN_HEURES} {t('heures, une seule fois)')}</p>
      <p className="mt-1.5 select-all break-all rounded-lg bg-white px-3 py-2 font-mono text-[12.5px] ring-1 ring-papier-ligne">{t(lien)}</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <a href={lienWhatsApp(message, telephone)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[#1f9d55] px-4 font-semibold text-white hover:bg-[#178a49]">
          <MessageCircle className="size-4" aria-hidden />{t('Envoyer par WhatsApp')}
        </a>
        <Button variant="secondary" icon={Copy} onClick={copier}>{t('Copier le lien')}</Button>
      </div>
      <p className="mt-2 text-[12.5px] text-encre-doux">{t('WhatsApp s’ouvre avec le message déjà écrit vers')} {t(telephone)}{t('. Il ne reste qu’à appuyer sur « Envoyer ». Ce lien n’est montré qu’une fois : s’il se perd, créez-en un nouveau.')}</p>
    </div>
  );
}
