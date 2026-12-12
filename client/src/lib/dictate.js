import { Capacitor } from "@capacitor/core";
import { SpeechRecognition } from "@capacitor-community/speech-recognition";

// Speaking instead of typing: turns what the rider says into text, in the
// phone's own language. The app uses the phone's speech service; the website
// the browser's (Chrome, Safari), where there is one.
const WebRecognition = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
const native = Capacitor.isNativePlatform();

export const canDictate = native || !!WebRecognition;

// Starts listening. `onText(text)` gets everything heard so far, again as it
// grows; `onEnd(error)` is called once, when listening stops (error is a
// message for the rider, or null). Returns a function that stops listening.
export function dictate(onText, onEnd) {
  let ended = false;
  const end = (error = null) => {
    if (ended) return;
    ended = true;
    onEnd(error);
  };
  return native ? dictateNative(onText, end) : dictateWeb(onText, end);
}

const NO_MIC = "Allow the microphone for this app in your phone's settings to speak your note.";

function dictateNative(onText, end) {
  let stopped = false;
  const handles = [];
  const finish = (error) => {
    handles.forEach((h) => h.remove());
    end(error);
  };
  (async () => {
    try {
      if (!(await SpeechRecognition.available()).available) {
        return finish("This phone has no speech service. Please type your note.");
      }
      let { speechRecognition } = await SpeechRecognition.checkPermissions();
      if (speechRecognition !== "granted") ({ speechRecognition } = await SpeechRecognition.requestPermissions());
      if (speechRecognition !== "granted") return finish(NO_MIC);
      if (stopped) return finish(null);
      if (Capacitor.getPlatform() === "ios") {
        // iPhone: words appear as they're heard, until the rider taps Stop.
        handles.push(
          await SpeechRecognition.addListener("partialResults", ({ matches }) => matches?.[0] && onText(matches[0])),
          await SpeechRecognition.addListener("listeningState", ({ status }) => status === "stopped" && finish(null))
        );
        await SpeechRecognition.start({ partialResults: true, popup: false, maxResults: 1 });
        return;
      }
      // Android: stops by itself when the rider stops talking, with the text.
      const result = await SpeechRecognition.start({ partialResults: false, popup: false, maxResults: 1 });
      if (result?.matches?.[0]) onText(result.matches[0]);
      finish(null);
    } catch (err) {
      const text = String(err?.message || err);
      // Silence or nothing understood just ends listening.
      finish(/no match|didn't understand|no speech|client side|timeout/i.test(text) ? null : "Couldn't hear that. Try again, or type your note.");
    }
  })();
  return () => {
    stopped = true;
    SpeechRecognition.stop().catch(() => {});
  };
}

function dictateWeb(onText, end) {
  const rec = new WebRecognition();
  rec.lang = navigator.language || "en-IN";
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = (e) => onText([...e.results].map((r) => r[0].transcript).join(""));
  rec.onerror = (e) =>
    end(e.error === "not-allowed" || e.error === "service-not-allowed" ? NO_MIC.replace("this app", "this site")
      : e.error === "no-speech" || e.error === "aborted" ? null
      : "Couldn't hear that. Try again, or type your note.");
  rec.onend = () => end(null);
  try {
    rec.start();
  } catch {
    end("Couldn't start the microphone. Please type your note.");
  }
  return () => rec.stop();
}
