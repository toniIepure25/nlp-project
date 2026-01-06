"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Chart as ChartJS,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  ArcElement,
  PointElement,
  LineElement,
} from "chart.js";
import { Bar, Doughnut, Line } from "react-chartjs-2";

ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip, Legend, ArcElement);

ChartJS.register(PointElement, LineElement);

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
const ARTICLES_CACHE_KEY = "ro-mediaintel-cache";

// Force graph is client-only; load dynamically to avoid SSR issues
type GraphNode = { id: string; group: "source" | "person" | "org"; val: number; x?: number; y?: number };
type GraphLink = { source: string; target: string; value: number; type: "source-entity" | "entity-entity" };
type ForceGraphMethods = {
  zoomToFit: (ms?: number, padding?: number) => void;
  d3Force: (name: string) => unknown;
  d3ReheatSimulation: () => void;
  centerAt?: (x: number, y: number, ms?: number) => void;
};

type ForceGraphProps = {
  graphData: { nodes: GraphNode[]; links: GraphLink[] };
  nodeRelSize?: number;
  nodeCanvasObjectMode?: () => string;
  nodeCanvasObject?: (node: GraphNode, ctx: CanvasRenderingContext2D) => void;
  linkColor?: (link: GraphLink) => string;
  linkWidth?: (link: GraphLink) => number;
  linkDirectionalParticles?: number;
  linkDirectionalParticleWidth?: number;
  linkDirectionalParticleColor?: (link: GraphLink) => string;
  backgroundColor?: string;
  ref?: React.Ref<ForceGraphMethods>;
  cooldownTime?: number;
  onNodeHover?: (node: GraphNode | null, prevNode?: GraphNode | null) => void;
};

const ForceGraph2D = dynamic<ForceGraphProps>(() => import("react-force-graph-2d"), { ssr: false });

interface Article {
  source: string;
  headline: string;
  link: string;
  date: string;
  person: string[];
  org: string[];
  loc: string[];
  values: string[];
  context: string[];
}

