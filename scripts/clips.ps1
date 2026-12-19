# Stays PowerShell: Windows-only surface (System.Speech/SAPI speech synthesizer), no Bun equivalent.
# Regenerates the push-to-talk test clips in scripts/clips/ (Windows SAPI voice, 16 kHz mono WAV).
# Run: pwsh -nop -File scripts/clips.ps1. Keep the texts in sync with CLIPS in scripts/ptt-check.ts.
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$out = Join-Path $PSScriptRoot "clips"
New-Item -ItemType Directory -Force $out | Out-Null
$clips = [ordered]@{
  a = "The jumping level was too hard for me"
  b = "I liked the music and the colors"
  chatter = "Purple elephants are dancing on the roof"
}
foreach ($k in $clips.Keys) {
  $s.SetOutputToWaveFile((Join-Path $out "$k.wav"), $fmt)
  $s.Speak($clips[$k])
}
$s.SetOutputToNull()
