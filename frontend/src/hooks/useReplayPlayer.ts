import { useEffect, useState } from "react";

export type PlaybackSpeed = 1 | 2 | 4 | 8;

interface UseReplayPlayerOptions {
  totalSteps: number;
  cursorIndex: number;
  setCursorIndex: (idx: number | ((prev: number) => number)) => void;
  disabled?: boolean;
}

export function useReplayPlayer({
  totalSteps,
  cursorIndex,
  setCursorIndex,
  disabled = false,
}: UseReplayPlayerOptions) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(2);

  // Stop playback when reaching the final timestamp.
  useEffect(() => {
    if (playing && totalSteps > 0 && cursorIndex >= totalSteps - 1) {
      setPlaying(false);
    }
  }, [playing, cursorIndex, totalSteps]);

  useEffect(() => {
    if (!playing || disabled || totalSteps <= 1) return;
    const intervalMs = Math.max(180, Math.round(900 / speed));
    const timer = window.setInterval(() => {
      setCursorIndex((prev) => {
        if (prev >= totalSteps - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playing, speed, totalSteps, disabled, setCursorIndex]);

  // Keyboard shortcuts: Space (play/pause), ArrowLeft/ArrowRight (step)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((prev) => {
          if (!prev && cursorIndex >= totalSteps - 1) {
            setCursorIndex(0);
          }
          return !prev;
        });
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        setPlaying(false);
        setCursorIndex((prev) => Math.max(0, prev - 1));
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        setPlaying(false);
        setCursorIndex((prev) => Math.min(Math.max(0, totalSteps - 1), prev + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cursorIndex, totalSteps, setCursorIndex]);

  const togglePlay = () => {
    if (!playing && cursorIndex >= totalSteps - 1) {
      setCursorIndex(0);
    }
    setPlaying((p) => !p);
  };

  return { playing, setPlaying, speed, setSpeed, togglePlay };
}
