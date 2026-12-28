"""Stage (a): speech-to-text with faster-whisper (MIT licence, CTranslate2 runtime). Models are loaded lazily."""
import math
import os
import tempfile
from functools import lru_cache

from .languages import WHISPER

MODEL = os.getenv("WHISPER_MODEL", "small")          # tiny|base|small|medium|large-v3 ; small fits CPU demos
DEVICE = os.getenv("WHISPER_DEVICE", "auto")
COMPUTE = os.getenv("WHISPER_COMPUTE", "int8")
MAX_SECONDS = float(os.getenv("AUDIO_MAX_SECONDS", "30"))


class AudioTooLong(Exception):
    pass


@lru_cache(maxsize=1)
def _model():
    from faster_whisper import WhisperModel  # heavy import kept lazy so tests/mocks do not need it
    return WhisperModel(MODEL, device=DEVICE, compute_type=COMPUTE)


def transcribe(audio_bytes: bytes, language: str) -> dict:
    """Returns {text, confidence 0..1, duration}. Never raises on silence: confidence is simply ~0."""
    from faster_whisper.audio import decode_audio

    with tempfile.NamedTemporaryFile(suffix=".audio", delete=True) as f:
        f.write(audio_bytes)
        f.flush()
        samples = decode_audio(f.name, sampling_rate=16000)
    duration = len(samples) / 16000
    if duration > MAX_SECONDS:
        raise AudioTooLong(f"audio is {duration:.0f}s, limit is {MAX_SECONDS:.0f}s")
    if duration < 0.3:
        return {"text": "", "confidence": 0.0, "duration": duration}

    segments, _info = _model().transcribe(
        samples, language=WHISPER.get(language, "ur"), vad_filter=True, beam_size=5, condition_on_previous_text=False,
    )
    segs = list(segments)
    text = " ".join(s.text.strip() for s in segs).strip()
    if not segs:
        return {"text": "", "confidence": 0.0, "duration": duration}
    # confidence = how likely the decoded words are, discounted by the chance it was not speech at all
    avg = sum(math.exp(s.avg_logprob) for s in segs) / len(segs)
    no_speech = sum(s.no_speech_prob for s in segs) / len(segs)
    return {"text": text, "confidence": round(max(0.0, min(1.0, avg * (1 - no_speech))), 3), "duration": duration}
