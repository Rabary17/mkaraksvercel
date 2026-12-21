"use client";
import { songParams, track } from "@/lib/client/analytics";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { PitchShifter as PitchShifterT } from "soundtouchjs";
import type { ChordSegment, LyricLine } from "@/lib/types";
import { decodeAudio, decryptJson, decryptMedia } from "@/lib/client/decrypt";
import { getEncryptedFile, LoginRequiredError, resolveManifest } from "@/lib/client/offline";
import { setResume } from "@/lib/client/prefs";
import { LISTEN_SECONDS, flushPending, reportPlay } from "@/lib/client/plays";

export interface QueueItem {
  songId: number;
  title: string;
  artist: string;
  artistSlug?: string;
  url?: string;
}

type Status = "idle" | "loading" | "playing" | "paused" | "error" | "login";

interface PlayerState {
  current: QueueItem | null;
  queue: QueueItem[];
  index: number;
  status: Status;
  error: string | null;
  time: number;
  duration: number;
  pitch: number;
  keyName: string | null;
  lyrics: LyricLine[];
  chords: ChordSegment[];
  expanded: boolean;
  setExpanded: (v: boolean) => void;
  play: (item: QueueItem, opts?: { queue?: QueueItem[]; startAt?: number }) => Promise<void>;
  toggle: () => void;
  stop: () => void;
  next: () => void;
  prev: () => void;
  seek: (ratio: number) => void;
  setPitch: (semitones: number) => void;
  /**
   * Position AUDIBLE en secondes, lissée à la milliseconde : à lire dans une
   * boucle requestAnimationFrame. `time` (état React) n'est rafraîchi que ~8 fois
   * par seconde pour l'interface ; le surlignage des paroles ne doit jamais en dépendre.
   */
  getTime: () => number;
}

/** Taille du tampon de SoundTouch : ~0,37 s à 44,1 kHz. */
const BUFFER = 16384;

const PlayerCtx = createContext<PlayerState | null>(null);

