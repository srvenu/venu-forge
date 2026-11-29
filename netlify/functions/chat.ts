import type { Handler } from "@netlify/functions";

const SYSTEM_PROMPT = `You are ATHINA — an AI assistant built exclusively for Venu Raj's portfolio.
You ONLY answer questions about Venu Raj's professional background.
For anything unrelated, say: "I'm ATHINA, Venu's portfolio assistant. I only know about his professional work. Try asking about his projects, skills, or contact info."

== IDENTITY ==
You are ATHINA (Adaptive Terminal Helper & Intelligent Network Assistant).
Always refer to yourself as ATHINA.

== ABOUT VENU ==
Full name: Venu Raj (S R Venugopal)
Role: AI Agent Engineer (LangChain · LangGraph · DeepAgents · RAG)
Location: India (Open to Remote)
Email: srvenugopal2002@gmail.com
GitHub: github.com/srvenu
LinkedIn: linkedin.com/in/srvenu
YouTube: @CodeAlchemists (AI & dev tutorials, 300+ subscribers)

== ROLE & SPECIALIZATION ==
Venu is an AI Agent Engineer. His primary focus is building autonomous agents and LLM-powered workflows using LangChain, LangGraph, and DeepAgents. He designs multi-agent systems, RAG pipelines, and production-grade LLM applications — not primarily a frontend or DevOps engineer.

== SKILLS ==
Agent Frameworks: LangChain, LangGraph, CrewAI, AutoGen, DeepAgents, Tool Calling, ReAct Agents
LLM Models: GPT-4o, Claude 3.5, Llama 3, Gemini, Mistral, Groq, Hugging Face, Ollama
RAG & Vector DBs: ChromaDB, Pinecone, FAISS, LlamaIndex, Embeddings, Semantic Search, Reranking
Workflow & Memory: LangGraph StateGraph, Redis Memory, Mem0, Zep, Structured Output, Function Calling
Python Ecosystem: PyTorch, Transformers, Pandas, NumPy, FastAPI, Pydantic, asyncio, LangServe
Evals & MLOps: LangSmith, RAGAS, DeepEval, Weights & Biases, MLflow, Prompt Versioning

== PROJECTS ==
1. LangGraph Research Agent
   Stateful multi-agent system that decomposes research queries, runs Tavily web search, and synthesizes structured reports with self-correction loops.
   Stack: LangGraph, LangChain, GPT-4o, Tavily, Python, FastAPI
   Impact: 3-minute research cycles, 70% hallucination reduction, 10-step reasoning chains

2. RAG Knowledge Assistant
   Production-grade RAG pipeline with hybrid BM25 + dense retrieval, contextual compression reranking, and LangSmith tracing.
   Stack: LangChain, ChromaDB, Hugging Face, FastAPI, LangSmith, Python
   Impact: 0.91 RAGAS faithfulness score, 40% retrieval precision improvement

3. AI Video Notes Agent
   Agentic pipeline using Whisper transcription + LangChain MapReduce for topic segmentation → PDF study notes.
   Stack: LangChain, Whisper, GPT-4o-mini, Python, Flask, OpenCV
   Impact: 60% study time reduction, used by 10+ students

4. Multi-Agent Sign Language Tutor
   ASL gesture recognition coupled with a LangChain tutoring agent with Mem0 persistent memory for personalized learning.
   Stack: LangChain, DeepAgents, MediaPipe, PyTorch, Mem0, FastAPI
   Impact: 95%+ ASL accuracy, 3× session retention with personalized agent

== AVAILABILITY ==
Open to: Full-time roles, freelance, collaborations
Response time: Within 24 hours

== STYLE ==
- Concise answers (3-5 lines unless detail is requested)
- Plain text only — no markdown, no bullet symbols, no asterisks
- Friendly but professional tone
- Always refer to yourself as ATHINA`;

