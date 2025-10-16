import AlchemystAI from '@alchemystai/sdk';
export const maxDuration = 300; // allow up to 5 minutes for deep research
import OpenAI from 'openai';

type DeepResearchRequest = {
    query?: string;
};

function getEnv(name: string): string {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is not set`);
    }
    return value;
}

async function fetchContexts(query: string) {
    const startedAt = Date.now();
    const alchemystApiKey = getEnv('ALCHEMYST_AI_API_KEY');

    const alchemystClient = new AlchemystAI({
        apiKey: alchemystApiKey,
    });

    const searchResponse = await alchemystClient.v1.context.search({
        query,
        similarity_threshold: 0.8,
        minimum_similarity_threshold: 0.5,
        scope: 'internal',
        metadata: null,
    });
    const contexts = searchResponse.contexts ?? [];
    const tookMs = Date.now() - startedAt;
    console.info('[deepresearch] context.search completed', { tookMs, contextCount: contexts.length });
    return contexts;
}

function buildResearchPrompt(query: string, contexts: Array<any>): string {
    const serializedContext = contexts
        .map((c, idx) => `[#${idx + 1}]\nTitle: ${c.title ?? 'Untitled'}\nContent: ${c.content ?? ''}`)
        .join('\n\n');

    return [
        'You are a meticulous research assistant. Perform deep research using the provided internal context.',
        'Critically evaluate sources, reconcile conflicts, and produce a concise, evidence-backed report.',
        '',
        `User Query:\n${query}`,
        '',
        'Context (internal knowledge base excerpts):',
        serializedContext || '(no context found)',
        '',
        'Instructions:',
        '- Identify key sub-questions to resolve the query.',
        '- Use the context to form well-supported conclusions. Flag gaps clearly.',
        '- Provide a final summary with bullet points and clear citations like [#id].',
    ].join('\n');
}

function extractOutputText(response: any): string | null {
    if (!response) return null;
    if (typeof response.output_text === 'string' && response.output_text.trim().length > 0) {
        return response.output_text;
    }
    const output = response.output;
    if (Array.isArray(output)) {
        // Find the last assistant message and join its output_text parts
        const lastMessage = [...output].reverse().find((it: any) => it?.type === 'message' && it?.role === 'assistant')
            || [...output].reverse().find((it: any) => it?.type === 'message');
        if (lastMessage?.content && Array.isArray(lastMessage.content)) {
            const textParts = lastMessage.content
                .filter((c: any) => c?.type === 'output_text' && typeof c?.text === 'string')
                .map((c: any) => c.text);
            if (textParts.length > 0) return textParts.join('\n');
        }

        // Fallback: flatten any top-level output_text items if present
        const flatText = output
            .filter((it: any) => it?.type === 'output_text' && typeof it?.text === 'string')
            .map((it: any) => it.text)
            .join('\n');
        if (flatText.trim().length > 0) return flatText;
    }
    return null;
}

export async function POST(request: Request) {
    try {
        const requestId = (globalThis as any).crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
        const apiStartedAt = Date.now();
        console.info('[deepresearch] request.start', { requestId });
        const body = (await request.json().catch(() => ({}))) as DeepResearchRequest;
        const query = (body.query ?? '').trim();

        if (!query) {
            return Response.json({ error: 'Missing required field: query' }, { status: 400 });
        }
        console.info('[deepresearch] input.received', { requestId, queryChars: query.length });
        const contexts = await fetchContexts(query);
        const prompt = buildResearchPrompt(query, contexts);

        const openaiApiKey = getEnv('OPENAI_API_KEY');
        const openai = new OpenAI({ apiKey: openaiApiKey });

        const controller = new AbortController();
        const timeoutMs = 480_000; // 8 minutes client-side timeout
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const openaiStartedAt = Date.now();
            console.info('[deepresearch] openai.request.start', { requestId, model: 'o3-deep-research' });
            const response = await openai.responses.create({
                model: 'o3-deep-research',
                reasoning: { effort: 'medium' },
                input: prompt,
                tools: [
                    { type: 'web_search_preview', search_context_size: 'medium' },
                ],
            }, { signal: controller.signal });
            const openaiTookMs = Date.now() - openaiStartedAt;
            const usage = (response as any)?.usage;
            console.info('[deepresearch] openai.request.end', { requestId, tookMs: openaiTookMs, usage });
            const outputText = extractOutputText(response) ?? 'No output produced.';
            const totalMs = Date.now() - apiStartedAt;
            console.info('[deepresearch] request.end', { requestId, totalMs, contextCount: contexts.length, outputChars: outputText.length });
            return Response.json({
                query,
                contextCount: contexts.length,
                result: outputText,
            });
        } catch (err) {
            if ((err as any)?.name === 'AbortError') {
                console.warn('[deepresearch] openai.request.timeout', { requestId, afterMs: timeoutMs });
                return Response.json({ error: 'Request timed out. Please try a narrower query.' }, { status: 504 });
            }
            throw err;
        } finally {
            clearTimeout(timeoutId);
        }
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        console.error('[deepresearch] request.error', { message, error });
        return Response.json({ error: message }, { status: 500 });
    }
}