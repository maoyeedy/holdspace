# Troubleshooting

- **Wrong or silent microphone:** set the default input in your system's sound settings, or in Chrome's site settings. The stand uses Chrome's default microphone.
- **Nothing recognised, or odd text:** open `http://localhost:8787/selftest.html` in the same Chrome. It checks the Chrome version and the speech model and runs a sample sentence through the recogniser.

Settings with no button: `PORT` (default 8787) and `HOLDSPACE_HOME` (the events folder) as environment variables; a card's `color` in `booth.toml`.
