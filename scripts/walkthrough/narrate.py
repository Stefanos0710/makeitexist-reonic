"""Write a local scratch voiceover with the installed Flite libraries."""
import ctypes
import ctypes.util
import sys
from pathlib import Path


def load(name):
    library = ctypes.util.find_library(name)
    if not library:
        raise SystemExit(f"Could not find {name}. Supply a WAV with --voiceover instead.")
    return ctypes.CDLL(library)


def synthesize(text, output):
    flite = load("flite")
    slt = load("flite_cmu_us_slt")
    flite.flite_init()
    slt.register_cmu_us_slt.argtypes = [ctypes.c_char_p]
    slt.register_cmu_us_slt.restype = ctypes.c_void_p
    slt.unregister_cmu_us_slt.argtypes = [ctypes.c_void_p]
    flite.flite_text_to_speech.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.c_char_p]
    flite.flite_text_to_speech.restype = ctypes.c_float
    voice = slt.register_cmu_us_slt(None)
    try:
        duration = flite.flite_text_to_speech(text.encode(), voice, str(output).encode())
    finally:
        slt.unregister_cmu_us_slt(voice)
    if duration <= 0 or not output.is_file():
        raise SystemExit("Flite could not generate the narration.")
    return duration


if __name__ == "__main__":
    print(synthesize(Path(sys.argv[1]).read_text(encoding="utf-8"), Path(sys.argv[2])))
