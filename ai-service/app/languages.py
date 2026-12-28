"""Language handling.

Supported end to end: Urdu (ur), Punjabi (pa), Pashto (ps), Sindhi (sd), Saraiki (skr).
Balochi (bal) is the language intentionally left out: no usable open speech-to-text model exists for it
(see the report). The brief requires at least five of six, so the other five are implemented.

Honest limitations (put these in the report, measured per language in the evaluation table):
  * Whisper has no Saraiki model. We decode Saraiki speech with the Urdu model (closest written/spoken form)
    and expect a higher error rate than for the other four languages.
  * Whisper's Punjabi output is Gurmukhi script; Pakistani Punjabi is usually written in Shahmukhi. The
    translation model is given the matching script tag so meaning survives, but this is a known weak point.
"""

# language the owner picked  -> Whisper language code used for decoding
WHISPER = {"ur": "ur", "pa": "pa", "ps": "ps", "sd": "sd", "skr": "ur"}

# language the owner picked -> NLLB-200 source tag (verified at startup; see translate.py for fallback)
NLLB = {"ur": "urd_Arab", "pa": "pan_Guru", "ps": "pbt_Arab", "sd": "snd_Arab", "skr": "skr_Arab"}
NLLB_FALLBACK = "urd_Arab"
NLLB_TARGET = "eng_Latn"

NAMES = {"ur": "Urdu", "pa": "Punjabi", "ps": "Pashto", "sd": "Sindhi", "skr": "Saraiki"}
SUPPORTED = tuple(NAMES)
