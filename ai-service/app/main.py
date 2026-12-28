"""Voice AI service: speech-to-text -> translation -> understanding. Called only by the pipeline worker.

Not exposed to the internet: it has no authentication of its own, so keep it on the internal network.
Audio is held in memory; decoding uses a temporary file that is deleted immediately after.
"""
import json
import time
import urllib.error

from fastapi import FastAPI, File, Form, HTTPException, UploadFile

from . import languages, llm, stt, translate

app = FastAPI(title="Awaaz AI service", version="1.0.0")
MAX_BYTES = 4 * 1024 * 1024


def _lang(language: str) -> str:
    if language not in languages.SUPPORTED:
        raise HTTPException(422, f"unsupported language, use one of {languages.SUPPORTED}")
    return language


async def _audio(upload: UploadFile) -> bytes:
    data = await upload.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "audio too large")
    return data


@app.get("/health")
def health():
    return {"status": "ok", "languages": languages.SUPPORTED, "whisper": stt.MODEL, "translator": translate.BACKEND, "llm": llm.MODEL}


def _understand(text: str, language: str, context: str | None):
    t0 = time.time()
    try:
        english = translate.translate(text, language)
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise HTTPException(502, f"translator/LLM unreachable or timed out: {e}")
    t1 = time.time()
    try:
        raw = llm.interpret(english, json.loads(context) if context else None)
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise HTTPException(502, f"LLM service unreachable or timed out: {e}")
    return english, raw, {"translate_ms": int((t1 - t0) * 1000), "understand_ms": int((time.time() - t1) * 1000)}


@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...), language: str = Form(...)):
    try:
        return stt.transcribe(await _audio(audio), _lang(language))
    except stt.AudioTooLong as e:
        raise HTTPException(413, str(e))
    except stt.AudioDecodeError as e:
        raise HTTPException(415, str(e))


@app.post("/process")
async def process(audio: UploadFile = File(...), language: str = Form(...), context: str | None = Form(None)):
    lang = _lang(language)
    t0 = time.time()
    try:
        s = stt.transcribe(await _audio(audio), lang)
    except stt.AudioTooLong as e:
        raise HTTPException(413, str(e))
    except stt.AudioDecodeError as e:
        raise HTTPException(415, str(e))
    stt_ms = int((time.time() - t0) * 1000)
    if not s["text"]:
        return {"transcript": "", "english": "", "confidence": s["confidence"], "raw": {"actions": [], "unsupported": [], "confidence": 0.0}, "timings": {"stt_ms": stt_ms}}
    try:
        english, raw, timings = _understand(s["text"], lang, context)
    except HTTPException as e:
        # Preserve the successful STT transcript even if translation/LLM times out on slow CPU hosts.
        if e.status_code == 502:
            return {"transcript": s["text"], "english": "", "confidence": s["confidence"], "error": "llm_timeout", "raw": {"actions": [], "unsupported": [], "confidence": 0.0}, "timings": {"stt_ms": stt_ms}}
        raise
    return {"transcript": s["text"], "english": english, "confidence": s["confidence"], "raw": raw, "timings": {"stt_ms": stt_ms, **timings}}


@app.post("/process-text")
async def process_text(text: str = Form(...), language: str = Form(...), context: str | None = Form(None)):
    """Text injection (no audio): used for evaluation of stages b+c and for demos without a microphone."""
    lang = _lang(language)
    english, raw, timings = _understand(text, lang, context)
    return {"transcript": text, "english": english, "confidence": 1.0, "raw": raw, "timings": timings}
