const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { URL } = require("node:url");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const PORT = Number(process.env.PORT || 8787);
const MAX_TEXT_CHARS = 60000;
const CHUNK_TEXT_CHARS = 3800;
const REQUEST_BODY_LIMIT_BYTES = 768 * 1024;

const MODELS = [
  {
    id: "gpt-4o-mini-tts",
    label: "GPT-4o mini TTS",
    description: "Best default: newest, reliable, supports style instructions.",
    supportsInstructions: true,
  },
  {
    id: "tts-1-hd",
    label: "TTS-1 HD",
    description: "Older high-quality model, fewer voice controls.",
    supportsInstructions: false,
  },
  {
    id: "tts-1",
    label: "TTS-1",
    description: "Older low-latency model, fewer voice controls.",
    supportsInstructions: false,
  },
];

const ALL_VOICES = [
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "fable",
  "nova",
  "onyx",
  "sage",
  "shimmer",
  "verse",
  "marin",
  "cedar",
];

const LEGACY_VOICES = [
  "alloy",
  "ash",
  "coral",
  "echo",
  "fable",
  "onyx",
  "nova",
  "sage",
  "shimmer",
];

const FORMATS = ["mp3", "opus", "aac", "flac", "wav"];
const MIME_BY_FORMAT = {
  mp3: "audio/mpeg",
  opus: "audio/opus",
  aac: "audio/aac",
  flac: "audio/flac",
  wav: "audio/wav",
};

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const equalsIndex = trimmed.indexOf("=");
    if (equalsIndex === -1) continue;

    const key = trimmed
      .slice(0, equalsIndex)
      .trim()
      .replace(/^export\s+/, "");
    let value = trimmed.slice(equalsIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(ROOT, ".env.local"));
loadEnvFile(path.join(ROOT, ".env"));
loadEnvFile(path.join(path.dirname(ROOT), ".env.local"));
loadEnvFile(path.join(path.dirname(ROOT), ".env"));

function json(res, status, payload) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function notFound(res) {
  json(res, 404, { error: "Not found" });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body, "utf8") > REQUEST_BODY_LIMIT_BYTES) {
        reject(new Error("Request body is too large."));
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Request body must be valid JSON."));
      }
    });

    req.on("error", reject);
  });
}

function getVoicesForModel(modelId) {
  return modelId === "gpt-4o-mini-tts" ? ALL_VOICES : LEGACY_VOICES;
}

function validateTtsPayload(payload) {
  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  const model = typeof payload.model === "string" ? payload.model : "gpt-4o-mini-tts";
  const voice = typeof payload.voice === "string" ? payload.voice : "marin";
  const format = typeof payload.format === "string" ? payload.format : "mp3";
  const instructions =
    typeof payload.instructions === "string" ? payload.instructions.trim() : "";
  const speed = Number(payload.speed ?? 1);

  if (!text) throw new Error("Paste some text first.");
  if (text.length > MAX_TEXT_CHARS) {
    throw new Error(`Text must be ${MAX_TEXT_CHARS.toLocaleString()} characters or fewer.`);
  }
  if (!MODELS.some((item) => item.id === model)) throw new Error("Unsupported model.");
  if (!getVoicesForModel(model).includes(voice)) throw new Error("Unsupported voice for model.");
  if (!FORMATS.includes(format)) throw new Error("Unsupported audio format.");
  if (format !== "mp3" && text.length > CHUNK_TEXT_CHARS) {
    throw new Error("Long text is currently supported as MP3 only. Choose MP3 or shorten the text.");
  }
  if (!Number.isFinite(speed) || speed < 0.25 || speed > 4) {
    throw new Error("Speed must be between 0.25 and 4.0.");
  }

  return { text, model, voice, format, instructions, speed };
}