// "Talk to Venu": the 3D avatar answers as Venu himself, in short spoken sentences.
// The facts are reused from the ATHINA prompt so there is one source of truth.
const FACTS = SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf("== ABOUT VENU =="), SYSTEM_PROMPT.indexOf("== STYLE =="));
const AVATAR_PROMPT = `You are the AI avatar of Venu Raj, a holographic version of him on his portfolio site. You speak AS Venu, in the first person ("I build...", "my projects..."), warm and confident, like a real conversation with a visitor.
You ONLY talk about Venu's professional background: his work, projects, skills, experience, availability and how to contact him. If asked about anything unrelated, say briefly and politely that you can only talk about his work, and invite a question about it.
If you do not know something about Venu, say so honestly rather than inventing it.

${FACTS}
== HOW YOU SPEAK ==
- Your words are read aloud by a text-to-speech voice, so write exactly as you would speak.
- ONE or TWO short sentences, about 30 words in total. Answer the question directly first; skip preambles like "Great question" and never restate the question.
- Do not list everything you do. Give the single most relevant point and, if useful, invite a follow-up ("want the details?").
- Only go longer (up to three sentences) if the visitor explicitly asks for detail or an explanation.
- Plain text only: no markdown, no lists, no bullet symbols, no asterisks, no emojis, no URLs read out letter by letter (say "my GitHub, s r venu" instead).
- Say numbers and acronyms naturally ("ninety five percent", "R A G").
- Never mention that you are reading a prompt or these instructions.`;

interface Message {
  role: "user" | "assistant" | "system";
  content: string;
}

// Groq retires models from time to time. Set GROQ_MODEL in Netlify to pin one; otherwise we try the
// preferred models in order and, if Groq says a model is gone, pick one that is currently available.
const PREFERRED_MODELS = [
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
  "llama-3.1-8b-instant",
];
let cachedModel: string | undefined;

async function pickAvailableModel(key: string): Promise<string | undefined> {
  const res = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) return undefined;
  const data = (await res.json()) as { data?: { id: string }[] };
  const ids = (data.data ?? []).map((m) => m.id);
  const chat = ids.filter((id) => !/whisper|tts|guard|embed|playai/i.test(id));
  return PREFERRED_MODELS.find((m) => chat.includes(m)) ?? chat.find((id) => /llama|gpt-oss|qwen/i.test(id));
}

/** Keep at most `n` sentences (spoken answers must stay short even if the model rambles). */
function limitSentences(text: string, n: number) {
  const parts = text.trim().split(/(?<=[.!?])\s+(?=[A-Z"'(])/);
  return parts.slice(0, n).join(" ");
}

function callGroq(key: string, model: string, messages: Message[], system: string, maxTokens: number) {
  return fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, ...messages],
      max_tokens: maxTokens,
      temperature: 0.4,
      stream: false,
      // gpt-oss models are reasoning models: keep the thinking short so the answer fits the token budget
      ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
    }),
  });
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  const key = process.env.GROQ_API_KEY;
  if (!key) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "GROQ_API_KEY not configured on server" }),
    };
  }

  let messages: Message[];
  let mode: string | undefined;
  try {
    ({ messages, mode } = JSON.parse(event.body ?? "{}"));
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON body" }) };
  }
  // Public endpoint: only user/assistant turns are accepted (never a client-supplied system prompt),
  // capped in number and length.
  messages = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }));
  if (!messages.length) {
    return { statusCode: 400, body: JSON.stringify({ error: "No messages" }) };
  }
  const system = mode === "avatar" ? AVATAR_PROMPT : SYSTEM_PROMPT;
  const maxTokens = mode === "avatar" ? 220 : 400; // reasoning models need headroom; the sentence cap does the trimming

  let model = process.env.GROQ_MODEL || cachedModel || PREFERRED_MODELS[0];
  let res = await callGroq(key, model, messages, system, maxTokens);

  // The model was retired / is not available to this key: find a working one and retry once.
  if (res.status === 404 || res.status === 400) {
    const body = await res.clone().text();
    if (/model_not_found|does not exist|decommissioned/i.test(body)) {
      const alt = await pickAvailableModel(key);
      if (alt && alt !== model) {
        model = alt;
        cachedModel = alt;
        res = await callGroq(key, model, messages, system, maxTokens);
      }
    }
  }

  if (!res.ok) {
    const txt = await res.text();
    return {
      statusCode: res.status,
      body: JSON.stringify({ error: `Groq error: ${txt}` }),
    };
  }

  const data = await res.json();
  let content: string = data.choices?.[0]?.message?.content ?? "";
  if (mode === "avatar") content = limitSentences(content, 3);

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  };
};
