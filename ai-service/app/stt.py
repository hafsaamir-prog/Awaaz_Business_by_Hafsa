"""Stage (a): speech-to-text with faster-whisper (MIT licence, CTranslate2 runtime). Models are loaded lazily."""
import math
import os
import re
import tempfile
from functools import lru_cache

from .languages import WHISPER

MODEL = os.getenv("WHISPER_MODEL", "small")          # tiny|base|small|medium|large-v3-turbo|large-v3
DEVICE = os.getenv("WHISPER_DEVICE", "auto")
COMPUTE = os.getenv("WHISPER_COMPUTE", "int8")
MAX_SECONDS = float(os.getenv("AUDIO_MAX_SECONDS", "30"))
VAD_FILTER = os.getenv("WHISPER_VAD", "true").lower() not in ("0", "false", "no")

# Short in-script domain hints steer Whisper away from wrong-script hallucinations (e.g. Malayalam/Telugu/Hindi).
SCRIPT_PROMPTS = {
    "ur": "یہ ایک دکاندار کا اردو صوتی حکم ہے: بل، ادائیگی، گاہک، مال، قیمت، روپے۔",
    "ps": "دا د یوه دوکاندار پښتو غږیز امر دی: بل، پیسې، پېرودونکی، مال، بیه، روپۍ.",
    "sd": "هي هڪ دڪاندار جو سنڌي آوازي حڪم آهي: بل، رقم، گراهڪ، مال، قيمت، روپيا.",
    "skr": "ایہہ ہک دکاندار دا سرائیکی صوتی حکم ہے: بل، رقم، گاہک، مال، قیمت، روپے۔",
    "pa": "ਇਹ ਇੱਕ ਦੁਕਾਨਦਾਰ ਦਾ ਪੰਜਾਬੀ ਹੁਕਮ ਹੈ: ਬਿੱਲ, ਰਕਮ, ਗਾਹਕ, ਮਾਲ, ਕੀਮਤ, ਰੁਪਏ।",
}

# Scripts that Whisper "small" frequently hallucinates into on low-resource Arabic-script speech.
_BAD_ARABIC_SCRIPT_RE = re.compile(
    r"[\u0900-\u09FF\u0A00-\u0DFF\u0E00-\u0E7F\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]"
)
_BAD_PANJABI_SCRIPT_RE = re.compile(
    r"[\u0900-\u09FF\u0A80-\u0DFF\u0E00-\u0E7F\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]"
)
_REPEAT_LOOP_RE = re.compile(r"([^\d\s]{1,8})\1{4,}")
_ARABIC_CHAR_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]")
_GURMUKHI_CHAR_RE = re.compile(r"[\u0A00-\u0A7F]")


def _is_hallucination(text: str, language: str) -> bool:
    t = text.strip()
    if not t:
        return True
    if _REPEAT_LOOP_RE.search(t.replace(" ", "")):
        return True
    if language == "pa":
        bad = len(_BAD_PANJABI_SCRIPT_RE.findall(t))
        good = len(_GURMUKHI_CHAR_RE.findall(t)) + len(_ARABIC_CHAR_RE.findall(t))
    else:
        bad = len(_BAD_ARABIC_SCRIPT_RE.findall(t))
        good = len(_ARABIC_CHAR_RE.findall(t))
    # Reject if wrong-script characters appear significantly or dominate the transcript.
    if bad >= 2 or (bad > 0 and bad >= good):
        return True
    return False


class AudioTooLong(Exception):
    pass


class AudioDecodeError(Exception):
    pass


@lru_cache(maxsize=1)
def _model():
    from faster_whisper import WhisperModel  # heavy import kept lazy so tests/mocks do not need it
    try:
        return WhisperModel(MODEL, device=DEVICE, compute_type=COMPUTE)
    except Exception:
        if DEVICE == "cpu":
            raise
        # Fall back cleanly to CPU/int8 when CUDA libraries are unavailable (e.g. Codespaces / CPU hosts)
        return WhisperModel(MODEL, device="cpu", compute_type="int8")


def transcribe(audio_bytes: bytes, language: str) -> dict:
    """Returns {text, confidence 0..1, duration}. Never raises on silence: confidence is simply ~0."""
    from faster_whisper.audio import decode_audio

    tmp_path = None
    try:
        # Close the temp file before decode_audio opens it (avoids PermissionError on Windows).
        with tempfile.NamedTemporaryFile(suffix=".audio", delete=False) as f:
            tmp_path = f.name
            f.write(audio_bytes)
        try:
            samples = decode_audio(tmp_path, sampling_rate=16000)
        except Exception as e:
            raise AudioDecodeError(f"could not decode audio: {e}") from e
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

    duration = len(samples) / 16000
    if duration > MAX_SECONDS:
        raise AudioTooLong(f"audio is {duration:.0f}s, limit is {MAX_SECONDS:.0f}s")
    if duration < 0.3:
        return {"text": "", "confidence": 0.0, "duration": duration}

    whisper_lang = WHISPER.get(language, "ur")
    opts = {
        "language": whisper_lang,
        "task": "transcribe",
        "beam_size": 5,
        "temperature": 0.0,
        "repetition_penalty": 1.2,
        "no_repeat_ngram_size": 3,
        "compression_ratio_threshold": 2.2,
        "log_prob_threshold": -1.0,
        "condition_on_previous_text": False,
        "initial_prompt": SCRIPT_PROMPTS.get(language),
    }
    if VAD_FILTER:
        segments, _info = _model().transcribe(
            samples,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500, "speech_pad_ms": 400},
            **opts,
        )
        segs = list(segments)
        # Retry once without VAD if a short/quiet regional-language clip was stripped entirely.
        if not segs and duration >= 0.5:
            segments, _info = _model().transcribe(samples, vad_filter=False, **opts)
            segs = list(segments)
    else:
        segments, _info = _model().transcribe(samples, vad_filter=False, **opts)
        segs = list(segments)

    text = " ".join(s.text.strip() for s in segs).strip()
    if not segs or _is_hallucination(text, language):
        return {"text": "", "confidence": 0.0, "duration": duration}
    # confidence = how likely the decoded words are, discounted by the chance it was not speech at all
    avg = sum(math.exp(s.avg_logprob) for s in segs) / len(segs)
    no_speech = sum(s.no_speech_prob for s in segs) / len(segs)
    return {"text": text, "confidence": round(max(0.0, min(1.0, avg * (1 - no_speech))), 3), "duration": duration}
