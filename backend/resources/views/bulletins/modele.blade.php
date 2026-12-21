{{--
    Bulletin importé de l'école (lot 4b) : son image en fond de page, les
    données écrites aux places trouvées (zones en pixels × échelle = points PDF).
--}}
<!DOCTYPE html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="UTF-8">
<title>{{ __('Bulletin') }}</title>
<style>
    @page { margin: 0; }
    body { font-family: "DejaVu Sans", sans-serif; margin: 0; color: #111827; }
    .page { position: relative; width: 100%; height: {{ round($hauteurPage - 1, 2) }}pt; overflow: hidden; }
    .saut { page-break-after: always; }
    .fond { position: absolute; left: 0; top: 0; width: 100%; height: {{ round($hauteurPage - 1, 2) }}pt; }
    .zone { position: absolute; overflow: hidden; white-space: nowrap; line-height: 1; }
    .filigrane { position: absolute; top: 40%; left: 8%; font-size: 70pt; color: #dc2626; opacity: 0.12; transform: rotate(-35deg); font-weight: bold; }
</style>
</head>
<body>
@php
    $place = function (array $z, ?float $x = null, ?float $l = null) use ($echelle): string {
        $h = (float) ($z['h'] ?? 20) * $echelle;
        $taille = max(5, min(10, $h * 0.62));

        return sprintf('left:%.2fpt;top:%.2fpt;width:%.2fpt;height:%.2fpt;font-size:%.2fpt;padding-top:%.2fpt;',
            ($x ?? (float) $z['x']) * $echelle, (float) $z['y'] * $echelle, ($l ?? (float) $z['l']) * $echelle, $h, $taille, max(0, ($h - $taille) / 2));
    };
    $champs = $zones['champs'] ?? [];
    $colonnes = $zones['tableau']['colonnes'] ?? [];
    $lignesModele = $zones['tableau']['lignes'] ?? [];
@endphp
@foreach ($pages as $p)
@php
    $valeurs = [
        'nom' => $p['eleve'], 'matricule' => $p['matricule'], 'classe' => $p['classe'], 'annee' => $p['annee'],
        'effectif' => (string) $p['effectif'], 'moyenne' => $p['moyenne'], 'rang' => $p['rang'], 'appreciation' => $p['appreciation'],
    ];
    $cellules = ['matiere' => 'matiere', 'note' => 'moyenne', 'coef' => 'coefficient'];
@endphp
<div class="page @if (! $loop->last) saut @endif">
    <img class="fond" src="{{ $fond }}" alt="">
    @if ($brouillon)<div class="filigrane">{{ __('BROUILLON') }}</div>@endif

    @foreach ($valeurs as $cle => $texte)
        @isset($champs[$cle])<div class="zone" style="{{ $place($champs[$cle]) }}">{{ $texte }}</div>@endisset
    @endforeach

    @foreach ($p['lignes'] as $i => $l)
        @foreach ($cellules as $colonne => $cle)
            @isset($colonnes[$colonne], $lignesModele[$i])
                <div class="zone" style="{{ $place($lignesModele[$i], (float) $colonnes[$colonne]['x'], (float) $colonnes[$colonne]['l']) }}">{{ $l[$cle] }}</div>
            @endisset
        @endforeach
    @endforeach
</div>
@endforeach
</body>
</html>