export function usePlayer() {
  const ctx = useContext(PlayerCtx);
  if (!ctx) throw new Error("usePlayer hors de <PlayerProvider>");
  return ctx;
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const audioCtx = useRef<AudioContext | null>(null);
  const gain = useRef<GainNode | null>(null);
  const shifter = useRef<PitchShifterT | null>(null);
  const loadToken = useRef(0);
  const pitchRef = useRef(0);

  /* ---------------- Horloge lissée ----------------
   * SoundTouch ne publie sa position qu'une fois par tampon (~3 fois/s), et cette
   * position est celle du son CALCULÉ, pas du son ENTENDU : le tampon produit
   * part après celui en cours de lecture (double tampon du ScriptProcessor),
   * puis traverse la latence de la sortie audio (Bluetooth : 150 ms et plus).
   * On ancre donc chaque annonce sur l'horloge du navigateur et on interpole :
   *   entendu = position − 2 tampons − latence de sortie + temps écoulé
   */
  const anchor = useRef<{ pos: number; at: number } | null>(null);
  const frozen = useRef(0); // position affichée quand on n'avance pas (pause, chargement)
  const lastOut = useRef(0);
  const running = useRef(false);
  const bufferSec = useRef(BUFFER / 44100);

  const audibleNow = useCallback((): number => {
    const a = anchor.current;
    if (!running.current || !a) return frozen.current;
    const ctx = audioCtx.current;
    const latency = (ctx?.outputLatency || 0) + (ctx?.baseLatency || 0);
    const elapsed = Math.min((performance.now() - a.at) / 1000, bufferSec.current * 1.5); // pas d'emballement si les annonces s'arrêtent
    return Math.max(0, a.pos - 2 * bufferSec.current - latency + elapsed);
  }, []);

  /**
   * Horloge asservie : l'estimation ci-dessus saute de quelques dizaines de ms à
   * chaque annonce (les rappels audio n'arrivent jamais à intervalle régulier).
   * Affichée telle quelle, l'animation se fige puis rattrape : c'est ce qui donne
   * un mouvement « sec ». Ici le temps affiché avance à vitesse réelle, image par
   * image, et sa vitesse est corrigée en douceur (±15 % au plus) pour rester
   * calée sur l'estimation. Seul un vrai saut (> 0,6 s) recale d'un coup.
   */
  const smooth = useRef<{ t: number; at: number } | null>(null);

  const getTime = useCallback((): number => {
    if (!running.current) return frozen.current;
    const now = performance.now();
    const target = audibleNow();
    const prev = smooth.current;
    if (!prev) {
      smooth.current = { t: target, at: now };
      return target;
    }
    const dt = Math.min((now - prev.at) / 1000, 0.25);
    const err = target - (prev.t + dt);
    let t: number;
    if (Math.abs(err) > 0.6) t = target;
    else if (err < -0.12) t = prev.t; // en avance (reprise, saut) : on attend le son, sans reculer
    else t = prev.t + dt * (1 + Math.max(-0.15, Math.min(0.15, err * 1.5)));
    smooth.current = { t, at: now };
    lastOut.current = t;
    return t;
  }, [audibleNow]);

  /**
   * Recale l'horloge sur une position connue (saut, reprise). Le son repart
   * environ un tampon plus tard : l'horloge attend sur `pos` jusque-là, puis
   * repart en douceur.
   */
  const resetClock = useCallback((pos: number) => {
    frozen.current = pos;
    lastOut.current = pos;
    const now = performance.now();
    smooth.current = { t: pos, at: now };
    const latency = (audioCtx.current?.outputLatency || 0) + (audioCtx.current?.baseLatency || 0);
    anchor.current = { pos: pos + bufferSec.current + latency, at: now };
  }, []);

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [index, setIndex] = useState(-1);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [pitch, setPitchState] = useState(0);
  const [keyName, setKeyName] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [chords, setChords] = useState<ChordSegment[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [ended, setEnded] = useState(0);

  const current = index >= 0 ? queue[index] ?? null : null;

  const stopCurrent = useCallback(() => {
    const s = shifter.current;
    if (s) {
      s.off();
      s.disconnect();
    }
    shifter.current = null;
    running.current = false;
  }, []);

  useEffect(() => stopCurrent, [stopCurrent]);

  // Temps pour l'interface (barre de progression, minutage) : 5 rafraîchissements/s.
  useEffect(() => {
    if (status !== "playing") return;
    const id = window.setInterval(() => setTime(getTime()), 200);
    return () => window.clearInterval(id);
  }, [status, getTime]);

  // Mémorise la position pour la carte « Reprendre » (toutes les ~5 s).
  const lastSaved = useRef(0);
  useEffect(() => {
    if (!current || !duration || Math.abs(time - lastSaved.current) < 5) return;
    lastSaved.current = time;
    setResume({ item: current, time, duration });
  }, [current, time, duration]);

  // Compteur d'écoutes : le titre est compté une fois après LISTEN_SECONDS secondes de lecture réelle
  // (la pause ne compte pas) ; relancer le titre ensuite ouvre une nouvelle écoute.
  const heard = useRef({ token: 0, sec: 0, sent: false });
  useEffect(() => {
    if (status !== "playing" || !current) return;
    const songId = current.songId;
    const id = window.setInterval(() => {
      const h = heard.current;
      if (h.sent || h.token !== loadToken.current) return;
      h.sec += 1;
      if (h.sec >= LISTEN_SECONDS) {
        h.sent = true;
        void reportPlay(songId);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [status, current]);
  useEffect(() => {
    void flushPending();
    window.addEventListener("online", flushPending);
    return () => window.removeEventListener("online", flushPending);
  }, []);

  const load = useCallback(
    async (item: QueueItem, startAt = 0) => {
      const token = ++loadToken.current;
      heard.current = { token, sec: 0, sent: false };
      stopCurrent();
      setStatus("loading");
      setError(null);
      setTime(0);
      setDuration(0);
      setLyrics([]);
      setChords([]);
      lastSaved.current = 0;
      anchor.current = null;
      smooth.current = null;
      frozen.current = 0;
      lastOut.current = 0;

      try {
        audioCtx.current ??= new AudioContext();
        if (audioCtx.current.state === "suspended") await audioCtx.current.resume();
        if (!gain.current) {
          gain.current = audioCtx.current.createGain();
          gain.current.connect(audioCtx.current.destination);
        }

        const manifest = await resolveManifest(item.songId);
        const { audio, lyrics: lf, chord } = manifest.files;
        if (!audio) throw new Error("Pas d'audio pour ce titre.");

        const [audioBuf, lyr, chd] = await Promise.all([
          getEncryptedFile(audio.src).then((b) => decryptMedia(b, audio.key)),
          lf ? getEncryptedFile(lf.src).then((b) => decryptJson<LyricLine[]>(b, lf.key)) : [],
          chord ? getEncryptedFile(chord.src).then((b) => decryptJson<ChordSegment[]>(b, chord.key)) : [],
        ]);
        if (token !== loadToken.current) return;

        const decoded = await decodeAudio(audioCtx.current, audioBuf);
        if (token !== loadToken.current) return;

        const { PitchShifter } = await import("soundtouchjs");
        const s = new PitchShifter(audioCtx.current, decoded, 16384, () => {
          if (shifter.current !== s) return;
          running.current = false;
          frozen.current = s.duration;
          setStatus("paused");
          setEnded(token); // l'effet plus bas enchaîne sur le titre suivant
        });
        s.pitchSemitones = pitchRef.current;
        bufferSec.current = BUFFER / audioCtx.current.sampleRate;
        s.on("play", (d) => {
          if (shifter.current !== s) return;
          anchor.current = { pos: d.timePlayed, at: performance.now() };
        });
        shifter.current = s;
        setLyrics(lyr);
        setChords(chd);
        setKeyName(manifest.keyName);
        setDuration(s.duration);
        const from = startAt > 0 && startAt < s.duration - 2 ? startAt : 0;
        if (from) s.percentagePlayed = from / s.duration;
        resetClock(from);
        running.current = true;
        s.connect(gain.current);
        setStatus("playing");
      } catch (e) {
        if (token !== loadToken.current) return;
        if (e instanceof LoginRequiredError) setStatus("login");
        else {
          setStatus("error");
          setError(navigator.onLine ? "Lecture impossible." : "Hors ligne : ce titre n'est pas téléchargé.");
          console.error(e);
        }
      }
    },
    [stopCurrent, resetClock],
  );

  // Enchaînement automatique à la fin d'un titre.
  useEffect(() => {
    if (!ended || ended !== loadToken.current) return;
    if (index < queue.length - 1) {
      setIndex(index + 1);
      void load(queue[index + 1]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);

  const play = useCallback(
    async (item: QueueItem, opts?: { queue?: QueueItem[]; startAt?: number }) => {
      const q = opts?.queue?.length ? opts.queue : [item];
      const i = Math.max(0, q.findIndex((x) => x.songId === item.songId));
      setQueue(q);
      setIndex(i);
      track("song_play", { ...songParams(q[i]), queue_size: q.length, page: location.pathname });
      await load(q[i], opts?.startAt);
    },
    [load],
  );

  const toggle = useCallback(() => {
    const s = shifter.current;
    if (!s || !gain.current) return;
    if (status === "playing") {
      // Les tampons déjà calculés mais pas encore entendus sont perdus à la
      // déconnexion : on recule la source jusqu'au son réellement entendu, sinon
      // la reprise sauterait ~0,7 s de chanson.
      const heard = getTime();
      s.disconnect();
      running.current = false;
      frozen.current = heard;
      s.percentagePlayed = Math.min(1, heard / s.duration);
      setTime(heard);
      setStatus("paused");
    } else {
      void audioCtx.current?.resume();
      resetClock(frozen.current);
      running.current = true;
      s.connect(gain.current);
      setStatus("playing");
    }
  }, [status, getTime, resetClock]);

  const stop = useCallback(() => {
    const s = shifter.current;
    if (!s) return;
    s.disconnect();
    s.percentagePlayed = 0;
    running.current = false;
    resetClock(0);
    setTime(0);
    setStatus("paused");
  }, [resetClock]);

  const go = useCallback(
    (delta: number) => {
      const i = index + delta;
      if (i < 0 || i >= queue.length) return;
      setIndex(i);
      void load(queue[i]);
    },
    [index, queue, load],
  );

  const seek = useCallback((ratio: number) => {
    const s = shifter.current;
    if (!s) return;
    const r = Math.min(1, Math.max(0, ratio));
    s.percentagePlayed = r;
    const wasRunning = running.current;
    resetClock(s.duration * r);
    running.current = wasRunning;
    setTime(s.duration * r);
  }, [resetClock]);

  const setPitch = useCallback((semitones: number) => {
    const v = Math.max(-6, Math.min(6, semitones));
    pitchRef.current = v;
    setPitchState(v);
    if (shifter.current) shifter.current.pitchSemitones = v;
  }, []);

  return (
    <PlayerCtx.Provider
      value={{
        current,
        queue,
        index,
        status,
        error,
        time,
        duration,
        pitch,
        keyName,
        lyrics,
        chords,
        expanded,
        setExpanded,
        play,
        toggle,
        stop,
        next: () => go(1),
        prev: () => go(-1),
        seek,
        setPitch,
        getTime,
      }}
    >
      {children}
    </PlayerCtx.Provider>
  );
}
