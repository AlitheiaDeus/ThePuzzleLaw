"""Smooshed / Unspaced & Standard Morse Code Decoder.
Full port of ascii_morse (normalizer, 5 alphabets, 7 languages with transliteration,
trie dictionary, beam search, exhaustive DFS, 4-way signal transforms, symmetric chops).
"""

from __future__ import annotations

import json
import math
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Dict, Generator, List, Optional, Set, Tuple

DATA_DIR = Path(__file__).resolve().parent / "data" / "morse"
GLOSS_DIR = DATA_DIR / "gloss"

# ----------------------------------------------------------------------
# 1. Morse Alphabets
# ----------------------------------------------------------------------

ITU_MORSE: Dict[str, str] = {
    "A": ".-", "B": "-...", "C": "-.-.", "D": "-..", "E": ".", "F": "..-.",
    "G": "--.", "H": "....", "I": "..", "J": ".---", "K": "-.-", "L": ".-..",
    "M": "--", "N": "-.", "O": "---", "P": ".--.", "Q": "--.-", "R": ".-.",
    "S": "...", "T": "-", "U": "..-", "V": "...-", "W": ".--", "X": "-..-",
    "Y": "-.--", "Z": "--..",
    "0": "-----", "1": ".----", "2": "..---", "3": "...--", "4": "....-",
    "5": ".....", "6": "-....", "7": "--...", "8": "---..", "9": "----.",
    ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.",
    "!": "-.-.--", "/": "-..-.", "(": "-.--.", ")": "-.--.-",
    "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-",
    "+": ".-.-.", "-": "-....-", "_": "..--.-", '"': ".-..-.",
    "$": "...-..-", "@": ".--.-.",
}

CONTINENTAL_EXTENSIONS: Dict[str, str] = {
    "Ä": ".-.-", "À": ".--.-", "Å": ".--.-", "É": "..-..",
    "È": ".-..-", "Ë": "..-..", "Ê": "-..-", "Ö": "---.",
    "Ü": "..--", "ß": "...--..", "Ñ": "--.--", "Ç": "-.-..",
    "CH": "----", "Š": "----", "Ø": "---.",
}

AMERICAN_MORSE: Dict[str, str] = {
    "A": ".-", "B": "-...", "C": ".. .", "D": "-..",
    "E": ".", "F": ".-.", "G": "--.", "H": "....",
    "I": "..", "J": "-.-.", "K": "-.-", "L": "---",
    "M": "--", "N": "-.", "O": ". .", "P": ".....",
    "Q": "..-.", "R": ". ..", "S": "...", "T": "-",
    "U": "..-", "V": "...-", "W": ".--", "X": ".-..",
    "Y": ".. ..", "Z": "... .", "&": ". ...",
    "0": "----", "1": ".--.", "2": "..-..", "3": "...-.",
    "4": "....-", "5": "---", "6": "......", "7": "--..",
    "8": "-....", "9": "-..-",
}

CYRILLIC_MORSE: Dict[str, str] = {
    "А": ".-", "Б": "-...", "В": ".--", "Г": "--.",
    "Д": "-..", "Е": ".", "Ж": "...-", "З": "--..",
    "И": "..", "Й": ".---", "К": "-.-", "Л": ".-..",
    "М": "--", "Н": "-.", "О": "---", "П": ".--.",
    "Р": ".-.", "С": "...", "Т": "-", "У": "..-",
    "Ф": "..-.", "Х": "....", "Ц": "-.-.", "Ч": "---.",
    "Ш": "----", "Щ": "--.-", "Ъ": "--.--", "Ы": "-.--",
    "Ь": "-..-", "Э": "..-..", "Ю": "..--", "Я": ".-.-",
}

WABUN_MORSE: Dict[str, str] = {
    "イ": ".-", "ロ": ".-.-", "ハ": "-...", "ニ": "-.-.",
    "ホ": "-..", "ヘ": ".", "ト": "..-..", "チ": "..-.",
    "リ": "--.", "ヌ": "....", "ル": "-.--.", "ヲ": ".---",
    "ワ": "-.-", "カ": ".-..", "ヨ": "--", "タ": "-.",
    "レ": "---", "ソ": "---.", "ツ": ".--.", "ネ": "--.-",
    "ナ": ".-.", "ラ": "...", "ム": "-", "ウ": "..-",
    "ヰ": ".-..-", "ノ": "..--", "オ": ".-...", "ク": "...-",
    "ヤ": ".--", "マ": "-..-", "ケ": "-.--", "フ": "--..",
    "コ": "----", "エ": "-.---", "テ": ".-.--", "ア": "--.--",
    "サ": "-.-.-", "キ": "-.-..", "ユ": "-..--", "メ": "-...-",
    "ミ": "..-.-", "シ": "--.-.", "ヱ": ".--..", "ヒ": "--..-",
    "モ": "-..-.", "セ": ".---.", "ス": "---.-", "ン": ".-.-.",
    "゛": "..", "゜": "..-..",
}

ALPHABETS: Dict[str, Dict[str, str]] = {
    "itu": ITU_MORSE,
    "continental": {**ITU_MORSE, **CONTINENTAL_EXTENSIONS},
    "american": AMERICAN_MORSE,
    "cyrillic": CYRILLIC_MORSE,
    "wabun": WABUN_MORSE,
}

# ----------------------------------------------------------------------
# 2. Languages, Transliteration & Supplemental Words
# ----------------------------------------------------------------------

CYRILLIC_TO_LATIN: Dict[str, str] = {
    "А": "A", "Б": "B", "В": "V", "Г": "G", "Д": "D", "Е": "E", "Ж": "ZH", "З": "Z",
    "И": "I", "Й": "Y", "К": "K", "Л": "L", "М": "M", "Н": "N", "О": "O", "П": "P",
    "Р": "R", "С": "S", "Т": "T", "У": "U", "Ф": "F", "Х": "KH", "Ц": "TS", "Ч": "CH",
    "Ш": "SH", "Щ": "SHCH", "Ъ": "", "Ы": "Y", "Ь": "", "Э": "E", "Ю": "YU", "Я": "YA",
}