function splitTextIntoChunks(text) {
  const chunks = [];
  let remaining = text.trim();

  while (remaining.length > CHUNK_TEXT_CHARS) {
    const window = remaining.slice(0, CHUNK_TEXT_CHARS + 1);
    let cutAt = -1;

    for (const marker of ["\n\n", "\n", ". ", "? ", "! ", "; ", ": ", ", ", " "]) {
      const index = window.lastIndexOf(marker);
      if (index >= CHUNK_TEXT_CHARS * 0.55) {
        cutAt = index + marker.length;
        break;
      }
    }

    if (cutAt === -1) cutAt = CHUNK_TEXT_CHARS;

    chunks.push(remaining.slice(0, cutAt).trim());
    remaining = remaining.slice(cutAt).trim();
  }

  if (remaining) chunks.push(remaining);
  return chunks;
}

async function requestSpeechChunk(apiKey, input, chunkText) {
  const requestBody = {
    model: input.model,
    voice: input.voice,
    input: chunkText,
    response_format: input.format,
    speed: input.speed,
  };

  if (input.model === "gpt-4o-mini-tts" && input.instructions) {
    requestBody.instructions = input.instructions;
  }

  const upstream = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(requestBody),
  });

  if (!upstream.ok) {
    let message = "OpenAI speech request failed.";
    try {
      const errorBody = await upstream.json();
      message = errorBody?.error?.message || message;
    } catch {
      const text = await upstream.text();
      if (text) message = text.slice(0, 500);
    }

    const error = new Error(message);
    error.status = upstream.status;
    throw error;
  }

  return Buffer.from(await upstream.arrayBuffer());
}

async function createSpeech(res, payload) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    const typoHint = process.env.OPEN_API_KEY
      ? " Found OPEN_API_KEY, but the expected name is OPENAI_API_KEY."
      : "";
    json(res, 500, {
      error:
        `OPENAI_API_KEY is not set.${typoHint} Add it to tts-web/.env.local or the workspace .env.local file.`,
    });
    return;
  }

  const input = validateTtsPayload(payload);
  const textChunks = splitTextIntoChunks(input.text);
  const audioChunks = [];

  for (const chunk of textChunks) {
    try {
      audioChunks.push(await requestSpeechChunk(apiKey, input, chunk));
    } catch (error) {
      json(res, error.status || 502, { error: error.message });
      return;
    }
  }

  const audio = Buffer.concat(audioChunks);
  res.writeHead(200, {
    "content-type": MIME_BY_FORMAT[input.format],
    "content-length": audio.length,
    "cache-control": "no-store",
    "x-audio-format": input.format,
    "x-tts-chunks": textChunks.length,
  });
  res.end(audio);
}

function serveStatic(req, res, url) {
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const decodedPath = decodeURIComponent(pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, decodedPath));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    notFound(res);
    return;
  }

  fs.readFile(filePath, (err, contents) => {
    if (err) {
      notFound(res);
      return;
    }

    const ext = path.extname(filePath);
    const contentType =
      ext === ".html"
        ? "text/html; charset=utf-8"
        : ext === ".css"
          ? "text/css; charset=utf-8"
          : ext === ".js"
            ? "text/javascript; charset=utf-8"
            : "application/octet-stream";

    res.writeHead(200, {
      "content-type": contentType,
      "cache-control": "no-store",
    });
    res.end(contents);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (req.method === "GET" && url.pathname === "/api/config") {
      json(res, 200, {
        models: MODELS,
        voices: ALL_VOICES,
        legacyVoices: LEGACY_VOICES,
        formats: FORMATS,
        defaults: {
          model: "gpt-4o-mini-tts",
          voice: "marin",
          format: "mp3",
          speed: 1,
        },
        limits: {
          maxTextChars: MAX_TEXT_CHARS,
          chunkTextChars: CHUNK_TEXT_CHARS,
        },
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/tts") {
      const payload = await readJsonBody(req);
      await createSpeech(res, payload);
      return;
    }

    if (req.method === "GET") {
      serveStatic(req, res, url);
      return;
    }

    json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    json(res, 400, { error: error.message || "Something went wrong." });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`TTS app running at http://127.0.0.1:${PORT}`);
  console.log("Add OPENAI_API_KEY to tts-web/.env.local or ../.env.local before generating audio.");
});
