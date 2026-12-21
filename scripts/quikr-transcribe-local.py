"""English speech recognition for the isolated Quikr route. Input/output are pipes."""
from hashlib import sha256
from pathlib import Path
import subprocess
import sys

import numpy
import torch
import whisper

weights = Path.home() / ".cache" / "whisper" / "base.pt"
with weights.open("rb") as stored:
    digest = sha256()
    for block in iter(lambda: stored.read(1024 * 1024), b""):
        digest.update(block)
    if digest.hexdigest() != "ed3a0b6b1c0edf879ad9b11b1af5a0e6ab5db9205f891f668f8b0e6c6326e34e":
        raise ValueError("Unexpected speech model")
audio = sys.stdin.buffer.read(1048577)
if not 0 < len(audio) <= 1048576:
    raise ValueError("Invalid recording size")
decoded = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "pipe",
    "-i", "pipe:0", "-t", "30", "-ar", "16000", "-ac", "1", "-f", "f32le", "pipe:1"],
    input=audio, capture_output=True, check=True, timeout=8)
torch.set_num_threads(2)
model = whisper.load_model(str(weights), device="cpu")
result = model.transcribe(numpy.frombuffer(decoded.stdout, dtype=numpy.float32).copy(), language="en",
    fp16=False, temperature=0, condition_on_previous_text=False)
speech = " ".join(s["text"].strip() for s in result["segments"] if s["no_speech_prob"] < 0.6).strip()
if 0 < len(speech) <= 500:
    sys.stdout.write(speech)
