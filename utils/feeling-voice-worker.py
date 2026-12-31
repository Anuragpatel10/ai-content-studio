"""Child process that owns the VoxCPM2 speech model. Started by feeling-voice.js, which sends one JSON request per line on stdin and reads JSON
answers on stdout. It opens no network port and never downloads anything.

Requests:  {"id", "op": "load" | "speak" | "usage" | "unload"}  and  {"op": "cancel"}, which is read while a line is being spoken.
Answers:   {"id", "event": "step", ...} while it works, then {"id", "ok": true, ...} or {"id", "ok": false, "code", "error"}.
"""
import json
import os
import queue
import resource
import sys
import threading
import time

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
os.environ["TQDM_DISABLE"] = "1"

# Libraries print to stdout. Only answers may go there, so everything else is sent to stderr.
OUT = os.fdopen(os.dup(1), "w", buffering=1, encoding="utf-8")
os.dup2(2, 1)
sys.stdout = sys.stderr

MODEL_DIR = os.environ["VOXCPM_DIR"]
DEVICE = os.environ.get("VOXCPM_DEVICE") or "cuda"
# Room for about 5 minutes of speech and text. The model's own 8192 steps would only take video memory: long texts come in parts.
MAX_STEPS = int(os.environ.get("VOXCPM_STEPS") or 2048)

requests: "queue.Queue[dict | None]" = queue.Queue()
cancelled = threading.Event()
model = None
load_sec = 0.0
references: dict = {}


class Refused(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def answer(**data):
    OUT.write(json.dumps(data, ensure_ascii=False) + "\n")
    OUT.flush()


def listen():
    for line in sys.stdin:
        try:
            r = json.loads(line)
        except ValueError:
            continue
        if r.get("op") == "cancel":
            cancelled.set()
        else:
            requests.put(r)
    requests.put(None)
    cancelled.set()


def usage():
    import torch

    gb = 1024**3
    out = {"device": DEVICE, "ramGb": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024**2, 2), "loadSec": round(load_sec, 1), "loaded": model is not None}
    if DEVICE.startswith("cuda") and torch.cuda.is_available():
        out |= {"vramGb": round(torch.cuda.memory_reserved() / gb, 2), "peakVramGb": round(torch.cuda.max_memory_reserved() / gb, 2)}
    return out


def load():
    """Build the model straight on the device in bfloat16. The library's own loader first makes a float32 copy (9 GB) in normal memory."""
    global model, load_sec
    if model is not None:
        return
    began = time.time()
    import torch
    from safetensors import safe_open
    from torch.nn.modules.module import register_module_parameter_registration_hook
    from transformers import LlamaTokenizerFast
    from voxcpm.model.voxcpm2 import AudioVAEV2, VoxCPM2Model, VoxCPMConfig

    if DEVICE.startswith("cuda") and not torch.cuda.is_available():
        raise Refused("no-gpu", "PyTorch cannot use the graphics card")
    with open(os.path.join(MODEL_DIR, "config.json"), encoding="utf-8") as f:
        config = VoxCPMConfig.model_validate_json(f.read())
    config.max_length = min(config.max_length, MAX_STEPS)
    tokenizer = LlamaTokenizerFast.from_pretrained(MODEL_DIR)
    vae_config = getattr(config, "audio_vae_config", None)
    vae = AudioVAEV2(config=vae_config) if vae_config else AudioVAEV2()

    def small(module, name, p):
        return None if p is None else torch.nn.Parameter(p.data.to(DEVICE, torch.bfloat16), requires_grad=False)

    hook = register_module_parameter_registration_hook(small)
    try:
        m = VoxCPM2Model(config, tokenizer, vae, None, device=DEVICE)
    finally:
        hook.remove()
    m.to(DEVICE, torch.bfloat16)
    m.audio_vae = m.audio_vae.to(DEVICE, torch.float32)
    own = m.state_dict()
    missing = {k for k in own if not k.startswith("audio_vae.") and "rotary" not in k and "rope" not in k}
    with torch.inference_mode(), safe_open(os.path.join(MODEL_DIR, "model.safetensors"), framework="pt", device="cpu") as f:
        for key in f.keys():
            if key in own:
                own[key].copy_(f.get_tensor(key))
                missing.discard(key)
        saved = torch.load(os.path.join(MODEL_DIR, "audiovae.pth"), map_location="cpu", weights_only=True)
        saved = saved.get("state_dict", saved)
        m.audio_vae.load_state_dict(saved, strict=False)
    if missing:
        raise Refused("bad-model", f"The model file lacks {len(missing)} parts, such as {sorted(missing)[0]}")
    model = m.eval()
    model.optimize(disable=True)
    if DEVICE.startswith("cuda"):
        torch.cuda.empty_cache()
    load_sec = time.time() - began


