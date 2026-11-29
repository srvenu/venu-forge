/**
 * The ONE place to connect an LLM to the avatar.
 *
 * `askAgent` takes the visitor's message and returns the text the avatar says.
 * Right now it is an offline stub so the page works without any backend.
 * To go live, point it at your endpoint (the repo already has an ATHINA/Groq
 * function at /.netlify/functions/chat that accepts { messages } and returns
 * { content }) — see the commented block below.
 */
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export const GREETING =
  "Hi, I'm Venu. Welcome to my portfolio. Scroll to look around, or ask me anything about my work.";

export async function askAgent(history: ChatTurn[]): Promise<string> {
  // --- Live LLM (uncomment when ready) --------------------------------------
  // const res = await fetch("/.netlify/functions/chat", {
  //   method: "POST",
  //   headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ messages: history }),
  // });
  // const data = await res.json();
  // if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  // return data.content as string;
  // ---------------------------------------------------------------------------

  const last = history[history.length - 1]?.content.toLowerCase() ?? "";
  await new Promise((r) => setTimeout(r, 450));
  if (/project|build|work/.test(last))
    return "I build AI agents. My favourite projects are a LangGraph research agent and a RAG knowledge assistant. Scroll down to the projects section for details.";
  if (/skill|stack|tech/.test(last))
    return "Mostly Python, LangChain, LangGraph and retrieval pipelines, with React and TypeScript for the front end.";
  if (/contact|hire|email/.test(last))
    return "The best way is the contact section at the bottom of the page. I usually reply within a day.";
  return "That is a good question. Once my language model is connected I will answer properly. For now, try asking about my projects, skills or contact details.";
}
