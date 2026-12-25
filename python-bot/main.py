"""Linux test launcher for the existing WABAM services.
Python supervises the Node runtime; this is not a Python port.
"""
import os
import signal
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def main():
    env = os.environ.copy()
    env["WABAM_PYTHON_TEST"] = "1"
    # Never use the original deployment's data directory by default.
    data = ROOT / "data-python-test"
    data.mkdir(parents=True, exist_ok=True)
    env["WABAM_DATA_DIR"] = str(data)
    env["DATA_DIR"] = str(data)
    env["RAILWAY_VOLUME_MOUNT_PATH"] = str(data)
    child = subprocess.Popen(["node", "src/index.js"], cwd=ROOT, env=env)
    def stop(signum, frame):
        if child.poll() is None:
            child.terminate()
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        return child.wait()
    finally:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()

if __name__ == "__main__":
    sys.exit(main())
