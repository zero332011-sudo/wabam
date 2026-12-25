"""Standalone WhatsApp Cloud API webhook. No Node or original session files."""
import hashlib
import hmac
import json
import os
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from test_commands import respond

TOKEN = os.environ.get("WA_CLOUD_TOKEN", "")
PHONE = os.environ.get("WA_PHONE_NUMBER_ID", "")
VERIFY = os.environ.get("WA_VERIFY_TOKEN", "")
SECRET = os.environ.get("WA_APP_SECRET", "")
VERSION = os.environ.get("WA_GRAPH_VERSION", "")
def send(to, text):
    url = f"https://graph.facebook.com/{VERSION}/{PHONE}/messages"
    body = json.dumps({"messaging_product":"whatsapp","to":to,"type":"text","text":{"body":text[:4000]}}).encode()
    req = urllib.request.Request(url, body, {"Authorization":"Bearer " + TOKEN, "Content-Type":"application/json"})
    with urllib.request.urlopen(req, timeout=15) as res:
        res.read()

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def reply(self, status, body=""):
        self.send_response(status)
        self.end_headers()
        self.wfile.write(body.encode())
    def do_GET(self):
        p = urlparse(self.path)
        q = parse_qs(p.query)
        if p.path == "/webhook" and q.get("hub.mode") == ["subscribe"] and hmac.compare_digest(q.get("hub.verify_token", [""])[0], VERIFY):
            return self.reply(200, q.get("hub.challenge", [""])[0])
        self.reply(404)
    def do_POST(self):
        if self.path != "/webhook":
            return self.reply(404)
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if not 0 < n <= 1000000:
                return self.reply(413)
            raw = self.rfile.read(n)
            sig = "sha256=" + hmac.new(SECRET.encode(), raw, hashlib.sha256).hexdigest()
            if not hmac.compare_digest(sig, self.headers.get("X-Hub-Signature-256", "")):
                return self.reply(403)
            data = json.loads(raw)
            for entry in data.get("entry", []):
                for change in entry.get("changes", []):
                    value = change.get("value", {})
                    if value.get("metadata", {}).get("phone_number_id") != PHONE:
                        continue
                    for msg in value.get("messages", []):
                        if msg.get("type") != "text":
                            continue
                        text = msg.get("text", {}).get("body", "")[:2000]
                        answer = respond(text)
                        if answer:
                            send(msg["from"], answer)
            self.reply(200, "ok")
        except Exception:
            self.reply(500, "request failed")

def main():
    if not all((TOKEN, PHONE, VERIFY, SECRET, VERSION)):
        raise SystemExit("Set WA_CLOUD_TOKEN, WA_PHONE_NUMBER_ID, WA_VERIFY_TOKEN, WA_APP_SECRET, WA_GRAPH_VERSION.")
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), Handler).serve_forever()
if __name__ == "__main__":
    main()
