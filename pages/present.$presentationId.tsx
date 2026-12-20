import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Maximize,
  Minimize,
  X,
  Clock3,
  AlertCircle,
  Volume2,
  VolumeX,
  Sparkles,
  PanelRightOpen,
  Video,
  Square,
  MonitorUp,
} from "lucide-react";
import { Button } from "../components/Button";
import { Spinner } from "../components/Spinner";
import {
  usePresentationDetail,
  useMarkPresented,
} from "../helpers/usePresentationQueries";
import { usePresentationTimer } from "../helpers/usePresentationTimer";
import { getCountdownAlertState } from "../helpers/countdownAlerts";
import { playFinalAlarm, playWarningBell, unlockAlertAudio } from "../helpers/alertSounds";
import { enterPresentMode, isNativeApp, leavePresentMode } from "../helpers/nativeApp";
import { getDndStatus, type DndStatus } from "../helpers/doNotDisturb";
import { useTouchMode } from "../helpers/useTouchMode";
import { isScreenRecordingSupported, useScreenRecorder } from "../helpers/useScreenRecorder";
import { AlarmClockWarning } from "../components/AlarmClockWarning";
import { SessionSummary, type SessionSummaryData } from "../components/SessionSummary";
import { SessionNotesDialog } from "../components/SessionNotesDialog";
import { makeRecordingNotes, saveRecording } from "../helpers/recordingsApi";
import styles from "./present.$presentationId.module.css";

function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

// A countdown shows time REMAINING, so it rounds up: with 0.4s left it still
// reads 00:01 and only reaches 00:00 when time has genuinely run out.
function formatCountdownMs(ms: number): string {
  return formatMs(Math.ceil(Math.max(0, ms) / 1000) * 1000);
}


// --- Slide transitions -----------------------------------------------------
type TransitionStyle = "slide" | "fade" | "zoom" | "flip" | "rise";
type TransitionChoice = "mix" | TransitionStyle | "none";

const TRANSITION_CHOICES: TransitionChoice[] = ["mix", "slide", "fade", "zoom", "flip", "rise", "none"];
const TRANSITION_LABELS: Record<TransitionChoice, string> = {
  mix: "Mix",
  slide: "Slide",
  fade: "Fade",
  zoom: "Zoom",
  flip: "Flip",
  rise: "Rise",
  none: "None",
};
const MIX_POOL: TransitionStyle[] = ["slide", "fade", "zoom", "flip", "rise"];
// Keep in step with the 0.6s animations in the stylesheet.
const TRANSITION_MS = 650;
const TRANSITION_STORAGE_KEY = "classpresenter:transition";

function readStoredTransition(): TransitionChoice {
  try {
    const value = window.localStorage.getItem(TRANSITION_STORAGE_KEY);
    if (value && (TRANSITION_CHOICES as string[]).includes(value)) return value as TransitionChoice;
  } catch {
    // Storage can be unavailable (private windows); fall back to the default.
  }
  return "mix";
}

function pickTransition(choice: TransitionChoice, previous: TransitionStyle | null): TransitionStyle | null {
  if (choice === "none") return null;
  if (choice !== "mix") return choice;
  const pool = MIX_POOL.filter((style) => style !== previous);
  return pool[Math.floor(Math.random() * pool.length)];
}

type SlideAnimation = {
  slideId: string | null;
  fromUrl: string | null;
  style: TransitionStyle | null;
  dir: "forward" | "backward";
};

const CONTROLS_HIDE_DELAY_MS = 3000;
// On a phone the bar stays a little longer, since fingers are slower than a mouse.
const TOUCH_CONTROLS_HIDE_DELAY_MS = 5000;
// Touch gestures: a swipe must travel this far, mostly sideways. A tap barely moves.
const SWIPE_MIN_PX = 50;
const TAP_MAX_MOVE_PX = 12;
const TAP_MAX_MS = 450;
// Taps in the outer thirds change slides; the middle toggles the controls.
const EDGE_TAP_RATIO = 0.3;
// Browsers send a fake mouse event after a touch. Ignore those for this long.
const GHOST_MOUSE_MS = 700;
const GESTURE_HINT_KEY = "classpresenter:gesture-hint-seen";
// Ignore tiny cursor jitter so the controls don't flash back in.
const MOUSE_MOVE_THRESHOLD_PX = 12;
// Slide timer turns amber under a minute remaining.
const WARNING_THRESHOLD_MS = 60_000;

