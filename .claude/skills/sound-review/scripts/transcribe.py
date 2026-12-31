"""Write down what is said, with the time of each word. Reads a JSON job on stdin, writes one JSON line per clip on stdout.
Job: { model: folder, device: auto | gpu | cpu, language: name or null, clips: [16 kHz mono wav, ...] }. Works without internet. Called by sound.mjs."""
import json
import os
import sys

os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1', TOKENIZERS_PARALLELISM='false')
import soundfile as sf
import torch
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline
from transformers.utils import logging

logging.set_verbosity_error()
NEED = 2.6e9  # bytes of video memory for the model and its work


def load(folder, device):
    gpu = device == 'cuda'
    kind = torch.float16 if gpu else torch.float32
    model = AutoModelForSpeechSeq2Seq.from_pretrained(folder, dtype=kind, low_cpu_mem_usage=True, use_safetensors=True, local_files_only=True).to(device)
    p = AutoProcessor.from_pretrained(folder, local_files_only=True)
    return pipeline('automatic-speech-recognition', model=model, tokenizer=p.tokenizer, feature_extractor=p.feature_extractor, dtype=kind, device=device)


def main():
    job = json.load(sys.stdin)
    device = 'cpu'
    if job['device'] != 'cpu' and torch.cuda.is_available():
        free = torch.cuda.mem_get_info()[0]
        if free > NEED or job['device'] == 'gpu':
            device = 'cuda'
        else:
            print(f'The graphics card has only {free / 1e9:.1f} GB free, so the processor does the work. That is slower.', file=sys.stderr)
    torch.set_num_threads(min(8, os.cpu_count() or 4))
    listen = load(job['model'], device)
    print(json.dumps({'device': device}), flush=True)
    how = {'task': 'transcribe', 'num_beams': 1, 'do_sample': False, 'condition_on_prev_tokens': False}
    if job.get('language'):
        how['language'] = job['language']
    for f in job['clips']:
        x, rate = sf.read(f, dtype='float32')
        assert rate == 16000 and x.ndim == 1
        out = listen({'raw': x, 'sampling_rate': rate}, return_timestamps='word', generate_kwargs=how)
        words = [{'text': c['text'].strip(), 'from': c['timestamp'][0], 'to': c['timestamp'][1]} for c in out['chunks']]
        print(json.dumps({'text': out['text'].strip(), 'words': words}, ensure_ascii=False), flush=True)


main()
