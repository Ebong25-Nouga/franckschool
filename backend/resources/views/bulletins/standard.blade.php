{{-- Bulletin standard FRANCK SCHOOL : une page A4 par élève, au moins 15 lignes de matières (lot 4c). --}}
<!DOCTYPE html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="UTF-8">
<title>{{ __('Bulletin') }}</title>
<style>
    @page { size: A4 portrait; margin: 10mm 11mm; }
    * { box-sizing: border-box; }
    body { font-family: "DejaVu Sans", sans-serif; font-size: {{ $taillePolice }}pt; color: #111827; margin: 0; }
    .page { position: relative; }
    .saut { page-break-after: always; }
    table { width: 100%; border-collapse: collapse; }
    .entete td { vertical-align: top; }
    .ecole { font-size: 13pt; font-weight: bold; color: #1e3a8a; }
    .titre { font-size: 11pt; font-weight: bold; text-align: right; }
    .sous-titre { text-align: right; color: #374151; }
    .bande { margin-top: 3mm; border: 0.6pt solid #1e3a8a; }
    .bande td { padding: 1.4mm 2mm; }
    .etiquette { color: #4b5563; }
    .fort { font-weight: bold; }
    .notes { margin-top: 3mm; }
    .notes th { background: #1e3a8a; color: #ffffff; font-weight: bold; padding: 1mm; border: 0.5pt solid #1e3a8a; }
    .notes td { border: 0.5pt solid #9ca3af; padding: 0 1mm; height: {{ $hauteurLigne }}mm; }
    .notes tr.pair td { background: #f3f4f6; }
    .c { text-align: center; }
    .prof { color: #6b7280; font-size: 0.85em; }
    .resultats { margin-top: 3mm; }
    .resultats td { border: 0.6pt solid #1e3a8a; padding: 1.4mm 2mm; }
    .grand { font-size: 1.35em; font-weight: bold; color: #1e3a8a; }
    .annuel { margin-top: 2.5mm; }
    .annuel td { border: 0.6pt solid #065f46; padding: 1.4mm 2mm; }
    .annuel .titre-bloc { background: #ecfdf5; font-weight: bold; color: #065f46; }
    .appreciation { margin-top: 2.5mm; border: 0.6pt solid #9ca3af; padding: 2mm; min-height: 12mm; }
    .signatures { margin-top: 3mm; }
    .signatures td { width: 33%; text-align: center; height: 16mm; vertical-align: top; color: #4b5563; }
    .pied { margin-top: 1mm; font-size: 6.5pt; color: #9ca3af; text-align: right; }
    .filigrane { position: absolute; top: 105mm; left: 15mm; font-size: 70pt; color: #dc2626; opacity: 0.12; transform: rotate(-35deg); font-weight: bold; }
</style>
</head>
<body>
@foreach ($pages as $p)
<div class="page @if (! $loop->last) saut @endif">
    @if ($brouillon)<div class="filigrane">{{ __('BROUILLON') }}</div>@endif

    <table class="entete">
        <tr>
            <td><div class="ecole">{{ $p['ecole'] }}</div><div class="etiquette">{{ __('Année scolaire :annee', ['annee' => $p['annee']]) }}</div></td>
            <td><div class="titre">{{ __('BULLETIN DE NOTES') }}</div><div class="sous-titre">{{ $p['trimestre'] }}</div></td>
        </tr>
    </table>

    <table class="bande">
        <tr>
            <td><span class="etiquette">{{ __('Élève :') }}</span> <span class="fort">{{ $p['eleve'] }}</span></td>
            <td><span class="etiquette">{{ __('Matricule :') }}</span> {{ $p['matricule'] }}</td>
            <td><span class="etiquette">{{ __('Né(e) le :') }}</span> {{ $p['naissance'] }}</td>
        </tr>
        <tr>
            <td><span class="etiquette">{{ __('Classe :') }}</span> <span class="fort">{{ $p['classe'] }}</span></td>
            <td><span class="etiquette">{{ __('Effectif :') }}</span> {{ $p['effectif'] }}</td>
            <td><span class="etiquette">{{ __('Version :') }}</span> {{ $p['version'] }}</td>
        </tr>
    </table>

    <table class="notes">
        <thead>
            <tr>
                <th style="width: 30%">{{ __('Matière') }}</th>
                <th>{{ __('Coef.') }}</th>
                @foreach ($p['sequences'] as $sequence)<th>{{ $sequence }}</th>@endforeach
                <th>{{ __('Moy.') }}</th>
                <th>{{ __('Total') }}</th>
                <th>{{ __('Rang') }}</th>
                <th>{{ __('Moy. cl.') }}</th>
                <th>{{ __('Min') }}</th>
                <th>{{ __('Max') }}</th>
            </tr>
        </thead>
        <tbody>
            @for ($i = 0; $i < $nombreLignes; $i++)
                @php($l = $p['lignes'][$i] ?? null)
                <tr class="@if ($i % 2 === 1) pair @endif">
                    @if ($l)
                        <td>{{ $l['matiere'] }} @if ($l['professeur'] !== '')<span class="prof">— {{ $l['professeur'] }}</span>@endif</td>
                        <td class="c">{{ $l['coefficient'] }}</td>
                        @foreach ($p['sequences'] as $k => $sequence)<td class="c">{{ $l['sequences'][$k] ?? '' }}</td>@endforeach
                        <td class="c fort">{{ $l['moyenne'] }}</td>
                        <td class="c">{{ $l['total'] }}</td>
                        <td class="c">{{ $l['rang'] }}</td>
                        <td class="c">{{ $l['moyenne_classe'] }}</td>
                        <td class="c">{{ $l['min'] }}</td>
                        <td class="c">{{ $l['max'] }}</td>
                    @else
                        <td>&nbsp;</td><td></td>@foreach ($p['sequences'] as $sequence)<td></td>@endforeach<td></td><td></td><td></td><td></td><td></td><td></td>
                    @endif
                </tr>
            @endfor
        </tbody>
    </table>

    <table class="resultats">
        <tr>
            <td><span class="etiquette">{{ __('Total des coefficients :') }}</span> {{ $p['total_coefficients'] }}</td>
            <td><span class="etiquette">{{ __('Total des points :') }}</span> {{ $p['total_points'] }}</td>
            <td><span class="etiquette">{{ __('Moyenne :') }}</span> <span class="grand">{{ $p['moyenne'] }}</span> / 20</td>
            <td><span class="etiquette">{{ __('Rang :') }}</span> <span class="grand">{{ $p['rang'] }}</span> {{ __('sur') }} {{ $p['effectif'] }}</td>
        </tr>
        <tr>
            <td><span class="etiquette">{{ __('Moyenne de la classe :') }}</span> {{ $p['moyenne_classe'] }}</td>
            <td><span class="etiquette">{{ __('Plus forte :') }}</span> {{ $p['premier'] }}</td>
            <td><span class="etiquette">{{ __('Plus faible :') }}</span> {{ $p['dernier'] }}</td>
            <td><span class="etiquette">{{ __('Taux de réussite :') }}</span> {{ $p['taux_reussite'] }}</td>
        </tr>
    </table>

    @if ($p['annuel'])
    <table class="annuel">
        <tr><td class="titre-bloc" colspan="4">{{ __('Résultats de l\'année') }}</td></tr>
        <tr>
            <td><span class="etiquette">{{ __('1er trim. :') }}</span> {{ $p['annuel']['trimestres'][0] ?? '—' }}</td>
            <td><span class="etiquette">{{ __('2e trim. :') }}</span> {{ $p['annuel']['trimestres'][1] ?? '—' }}</td>
            <td><span class="etiquette">{{ __('3e trim. :') }}</span> {{ $p['annuel']['trimestres'][2] ?? '—' }}</td>
            <td><span class="etiquette">{{ __('Moyenne annuelle :') }}</span> <span class="grand">{{ $p['annuel']['moyenne'] }}</span></td>
        </tr>
        <tr>
            <td colspan="2"><span class="etiquette">{{ __('Rang annuel :') }}</span> <span class="fort">{{ $p['annuel']['rang'] }}</span></td>
            <td colspan="2"><span class="etiquette">{{ __('Décision du conseil :') }}</span> <span class="fort">{{ $p['annuel']['decision'] !== '' ? $p['annuel']['decision'] : '—' }}</span></td>
        </tr>
    </table>
    @endif

    <div class="appreciation"><span class="etiquette">{{ __('Appréciation :') }}</span> {{ $p['appreciation'] }}</div>

    <table class="signatures">
        <tr><td>{{ __('Le professeur principal') }}</td><td>{{ __('Le chef d\'établissement') }}</td><td>{{ __('Le parent') }}</td></tr>
    </table>
    <div class="pied">FRANCK SCHOOL</div>
</div>
@endforeach
</body>
</html>
