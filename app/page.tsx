"use client";

import "./globals.css";
import { useState, useRef, useCallback, useEffect } from "react";

interface Finding {
  commissioner: string;
  problemMeasured: string;
  keyFigure: string;
  geographicScope: string;
  date: string;
  sourceType: string;
  confidence: "high" | "medium" | "low";
  researcher: string;
  summary: string;
  url: string;
  title: string;
  impliedFeatures: string;
  marketGap: string;
  pricingSignal: string;
}

interface SearchResult {
  url: string;
  title: string;
  snippet: string;
  sourceQuery: string;
}

type Stage = "idle" | "generating" | "searching" | "screening" | "complete" | "error";

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

export default function Home() {
  const [description, setDescription] = useState("");
  const [sector, setSector] = useState("");
  const [geography, setGeography] = useState("");
  const [language, setLanguage] = useState("en");
  const [stage, setStage] = useState<Stage>("idle");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState(0);
  const [matchesFound, setMatchesFound] = useState(0);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [expandedCard, setExpandedCard] = useState<number | null>(null);
  const [showStory, setShowStory] = useState(true);
  const stoppedRef = useRef(false);
  const [accessCode, setAccessCode] = useState("");

  // The access code is asked for once and kept for this browser tab only.
  useEffect(() => {
    try { const saved = sessionStorage.getItem("ns-access-code"); if (saved) setAccessCode(saved); } catch {}
  }, []);
  const saveAccessCode = (v: string) => {
    setAccessCode(v);
    try { if (v) sessionStorage.setItem("ns-access-code", v); else sessionStorage.removeItem("ns-access-code"); } catch {}
  };
  const apiHeaders = { "Content-Type": "application/json", "x-access-code": accessCode.trim() };
  const checkAccess = (res: Response) => {
    if (res.status === 401) { saveAccessCode(""); throw new Error("The access code is missing or wrong. Enter it above and try again."); }
  };

  const runPipeline = useCallback(async () => {
    if (!description.trim() || !accessCode.trim()) return;
    if (/[^\x20-\x7E]/.test(accessCode)) {
      setStage("error");
      setMessage("The access code can hold only plain letters, digits, spaces and keyboard symbols.");
      return;
    }
    stoppedRef.current = false;
    setStage("generating");
    setMessage("Understanding what your tool solves...");
    setProgress(5);
    setFindings([]);
    setExpandedCard(null);
    setMatchesFound(0);
    setShowStory(false);

    try {
      const genRes = await fetch("/api/generate", {
        method: "POST",
        headers: apiHeaders,
        body: JSON.stringify({ description, sector, geography, language }),
      });
      checkAccess(genRes);
      if (!genRes.ok) { const err = await genRes.json(); throw new Error(err.error || "Failed"); }
      const { queries } = await genRes.json();
      if (!queries || queries.length === 0) throw new Error("Couldn't map your tool to pain signals. Try describing the problem it solves, not just what it does.");
      setProgress(15);
      setMessage("Scanning public records for quantified pain signals...");
      if (stoppedRef.current) return;

      setStage("searching");
      const queryBatches = chunkArray(queries, 15);
      const allResults: SearchResult[] = [];
      const allUrls: string[] = [];
      for (let i = 0; i < queryBatches.length; i++) {
        if (stoppedRef.current) return;
        setMessage("Scanning" + ".".repeat((i % 3) + 1));
        setProgress(15 + Math.floor(((i + 1) / queryBatches.length) * 40));
        const searchRes = await fetch("/api/search", {
          method: "POST",
          headers: apiHeaders,
          body: JSON.stringify({ queries: queryBatches[i], existingUrls: allUrls }),
        });
        checkAccess(searchRes);
        if (searchRes.ok) {
          const { results, newUrls } = await searchRes.json();
          allResults.push(...results);
          allUrls.push(...newUrls);
        }
      }
      if (allResults.length === 0) throw new Error("No signals found. Try describing your tool differently — focus on the problem it solves.");
      setProgress(55);
      if (stoppedRef.current) return;

      setStage("screening");
      const toScreen = allResults.slice(0, 60);
      const screenBatches = chunkArray(toScreen, 8);
      const allFindings: Finding[] = [];
      let screened = 0;
      for (let i = 0; i < screenBatches.length; i++) {
        if (stoppedRef.current) return;
        const msgs = [
          "Cross-referencing industry research...",
          "Checking commissioned studies...",
          "Analyzing published loss data...",
          "Matching pain signals to your tool...",
          "Evaluating market gaps...",
          "Identifying potential champions...",
          "Reviewing quantified bottlenecks...",
          "Almost there...",
        ];
        setMessage(msgs[i % msgs.length]);
        setProgress(55 + Math.floor(((i + 1) / screenBatches.length) * 40));
        const screenRes = await fetch("/api/screen", {
          method: "POST",
          headers: apiHeaders,
          body: JSON.stringify({ results: screenBatches[i] }),
        });
        checkAccess(screenRes);
        if (screenRes.ok) {
          const { findings: bf } = await screenRes.json();
          allFindings.push(...bf);
          screened += screenBatches[i].length;
          setMatchesFound(allFindings.length);
          setFindings([...allFindings].sort((a, b) => {
            const o: Record<string, number> = { high: 0, medium: 1, low: 2 };
            return (o[a.confidence] || 2) - (o[b.confidence] || 2);
          }));
        }
      }

      setProgress(100);
      setStage("complete");
      setMessage(allFindings.length > 0
        ? allFindings.length + " " + (allFindings.length === 1 ? "organization has" : "organizations have") + " already paid to quantify the pain your tool solves"
        : "No commissioned pain studies found for this configuration"
      );
    } catch (e: any) {
      setStage("error");
      setMessage(e.message || "Something went wrong");
    }
  }, [description, sector, geography, language, accessCode]);

  const stopPipeline = () => { stoppedRef.current = true; setStage("complete"); setMessage("Stopped — " + findings.length + " signals found so far"); };
  const running = stage === "generating" || stage === "searching" || stage === "screening";
  const cc = (c: string) => c === "high" ? "#22c55e" : c === "medium" ? "#f59e0b" : "#71717a";

  return (
    <div style={st.container}>

      <header style={st.header}><div style={st.headerInner}>
        <div style={st.logoRow}><span style={st.logoStar}>★</span><h1 style={st.logoText}>Shoulder Tap</h1></div>
        <p style={st.tagline}>The markets that need your tool don't go to your conferences,<br/>don't read your blogs, and don't show up in your feed.<br/><span style={st.taglineDim}>But they've already published what their problem costs them.</span></p>
      </div></header>

      <main style={st.main}>

        {showStory && stage === "idle" && <section style={st.storySection}>
          <div style={st.storyBlock}>
            <h2 style={st.storyHeadline}>Founders burn years in the wrong room.</h2>
            <p style={st.storyText}>
              Lattice built goal-setting software for 10 months. It went nowhere. Their co-founder Jack Altman said:
            </p>
            <blockquote style={st.quote}>
              "We didn't think of it as HR software. We didn't know anything about HR software."
            </blockquote>
            <p style={st.storyText}>
              The market they needed — performance management — had Gallup publishing $2.4M–$35M per 10,000 employees in annual review costs. Deloitte had internally measured 1.8 million wasted hours and published the findings. The pain was quantified, public, and screaming. Lattice only found it because they happened to be adjacent to HR teams. After pivoting, they made 2x more revenue in month one than the entire previous year.
            </p>
          </div>

          <div style={st.storyBlock}>
            <p style={st.storyText}>
              Spyne built AI photography for five industries at once — food, fashion, real estate, ecommerce, automotive. They couldn't tell which one needed them most. Their co-founder said:
            </p>
            <blockquote style={st.quote}>
              "We realized we couldn't solve every problem deeply at our stage."
            </blockquote>
            <p style={st.storyText}>
              They abandoned 80% of their revenue to focus on automotive. It worked — $25K to $250K MRR in 12 months. But NADA, CDK Global, and Cox Automotive had been publishing per-vehicle carrying costs for years. The signal was there. Nobody pointed them to it.
            </p>
          </div>

          <div style={st.storyBlock}>
            <p style={st.storyText}>
              Viblio built video AI that worked perfectly for sports footage categorization. A real market with real willingness to pay. But the founder shut down because:
            </p>
            <blockquote style={st.quote}>
              "Neither were markets that I knew enough about, or was passionate enough about."
            </blockquote>
            <p style={st.storyText}>
              The technology worked. The market existed. The demand was real. But the founder couldn't reach it because nothing in her world surfaced it.
            </p>
          </div>

          <div style={st.thesisBlock}>
            <p style={st.thesisText}>
              Product-market fit isn't always "study one market harder." Sometimes you just need someone to tell you that the people next door have the problem you solve, they've already measured it, and they're waiting.
            </p>
            <p style={st.thesisAccent}>
              Describe your tool. We'll find the doors that need your nail.
            </p>
          </div>
        </section>}

        <section style={st.inputSection}><div style={st.inputCard}>
          <div style={st.accessRow}>
            <label style={st.smallLabel} htmlFor="access-code">Access code</label>
            <input id="access-code" type="password" autoComplete="off" style={st.input} value={accessCode} onChange={e => saveAccessCode(e.target.value)} placeholder="Needed to run a search" disabled={running} />
          </div>
          <label style={st.label}>What does your tool do?</label>
          <textarea style={st.textarea} value={description} onChange={e => setDescription(e.target.value)} placeholder={'Describe what you built — what problem does it solve? What manual process does it replace? What does it make faster, cheaper, or more accurate?'} rows={3} disabled={running} />
          <div style={st.optionRow}>
            <div style={st.optionGroup}><label style={st.smallLabel}>Sector (optional)</label><input style={st.input} value={sector} onChange={e => setSector(e.target.value)} placeholder="Leave blank to search broadly" disabled={running} /></div>
            <div style={st.optionGroup}><label style={st.smallLabel}>Geography (optional)</label><input style={st.input} value={geography} onChange={e => setGeography(e.target.value)} placeholder="Leave blank for global" disabled={running} /></div>
            <div style={st.optionGroup}><label style={st.smallLabel}>Language</label><select style={st.select} value={language} onChange={e => setLanguage(e.target.value)} disabled={running}><option value="en">English</option><option value="es">Spanish</option><option value="both">Both</option></select></div>
          </div>
          <div style={st.buttonRow}>
            {!running ? <button style={{...st.button, opacity: description.trim() && accessCode.trim() ? 1 : 0.4, cursor: description.trim() && accessCode.trim() ? "pointer" : "default"}} onClick={runPipeline} disabled={!description.trim() || !accessCode.trim()}>★ Find Who Needs This</button>
            : <button style={st.stopButton} onClick={stopPipeline}>■ Stop</button>}
            <span style={st.costNote}>Takes 3–10 minutes</span>
          </div>
        </div></section>

        {stage !== "idle" && <section style={st.progressSection}><div style={st.progressCard}>
          <div style={st.progressBarOuter}><div style={{...st.progressBarInner, width: progress + "%", background: stage === "error" ? "#ef4444" : stage === "complete" ? "#22c55e" : "#f59e0b"}} /></div>
          <p style={st.progressMessage}>{message}</p>
          {matchesFound > 0 && stage !== "complete" && <p style={st.matchCount}>{matchesFound} {matchesFound === 1 ? "signal" : "signals"} found so far</p>}
        </div></section>}

        {findings.length > 0 && <section style={st.resultsSection}>
          <h2 style={st.resultsTitle}>The shoulder tap{running ? " (still looking...)" : ""}</h2>
          <p style={st.resultsSubtitle}>
            {findings.length === 1 ? "An organization has" : findings.length + " organizations have"} spent money to measure a problem your tool addresses. They've already done the customer discovery for you.
          </p>

          <div style={st.cardsGrid}>{findings.map((f, i) => (
            <div key={f.url + i} style={{...st.findingCard, borderColor: expandedCard === i ? cc(f.confidence) : "transparent"}} onClick={() => setExpandedCard(expandedCard === i ? null : i)}>

              <div style={st.cardTopRow}>
                <span style={{...st.signalDot, background: cc(f.confidence)}} />
                <span style={st.cardDate}>{f.date || ""}</span>
              </div>

              {f.keyFigure && <div style={st.keyFigure}>{f.keyFigure}</div>}
              <div style={st.problemText}>{f.problemMeasured}</div>
              <div style={st.commissioner}>
                <span style={st.commLabel}>Measured by </span>{f.commissioner}
                {f.researcher && f.researcher !== f.commissioner && <span style={st.researcherNote}> via {f.researcher}</span>}
              </div>
              <p style={st.summaryText}>{f.summary}</p>

              {expandedCard === i && <div style={st.expandedSection}>
                <div style={st.divider} />
                <h4 style={st.insightHeader}>What this means for you</h4>

                {f.impliedFeatures && <div style={st.insightBlock}>
                  <span style={st.insightLabel}>What they need built</span>
                  <p style={st.insightText}>{f.impliedFeatures}</p>
                </div>}

                {f.marketGap && <div style={st.insightBlock}>
                  <span style={st.insightLabel}>The gap nobody has filled</span>
                  <p style={st.insightText}>{f.marketGap}</p>
                </div>}

                {f.pricingSignal && <div style={st.insightBlock}>
                  <span style={st.insightLabel}>What they'd pay</span>
                  <p style={st.insightText}>{f.pricingSignal}</p>
                </div>}

                {f.geographicScope && <div style={st.metaLine}>
                  <span style={st.metaLabel}>Scope: </span>{f.geographicScope}
                </div>}

                <a href={f.url} target="_blank" rel="noopener noreferrer" style={st.sourceLink} onClick={e => e.stopPropagation()}>
                  Read the original source →
                </a>
              </div>}
            </div>
          ))}</div>
        </section>}

        {stage === "complete" && findings.length === 0 && <section style={st.emptySection}>
          <p style={st.emptyText}>No commissioned pain studies found. Try describing your tool's problem differently — focus on the bottleneck it removes, not the technology it uses.</p>
        </section>}
      </main>

      <footer style={st.footer}>
        <p style={st.footerText}>When someone pays a consulting firm to measure their pain, they've done your customer discovery for you.</p>
      </footer>
    </div>
  );
}

