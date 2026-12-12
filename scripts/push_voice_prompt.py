"""Push the voice agent's extraction prompt to Langfuse Prompt Management as a new version.

  python scripts/push_voice_prompt.py                 # new version, label "production"
  python scripts/push_voice_prompt.py --label staging # e.g. to try a variant before promoting it

After that, edit / compare / roll back the prompt in the Langfuse UI; copilot/agents/voice/extract.py loads the
version labelled VOICE_PROMPT_LABEL (default "production") at run time."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from copilot.agents.voice.extract import LANGFUSE_PROMPT  # noqa: E402
from copilot.agents.voice.prompt import PROMPT_VERSION, SYSTEM  # noqa: E402
from copilot.tracing import MODEL, get_client  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--label", default="production")
    args = ap.parse_args()
    lf = get_client()
    if lf is None:
        sys.exit("Set LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY / LANGFUSE_HOST in .env first.")
    # Langfuse templates use {{var}}; our local prompt uses Python {var}
    template = SYSTEM.replace("{catalogue}", "{{catalogue}}")
    p = lf.create_prompt(name=LANGFUSE_PROMPT, type="text", prompt=template, labels=[args.label],
                         config={"model": MODEL, "repo_prompt_version": PROMPT_VERSION},
                         commit_message=f"repo prompt {PROMPT_VERSION}")
    lf.flush()
    print(f"Pushed '{LANGFUSE_PROMPT}' version {p.version} with label '{args.label}'.")


if __name__ == "__main__":
    main()