export default function PresentPage() {
  const { presentationId } = useParams<{ presentationId: string }>();
  const navigate = useNavigate();

  // Same query key the editor writes to, so edited timers are what loads here.
  const { data, isLoading, isError, error, refetch } = usePresentationDetail(presentationId);

  // Slide images are served through signed links that expire. Keep them fresh
  // while presenting: refresh every 30 minutes, and refresh straight away if
  // an image fails to load (expired link, dropped connection).
  useEffect(() => {
    const timer = setInterval(() => {
      void refetch();
    }, 30 * 60 * 1000);
    return () => clearInterval(timer);
  }, [refetch]);
  const lastImageRefetchRef = useRef(0);
  const handleSlideImageError = useCallback(() => {
    const now = Date.now();
    if (now - lastImageRefetchRef.current < 10_000) return;
    lastImageRefetchRef.current = now;
    void refetch();
  }, [refetch]);
  const markPresented = useMarkPresented();

  const rootRef = useRef<HTMLDivElement | null>(null);
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const startedRef = useRef(false);
  const touch = useTouchMode();
  const [controlsVisible, setControlsVisible] = useState(false);
  const [recordMenuOpen, setRecordMenuOpen] = useState(false);
  const [recMic, setRecMic] = useState(true);
  const [recCamera, setRecCamera] = useState(false);
  const recordingSupported = useMemo(() => isScreenRecordingSupported() && !isNativeApp(), []);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  // Sharing a browser tab or window in place of the slides (for browsing during class).
  const [shareStream, setShareStream] = useState<MediaStream | null>(null);
  const shareVideoRef = useRef<HTMLVideoElement | null>(null);
  const stopShare = useCallback(() => {
    setShareStream((current) => {
      current?.getTracks().forEach((t) => t.stop());
      return null;
    });
  }, []);
  const startShare = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      stream.getVideoTracks()[0]?.addEventListener("ended", () => stopShare());
      setShareStream(stream);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name !== "NotAllowedError" && name !== "AbortError") toast.error("Could not start sharing.");
    }
  }, [stopShare]);
  useEffect(() => {
    if (shareVideoRef.current) shareVideoRef.current.srcObject = shareStream;
  }, [shareStream]);
  useEffect(() => () => {
    shareStream?.getTracks().forEach((t) => t.stop());
  }, [shareStream]);
  const shareSupported = useMemo(
    () =>
      typeof navigator !== "undefined" &&
      !!navigator.mediaDevices &&
      typeof navigator.mediaDevices.getDisplayMedia === "function" &&
      !isNativeApp(),
    [],
  );
  const [notesAudio, setNotesAudio] = useState<Blob | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const recorder = useScreenRecorder((blob, extension, secs, audio) => {
    const title = data?.title ?? "presentation";
    const saveLocally = () => {
      const safeTitle = title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "presentation";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeTitle} recording.${extension}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };

    // Save into the app (inside the user's storage allowance), then start the notes.
    const toastId = toast.loading("Saving your recording to the app. Please keep this page open.");
    saveRecording({
      title,
      presentationId: presentationId ?? null,
      video: blob,
      audio,
      durationSeconds: secs,
    })
      .then((recordingId) => {
        toast.success(`Recording saved (${formatMs(secs * 1000)}).`, {
          id: toastId,
          duration: 20000,
          action: { label: "Open Recordings", onClick: () => window.open("/recordings", "_blank") },
        });
        if (audio) {
          // Notes run on the server, so they finish even if this page is closed.
          void makeRecordingNotes(recordingId).catch(() => {});
        }
      })
      .catch((err) => {
        // Never lose a class: keep a copy on the computer if saving fails.
        saveLocally();
        setNotesAudio(audio);
        toast.error(
          `${err instanceof Error ? err.message : "Could not save the recording."} A copy was downloaded to your computer instead.`,
          { id: toastId, duration: 20000, action: audio ? { label: "Make notes", onClick: () => setNotesOpen(true) } : undefined },
        );
      });
  });
  useEffect(() => {
    if (cameraVideoRef.current) cameraVideoRef.current.srcObject = recorder.cameraStream;
  }, [recorder.cameraStream]);
  const barHoverRef = useRef(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [dnd, setDnd] = useState<DndStatus | null>(null);
  // Whether calls and notifications are being silenced (Android app only).
  useEffect(() => {
    if (!panelOpen || !isNativeApp()) return;
    void getDndStatus().then(setDnd);
  }, [panelOpen]);
  const panelOpenRef = useRef(false);
  panelOpenRef.current = panelOpen;
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const lastTouchAtRef = useRef(0);
  const [showHint, setShowHint] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Which way the last move went, so the slide animates in from that side.
  const [direction, setDirection] = useState<"forward" | "backward">("forward");
  // Throttles trackpad/wheel momentum so one gesture moves one slide.
  const wheelLockRef = useRef(false);

  const slideConfigs = useMemo(
    () =>
      (data?.slides ?? []).map((s) => ({
        index: s.slideIndex,
        timerEnabled: s.timerEnabled,
        durationSeconds: s.durationSeconds,
      })),
    [data],
  );

  const { state, start, stop, pause, resume, goToSlide, reset } = usePresentationTimer(slideConfigs);

  // Presentation-wide countdown. It is derived from the same elapsed clock the
  // count-up timer uses, so pausing, resetting and slide changes affect both
  // identically and the slide timers stay completely independent of it.
  const globalTimerOff = data?.globalTimerMode === "off";
  const globalCountdownMs =
    data?.globalTimerMode === "countdown" && data.globalCountdownSeconds > 0
      ? data.globalCountdownSeconds * 1000
      : null;
  const alarm =
    globalCountdownMs === null ? null : getCountdownAlertState(globalCountdownMs, state.globalElapsedMs);
  const globalRemainingMs = alarm ? alarm.remainingMs : null;
  const globalTimeUp = alarm?.timeUp ?? false;
  const inAlertWindow = alarm?.inWindow ?? false;
  const opensWithBell = alarm?.opensWithBell ?? false;

  // Browsers only allow sound after the presenter has interacted with the page.
  // Unlock audio on the first click or key press so the alerts can be heard.
  useEffect(() => {
    unlockAlertAudio();
    window.addEventListener("pointerdown", unlockAlertAudio, { once: true });
    window.addEventListener("keydown", unlockAlertAudio, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlockAlertAudio);
      window.removeEventListener("keydown", unlockAlertAudio);
    };
  }, []);

  // Ten minutes left: ring the bell and make the alarm clock ring. Each of
  // these happens once per run, and resetting the timers re-arms them.
  const [alarmRinging, setAlarmRinging] = useState(false);
  const warningDoneRef = useRef(false);
  useEffect(() => {
    if (!inAlertWindow) {
      warningDoneRef.current = false;
      return;
    }
    if (warningDoneRef.current) return;
    warningDoneRef.current = true;
    // A countdown that started at or under ten minutes is already inside the
    // window, so there is nothing to announce. The clock simply shows.
    if (!opensWithBell) return;

    void playWarningBell();
    toast("10 minutes remaining");
    setAlarmRinging(true);
    const stopRinging = setTimeout(() => setAlarmRinging(false), 2800);
    return () => {
      clearTimeout(stopRinging);
      setAlarmRinging(false);
    };
  }, [inAlertWindow, opensWithBell]);

  // Zero: a second, different alarm, and the clock rings red for a few seconds.
  const [finalFlash, setFinalFlash] = useState(false);
  const finalDoneRef = useRef(false);
  useEffect(() => {
    if (!globalTimeUp) {
      finalDoneRef.current = false;
      setFinalFlash(false);
      return;
    }
    if (finalDoneRef.current) return;
    finalDoneRef.current = true;

    void playFinalAlarm();
    toast("Presentation time is up");
    setFinalFlash(true);
    const hide = setTimeout(() => setFinalFlash(false), 7000);
    return () => clearTimeout(hide);
  }, [globalTimeUp]);

  const alarmVisible = alarm !== null && ((alarm.inWindow && !alarm.timeUp) || finalFlash);

  // --- Session summary -----------------------------------------------------
  // Which slides were shown, and for how long each. Dwell time is measured on
  // the presentation clock, so paused time is not counted.
  const [summary, setSummary] = useState<SessionSummaryData | null>(null);
  const elapsedRef = useRef(0);
  elapsedRef.current = state.globalElapsedMs;
  const visitedRef = useRef<Set<number>>(new Set([0]));
  const dwellRef = useRef<Map<number, number>>(new Map());
  const enterRef = useRef<{ index: number; at: number }>({ index: 0, at: 0 });

  useEffect(() => {
    const now = elapsedRef.current;
    const prev = enterRef.current;
    if (prev.index !== state.currentSlideIndex) {
      dwellRef.current.set(
        prev.index,
        (dwellRef.current.get(prev.index) ?? 0) + Math.max(0, now - prev.at),
      );
      enterRef.current = { index: state.currentSlideIndex, at: now };
    }
    visitedRef.current.add(state.currentSlideIndex);
  }, [state.currentSlideIndex]);

  // "Reset timers" starts the session over, so the summary starts over too.
  const handleReset = useCallback(() => {
    reset();
    dwellRef.current = new Map();
    visitedRef.current = new Set([enterRef.current.index]);
    enterRef.current = { index: enterRef.current.index, at: 0 };
  }, [reset]);

  const endSession = useCallback(
    (reason: "timeUp" | "manual") => {
      if (summary || !data) return;
      // When the countdown ran out, report exactly the planned length rather
      // than a few frames past it.
      const endAt = reason === "timeUp" && globalCountdownMs !== null ? globalCountdownMs : elapsedRef.current;
      pause();
      stop();
      audioRef.current?.pause();
      deckAudioRef.current?.pause();
      setMusicPlaying(false);

      const dwell = new Map(dwellRef.current);
      const current = enterRef.current;
      dwell.set(current.index, (dwell.get(current.index) ?? 0) + Math.max(0, endAt - current.at));

      setSummary({
        title: data.title,
        reason,
        durationMs: endAt,
        countdownMs: globalCountdownMs,
        slides: data.slides.map((s, i) => ({
          index: i,
          viewed: visitedRef.current.has(i),
          dwellMs: dwell.get(i) ?? 0,
          plannedSeconds: s.timerEnabled ? s.durationSeconds : null,
        })),
      });
    },
    [summary, data, globalCountdownMs, pause, stop],
  );

  // The global countdown reached zero: close the presentation by itself and
  // show the summary. A short beat lets the alarm sound and 00:00 register.
  useEffect(() => {
    if (!globalTimeUp || summary) return;
    const closeTimer = setTimeout(() => endSession("timeUp"), 1200);
    return () => clearTimeout(closeTimer);
  }, [globalTimeUp, summary, endSession]);

  // Start once, when the presentation's data is actually available.
  useEffect(() => {
    if (data && !startedRef.current) {
      startedRef.current = true;
      start();
      if (presentationId) markPresented.mutate({ presentationId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.id]);

  // On a phone: rotate to landscape, hide the status bar and keep the screen on
  // while presenting, and put everything back when leaving.
  useEffect(() => {
    if (!data?.id) return;
    void enterPresentMode(rootRef.current);
    return () => {
      void leavePresentMode();
    };
  }, [data?.id]);

  // One-time tip on how touch navigation works.
  useEffect(() => {
    if (!touch || !data?.id) return;
    try {
      if (window.localStorage.getItem(GESTURE_HINT_KEY)) return;
      window.localStorage.setItem(GESTURE_HINT_KEY, "1");
    } catch {
      // Storage unavailable: just show it this time.
    }
    setShowHint(true);
    const hide = setTimeout(() => setShowHint(false), 5000);
    return () => clearTimeout(hide);
  }, [touch, data?.id]);

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
    hideTimeoutRef.current = setTimeout(
      () => {
        // The side panel stays open until it is closed, and the bar stays while the pointer is on it.
        if (!panelOpenRef.current && !barHoverRef.current) setControlsVisible(false);
      },
      touch ? TOUCH_CONTROLS_HIDE_DELAY_MS : CONTROLS_HIDE_DELAY_MS,
    );
  }, [touch]);

  // While slides are being presented the controls stay out of the way.
  const hideControls = useCallback(() => {
    if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
    if (!panelOpenRef.current) setControlsVisible(false);
  }, []);

  useEffect(() => {
    return () => {
      if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const totalSlides = data?.slides.length ?? 0;

  const goNext = useCallback(() => {
    const next = Math.min(state.currentSlideIndex + 1, totalSlides - 1);
    if (next !== state.currentSlideIndex) {
      setDirection("forward");
      goToSlide(next);
    }
  }, [state.currentSlideIndex, totalSlides, goToSlide]);

  const goPrev = useCallback(() => {
    const prev = Math.max(state.currentSlideIndex - 1, 0);
    if (prev !== state.currentSlideIndex) {
      setDirection("backward");
      goToSlide(prev);
    }
  }, [state.currentSlideIndex, goToSlide]);

  // Mouse wheel / trackpad scrolling moves between slides. Locked briefly
  // after each move so one flick doesn't skip several slides.
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (summary) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(delta) < 8) return;
      if (wheelLockRef.current) return;
      wheelLockRef.current = true;
      setTimeout(() => {
        wheelLockRef.current = false;
      }, 420);
      if (delta > 0) goNext();
      else goPrev();
      hideControls();
    },
    [goNext, goPrev, hideControls, summary],
  );

  // Auto Advance: only when the presentation has it switched on, and only
  // once the current slide's own timer has actually completed.
  // Auto Advance: when a slide's own timer reaches zero, move to the next
  // slide. Only active when the presentation has Auto Advance switched on.
  useEffect(() => {
    if (!data?.autoAdvance) return;
    if (!state.slideCompleted) return;
    const nextIndex = state.currentSlideIndex + 1;
    if (nextIndex >= totalSlides) return;
    setDirection("forward");
    goToSlide(nextIndex);
  }, [data?.autoAdvance, state.slideCompleted, state.currentSlideIndex, totalSlides, goToSlide]);

  // Preload the neighbouring slides so moving between them doesn't flash
  // blank while the image downloads.
  useEffect(() => {
    if (!data) return;
    for (const offset of [1, -1, 2]) {
      const neighbour = data.slides[state.currentSlideIndex + offset];
      if (neighbour?.thumbnailUrl) {
        const img = new Image();
        img.src = neighbour.thumbnailUrl;
      }
    }
  }, [data, state.currentSlideIndex]);


  // --- Slide transitions ---------------------------------------------------
  // When the slide changes, keep the previous image on screen while it animates
  // out and the new one animates in. State is derived during render (guarded by
  // the slide id) so the very first frame of the new slide already animates.
  const [transitionChoice, setTransitionChoice] = useState<TransitionChoice>(readStoredTransition);
  const [slideAnim, setSlideAnim] = useState<SlideAnimation>({
    slideId: null,
    fromUrl: null,
    style: null,
    dir: "forward",
  });
  const [shownSlide, setShownSlide] = useState<{ id: string; url: string | null } | null>(null);
  const liveSlide = data?.slides[state.currentSlideIndex];
  if (liveSlide && shownSlide?.id !== liveSlide.id) {
    setShownSlide({ id: liveSlide.id, url: liveSlide.thumbnailUrl ?? null });
    setSlideAnim({
      slideId: liveSlide.id,
      fromUrl: shownSlide?.url ?? null,
      // The first slide shown (opening the presentation) does not animate.
      style: shownSlide ? pickTransition(transitionChoice, slideAnim.style) : null,
      dir: direction,
    });
  }
  useEffect(() => {
    if (!slideAnim.fromUrl) return;
    const timer = setTimeout(() => setSlideAnim((a) => ({ ...a, fromUrl: null })), TRANSITION_MS);
    return () => clearTimeout(timer);
  }, [slideAnim.slideId, slideAnim.fromUrl]);
  const cycleTransition = useCallback(() => {
    setTransitionChoice((current) => {
      const next = TRANSITION_CHOICES[(TRANSITION_CHOICES.indexOf(current) + 1) % TRANSITION_CHOICES.length];
      try {
        window.localStorage.setItem(TRANSITION_STORAGE_KEY, next);
      } catch {
        // Not persisted; still applies for this session.
      }
      return next;
    });
  }, []);

  // --- Background music ----------------------------------------------------
  // Two sources: one track for the whole presentation, and optionally a
  // track on an individual slide. A slide's own music takes precedence while
  // that slide is on screen; the presentation track pauses and then resumes
  // from where it left off, rather than restarting.
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const deckAudioRef = useRef<HTMLAudioElement | null>(null);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [showVolume, setShowVolume] = useState(false);

  const slideAudioUrl = data?.slides[state.currentSlideIndex]?.audioUrl ?? null;
  const deckAudioUrl = data?.audioUrl ?? null;
  // What the control bar acts on right now.
  const currentAudioUrl = slideAudioUrl ?? deckAudioUrl;

  // Load the deck-wide track once. It is deliberately NOT keyed to the slide
  // index, so changing slides never restarts or reloads it.
  useEffect(() => {
    const deck = deckAudioRef.current;
    if (!deck) return;
    if (!deckAudioUrl) {
      deck.pause();
      deck.removeAttribute("src");
      deck.load();
      return;
    }
    deck.src = deckAudioUrl;
    deck.loop = true;
    deck.volume = volume;
    deck.play().catch(() => {
      // Autoplay blocked until the presenter interacts.
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckAudioUrl]);

  // Slide-specific music, swapped as slides change.
  useEffect(() => {
    const audio = audioRef.current;
    const deck = deckAudioRef.current;
    if (!audio) return;

    if (!slideAudioUrl) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      // Nothing overriding it now, so let the deck track carry on.
      if (deck && deckAudioUrl && !state.isPaused) {
        deck.play().then(() => setMusicPlaying(true)).catch(() => setMusicPlaying(false));
      } else {
        setMusicPlaying(false);
      }
      return;
    }

    // Duck the deck track while this slide has its own music.
    if (deck) deck.pause();

    audio.src = slideAudioUrl;
    audio.loop = true;
    audio.volume = volume;
    audio
      .play()
      .then(() => setMusicPlaying(true))
      .catch(() => setMusicPlaying(false));
    // volume intentionally excluded: changing it shouldn't restart the track.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slideAudioUrl, deckAudioUrl]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
    if (deckAudioRef.current) deckAudioRef.current.volume = volume;
  }, [volume]);

  // Pausing the presentation pauses its music too.
  useEffect(() => {
    if (!state.isPaused) return;
    audioRef.current?.pause();
    deckAudioRef.current?.pause();
    setMusicPlaying(false);
  }, [state.isPaused]);

  // Whichever track is active right now is the one the button controls.
  const activeAudioEl = useCallback(() => {
    return slideAudioUrl ? audioRef.current : deckAudioRef.current;
  }, [slideAudioUrl]);

  const toggleMusic = useCallback(() => {
    const audio = activeAudioEl();
    if (!audio || !currentAudioUrl) return;
    if (audio.paused) {
      audio.play().then(() => setMusicPlaying(true)).catch(() => setMusicPlaying(false));
    } else {
      audio.pause();
      setMusicPlaying(false);
    }
  }, [activeAudioEl, currentAudioUrl]);

  const toggleFullscreen = useCallback(async () => {
    if (!rootRef.current) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await rootRef.current.requestFullscreen();
    } catch {
      toast.error("Full screen isn't available in this browser.");
    }
  }, []);

  // Ending a session shows the summary first; leaving the page is a second step.
  const handleExit = useCallback(() => endSession("manual"), [endSession]);

  const handleLeave = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    navigate("/presentations");
  }, [navigate]);

  const handlePresentAgain = useCallback(() => {
    // A fresh run of the same deck: simplest and safest is a clean page load.
    window.location.reload();
  }, []);

  useEffect(() => {
    const onKeydown = (e: KeyboardEvent) => {
      if (summary) {
        if (e.key === "Escape" || e.key === "Enter") {
          e.preventDefault();
          void handleLeave();
        }
        return;
      }
      if (["ArrowRight", "ArrowDown", " "].includes(e.key)) {
        e.preventDefault();
        goNext();
        hideControls();
      } else if (["ArrowLeft", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        goPrev();
        hideControls();
      } else if (e.key === "Escape") {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
        else handleExit();
      } else if (e.key === "p" || e.key === "P") {
        state.isPaused ? resume() : pause();
      } else if (e.key === "f" || e.key === "F") {
        toggleFullscreen();
      }
    };
    document.addEventListener("keydown", onKeydown);
    return () => document.removeEventListener("keydown", onKeydown);
  }, [goNext, goPrev, handleExit, handleLeave, summary, pause, resume, state.isPaused, toggleFullscreen, hideControls]);

  // The Android back button: close the panel, then end the session, then leave.
  useEffect(() => {
    const onBack = (e: Event) => {
      e.preventDefault();
      if (summary) void handleLeave();
      else if (panelOpen) setPanelOpen(false);
      else handleExit();
    };
    window.addEventListener("cp:back", onBack);
    return () => window.removeEventListener("cp:back", onBack);
  }, [summary, panelOpen, handleLeave, handleExit]);

  // Stop the browser's own pull-to-refresh and edge swipes from fighting ours.
  useEffect(() => {
    const previous = document.body.style.overscrollBehavior;
    document.body.style.overscrollBehavior = "none";
    return () => {
      document.body.style.overscrollBehavior = previous;
    };
  }, []);

  const toggleControls = useCallback(() => {
    if (controlsVisible) {
      if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
      setControlsVisible(false);
    } else {
      wakeControls();
    }
  }, [controlsVisible, wakeControls]);

  // Touch: swipe left for the next slide, right for the previous one. A tap on
  // the right or left side does the same; a tap in the middle shows or hides the controls.
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const ignore = (e.target as HTMLElement).closest("[data-no-gesture]");
    if (e.touches.length !== 1 || ignore) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      lastTouchAtRef.current = Date.now();
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || summary) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (absX >= SWIPE_MIN_PX && absX > absY * 1.4) {
        if (dx < 0) goNext();
        else goPrev();
        setShowHint(false);
        hideControls();
        return;
      }
      if (absX < TAP_MAX_MOVE_PX && absY < TAP_MAX_MOVE_PX && Date.now() - start.t < TAP_MAX_MS) {
        const ratio = t.clientX / Math.max(1, window.innerWidth);
        setShowHint(false);
        if (ratio >= 1 - EDGE_TAP_RATIO) {
          goNext();
          hideControls();
        } else if (ratio <= EDGE_TAP_RATIO) {
          goPrev();
          hideControls();
        } else toggleControls();
      }
    },
    [summary, goNext, goPrev, toggleControls, hideControls],
  );

  // Desktop: the controls appear only when the pointer is in the middle of the screen.
  const inCenterZone = (x: number, y: number) => {
    const rx = x / Math.max(1, window.innerWidth);
    const ry = y / Math.max(1, window.innerHeight);
    return rx >= 0.3 && rx <= 0.7 && ry >= 0.25 && ry <= 0.75;
  };

  const handleRootClick = useCallback(
    (e: React.MouseEvent) => {
      if (Date.now() - lastTouchAtRef.current < GHOST_MOUSE_MS) return;
      if ((e.target as HTMLElement).closest("[data-no-gesture]")) return;
      if (inCenterZone(e.clientX, e.clientY)) wakeControls();
    },
    [wakeControls],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (Date.now() - lastTouchAtRef.current < GHOST_MOUSE_MS) return;
      const last = lastPointerRef.current;
      const moved =
        !last ||
        Math.abs(e.clientX - last.x) > MOUSE_MOVE_THRESHOLD_PX ||
        Math.abs(e.clientY - last.y) > MOUSE_MOVE_THRESHOLD_PX;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      if (moved && inCenterZone(e.clientX, e.clientY)) wakeControls();
    },
    [wakeControls],
  );

  if (isLoading) {
    return (
      <div className={styles.loadingScreen}>
        <Spinner size="lg" />
        <p>Loading presentation…</p>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className={styles.notFound}>
        <AlertCircle className={styles.notFoundIcon} />
        <p>{error instanceof Error ? error.message : "That presentation couldn't be found."}</p>
        <Button variant="primary" onClick={() => navigate("/presentations")}>
          Back to Presentations
        </Button>
      </div>
    );
  }

  const currentSlide = data.slides[state.currentSlideIndex];
  const slideHasTimer = !!currentSlide?.timerEnabled;
  const inWarning =
    slideHasTimer &&
    !state.slideCompleted &&
    state.slideRemainingMs !== null &&
    state.slideRemainingMs <= WARNING_THRESHOLD_MS;

  return (
    <div
      ref={rootRef}
      className={`${styles.root} ${touch ? styles.rootTouch : ""}`}
      onMouseMove={handleMouseMove}
      onClick={handleRootClick}
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {recorder.cameraStream && (
        <video ref={cameraVideoRef} className={styles.cameraBubble} autoPlay muted playsInline />
      )}
      <audio ref={audioRef} preload="auto" />
      <audio ref={deckAudioRef} preload="auto" />

      <div className={styles.slideArea}>
        {shareStream && (
          <video
            ref={shareVideoRef}
            className={styles.shareView}
            autoPlay
            playsInline
            onClick={(e) => e.stopPropagation()}
          />
        )}
        {currentSlide?.thumbnailUrl ? (
          <div className={styles.stage} style={{ "--dir": direction === "forward" ? 1 : -1 } as React.CSSProperties}>
            {slideAnim.fromUrl && slideAnim.style && (
              <img
                key={`leave-${slideAnim.slideId}`}
                src={slideAnim.fromUrl}
                alt=""
                aria-hidden="true"
                onError={handleSlideImageError}
                className={`${styles.slideImage} ${styles.leaving} ${styles[`leave_${slideAnim.style}`]}`}
                style={{ "--dir": slideAnim.dir === "forward" ? 1 : -1 } as React.CSSProperties}
              />
            )}
            <img
              // Keying on the slide id restarts the enter animation each move.
              key={currentSlide.id}
              src={currentSlide.thumbnailUrl}
              alt={`Slide ${state.currentSlideIndex + 1}`}
              onError={handleSlideImageError}
              className={`${styles.slideImage} ${
                // Only while the transition runs. Once it ends the image has no
                // transform or animation left, so the browser draws it pixel-sharp.
                slideAnim.fromUrl && slideAnim.style && slideAnim.slideId === currentSlide.id
                  ? styles[`enter_${slideAnim.style}`]
                  : ""
              }`}
              style={{ "--dir": slideAnim.dir === "forward" ? 1 : -1 } as React.CSSProperties}
            />
          </div>
        ) : (
          <div className={styles.slideCard}>
            <span className={styles.slideNumber}>
              Slide {state.currentSlideIndex + 1} of {totalSlides}
            </span>
            <h1 className={styles.slideTitle}>{data.title}</h1>
          </div>
        )}
      </div>

      <div className={styles.timerCluster}>
        {!globalTimerOff && (
          <div
            className={`${styles.timerBadge} ${styles.timerGlobal} ${
              globalTimeUp
                ? styles.timerComplete
                : globalRemainingMs !== null && globalRemainingMs <= WARNING_THRESHOLD_MS
                  ? styles.timerWarning
                  : ""
            }`}
          >
            <span className={styles.timerLabel}>
              {globalRemainingMs === null ? "Global" : "Time left"}
            </span>
            <span className={styles.timerValue}>
              {globalRemainingMs === null
                ? formatMs(state.globalElapsedMs)
                : formatCountdownMs(globalRemainingMs)}
            </span>
          </div>
        )}
        {alarm && alarmVisible && (
          <AlarmClockWarning
            fraction={alarm.fraction}
            ringing={alarmRinging || finalFlash}
            urgent={alarm.urgent}
            expired={alarm.timeUp}
          />
        )}
        {slideHasTimer && (
          <div
            className={`${styles.timerBadge} ${styles.timerSlide} ${
              state.slideCompleted ? styles.timerComplete : ""
            } ${inWarning ? styles.timerWarning : ""}`}
          >
            <span className={styles.timerLabel}>
              <Clock3 className={styles.timerIcon} />
              Slide
            </span>
            <span className={styles.timerValue}>{formatMs(state.slideRemainingMs ?? 0)}</span>
          </div>
        )}
      </div>

      <div data-no-gesture className={`${styles.controlsLayer} ${controlsVisible ? "" : styles.controlsHidden}`}>
        <div
          className={styles.controlBar}
          onMouseEnter={() => {
            barHoverRef.current = true;
            if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
          }}
          onMouseLeave={() => {
            barHoverRef.current = false;
            wakeControls();
          }}
          onClick={() => wakeControls()}
        >
          <Button
            variant="ghost"
            size={touch ? "icon-md" : "icon-sm"}
            onClick={goPrev}
            aria-label="Previous slide"
            className={styles.controlBtn}
          >
            <ChevronLeft className={styles.controlIcon} />
          </Button>
          <span className={styles.slideCounter}>
            {state.currentSlideIndex + 1} / {totalSlides}
          </span>
          <Button
            variant="ghost"
            size={touch ? "icon-md" : "icon-sm"}
            onClick={goNext}
            aria-label="Next slide"
            className={styles.controlBtn}
          >
            <ChevronRight className={styles.controlIcon} />
          </Button>

          <div className={styles.divider} />

          <Button
            variant="ghost"
            size={touch ? "icon-md" : "icon-sm"}
            onClick={() => (state.isPaused ? resume() : pause())}
            aria-label={state.isPaused ? "Resume" : "Pause"}
            className={styles.controlBtn}
          >
            {state.isPaused ? (
              <Play className={styles.controlIcon} />
            ) : (
              <Pause className={styles.controlIcon} />
            )}
          </Button>
          {!touch && (
            <>
          <Button
            variant="ghost"
            size={touch ? "icon-md" : "icon-sm"}
            onClick={handleReset}
            aria-label="Reset timers"
            className={styles.controlBtn}
          >
            <Clock3 className={styles.controlIcon} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              cycleTransition();
              // Don't leave focus here, or Space/Enter would cycle it again.
              e.currentTarget.blur();
            }}
            aria-label={`Slide transition: ${TRANSITION_LABELS[transitionChoice]}. Click to change.`}
            title="Slide transition (click to change)"
            className={styles.transitionBtn}
          >
            <Sparkles className={styles.controlIcon} />
            <span>{TRANSITION_LABELS[transitionChoice]}</span>
          </Button>
          <div className={styles.divider} />

          {currentAudioUrl && (
            <div
              className={styles.musicGroup}
              onMouseEnter={() => setShowVolume(true)}
              onMouseLeave={() => setShowVolume(false)}
            >
              <Button
                variant="ghost"
                size={touch ? "icon-md" : "icon-sm"}
                onClick={toggleMusic}
                aria-label={musicPlaying ? "Pause music" : "Play music"}
                className={styles.controlBtn}
              >
                {musicPlaying ? (
                  <Volume2 className={styles.controlIcon} />
                ) : (
                  <VolumeX className={styles.controlIcon} />
                )}
              </Button>
              {showVolume && (
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className={styles.volumeSlider}
                  aria-label="Music volume"
                />
              )}
            </div>
          )}

          {!touch && shareSupported && (
            <Button
              variant="ghost"
              size={shareStream ? "sm" : "icon-sm"}
              onClick={() => (shareStream ? stopShare() : void startShare())}
              aria-label={shareStream ? "Stop sharing and return to slides" : "Share a tab or window"}
              title={shareStream ? "Stop sharing and return to slides" : "Share a tab or window"}
              className={`${styles.controlBtn} ${shareStream ? styles.recordingBtn : ""}`}
            >
              <MonitorUp className={styles.controlIcon} />
              {shareStream && <span>Back to slides</span>}
            </Button>
          )}

          {!touch && recordingSupported && (
            <div className={styles.recordGroup}>
              {recorder.state === "recording" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => recorder.stop()}
                  aria-label="Stop recording"
                  className={`${styles.controlBtn} ${styles.recordingBtn}`}
                >
                  <Square className={styles.controlIcon} />
                  <span>{formatMs(recorder.seconds * 1000)}</span>
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={recorder.state === "starting"}
                  onClick={() => setRecordMenuOpen((v) => !v)}
                  aria-label="Record this presentation"
                  title="Record this presentation"
                  className={styles.controlBtn}
                >
                  <Video className={styles.controlIcon} />
                </Button>
              )}
              {recordMenuOpen && recorder.state === "idle" && (
                <div className={styles.recordMenu}>
                  <label>
                    <input type="checkbox" checked={recMic} onChange={(e) => setRecMic(e.target.checked)} /> Microphone
                  </label>
                  <label>
                    <input type="checkbox" checked={recCamera} onChange={(e) => setRecCamera(e.target.checked)} /> Camera bubble
                  </label>
                  <small>Choose &quot;This tab&quot; when your browser asks, so the slides are recorded.</small>
                  <Button
                    size="sm"
                    onClick={() => {
                      setRecordMenuOpen(false);
                      recorder
                        .start({ microphone: recMic, camera: recCamera })
                        .catch((err) => toast.error(err instanceof Error ? err.message : "Could not start recording."));
                    }}
                  >
                    Start recording
                  </Button>
                </div>
              )}
            </div>
          )}
          <Button
            variant="ghost"
            size={touch ? "icon-md" : "icon-sm"}
            onClick={toggleFullscreen}
            aria-label="Toggle full screen"
            className={styles.controlBtn}
          >
            {isFullscreen ? (
              <Minimize className={styles.controlIcon} />
            ) : (
              <Maximize className={styles.controlIcon} />
            )}
          </Button>

            </>
          )}
          {touch && (
            <Button
              variant="ghost"
              size={touch ? "icon-md" : "icon-sm"}
              onClick={() => {
                setPanelOpen(true);
                wakeControls();
              }}
              aria-label="Open menu"
              className={styles.controlBtn}
            >
              <PanelRightOpen className={styles.controlIcon} />
            </Button>
          )}
          <div className={styles.divider} />

          <Button
            variant="ghost"
            size={touch ? "icon-md" : "icon-sm"}
            onClick={handleExit}
            aria-label="Exit presentation"
            className={styles.controlBtnExit}
          >
            <X className={styles.controlIcon} />
          </Button>
        </div>
      </div>

      {showHint && touch && !summary && (
        <div data-no-gesture className={styles.gestureHint}>
          Swipe or tap the sides to change slides. Tap the middle for controls.
        </div>
      )}

      {panelOpen && !summary && (
        <div data-no-gesture className={styles.panelBackdrop} onClick={() => setPanelOpen(false)}>
          <aside className={styles.panel} onClick={(e) => e.stopPropagation()} aria-label="Presentation menu">
            <div className={styles.panelHeader}>
              <span>Menu</span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setPanelOpen(false)}
                aria-label="Close menu"
                className={styles.controlBtn}
              >
                <X className={styles.controlIcon} />
              </Button>
            </div>

            <div className={styles.panelSection}>
              <h4 className={styles.panelTitle}>Timers</h4>
              <div className={styles.panelRow}>
                <button type="button" className={styles.panelBtn} onClick={() => (state.isPaused ? resume() : pause())}>
                  {state.isPaused ? <Play className={styles.panelBtnIcon} /> : <Pause className={styles.panelBtnIcon} />}
                  {state.isPaused ? "Resume" : "Pause"}
                </button>
                <button type="button" className={styles.panelBtn} onClick={handleReset}>
                  <Clock3 className={styles.panelBtnIcon} />
                  Reset timers
                </button>
              </div>
            </div>

            <div className={styles.panelSection}>
              <h4 className={styles.panelTitle}>Go to slide</h4>
              <div className={styles.slideGrid}>
                {data.slides.map((slide, i) => (
                  <button
                    key={slide.id}
                    type="button"
                    className={`${styles.slideDot} ${i === state.currentSlideIndex ? styles.slideDotActive : ""}`}
                    onClick={() => {
                      setDirection(i > state.currentSlideIndex ? "forward" : "backward");
                      goToSlide(i);
                      setPanelOpen(false);
                    }}
                    aria-label={`Go to slide ${i + 1}`}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.panelSection}>
              <h4 className={styles.panelTitle}>Transition</h4>
              <div className={styles.panelRow}>
                {TRANSITION_CHOICES.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    className={`${styles.chip} ${choice === transitionChoice ? styles.chipActive : ""}`}
                    onClick={() => {
                      setTransitionChoice(choice);
                      try {
                        window.localStorage.setItem(TRANSITION_STORAGE_KEY, choice);
                      } catch {
                        // Not saved, still applies for this session.
                      }
                    }}
                  >
                    {TRANSITION_LABELS[choice]}
                  </button>
                ))}
              </div>
            </div>

            {currentAudioUrl && (
              <div className={styles.panelSection}>
                <h4 className={styles.panelTitle}>Music</h4>
                <div className={styles.panelRow}>
                  <button type="button" className={styles.panelBtn} onClick={toggleMusic}>
                    {musicPlaying ? <Volume2 className={styles.panelBtnIcon} /> : <VolumeX className={styles.panelBtnIcon} />}
                    {musicPlaying ? "Pause music" : "Play music"}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className={styles.panelVolume}
                  aria-label="Music volume"
                />
              </div>
            )}

            {dnd && dnd.supported && (
              <div className={styles.panelSection}>
                <h4 className={styles.panelTitle}>Do not disturb</h4>
                <p className={styles.panelNote}>
                  {dnd.active
                    ? "On. Calls and notifications are silenced. Alarms still ring."
                    : dnd.granted
                      ? "Off. You can turn it on in Settings."
                      : "Not allowed yet. Open Settings in the app to allow it."}
                </p>
              </div>
            )}

            <button type="button" className={`${styles.panelBtn} ${styles.panelExit}`} onClick={handleExit}>
              <X className={styles.panelBtnIcon} />
              End presentation
            </button>
          </aside>
        </div>
      )}

      {summary && (
        <SessionSummary data={summary} onBack={() => void handleLeave()} onPresentAgain={handlePresentAgain} />
      )}

      <SessionNotesDialog
        open={notesOpen}
        onOpenChange={setNotesOpen}
        audio={notesAudio}
        title={data?.title ?? "Presentation"}
      />
    </div>
  );
}
