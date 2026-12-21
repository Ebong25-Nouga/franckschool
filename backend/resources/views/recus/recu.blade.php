<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<style>
  @page { margin: 28px 34px; }
  body { font-family: 'DejaVu Sans', sans-serif; font-size: 11px; color: #0f172a; }
  .entete { border-bottom: 2px solid #1d4ed8; padding-bottom: 8px; margin-bottom: 14px; }
  .ecole { font-size: 16px; font-weight: bold; color: #1d4ed8; }
  .numero { float: right; text-align: right; }
  .numero b { font-size: 14px; }
  .duplicata { color: #b91c1c; font-weight: bold; font-size: 13px; letter-spacing: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: left; }
  th { background: #eff6ff; font-size: 10px; text-transform: uppercase; color: #1e3a8a; }
  .droite { text-align: right; }
  .montant { font-size: 20px; font-weight: bold; color: #1d4ed8; }
  .bloc { margin-top: 12px; }
  .pied { margin-top: 26px; font-size: 9px; color: #64748b; }
  .signature { margin-top: 30px; width: 45%; float: right; border-top: 1px solid #94a3b8; padding-top: 4px; text-align: center; font-size: 10px; }
</style>
</head>
<body>
  <div class="entete">
    <div class="numero">{{ __('Reçu') }} <b>{{ $recu->numero }}</b><br>{{ $date }}@if($duplicata)<br><span class="duplicata">{{ __('DUPLICATA') }}</span>@endif</div>
    <div class="ecole">{{ $ecole }}</div>
    <div>{{ __('Année scolaire :annee', ['annee' => $annee]) }}</div>
  </div>

  <table>
    <tr><th>{{ __('Élève') }}</th><th>{{ __('Matricule') }}</th><th>{{ __('Classe') }}</th></tr>
    <tr><td>{{ $eleve }}</td><td>{{ $matricule }}</td><td>{{ $classe }}</td></tr>
  </table>

  <div class="bloc">{{ __('Montant reçu :') }} <span class="montant">{{ $montant }}</span></div>
  <div>{{ __('Payé par :') }} {{ $payeur }} · {{ __('Mode :') }} {{ $mode }}@if($reference) · {{ __('Réf.') }} {{ $reference }}@endif</div>

  <table>
    <tr><th>{{ __('Tranche') }}</th><th class="droite">{{ __('Part de ce paiement') }}</th></tr>
    @foreach($repartition as $ligne)
      <tr><td>{{ $ligne['libelle'] }}</td><td class="droite">{{ $ligne['montant'] }}</td></tr>
    @endforeach
  </table>

  <table>
    <tr><th>{{ __('Total de l\'année') }}</th><th>{{ __('Déjà payé (avec ce reçu)') }}</th><th>{{ __('Reste à payer') }}</th></tr>
    <tr><td>{{ $total }}</td><td>{{ $payeTotal }}</td><td><b>{{ $reste }}</b></td></tr>
  </table>

  <div class="signature">{{ __('Encaissé par :caissier', ['caissier' => $caissier]) }}</div>
  <div style="clear: both"></div>
  <div class="pied">{{ __('Transaction :transaction. Ce reçu est enregistré par FRANCK SCHOOL ; il ne peut pas être modifié.', ['transaction' => $transaction]) }}</div>
</body>
</html>
