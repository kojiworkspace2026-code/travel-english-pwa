let cachedEnglishVoice = null;
let activeUtterance = null;
let speechSeq = 0;
let retryTimer = null;

export function isSpeechSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

function pickEnglishVoice() {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return cachedEnglishVoice;

  const normLang = (v) => (v.lang || '').toLowerCase().replace('_', '-');
  const isEnUS = (v) => normLang(v) === 'en-us';
  const isEn = (v) => normLang(v).startsWith('en');

  // Prefer offline local voices so custom playback rates (e.g. slow mode) and offline PWA mode work reliably
  const preferred =
    voices.find(
      (v) =>
        v.localService &&
        isEnUS(v) &&
        /samantha|ava|alex|aaron|nicky|allison|tom/i.test(v.name)
    ) ||
    voices.find((v) => v.localService && isEnUS(v)) ||
    voices.find((v) => v.localService && isEn(v)) ||
    voices.find((v) => isEnUS(v)) ||
    voices.find((v) => isEn(v));

  cachedEnglishVoice = preferred || null;
  return cachedEnglishVoice;
}

if (isSpeechSupported() && typeof window.speechSynthesis.addEventListener === 'function') {
  window.speechSynthesis.addEventListener('voiceschanged', () => {
    cachedEnglishVoice = null;
    pickEnglishVoice();
  });
}

export function stopSpeaking() {
  speechSeq += 1;
  clearTimeout(retryTimer);
  retryTimer = null;
  activeUtterance = null;
  if (!isSpeechSupported()) return;
  try {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) {
      synth.cancel();
    }
  } catch {
    // Ignore cancellation errors on restricted browsers
  }
}

export function speakEnglish(text, { rate = 1.0, onStart, onEnd, onError } = {}) {
  if (!isSpeechSupported() || !text) {
    onError?.();
    return false;
  }

  const synth = window.speechSynthesis;
  const seq = ++speechSeq;
  clearTimeout(retryTimer);
  retryTimer = null;

  if (synth.speaking || synth.pending) {
    try {
      synth.cancel();
    } catch {
      // Ignore cancel errors
    }
  }
  if (synth.paused) {
    try {
      synth.resume();
    } catch {
      // Ignore resume errors
    }
  }

  const clampedRate = Math.min(1.5, Math.max(0.5, Number(rate) || 1.0));
  let started = false;

  const runSpeak = (allowRetry) => {
    if (seq !== speechSeq) return false;
    try {
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = clampedRate;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      const voice = pickEnglishVoice();
      if (voice) {
        utterance.voice = voice;
      }

      activeUtterance = utterance;

      utterance.onstart = () => {
        if (seq !== speechSeq) return;
        started = true;
        clearTimeout(retryTimer);
        onStart?.();
      };

      utterance.onend = () => {
        if (seq !== speechSeq) return;
        clearTimeout(retryTimer);
        activeUtterance = null;
        onEnd?.();
      };

      utterance.onerror = (event) => {
        if (seq !== speechSeq) return;
        clearTimeout(retryTimer);
        activeUtterance = null;
        const code = event?.error;
        if (code === 'canceled' || code === 'interrupted') {
          onEnd?.();
          return;
        }
        onError?.(code);
      };

      synth.speak(utterance);

      // Guard against Chromium/macOS cancel()->speak() race dropping the new utterance
      if (allowRetry) {
        retryTimer = setTimeout(() => {
          if (seq !== speechSeq || started) return;
          if (!synth.speaking && !synth.pending) {
            runSpeak(false);
          }
        }, 220);
      }
      return true;
    } catch {
      if (seq === speechSeq) {
        activeUtterance = null;
        onError?.();
      }
      return false;
    }
  };

  return runSpeak(true);
}
