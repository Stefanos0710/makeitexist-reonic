"""Langfuse wiring (owner: Aditya). Import `openai` and `observe` from here, not directly.

- If LANGFUSE_* keys are set, every OpenAI call is traced (langfuse.openai drop-in) and @observe() spans nest per agent.
- If not, everything still runs (no-op decorator) so nobody is blocked on keys.
"""
import os

from dotenv import load_dotenv

load_dotenv()

if os.getenv("LANGFUSE_PUBLIC_KEY"):
    from langfuse import get_client, observe  # noqa: F401
    from langfuse.openai import openai  # noqa: F401  drop-in, auto-traces calls
else:  # pragma: no cover
    import openai  # noqa: F401

    def observe(*dargs, **dkwargs):
        def wrap(fn):
            return fn
        return dargs[0] if dargs and callable(dargs[0]) else wrap

    def get_client():
        return None

# gpt-5 is deprecated (404) as of 2026-12. Vision model picked with eval/compare_models.py (see README).
MODEL = os.getenv("OPENAI_MODEL", "gpt-6.2-sol")
VISION_MODEL = os.getenv("OPENAI_VISION_MODEL", "gpt-6.2-sol")
