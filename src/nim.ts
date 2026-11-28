// NVIDIA NIM trade-rationale client for Arbiter.
// Calls NVIDIA NIM (OpenAI-compatible chat completions) for a second-opinion
// score + rationale on the loop's best candidate. The rule-based engine in
// strategy.ts is ALWAYS the fallback: any failure (no key, timeout, bad
// JSON, non-2xx) returns null and the loop keeps the rule rationale.
//
// The API key is NEVER stored here. It must be injected via the
// NVIDIA_NIM_API_KEY environment variable (the parent agent holds the key
// in its secure connector flow). This module never logs the key.
// Testnet only. $0 (existing NIM connection).

const NIM_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const NIM_MODEL = "meta/llama-3.1-8b-instruct";
const TIMEOUT_MS = 15_000;

export type NimInput = {
  pool: string;
  base: string;
  quote: string;
  price: number; // quote per base, current
  twap: number; // quote per base, TWAP reference
  driftPct: number;
  liquidity: bigint;
  ruleAction: "BUY" | "SELL" | "HOLD";
  ruleScore: number;
};

export type NimResult = { score: number; rationale: string; source: "nim" };

export function isNimAvailable(): boolean {
  return Boolean(process.env.NVIDIA_NIM_API_KEY);
}

/** Ask NIM to score one candidate. Returns null on ANY failure (fallback). */
export async function scoreWithNIM(input: NimInput): Promise<NimResult | null> {
  const key = process.env.NVIDIA_NIM_API_KEY;
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const prompt =
      `You are a risk-disciplined crypto trading analyst for a testnet DEX. ` +
      `Pool ${input.pool}: ${input.base}/${input.quote}. Current price ${input.price.toFixed(6)} ${input.quote} per ${input.base}. ` +
      `TWAP (last 6 obs) ${input.twap.toFixed(6)}. Drift vs TWAP: ${input.driftPct.toFixed(2)}%. ` +
      `Pool liquidity (raw units): ${input.liquidity.toString()}. ` +
      `A rule engine suggests ${input.ruleAction} with score ${input.ruleScore.toFixed(0)}/100. ` +
      `These are thin testnet pools with almost no organic flow — do NOT invent momentum that is not in the numbers. ` +
      `Reply with JSON only: {"score": <0-100>, "rationale": "<one sentence, plain language>"}.`;
    const res = await fetch(NIM_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: NIM_MODEL,
        messages: [
          { role: "system", content: "You reply with a single JSON object only. No markdown, no extra text." },
          { role: "user", content: prompt },
        ],
        temperature: 0.2,
        max_tokens: 200,
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(content) as { score?: unknown; rationale?: unknown };
    if (typeof parsed.score !== "number" || typeof parsed.rationale !== "string") return null;
    const score = Math.max(0, Math.min(100, Math.round(parsed.score)));
    return { score, rationale: parsed.rationale.trim().slice(0, 280), source: "nim" };
  } catch {
    return null; // timeout, network error, bad JSON — fall back to rules
  } finally {
    clearTimeout(timer);
  }
}
