const state = {
  config: null,
  audioUrl: null,
};

const elements = {
  text: document.querySelector("#text-input"),
  chars: document.querySelector("#char-count"),
  model: document.querySelector("#model-select"),
  voice: document.querySelector("#voice-select"),
  format: document.querySelector("#format-select"),
  speed: document.querySelector("#speed-input"),
  speedValue: document.querySelector("#speed-value"),
  instructions: document.querySelector("#instructions-input"),
  hint: document.querySelector("#model-hint"),
  button: document.querySelector("#generate-button"),
  status: document.querySelector("#status-pill"),
  audio: document.querySelector("#audio-player"),
  download: document.querySelector("#download-link"),
};

function titleCase(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function setStatus(text, variant = "neutral") {
  elements.status.textContent = text;
  elements.status.dataset.variant = variant;
}

function getSelectedModelConfig() {
  return state.config.models.find((item) => item.id === elements.model.value);
}

function voicesForModel(modelId) {
  return modelId === "gpt-4o-mini-tts" ? state.config.voices : state.config.legacyVoices;
}

function populateSelect(select, items, currentValue) {
  select.replaceChildren(
    ...items.map((item) => {
      const option = document.createElement("option");
      const value = typeof item === "string" ? item : item.id;
      option.value = value;
      option.textContent = typeof item === "string" ? titleCase(item) : item.label;
      if (value === currentValue) option.selected = true;
      return option;
    }),
  );
}

function refreshVoiceOptions() {
  const voices = voicesForModel(elements.model.value);
  const preferredVoice = voices.includes(elements.voice.value)
    ? elements.voice.value
    : voices.includes("marin")
      ? "marin"
      : voices[0];

  populateSelect(elements.voice, voices, preferredVoice);
}

function refreshModelDependentUi() {
  const model = getSelectedModelConfig();
  elements.hint.textContent = model.description;
  elements.instructions.disabled = !model.supportsInstructions;
  elements.instructions.placeholder = model.supportsInstructions
    ? "Example: Speak warmly, with calm pacing and clear articulation."
    : "Style instructions are only available with GPT-4o mini TTS.";
  refreshVoiceOptions();
}

function refreshCounters() {
  const maxTextChars = state.config?.limits?.maxTextChars;
  elements.chars.textContent = maxTextChars
    ? `${elements.text.value.length} / ${maxTextChars.toLocaleString()}`
    : `${elements.text.value.length}`;
  elements.speedValue.textContent = `${Number(elements.speed.value).toFixed(2)}x`;
}

function refreshFormatOptions() {
  if (!state.config) return;

  const isLongText = elements.text.value.trim().length > state.config.limits.chunkTextChars;
  if (isLongText && elements.format.value !== "mp3") {
    elements.format.value = "mp3";
  }

  for (const option of elements.format.options) {
    option.disabled = isLongText && option.value !== "mp3";
  }
}

async function loadConfig() {
  const response = await fetch("/api/config");
  if (!response.ok) throw new Error("Could not load app config.");

  state.config = await response.json();
  elements.text.maxLength = state.config.limits.maxTextChars;
  populateSelect(elements.model, state.config.models, state.config.defaults.model);
  populateSelect(elements.format, state.config.formats, state.config.defaults.format);
  elements.speed.value = state.config.defaults.speed;
  refreshModelDependentUi();
  refreshFormatOptions();
  refreshCounters();
}

function revokeAudioUrl() {
  if (state.audioUrl) {
    URL.revokeObjectURL(state.audioUrl);
    state.audioUrl = null;
  }
}

async function generateSpeech() {
  const text = elements.text.value.trim();
  if (!text) {
    setStatus("Add text", "error");
    elements.text.focus();
    return;
  }

  elements.button.disabled = true;
  const chunkCount = Math.ceil(text.length / state.config.limits.chunkTextChars);
  setStatus(chunkCount > 1 ? `Generating ${chunkCount} chunks` : "Generating", "busy");
  elements.download.hidden = true;

  try {
    const response = await fetch("/api/tts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text,
        model: elements.model.value,
        voice: elements.voice.value,
        format: elements.format.value,
        speed: Number(elements.speed.value),
        instructions: elements.instructions.value,
      }),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || "Speech generation failed.");
    }

    const audioBlob = await response.blob();
    revokeAudioUrl();
    state.audioUrl = URL.createObjectURL(audioBlob);

    elements.audio.src = state.audioUrl;
    elements.download.href = state.audioUrl;
    elements.download.download = `speech.${elements.format.value}`;
    elements.download.hidden = false;

    try {
      await elements.audio.play();
      setStatus("Playing", "success");
    } catch {
      setStatus("Ready", "success");
    }
  } catch (error) {
    setStatus("Error", "error");
    alert(error.message);
  } finally {
    elements.button.disabled = false;
  }
}

elements.text.addEventListener("input", () => {
  refreshFormatOptions();
  refreshCounters();
});
elements.speed.addEventListener("input", refreshCounters);
elements.model.addEventListener("change", refreshModelDependentUi);
elements.button.addEventListener("click", generateSpeech);
elements.audio.addEventListener("ended", () => setStatus("Ready", "neutral"));

loadConfig().catch((error) => {
  setStatus("Config error", "error");
  alert(error.message);
});
