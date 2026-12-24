# Deployment checklist

- [ ] Node.js 20 or newer
- [ ] Persistent volume mounted and WABAM_DATA_DIR points to it
- [ ] BOT_TOKEN configured
- [ ] OWNER_TELEGRAM_ID configured
- [ ] WA_OWNER_NUMBER configured if the developer number differs from the linked number
- [ ] npm install completed from repository root
- [ ] npm run check passes
- [ ] Telegram bot responds to /start
- [ ] Pairing code is delivered only to the configured owner


## Google sign-in for WhatsApp installation

- Create a Google OAuth 2.0 **Web application** client.
- Add `https://son.fadehost.app/api/auth/google/callback` as an authorized redirect URI in Google Cloud Console.
- Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `PUBLIC_BASE_URL=https://son.fadehost.app` in the FadeHost environment. Keep the client secret out of Git.
- The `/install.html` page requires a SON account. Users can register/sign in with their SON username and password or use Google. The developer can use the existing developer login.
- Each account can complete up to three successful WhatsApp number links per Cairo calendar day. Failed/expired pairing attempts do not consume quota; unused daily allowance does not roll over.
- Website-wide and per-number start/stop/restart controls are restricted to the developer account. Telegram controls remain restricted to the Telegram owner.
