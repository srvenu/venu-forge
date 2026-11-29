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

function callGroq(key: string, model: string, messages: Message[]) {
  return fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
      max_tokens: 400,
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
  try {
    ({ messages } = JSON.parse(event.body ?? "{}"));
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON body" }) };
  }

  let model = process.env.GROQ_MODEL || cachedModel || PREFERRED_MODELS[0];
  let res = await callGroq(key, model, messages);

  // The model was retired / is not available to this key: find a working one and retry once.
  if (res.status === 404 || res.status === 400) {
    const body = await res.clone().text();
    if (/model_not_found|does not exist|decommissioned/i.test(body)) {
      const alt = await pickAvailableModel(key);
      if (alt && alt !== model) {
        model = alt;
        cachedModel = alt;
        res = await callGroq(key, model, messages);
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
  const content = data.choices?.[0]?.message?.content ?? "";

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  };
};
