import { useEffect, useRef, useState } from "react";
import { canDictate, dictate } from "../lib/dictate.js";

// Most urgent first, so a rider in real trouble finds theirs at a glance.
export const SOS_PROBLEMS = [
  { icon: "🚑", label: "Medical emergency" },
  { icon: "🤕", label: "Crash / injured" },
  { icon: "🛞", label: "Flat tyre / puncture" },
  { icon: "🚧", label: "Road closed / under repair" },
  { icon: "🧭", label: "Lost / need directions" },
  { icon: "💧", label: "Need water or food" },
  { icon: "😮‍💨", label: "Too exhausted to continue" },
  { icon: "❓", label: "Other problem" },
];

const NOTE_MAX = 120;

// Raise an SOS: pick what's wrong, optionally add a note, send. Once sent,
// shows what was sent and an "I'm safe now" button.
export default function SosCard({ activeMessage, busy, error, onSend, onSafe }) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState(null);
  const [note, setNote] = useState("");
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState("");
  const stopListeningRef = useRef(null);

  useEffect(() => () => stopListeningRef.current?.(), []);

  // Speak the note instead of typing it: what's heard is added after what's there.
  function toggleMic() {
    if (listening) {
      stopListeningRef.current?.();
      return;
    }
    const before = note.trim();
    setMicError("");
    setListening(true);
    stopListeningRef.current = dictate(
      (heard) => setNote(`${before}${before ? " " : ""}${heard}`.slice(0, NOTE_MAX)),
      (error) => {
        setListening(false);
        stopListeningRef.current = null;
        if (error) setMicError(error);
      }
    );
  }

  function reset() {
    stopListeningRef.current?.();
    setOpen(false);
    setProblem(null);
    setNote("");
  }

  async function send() {
    const text = `${problem.icon} ${problem.label}${note.trim() ? ` — ${note.trim()}` : ""}`;
    if (await onSend(text)) reset();
  }

  return (
    <div className="card border-2 border-red-200 p-5">
      <p className="font-display text-base font-extrabold text-ink">Need help?</p>
      <p className="mb-3 text-sm text-muted">
        Raises an alarm on every rider's and admin's screen with your problem and location.
      </p>

      {activeMessage !== undefined ? (
        <div className="space-y-2">
          <div className="rounded-2xl bg-red-100 p-3 text-sm font-bold text-red-700">
            🆘 Help request sent — the group has been alerted.
            {activeMessage && <p className="mt-1 font-display text-base text-red-800">{activeMessage}</p>}
          </div>
          <button
            onClick={onSafe}
            disabled={busy}
            className="w-full rounded-2xl bg-emerald-600 px-5 py-3 font-display text-lg font-bold text-white disabled:opacity-60"
          >
            ✅ I'm safe now
          </button>
        </div>
      ) : !open ? (
        <button
          onClick={() => setOpen(true)}
          className="w-full rounded-2xl bg-red-600 px-5 py-3 font-display text-lg font-bold text-white shadow-softSm"
        >
          🆘 I need help
        </button>
      ) : (
        <div>
          <p className="mb-2 font-display text-sm font-bold text-ink">What's the problem?</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Problem">
            {SOS_PROBLEMS.map((p) => (
              <button
                key={p.label}
                role="radio"
                aria-checked={problem === p}
                onClick={() => setProblem(p)}
                className={`flex items-center gap-2 rounded-2xl border-2 px-3 py-2.5 text-left text-sm font-bold transition ${
                  problem === p ? "border-red-600 bg-red-50 text-red-700" : "border-transparent bg-surface text-ink"
                }`}
              >
                <span className="text-lg">{p.icon}</span>
                <span className="leading-tight">{p.label}</span>
              </button>
            ))}
          </div>

          <div className="mt-3 flex items-stretch gap-2">
            <textarea
              className="input flex-1 text-sm"
              rows={2}
              maxLength={NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                canDictate
                  ? "Type or tap 🎙️ and speak a note (optional), e.g. near the petrol pump after the bridge"
                  : "Add a note (optional), e.g. near the petrol pump after the bridge"
              }
            />
            {canDictate && (
              <button
                type="button"
                onClick={toggleMic}
                aria-pressed={listening}
                aria-label={listening ? "Stop listening" : "Speak your note"}
                className={`flex w-16 flex-shrink-0 flex-col items-center justify-center rounded-2xl text-xs font-bold transition active:scale-95 ${
                  listening ? "animate-pulse bg-red-600 text-white" : "bg-red-50 text-red-700"
                }`}
              >
                <span className="text-2xl">{listening ? "⏹" : "🎙️"}</span>
                {listening ? "Stop" : "Speak"}
              </button>
            )}
          </div>
          {listening && <p className="mt-1 text-xs font-bold text-red-600">🎙️ Listening… speak now.</p>}
          {micError && <p className="mt-1 text-xs font-bold text-amber-700">{micError}</p>}

          <div className="mt-3 flex gap-2">
            <button onClick={reset} disabled={busy} className="btn-ghost flex-1 py-3">
              Cancel
            </button>
            <button
              onClick={send}
              disabled={!problem || busy}
              className="flex-[2] rounded-2xl bg-red-600 px-5 py-3 font-display text-lg font-bold text-white shadow-softSm disabled:opacity-50"
            >
              {busy ? "Sending…" : "🆘 Send alert"}
            </button>
          </div>
        </div>
      )}

      {error && <p className="mt-2 text-sm font-bold text-red-600">{error}</p>}
    </div>
  );
}
