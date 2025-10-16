"use client";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export default function Home() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const maxChars = 1000;
  const remaining = maxChars - query.length;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const resp = await fetch("/api/deepresearch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });

      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(text || `Request failed with ${resp.status}`);
      }

      const data = await resp.json();
      setResult(data.result ?? "No result");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full flex items-start justify-center p-6">
      <main className="w-full max-w-3xl flex flex-col gap-5">
        <header className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">Deep Research</h1>
          <p className="text-sm text-black/60 dark:text-white/60">Enter a question. We’ll search, synthesize, and cite sources.</p>
        </header>

        <form onSubmit={handleSubmit} className="w-full flex flex-col gap-2">
          <label htmlFor="query" className="text-sm font-medium">Query</label>
          <textarea
            id="query"
            className="w-full min-h-32 p-3 rounded-md border border-black/[.08] dark:border-white/[.145] bg-transparent"
            placeholder="e.g., What are the latest LLM evaluation methods, with pros/cons and citations?"
            value={query}
            maxLength={maxChars}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="flex items-center justify-between text-xs text-black/60 dark:text-white/60">
            <span>{remaining} characters left</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQuery("")}
                className="rounded-md px-2 py-1 border border-black/[.08] dark:border-white/[.145] hover:bg-black/[.04] dark:hover:bg-white/[.06]"
                disabled={loading || query.length === 0}
              >
                Clear
              </button>
              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="rounded-md border border-transparent transition-colors bg-foreground text-background hover:bg-[#383838] dark:hover:bg-[#ccc] font-medium text-sm h-9 px-3 disabled:opacity-50"
              >
                {loading ? "Researching..." : "Run Deep Research"}
              </button>
            </div>
          </div>
          {error && (
            <div className="text-red-500 text-sm mt-1">{error}</div>
          )}
        </form>

        {result && (
          <section className="mt-2 rounded-md border border-black/[.08] dark:border-white/[.145]">
            <div className="flex items-center justify-between px-3 py-2 border-b border-black/[.06] dark:border-white/[.08]">
              <h2 className="text-sm font-medium">Result</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(result || "");
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    } catch (e) {}
                  }}
                  className="text-xs rounded-md px-2 py-1 border border-black/[.08] dark:border-white/[.145] hover:bg-black/[.04] dark:hover:bg-white/[.06]"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <div className="p-4 text-sm prose prose-neutral dark:prose-invert max-w-none">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{result}</ReactMarkdown>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
