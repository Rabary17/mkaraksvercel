"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { songParams, track } from "@/lib/client/analytics";
import { analyseVoice, noteName, pitchClassName, rankShifts, songModel, type ShiftChoice, type VoiceResult } from "@/lib/voice/analysis";
import { detectPitch, hzToMidi, type PitchFrame } from "@/lib/voice/pitch";
import type { ChordSegment } from "@/lib/types";
import { usePlayer } from "./PlayerProvider";

/**
 * « Régler sur ma voix » (version d'essai) : la personne chante un bout de la chanson sans musique,
 * on reconnaît dans quelle tonalité elle la chante et on décale le karaoké pour qu'il la suive.
 * Le son du micro est analysé sur l'appareil ; rien n'est enregistré ni envoyé.
 */
const FRAME = 0.045; // une mesure toutes les 45 ms
const MAX_SECONDS = 12;
const ENOUGH_VOICE = 4; // secondes de voix nette avant de proposer « J'ai fini »

type Step = "intro" | "listening" | "result" | "error";

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function VoiceTuner({
  open,
  onClose,
  chords,
  keyName,
}: {
  open: boolean;
  onClose: () => void;
  /** Par défaut : les accords et la tonalité du karaoké en cours. */
  chords?: ChordSegment[];
  keyName?: string | null;
}) {
  const p = usePlayer();
  const [step, setStep] = useState<Step>("intro");
  const [error, setError] = useState("");
  const [live, setLive] = useState<{ note: string | null; level: number; voiced: number; left: number }>({ note: null, level: 0, voiced: 0, left: MAX_SECONDS });
  const [voice, setVoice] = useState<VoiceResult | null>(null);
  const [choices, setChoices] = useState<ShiftChoice[]>([]);
  const [pick, setPick] = useState(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");

  const stream = useRef<MediaStream | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const timer = useRef<number | null>(null);
  const frames = useRef<(PitchFrame | null)[]>([]);
  const wasPlaying = useRef(false);

  const songChords = chords ?? p.chords;
  const songKeyName = keyName === undefined ? p.keyName : keyName;
  const model = useMemo(() => songModel(songChords, songKeyName), [songChords, songKeyName]);

  const stopMic = useCallback(() => {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void ctx.current?.close().catch(() => {});
    ctx.current = null;
  }, []);

  const finish = useCallback(() => {
    stopMic();
    const v = analyseVoice(frames.current, FRAME);
    setVoice(v);
    const ranked = v.ok && model ? rankShifts(v, model).slice(0, 3) : [];
    setChoices(ranked);
    setPick(0);
    setStep("result");
    if (p.current) track("voice_tune_result", { ...songParams(p.current), ok: v.ok, reason: v.reason, shift: ranked[0]?.shift, voiced: Math.round(v.voiced) });
  }, [stopMic, model, p]);

  const listen = useCallback(
    async (id = deviceId) => {
      stopMic();
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Ce navigateur ne donne pas accès au micro.");
        return setStep("error");
      }
      // La musique fausserait l'écoute : on met le karaoké en pause le temps de chanter.
      if (p.status === "playing") {
        wasPlaying.current = true;
        p.toggle();
      }
      try {
        // Pas de réduction de bruit ni d'annulation d'écho : elles déforment une voix chantée.
        const s = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(id ? { deviceId: { exact: id } } : {}) },
        });
        stream.current = s;
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const c = new AC();
        ctx.current = c;
        await c.resume();
        const analyser = c.createAnalyser();
        analyser.fftSize = 4096;
        c.createMediaStreamSource(s).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        frames.current = [];
        const started = performance.now();
        setStep("listening");
        void navigator.mediaDevices.enumerateDevices().then((all) => setDevices(all.filter((d) => d.kind === "audioinput" && d.deviceId)));
        timer.current = window.setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          const f = detectPitch(buf, c.sampleRate);
          frames.current.push(f);
          const elapsed = (performance.now() - started) / 1000;
          const clear = f && f.clarity >= 0.85;
          const voiced = frames.current.filter((x) => x && x.clarity >= 0.85).length * FRAME;
          setLive({ note: clear ? noteName(hzToMidi(f.freq)) : null, level: Math.min(1, (f?.level ?? 0) * 6), voiced, left: Math.max(0, MAX_SECONDS - elapsed) });
          if (elapsed >= MAX_SECONDS) finish();
        }, FRAME * 1000);
        if (p.current) track("voice_tune_start", songParams(p.current));
      } catch (e) {
        const name = e instanceof DOMException ? e.name : "";
        setError(
          name === "NotAllowedError"
            ? "L’accès au micro a été refusé. Autorise le micro pour mkaraks.com dans les réglages du navigateur, puis réessaie."
            : name === "NotFoundError"
              ? "Aucun micro trouvé sur cet appareil."
              : "Impossible d’ouvrir le micro. Vérifie qu’une autre application ne l’utilise pas.",
        );
        setStep("error");
      }
    },
    [deviceId, stopMic, finish, p],
  );

  // Fermeture : on coupe toujours le micro.
  useEffect(() => {
    if (!open) {
      stopMic();
      setStep("intro");
    }
    return stopMic;
  }, [open, stopMic]);

  const close = () => {
    stopMic();
    if (wasPlaying.current && p.status === "paused") p.toggle();
    wasPlaying.current = false;
    onClose();
  };

  const apply = (shift: number) => {
    p.setPitch(shift);
    if (p.current) track("voice_tune_apply", { ...songParams(p.current), shift, choice: pick + 1 });
    if (p.status === "paused") p.toggle();
    wasPlaying.current = false;
    onClose();
  };

  const choice = choices[pick];
  const songKey = model ? `${pitchClassName(model.minor ? model.scale + 9 : model.scale)} ${model.minor ? "mineur" : "majeur"}` : null;
  const newKey = model && choice ? `${pitchClassName((model.minor ? model.scale + 9 : model.scale) + choice.shift)} ${model.minor ? "mineur" : "majeur"}` : null;
  const failText = {
    silence: "Je n’ai presque rien entendu. Rapproche-toi du micro et chante un peu plus fort.",
    court: "C’était un peu court. Chante au moins cinq secondes d’affilée.",
    flou: "Je n’ai pas reconnu assez de notes différentes. Chante un vrai passage de la chanson, le refrain par exemple.",
  };

  return (
    <Sheet open={open} onClose={close} title="Régler sur ma voix" dark>
      <p className="-mt-3 mb-4 inline-block rounded-full bg-yellow px-2.5 py-0.5 text-xs font-extrabold">VERSION D’ESSAI</p>

      {step === "intro" && (
        <div className="space-y-4">
          <ol className="space-y-2 text-[15px]">
            <li><strong>1.</strong> La musique se met en pause.</li>
            <li><strong>2.</strong> Chante le refrain <strong>à ta façon</strong>, sans musique, pendant une dizaine de secondes.</li>
            <li><strong>3.</strong> Le karaoké se cale sur ta voix.</li>
          </ol>
          {!model && (
            <p className="rounded-2xl bg-sand px-4 py-3 text-sm">
              Ce karaoké n’a pas de fichier d’accords : je pourrai te montrer ta tessiture, mais pas régler la tonalité automatiquement.
            </p>
          )}
          <p className="text-sm text-muted">Ta voix est analysée sur ton appareil. Rien n’est enregistré ni envoyé.</p>
          <button onClick={() => listen()} className="btn-primary w-full">
            <Icon name="mic" filled size={22} /> Commencer
          </button>
        </div>
      )}

      {step === "listening" && (
        <div className="space-y-4 text-center">
          <p className="text-muted">Chante maintenant…</p>
          <p className="font-display text-6xl font-extrabold text-pink tabular-nums" aria-live="off">{live.note ?? "—"}</p>
          <div className="mx-auto h-3 w-full max-w-xs overflow-hidden rounded-full bg-sand" aria-hidden>
            <div className="h-full rounded-full bg-pink transition-[width] duration-100" style={{ width: `${Math.round(live.level * 100)}%` }} />
          </div>
          <p className="text-sm text-muted" role="status">
            {live.voiced < ENOUGH_VOICE ? `Encore ${Math.ceil(ENOUGH_VOICE - live.voiced)} s de chant` : "C’est bon, tu peux continuer ou arrêter"} · {Math.ceil(live.left)} s
          </p>
          {devices.length > 1 && (
            <select
              className="field h-11 text-sm"
              value={deviceId}
              aria-label="Micro utilisé"
              onChange={(e) => {
                setDeviceId(e.target.value);
                void listen(e.target.value);
              }}
            >
              <option value="">Micro par défaut</option>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>{d.label || `Micro ${i + 1}`}</option>
              ))}
            </select>
          )}
          <button onClick={finish} disabled={live.voiced < 1} className="btn-ink w-full disabled:opacity-50">J’ai fini</button>
        </div>
      )}

      {step === "result" && voice && (
        <div className="space-y-4">
          {!voice.ok ? (
            <p className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink-deep">{failText[voice.reason ?? "flou"]}</p>
          ) : (
            <>
              <p>
                Tu as chanté de <strong>{noteName(voice.low)}</strong> à <strong>{noteName(voice.high)}</strong>.
              </p>
              {choice && songKey ? (
                <div className="card space-y-1 p-4 text-center">
                  <p className="text-sm text-muted">{pick === 0 ? "Réglage proposé" : `Autre proposition (${pick + 1}/${choices.length})`}</p>
                  <p className="font-display text-5xl font-extrabold text-pink tabular-nums">{signed(choice.shift)}</p>
                  <p className="text-muted">{Math.abs(choice.shift) > 1 ? "demi-tons" : "demi-ton"}</p>
                  <p className="font-bold">
                    {choice.shift === 0 ? `Tu chantes déjà dans la tonalité du karaoké (${songKey}).` : `${songKey} → ${newKey}`}
                  </p>
                </div>
              ) : (
                <p className="rounded-2xl bg-sand px-4 py-3 text-sm">Sans accords pour ce karaoké, règle la tonalité à la main avec + et −.</p>
              )}
            </>
          )}
          {voice.ok && choice && (
            <button onClick={() => apply(choice.shift)} className="btn-primary w-full">
              <Icon name="play_arrow" filled size={22} /> Appliquer et chanter
            </button>
          )}
          <div className="flex gap-2">
            {voice.ok && choices.length > 1 && (
              <button onClick={() => setPick((pick + 1) % choices.length)} className="btn-outline inline-flex h-12 flex-1 items-center justify-center px-3 text-sm">
                Autre proposition
              </button>
            )}
            <button onClick={() => listen()} className="btn-outline inline-flex h-12 flex-1 items-center justify-center px-3 text-sm">Recommencer</button>
          </div>
          {voice.ok && choice && (
            <p className="text-sm text-muted">
              Si le karaoké sonne trop haut ou trop bas une fois lancé, reviens ici et essaie « Autre proposition » : deux tonalités voisines se ressemblent parfois.
            </p>
          )}
        </div>
      )}

      {step === "error" && (
        <div className="space-y-4">
          <p className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink-deep">{error}</p>
          <button onClick={() => listen()} className="btn-ink w-full">Réessayer</button>
        </div>
      )}
    </Sheet>
  );
}
