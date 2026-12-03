import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderTree,
  Globe2,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  Plus,
  Pencil,
  Phone,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  Wrench,
} from "lucide-react";
import { EditorialLayout } from "@/components";
import {
  createStudioArticle,
  createStudioCategory,
  deleteStudioCategory,
  readStudioArticles,
  readStudioCategories,
  readHomepageSettings,
  renameStudioCategory,
  saveStudioArticles,
  saveStudioCategories,
  saveHomepageSettings,
  DEFAULT_STUDIO_ADS,
  STUDIO_CHANGE_EVENT,
  getStudioArticleLifecycle,
  type StudioArticleLifecycle,
  type HomepageSettings,
  type StudioAd,
  type StudioArticle,
  type StudioCategory,
} from "@/features/editorial/studio";
import {
  getEditorialStudioState,
  runEditorialBulkAction,
  type EditorialBulkAction,
  saveEditorialArticle,
  removeEditorialCategory,
  saveEditorialCategory,
  saveEditorialHomepage,
} from "@/features/editorial/server";
import { SERVICE_CATALOG } from "@/features/services/serviceCatalog";
import { listAdminServiceRequests, updateAdminServiceRequest } from "@/features/service-requests";
import { getAdminAccess } from "@/features/auth/server";
import { useAuth } from "@/features/auth";

export const Route = createFileRoute("/admin")({
  beforeLoad: async ({ location }) => {
    const { user, isAdmin } = await getAdminAccess();
    if (!user || !isAdmin) throw redirect({ to: "/admin-login" });
    return { user };
  },
  component: AdminStudioPage,
});

type Workspace = "website" | "portal";
type AdminView =
  "overview" | "homepage" | "articles" | "categories" | "services" | "requests" | "plugins";

function AdminStudioPage() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [workspace, setWorkspace] = useState<Workspace>("website");
  const [view, setView] = useState<AdminView>("overview");
  const [articles, setArticles] = useState<StudioArticle[]>([]);
  const [categories, setCategories] = useState<StudioCategory[]>([]);
  const [homepage, setHomepage] = useState({
    settings: readHomepageSettings(),
    ads: DEFAULT_STUDIO_ADS,
  });

  const selectWorkspace = (nextWorkspace: Workspace) => {
    setWorkspace(nextWorkspace);
    setView("overview");
  };

  const reload = async () => {
    setArticles(readStudioArticles());
    setCategories(readStudioCategories());
    try {
      const remote = await getEditorialStudioState();
      const remoteSlugs = new Set(remote.articles.map((article) => article.slug));
      setArticles([
        ...remote.articles,
        ...readStudioArticles().filter((article) => !remoteSlugs.has(article.slug)),
      ]);
      setCategories(remote.categories);
      setHomepage({ settings: remote.settings, ads: remote.ads });
    } catch {
      // Local fallback keeps the studio usable before the Cloudflare binding is configured.
    }
  };

  useEffect(() => {
    void reload();
    window.addEventListener(STUDIO_CHANGE_EVENT, reload);
    return () => window.removeEventListener(STUDIO_CHANGE_EVENT, reload);
  }, []);

  const workspaceLabel = workspace === "website" ? "Website" : "Service Portal";

  return (
    <EditorialLayout>
      <div className="min-h-[calc(100vh-12rem)] bg-[#f8f7fb]">
        <section className="border-b border-[#e7e1f1] bg-[#21142f] px-4 py-8 text-white sm:px-6 sm:py-10">
          <div className="mx-auto max-w-[1240px]">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div>
                <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#d2b8ff]">
                  <ShieldCheck className="h-3.5 w-3.5" /> Admin Studio
                </p>
                <h1 className="mt-2 text-3xl font-black tracking-[-0.05em] sm:text-5xl">
                  Control the {workspaceLabel.toLowerCase()}.
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-6 text-white/65">
                  Publish editorial content, manage the taxonomy, and keep the NairaLeap website and
                  service portal organized from one focused workspace.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white/75">
                  <LockKeyhole className="h-3.5 w-3.5 text-[#d2b8ff]" /> Admin access enabled
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await signOut();
                    await navigate({ to: "/admin-login", replace: true });
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs font-bold text-white/80 transition hover:bg-white/10"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign out
                </button>
              </div>
            </div>
            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => selectWorkspace("website")}
                className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${workspace === "website" ? "border-[#c8a7ff] bg-[#7a2ce2]/25" : "border-white/10 bg-white/5 hover:bg-white/10"}`}
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10">
                  <Globe2 className="h-5 w-5" />
                </span>
                <span>
                  <strong className="block text-sm">Website</strong>
                  <span className="text-xs text-white/55">Articles, categories and publishing</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => selectWorkspace("portal")}
                className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${workspace === "portal" ? "border-[#c8a7ff] bg-[#7a2ce2]/25" : "border-white/10 bg-white/5 hover:bg-white/10"}`}
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10">
                  <Store className="h-5 w-5" />
                </span>
                <span>
                  <strong className="block text-sm">Service Portal</strong>
                  <span className="text-xs text-white/55">Services, requests and integrations</span>
                </span>
              </button>
            </div>
          </div>
        </section>

        <div className="mx-auto grid max-w-[1240px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[220px_1fr]">
          <AdminSidebar
            workspace={workspace}
            view={view}
            onNavigate={setView}
            onWorkspaceChange={selectWorkspace}
          />

          <main>
            {view === "overview" && workspace === "website" && (
              <Overview
                workspace={workspace}
                articles={articles}
                categories={categories}
                onView={setView}
              />
            )}
            {view === "homepage" && workspace === "website" && (
              <HomepageStudio categories={categories} homepage={homepage} onSaved={setHomepage} />
            )}
            {view === "articles" && (
              <ArticleStudio articles={articles} categories={categories} onSaved={reload} />
            )}
            {view === "categories" && <CategoryStudio categories={categories} onChanged={reload} />}
            {view === "overview" && workspace === "portal" && <PortalOverview onView={setView} />}
            {view === "services" && <PortalServices />}
            {view === "requests" && <PortalRequests />}
            {view === "plugins" && <PluginStudio workspace={workspace} />}
          </main>
        </div>
      </div>
    </EditorialLayout>
  );
}

