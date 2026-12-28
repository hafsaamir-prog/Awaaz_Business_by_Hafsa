'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export const MAX_SECONDS = 30;

// One-button recorder. Caps duration (client side) and size is capped again by the API.
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState(null);
  const rec = useRef(null);
  const chunks = useRef([]);
  const timer = useRef(null);
  const tick = useRef(null);
  const resolver = useRef(null);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    clearInterval(tick.current);
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  }, []);

  // start() resolves with the recorded Blob after stop() is called (or the time limit is reached)
  const start = useCallback(async () => {
    setError(null);
    setSeconds(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(tick.current);
        setRecording(false);
        const blob = new Blob(chunks.current, { type: r.mimeType || 'audio/webm' });
        if (!blob.size || blob.size < 100) {
          setError('empty');
          resolver.current?.(null);
          return;
        }
        resolver.current?.(blob);
      };
      rec.current = r;
      r.start(250);
      setRecording(true);
      const started = Date.now();
      tick.current = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
      timer.current = setTimeout(stop, MAX_SECONDS * 1000);
      return new Promise((resolve) => { resolver.current = resolve; });
    } catch (e) {
      clearInterval(tick.current);
      setError(e.name || 'mic');
      setRecording(false);
      return null;
    }
  }, [stop]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    clearInterval(tick.current);
    if (rec.current?.state === 'recording') rec.current.stop();
  }, []);
  return { recording, seconds, error, start, stop };
}
