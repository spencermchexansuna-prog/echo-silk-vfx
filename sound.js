"use strict";

const Sound = (() => {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const preferenceKey = "echo-silk.sound";
  const volume = 0.24;
  const lastPlayed = new Map();
  let context;
  let output;
  let enabled = Boolean(Audio);

  try {
    enabled &&= localStorage.getItem(preferenceKey) !== "off";
  } catch {
    // Keep the in-memory preference when storage is unavailable.
  }

  const cues = {
    stroke: [
      { hz: 659.25, to: 698.46, duration: 0.20, level: 0.19, type: "sine" },
      { hz: 987.77, delay: 0.018, duration: 0.11, level: 0.04, type: "sine" },
    ],
    pulse: [
      { hz: 392, to: 329.63, duration: 0.32, level: 0.23, type: "sine" },
      { hz: 783.99, delay: 0.036, duration: 0.25, level: 0.10, type: "sine" },
    ],
    vortex: [
      { hz: 261.63, to: 146.83, duration: 0.30, level: 0.22, type: "sine" },
      { hz: 392, to: 196, delay: 0.035, duration: 0.24, level: 0.055, type: "triangle" },
    ],
    bridge: [
      { hz: 440, duration: 0.34, level: 0.17, type: "sine" },
      { hz: 659.25, delay: 0.06, duration: 0.42, level: 0.16, type: "sine" },
      { hz: 880, delay: 0.095, duration: 0.36, level: 0.042, type: "triangle" },
    ],
    release: [
      { hz: 659.25, to: 440, duration: 0.39, level: 0.14, type: "sine" },
      { hz: 440, to: 329.63, delay: 0.05, duration: 0.47, level: 0.12, type: "sine" },
    ],
  };

  async function unlock() {
    if (!enabled) return;
    try {
      if (!context) {
        const nextContext = new Audio();
        const master = nextContext.createGain();
        master.gain.value = volume;
        master.connect(nextContext.destination);
        context = nextContext;
        output = master;
      }
      if (context.state !== "running") await context.resume();
    } catch {
      // Visual interactions remain independent of audio availability.
    }
  }

  function setEnabled(value) {
    enabled = Boolean(Audio && value);
    if (output) output.gain.setTargetAtTime(enabled ? volume : 0, context.currentTime, 0.018);
    try {
      localStorage.setItem(preferenceKey, enabled ? "on" : "off");
    } catch {
      // The preference still applies in the current page.
    }
  }

  function play(cue) {
    if (!enabled || context?.state !== "running") return;
    const now = context.currentTime;
    if (now - (lastPlayed.get(cue) ?? -Infinity) < 0.12) return;
    lastPlayed.set(cue, now);

    for (const tone of cues[cue]) {
      const start = now + (tone.delay ?? 0);
      const end = start + tone.duration;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = tone.type;
      oscillator.frequency.setValueAtTime(tone.hz, start);
      if (tone.to) oscillator.frequency.exponentialRampToValueAtTime(tone.to, end);
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(tone.level, start + 0.022);
      envelope.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(envelope);
      envelope.connect(output);
      oscillator.onended = () => {
        oscillator.disconnect();
        envelope.disconnect();
      };
      oscillator.start(start);
      oscillator.stop(end + 0.03);
    }
  }

  return {
    supported: Boolean(Audio),
    get enabled() { return enabled; },
    unlock,
    setEnabled,
    play,
  };
})();