KATAKANA_TO_ROMAJI: Dict[str, str] = {
    "イ": "I", "ロ": "RO", "ハ": "HA", "ニ": "NI", "ホ": "HO", "ヘ": "HE", "ト": "TO",
    "チ": "CHI", "リ": "RI", "ヌ": "NU", "ル": "RU", "ヲ": "WO", "ワ": "WA", "カ": "KA",
    "ヨ": "YO", "タ": "TA", "レ": "RE", "ソ": "SO", "ツ": "TSU", "ネ": "NE", "ナ": "NA",
    "ラ": "RA", "ム": "MU", "ウ": "U", "ヰ": "WI", "ノ": "NO", "オ": "O", "ク": "KU",
    "ヤ": "YA", "マ": "MA", "ケ": "KE", "フ": "FU", "コ": "KO", "エ": "E", "テ": "TE",
    "ア": "A", "サ": "SA", "キ": "KI", "ユ": "YU", "メ": "ME", "ミ": "MI", "シ": "SHI",
    "ヱ": "WE", "ヒ": "HI", "モ": "MO", "セ": "SE", "ス": "SU", "ン": "N",
    "゛": '"', "゜": "°",
}

LANGUAGE_CONFIGS: Dict[str, Dict[str, Any]] = {
    "en": {
        "name": "English",
        "default_alphabet": "itu",
        "freq_file": "english_words_freq.txt",
        "enable_file": "enable1.txt",
        "single_letters": {"A", "I"},
        "accents": {},
    },
    "es": {
        "name": "Spanish",
        "default_alphabet": "continental",
        "freq_file": "es_freq.txt",
        "enable_file": None,
        "single_letters": {"A", "Y", "O", "E", "U"},
        "accents": {"Á": "A", "É": "E", "Í": "I", "Ó": "O", "Ú": "U", "Ü": "U"},
    },
    "fr": {
        "name": "French",
        "default_alphabet": "continental",
        "freq_file": "fr_freq.txt",
        "enable_file": None,
        "single_letters": {"A", "Y", "O"},
        "accents": {"À": "A", "Â": "A", "È": "E", "Ê": "E", "Ë": "E", "Î": "I", "Ï": "I", "Ô": "O", "Ù": "U", "Û": "U"},
    },
    "de": {
        "name": "German",
        "default_alphabet": "continental",
        "freq_file": "de_freq.txt",
        "enable_file": None,
        "single_letters": set(),
        "accents": {"Ä": "AE", "Ö": "OE", "Ü": "UE", "ß": "SS"},
    },
    "ru": {
        "name": "Russian Cyrillic",
        "default_alphabet": "cyrillic",
        "freq_file": "ru_freq.txt",
        "enable_file": None,
        "single_letters": {"Я", "И", "В", "С", "К", "О", "У", "А"},
        "accents": {},
    },
    "it": {
        "name": "Italian",
        "default_alphabet": "continental",
        "freq_file": "it_freq.txt",
        "enable_file": None,
        "single_letters": {"A", "E", "I", "O"},
        "accents": {"À": "A", "È": "E", "É": "E", "Ì": "I", "Ò": "O", "Ù": "U"},
    },
    "ja": {
        "name": "Japanese Wabun",
        "default_alphabet": "wabun",
        "freq_file": None,
        "enable_file": None,
        "single_letters": set(),
        "accents": {},
    },
    "tl": {
        "name": "Tagalog",
        "default_alphabet": "itu",
        "freq_file": "tl_freq.txt",
        "enable_file": None,
        "single_letters": {"O", "E"},
        "accents": {"Ñ": "N"},
    },
    "haw": {
        "name": "Hawaiian",
        "default_alphabet": "itu",
        "freq_file": "haw_freq.txt",
        "enable_file": None,
        "single_letters": {"A", "E", "I", "O", "U"},
        "accents": {"Ā": "A", "Ē": "E", "Ī": "I", "Ō": "O", "Ū": "U"},
    },
    "pt": {
        "name": "Portuguese",
        "default_alphabet": "continental",
        "freq_file": "pt_freq.txt",
        "enable_file": None,
        "single_letters": {"A", "E", "O"},
        "accents": {"Á": "A", "À": "A", "Â": "A", "Ã": "A", "É": "E", "Ê": "E", "Í": "I", "Ó": "O", "Ô": "O", "Õ": "O", "Ú": "U", "Ç": "C"},
    },
    "nl": {
        "name": "Dutch",
        "default_alphabet": "continental",
        "freq_file": "nl_freq.txt",
        "enable_file": None,
        "single_letters": {"U"},
        "accents": {"Á": "A", "É": "E", "Ë": "E", "Í": "I", "Ï": "I", "Ó": "O", "Ö": "O", "Ú": "U", "Ü": "U"},
    },
    "pl": {
        "name": "Polish",
        "default_alphabet": "continental",
        "freq_file": "pl_freq.txt",
        "enable_file": None,
        "single_letters": {"I", "W", "Z", "O", "A", "U"},
        "accents": {"Ą": "A", "Ć": "C", "Ę": "E", "Ł": "L", "Ń": "N", "Ó": "O", "Ś": "S", "Ź": "Z", "Ż": "Z"},
    },
    "sv": {
        "name": "Swedish",
        "default_alphabet": "continental",
        "freq_file": "sv_freq.txt",
        "enable_file": None,
        "single_letters": {"I"},
        "accents": {"Å": "A", "Ä": "A", "Ö": "O", "É": "E"},
    },
    "no": {
        "name": "Norwegian",
        "default_alphabet": "continental",
        "freq_file": "no_freq.txt",
        "enable_file": None,
        "single_letters": {"I", "Å"},
        "accents": {"Æ": "AE", "Ø": "O", "Å": "A", "É": "E"},
    },
    "da": {
        "name": "Danish",
        "default_alphabet": "continental",
        "freq_file": "da_freq.txt",
        "enable_file": None,
        "single_letters": {"I"},
        "accents": {"Æ": "AE", "Ø": "O", "Å": "A", "É": "E"},
    },
    "fi": {
        "name": "Finnish",
        "default_alphabet": "continental",
        "freq_file": "fi_freq.txt",
        "enable_file": None,
        "single_letters": set(),
        "accents": {"Ä": "A", "Ö": "O", "Å": "A"},
    },
    "cs": {
        "name": "Czech",
        "default_alphabet": "continental",
        "freq_file": "cs_freq.txt",
        "enable_file": None,
        "single_letters": {"A", "I", "K", "O", "S", "U", "V", "Z"},
        "accents": {"Á": "A", "Č": "C", "Ď": "D", "É": "E", "Ě": "E", "Í": "I", "Ň": "N", "Ó": "O", "Ř": "R", "Š": "S", "Ť": "T", "Ú": "U", "Ů": "U", "Ý": "Y", "Ž": "Z"},
    },
    "ro": {
        "name": "Romanian",
        "default_alphabet": "continental",
        "freq_file": "ro_freq.txt",
        "enable_file": None,
        "single_letters": {"A", "E", "O", "Î"},
        "accents": {"Ă": "A", "Â": "A", "Î": "I", "Ș": "S", "Ş": "S", "Ț": "T", "Ţ": "T"},
    },
    "tr": {
        "name": "Turkish",
        "default_alphabet": "continental",
        "freq_file": "tr_freq.txt",
        "enable_file": None,
        "single_letters": {"O"},
        "accents": {"Ç": "C", "Ğ": "G", "İ": "I", "Ö": "O", "Ş": "S", "Ü": "U"},
    },
    "id": {
        "name": "Indonesian",
        "default_alphabet": "itu",
        "freq_file": "id_freq.txt",
        "enable_file": None,
        "single_letters": set(),
        "accents": {},
    },
    "ms": {
        "name": "Malay",
        "default_alphabet": "itu",
        "freq_file": "ms_freq.txt",
        "enable_file": None,
        "single_letters": set(),
        "accents": {},
    },
    "vi": {
        "name": "Vietnamese",
        "default_alphabet": "itu",
        "freq_file": "vi_freq.txt",
        "enable_file": None,
        "single_letters": set(),
        "accents": {"Đ": "D"},
    },
    "uk": {
        "name": "Ukrainian Cyrillic",
        "default_alphabet": "cyrillic",
        "freq_file": "uk_freq.txt",
        "enable_file": None,
        "single_letters": {"І", "В", "З", "У", "А", "О", "Я"},
        "accents": {},
    },
}