function AdminSidebar({
  workspace,
  view,
  onNavigate,
  onWorkspaceChange,
}: {
  workspace: Workspace;
  view: AdminView;
  onNavigate: (view: AdminView) => void;
  onWorkspaceChange: (workspace: Workspace) => void;
}) {
  const group = (
    title: string,
    groupWorkspace: Workspace,
    items: { id: AdminView; label: string; icon: typeof LayoutDashboard }[],
  ) => (
    <div className="mb-4 last:mb-0">
      <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#a29caf]">
        {title}
      </p>
      {items.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => {
            onWorkspaceChange(groupWorkspace);
            onNavigate(id);
          }}
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold transition ${view === id && ((workspace === "website" && ["overview", "homepage", "articles", "categories"].includes(id)) || (workspace === "portal" && ["overview", "services", "requests"].includes(id)) || id === "plugins") ? "bg-[#f2ebff] text-[#6f23dd]" : "text-[#6f6f82] hover:bg-[#faf8ff]"}`}
        >
          <Icon className="h-4 w-4" /> {label}
        </button>
      ))}
    </div>
  );

  return (
    <aside className="h-fit rounded-2xl border border-[#e8e1f1] bg-white p-3 shadow-[0_8px_24px_rgba(43,25,79,0.05)]">
      {group("Website", "website", [
        { id: "overview", label: "Overview", icon: LayoutDashboard },
        { id: "homepage", label: "Homepage", icon: Globe2 },
        { id: "articles", label: "Articles", icon: BookOpen },
        { id: "categories", label: "Categories", icon: FolderTree },
      ])}
      {group("Services portal", "portal", [
        { id: "overview", label: "Portal overview", icon: Store },
        { id: "services", label: "Service catalog", icon: Wrench },
        { id: "requests", label: "Request queue", icon: ClipboardList },
      ])}
      {group("System", workspace, [{ id: "plugins", label: "Plugins & setup", icon: Settings2 }])}
    </aside>
  );
}

function PortalOverview({ onView }: { onView: (view: AdminView) => void }) {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
          Service Portal workspace
        </p>
        <h2 className="mt-2 text-2xl font-black text-[#262638]">Operate the service side.</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#77778a]">
          Manage the live service catalog, jump into customer request operations, and keep portal
          integrations separate from editorial publishing.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric label="Available services" value={SERVICE_CATALOG.length} icon={Store} />
        <Metric label="Portal destinations" value="3" icon={ExternalLink} />
        <Metric label="Gateway status" value="Pending" icon={Settings2} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <ActionCard
          icon={Wrench}
          title="Review service catalog"
          description="Inspect every service currently exposed on the public portal and jump to its live landing page."
          action="Open service catalog"
          onClick={() => onView("services")}
        />
        <ActionCard
          icon={ClipboardList}
          title="Open request operations"
          description="The customer request queue remains protected by Supabase Auth. Open it in the authenticated workspace when configured."
          action="Open request workspace"
          onClick={() => {
            window.location.href = "/requests";
          }}
        />
      </div>
    </div>
  );
}

function PortalServices() {
  return (
    <section className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
            Service Portal workspace
          </p>
          <h2 className="mt-2 text-2xl font-black text-[#262638]">Service catalog</h2>
          <p className="mt-2 text-sm text-[#77778a]">
            The catalog is the source of truth for the public portal cards and service landing
            pages.
          </p>
        </div>
        <Link
          to="/services"
          className="inline-flex items-center gap-2 rounded-xl border border-[#e5dafa] px-3 py-2 text-xs font-bold text-[#6f23dd]"
        >
          <ExternalLink className="h-3.5 w-3.5" /> View portal
        </Link>
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {SERVICE_CATALOG.map((service) => {
          const Icon = service.icon;
          return (
            <Link
              key={service.id}
              to="/services/$service"
              params={{ service: service.id }}
              className="flex items-start gap-3 rounded-xl border border-[#eeeaf6] p-4 transition hover:-translate-y-0.5 hover:border-[#d8c9f3] hover:bg-[#fbf9ff]"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f2ebff] text-[#7a2ce2]">
                <Icon className="h-4 w-4" />
              </span>
              <span>
                <strong className="block text-sm text-[#262638]">{service.title}</strong>
                <span className="mt-1 block text-xs leading-5 text-[#77778a]">
                  {service.shortDescription}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function PortalRequests() {
  type AdminRequest = Awaited<ReturnType<typeof listAdminServiceRequests>>["requests"][number];
  const [requests, setRequests] = useState<AdminRequest[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadRequests = async (isRefresh = false) => {
    setError("");
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await listAdminServiceRequests();
      setRequests(result.requests);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We could not load the request queue.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadRequests();
  }, []);

  const updateStatus = async (requestId: string, status: AdminRequest["status"]) => {
    setUpdatingId(requestId);
    setError("");
    try {
      await updateAdminServiceRequest({ data: { requestId, status } });
      setRequests((current) =>
        current.map((request) =>
          request.id === requestId
            ? { ...request, status, updated_at: new Date().toISOString() }
            : request,
        ),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We could not update this request.");
    } finally {
      setUpdatingId(null);
    }
  };

  const visibleRequests = useMemo(() => {
    const filtered = requests.filter((request) => {
      const payload = request.submitted_payload as Record<string, unknown>;
      const haystack = [
        request.id,
        request.user_id,
        request.service_id,
        request.status,
        ...Object.values(payload).map((value) => String(value)),
      ]
        .join(" ")
        .toLowerCase();
      return (
        (statusFilter === "all" || request.status === statusFilter) &&
        (serviceFilter === "all" || request.service_id === serviceFilter) &&
        haystack.includes(query.trim().toLowerCase())
      );
    });

    return [...filtered].sort((left, right) => {
      const leftPayload = left.submitted_payload as Record<string, unknown>;
      const rightPayload = right.submitted_payload as Record<string, unknown>;
      const leftName = String(leftPayload.contactName ?? "Customer");
      const rightName = String(rightPayload.contactName ?? "Customer");

      if (sortBy === "oldest") {
        return left.created_at.localeCompare(right.created_at);
      }
      if (sortBy === "customer-asc") {
        return leftName.localeCompare(rightName);
      }
      if (sortBy === "customer-desc") {
        return rightName.localeCompare(leftName);
      }
      if (sortBy === "status") {
        return (
          left.status.localeCompare(right.status) || right.created_at.localeCompare(left.created_at)
        );
      }
      return right.created_at.localeCompare(left.created_at);
    });
  }, [query, requests, serviceFilter, sortBy, statusFilter]);

  const exportCsv = () => {
    const payloadKeys = Array.from(
      new Set(
        requests.flatMap((request) =>
          Object.keys(request.submitted_payload as Record<string, unknown>),
        ),
      ),
    );
    const headers = [
      "request_id",
      "customer_id",
      "service_id",
      "status",
      "source",
      "created_at",
      "updated_at",
      ...payloadKeys,
    ];
    const csvValue = (value: unknown) => {
      const text = value == null ? "" : typeof value === "string" ? value : JSON.stringify(value);
      return `"${text.replaceAll('"', '""')}"`;
    };
    const rows = requests.map((request) => {
      const payload = request.submitted_payload as Record<string, unknown>;
      return [
        request.id,
        request.user_id,
        request.service_id,
        request.status,
        request.source,
        request.created_at,
        request.updated_at,
        ...payloadKeys.map((key) => payload[key]),
      ]
        .map(csvValue)
        .join(",");
    });
    const blob = new Blob([[headers.map(csvValue).join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `nairaleap-customer-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-5">
      <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
              Service Portal workspace
            </p>
            <h2 className="mt-2 text-2xl font-black text-[#262638]">Customer request queue</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#77778a]">
              Review onboarding answers submitted from the customer workspace, update follow-up
              status, and export a CSV for your operations team.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadRequests(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-[#e5dafa] px-3 py-2 text-xs font-bold text-[#6f23dd] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={requests.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[#7a2ce2] px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>
        </div>
        <div className="mt-6 grid gap-3 md:grid-cols-[minmax(16rem,1fr)_12rem_12rem_12rem]">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#9a95a8]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search customer, request or details"
              className="studio-input pl-9"
            />
          </label>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="studio-input"
          >
            <option value="all">All statuses</option>
            <option value="submitted">Submitted</option>
            <option value="in_review">In review</option>
            <option value="resolved">Resolved</option>
            <option value="rejected">Needs attention</option>
          </select>
          <select
            value={serviceFilter}
            onChange={(event) => setServiceFilter(event.target.value)}
            className="studio-input"
            aria-label="Filter by service"
          >
            <option value="all">All services</option>
            {SERVICE_CATALOG.map((service) => (
              <option key={service.id} value={service.id}>
                {service.title}
              </option>
            ))}
          </select>
          <select
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value)}
            className="studio-input"
            aria-label="Sort customer requests"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="customer-asc">Customer A–Z</option>
            <option value="customer-desc">Customer Z–A</option>
            <option value="status">Status</option>
          </select>
        </div>
        <p className="mt-3 text-xs text-[#858598]">
          Showing {visibleRequests.length} of {requests.length} customer requests
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#f1c5c5] bg-[#fff5f5] p-4 text-xs font-semibold text-[#a33a3a]"
        >
          {error}
        </div>
      )}
      {loading ? (
        <div className="rounded-2xl border border-[#e8e1f1] bg-white p-8 text-sm text-[#77778a]">
          Loading customer requests…
        </div>
      ) : visibleRequests.length === 0 ? (
        <div className="rounded-2xl border border-[#e8e1f1] bg-white p-8 text-center text-sm text-[#77778a]">
          {requests.length === 0
            ? "No customer requests are available for this admin account."
            : "No requests match the current filters."}
        </div>
      ) : (
        visibleRequests.map((request) => {
          const payload = request.submitted_payload as Record<string, unknown>;
          const service = SERVICE_CATALOG.find((item) => item.id === request.service_id);
          const email = typeof payload.contactEmail === "string" ? payload.contactEmail : "";
          const phone = typeof payload.contactPhone === "string" ? payload.contactPhone : "";
          const name = typeof payload.contactName === "string" ? payload.contactName : "Customer";
          return (
            <article
              key={request.id}
              className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-6"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
                    {service?.title ?? request.service_id}
                  </p>
                  <h3 className="mt-1 text-lg font-black text-[#262638]">{name}</h3>
                  <p className="mt-1 text-xs text-[#858598]">
                    Request {request.id.slice(0, 8)} · Customer {request.user_id.slice(0, 8)} ·
                    Submitted {new Date(request.created_at).toLocaleString()}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold">
                    {email && (
                      <a
                        href={`mailto:${email}`}
                        className="inline-flex items-center gap-1.5 text-[#6f23dd] hover:underline"
                      >
                        <Mail className="h-3.5 w-3.5" /> {email}
                      </a>
                    )}
                    {phone && (
                      <a
                        href={`tel:${phone}`}
                        className="inline-flex items-center gap-1.5 text-[#6f23dd] hover:underline"
                      >
                        <Phone className="h-3.5 w-3.5" /> {phone}
                      </a>
                    )}
                  </div>
                </div>
                <label className="grid gap-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#858598]">
                  Follow-up status
                  <select
                    value={request.status}
                    disabled={updatingId === request.id}
                    onChange={(event) =>
                      void updateStatus(request.id, event.target.value as AdminRequest["status"])
                    }
                    className="studio-input min-w-40 text-xs normal-case tracking-normal"
                  >
                    <option value="submitted">Submitted</option>
                    <option value="in_review">In review</option>
                    <option value="resolved">Resolved</option>
                    <option value="rejected">Needs attention</option>
                  </select>
                </label>
              </div>
              <div className="mt-5 grid gap-3 border-t border-[#f0ebf6] pt-4 sm:grid-cols-2">
                {Object.entries(payload).map(([key, value]) => (
                  <div key={key} className="rounded-xl bg-[#fbf9ff] p-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#9292a4]">
                      {key
                        .replace(/[A-Z]/g, (letter) => ` ${letter}`)
                        .replace(/^./, (letter) => letter.toUpperCase())}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-[#4f4f61]">
                      {typeof value === "string" ? value : JSON.stringify(value)}
                    </p>
                  </div>
                ))}
              </div>
            </article>
          );
        })
      )}
    </section>
  );
}

function Overview({
  workspace,
  articles,
  categories,
  onView,
}: {
  workspace: Workspace;
  articles: StudioArticle[];
  categories: StudioCategory[];
  onView: (view: AdminView) => void;
}) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric
          label="Published articles"
          value={
            articles.filter((article) => getStudioArticleLifecycle(article) === "published").length
          }
          icon={BookOpen}
        />
        <Metric label="Available categories" value={categories.length} icon={FolderTree} />
        <Metric
          label="Active workspace"
          value={workspace === "website" ? "Website" : "Portal"}
          icon={workspace === "website" ? Globe2 : Store}
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <ActionCard
          icon={Globe2}
          title="Shape the homepage"
          description="Choose the latest-story taxonomy and control the final carousel taxonomy and item limit."
          action="Open homepage controls"
          onClick={() => onView("homepage")}
        />
        <ActionCard
          icon={Plus}
          title="Publish a new article"
          description="Create a headline, excerpt, body, category and tags, then publish it to this studio workspace."
          action="Open article studio"
          onClick={() => onView("articles")}
        />
        <ActionCard
          icon={FolderTree}
          title="Build the taxonomy"
          description="Start from the imported Naira & Kubo category hierarchy and add new parent or child categories."
          action="Manage categories"
          onClick={() => onView("categories")}
        />
      </div>
      <div className="rounded-2xl border border-[#eadffb] bg-[#fbf9ff] p-5">
        <p className="flex items-center gap-2 text-xs font-bold text-[#6f23dd]">
          <ShieldCheck className="h-4 w-4" /> Studio readiness
        </p>
        <p className="mt-2 text-sm leading-6 text-[#66667a]">
          The studio is connected to the shared editorial store. Published articles, ticker
          settings, advert slots, and studio taxonomy changes are available to the public site after
          save.
        </p>
      </div>
    </div>
  );
}

function HomepageStudio({
  categories,
  homepage,
  onSaved,
}: {
  categories: StudioCategory[];
  homepage: { settings: HomepageSettings; ads: StudioAd[] };
  onSaved: (homepage: { settings: HomepageSettings; ads: StudioAd[] }) => void;
}) {
  const [settings, setSettings] = useState<HomepageSettings>(homepage.settings);
  const [ads, setAds] = useState<StudioAd[]>(homepage.ads);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const taxonomyOptions = useMemo(
    () => ["all", ...Array.from(new Set(categories.map((category) => category.name)))],
    [categories],
  );
  useEffect(() => {
    setSettings(homepage.settings);
    setAds(homepage.ads);
  }, [homepage]);
  const selectClassName =
    "mt-2 w-full rounded-xl border border-[#e8e1f1] bg-white px-3 py-3 text-sm text-[#333346] outline-none transition focus:border-[#9b63e8] focus:ring-2 focus:ring-[#eadcff]";
  const updateAd = (slot: StudioAd["slot"], patch: Partial<StudioAd>) =>
    setAds((current) => current.map((ad) => (ad.slot === slot ? { ...ad, ...patch } : ad)));
  const readImage = (slot: StudioAd["slot"], event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) return setMessage("Choose an image file for the advert.");
    if (file.size > 750_000)
      return setMessage("Choose an advert image smaller than 750 KB, or paste a hosted image URL.");
    const reader = new FileReader();
    reader.onload = () => {
      updateAd(slot, { imageUrl: String(reader.result) });
      setMessage("");
    };
    reader.readAsDataURL(file);
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = {
      settings: {
        ...settings,
        primaryTickerLabel: settings.primaryTickerLabel.trim() || "Latest",
        carouselLimit: Math.max(3, Math.min(5000, Math.round(Number(settings.carouselLimit) || 5))),
      },
      ads,
    };
    try {
      const result = await saveEditorialHomepage({ data: next });
      onSaved(result);
      setSettings(result.settings);
      setAds(result.ads);
      setSaved(true);
      setMessage("Homepage controls saved to the shared Cloudflare editorial store.");
    } catch (caught) {
      saveHomepageSettings(next.settings);
      setSettings(next.settings);
      setAds(next.ads);
      onSaved(next);
      setSaved(true);
      setMessage(
        caught instanceof Error
          ? `${caught.message} Local preview saved instead.`
          : "Saved locally for preview.",
      );
    }
  };
  return (
    <form onSubmit={save} className="space-y-6">
      <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
          Website / Homepage
        </p>
        <h2 className="mt-2 text-2xl font-black text-[#262638]">Homepage presentation controls</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#77778a]">
          Changes publish to the shared editorial store so the public homepage, archive, and article
          pages stay in sync.
        </p>
      </div>
      <section className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
          First ticker
        </p>
        <h3 className="mt-2 text-lg font-extrabold text-[#262638]">
          Ticker label and story taxonomy
        </h3>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-bold text-[#4c4c60]">
            Ticker label
            <input
              value={settings.primaryTickerLabel}
              onChange={(event) =>
                setSettings((current) => ({ ...current, primaryTickerLabel: event.target.value }))
              }
              className={selectClassName}
              placeholder="Latest"
            />
          </label>
          <label className="block text-xs font-bold text-[#4c4c60]">
            Story taxonomy
            <select
              value={settings.secondaryTickerTaxonomy}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  secondaryTickerTaxonomy: event.target.value,
                }))
              }
              className={selectClassName}
            >
              {taxonomyOptions.map((taxonomy) => (
                <option key={taxonomy} value={taxonomy}>
                  {taxonomy === "all" ? "All taxonomies" : taxonomy}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
      <section className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
          Advert spaces
        </p>
        <h3 className="mt-2 text-lg font-extrabold text-[#262638]">
          Manage both homepage placements
        </h3>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {ads.map((ad) => (
            <div key={ad.slot} className="rounded-2xl border border-[#eeeaf6] bg-[#fcfbff] p-4">
              <div className="flex items-center justify-between gap-3">
                <strong className="text-sm text-[#262638]">
                  {ad.slot === "top" ? "Top advert space" : "Bottom advert space"}
                </strong>
                <label className="flex items-center gap-2 text-xs font-semibold text-[#6f6f82]">
                  <input
                    type="checkbox"
                    checked={ad.enabled}
                    onChange={(event) => updateAd(ad.slot, { enabled: event.target.checked })}
                  />{" "}
                  Enabled
                </label>
              </div>
              <input
                value={ad.label}
                onChange={(event) => updateAd(ad.slot, { label: event.target.value })}
                className={selectClassName}
                placeholder="Advertisement"
                aria-label={`${ad.slot} advert label`}
              />
              <input
                value={ad.imageUrl.startsWith("data:") ? "" : ad.imageUrl}
                onChange={(event) => updateAd(ad.slot, { imageUrl: event.target.value })}
                className={selectClassName}
                placeholder="Paste image URL or upload below"
                aria-label={`${ad.slot} advert image URL`}
              />
              <input
                type="file"
                accept="image/*"
                onChange={(event) => readImage(ad.slot, event)}
                className="mt-2 block w-full text-xs text-[#6f6f82] file:mr-3 file:rounded-lg file:border-0 file:bg-[#f2ebff] file:px-3 file:py-2 file:text-xs file:font-bold file:text-[#6f23dd]"
                aria-label={`Upload ${ad.slot} advert`}
              />
              <input
                value={ad.clickUrl}
                onChange={(event) => updateAd(ad.slot, { clickUrl: event.target.value })}
                className={selectClassName}
                placeholder="Optional click-through URL"
                aria-label={`${ad.slot} advert click URL`}
              />
              <input
                value={ad.altText}
                onChange={(event) => updateAd(ad.slot, { altText: event.target.value })}
                className={selectClassName}
                placeholder="Accessible image description"
                aria-label={`${ad.slot} advert alt text`}
              />
              {ad.imageUrl && (
                <img
                  src={ad.imageUrl}
                  alt="Advert preview"
                  className="mt-3 h-24 w-full rounded-lg object-contain"
                />
              )}
            </div>
          ))}
        </div>
      </section>
      <section className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
          Final parallel grid carousel
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
          <label className="block text-xs font-bold text-[#4c4c60]">
            Carousel taxonomy
            <select
              value={settings.carouselTaxonomy}
              onChange={(event) =>
                setSettings((current) => ({ ...current, carouselTaxonomy: event.target.value }))
              }
              className={selectClassName}
            >
              {taxonomyOptions.map((taxonomy) => (
                <option key={taxonomy} value={taxonomy}>
                  {taxonomy === "all" ? "All taxonomies" : taxonomy}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-bold text-[#4c4c60]">
            Story limit
            <input
              type="number"
              min={3}
              max={5000}
              step={1}
              value={settings.carouselLimit}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  carouselLimit: Number(event.target.value),
                }))
              }
              className={selectClassName}
            />
          </label>
        </div>
      </section>
      {message && (
        <p className="rounded-xl bg-[#f8f3ff] px-4 py-3 text-xs font-semibold text-[#6f23dd]">
          {message}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#eadffb] bg-[#fbf9ff] p-4">
        <p className="text-xs text-[#66667a]">
          Upload a small banner or paste a hosted image URL. The public homepage uses these exact
          two slots.
        </p>
        <button
          type="submit"
          data-testid="save-homepage-settings"
          className="inline-flex items-center gap-2 rounded-xl bg-[#7a2ce2] px-4 py-3 text-xs font-bold text-white"
        >
          <Save className="h-4 w-4" /> Save homepage controls
        </button>
        {saved && <span className="text-xs font-bold text-[#2f8a5b]">Saved</span>}
      </div>
    </form>
  );
}

function Metric({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  icon: typeof BookOpen;
}) {
  return (
    <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)]">
      <Icon className="h-5 w-5 text-[#7a2ce2]" />
      <p className="mt-5 text-2xl font-black text-[#262638]">{value}</p>
      <p className="mt-1 text-xs text-[#858598]">{label}</p>
    </div>
  );
}

function ActionCard({
  icon: Icon,
  title,
  description,
  action,
  onClick,
}: {
  icon: typeof Plus;
  title: string;
  description: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)]">
      <Icon className="h-5 w-5 text-[#7a2ce2]" />
      <h2 className="mt-5 text-lg font-extrabold text-[#262638]">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-[#74748a]">{description}</p>
      <button
        type="button"
        onClick={onClick}
        className="mt-5 inline-flex items-center gap-2 text-xs font-bold text-[#7a2ce2]"
      >
        {action}
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

function CategoryPicker({
  categories,
  values,
  onChange,
}: {
  categories: StudioCategory[];
  values: number[];
  onChange: (categoryIds: number[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const roots = useMemo(() => categories.filter((category) => category.parent === 0), [categories]);
  const selectedCategories = values
    .map((id) => categories.find((category) => category.id === id))
    .filter((category): category is StudioCategory => Boolean(category));

  const childrenOf = (parentId: number) =>
    categories.filter((category) => category.parent === parentId);

  const toggleExpanded = (categoryId: number) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  const expandSelectedPath = () => {
    const next = new Set<number>();
    selectedCategories.forEach((selectedCategory) => {
      let current: StudioCategory | undefined = selectedCategory;
      while (current && current.parent !== 0) {
        next.add(current.parent);
        current = categories.find((category) => category.id === current?.parent);
      }
    });
    setExpandedIds(next);
  };

  const toggleSelected = (categoryId: number) => {
    const next = values.includes(categoryId)
      ? values.filter((id) => id !== categoryId)
      : [...values, categoryId];
    onChange(next);
  };

  const selectedLabel = selectedCategories.length
    ? selectedCategories.length === 1
      ? selectedCategories[0].path.join(" / ")
      : `${selectedCategories.length} categories selected`
    : "Choose one or more categories";

  const renderCategory = (category: StudioCategory, depth: number): ReactNode => {
    const children = childrenOf(category.id);
    const hasChildren = children.length > 0;
    const expanded = expandedIds.has(category.id);
    const selected = values.includes(category.id);

    return (
      <div key={category.id}>
        <div
          className={`flex items-center gap-1 rounded-lg px-2 py-1.5 transition ${selected ? "bg-[#f2ebff]" : "hover:bg-[#faf8ff]"}`}
          style={{ paddingLeft: `${8 + depth * 18}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggleExpanded(category.id)}
              aria-label={`${expanded ? "Collapse" : "Expand"} ${category.name}`}
              aria-expanded={expanded}
              className="rounded-md p-1 text-[#7a2ce2] hover:bg-[#ece1ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a879e9]"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-90" : ""}`}
              />
            </button>
          ) : (
            <span className="w-6" aria-hidden="true" />
          )}
          <button
            type="button"
            role="option"
            aria-selected={selected}
            onClick={() => toggleSelected(category.id)}
            className={`flex min-w-0 flex-1 items-center gap-2 text-left text-xs ${selected ? "font-extrabold text-[#6f23dd]" : "font-semibold text-[#4d4d60]"}`}
          >
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${selected ? "border-[#7a2ce2] bg-[#7a2ce2] text-white" : "border-[#cfc4dc] bg-white"}`}
              aria-hidden="true"
            >
              {selected && <CheckCircle2 className="h-3.5 w-3.5" />}
            </span>
            <span className="min-w-0 truncate">{category.name}</span>
          </button>
        </div>
        {hasChildren && expanded && (
          <div>{children.map((child) => renderCategory(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          if (!open) expandSelectedPath();
          setOpen((current) => !current);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="studio-input flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="min-w-0 truncate">{selectedLabel}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#7a2ce2] transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="Article categories"
          aria-multiselectable="true"
          className="absolute z-20 mt-2 max-h-80 w-full overflow-y-auto rounded-xl border border-[#e5dff0] bg-white p-2 shadow-[0_16px_35px_rgba(43,25,79,0.14)]"
        >
          <div className="flex items-center justify-between gap-3 px-2 pb-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9a91a8]">
              Browse categories
            </p>
            <span className="text-[10px] font-bold text-[#7a2ce2]">
              {selectedCategories.length} selected
            </span>
          </div>
          {roots.map((root) => renderCategory(root, 0))}
        </div>
      )}
    </div>
  );
}

const ARCHIVE_PAGE_SIZE = 10;

function ArticleStudio({
  articles,
  categories,
  onSaved,
}: {
  articles: StudioArticle[];
  categories: StudioCategory[];
  onSaved: () => void;
}) {
  const roots = useMemo(() => categories.filter((category) => category.parent === 0), [categories]);
  const [tagOptions, setTagOptions] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [lifecycleFilter, setLifecycleFilter] = useState<"all" | StudioArticleLifecycle>("all");
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkCategoryId, setBulkCategoryId] = useState<number | "">("");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [categoryIds, setCategoryIds] = useState<number[]>(roots[0] ? [roots[0].id] : []);
  const [excerpt, setExcerpt] = useState("");
  const [content, setContent] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState("");
  const [image, setImage] = useState("");
  const [imageName, setImageName] = useState("");
  const [author, setAuthor] = useState("NairaLeap Editorial");
  const [status, setStatus] = useState<StudioArticle["status"]>("draft");
  const [publishAt, setPublishAt] = useState("");
  const [message, setMessage] = useState("");
  const selectedCategories = categoryIds
    .map((id) => categories.find((category) => category.id === id))
    .filter((category): category is StudioCategory => Boolean(category));
  const selectedCategory = selectedCategories[0] ?? roots[0];
  // The archive is the single place an admin finds anything they posted, so it lists every
  // lifecycle state. The old version dropped anything that was not draft/scheduled, which is
  // exactly why a published article vanished from the portal.
  const filteredArticles = useMemo(
    () =>
      articles.filter((article) => {
        const lifecycle = getStudioArticleLifecycle(article);
        const matchesStatus = lifecycleFilter === "all" || lifecycle === lifecycleFilter;
        const needle = query.trim().toLowerCase();
        const matchesQuery =
          !needle ||
          [article.title, article.category, article.author, ...article.tags].some((value) =>
            value.toLowerCase().includes(needle),
          );
        return matchesStatus && matchesQuery;
      }),
    [articles, query, lifecycleFilter],
  );
  // The archive is paginated 10 at a time so the admin can page through the whole archive
  // instead of scrolling a 500-row list. The page is clamped rather than trusted, because a
  // bulk action or a filter change can shrink the result set under the current page.
  const pageCount = Math.max(1, Math.ceil(filteredArticles.length / ARCHIVE_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pagedArticles = useMemo(
    () =>
      filteredArticles.slice(
        (currentPage - 1) * ARCHIVE_PAGE_SIZE,
        currentPage * ARCHIVE_PAGE_SIZE,
      ),
    [filteredArticles, currentPage],
  );
  const pageStart = filteredArticles.length === 0 ? 0 : (currentPage - 1) * ARCHIVE_PAGE_SIZE + 1;
  const pageEnd = Math.min(currentPage * ARCHIVE_PAGE_SIZE, filteredArticles.length);
  // A new filter or search always starts at page 1, otherwise the admin lands on an empty page.
  useEffect(() => {
    setPage(1);
  }, [lifecycleFilter, query]);
  // If a bulk action shrinks the archive under the current page, pull the stored page back in
  // range so the next "Next"/"Prev" click moves from what the admin is actually looking at.
  useEffect(() => {
    setPage((current) => (current > pageCount ? pageCount : current));
  }, [pageCount]);
  const lifecycleCounts = useMemo(() => {
    const counts: Record<"all" | StudioArticleLifecycle, number> = {
      all: articles.length,
      published: 0,
      scheduled: 0,
      draft: 0,
      archived: 0,
      trashed: 0,
    };
    for (const article of articles) counts[getStudioArticleLifecycle(article)] += 1;
    return counts;
  }, [articles]);
  const allFilteredSelected =
    filteredArticles.length > 0 &&
    filteredArticles.every((article) => selectedSlugs.includes(article.slug));
  const toggleSlug = (slug: string) =>
    setSelectedSlugs((current) =>
      current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug],
    );
  const toggleAllFiltered = () =>
    setSelectedSlugs((current) => {
      const filtered = filteredArticles.map((article) => article.slug);
      if (filtered.every((slug) => current.includes(slug)))
        return current.filter((slug) => !filtered.includes(slug));
      return Array.from(new Set([...current, ...filtered]));
    });
  const runBulk = async (action: EditorialBulkAction, category?: StudioCategory) => {
    if (selectedSlugs.length === 0 || bulkBusy) return;
    if (action === "retag" && !category) {
      setMessage("Choose a category before applying a bulk category change.");
      return;
    }
    if (
      action === "delete" &&
      !window.confirm(
        `Move ${selectedSlugs.length} article(s) to trash? You can restore them later.`,
      )
    )
      return;
    setBulkBusy(true);
    try {
      const result = await runEditorialBulkAction({
        data: {
          action,
          slugs: selectedSlugs,
          ...(action === "retag" && category
            ? { category: { id: category.id, name: category.name, path: category.path } }
            : {}),
        },
      });
      setMessage(
        action === "retag" && category
          ? `${result.updated.length} article(s) moved to “${category.name}”${
              result.skipped.length ? `, ${result.skipped.length} skipped` : ""
            }.`
          : `${result.updated.length} article(s) updated${
              result.skipped.length ? `, ${result.skipped.length} skipped` : ""
            }.`,
      );
      setSelectedSlugs([]);
      onSaved();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Bulk action failed.");
    } finally {
      setBulkBusy(false);
    }
  };
  useEffect(() => {
    let active = true;
    void import("@/data/wordpressEditorial").then(({ EDITORIAL_POSTS }) => {
      if (active)
        setTagOptions(
          Array.from(new Set(EDITORIAL_POSTS.flatMap((post) => post.tags)))
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b))
            .slice(0, 80),
        );
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!selectedId) return;
    const article = articles.find((item) => item.id === selectedId);
    if (!article) return;
    setTitle(article.title);
    setSlug(article.slug);
    setCategoryIds(article.categoryIds?.length ? article.categoryIds : [article.categoryId]);
    setExcerpt(article.excerpt);
    setContent(
      article.content
        .replace(/<br\s*\/?>(\n)?/gi, "\n")
        .replace(/<\/p>\s*<p>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .trim(),
    );
    setSelectedTags(article.tags);
    setImage(article.image ?? "");
    setImageName("");
    setAuthor(article.author);
    setStatus(article.status);
    setPublishAt(article.publishAt ? article.publishAt.slice(0, 16) : "");
    setMessage(
      article.source === "legacy"
        ? "Editing an imported legacy article. Saving creates a managed studio override."
        : "",
    );
  }, [selectedId, articles]);
  const resetEditor = () => {
    setSelectedId(null);
    setTitle("");
    setSlug("");
    setCategoryIds(roots[0] ? [roots[0].id] : []);
    setExcerpt("");
    setContent("");
    setSelectedTags([]);
    setCustomTag("");
    setImage("");
    setImageName("");
    setAuthor("NairaLeap Editorial");
    setStatus("draft");
    setPublishAt("");
    setMessage("New article ready. It will remain a draft until you choose an action.");
  };
  const toggleTag = (tag: string) =>
    setSelectedTags((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag],
    );
  const addCustomTag = () => {
    const cleanTag = customTag.trim();
    if (cleanTag && !selectedTags.includes(cleanTag))
      setSelectedTags((current) => [...current, cleanTag]);
    setCustomTag("");
  };
  const handleImageFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/"))
      return setMessage("Choose an image file for the featured image.");
    if (file.size > 2_000_000) return setMessage("Choose an image smaller than 2 MB.");
    const reader = new FileReader();
    reader.onload = () => {
      setImage(String(reader.result));
      setImageName(file.name);
      setMessage("");
    };
    reader.readAsDataURL(file);
  };
  const save = async (nextStatus: StudioArticle["status"]) => {
    if (!title.trim() || !selectedCategory || selectedCategories.length === 0 || !content.trim()) {
      setMessage("Add a title, at least one category and an article body before saving.");
      return;
    }
    const tags = Array.from(
      new Set([
        ...selectedTags,
        ...customTag
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      ]),
    );
    if (nextStatus === "scheduled" && (!publishAt || Number.isNaN(new Date(publishAt).getTime()))) {
      setMessage("Choose a valid future date and time before scheduling.");
      return;
    }
    const nextPublishAt =
      nextStatus === "scheduled" ? new Date(publishAt).toISOString() : undefined;
    const localArticle = createStudioArticle({
      id: selectedId ?? undefined,
      slug: slug || undefined,
      title,
      category: selectedCategory,
      categories: selectedCategories,
      excerpt: excerpt || content.slice(0, 180),
      content,
      tags,
      image,
      author,
      status: nextStatus,
      publishAt: nextPublishAt,
    });
    try {
      const result = await saveEditorialArticle({
        data: {
          id: selectedId ?? undefined,
          slug: slug || undefined,
          status: nextStatus,
          publishAt: nextPublishAt,
          title,
          category: selectedCategory,
          categories: selectedCategories,
          excerpt: excerpt || content.slice(0, 180),
          content,
          tags,
          image: image || undefined,
          author,
        },
      });
      setSelectedId(result.article.id);
      setStatus(result.article.status);
      setMessage(
        nextStatus === "published"
          ? `Published “${result.article.title}”.`
          : nextStatus === "scheduled"
            ? `Scheduled “${result.article.title}” for ${new Date(nextPublishAt ?? "").toLocaleString()}.`
            : `Draft saved for “${result.article.title}”.`,
      );
    } catch (caught) {
      const remaining = readStudioArticles().filter((article) => article.id !== localArticle.id);
      saveStudioArticles([localArticle, ...remaining]);
      setSelectedId(localArticle.id);
      setStatus(nextStatus);
      setMessage(
        caught instanceof Error
          ? `${caught.message} Local preview saved instead.`
          : "Saved locally for preview.",
      );
    }
    onSaved();
  };
  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
              Website workspace
            </p>
            <h2 className="mt-2 text-2xl font-black text-[#262638]">Article archive</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#77778a]">
              Review imported legacy stories and manage new editorial work without publishing it by
              accident.
            </p>
          </div>
          <button
            type="button"
            onClick={resetEditor}
            className="inline-flex items-center gap-2 rounded-xl bg-[#7a2ce2] px-4 py-3 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" /> New article
          </button>
        </div>
        <div className="mt-6 grid gap-3 md:grid-cols-[1fr_180px]">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[#aaa0b7]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search title, category, author or tag"
              className="studio-input pl-9"
              aria-label="Search articles"
            />
          </label>
          <select
            value={lifecycleFilter}
            onChange={(event) =>
              setLifecycleFilter(event.target.value as "all" | StudioArticleLifecycle)
            }
            className="studio-input"
            aria-label="Filter articles by lifecycle"
          >
            <option value="all">All ({lifecycleCounts.all})</option>
            <option value="published">Published ({lifecycleCounts.published})</option>
            <option value="scheduled">Scheduled ({lifecycleCounts.scheduled})</option>
            <option value="draft">Drafts ({lifecycleCounts.draft})</option>
            <option value="archived">Archived ({lifecycleCounts.archived})</option>
            <option value="trashed">Trash ({lifecycleCounts.trashed})</option>
          </select>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[#eeeaf6] bg-[#fbfaff] px-3 py-2">
          <label className="flex items-center gap-2 text-[11px] font-bold text-[#5b5b70]">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleAllFiltered}
              aria-label="Select all articles in this filter"
              className="h-4 w-4 accent-[#7a2ce2]"
            />
            Select all in filter ({filteredArticles.length})
          </label>
          <span className="text-[11px] text-[#858598]">{selectedSlugs.length} selected</span>
        </div>
        {selectedSlugs.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[#d8c9f3] bg-[#faf7ff] px-3 py-2">
            <span className="text-[11px] font-bold text-[#6f23dd]">Bulk actions</span>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulk("publish")}
              className="rounded-lg bg-[#21804c] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
            >
              Publish
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulk("unpublish")}
              className="rounded-lg bg-[#6f23dd] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
            >
              Move to draft
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulk("archive")}
              className="rounded-lg bg-[#9a6811] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
            >
              Archive
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulk("unarchive")}
              className="rounded-lg border border-[#d8c9f3] bg-white px-3 py-1.5 text-[11px] font-bold text-[#6f23dd] disabled:opacity-50"
            >
              Restore from archive
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulk("delete")}
              className="rounded-lg bg-[#b42318] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
            >
              Delete
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulk("restore")}
              className="rounded-lg border border-[#d8c9f3] bg-white px-3 py-1.5 text-[11px] font-bold text-[#6f23dd] disabled:opacity-50"
            >
              Restore from trash
            </button>
            <span className="ml-2 flex items-center gap-1.5 border-l border-[#d8c9f3] pl-2">
              <select
                value={bulkCategoryId}
                onChange={(event) =>
                  setBulkCategoryId(event.target.value ? Number(event.target.value) : "")
                }
                disabled={bulkBusy}
                aria-label="Category to apply to selected articles"
                className="max-w-[220px] rounded-lg border border-[#d8c9f3] bg-white px-2 py-1.5 text-[11px] font-bold text-[#5b5b70] disabled:opacity-50"
              >
                <option value="">Choose category…</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.path.join(" / ")}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={bulkBusy || bulkCategoryId === ""}
                onClick={() => {
                  const category = categories.find((item) => item.id === bulkCategoryId);
                  if (category) void runBulk("retag", category);
                }}
                className="rounded-lg bg-[#2b4fa8] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
              >
                Apply category
              </button>
            </span>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setSelectedSlugs([])}
              className="ml-auto text-[11px] font-bold text-[#858598] underline"
            >
              Clear
            </button>
          </div>
        ) : null}
        <div className="mt-4 grid gap-2">
          {filteredArticles.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#ddd3ea] px-4 py-6 text-center text-sm text-[#77778a]">
              No articles match this archive filter.
            </p>
          ) : (
            pagedArticles.map((article) => {
              const lifecycle = getStudioArticleLifecycle(article);
              const badge =
                lifecycle === "published"
                  ? "bg-[#eaf8f0] text-[#21804c]"
                  : lifecycle === "scheduled"
                    ? "bg-[#fff5dc] text-[#9a6811]"
                    : lifecycle === "archived"
                      ? "bg-[#f2f2f5] text-[#5b5b70]"
                      : lifecycle === "trashed"
                        ? "bg-[#fdecea] text-[#b42318]"
                        : "bg-[#f1edff] text-[#6f23dd]";
              return (
                <div
                  key={`${article.source ?? "studio"}-${article.id}-${article.slug}`}
                  className={`flex items-center gap-3 rounded-xl border p-3 transition ${selectedId === article.id ? "border-[#a879e9] bg-[#faf7ff]" : "border-[#eeeaf6] hover:border-[#d8c9f3]"}`}
                >
                  <input
                    type="checkbox"
                    checked={selectedSlugs.includes(article.slug)}
                    onChange={() => toggleSlug(article.slug)}
                    aria-label={`Select ${article.title}`}
                    data-cy="archive-row-checkbox"
                    className="h-4 w-4 shrink-0 accent-[#7a2ce2]"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedId(article.id)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                  >
                    <span className="min-w-0">
                      <strong className="block truncate text-sm text-[#262638]">
                        {article.title}
                      </strong>
                      <span className="mt-1 block truncate text-[11px] text-[#858598]">
                        {article.category} ·{" "}
                        {article.source === "legacy"
                          ? "Imported (WordPress)"
                          : `Admin · ${article.author}`}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${badge}`}
                    >
                      {lifecycle}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>
        {filteredArticles.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#eeeaf6] pt-4">
            <span className="text-[11px] text-[#858598]">
              Showing {pageStart}–{pageEnd} of {filteredArticles.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage(1)}
                disabled={currentPage === 1}
                className="rounded-lg border border-[#e2d9f0] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5b5b70] disabled:opacity-40"
              >
                First
              </button>
              <button
                type="button"
                onClick={() => setPage(Math.max(1, currentPage - 1))}
                disabled={currentPage === 1}
                className="rounded-lg border border-[#e2d9f0] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5b5b70] disabled:opacity-40"
              >
                Prev
              </button>
              <span className="px-1 text-[11px] font-bold text-[#5b5b70]">
                Page {currentPage} of {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setPage(Math.min(pageCount, currentPage + 1))}
                disabled={currentPage === pageCount}
                className="rounded-lg border border-[#e2d9f0] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5b5b70] disabled:opacity-40"
              >
                Next
              </button>
              <button
                type="button"
                onClick={() => setPage(pageCount)}
                disabled={currentPage === pageCount}
                className="rounded-lg border border-[#e2d9f0] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5b5b70] disabled:opacity-40"
              >
                Last
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(status);
        }}
        className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
              {selectedId ? "Edit article" : "New article"}
            </p>
            <h3 className="mt-2 text-xl font-black text-[#262638]">
              {selectedId ? "Refine and control publication" : "Draft a new story"}
            </h3>
          </div>
          <span className="rounded-full bg-[#f3effa] px-3 py-1.5 text-[11px] font-bold text-[#6f23dd]">
            Current: {status}
          </span>
        </div>
        <div className="mt-6 grid gap-5">
          <Field label="Headline">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Article headline"
              className="studio-input"
            />
          </Field>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Category">
              <CategoryPicker
                categories={categories}
                values={categoryIds}
                onChange={setCategoryIds}
              />
            </Field>
            <Field label="Author">
              <input
                value={author}
                onChange={(event) => setAuthor(event.target.value)}
                className="studio-input"
              />
            </Field>
          </div>
          <Field label="Excerpt">
            <textarea
              value={excerpt}
              onChange={(event) => setExcerpt(event.target.value)}
              rows={3}
              placeholder="Short summary for cards and metadata"
              className="studio-input"
            />
          </Field>
          <Field label="Article body">
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={12}
              placeholder="Write the article body. Blank lines become paragraphs."
              className="studio-input"
            />
          </Field>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Tags">
              <div className="rounded-xl border border-[#e5dff0] bg-[#fcfbff] p-3">
                <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto">
                  {tagOptions.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`rounded-full border px-2.5 py-1.5 text-[11px] font-semibold ${selectedTags.includes(tag) ? "border-[#7a2ce2] bg-[#7a2ce2] text-white" : "border-[#e4dcef] bg-white text-[#6f6f82]"}`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    value={customTag}
                    onChange={(event) => setCustomTag(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addCustomTag();
                      }
                    }}
                    placeholder="Add a custom tag"
                    className="studio-input"
                  />
                  <button
                    type="button"
                    onClick={addCustomTag}
                    className="rounded-xl border border-[#d9c9f3] px-3 text-xs font-bold text-[#6f23dd]"
                  >
                    Add
                  </button>
                </div>
                {selectedTags.length > 0 && (
                  <p className="mt-2 text-[11px] text-[#6f23dd]">
                    Selected: {selectedTags.join(", ")}
                  </p>
                )}
              </div>
            </Field>
            <Field label="Featured image">
              <div className="space-y-2 rounded-xl border border-[#e5dff0] bg-[#fcfbff] p-3">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageFile}
                  className="block w-full text-xs text-[#6f6f82] file:mr-3 file:rounded-lg file:border-0 file:bg-[#f2ebff] file:px-3 file:py-2 file:text-xs file:font-bold file:text-[#6f23dd]"
                />
                <input
                  value={image.startsWith("data:") ? "" : image}
                  onChange={(event) => {
                    setImage(event.target.value);
                    setImageName("");
                  }}
                  placeholder="Or paste an image URL"
                  className="studio-input"
                />
                {imageName && (
                  <p className="text-[11px] font-semibold text-[#6f23dd]">Selected: {imageName}</p>
                )}
                {image && (
                  <img
                    src={image}
                    alt="Featured image preview"
                    className="h-28 w-full rounded-lg object-cover"
                  />
                )}
              </div>
            </Field>
          </div>
          <div className="grid gap-5 md:grid-cols-[180px_1fr]">
            <Field label="Workflow status">
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as StudioArticle["status"])}
                className="studio-input"
              >
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="published">Published</option>
              </select>
            </Field>
            <Field label="Schedule publish time">
              <input
                type="datetime-local"
                value={publishAt}
                onChange={(event) => setPublishAt(event.target.value)}
                className="studio-input"
                disabled={status !== "scheduled"}
              />
              <span className="mt-1 block text-[11px] text-[#858598]">
                Use your local time. Scheduled articles become public automatically when their time
                is reached.
              </span>
            </Field>
          </div>
        </div>
        {message && (
          <p className="mt-5 rounded-xl bg-[#f8f3ff] px-4 py-3 text-xs font-semibold text-[#6f23dd]">
            {message}
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-[#f0ebf6] pt-5">
          <button
            type="button"
            onClick={() => void save("draft")}
            className="inline-flex items-center gap-2 rounded-xl border border-[#d9c9f3] px-4 py-3 text-xs font-bold text-[#6f23dd]"
          >
            <Save className="h-4 w-4" /> Save draft
          </button>
          <button
            type="button"
            onClick={() => void save("scheduled")}
            className="inline-flex items-center gap-2 rounded-xl border border-[#e8c874] bg-[#fffaf0] px-4 py-3 text-xs font-bold text-[#9a6811]"
          >
            Schedule publish
          </button>
          <button
            type="button"
            onClick={() => void save("published")}
            className="inline-flex items-center gap-2 rounded-xl bg-[#7a2ce2] px-4 py-3 text-xs font-bold text-white"
          >
            <CheckCircle2 className="h-4 w-4" /> Publish now
          </button>
        </div>
      </form>
    </section>
  );
}
function CategoryStudio({
  categories,
  onChanged,
}: {
  categories: StudioCategory[];
  onChanged: () => void;
}) {
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState(0);
  const [message, setMessage] = useState("");
  const grouped = useMemo(
    () => categories.filter((category) => category.parent === 0),
    [categories],
  );
  const addCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setMessage("Enter a category name.");
    if (
      categories.some(
        (category) =>
          category.name.toLowerCase() === name.trim().toLowerCase() && category.parent === parentId,
      )
    )
      return setMessage("That category already exists at this level.");
    const created = createStudioCategory(name, parentId, categories);
    saveStudioCategories([...categories, created]);
    try {
      await saveEditorialCategory({ data: created });
    } catch {
      // Local fallback remains available when the D1 binding is not configured.
    }
    setName("");
    setMessage("Category created in the studio taxonomy.");
    onChanged();
  };
  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
          Website workspace
        </p>
        <h2 className="mt-2 text-2xl font-black text-[#262638]">Category builder</h2>
        <p className="mt-2 text-sm leading-6 text-[#77778a]">
          The imported Naira & Kubo taxonomy is available below. Add a new parent category or nest
          it under an existing one.
        </p>
        <form onSubmit={addCategory} className="mt-6 grid gap-4 md:grid-cols-[1fr_1fr_auto]">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="New category name"
            className="studio-input"
          />
          <select
            value={parentId}
            onChange={(event) => setParentId(Number(event.target.value))}
            className="studio-input"
          >
            <option value={0}>Top-level category</option>
            {categories.map((category) => (
              <option
                key={category.id}
                value={category.id}
              >{`${"— ".repeat(Math.max(0, category.path.length - 1))}${category.name}`}</option>
            ))}
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#7a2ce2] px-4 py-3 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" /> Add
          </button>
        </form>
        {message && <p className="mt-3 text-xs font-semibold text-[#6f23dd]">{message}</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {grouped.map((root) => (
          <CategoryCard
            key={root.id}
            category={root}
            categories={categories}
            onChanged={onChanged}
            onMessage={setMessage}
          />
        ))}
      </div>
    </section>
  );
}

