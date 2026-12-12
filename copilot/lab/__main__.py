"""python -m copilot.lab [--port 8765] [--no-browser]  ->  http://127.0.0.1:8765"""
import argparse
import threading
import webbrowser

import uvicorn

ap = argparse.ArgumentParser()
ap.add_argument("--port", type=int, default=8765)
ap.add_argument("--no-browser", action="store_true")
a = ap.parse_args()
url = f"http://127.0.0.1:{a.port}"
print(f"Agent Lab: {url}  (Ctrl+C to stop)")
if not a.no_browser:
    threading.Timer(1.5, lambda: webbrowser.open(url)).start()
uvicorn.run("copilot.lab.app:app", host="127.0.0.1", port=a.port, log_level="warning")