export default function InsightsPage() {
  const fgRef = useRef<ForceGraphMethods | null>(null);
  const [data, setData] = useState<Article[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoverNode, setHoverNode] = useState<GraphNode | null>(null);
  const todayIso = new Date().toISOString().slice(0, 10);
  const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = useState<string>(weekAgoIso);
  const [dateTo, setDateTo] = useState<string>(todayIso);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/scrape`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date_from: dateFrom || undefined, date_to: dateTo || undefined }),
      });
      if (!res.ok) throw new Error(`API error: ${res.status}`);
      const json = await res.json();
      const articles = json.articles || [];
      setData(articles);

      if (typeof window !== "undefined") {
        const cached = {
          articles,
          date_from: dateFrom,
          date_to: dateTo,
          cached_at: Date.now(),
        };
        localStorage.setItem(ARTICLES_CACHE_KEY, JSON.stringify(cached));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unexpected error";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;

    const cachedRaw = localStorage.getItem(ARTICLES_CACHE_KEY);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw);
        if (cached.date_from) setDateFrom(cached.date_from);
        if (cached.date_to) setDateTo(cached.date_to);
        if (cached.articles) setData(cached.articles);
        return; // use cached data, avoid re-scraping when arriving from main page
      } catch (e) {
        console.warn("Failed to read cache", e);
      }
    }

    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const perSource = useMemo(() => {
    const counts: Record<string, number> = {};
    data.forEach((a) => {
      counts[a.source] = (counts[a.source] || 0) + 1;
    });
    return counts;
  }, [data]);

  const entityCounts = useMemo(() => {
    const buckets: Record<string, number> = { person: 0, org: 0, loc: 0, values: 0, context: 0 };
    data.forEach((a) => {
      buckets.person += a.person.length;
      buckets.org += a.org.length;
      buckets.loc += a.loc.length;
      buckets.values += a.values.length;
      buckets.context += a.context.length;
    });
    return buckets;
  }, [data]);

  const perDay = useMemo(() => {
    const counts: Record<string, number> = {};
    data.forEach((a) => {
      const day = new Date(a.date).toISOString().slice(0, 10);
      counts[day] = (counts[day] || 0) + 1;
    });
    return counts;
  }, [data]);

  const topPeople = useMemo(() => {
    const counts: Record<string, number> = {};
    data.forEach((a) => a.person.forEach((p) => (counts[p] = (counts[p] || 0) + 1)));
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [data]);

  const topOrgs = useMemo(() => {
    const counts: Record<string, number> = {};
    data.forEach((a) => a.org.forEach((o) => (counts[o] = (counts[o] || 0) + 1)));
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [data]);

  const sourceChart = {
    labels: Object.keys(perSource),
    datasets: [
      {
        label: "Articles",
        data: Object.values(perSource),
        backgroundColor: "rgba(79, 70, 229, 0.6)",
        borderColor: "rgba(79, 70, 229, 1)",
        borderWidth: 1,
      },
    ],
  };

  const entityChart = {
    labels: ["Person", "Org", "Location", "Values", "Context"],
    datasets: [
      {
        label: "Entities",
        data: [
          entityCounts.person,
          entityCounts.org,
          entityCounts.loc,
          entityCounts.values,
          entityCounts.context,
        ],
        backgroundColor: [
          "#3b82f6",
          "#f59e0b",
          "#10b981",
          "#ef4444",
          "#94a3b8",
        ],
      },
    ],
  };

  const timelineChart = {
    labels: Object.keys(perDay).sort(),
    datasets: [
      {
        label: "Articles per day",
        data: Object.keys(perDay)
          .sort()
          .map((d) => perDay[d]),
        fill: false,
        borderColor: "rgba(79, 70, 229, 1)",
        backgroundColor: "rgba(79, 70, 229, 0.2)",
        tension: 0.25,
      },
    ],
  };

  const topPeopleChart = {
    labels: topPeople.map(([name]) => name),
    datasets: [
      {
        label: "Mentions",
        data: topPeople.map(([, count]) => count),
        backgroundColor: "rgba(99, 102, 241, 0.7)",
        borderColor: "rgba(99, 102, 241, 1)",
        borderWidth: 1,
      },
    ],
  };

  const topOrgsChart = {
    labels: topOrgs.map(([name]) => name),
    datasets: [
      {
        label: "Mentions",
        data: topOrgs.map(([, count]) => count),
        backgroundColor: "rgba(16, 185, 129, 0.7)",
        borderColor: "rgba(16, 185, 129, 1)",
        borderWidth: 1,
      },
    ],
  };

  const graphData = useMemo(() => {
    if (!data.length) return { nodes: [], links: [] };

    const sourceCounts = new Map<string, number>();
    const personCounts = new Map<string, number>();
    const orgCounts = new Map<string, number>();

    data.forEach((a) => {
      sourceCounts.set(a.source, (sourceCounts.get(a.source) || 0) + 1);
      a.person.forEach((p) => personCounts.set(p, (personCounts.get(p) || 0) + 1));
      a.org.forEach((o) => orgCounts.set(o, (orgCounts.get(o) || 0) + 1));
    });

    const topPersons = Array.from(personCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id]) => id);
    const topOrganizations = Array.from(orgCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id]) => id);

    const selectedEntities = new Set<string>([...topPersons, ...topOrganizations]);

    const sourceEntityLinks: Record<string, number> = {};
    const cooccurrence: Record<string, number> = {};

    data.forEach((a) => {
      const entities = [...a.person.filter((p) => selectedEntities.has(p)), ...a.org.filter((o) => selectedEntities.has(o))];

      entities.forEach((ent) => {
        const key = `${a.source}::${ent}`;
        sourceEntityLinks[key] = (sourceEntityLinks[key] || 0) + 1;
      });

      const uniqueEntities = Array.from(new Set(entities));
      for (let i = 0; i < uniqueEntities.length; i += 1) {
        for (let j = i + 1; j < uniqueEntities.length; j += 1) {
          const [aEnt, bEnt] = [uniqueEntities[i], uniqueEntities[j]].sort();
          const key = `${aEnt}||${bEnt}`;
          cooccurrence[key] = (cooccurrence[key] || 0) + 1;
        }
      }
    });

    const nodes: GraphNode[] = [
      ...Array.from(sourceCounts.entries()).map(([id, count]) => ({ id, group: "source" as const, val: Math.max(6, count) })),
      ...topPersons.map((id) => ({ id, group: "person" as const, val: Math.max(4, personCounts.get(id) || 1) })),
      ...topOrganizations.map((id) => ({ id, group: "org" as const, val: Math.max(4, orgCounts.get(id) || 1) })),
    ];

    const links: GraphLink[] = [
      ...Object.entries(sourceEntityLinks).map(([key, value]) => {
        const [source, target] = key.split("::");
        return { source, target, value, type: "source-entity" } as GraphLink;
      }),
      ...Object.entries(cooccurrence)
        .filter(([, value]) => value >= 2)
        .map(([key, value]) => {
          const [aEnt, bEnt] = key.split("||");
          return { source: aEnt, target: bEnt, value, type: "entity-entity" } as GraphLink;
        }),
    ];

    return { nodes, links };
  }, [data]);

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg || !graphData.nodes.length) return;

    const linkForce = fg.d3Force("link") as { distance?: (fn: (l: GraphLink) => number) => void } | undefined;
    if (linkForce?.distance) {
      linkForce.distance((link: GraphLink) => (link.type === "entity-entity" ? 620 : 380));
      fg.d3ReheatSimulation();
    }

    const chargeForce = fg.d3Force("charge") as { strength?: (n: number) => void } | undefined;
    if (chargeForce?.strength) {
      chargeForce.strength(-850);
    }

    const collide = fg.d3Force("collide") as { radius?: (n: number) => void } | undefined;
    if (collide?.radius) {
      collide.radius(52);
    }

    const forceX = fg.d3Force("x") as { strength?: (n: number) => void } | undefined;
    const forceY = fg.d3Force("y") as { strength?: (n: number) => void } | undefined;
    forceX?.strength?.(0.12);
    forceY?.strength?.(0.12);

    setTimeout(() => {
      if (fg && fg.zoomToFit) {
        fg.zoomToFit(800, 260);
        fg.centerAt?.(0, 0, 800);
      }
    }, 300);
  }, [graphData]);

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50 to-white">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 space-y-8">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-indigo-500">RO-MediaIntel</p>
            <h1 className="mt-1 text-3xl font-bold text-slate-900">Insights</h1>
            <p className="text-slate-600">Source volume and entity distribution</p>
          </div>
          <div className="flex gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-slate-700 shadow-sm transition hover:-translate-y-[1px] hover:bg-slate-50"
            >
              Back to articles
            </Link>
            <button
              onClick={fetchData}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-white shadow-md transition hover:-translate-y-[1px] hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </header>

        <section className="rounded-2xl border border-slate-200 bg-white/70 p-6 shadow-sm backdrop-blur">
          <h2 className="text-lg font-semibold text-slate-900">Date interval</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">From</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">To</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
            </div>
          </div>
          <p className="mt-3 text-sm text-slate-500">Charts refresh using this interval.</p>
        </section>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 text-sm">
            {error}
          </div>
        )}

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Articles per source</h3>
              <span className="text-xs text-slate-500">Total: {data.length}</span>
            </div>
            <div className="mt-4">
              {Object.keys(perSource).length ? <Bar data={sourceChart} /> : <p className="text-sm text-slate-500">No data.</p>}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Entity distribution</h3>
              <span className="text-xs text-slate-500">Across all articles</span>
            </div>
            <div className="mt-4 flex items-center justify-center">
              {data.length ? <Doughnut data={entityChart} /> : <p className="text-sm text-slate-500">No data.</p>}
            </div>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Timeline</h3>
              <span className="text-xs text-slate-500">Daily volume</span>
            </div>
            <div className="mt-4">
              {timelineChart.labels.length ? <Line data={timelineChart} /> : <p className="text-sm text-slate-500">No data.</p>}
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-slate-900">Top people</h3>
                <span className="text-xs text-slate-500">Mentions</span>
              </div>
              <div className="mt-4">
                {topPeople.length ? <Bar data={topPeopleChart} options={{ indexAxis: "y" }} /> : <p className="text-sm text-slate-500">No data.</p>}
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-slate-900">Top organisations</h3>
                <span className="text-xs text-slate-500">Mentions</span>
              </div>
              <div className="mt-4">
                {topOrgs.length ? <Bar data={topOrgsChart} options={{ indexAxis: "y" }} /> : <p className="text-sm text-slate-500">No data.</p>}
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Knowledge graph</h3>
              <p className="text-xs text-slate-500">Sources ↔ entities plus co-occurrence between entities</p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-indigo-600" /> Source</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" /> Person</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> Org</span>
            </div>
          </div>
          <div className="mt-2 min-h-[820px] rounded-xl border border-slate-100 bg-gradient-to-br from-white via-slate-50 to-slate-100">
            {graphData.nodes.length ? (
              <ForceGraph2D
                ref={fgRef}
                graphData={graphData}
                nodeRelSize={7}
                backgroundColor="rgba(248, 250, 252, 0.95)"
                cooldownTime={1800}
                linkColor={(link) => (link.type === "entity-entity" ? "rgba(71, 85, 105, 0.35)" : "rgba(79, 70, 229, 0.5)")}
                linkWidth={(link) => Math.max(1, Math.min(5, link.value))}
                linkDirectionalParticles={1}
                linkDirectionalParticleWidth={1.5}
                linkDirectionalParticleColor={(link) => (link.type === "entity-entity" ? "#475569" : "#4f46e5")}
                onNodeHover={(node) => setHoverNode((node as GraphNode) || null)}
                nodeCanvasObjectMode={() => "after"}
                nodeCanvasObject={(node, ctx) => {
                  const colors: Record<GraphNode["group"], string> = {
                    source: "#4f46e5",
                    person: "#0ea5e9",
                    org: "#f59e0b",
                  };
                  const radius = 5 + Math.min(8, node.val);
                  ctx.beginPath();
                  ctx.fillStyle = colors[node.group];
                  ctx.strokeStyle = "#ffffff";
                  ctx.lineWidth = 1.3;
                  ctx.arc(node.x || 0, node.y || 0, radius, 0, 2 * Math.PI, false);
                  ctx.fill();
                  ctx.stroke();

                  const shouldShowLabel = node.group === "source" || node.val >= 8 || hoverNode?.id === node.id;
                  if (!shouldShowLabel) return;

                  const label = node.id as string;
                  ctx.font = "11px Inter, sans-serif";
                  const textWidth = ctx.measureText(label).width;
                  const x = (node.x || 0) + radius + 6;
                  const y = (node.y || 0) + 4;
                  ctx.fillStyle = "rgba(255,255,255,0.94)";
                  ctx.fillRect(x - 3, y - 11, textWidth + 8, 16);
                  ctx.fillStyle = "#0f172a";
                  ctx.fillText(label, x, y + 0.5);
                }}
              />
            ) : (
              <p className="p-4 text-sm text-slate-500">No data for graph. Run a scrape first.</p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
