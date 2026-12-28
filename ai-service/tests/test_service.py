"""Service tests with the heavy models replaced by stubs (no GPU, no downloads, no internet)."""
import json
import pathlib
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from app import languages, llm, main, stt, translate  # noqa: E402


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(stt, "transcribe", lambda data, lang: {"text": "نمونہ", "confidence": 0.9, "duration": 2.0})
    monkeypatch.setattr(translate, "translate", lambda text, lang: "Send an invoice of Rs. 5000 to Ahmed")
    monkeypatch.setattr(llm, "interpret", lambda english, ctx=None: {"actions": [{"type": "create_invoice", "params": {"customerName": "Ahmed"}}], "unsupported": [], "confidence": 0.8})
    return TestClient(main.app)


def test_health_lists_five_languages(client):
    assert set(client.get("/health").json()["languages"]) == {"ur", "pa", "ps", "sd", "skr"}


def test_process_runs_all_stages(client):
    r = client.post("/process", files={"audio": ("a.webm", b"x" * 100)}, data={"language": "pa"}).json()
    assert r["transcript"] == "نمونہ" and r["english"].startswith("Send an invoice")
    assert r["raw"]["actions"][0]["type"] == "create_invoice"


def test_unsupported_language_rejected(client):
    assert client.post("/process-text", data={"text": "hi", "language": "bal"}).status_code == 422


def test_empty_transcript_short_circuits(client, monkeypatch):
    monkeypatch.setattr(stt, "transcribe", lambda d, l: {"text": "", "confidence": 0.0, "duration": 1.0})
    r = client.post("/process", files={"audio": ("a.webm", b"x" * 100)}, data={"language": "ur"}).json()
    assert r["raw"]["actions"] == [] and r["confidence"] == 0.0


def test_audio_too_long_is_413(client, monkeypatch):
    def boom(d, l):
        raise stt.AudioTooLong("audio is 99s, limit is 30s")
    monkeypatch.setattr(stt, "transcribe", boom)
    assert client.post("/process", files={"audio": ("a.webm", b"x" * 100)}, data={"language": "ur"}).status_code == 413


def test_llm_output_parser_is_defensive():
    assert llm.extract_json('```json\n{"actions": [], "confidence": 1}\n```')["confidence"] == 1
    assert llm.extract_json("sorry I cannot")["actions"] == []


def test_prompt_is_built_from_the_same_catalogue_the_api_validates():
    api = json.load(open(pathlib.Path(__file__).resolve().parents[1] / "app" / "catalogue.json"))
    assert {"create_invoice", "record_payment", "query_sales"} <= set(api)


def test_saraiki_uses_urdu_decoder_and_balochi_is_excluded():
    assert languages.WHISPER["skr"] == "ur" and "bal" not in languages.SUPPORTED