SUPPLEMENTAL_WORDS: Dict[str, float] = {
    "SOS": 8.5, "HELP": 8.5, "MAYDAY": 8.0, "CQ": 7.5, "ROGER": 7.5,
    "WILCO": 7.0, "OVER": 8.0, "OUT": 8.0, "QSL": 6.5, "QTH": 6.5,
    "CW": 6.5, "73": 7.0, "88": 6.5, "I": 9.5, "A": 9.5,
    "REDDIT": 8.0, "PIKACHU": 9.0, "PUZZLE": 7.5, "CIPHER": 7.5,
    "SECRET": 8.0, "MESSAGE": 8.0, "FLAG": 7.5, "CTF": 7.0,
    "CODE": 8.5, "MORSE": 8.5, "DECODE": 7.5, "ENCODE": 7.0,
    "TEST": 8.0, "HELLO": 8.5, "WORLD": 8.5, "PLEASE": 8.5,
    "THANKS": 8.0, "THE": 9.5, "LAW": 8.0,
}

JAPANESE_WABUN_WORDS: List[Tuple[str, float]] = [
    ("アイ", -3.0), ("スシ", -3.2), ("サケ", -3.5), ("ネコ", -3.5),
    ("イヌ", -3.5), ("ミズ", -3.2), ("ソラ", -3.5), ("ハナ", -3.5),
    ("ツキ", -3.5), ("ホシ", -3.5), ("ユキ", -3.6), ("カゼ", -3.5),
    ("ヒカリ", -3.8), ("トモ", -3.6), ("ココロ", -3.5), ("ウミ", -3.6),
    ("ヤマ", -3.6), ("カワ", -3.6), ("モリ", -3.6), ("ヒト", -3.0),
    ("オトコ", -3.4), ("オンナ", -3.4), ("コドモ", -3.5), ("センセイ", -3.6),
    ("アリガトウ", -3.8), ("サヨナラ", -3.9), ("コンニチハ", -3.8),
]

KNOWN_DOTS = {".", "·", "•", "●", "○", "*", "0", "O", "o", "x", "X"}
KNOWN_DASHES = {"-", "_", "—", "–", "―", "−", "1", "=", "~"}

PRESETS: Dict[str, Dict[str, bool]] = {
    "standard": {
        "allow_standard": True,
        "allow_inverted": False,
        "allow_reversed": False,
        "allow_inv_rev": False,
        "chops": False,
    },
    "full_scan": {
        "allow_standard": True,
        "allow_inverted": True,
        "allow_reversed": True,
        "allow_inv_rev": True,
        "chops": True,
    },
    "reverse_only": {
        "allow_standard": False,
        "allow_inverted": False,
        "allow_reversed": True,
        "allow_inv_rev": False,
        "chops": False,
    },
}

