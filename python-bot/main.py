"""Standalone offline Python test console. No WhatsApp connection or Node process."""
import sys
from test_commands import respond

def main():
    print("SON Python — اختبار محلي فقط. اكتب .تجربة قائمه أو خروج.")
    for line in sys.stdin:
        line = line.strip()
        if line == "خروج":
            break
        if not line:
            continue
        result = respond(line[:2000])
        print(result if result is not None else "اكتب .تجربة قائمه", flush=True)

if __name__ == "__main__":
    main()
