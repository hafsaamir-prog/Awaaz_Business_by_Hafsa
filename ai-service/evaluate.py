"""Per-language evaluation of the voice pipeline (Task 1, item 9).

Input: samples/manifest.csv with one row per recorded command:
    file,language,reference_transcript,expected_actions,in_examples
    samples/ur/01.webm,ur,"<what was said, in the original script>","create_invoice|record_payment",yes

Run:  python evaluate.py samples/manifest.csv > results.json
Output: a Markdown table per language: WER (transcription quality), action accuracy (understanding), failures.

 * WER  = word error rate of the Whisper transcript against your reference transcript (lower is better).
 * Understanding accuracy = the set of action types produced equals the expected set (after the API's
   strict validation). Parameters are checked in the failure notes.
Record >= 10 commands per language, >= 3 per language NOT taken from the brief's example list (in_examples=no).
"""
import csv
import json
import sys
from collections import defaultdict

import jiwer
import httpx

API = "http://127.0.0.1:8000"


def main(path: str):
    rows = list(csv.DictReader(open(path, encoding="utf-8")))
    per = defaultdict(lambda: {"n": 0, "wer": [], "ok": 0, "fails": []})
    with httpx.Client(timeout=180) as c:
        for r in rows:
            lang = r["language"]
            with open(r["file"], "rb") as f:
                res = c.post(f"{API}/process", files={"audio": f}, data={"language": lang}).json()
            got = sorted({a["type"] for a in res["raw"].get("actions", [])})
            want = sorted(x for x in r["expected_actions"].split("|") if x)
            wer = jiwer.wer(r["reference_transcript"], res["transcript"] or " ")
            p = per[lang]
            p["n"] += 1
            p["wer"].append(wer)
            if got == want:
                p["ok"] += 1
            else:
                p["fails"].append({"file": r["file"], "heard": res["transcript"], "english": res["english"], "want": want, "got": got})
    print("| Language | Clips | Mean WER | Understanding accuracy |")
    print("|---|---|---|---|")
    for lang, p in sorted(per.items()):
        print(f"| {lang} | {p['n']} | {sum(p['wer']) / p['n']:.2f} | {p['ok']}/{p['n']} ({100 * p['ok'] / p['n']:.0f}%) |")
    print("\n<!-- failures (discuss these in the report) -->")
    print(json.dumps({k: v["fails"] for k, v in per.items()}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "samples/manifest.csv")