META: Dict[str, Any] = {
    "slug": "morse_decoder",
    "name": "Morse Decoder",
    "category": "Cipher",
    "renderer": "text",
    "description": "Decodes spaced Morse, phonetic dit/dah, binary 0/1, and unspaced/smooshed Morse streams via Trie beam search or exhaustive DFS with configurable transform, language, and split rules.",
    "initial_state": {
        "text": "",
    },
    "params": [
        {
            "key": "mode",
            "label": "Mode",
            "type": "select",
            "default": "Smooshed Word Beam Search",
            "options": [
                "Smooshed Word Beam Search",
                "Smooshed Exhaustive DFS",
                "Spaced Morse Decode",
                "Encode to Morse",
            ],
        },
        {
            "key": "preset",
            "label": "Rule Preset",
            "type": "select",
            "default": "custom",
            "options": ["custom", "standard", "full_scan", "reverse_only"],
            "presets": PRESETS,
        },
        {
            "key": "language",
            "label": "Lexicon Language",
            "type": "select",
            "default": "en",
            "options": [
                "all", "en", "es", "fr", "de", "it", "ru", "ja", "tl",
                "haw", "pt", "nl", "pl", "sv", "no", "da", "fi", "cs", "ro",
                "tr", "id", "ms", "vi", "uk",
            ],
        },
        {
            "key": "lang_filter",
            "label": "Language Filter (for 'all')",
            "type": "text",
            "default": "",
        },
        {
            "key": "ranking_model",
            "label": "Ranking Model",
            "type": "select",
            "default": "unigram+bigram+trigram",
            "options": ["unigram", "unigram+bigram", "unigram+bigram+trigram"],
        },
        {
            "key": "alphabet",
            "label": "Morse Alphabet",
            "type": "select",
            "default": "auto",
            "options": ["auto", "itu", "continental", "american", "cyrillic", "wabun"],
        },
        {
            "key": "allow_standard",
            "label": "Transform: Standard",
            "type": "bool",
            "default": True,
        },
        {
            "key": "allow_inverted",
            "label": "Transform: Inverted (Dits <-> Dahs)",
            "type": "bool",
            "default": True,
        },
        {
            "key": "allow_reversed",
            "label": "Transform: Reversed (Right-to-Left)",
            "type": "bool",
            "default": True,
        },
        {
            "key": "allow_inv_rev",
            "label": "Transform: Inverted + Reversed",
            "type": "bool",
            "default": True,
        },
        {
            "key": "chops",
            "label": "Symmetric Bookend Chops",
            "type": "bool",
            "default": False,
        },
        {
            "key": "max_words",
            "label": "Max Words (0 = unlimited)",
            "type": "text",
            "default": "0",
        },
        {
            "key": "beam_width",
            "label": "Beam Width",
            "type": "text",
            "default": "500",
        },
        {
            "key": "max_permutations",
            "label": "Max Permutations",
            "type": "text",
            "default": "1000",
        },
        {
            "key": "min_word_len",
            "label": "Min Word Length",
            "type": "text",
            "default": "1",
        },
        {
            "key": "allow_single_letters",
            "label": "Allow All Single Letters",
            "type": "bool",
            "default": False,
        },
    ],
}


def _parse_int(val: Any, default: int, minimum: int = 0, maximum: int = 50000) -> int:
    try:
        parsed = int(str(val).strip())
    except (TypeError, ValueError):
        return default
    return max(minimum, min(maximum, parsed))


def _transliterate_word(word: str, lang: str) -> str:
    if lang in ("ru", "uk"):
        return "".join(CYRILLIC_TO_LATIN.get(ch, ch) for ch in word.upper())
    if lang == "ja":
        return "".join(KATAKANA_TO_ROMAJI.get(ch, ch) for ch in word)
    return word


def _format_words(words: List[str], lang: str) -> str:
    base = " ".join(words)
    if lang in ("ru", "uk", "ja"):
        trans = " ".join(_transliterate_word(w, lang) for w in words)
        return f"{base} [{trans}]"
    return base


@lru_cache(maxsize=32)
def _load_gloss(lang: str) -> Dict[str, str]:
    if not lang or lang == "en":
        return {}
    path = GLOSS_DIR / f"{lang}.json"
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {str(k).upper(): str(v) for k, v in data.items()}
    except Exception:
        pass
    return {}


def _gloss_words(words: List[str], lang: str) -> str:
    if not lang or lang == "en":
        return ""
    gloss = _load_gloss(lang)
    if not gloss:
        return ""
    hits = [f"{w}: {gloss[w]}" for w in (x.upper() for x in words) if w in gloss]
    if len(words) == 1 and len(hits) == 1:
        return gloss[words[0].upper()]
    return " · ".join(hits)


def _normalize_stream(raw_text: str, strip_spaces: bool = True) -> str:
    text = raw_text.strip()
    if not text:
        return ""
    lower = text.lower()
    if any(tok in lower for tok in ("dit", "dah", "di", "da")):
        tokens = re.findall(r"\b(dits?|dih|dahs?|da|di)\b", lower)
        if tokens:
            return "".join("." if t in ("dit", "dits", "dih", "di") else "-" for t in tokens)

    if strip_spaces:
        text = re.sub(r"\s+", "", text)
    chars = set(text) - ({" "} if strip_spaces else set())
    if chars <= {".", "-"}:
        return text
    if len(chars) == 2:
        c1, c2 = sorted(chars)
        if c1 in KNOWN_DOTS or c2 in KNOWN_DASHES:
            dot, dash = c1, c2
        elif c2 in KNOWN_DOTS or c1 in KNOWN_DASHES:
            dot, dash = c2, c1
        else:
            dot, dash = c1, c2
        return text.translate(str.maketrans({dot: ".", dash: "-"}))

    out = []
    for ch in text:
        if ch in KNOWN_DOTS:
            out.append(".")
        elif ch in KNOWN_DASHES:
            out.append("-")
        elif not strip_spaces and ch in (" ", "/", "|"):
            out.append(" ")
    return "".join(out)


def _get_selected_variants(
    stream: str,
    allow_standard: bool = True,
    allow_inverted: bool = True,
    allow_reversed: bool = True,
    allow_inv_rev: bool = True,
) -> List[Tuple[str, str]]:
    inv = stream.translate(str.maketrans({".": "-", "-": "."}))
    rev = stream[::-1]
    inv_rev = inv[::-1]
    candidates = [
        ("Standard", stream, allow_standard),
        ("Inverted (Dits <-> Dahs)", inv, allow_inverted),
        ("Reversed (Right-to-Left)", rev, allow_reversed),
        ("Inverted + Reversed", inv_rev, allow_inv_rev),
    ]
    variants: List[Tuple[str, str]] = []
    seen: Set[str] = set()
    for label, variant, enabled in candidates:
        if enabled and variant not in seen:
            seen.add(variant)
            variants.append((label, variant))
    if not variants:
        return [("Standard", stream)]
    return variants


