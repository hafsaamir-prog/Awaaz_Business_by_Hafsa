"""Stage (c): understanding. A local LLM served by Ollama turns English text into structured actions.

The model is only a *proposer*: its output is untrusted JSON. The Node API validates it against strict
schemas, resolves customers, and asks the owner to confirm before anything runs.
"""
import json
import os
import re
import urllib.request

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
MODEL = os.getenv("LLM_MODEL", "qwen2.5:7b-instruct")  # Apache-2.0 weights; use qwen2.5:3b-instruct on small machines
OLLAMA_TIMEOUT = int(os.getenv("OLLAMA_TIMEOUT_SEC", "180"))
OLLAMA_NUM_CTX = int(os.getenv("OLLAMA_NUM_CTX", "2048"))

_CATALOGUE = json.load(open(os.path.join(os.path.dirname(__file__), "catalogue.json"), encoding="utf-8"))

SYSTEM = """You are the understanding engine of a voice business assistant for small shop owners in Pakistan.
You receive the ENGLISH translation of what the owner said (it may be imperfect: names can be misspelt, numbers may be words).
Return ONLY a JSON object, no prose:
{{"actions":[{{"type":"<action>","params":{{...}}}}],"unsupported":[{{"request":"<what was asked>","reason":"<why not>"}}],"confidence":<0..1>}}

Allowed actions (you must NEVER invent another):
{catalogue}

Rules:
- One sentence may contain several instructions: output one action per instruction, in spoken order.
- If the owner corrects himself ("no, make it 6000"), output only the corrected value.
- Questions ("how much did I sell", "who owes me") use the query_* actions.
- Convert spoken numbers to digits ("twelve thousand" -> 12000). Amounts are in rupees. Use customer names as spoken, without titles (Mr, Sahib, Bhai).
- If a required detail was NOT said (no amount, no customer), OMIT that param. NEVER guess or invent values.
- Anything that is not in the allowed actions (weather, jokes, deleting data, paying bills, sending WhatsApp) goes in "unsupported" with a short honest reason. Never force it into an action.
- Set confidence low (<0.5) if the text is garbled or you are unsure what the owner wants.
{previous}"""

PREVIOUS = """
The owner is ANSWERING a question about this unfinished request. Previous draft: {draft}
Still missing: {missing}
Fill the missing details from the new text and return the COMPLETE actions array."""


def _chat(system: str, user: str, as_json: bool, timeout: int = OLLAMA_TIMEOUT, num_predict: int = 256) -> str:
    body = {
        "model": MODEL,
        "stream": False,
        "keep_alive": "15m",
        "options": {"temperature": 0, "num_ctx": OLLAMA_NUM_CTX, "num_predict": num_predict},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    if as_json:
        body["format"] = "json"
    req = urllib.request.Request(f"{OLLAMA_URL}/api/chat", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())["message"]["content"]


def extract_json(text: str) -> dict:
    """Parse model output defensively: strip code fences / stray prose, never raise."""
    try:
        return json.loads(text)
    except Exception:
        m = re.search(r"\{.*\}", text, re.S)
        if m:
            try:
                return json.loads(m.group(0))
            except Exception:
                pass
    return {"actions": [], "unsupported": [], "confidence": 0.0}


def interpret(english: str, context: dict | None = None) -> dict:
    prev = ""
    if context and context.get("previous"):
        p = context["previous"]
        prev = PREVIOUS.format(draft=json.dumps(p.get("actions")), missing=json.dumps(p.get("missing")))
    system = SYSTEM.format(catalogue="\n".join(f"- {k}: {v}" for k, v in _CATALOGUE.items()), previous=prev)
    for _ in range(2):  # one retry if the model produced unparsable output
        out = extract_json(_chat(system, english, as_json=True))
        if isinstance(out, dict) and "actions" in out:
            out.setdefault("unsupported", [])
            out.setdefault("confidence", 0.5)
            return out
    return {"actions": [], "unsupported": [], "confidence": 0.0}


def translate(text: str, language_name: str) -> str:
    hint = ""
    if language_name == "Punjabi":
        hint = " The text may be written in Gurmukhi or Shahmukhi script."
    elif language_name == "Saraiki":
        hint = " The text may be written in Saraiki/Urdu script (transcribed with an Urdu speech model)."
    return _chat(
        f"Translate this {language_name} small-business voice command to natural English.{hint} "
        "Keep customer names, product names, phone numbers, and rupee amounts accurate. Output only the English translation.",
        text,
        as_json=False,
        num_predict=120,
    ).strip()