function CategoryCard({
  category,
  categories,
  onChanged,
  onMessage,
}: {
  category: StudioCategory;
  categories: StudioCategory[];
  onChanged: () => void;
  onMessage: (message: string) => void;
}) {
  const children = categories.filter((item) => item.parent === category.id).slice(0, 7);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const canDelete = category.source === "studio" && children.length === 0;

  const saveName = async () => {
    const next = renameStudioCategory(category.id, name, categories);
    if (next === categories) {
      onMessage("Enter a new category name.");
      return;
    }
    saveStudioCategories(next);
    const updated = next.find((item) => item.id === category.id);
    if (updated) {
      try {
        await saveEditorialCategory({ data: updated });
      } catch {
        // Local fallback remains available when the D1 binding is not configured.
      }
    }
    setEditing(false);
    onMessage(`Updated “${name.trim()}” and its category path.`);
    onChanged();
  };

  const remove = async () => {
    if (category.source !== "studio") {
      onMessage(
        "Imported WordPress categories are locked. Create a studio category to manage it here.",
      );
      return;
    }
    if (children.length > 0) {
      onMessage("Move or delete child categories before deleting this parent.");
      return;
    }
    saveStudioCategories(deleteStudioCategory(category.id, categories));
    try {
      await removeEditorialCategory({ data: { id: category.id } });
    } catch {
      // Local fallback remains available when the D1 binding is not configured.
    }
    onMessage(`Deleted “${category.name}”.`);
    onChanged();
  };

  return (
    <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          {editing ? (
            <div className="flex items-center gap-2">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="studio-input max-w-[15rem]"
                aria-label={`Rename ${category.name}`}
              />
              <button
                type="button"
                onClick={saveName}
                className="rounded-lg bg-[#7a2ce2] px-2.5 py-2 text-[10px] font-bold text-white"
              >
                Save
              </button>
            </div>
          ) : (
            <h3 className="font-extrabold text-[#262638]">{category.name}</h3>
          )}
          <p className="mt-1 text-[11px] text-[#9292a4]">
            {category.source === "studio" ? "Created in studio" : "Imported from WordPress"}
          </p>
        </div>
        <span className="rounded-full bg-[#f4efff] px-2 py-1 text-[10px] font-bold text-[#7a2ce2]">
          {category.count} posts
        </span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-[#f0ebf6] pt-3">
        <button
          type="button"
          onClick={() => setEditing((value) => !value)}
          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#6f23dd]"
        >
          <Pencil className="h-3.5 w-3.5" /> Rename
        </button>
        <button
          type="button"
          onClick={remove}
          disabled={!canDelete && category.source !== "studio"}
          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#b04a5a] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </button>
      </div>
      {children.length > 0 && (
        <ul className="mt-4 space-y-2 border-l border-[#e8e1f1] pl-4">
          {children.map((child) => (
            <li key={child.id} className="text-xs text-[#6f6f82]">
              {child.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PluginStudio({ workspace }: { workspace: Workspace }) {
  const plugins = {
    website: [
      {
        title: "WordPress editorial source",
        description:
          "Feeds the local editorial snapshot and can optionally sync public posts from the WordPress REST API.",
        ready: Boolean(import.meta.env.VITE_WORDPRESS_API_URL),
        env: "VITE_WORDPRESS_API_URL",
        link: "/",
        action: "View website",
      },
    ],
    portal: [
      {
        title: "Supabase Auth & Cloudflare D1 requests",
        description:
          "Supabase Auth protects the portal while Cloudflare D1 stores service requests when the NairaLeap Worker binding is present. Admin triage still requires a protected role.",
        ready: Boolean(
          import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        ),
        env: "VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY",
        link: "/services",
        action: "View portal",
      },
    ],
    shared: [
      {
        title: "KeyPay gateway",
        description:
          "Reserved for portal payments and paid website flows. Only the public key belongs in the frontend; gateway pass and secret credentials stay server-side.",
        ready: Boolean(import.meta.env.VITE_KEYPAY_PUBLIC_KEY),
        env: "VITE_KEYPAY_PUBLIC_KEY",
        link: "/services",
        action: "View payment surfaces",
      },
    ],
  };
  return (
    <section className="space-y-5">
      <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
          {workspace === "website" ? "Website" : "Service Portal"} workspace
        </p>
        <h2 className="mt-2 text-2xl font-black text-[#262638]">Plugins & setup</h2>
        <p className="mt-2 text-sm leading-6 text-[#77778a]">
          Configure the website and portal plugins from one place. Values are read at build time
          from the deployment environment; this panel never stores or exposes gateway secrets.
        </p>
      </div>
      <PluginGroup
        title="Website plugins"
        description="Editorial publishing, content source, and public website operations."
        plugins={plugins.website}
        active={workspace === "website"}
      />
      <PluginGroup
        title="Services portal plugins"
        description="Authentication, request persistence, and portal operations."
        plugins={plugins.portal}
        active={workspace === "portal"}
      />
      <PluginGroup
        title="Shared payment plugin"
        description="Available to both workspaces when the merchant gateway is configured."
        plugins={plugins.shared}
        active
      />
    </section>
  );
}

function PluginGroup({
  title,
  description,
  plugins,
  active,
}: {
  title: string;
  description: string;
  plugins: {
    title: string;
    description: string;
    ready: boolean;
    env: string;
    link: string;
    action: string;
  }[];
  active: boolean;
}) {
  return (
    <section
      className={`rounded-2xl border p-5 sm:p-6 ${active ? "border-[#d8c9f3] bg-[#fcfaff]" : "border-[#e8e1f1] bg-white"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-extrabold text-[#262638]">{title}</h3>
          <p className="mt-1 text-sm text-[#77778a]">{description}</p>
        </div>
        {active && (
          <span className="rounded-full bg-[#f2ebff] px-2.5 py-1 text-[10px] font-bold text-[#6f23dd]">
            Active workspace
          </span>
        )}
      </div>
      <div className="mt-4 grid gap-3">
        {plugins.map((plugin) => (
          <PluginCard key={plugin.title} {...plugin} />
        ))}
      </div>
    </section>
  );
}

function PluginCard({
  title,
  description,
  ready,
  env,
  link,
  action,
}: {
  title: string;
  description: string;
  ready: boolean;
  env: string;
  link: string;
  action: string;
}) {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-[#e8e1f1] bg-white p-5 sm:flex-row sm:items-start">
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${ready ? "bg-[#e9f9f0] text-[#16824d]" : "bg-[#fff6df] text-[#a36b00]"}`}
      >
        {ready ? <CheckCircle2 className="h-5 w-5" /> : <Settings2 className="h-5 w-5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-extrabold text-[#262638]">{title}</h3>
          <span
            className={`rounded-full px-2 py-1 text-[10px] font-bold ${ready ? "bg-[#e9f9f0] text-[#16824d]" : "bg-[#fff6df] text-[#a36b00]"}`}
          >
            {ready ? "Ready" : "Setup pending"}
          </span>
        </div>
        <p className="mt-2 text-sm leading-6 text-[#77778a]">{description}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px]">
          <span className="rounded-lg bg-[#f8f5ff] px-2 py-1 font-mono text-[#6f23dd]">{env}</span>
          <Link
            to={link}
            className="inline-flex items-center gap-1 font-bold text-[#6f23dd] hover:underline"
          >
            {action} <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-2 text-xs font-bold text-[#5f5f73]">
      <span>{label}</span>
      {children}
    </label>
  );
}
