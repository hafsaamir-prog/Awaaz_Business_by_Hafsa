# Evaluation samples

Record >= 10 commands per supported language (your own voice or consenting classmates; get consent, and do not
commit recordings: `.gitignore` excludes audio). At least 3 per language must NOT be based on the brief's examples.
Put the files under `samples/<lang>/NN.webm` and fill `manifest.csv`:

```
file,language,reference_transcript,expected_actions,in_examples
samples/ur/01.webm,ur,"<exactly what was said, in the original script>",create_invoice,yes
samples/ur/02.webm,ur,"<...>",record_payment|query_sales,no
```

`expected_actions` = pipe-separated action types you expect; empty for an unsupported request.
Then `cd ai-service && python evaluate.py ../samples/manifest.csv`.