def cache_for(r):
    """What the model heard of the reference voice. Kept, because lines of one speaker follow each other."""
    ref = r.get("reference")
    if not ref:
        return None
    said, mood = r.get("moodText") or None, r.get("mood") or None
    key = (ref, os.path.getmtime(ref), said, mood)
    if key not in references:
        if len(references) >= 12:
            references.pop(next(iter(references)))
        references[key] = model.build_prompt_cache(prompt_text=said, prompt_wav_path=mood if said else None, reference_wav_path=ref)
    return references[key]


def speak(r):
    import numpy as np
    import soundfile as sf
    import torch

    if model is None:
        answer(id=r["id"], event="step", stage="loading")
        load()
    cuda = DEVICE.startswith("cuda")
    if cuda:
        torch.cuda.reset_peak_memory_stats()
    began = time.time()
    torch.manual_seed(int(r.get("seed") or 0))
    if cuda:
        torch.cuda.manual_seed_all(int(r.get("seed") or 0))
    answer(id=r["id"], event="step", stage="speaking", sec=0)
    rate = int(model.sample_rate)
    text = " ".join(str(r["text"]).split())
    if r.get("instruction"):
        text = f"({r['instruction']}){text}"
    parts, sec, told = [], 0.0, 0.0
    # Streaming, so that progress is real and a cancelled line stops at once.
    stream = model.generate_with_prompt_cache_streaming(
        target_text=text, prompt_cache=cache_for(r), min_len=2, max_len=MAX_STEPS // 2, inference_timesteps=int(r.get("steps") or 10),
        cfg_value=float(r.get("cfg") or 2.0), retry_badcase_ratio_threshold=float(r.get("ratio") or 6.0))
    try:
        for chunk in stream:
            wav = chunk[0].squeeze(0).float().numpy()
            parts.append(wav)
            sec += len(wav) / rate
            if cancelled.is_set():
                raise Refused("cancelled", "Stopped")
            if r.get("maxSec") and sec > r["maxSec"]:
                break  # it missed the end of the text; the quality check sees that it is too long
            if sec - told >= 0.8:
                told = sec
                answer(id=r["id"], event="step", stage="speaking", sec=round(sec, 1))
    finally:
        stream.close()
    audio = np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32)
    if not audio.size or not np.isfinite(audio).all() or float(np.abs(audio).max()) < 1e-3:
        raise Refused("no-sound", "The model returned no sound")
    part = f"{r['out']}.part"
    sf.write(part, np.clip(audio, -1, 1), rate, format="WAV", subtype="PCM_16")
    os.replace(part, r["out"])
    took = time.time() - began
    seconds = len(audio) / rate
    return {"sec": round(seconds, 3), "rate": rate, "tookSec": round(took, 2), "rtf": round(took / seconds, 3), **usage()}


def handle(r):
    op = r.get("op")
    if op == "load":
        load()
        return usage()
    if op == "speak":
        return speak(r)
    if op == "usage":
        return usage()
    raise Refused("unknown", f"Unknown request {op}")


def main():
    threading.Thread(target=listen, daemon=True).start()
    answer(event="ready", pid=os.getpid())
    while (r := requests.get()) is not None:
        cancelled.clear()
        try:
            answer(id=r.get("id"), ok=True, **handle(r))
        except Refused as e:
            answer(id=r.get("id"), ok=False, code=e.code, error=str(e))
        except Exception as e:  # noqa: BLE001 - every failure must be answered
            import traceback

            traceback.print_exc()
            memory = "out of memory" in str(e).lower()
            if memory:
                references.clear()
                try:
                    import torch

                    torch.cuda.empty_cache()
                except Exception:  # noqa: BLE001
                    pass
            answer(id=r.get("id"), ok=False, code="memory" if memory else "failed", error=str(e)[:300])


main()
