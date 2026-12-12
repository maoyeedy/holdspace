# Troubleshooting

- **Wrong or silent microphone:** set the default input in your system's sound settings (or Chrome's site settings for the microphone). The stand uses Chrome's default microphone.
- **Nothing recognised or odd text:** open `http://localhost:8787/selftest.html` in the same Chrome window. It checks the Chrome version and the speech model and plays a sample sentence through the recogniser.
- **Port busy:** another holdspace (or another program) holds port 8787. Stop it, or start with `PORT=8788`.
- **Card colors:** each card takes a palette color; set `color` in `booth.toml` to pick one.
- **Events somewhere else:** `HOLDSPACE_HOME=...` moves the events folder.