const st: Record<string, React.CSSProperties> = {
  container: { minHeight: "100vh", display: "flex", flexDirection: "column", background: "#09090b", color: "#fafafa", fontFamily: "'DM Sans', system-ui, sans-serif" },
  header: { borderBottom: "1px solid #1c1c1f", padding: "2.5rem 1.5rem 2rem" },
  headerInner: { maxWidth: "720px", margin: "0 auto" },
  logoRow: { display: "flex", alignItems: "center", gap: "0.6rem", marginBottom: "1rem" },
  logoStar: { fontSize: "1.25rem", color: "#f59e0b" },
  logoText: { fontFamily: "'DM Mono', monospace", fontSize: "1.1rem", fontWeight: 400, letterSpacing: "0.02em" },
  tagline: { fontSize: "1.05rem", lineHeight: 1.7, color: "#a1a1aa" },
  taglineDim: { color: "#f59e0b", fontWeight: 500 },
  main: { flex: 1, maxWidth: "720px", width: "100%", margin: "0 auto", padding: "0 1.5rem 3rem" },
  storySection: { padding: "2rem 0 1rem", borderBottom: "1px solid #1c1c1f", marginBottom: "2rem" },
  storyBlock: { marginBottom: "2rem" },
  storyHeadline: { fontSize: "1.5rem", fontWeight: 700, marginBottom: "1rem", lineHeight: 1.3 },
  storyText: { fontSize: "0.95rem", color: "#a1a1aa", lineHeight: 1.7, marginBottom: "0.75rem" },
  quote: { borderLeft: "3px solid #f59e0b", paddingLeft: "1rem", margin: "1rem 0", fontStyle: "italic", fontSize: "0.95rem", color: "#d4d4d8", lineHeight: 1.6 },
  thesisBlock: { background: "#111113", border: "1px solid #1c1c1f", borderRadius: "12px", padding: "1.5rem", marginTop: "1.5rem" },
  thesisText: { fontSize: "0.95rem", color: "#a1a1aa", lineHeight: 1.7, marginBottom: "0.75rem" },
  thesisAccent: { fontSize: "1rem", color: "#f59e0b", fontWeight: 600, lineHeight: 1.5, margin: 0 },
  inputSection: { marginBottom: "2rem", paddingTop: "0.5rem" },
  accessRow: { marginBottom: "1.25rem", maxWidth: "280px" },
  inputCard: { background: "#111113", border: "1px solid #1c1c1f", borderRadius: "12px", padding: "1.5rem" },
  label: { display: "block", fontSize: "1rem", fontWeight: 600, marginBottom: "0.75rem" },
  textarea: { width: "100%", background: "#09090b", border: "1px solid #27272a", borderRadius: "8px", padding: "0.875rem 1rem", color: "#fafafa", fontFamily: "'DM Sans', system-ui, sans-serif", fontSize: "0.95rem", lineHeight: 1.5, resize: "vertical" as const, outline: "none" },
  optionRow: { display: "flex", gap: "1rem", marginTop: "1rem", flexWrap: "wrap" as const },
  optionGroup: { flex: 1, minWidth: "140px" },
  smallLabel: { display: "block", fontSize: "0.75rem", color: "#52525b", marginBottom: "0.375rem", fontFamily: "'DM Mono', monospace" },
  input: { width: "100%", background: "#09090b", border: "1px solid #27272a", borderRadius: "6px", padding: "0.5rem 0.75rem", color: "#fafafa", fontFamily: "'DM Sans', system-ui, sans-serif", fontSize: "0.85rem", outline: "none" },
  select: { width: "100%", background: "#09090b", border: "1px solid #27272a", borderRadius: "6px", padding: "0.5rem 0.75rem", color: "#fafafa", fontFamily: "'DM Sans', system-ui, sans-serif", fontSize: "0.85rem", outline: "none" },
  buttonRow: { display: "flex", alignItems: "center", gap: "1rem", marginTop: "1.25rem" },
  button: { background: "#f59e0b", color: "#09090b", border: "none", borderRadius: "8px", padding: "0.75rem 1.5rem", fontSize: "0.95rem", fontWeight: 600, fontFamily: "'DM Sans', system-ui, sans-serif" },
  stopButton: { background: "#ef4444", color: "white", border: "none", borderRadius: "8px", padding: "0.75rem 1.5rem", fontSize: "0.95rem", fontWeight: 600, fontFamily: "'DM Sans', system-ui, sans-serif", cursor: "pointer" },
  costNote: { fontSize: "0.8rem", color: "#52525b", fontFamily: "'DM Mono', monospace" },
  progressSection: { marginBottom: "2rem" },
  progressCard: { background: "#111113", border: "1px solid #1c1c1f", borderRadius: "12px", padding: "1.25rem 1.5rem" },
  progressBarOuter: { height: "3px", background: "#1c1c1f", borderRadius: "2px", overflow: "hidden", marginBottom: "0.75rem" },
  progressBarInner: { height: "100%", borderRadius: "2px", transition: "width 0.4s ease" },
  progressMessage: { fontSize: "0.9rem", color: "#a1a1aa", margin: 0 },
  matchCount: { fontSize: "0.8rem", color: "#22c55e", fontFamily: "'DM Mono', monospace", marginTop: "0.5rem" },
  resultsSection: { marginBottom: "3rem" },
  resultsTitle: { fontSize: "1.4rem", fontWeight: 700, marginBottom: "0.5rem" },
  resultsSubtitle: { fontSize: "0.9rem", color: "#71717a", marginBottom: "1.5rem", lineHeight: 1.6 },
  cardsGrid: { display: "flex", flexDirection: "column" as const, gap: "0.75rem" },
  findingCard: { background: "#111113", border: "2px solid transparent", borderRadius: "12px", padding: "1.25rem 1.5rem", cursor: "pointer", transition: "border-color 0.2s" },
  cardTopRow: { display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" },
  signalDot: { width: "8px", height: "8px", borderRadius: "50%", flexShrink: 0 },
  cardDate: { fontSize: "0.75rem", fontFamily: "'DM Mono', monospace", color: "#52525b" },
  keyFigure: { fontSize: "1.4rem", fontWeight: 700, fontFamily: "'DM Mono', monospace", color: "#f59e0b", marginBottom: "0.5rem", lineHeight: 1.2 },
  problemText: { fontSize: "0.95rem", fontWeight: 500, marginBottom: "0.5rem", lineHeight: 1.45, color: "#e4e4e7" },
  commissioner: { fontSize: "0.85rem", color: "#71717a", marginBottom: "0.75rem" },
  commLabel: { fontSize: "0.75rem", color: "#52525b" },
  researcherNote: { color: "#52525b" },
  summaryText: { fontSize: "0.875rem", color: "#a1a1aa", lineHeight: 1.6 },
  expandedSection: { marginTop: "1rem" },
  divider: { height: "1px", background: "#1c1c1f", marginBottom: "1rem" },
  insightHeader: { fontSize: "0.85rem", fontWeight: 600, color: "#f59e0b", marginBottom: "0.75rem", fontFamily: "'DM Mono', monospace", textTransform: "uppercase" as const, letterSpacing: "0.08em" },
  insightBlock: { marginBottom: "1rem" },
  insightLabel: { display: "block", fontSize: "0.75rem", fontFamily: "'DM Mono', monospace", color: "#52525b", marginBottom: "0.25rem" },
  insightText: { fontSize: "0.875rem", color: "#a1a1aa", lineHeight: 1.55 },
  metaLine: { fontSize: "0.8rem", color: "#52525b", marginBottom: "0.75rem" },
  metaLabel: { fontFamily: "'DM Mono', monospace" },
  sourceLink: { fontSize: "0.8rem", color: "#3b82f6", textDecoration: "none", fontFamily: "'DM Mono', monospace" },
  emptySection: { textAlign: "center" as const, padding: "3rem 1rem" },
  emptyText: { fontSize: "0.95rem", color: "#52525b", lineHeight: 1.6 },
  footer: { borderTop: "1px solid #1c1c1f", padding: "1.5rem", textAlign: "center" as const },
  footerText: { fontSize: "0.8rem", color: "#3f3f46", fontStyle: "italic", maxWidth: "550px", margin: "0 auto", lineHeight: 1.5 },
};
