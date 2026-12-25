"""Standalone Telegram test bot. Uses only Python standard library.
Uses PYTHON_TEST_BOT_TOKEN or the existing BOT_TOKEN. Stop other polling instances first.
"""
import json
import os
import time
import urllib.request
import urllib.error
from test_commands import respond

def main():
    token = (os.environ.get("PYTHON_TEST_BOT_TOKEN") or os.environ.get("BOT_TOKEN", "")).strip()
    if not token:
        raise SystemExit("Set BOT_TOKEN or PYTHON_TEST_BOT_TOKEN.")
    url = "https://api.telegram.org/bot" + token + "/"
    def call(method, data):
        req = urllib.request.Request(url + method, json.dumps(data).encode(), {"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=40) as res:
            obj = json.load(res)
        if not obj.get("ok"):
            raise RuntimeError("Telegram API error")
        return obj["result"]
    offset = 0
    print("Python Telegram test bot running", flush=True)
    while True:
        try:
            updates = call("getUpdates", {"offset": offset, "timeout": 25, "allowed_updates": ["message"]})
            for item in updates:
                offset = item["update_id"] + 1
                msg = item.get("message", {})
                if msg.get("chat", {}).get("type") != "private":
                    continue
                text = msg.get("text", "")[:2000]
                if text in ("/start", "/help"):
                    reply = respond(".تجربة قائمه")
                else:
                    reply = respond(text)
                if reply:
                    call("sendMessage", {"chat_id": msg["chat"]["id"], "text": reply})
        except (OSError, ValueError, RuntimeError):
            print("Telegram request failed; retrying", flush=True)
            time.sleep(5)

if __name__ == "__main__":
    main()
