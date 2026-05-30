# Ankur's TTS Studio

A small local web app for turning pasted text into speech with the OpenAI Audio API.

The browser UI never sees your OpenAI API key. The key stays in a local `.env.local` file and the Node server sends requests to OpenAI.

## Features

- Paste text and generate playable audio.
- Select model, voice, output format, speed, and style instructions.
- Defaults to `gpt-4o-mini-tts` and the `marin` voice.
- Supports long text up to 60,000 characters by splitting it into chunks.
- Returns long text as one MP3 file.
- No npm install required; it uses Node built-in modules.

## Requirements

- Node.js 18 or newer.
- An OpenAI API key.

## Setup

Create your local env file:

```bash
cp .env.example .env.local
```

Edit `.env.local` and set your key:

```bash
OPENAI_API_KEY=sk-your-key-here
```

Do not commit `.env.local`. It contains your secret key.

## Run

From this folder:

```bash
node server.js
```

Open:

```text
http://127.0.0.1:8787
```

To use a different port:

```bash
PORT=8790 node server.js
```

Then open:

```text
http://127.0.0.1:8790
```

## Usage

1. Paste text into the editor.
2. Choose a model and voice.
3. Pick an audio format.
4. Optionally add style instructions.
5. Click **Start Audio**.
6. Play or download the generated audio.

For long text, choose MP3. The app automatically disables other formats when the pasted text is long, because chunked long-form output is combined into a single MP3.

## Models And Voices

Available models:

- `gpt-4o-mini-tts`
- `tts-1-hd`
- `tts-1`

Available voices include:

- `marin`
- `cedar`
- `alloy`
- `ash`
- `ballad`
- `coral`
- `echo`
- `fable`
- `nova`
- `onyx`
- `sage`
- `shimmer`
- `verse`

Style instructions are only sent for `gpt-4o-mini-tts`.

## Limits

- Maximum text length: 60,000 characters.
- Chunk size: about 3,800 characters.
- Speed range: `0.25` to `4.0`.
- Long text is supported as MP3 only.

## Troubleshooting

If the app says `OPENAI_API_KEY is not set`, check that `.env.local` contains exactly:

```bash
OPENAI_API_KEY=sk-your-key-here
```

Common mistakes:

- Using `OPEN_API_KEY` instead of `OPENAI_API_KEY`.
- Editing `.env.local` after the server is already running. Restart the server after changing env files.
- Opening a different port than the one printed by the server.

If port `8787` is already in use, start with another port:

```bash
PORT=8790 node server.js
```

## GitHub Safety

Before pushing, make sure `.env.local` is ignored and not staged:

```bash
git status --short
```

You should commit `.env.example`, not `.env.local`.
