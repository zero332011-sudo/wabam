# Python test service

This directory is isolated from the original JavaScript bot. The current Python implementation is a WhatsApp Cloud API webhook, not a Baileys linked-device client. It does not import the original session, pair by phone number, or implement the full bot or Telegram installation menu. It requires a Meta WhatsApp Business Cloud API setup; it cannot use the original linked-device credentials.

## Local command test (no network or credentials)
From the repository root:
```sh
python3 python-bot/test_commands.py '.تجربة قائمه'
python3 python-bot/test_commands.py '.تجربة حساب 2 3'
```
Send `.تجربة قائمه` to the configured Cloud API number to see the 15 test commands.

## Webhook service
Set environment variables in the hosting dashboard, not in Git:
- WA_CLOUD_TOKEN: Meta access token
- WA_PHONE_NUMBER_ID: Cloud API phone number ID
- WA_VERIFY_TOKEN: your webhook verification token
- WA_APP_SECRET: Meta app secret
- WA_GRAPH_VERSION: supported Graph API version including the v prefix
- PORT: hosting port (default 8080)

Start with `python3 python-bot/main.py`. Configure the public HTTPS webhook URL ending in `/webhook` in the Meta app and subscribe to messages. No Node runtime is required for this entry point. The webhook requires valid Meta configuration; it is not a drop-in replacement for the existing WhatsApp linked-device bot. Do not run two clients against the same linked-device session. Keep the original branch unchanged while testing.
