"""Read-only Python test commands. No session or account data is accessed."""
import json
import platform
import sys
import time

START = time.monotonic()
COMMANDS = {
    "قائمه": "قائمة اختبارات Python",
    "حاله": "خدمة Python تعمل",
    "وقت": "الوقت المحلي للخدمة",
    "تاريخ": "تاريخ الخدمة",
    "اصدار": "إصدار Python",
    "نظام": "نظام التشغيل",
    "مده": "مدة تشغيل عملية الاختبار",
    "حساب": "جمع رقمين",
    "ضرب": "ضرب رقمين",
    "طرح": "طرح رقمين",
    "قسمه": "قسمة رقمين",
    "حروف": "عدد حروف النص",
    "كلمات": "عدد كلمات النص",
    "عكس": "عكس النص",
    "ترحيب": "رسالة ترحيب",
}

def respond(text):
    parts = text.strip().split(maxsplit=2)
    if len(parts) < 2 or parts[0] != ".تجربة":
        return None
    cmd = parts[1]
    arg = parts[2] if len(parts) > 2 else ""
    if cmd not in COMMANDS:
        return "اكتب .تجربة قائمه"
    if cmd == "قائمه":
        return "\n".join(".تجربة " + k + " — " + v for k, v in COMMANDS.items())
    if cmd == "حاله": return "خدمة Python تعمل"
    if cmd == "وقت": return time.strftime("%H:%M:%S")
    if cmd == "تاريخ": return time.strftime("%Y-%m-%d")
    if cmd == "اصدار": return platform.python_version()
    if cmd == "نظام": return platform.system()
    if cmd == "مده": return "مدة عملية الاختبار: %d ثانية" % int(time.monotonic() - START)
    if cmd == "حروف": return str(len(arg))
    if cmd == "كلمات": return str(len(arg.split()))
    if cmd == "عكس": return arg[::-1]
    if cmd == "ترحيب": return "أهلًا بك في SON BOT"
    try:
        a, b = map(float, arg.split())
        if not all(abs(n) < 1e100 for n in (a, b)): raise ValueError()
        if cmd == "حساب": return str(a + b)
        if cmd == "ضرب": return str(a * b)
        if cmd == "طرح": return str(a - b)
        if cmd == "قسمه": return str(a / b)
    except (ValueError, ZeroDivisionError):
        return "اكتب رقمين صحيحين للتجربة، وتجنب القسمة على صفر."
    return None

if __name__ == "__main__":
    try:
        request = {"text": sys.argv[1]} if len(sys.argv) > 1 else json.loads(sys.stdin.read(8192))
        print(json.dumps({"text": respond(str(request.get("text", ""))[:2000])}, ensure_ascii=False))
    except (ValueError, TypeError):
        print('{"text":null}')
