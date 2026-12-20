# Troubleshooting

- **Wrong or silent microphone:** set the default input in your system's sound settings, or in Chrome's site settings. The stand uses Chrome's default microphone.
- **Nothing recognised, or odd text:** open `http://localhost:8787/selftest.html` in the same Chrome. It checks the Chrome version and the speech model and runs a sample sentence through the recogniser.
- **Setup says `Could not read answers` with a file and line:** `answers.jsonl` is malformed or unreadable. The app never rewrites it; fix that line or its file permissions, then reload setup. A missing file is normal and means no answers yet.

Settings with no button: `PORT` (default 8787, an integer from 1 to 65535) and `HOLDSPACE_HOME` (the events folder) as environment variables; a card's `color` in `booth.toml`.
