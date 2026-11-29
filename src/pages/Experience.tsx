import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useMotionValueEvent, useScroll } from "framer-motion";
import { ArrowLeft, Send, Volume2, VolumeX } from "lucide-react";
import { askAgent, GREETING, type ChatTurn } from "@/lib/avatarAgent";
import { setMuted, speak, stop, useSpeechState } from "@/lib/avatarSpeech";
import { scrollState } from "@/lib/scrollState";
import SceneBoundary from "@/components/three/SceneBoundary";
import { fx, onceThisSession, useFx } from "@/lib/avatarFx";

const ExperienceScene = lazy(() => import("@/components/three/ExperienceScene"));

export default function Experience() {
  const { scrollYProgress } = useScroll();
  useMotionValueEvent(scrollYProgress, "change", (v) => (scrollState.p = v)); // drives the slow camera push-in
  const speech = useSpeechState();
  const { introDone } = useFx();
  const interacted = useRef(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const history = useRef<ChatTurn[]>([]);
  const lowPower = typeof navigator !== "undefined" && (navigator.hardwareConcurrency ?? 8) <= 4;

  useEffect(() => {
    scrollState.p = 0;
    return () => stop();
  }, []);

  // Lock scrolling while the entry animation plays
  useEffect(() => {
    if (introDone) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.scrollTo(0, 0);
    return () => {
      document.body.style.overflow = prev;
    };
  }, [introDone]);

  // Browsers block audio until a user gesture, so greet once the intro is done AND the visitor has interacted.
  const greeted = useRef(false);
  const tryGreet = () => {
    if (greeted.current || !interacted.current || !fx.introDone) return;
    greeted.current = true;
    if (onceThisSession("venu_greeted")) speak(GREETING); // greet once per session, not on every visit
  };
  useEffect(() => {
    const go = () => {
      interacted.current = true;
      tryGreet();
    };
    window.addEventListener("pointerdown", go);
    window.addEventListener("keydown", go);
    return () => {
      window.removeEventListener("pointerdown", go);
      window.removeEventListener("keydown", go);
    };
     
  }, []);
  useEffect(() => {
    if (introDone) tryGreet();
     
  }, [introDone]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    history.current.push({ role: "user", content: text });
    try {
      const reply = await askAgent(history.current);
      history.current.push({ role: "assistant", content: reply });
      speak(reply);
    } catch (err) {
      speak("Sorry, I could not reach my brain just now.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative bg-[#05060a] text-white" style={{ height: "400vh" }}>
      <div className="fixed inset-0">
        <SceneBoundary>
        <Suspense fallback={<div className="absolute inset-0 grid place-items-center text-white/50 text-sm">Loading Venu…</div>}>
          <ExperienceScene lowPower={lowPower} />
        </Suspense>
        </SceneBoundary>
      </div>

      <div className="pointer-events-none fixed inset-0 z-10" style={{ background: "radial-gradient(ellipse at center, transparent 40%, rgba(3,4,8,0.9) 100%)" }} />
      {/* film grain */}
      <div
        className="pointer-events-none fixed inset-0 z-10 opacity-[0.07] mix-blend-overlay"
        style={{ backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")" }}
      />

      <Link to="/" className="fixed top-5 left-5 z-20 inline-flex items-center gap-2 text-sm text-white/60 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Portfolio
      </Link>
      <button
        onClick={() => setMuted(!speech.muted)}
        aria-label={speech.muted ? "Unmute voice" : "Mute voice"}
        className="fixed top-5 right-5 z-20 h-9 w-9 grid place-items-center rounded-full border border-white/15 text-white/70 hover:text-white"
      >
        {speech.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>

      {/* caption + chat dock */}
      <div className="fixed bottom-0 inset-x-0 z-20 px-4 pb-6 flex flex-col items-center gap-3 pointer-events-none">
        {speech.caption && (
          <motion.p
            key={speech.caption}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: speech.speaking ? 1 : 0.55, y: 0 }}
            className="max-w-xl max-h-[30vh] overflow-hidden rounded-2xl bg-black/40 px-4 py-2 text-center text-sm md:text-base text-white/90 backdrop-blur-sm"
          >
            {speech.caption}
          </motion.p>
        )}
        <form onSubmit={send} className="pointer-events-auto w-full max-w-xl flex gap-2 rounded-full border border-white/15 bg-white/5 backdrop-blur px-4 py-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={busy ? "Venu is thinking…" : "Ask Venu about his work…"}
            className="flex-1 bg-transparent outline-none text-sm placeholder:text-white/40"
          />
          <button type="submit" disabled={busy} aria-label="Send" className="text-white/70 hover:text-white disabled:opacity-40">
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
