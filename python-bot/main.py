"""Isolated WhatsApp test bot. Requires neonize; no Node or original session."""
import os
import re
from pathlib import Path
from neonize.client import NewClient
from neonize.events import MessageEv, ConnectedEv
from neonize.proto.waCommon_pb2 import ClientName
from neonize import extract_text
from test_commands import respond

def main():
    directory = Path(os.environ.get("PYTHON_SESSION_DIR", "data-python-test")).resolve()
    directory.mkdir(parents=True, exist_ok=True)
    client = NewClient(str(directory / "whatsapp-python.db"))
    @client.event(ConnectedEv)
    def connected(client, event):
        print("Python WhatsApp connected", flush=True)
    @client.event(MessageEv)
    def message(client, event):
        try:
            source = event.Info.MessageSource
            if source.IsFromMe or source.IsGroup:
                return
            text = extract_text(event.Message) or ""
            if text.strip() == ".تست":
                reply = "بوت بايثون شغال. اكتب .تجربة قائمه"
            else:
                reply = respond(text[:2000])
            if reply:
                client.reply_message(reply, event)
        except Exception as exc:
            print("Message error:", type(exc).__name__, flush=True)
    phone = os.environ.get("PYTHON_PAIR_PHONE", "").strip()
    if phone:
        if not re.fullmatch(r"[1-9][0-9]{7,14}", phone):
            raise SystemExit("PYTHON_PAIR_PHONE must be international digits only")
        code = client.PairPhone(phone, show_push_notification=True, client_name=ClientName.LINUX)
        print("WhatsApp link code:", code, flush=True)
    client.connect()

if __name__ == "__main__":
    main()