def _filter_languages(all_langs: List[str], lang_filter: str) -> List[str]:
    raw = lang_filter.strip().lower()
    if not raw:
        return all_langs
    tokens = [t.strip() for t in re.split(r"[,\s]+", raw) if t.strip()]
    includes = [t for t in tokens if not t.startswith("-") and t in all_langs]
    excludes = {t[1:] for t in tokens if t.startswith("-")}
    base = includes if includes else all_langs
    filtered = [l for l in base if l not in excludes]
    return filtered if filtered else all_langs


def _compute_symmetric_chops(stream: str) -> List[Tuple[int, str, str, str]]:
    n = len(stream)
    max_sym = 0
    while max_sym < n // 2 and stream[max_sym] == stream[-1 - max_sym]:
        max_sym += 1
    return [(k, stream[k:-k], stream[k - 1], stream[-k]) for k in range(1, max_sym + 1)]


class _TrieNode:
    __slots__ = ("children", "words")

    def __init__(self) -> None:
        self.children: Dict[str, _TrieNode] = {}
        self.words: List[Tuple[str, float]] = []


class _MorseTrie:
    def __init__(self) -> None:
        self.root = _TrieNode()

    def insert(self, code: str, word: str, score: float) -> None:
        node = self.root
        for sym in code:
            node = node.children.setdefault(sym, _TrieNode())
        node.words.append((word, score))

    def match_prefixes(self, stream: str, start: int) -> List[Tuple[int, str, float]]:
        matches: List[Tuple[int, str, float]] = []
        node = self.root
        idx = start
        n = len(stream)
        while idx < n:
            node = node.children.get(stream[idx])
            if node is None:
                break
            idx += 1
            for w, sc in node.words:
                matches.append((idx, w, sc))
        return matches


def _fold_accents(word: str, accents: Dict[str, str]) -> str:
    if not accents:
        return word
    return "".join(accents.get(ch, ch) for ch in word)


def _encode_word(word: str, table: Dict[str, str]) -> Optional[str]:
    parts = []
    for ch in word.upper():
        code = table.get(ch)
        if code is None:
            return None
        parts.append(code.replace(" ", ""))
    return "".join(parts)


