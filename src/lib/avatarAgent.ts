/**
 * The ONE place the avatar talks to a language model.
 *
 * `askAgent` takes the conversation and returns the text the avatar says (it is spoken and lip-synced).
 * It calls the site's Netlify function in "avatar" mode (Venu's first-person persona, short spoken
 * answers). If the function is unreachable (for example plain `npm run dev` without Netlify), it
 * falls back to a few offline answers so the avatar never goes silent.
 */
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export const GREETING =
  "Hi, I'm Venu. Welcome to my portfolio. Scroll to look around, or ask me anything about my work.";

const ENDPOINT = "/.netlify/functions/chat";
const TIMEOUT_MS = 20000;

/** Make model output safe to read aloud: strip markdown, bullets, emojis and extra whitespace. */
export function toSpeech(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`#>~]+/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s*(?:[-•*]|\d+[.)])\s+/gm, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function offlineAnswer(last: string) {
  const q = last.toLowerCase();
  if (/project|build|work/.test(q))
    return "I build AI agents. My favourite projects are a LangGraph research agent and a RAG knowledge assistant.";
  if (/skill|stack|tech/.test(q)) return "Mostly Python, LangChain, LangGraph and retrieval pipelines, with React and TypeScript for the front end.";
  if (/contact|hire|email/.test(q)) return "The best way is the contact section at the bottom of my portfolio. I usually reply within a day.";
  return "I can't reach my brain right now, but ask me about my projects, skills or how to contact me.";
}

export async function askAgent(history: ChatTurn[]): Promise<string> {
  const last = history[history.length - 1]?.content ?? "";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history.slice(-12), mode: "avatar" }),
      signal: ctrl.signal,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
    const spoken = toSpeech(String(data.content ?? ""));
    if (!spoken) throw new Error("Empty reply");
    return spoken;
  } catch {
    return offlineAnswer(last);
  } finally {
    clearTimeout(timer);
  }
}
