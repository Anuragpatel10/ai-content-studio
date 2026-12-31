"""Writes down what is heard in sound files, with Whisper on this computer. Started by hearing.js: a JSON list of files on stdin, a JSON list of texts on stdout."""
import json
import os
import sys

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
OUT = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)

import librosa
import torch
from transformers import pipeline

job = json.load(sys.stdin)
gpu = torch.cuda.is_available()
hear = pipeline("automatic-speech-recognition", model=os.environ["HEARING_DIR"], device="cuda" if gpu else "cpu", dtype=torch.float16 if gpu else torch.float32)
texts = []
for file in job["files"]:
    sound, rate = librosa.load(file, sr=16000)
    texts.append(hear({"array": sound, "sampling_rate": rate}, return_timestamps=len(sound) > 28 * rate, generate_kwargs={"language": job["language"], "task": "transcribe"})["text"].strip())
json.dump(texts, OUT, ensure_ascii=False)
OUT.flush()
