<?php

namespace App\Domaines\Bulletins\Lecture;

use RuntimeException;

/** Le fichier n'a pas pu être transformé en image ou lu (outil absent, fichier abîmé…). */
final class LectureImpossible extends RuntimeException {}
