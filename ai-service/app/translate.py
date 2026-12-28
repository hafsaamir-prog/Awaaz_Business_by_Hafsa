"""Stage (b): translation to English.

Default backend: NLLB-200 distilled 600M. LICENCE NOTE: the model weights are CC-BY-NC-4.0 (non-commercial).
That is fine for coursework, but it is not an OSI "open source" licence - say so in the report. Set
TRANSLATOR=llm to translate with the Ollama model instead (Apache-2.0 weights) if you want a fully open stack.
"""
import os
from functools import lru_cache

from .languages import NAMES, NLLB, NLLB_FALLBACK, NLLB_TARGET

BACKEND = os.getenv("TRANSLATOR", "nllb")
NLLB_MODEL = os.getenv("NLLB_MODEL", "facebook/nllb-200-distilled-600M")


@lru_cache(maxsize=1)
def _nllb():
    from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
    tok = AutoTokenizer.from_pretrained(NLLB_MODEL)
    model = AutoModelForSeq2SeqLM.from_pretrained(NLLB_MODEL)
    return tok, model


def source_tag(language: str) -> str:
    """NLLB tag for the language; falls back to Urdu if the tokenizer does not know the tag."""
    tag = NLLB.get(language, NLLB_FALLBACK)
    tok, _ = _nllb()
    return tag if tok.convert_tokens_to_ids(tag) != tok.unk_token_id else NLLB_FALLBACK


def translate(text: str, language: str) -> str:
    if not text.strip():
        return ""
    if BACKEND == "llm":
        from . import llm
        return llm.translate(text, NAMES.get(language, "Urdu"))
    import torch
    tok, model = _nllb()
    tok.src_lang = source_tag(language)
    inputs = tok(text, return_tensors="pt", truncation=True, max_length=256)
    with torch.no_grad():
        out = model.generate(**inputs, forced_bos_token_id=tok.convert_tokens_to_ids(NLLB_TARGET), max_new_tokens=200, num_beams=4)
    return tok.batch_decode(out, skip_special_tokens=True)[0].strip()
