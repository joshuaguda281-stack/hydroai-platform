// Guided demo narration layer.
// - narrateText: spoken narration via the Web Speech API with a timed
//   fallback when synthesis is unavailable or muted.
// - demoChime: a short, clear two-tone chime marking each demo step.
// - DemoBar: floating presenter controls (start / pause / resume / stop / mute)
//   plus a live caption strip so the walkthrough reads as well as sounds.

export function narrateText(text, { muted = false } = {}) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
  const fallbackMs = Math.min(16000, Math.max(2600, words * 380));
  return new Promise((resolve) => {
    if (muted || typeof window === "undefined" || !("speechSynthesis" in window)) {
      setTimeout(resolve, fallbackMs);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices?.() || [];
      const preferred =
        voices.find((v) => /^en(-|_)US/i.test(v.lang) && /google|natural|neural/i.test(v.name)) ||
        voices.find((v) => /^en(-|_)/i.test(v.lang)) ||
        voices.find((v) => /^en/i.test(v.lang));
      if (preferred) utterance.voice = preferred;
      utterance.rate = 1;
      utterance.pitch = 1;
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
      setTimeout(finish, fallbackMs + 9000);
    } catch {
      setTimeout(resolve, fallbackMs);
    }
  });
}

export function demoChime({ muted = false } = {}) {
  if (muted || typeof window === "undefined") return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    gain.connect(ctx.destination);
    [523.25, 783.99].forEach((freq, index) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + index * 0.12);
      osc.connect(gain);
      osc.start(now + index * 0.12);
      osc.stop(now + 0.5);
    });
    setTimeout(() => ctx.close?.(), 900);
  } catch {
    // Audio is decorative; ignore failures.
  }
}

const barStyle = {
  position: "fixed",
  left: "50%",
  transform: "translateX(-50%)",
  bottom: "18px",
  zIndex: "12000",
  display: "flex",
  alignItems: "center",
  gap: "12px",
  maxWidth: "min(920px, calc(100vw - 32px))",
  background: "rgba(8, 15, 30, 0.94)",
  color: "#e2e8f0",
  border: "1px solid rgba(56, 189, 248, 0.45)",
  borderRadius: "14px",
  padding: "10px 14px",
  boxShadow: "0 18px 48px rgba(2, 6, 23, 0.55)",
  fontFamily: "inherit",
};

const btnStyle = {
  border: "1px solid rgba(148, 163, 184, 0.5)",
  background: "transparent",
  color: "#e2e8f0",
  borderRadius: "9px",
  padding: "6px 12px",
  fontSize: "12px",
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const primaryBtnStyle = {
  ...btnStyle,
  background: "#0ea5e9",
  borderColor: "#0ea5e9",
  color: "#04121f",
  fontWeight: 600,
};

export function DemoBar({
  running,
  paused,
  index,
  total,
  title,
  caption,
  muted,
  onStart,
  onPause,
  onResume,
  onStop,
  onToggleMute,
}) {
  if (!running) {
    return (
      <div
        role="complementary"
        aria-label="Guided product demo"
        style={{
          ...barStyle,
          left: "auto",
          right: "18px",
          transform: "none",
          bottom: "18px",
          padding: "8px 12px",
        }}
      >
        <button type="button" style={primaryBtnStyle} onClick={onStart}>
          ▶ Guided demo
        </button>
      </div>
    );
  }
  return (
    <div role="complementary" aria-label="Guided product demo" style={barStyle}>
      <div style={{ minWidth: "160px" }}>
        <div style={{ fontSize: "11px", letterSpacing: "0.08em", color: "#7dd3fc" }}>
          GUIDED DEMO · STEP {Math.min(index + 1, total)} / {total}
        </div>
        <strong style={{ display: "block", fontSize: "13px", marginTop: "2px" }}>
          {title}
        </strong>
      </div>
      <div
        style={{
          flex: 1,
          fontSize: "12.5px",
          lineHeight: 1.45,
          color: "#cbd5e1",
          maxHeight: "52px",
          overflow: "hidden",
        }}
      >
        {caption}
      </div>
      <div style={{ display: "flex", gap: "6px" }}>
        {paused ? (
          <button type="button" style={primaryBtnStyle} onClick={onResume}>
            Resume
          </button>
        ) : (
          <button type="button" style={btnStyle} onClick={onPause}>
            Pause
          </button>
        )}
        <button type="button" style={btnStyle} onClick={onToggleMute}>
          {muted ? "🔇 Unmute" : "🔊 Mute"}
        </button>
        <button type="button" style={btnStyle} onClick={onStop}>
          Stop
        </button>
      </div>
    </div>
  );
}