@lru_cache(maxsize=16)
def _load_trie(
    lang: str,
    alphabet_key: str,
    allow_single_letters: bool,
    min_word_len: int,
) -> Tuple[_MorseTrie, int]:
    cfg = LANGUAGE_CONFIGS.get(lang, LANGUAGE_CONFIGS["en"])
    table = ALPHABETS.get(alphabet_key, ALPHABETS[cfg["default_alphabet"]])
    trie = _MorseTrie()
    count = 0

    if lang == "ja":
        for w, lp in JAPANESE_WABUN_WORDS:
            if len(w) < min_word_len:
                continue
            code = _encode_word(w, table)
            if code:
                trie.insert(code, w, lp)
                count += 1
        return trie, count

    freq_file = cfg.get("freq_file")
    enable_file = cfg.get("enable_file")
    accents: Dict[str, str] = cfg.get("accents", {})
    allowed_singles: Set[str] = cfg.get("single_letters", set())

    enable_words: Optional[Set[str]] = None
    if enable_file:
        enable_path = DATA_DIR / enable_file
        if enable_path.exists():
            enable_words = {
                line.strip().upper()
                for line in enable_path.read_text(encoding="utf-8", errors="ignore").splitlines()
                if line.strip()
            }

    raw_counts: Dict[str, float] = {}
    total = 0.0
    freq_files: List[str] = []
    if freq_file:
        freq_files.append(freq_file)
    for extra in cfg.get("extra_freq_files") or []:
        if extra:
            freq_files.append(extra)

    for fname in freq_files:
        freq_path = DATA_DIR / fname
        if freq_path.exists():
            is_primary_en = fname == "english_words_freq.txt"
            with freq_path.open("r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    parts = line.strip().split()
                    if not parts:
                        continue
                    w = parts[0].upper()
                    if is_primary_en and enable_words is not None and w not in enable_words and w not in SUPPLEMENTAL_WORDS:
                        continue
                    try:
                        cnt = float(parts[1]) if len(parts) > 1 else 1000.0
                    except ValueError:
                        cnt = 1000.0
                    raw_counts[w] = max(raw_counts.get(w, 0.0), cnt)
                    total += cnt

    if lang in ("en", "en_tl"):
        for w, sc in SUPPLEMENTAL_WORDS.items():
            eq = (10 ** (sc - 1.0)) * 1000.0
            if w not in raw_counts or raw_counts[w] < eq:
                raw_counts[w] = eq
                total += eq

    total = max(total, 1.0)
    for w, cnt in raw_counts.items():
        if len(w) < min_word_len:
            continue
        if len(w) == 1 and not allow_single_letters and w not in allowed_singles:
            continue
        encoded_w = _fold_accents(w, accents) if alphabet_key == "itu" else w
        code = _encode_word(encoded_w, table)
        if not code:
            continue
        lp = math.log10(cnt / total)
        if len(w) == 1 and not allow_single_letters:
            lp = min(lp, -3.5)
        trie.insert(code, w, lp)
        count += 1

    return trie, count


@lru_cache(maxsize=16)
def _load_ngrams(lang: str) -> Tuple[Dict[Tuple[str, str], float], Dict[Tuple[str, str, str], float]]:
    """Load optional pruned bigram/trigram tables (<lang>_bigrams.txt, <lang>_trigrams.txt).
    Format: `w1 w2 count` / `w1 w2 w3 count`. Returns log-scaled bonus dicts; empty if missing.
    """
    bigrams: Dict[Tuple[str, str], float] = {}
    trigrams: Dict[Tuple[str, str, str], float] = {}
    source_langs = [lang]

    for sl in source_langs:
        bi_path = DATA_DIR / f"{sl}_bigrams.txt"
        if bi_path.exists():
            raw_bi: List[Tuple[Tuple[str, str], float]] = []
            total_bi = 0.0
            with bi_path.open("r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    parts = line.strip().split()
                    if len(parts) < 3:
                        continue
                    try:
                        cnt = float(parts[2])
                    except ValueError:
                        continue
                    if cnt <= 0:
                        continue
                    raw_bi.append(((parts[0].upper(), parts[1].upper()), cnt))
                    total_bi += cnt
            total_bi = max(total_bi, 1.0)
            for key, cnt in raw_bi:
                val = math.log10(cnt / total_bi) + 6.0  # positive bonus for common pairs
                if val > bigrams.get(key, float("-inf")):
                    bigrams[key] = max(0.0, val)

        tri_path = DATA_DIR / f"{sl}_trigrams.txt"
        if tri_path.exists():
            raw_tri: List[Tuple[Tuple[str, str, str], float]] = []
            total_tri = 0.0
            with tri_path.open("r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    parts = line.strip().split()
                    if len(parts) < 4:
                        continue
                    try:
                        cnt = float(parts[3])
                    except ValueError:
                        continue
                    if cnt <= 0:
                        continue
                    raw_tri.append(((parts[0].upper(), parts[1].upper(), parts[2].upper()), cnt))
                    total_tri += cnt
            total_tri = max(total_tri, 1.0)
            for key, cnt in raw_tri:
                val = math.log10(cnt / total_tri) + 6.5
                if val > trigrams.get(key, float("-inf")):
                    trigrams[key] = max(0.0, val)

    return bigrams, trigrams


def _rescore_words(
    words: List[str],
    lang: str,
    ranking_model: str,
    base_score: float,
    bigram_weight: float = 0.7,
    trigram_weight: float = 0.9,
) -> float:
    if ranking_model == "unigram":
        return base_score
    if len(words) == 1:
        # Avoid penalizing valid single-word answers for having zero word transitions
        return base_score + (0.6 if len(words[0]) >= 4 else 0.0)
    bigrams, trigrams = _load_ngrams(lang)
    bonus = 0.0
    if bigrams and ranking_model in ("unigram+bigram", "unigram+bigram+trigram"):
        bi_hits = [bigrams.get((words[i - 1], words[i]), 0.0) for i in range(1, len(words))]
        bi_sum = sum(bi_hits)
        if bi_sum > 0.0:
            bonus += bigram_weight * (bi_sum / max(1, len(words) - 1))
        else:
            # Multi-word splits with zero observed bigrams are usually coincidental fragments (e.g. "OH PA")
            bonus -= 1.2
    if trigrams and ranking_model == "unigram+bigram+trigram" and len(words) >= 3:
        tri_sum = sum(trigrams.get((words[i - 2], words[i - 1], words[i]), 0.0) for i in range(2, len(words)))
        bonus += trigram_weight * (tri_sum / max(1, len(words) - 2))
    return base_score + bonus


def _beam_decode(
    stream: str,
    trie: _MorseTrie,
    beam_width: int,
    max_permutations: int,
    should_abort: Callable[[], bool],
) -> List[Tuple[float, List[str]]]:
    n = len(stream)
    if n == 0:
        return []
    dp: Dict[int, List[Tuple[float, List[str]]]] = {0: [(0.0, [])]}
    for i in range(n):
        if should_abort():
            return []
        if i not in dp:
            continue
        current = dp[i]
        for nxt_i, word, lp in trie.match_prefixes(stream, i):
            bucket = dp.setdefault(nxt_i, [])
            for sc, words in current:
                bucket.append((sc + lp, words + [word]))
        for k in list(dp.keys()):
            if k > i and len(dp[k]) > beam_width:
                dp[k].sort(key=lambda x: x[0], reverse=True)
                dp[k] = dp[k][:beam_width]
    finals = dp.get(n, [])
    finals.sort(key=lambda x: x[0], reverse=True)
    if max_permutations > 0:
        return finals[:max_permutations]
    return finals


def _dfs_decode(
    stream: str,
    trie: _MorseTrie,
    max_permutations: int,
    should_abort: Callable[[], bool],
) -> List[Tuple[float, List[str]]]:
    n = len(stream)
    if n == 0:
        return []
    results: List[Tuple[float, List[str]]] = []

    def dfs(idx: int, score: float, path: List[str]) -> None:
        if should_abort():
            return
        if max_permutations > 0 and len(results) >= max_permutations:
            return
        if idx == n:
            results.append((score, list(path)))
            return
        for nxt_i, word, lp in trie.match_prefixes(stream, idx):
            if should_abort():
                return
            path.append(word)
            dfs(nxt_i, score + lp, path)
            path.pop()

    dfs(0, 0.0, [])
    results.sort(key=lambda x: x[0], reverse=True)
    return results


def solve(
    state: Dict[str, Any],
    params: Dict[str, Any],
    should_abort: Callable[[], bool],
) -> Generator[Dict[str, Any], None, None]:
    raw_text = str(state.get("text", ""))
    mode = str(params.get("mode") or state.get("mode") or "Smooshed Word Beam Search")
    lang_param = str(params.get("language") or state.get("language") or "en").lower().strip()
    is_all_langs = lang_param == "all"
    lang = "en" if is_all_langs or lang_param not in LANGUAGE_CONFIGS else lang_param
    cfg = LANGUAGE_CONFIGS[lang]

    alpha_param = str(params.get("alphabet") or "auto").lower().strip()
    alphabet_key = cfg["default_alphabet"] if alpha_param == "auto" or alpha_param not in ALPHABETS else alpha_param
    table = ALPHABETS[alphabet_key]

    preset = str(params.get("preset") or "custom").lower().strip()
    if preset in PRESETS:
        p = PRESETS[preset]
        allow_standard = p["allow_standard"]
        allow_inverted = p["allow_inverted"]
        allow_reversed = p["allow_reversed"]
        allow_inv_rev = p["allow_inv_rev"]
        use_chops = p["chops"]
    elif "all_transforms" in params and not any(
        k in params for k in ("allow_standard", "allow_inverted", "allow_reversed", "allow_inv_rev")
    ):
        all_t = bool(params.get("all_transforms", True))
        allow_standard = True
        allow_inverted = all_t
        allow_reversed = all_t
        allow_inv_rev = all_t
        use_chops = bool(params.get("chops", False))
    else:
        allow_standard = bool(params.get("allow_standard", True))
        allow_inverted = bool(params.get("allow_inverted", True))
        allow_reversed = bool(params.get("allow_reversed", True))
        allow_inv_rev = bool(params.get("allow_inv_rev", True))
        use_chops = bool(params.get("chops", False))

    lang_filter = str(params.get("lang_filter") or "")
    max_words = _parse_int(params.get("max_words"), 0, minimum=0, maximum=100)
    ranking_model = str(params.get("ranking_model") or "unigram+bigram+trigram").lower().strip()
    if ranking_model not in ("unigram", "unigram+bigram", "unigram+bigram+trigram"):
        ranking_model = "unigram+bigram+trigram"
    beam_width = _parse_int(params.get("beam_width"), 500, minimum=10, maximum=5000)
    max_permutations = _parse_int(params.get("max_permutations"), 1000, minimum=0, maximum=10000)
    min_word_len = _parse_int(params.get("min_word_len"), 1, minimum=1, maximum=20)
    allow_single_letters = bool(params.get("allow_single_letters", False))

    active_transforms = [
        name for name, on in (
            ("std", allow_standard),
            ("inv", allow_inverted),
            ("rev", allow_reversed),
            ("inv+rev", allow_inv_rev),
        ) if on
    ] or ["std"]

    yield {
        "type": "start",
        "state": {"text": raw_text, "mode": mode, "language": lang_param, "output": "", "candidates": []},
        "highlights": {},
        "desc": f"Processing Morse signal ({mode}, lang={lang_param}, alphabet={alphabet_key}, transforms={'+'.join(active_transforms)})",
        "stats": {
            "raw_len": len(raw_text),
            "preset": preset,
            "transforms": ",".join(active_transforms),
            "max_words": max_words,
        },
    }

    if should_abort():
        return

    if mode == "Encode to Morse":
        words = raw_text.upper().split()
        spaced = " / ".join(" ".join(table.get(ch, "?") for ch in w) for w in words)
        smooshed = "".join(table.get(ch, "").replace(" ", "") for ch in raw_text.upper())
        cands = [
            {"label": f"Spaced ({alphabet_key})", "text": spaced},
            {"label": "Smooshed (Unspaced)", "text": smooshed},
        ]
        yield {
            "type": "deduce",
            "state": {"text": raw_text, "mode": mode, "language": lang, "output": spaced, "candidates": cands},
            "highlights": {},
            "desc": f"Mapped {len(words)} words deterministically via {alphabet_key} table",
            "stats": {"symbols": len(smooshed)},
        }
        yield {
            "type": "solution",
            "state": {"text": raw_text, "mode": mode, "language": lang, "output": spaced, "candidates": cands},
            "highlights": {},
            "desc": f"Encoded {len(words)} words to Morse ({alphabet_key})",
            "stats": {"symbols": len(smooshed)},
        }
        return

    if mode == "Spaced Morse Decode":
        rev_table: Dict[str, str] = {}
        for ch, code in table.items():
            rev_table.setdefault(code, ch)
        norm = _normalize_stream(raw_text, strip_spaces=False)
        word_chunks = re.split(r"\s*/\s*|\s{2,}", norm.strip())
        decoded_words = []
        for wc in word_chunks:
            letters = [rev_table.get(tok, "?") for tok in wc.split() if tok]
            decoded_words.append("".join(letters))
        out = _format_words(decoded_words, lang)
        yield {
            "type": "deduce",
            "state": {
                "text": raw_text,
                "mode": mode,
                "language": lang,
                "output": out,
                "candidates": [{"label": f"Spaced ({alphabet_key})", "text": out}],
            },
            "highlights": {},
            "desc": f"Matched {len(decoded_words)} spaced {alphabet_key} code groups",
            "stats": {"words": len(decoded_words)},
        }
        yield {
            "type": "solution",
            "state": {
                "text": raw_text,
                "mode": mode,
                "language": lang,
                "output": out,
                "candidates": [{"label": f"Spaced ({alphabet_key})", "text": out}],
            },
            "highlights": {},
            "desc": f"Decoded spaced Morse: {out}",
            "stats": {"words": len(decoded_words)},
        }
        return

    # Smooshed Word Beam Search or Exhaustive DFS
    norm = _normalize_stream(raw_text, strip_spaces=True)
    exhaustive = mode == "Smooshed Exhaustive DFS"

    if is_all_langs:
        # Per-language fair leaderboard: score each language independently and keep top 5 per language
        per_lang_top: Dict[str, List[Tuple[float, str]]] = {}
        lang_margins: List[Tuple[float, str, float, str]] = []
        target_langs = _filter_languages(list(LANGUAGE_CONFIGS.keys()), lang_filter)
        for lcode in target_langs:
            if should_abort():
                return
            lcfg = LANGUAGE_CONFIGS[lcode]
            la_key = lcfg["default_alphabet"] if alpha_param == "auto" or alpha_param not in ALPHABETS else alpha_param
            ltrie, _ = _load_trie(lcode, la_key, allow_single_letters, min_word_len)
            variants = _get_selected_variants(norm, allow_standard, allow_inverted, allow_reversed, allow_inv_rev)
            l_scored: List[Tuple[float, str, str]] = []
            for vname, stream in variants:
                if should_abort():
                    return
                hits = (
                    _dfs_decode(stream, ltrie, max_permutations, should_abort)
                    if exhaustive
                    else _beam_decode(stream, ltrie, beam_width, max_permutations, should_abort)
                )
                for raw_score, words in hits:
                    if max_words > 0 and len(words) > max_words:
                        continue
                    sc = _rescore_words(words, lcode, ranking_model, raw_score)
                    l_scored.append((sc, vname, _format_words(words, lcode), _gloss_words(words, lcode)))
            if not l_scored:
                continue
            l_scored.sort(key=lambda x: x[0], reverse=True)
            scores_only = [x[0] for x in l_scored]
            median_sc = scores_only[len(scores_only) // 2]
            top_sc, top_v, top_txt, _ = l_scored[0]
            margin = top_sc - median_sc
            lang_margins.append((margin, lcode, top_sc, top_txt))
            per_lang_top[lcode] = [
                {
                    "lang": lcode,
                    "transform": v,
                    "score": round(sc, 2),
                    "delta_med": round(sc - median_sc, 2),
                    "gloss": gl,
                    "label": f"[{lcode}] {v} (score {sc:.2f}, Δmed +{sc - median_sc:.2f})",
                    "text": txt,
                }
                for sc, v, txt, gl in l_scored[:5]
            ]

        lang_margins.sort(key=lambda x: x[0], reverse=True)
        raw_cands: List[Dict[str, Any]] = []
        for margin, lcode, _, _ in lang_margins:
            for cand in per_lang_top.get(lcode, []):
                raw_cands.append(cand)

        # Post-op: deduplicate identical (output, transform) hits across languages
        merged_map: Dict[Tuple[str, str], Dict[str, Any]] = {}
        for cand in raw_cands:
            key = (cand["text"], cand["transform"])
            if key not in merged_map:
                merged_map[key] = dict(cand)
            else:
                existing = merged_map[key]
                langs = [l.strip() for l in existing["lang"].split(",") if l.strip()]
                if cand["lang"] not in langs:
                    langs.append(cand["lang"])
                    existing["lang"] = ", ".join(langs)
                if cand["score"] > existing["score"]:
                    existing["score"] = cand["score"]
                if cand["delta_med"] > existing["delta_med"]:
                    existing["delta_med"] = cand["delta_med"]
                if not existing.get("gloss") and cand.get("gloss"):
                    existing["gloss"] = cand["gloss"]
        leaderboard_cands = sorted(merged_map.values(), key=lambda c: c["score"], reverse=True)

        if not leaderboard_cands:
            yield {
                "type": "failed",
                "state": {"text": raw_text, "mode": mode, "language": "all", "output": "", "candidates": []},
                "highlights": {},
                "desc": f"No valid word segmentation found across any language for '{norm[:40]}'",
                "stats": {"languages": len(target_langs)},
            }
            return

        best_margin, best_lang, best_sc, best_output = lang_margins[0]
        yield {
            "type": "solution",
            "state": {
                "text": raw_text,
                "mode": mode,
                "language": "all",
                "output": best_output,
                "candidates": leaderboard_cands,
            },
            "highlights": {},
            "desc": f"Auto leaderboard winner: [{best_lang}] {best_output} (Δmed +{best_margin:.2f}, score {best_sc:.2f}, {len(leaderboard_cands)} entries)",
            "stats": {
                "score": round(best_sc, 2),
                "delta_med": round(best_margin, 2),
                "languages": len(lang_margins),
                "candidates": len(leaderboard_cands),
                "transforms": ",".join(active_transforms),
                "max_words": max_words,
            },
        }
        return

    trie, dict_size = _load_trie(lang, alphabet_key, allow_single_letters, min_word_len)

    levels: List[Tuple[str, str]] = [("Full", norm)]
    if use_chops:
        for k, sub_s, l_t, r_t in _compute_symmetric_chops(norm):
            levels.append((f"Chop {k} (-'{l_t}'/'{r_t}')", sub_s))

    scored_cands: List[Tuple[float, Dict[str, Any]]] = []
    best_output = ""
    best_score = float("-inf")

    for level_label, level_stream in levels:
        variants = _get_selected_variants(level_stream, allow_standard, allow_inverted, allow_reversed, allow_inv_rev)
        for vname, stream in variants:
            if should_abort():
                return
            if exhaustive:
                hits = _dfs_decode(stream, trie, max_permutations, should_abort)
            else:
                hits = _beam_decode(stream, trie, beam_width, max_permutations, should_abort)
            if should_abort():
                return

            if max_words > 0:
                hits = [(sc, w) for sc, w in hits if len(w) <= max_words]

            prefix = vname if level_label == "Full" else f"{level_label} · {vname}"
            for raw_score, words in hits:
                score = _rescore_words(words, lang, ranking_model, raw_score)
                txt = _format_words(words, lang)
                if score > best_score or not best_output:
                    best_score = score
                    best_output = txt
                scored_cands.append(
                    (
                        score,
                        {
                            "lang": lang,
                            "transform": prefix,
                            "score": round(score, 2),
                            "gloss": _gloss_words(words, lang),
                            "label": f"{prefix} (score {score:.2f})",
                            "text": txt,
                        },
                    )
                )

            scored_cands.sort(key=lambda item: item[0], reverse=True)
            sorted_cands = [item[1] for item in scored_cands]

            yield {
                "type": "explore",
                "state": {
                    "text": raw_text,
                    "mode": mode,
                    "language": lang,
                    "output": best_output,
                    "candidates": sorted_cands,
                },
                "highlights": {},
                "desc": f"{'DFS' if exhaustive else 'Beam'} ({prefix}): found {len(hits)} word-trie segmentations",
                "stats": {"dict_words": dict_size, "candidates": len(sorted_cands)},
            }

    if not scored_cands:
        yield {
            "type": "failed",
            "state": {"text": raw_text, "mode": mode, "language": lang, "output": "", "candidates": []},
            "highlights": {},
            "desc": f"No valid word segmentation found for stream '{norm[:40]}'",
            "stats": {"dict_words": dict_size},
        }
        return

    all_cands = [item[1] for item in scored_cands]
    scores_only = [item[0] for item in scored_cands]
    median_score = scores_only[len(scores_only) // 2]
    delta_med = best_score - median_score
    for cand in all_cands:
        cand["delta_med"] = round(float(cand.get("score", 0.0)) - median_score, 2)
    yield {
        "type": "solution",
        "state": {
            "text": raw_text,
            "mode": mode,
            "language": lang,
            "output": best_output,
            "candidates": all_cands,
        },
        "highlights": {},
        "desc": f"Top match: {best_output} (score {best_score:.2f}, Δmed +{delta_med:.2f}, {len(all_cands)} candidates)",
        "stats": {
            "score": round(best_score, 2),
            "delta_med": round(delta_med, 2),
            "dict_words": dict_size,
            "candidates": len(all_cands),
            "transforms": ",".join(active_transforms),
            "max_words": max_words,
        },
    }
