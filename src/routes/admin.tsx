import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import {
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Bell,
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
  PenLine,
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
  getAdminReaderStats,
  getEditorialArchivePage,
  getEditorialStudioState,
  listEditorialArchiveSlugs,
  runEditorialBulkAction,
  type EditorialBulkAction,
  saveEditorialArticle,
  removeEditorialCategory,
  saveEditorialCategory,
  saveEditorialHomepage,
} from "@/features/editorial/server";
import {
  childCategoriesOf,
  deriveParentIdFromValues,
  selectableParentCategories,
} from "@/features/editorial/taxonomy";
import { getAdminTrafficOverview, type TrafficOverview } from "@/features/editorial/traffic";
import { SERVICE_CATALOG } from "@/features/services/serviceCatalog";
import {
  exportAdminServiceRequests,
  listAdminServiceRequests,
  updateAdminServiceRequest,
} from "@/features/service-requests";
import {
  listAdminNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
  type AdminNotification,
} from "@/features/admin-notifications";
import {
  getWriterApplication,
  listWriterApplications,
  updateWriterApplicationStatus,
  WRITER_APPLICATION_STATUSES,
  WRITER_APPLICATION_STATUS_LABELS,
  type WriterApplicationDetail,
  type WriterApplicationEvent,
  type WriterApplicationStatus,
  type WriterApplicationSummary,
} from "@/features/writer-applications";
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
  | "overview"
  | "homepage"
  | "articles"
  | "categories"
  | "services"
  | "requests"
  | "writers"
  | "plugins";

function AdminStudioPage() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [workspace, setWorkspace] = useState<Workspace>("website");
  const [view, setView] = useState<AdminView>("overview");
  // The writer application a notification pointed at, opened automatically when the queue loads.
  const [writerFocusId, setWriterFocusId] = useState<string | null>(null);
  const [articles, setArticles] = useState<StudioArticle[]>([]);
  const [archiveCounts, setArchiveCounts] = useState<
    Record<StudioArticleLifecycle | "all", number>
  >({
    all: 0,
    published: 0,
    scheduled: 0,
    draft: 0,
    archived: 0,
    trashed: 0,
  });
  // Bumped whenever the archive needs to re-read its current page (after a save, a bulk action or
  // a studio-change event). The archive owns its own paging, so it refetches rather than being
  // handed a full list.
  const [archiveRefresh, setArchiveRefresh] = useState(0);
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
    setCategories(readStudioCategories());
    setArchiveRefresh((current) => current + 1);
    try {
      const remote = await getEditorialStudioState();
      setCategories(remote.categories);
      setArchiveCounts(remote.counts);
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

  // Notification links open the matching submission surface: a writer application focuses its
  // record in the application queue; a service request opens the request queue.
  const openNotificationTarget = useCallback((link: string) => {
    if (link.startsWith("writers:")) {
      setWriterFocusId(link.slice("writers:".length));
      setWorkspace("portal");
      setView("writers");
      return;
    }
    if (link === "requests") {
      setWorkspace("portal");
      setView("requests");
    }
  }, []);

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
                <NotificationCenter onOpen={openNotificationTarget} />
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
                counts={archiveCounts}
                categories={categories}
                onView={setView}
              />
            )}
            {view === "homepage" && workspace === "website" && (
              <HomepageStudio categories={categories} homepage={homepage} onSaved={setHomepage} />
            )}
            {view === "articles" && (
              <ArticleStudio
                categories={categories}
                counts={archiveCounts}
                refreshKey={archiveRefresh}
                onSaved={reload}
              />
            )}
            {view === "categories" && <CategoryStudio categories={categories} onChanged={reload} />}
            {view === "overview" && workspace === "portal" && <PortalOverview onView={setView} />}
            {view === "services" && <PortalServices />}
            {view === "requests" && <PortalRequests />}
            {view === "writers" && workspace === "portal" && (
              <WriterApplications
                focusId={writerFocusId}
                onClearFocus={() => setWriterFocusId(null)}
              />
            )}
            {view === "plugins" && <PluginStudio workspace={workspace} />}
          </main>
        </div>
      </div>
    </EditorialLayout>
  );
}

const NOTIFICATION_POLL_MS = 30_000;

const formatNotificationTime = (value: string) => {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return value;
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(time);
};

/**
 * The Admin Studio notification centre. Polls the server so new website submissions surface while
 * an administrator is working, and links each notification to the Admin Studio surface that holds
 * the underlying submission record. Notifications never carry private applicant details — those
 * live behind the linked record's own access checks.
 */
function NotificationCenter({ onOpen }: { onOpen: (link: string) => void }) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await listAdminNotifications();
      setNotifications(result.notifications);
      setUnreadCount(result.unreadCount);
    } catch {
      // Keep the last known list; the next poll or open retries.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refresh();
    }, NOTIFICATION_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) void refresh();
  };

  const markRead = async (notification: AdminNotification) => {
    if (!notification.readAt) {
      try {
        await markAdminNotificationRead({ data: { notificationId: notification.id } });
      } catch {
        // Read state is refreshed by the next poll even if this write failed.
      }
    }
    onOpen(notification.link);
    setOpen(false);
  };

  const markAllRead = async () => {
    try {
      await markAllAdminNotificationsRead();
    } catch {
      // The next poll reflects the server state either way.
    }
    void refresh();
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={open}
        data-cy="admin-notifications-bell"
        className="relative inline-flex items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs font-bold text-white/80 transition hover:bg-white/10"
      >
        <Bell className="h-3.5 w-3.5" />
        Notifications
        {unreadCount > 0 ? (
          <span
            data-cy="admin-notifications-count"
            className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#e5484d] px-1 text-[10px] font-black text-white"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          data-cy="admin-notifications-panel"
          className="absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-[#e7e1f1] bg-white text-[#262638] shadow-[0_24px_60px_rgba(43,25,79,0.25)]"
        >
          <div className="flex items-center justify-between border-b border-[#eeeaf6] px-4 py-3">
            <p className="text-xs font-black uppercase tracking-[0.14em] text-[#6f23dd]">
              Submissions
            </p>
            <button
              type="button"
              onClick={() => void markAllRead()}
              disabled={unreadCount === 0}
              data-cy="admin-notifications-mark-all"
              className="text-[11px] font-bold text-[#6f23dd] underline disabled:cursor-not-allowed disabled:text-[#a29caf] disabled:no-underline"
            >
              Mark all as read
            </button>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-[#77778a]">
                No notifications yet. New website submissions appear here.
              </p>
            ) : (
              <ul className="divide-y divide-[#f2eef8]">
                {notifications.map((notification) => (
                  <li key={notification.id}>
                    <button
                      type="button"
                      onClick={() => void markRead(notification)}
                      data-cy="admin-notifications-item"
                      className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-[#fbf9ff] ${
                        notification.readAt ? "" : "bg-[#f7f3ff]"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          notification.readAt ? "bg-[#e0dcea]" : "bg-[#6f23dd]"
                        }`}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-[#262638]">
                          {notification.title}
                        </span>
                        {notification.description ? (
                          <span className="mt-0.5 block text-xs leading-5 text-[#686477]">
                            {notification.description}
                          </span>
                        ) : null}
                        <span className="mt-1 block text-[11px] text-[#a29caf]">
                          {formatNotificationTime(notification.createdAt)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const WRITER_APPLICATION_PAGE_SIZE = 20;

/**
 * The Call for Writers review queue. Identity document details are fetched only when a single
 * application record is opened, and never rendered in the queue list.
 */
function WriterApplications({
  focusId,
  onClearFocus,
}: {
  focusId: string | null;
  onClearFocus: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState<"all" | WriterApplicationStatus>("all");
  const [page, setPage] = useState(1);
  const [applications, setApplications] = useState<WriterApplicationSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<WriterApplicationDetail | null>(null);
  const [events, setEvents] = useState<WriterApplicationEvent[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    void listWriterApplications({
      data: { status: statusFilter, page, pageSize: WRITER_APPLICATION_PAGE_SIZE },
    })
      .then((result) => {
        if (!active) return;
        setApplications(result.applications);
        setTotal(result.total);
        setError("");
      })
      .catch((caught) => {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : "Could not load the applications.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [statusFilter, page]);

  const openApplication = useCallback(async (applicationId: string) => {
    setDetailLoading(true);
    setStatusNote("");
    try {
      const result = await getWriterApplication({ data: { applicationId } });
      if (result) {
        setDetail(result.application);
        setEvents(result.events);
        setError("");
      } else {
        setDetail(null);
        setEvents([]);
        setError("This application could not be found.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open this application.");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  // A notification can deep-link straight into one application record.
  useEffect(() => {
    if (!focusId) return;
    void openApplication(focusId);
    return onClearFocus;
  }, [focusId, openApplication, onClearFocus]);

  const changeStatus = async (status: WriterApplicationStatus) => {
    if (!detail || busy) return;
    setBusy(true);
    try {
      const result = await updateWriterApplicationStatus({
        data: { applicationId: detail.id, status, note: statusNote.trim() },
      });
      setDetail(result.application);
      setStatusNote("");
      setMessage(`Application marked as ${WRITER_APPLICATION_STATUS_LABELS[status]}.`);
      void openApplication(detail.id);
      setPage(1);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not update the application.");
    } finally {
      setBusy(false);
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / WRITER_APPLICATION_PAGE_SIZE));

  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
          Service Portal workspace
        </p>
        <h2 className="mt-2 text-2xl font-black text-[#262638]">Writer applications</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#77778a]">
          Applications from the Call for Writers page, stored securely on submission. Identity
          document details appear only inside an opened application record.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-bold text-[#5b5b70]">
            Status
            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as "all" | WriterApplicationStatus);
                setPage(1);
              }}
              data-cy="writer-applications-status-filter"
              className="rounded-lg border border-[#ddd2ed] bg-white px-3 py-2 text-xs font-bold text-[#5b5b70]"
            >
              <option value="all">All</option>
              {WRITER_APPLICATION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {WRITER_APPLICATION_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>
          <span className="text-xs text-[#858598]">
            {loading ? "Loading…" : `${total} application${total === 1 ? "" : "s"}`}
          </span>
        </div>
      </div>

      {error ? (
        <p className="rounded-xl border border-[#f3d6d2] bg-[#fdf6f5] px-4 py-3 text-xs text-[#b42318]">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-xl border border-[#dcead8] bg-[#f6fbf4] px-4 py-3 text-xs font-semibold text-[#3d6b2e]">
          {message}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="rounded-2xl border border-[#e8e1f1] bg-white shadow-[0_8px_24px_rgba(43,25,79,0.05)]">
          {applications.length === 0 && !loading ? (
            <p className="px-5 py-8 text-center text-sm text-[#77778a]">
              No applications in this filter yet.
            </p>
          ) : (
            <ul className="divide-y divide-[#f2eef8]">
              {applications.map((application) => (
                <li key={application.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onClearFocus();
                      void openApplication(application.id);
                    }}
                    data-cy="writer-applications-row"
                    className="flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition hover:bg-[#fbf9ff]"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-[#262638]">
                        {application.fullName}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-[#686477]">
                        {application.email} · {application.location}
                      </span>
                      <span className="mt-1 block truncate text-xs text-[#858598]">
                        {application.expertise}
                      </span>
                      <span className="mt-1 block text-[11px] text-[#a29caf]">
                        {formatNotificationTime(application.createdAt)}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-full bg-[#f2ebff] px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#6f23dd]">
                      {WRITER_APPLICATION_STATUS_LABELS[application.status]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {pageCount > 1 ? (
            <div className="flex items-center justify-between border-t border-[#f2eef8] px-5 py-3 text-xs font-bold text-[#6f23dd]">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={page <= 1}
                className="disabled:text-[#a29caf]"
              >
                Previous
              </button>
              <span className="text-[#858598]">
                Page {page} of {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                disabled={page >= pageCount}
                className="disabled:text-[#a29caf]"
              >
                Next
              </button>
            </div>
          ) : null}
        </div>

        <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-6">
          {detailLoading ? (
            <p className="py-8 text-center text-sm text-[#77778a]">Opening application…</p>
          ) : detail ? (
            <div className="space-y-5" data-cy="writer-application-detail">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-black text-[#262638]">{detail.fullName}</h3>
                  <span className="shrink-0 rounded-full bg-[#f2ebff] px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#6f23dd]">
                    {WRITER_APPLICATION_STATUS_LABELS[detail.status]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#858598]">
                  Submitted {formatNotificationTime(detail.createdAt)}
                </p>
              </div>

              <dl className="grid gap-2 text-sm">
                <div className="grid grid-cols-[7rem_1fr] gap-2">
                  <dt className="font-bold text-[#5b5b70]">Email</dt>
                  <dd className="break-all text-[#39334a]">{detail.email}</dd>
                </div>
                <div className="grid grid-cols-[7rem_1fr] gap-2">
                  <dt className="font-bold text-[#5b5b70]">Phone</dt>
                  <dd className="text-[#39334a]">{detail.phone}</dd>
                </div>
                <div className="grid grid-cols-[7rem_1fr] gap-2">
                  <dt className="font-bold text-[#5b5b70]">Location</dt>
                  <dd className="text-[#39334a]">{detail.location}</dd>
                </div>
                <div className="grid grid-cols-[7rem_1fr] gap-2">
                  <dt className="font-bold text-[#5b5b70]">Expertise</dt>
                  <dd className="text-[#39334a]">{detail.expertise}</dd>
                </div>
                <div className="grid grid-cols-[7rem_1fr] gap-2">
                  <dt className="font-bold text-[#5b5b70]">Portfolio</dt>
                  <dd className="break-all text-[#39334a]">
                    {detail.portfolio ? (
                      <a
                        href={detail.portfolio}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-[#6f23dd] underline"
                      >
                        {detail.portfolio}
                      </a>
                    ) : (
                      "Not provided"
                    )}
                  </dd>
                </div>
              </dl>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9a91a8]">
                  Proposed article or coverage idea
                </p>
                <p className="mt-2 whitespace-pre-line rounded-xl bg-[#fbf9ff] p-4 text-sm leading-6 text-[#39334a]">
                  {detail.pitch}
                </p>
              </div>

              <details className="rounded-xl border border-[#f3e8fb] bg-[#fdfaff] p-4">
                <summary className="cursor-pointer text-xs font-bold text-[#6f23dd]">
                  Identity verification (restricted)
                </summary>
                <dl className="mt-3 grid gap-2 text-sm">
                  <div className="grid grid-cols-[7rem_1fr] gap-2">
                    <dt className="font-bold text-[#5b5b70]">ID type</dt>
                    <dd className="text-[#39334a]">{detail.idType}</dd>
                  </div>
                  <div className="grid grid-cols-[7rem_1fr] gap-2">
                    <dt className="font-bold text-[#5b5b70]">ID number</dt>
                    <dd className="break-all text-[#39334a]">{detail.idNumber}</dd>
                  </div>
                  <div className="grid grid-cols-[7rem_1fr] gap-2">
                    <dt className="font-bold text-[#5b5b70]">Consent</dt>
                    <dd className="text-[#39334a]">{detail.consent ? "Granted" : "Missing"}</dd>
                  </div>
                </dl>
              </details>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9a91a8]">
                  Review decision
                </p>
                <textarea
                  value={statusNote}
                  onChange={(event) => setStatusNote(event.target.value)}
                  rows={2}
                  placeholder="Optional note recorded with the decision"
                  className="studio-input mt-2 resize-y"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  {WRITER_APPLICATION_STATUSES.map((status) => (
                    <button
                      key={status}
                      type="button"
                      disabled={busy || detail.status === status}
                      onClick={() => void changeStatus(status)}
                      data-cy={`writer-application-status-${status}`}
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        status === "rejected"
                          ? "bg-[#b42318] text-white"
                          : status === "accepted"
                            ? "bg-[#3d6b2e] text-white"
                            : "border border-[#d8c9f3] bg-white text-[#6f23dd]"
                      }`}
                    >
                      {WRITER_APPLICATION_STATUS_LABELS[status]}
                    </button>
                  ))}
                </div>
              </div>

              {events.length > 0 ? (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9a91a8]">
                    Audit trail
                  </p>
                  <ul className="mt-2 space-y-2">
                    {events.map((event) => (
                      <li key={event.id} className="text-xs text-[#686477]">
                        <span className="font-bold text-[#39334a]">
                          {formatNotificationTime(event.createdAt)}
                        </span>{" "}
                        — {event.action}
                        {event.fromStatus && event.toStatus
                          ? `: ${WRITER_APPLICATION_STATUS_LABELS[event.fromStatus]} → ${WRITER_APPLICATION_STATUS_LABELS[event.toStatus]}`
                          : ""}
                        {event.actor ? ` by ${event.actor}` : ""}
                        {event.note ? ` — “${event.note}”` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-[#77778a]">
              Select an application to review its details, decide a status and read its audit trail.
            </p>
          )}
        </div>
      </div>
    </section>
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
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold transition ${view === id && ((workspace === "website" && ["overview", "homepage", "articles", "categories"].includes(id)) || (workspace === "portal" && ["overview", "services", "requests", "writers"].includes(id)) || id === "plugins") ? "bg-[#f2ebff] text-[#6f23dd]" : "text-[#6f6f82] hover:bg-[#faf8ff]"}`}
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
        { id: "writers", label: "Writer applications", icon: PenLine },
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

const REQUEST_PAGE_SIZE = 10;

type AdminRequestSort = "newest" | "oldest" | "customer-asc" | "customer-desc" | "status";

function PortalRequests() {
  type AdminRequest = Awaited<ReturnType<typeof listAdminServiceRequests>>["requests"][number];
  const [requests, setRequests] = useState<AdminRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [sortBy, setSortBy] = useState<AdminRequestSort>("newest");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  // Typing in the search box should not fire a query per keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Any filter, search or sort change starts again from the first page.
  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, statusFilter, serviceFilter, sortBy]);

  const loadRequests = useCallback(
    async (isRefresh = false) => {
      setError("");
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const result = await listAdminServiceRequests({
          data: {
            page,
            pageSize: REQUEST_PAGE_SIZE,
            status: statusFilter,
            serviceId: serviceFilter,
            query: debouncedQuery,
            sortBy,
          },
        });
        setRequests(result.requests);
        setTotal(result.total);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "We could not load the request queue.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, debouncedQuery, statusFilter, serviceFilter, sortBy],
  );

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const pageCount = Math.max(1, Math.ceil(total / REQUEST_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageStart = total === 0 ? 0 : (currentPage - 1) * REQUEST_PAGE_SIZE + 1;
  const pageEnd = Math.min(currentPage * REQUEST_PAGE_SIZE, total);

  // A bulk status change or a filter can shrink the result set under the current page.
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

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

  const exportCsv = async () => {
    setExporting(true);
    setError("");
    try {
      // Export every request matching the current filters, not just the visible page.
      const result = await exportAdminServiceRequests({
        data: {
          status: statusFilter,
          serviceId: serviceFilter,
          query: debouncedQuery,
          sortBy,
        },
      });
      const rowsSource = result.requests;
      const payloadKeys = Array.from(
        new Set(
          rowsSource.flatMap((request) =>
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
      const rows = rowsSource.map((request) => {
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
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We could not export the request queue.");
    } finally {
      setExporting(false);
    }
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
              onClick={() => void exportCsv()}
              disabled={exporting || total === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[#7a2ce2] px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> {exporting ? "Exporting…" : "Export CSV"}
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
            onChange={(event) => setSortBy(event.target.value as AdminRequestSort)}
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
          Showing {pageStart}–{pageEnd} of {total} customer requests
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
      ) : requests.length === 0 ? (
        <div className="rounded-2xl border border-[#e8e1f1] bg-white p-8 text-center text-sm text-[#77778a]">
          {total === 0
            ? "No customer requests are available for this admin account."
            : "No requests match the current filters."}
        </div>
      ) : (
        requests.map((request) => {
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

      {total > 0 && (
        <nav
          aria-label="Customer request pages"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e8e1f1] bg-white px-4 py-3"
        >
          <p className="text-xs text-[#858598]">
            Page {currentPage} of {pageCount}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPage(1)}
              disabled={currentPage <= 1 || loading}
              className="rounded-lg border border-[#e5dafa] px-3 py-1.5 text-xs font-bold text-[#6f23dd] disabled:opacity-40"
            >
              First
            </button>
            <button
              type="button"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={currentPage <= 1 || loading}
              className="rounded-lg border border-[#e5dafa] px-3 py-1.5 text-xs font-bold text-[#6f23dd] disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
              disabled={currentPage >= pageCount || loading}
              className="rounded-lg border border-[#e5dafa] px-3 py-1.5 text-xs font-bold text-[#6f23dd] disabled:opacity-40"
            >
              Next
            </button>
            <button
              type="button"
              onClick={() => setPage(pageCount)}
              disabled={currentPage >= pageCount || loading}
              className="rounded-lg border border-[#e5dafa] px-3 py-1.5 text-xs font-bold text-[#6f23dd] disabled:opacity-40"
            >
              Last
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}

function Overview({
  workspace,
  counts,
  categories,
  onView,
}: {
  workspace: Workspace;
  counts: Record<StudioArticleLifecycle | "all", number>;
  categories: StudioCategory[];
  onView: (view: AdminView) => void;
}) {
  const [readerStats, setReaderStats] = useState<{
    total: number;
    articles: Array<{ slug: string; title: string; views: number }>;
  } | null>(null);
  const [readerError, setReaderError] = useState("");
  const [traffic, setTraffic] = useState<TrafficOverview | null>(null);
  const [trafficError, setTrafficError] = useState("");
  useEffect(() => {
    let active = true;
    void getAdminReaderStats()
      .then((result) => {
        if (active) setReaderStats(result);
      })
      .catch((caught) => {
        if (active)
          setReaderError(
            caught instanceof Error ? caught.message : "Could not load reader statistics.",
          );
      });
    void getAdminTrafficOverview()
      .then((result) => {
        if (active) setTraffic(result);
      })
      .catch((caught) => {
        if (active)
          setTrafficError(
            caught instanceof Error ? caught.message : "Could not load traffic statistics.",
          );
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric label="Published articles" value={counts.published} icon={BookOpen} />
        <Metric label="Available categories" value={categories.length} icon={FolderTree} />
        <Metric
          label="Active workspace"
          value={workspace === "website" ? "Website" : "Portal"}
          icon={workspace === "website" ? Globe2 : Store}
        />
      </div>
      <TrafficPanel traffic={traffic} error={trafficError} />
      <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
              Audience
            </p>
            <h2 className="mt-2 text-xl font-black text-[#262638]">Readers</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-[#77778a]">
              Article reads recorded on the public site. Counts are per article; no referrer,
              country or visitor identity is stored.
            </p>
          </div>
          <span className="rounded-full bg-[#f3effa] px-3 py-1.5 text-[11px] font-bold text-[#6f23dd]">
            {readerStats ? `${readerStats.total.toLocaleString("en-US")} total reads` : "Loading…"}
          </span>
        </div>
        {readerError ? (
          <p className="mt-4 rounded-xl border border-[#f3d6d2] bg-[#fdf6f5] px-4 py-3 text-[11px] text-[#b42318]">
            {readerError}
          </p>
        ) : null}
        {readerStats && readerStats.articles.length > 0 ? (
          <ol className="mt-4 grid gap-2">
            {readerStats.articles.map((article, index) => (
              <li
                key={article.slug}
                className="flex items-center gap-3 rounded-xl border border-[#eeeaf6] px-3 py-2"
              >
                <span className="w-5 shrink-0 text-[11px] font-black text-[#a879e9]">
                  {index + 1}
                </span>
                <a
                  href={`/articles/${article.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 truncate text-xs font-semibold text-[#262638] hover:text-[#7a2ce2]"
                >
                  {article.title}
                </a>
                <span className="shrink-0 text-[11px] font-bold text-[#5b5b70]">
                  {article.views.toLocaleString("en-US")}
                </span>
              </li>
            ))}
          </ol>
        ) : readerStats ? (
          <p className="mt-4 rounded-xl border border-dashed border-[#ddd3ea] px-4 py-6 text-center text-sm text-[#77778a]">
            No article reads recorded yet.
          </p>
        ) : null}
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

const formatTrafficDay = (day: string) => {
  const time = new Date(`${day}T00:00:00.000Z`).getTime();
  if (Number.isNaN(time)) return day;
  return new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short" }).format(time);
};

/**
 * Site traffic on the admin overview: page views and anonymous unique visitors recorded on the
 * public site, with a 14-day trend and the most visited paths. Visitors are counted through a
 * daily-rotating salted hash — no IP address, user agent or referrer is ever stored, so the
 * dashboard can answer "how much traffic and how many people" but can never identify anyone.
 */
function TrafficPanel({ traffic, error }: { traffic: TrafficOverview | null; error: string }) {
  const maxTrendViews = Math.max(1, ...(traffic?.trend.map((point) => point.views) ?? [0]));
  return (
    <div className="rounded-2xl border border-[#e8e1f1] bg-white p-5 shadow-[0_8px_24px_rgba(43,25,79,0.05)] sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a2ce2]">
            Front-end traffic
          </p>
          <h2 className="mt-2 text-xl font-black text-[#262638]">Visits &amp; visitors</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-[#77778a]">
            Page views and anonymous unique visitors recorded on the public site. Visitors are
            counted with a daily-rotating hash; no IP address, user agent or referrer is stored.
          </p>
        </div>
        {traffic ? (
          <div className="flex flex-wrap gap-2 text-[11px] font-bold">
            <span
              data-cy="traffic-today"
              className="rounded-full bg-[#f3effa] px-3 py-1.5 text-[#6f23dd]"
            >
              Today: {traffic.today.views.toLocaleString("en-US")} views ·{" "}
              {traffic.today.visitors.toLocaleString("en-US")} visitors
            </span>
            <span className="rounded-full bg-[#f3effa] px-3 py-1.5 text-[#6f23dd]">
              7 days: {traffic.last7Days.views.toLocaleString("en-US")} views ·{" "}
              {traffic.last7Days.visitors.toLocaleString("en-US")} visitors
            </span>
            <span className="rounded-full bg-[#f8f7fb] px-3 py-1.5 text-[#5b5b70]">
              30 days: {traffic.last30Days.views.toLocaleString("en-US")} views ·{" "}
              {traffic.last30Days.visitors.toLocaleString("en-US")} visitors
            </span>
          </div>
        ) : (
          <span className="rounded-full bg-[#f3effa] px-3 py-1.5 text-[11px] font-bold text-[#6f23dd]">
            Loading…
          </span>
        )}
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border border-[#f3d6d2] bg-[#fdf6f5] px-4 py-3 text-[11px] text-[#b42318]">
          {error}
        </p>
      ) : null}

      {traffic && traffic.trend.length > 0 ? (
        <div className="mt-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9a91a8]">
            Last 14 days
          </p>
          <div className="mt-3 flex h-24 items-end gap-1.5" data-cy="traffic-trend">
            {traffic.trend.map((point) => (
              <div
                key={point.day}
                className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1"
                title={`${formatTrafficDay(point.day)}: ${point.views} views, ${point.visitors} visitors`}
              >
                <div
                  className="w-full max-w-8 rounded-t-md bg-[#7a2ce2]/80"
                  style={{
                    height: `${Math.max(4, Math.round((point.views / maxTrendViews) * 80))}px`,
                  }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5">
            {traffic.trend.map((point) => (
              <span
                key={point.day}
                className="min-w-0 flex-1 truncate text-center text-[9px] text-[#a29caf]"
              >
                {formatTrafficDay(point.day)}
              </span>
            ))}
          </div>
        </div>
      ) : traffic ? (
        <p className="mt-4 rounded-xl border border-dashed border-[#ddd3ea] px-4 py-6 text-center text-sm text-[#77778a]">
          No traffic recorded yet. Public page views appear here as visitors browse the site.
        </p>
      ) : null}

      {traffic && traffic.topPaths.length > 0 ? (
        <div className="mt-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9a91a8]">
            Most visited pages (7 days)
          </p>
          <ol className="mt-3 grid gap-2 md:grid-cols-2">
            {traffic.topPaths.map((entry, index) => (
              <li
                key={entry.path}
                className="flex items-center gap-3 rounded-xl border border-[#eeeaf6] px-3 py-2"
              >
                <span className="w-5 shrink-0 text-[11px] font-black text-[#a879e9]">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#262638]">
                  {entry.path}
                </span>
                <span className="shrink-0 text-[11px] font-bold text-[#5b5b70]">
                  {entry.views.toLocaleString("en-US")}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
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
  // The taxonomy has three levels: ALL-CAPS section headings (Level 1), the purple category
  // listings under them (Level 2) and their child categories (Level 3). The article editor starts
  // at the purple Level 2 listings — the ALL-CAPS headings stay out of the editor's selectors
  // (they remain fully manageable in Category Studio and in the underlying taxonomy).
  const parentOptions = useMemo(() => selectableParentCategories(categories), [categories]);

  // Derive the parent from the saved ids so editing an existing article opens on the right
  // branch. A saved ALL-CAPS section heading (a legacy selection from before the editor started
  // at Level 2) is not representable in these selectors, so it is left untouched in the article's
  // saved category list until the administrator picks a purple category.
  const initialParentId = useMemo(
    () => deriveParentIdFromValues(categories, values),
    [values, categories],
  );
  const [parentId, setParentId] = useState<number>(initialParentId);
  // Keep the select in step when the article being edited changes underneath it.
  useEffect(() => {
    setParentId(initialParentId);
  }, [initialParentId]);

  const children = childCategoriesOf(categories, parentId);
  const selectedChildId = values.find((id) => children.some((child) => child.id === id)) ?? 0;
  const parent = categories.find((category) => category.id === parentId);

  const chooseParent = (nextParentId: number) => {
    setParentId(nextParentId);
    // Changing the parent clears the stale child: keeping it would file the article under a
    // subcategory that does not belong to the newly chosen parent.
    onChange(nextParentId ? [nextParentId] : []);
  };
  const chooseChild = (nextChildId: number) => {
    if (!parentId) return;
    // The parent stays in the value list so the article keeps its full category path; the child
    // is what the article is actually filed under.
    onChange(nextChildId ? [parentId, nextChildId] : [parentId]);
  };

  return (
    <div className="grid gap-3">
      <label className="block">
        <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-[#9a91a8]">
          Parent category
        </span>
        <select
          value={parentId || ""}
          onChange={(event) => chooseParent(Number(event.target.value) || 0)}
          aria-label="Parent category"
          data-cy="category-parent"
          className="studio-input"
        >
          <option value="">Choose a parent category…</option>
          {parentOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-[#9a91a8]">
          Subcategory
        </span>
        <select
          value={selectedChildId || ""}
          onChange={(event) => chooseChild(Number(event.target.value) || 0)}
          disabled={!parentId || children.length === 0}
          aria-label="Subcategory"
          data-cy="category-child"
          className="studio-input disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value="">
            {!parentId
              ? "Choose a parent category first"
              : children.length === 0
                ? "No subcategories under this parent"
                : "Choose a subcategory…"}
          </option>
          {children.map((child) => (
            <option key={child.id} value={child.id}>
              {child.name}
            </option>
          ))}
        </select>
      </label>
      {parent ? (
        <p className="text-[11px] text-[#858598]">
          Filing under:{" "}
          <span className="font-bold text-[#6f23dd]">
            {[parent.name, children.find((child) => child.id === selectedChildId)?.name]
              .filter(Boolean)
              .join(" / ")}
          </span>
        </p>
      ) : null}
    </div>
  );
}

const ARCHIVE_PAGE_SIZE = 10;

function ArticleStudio({
  categories,
  counts,
  refreshKey,
  onSaved,
}: {
  categories: StudioCategory[];
  counts: Record<StudioArticleLifecycle | "all", number>;
  refreshKey: number;
  onSaved: () => void;
}) {
  const roots = useMemo(() => categories.filter((category) => category.parent === 0), [categories]);
  const [tagOptions, setTagOptions] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // The full article being edited. Held separately from the page list because the archive is
  // paged: after a save or a bulk action the row may no longer be on the visible page, and the
  // editor must not lose its content when that happens.
  const [editingArticle, setEditingArticle] = useState<StudioArticle | null>(null);
  const [lifecycleFilter, setLifecycleFilter] = useState<"all" | StudioArticleLifecycle>("all");
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkCategoryId, setBulkCategoryId] = useState<number | "">("");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  // The archive is paged in SQL, so the component holds only the current page plus the real total.
  const [pageArticles, setPageArticles] = useState<StudioArticle[]>([]);
  const [total, setTotal] = useState(0);
  const [archiveLoading, setArchiveLoading] = useState(true);
  const [archiveError, setArchiveError] = useState("");
  // Debounced search: typing should not fire a query per keystroke.
  const [searchTerm, setSearchTerm] = useState("");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  // A new article starts with no category: the editor's selectors begin at the purple Level 2
  // listings, so defaulting to a taxonomy id here would silently file stories under whatever
  // category happens to be first (and formerly under an ALL-CAPS section heading).
  const [categoryIds, setCategoryIds] = useState<number[]>([]);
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
  // An imported WordPress story carries the category it was published under, and that category is
  // not always present in the studio taxonomy (the feed's term list and the studio's category
  // table are not the same set). Filtering the saved ids against `categories` alone therefore
  // dropped them, and the save then either silently reassigned the article to the first root
  // category or — when the taxonomy was empty — refused to save at all. That is why previously
  // published articles could not be edited from the archive. Fall back to the article's own
  // stored category so an edit preserves what the story was filed under.
  const fallbackCategory = (id: number): StudioCategory | undefined => {
    const article = editingArticle;
    if (!article) return undefined;
    const ids = article.categoryIds?.length ? article.categoryIds : [article.categoryId];
    const index = ids.indexOf(id);
    if (index === -1) return undefined;
    const path = article.categoryPaths?.[index] ?? article.categoryPath ?? [article.category];
    const name = path[path.length - 1] ?? article.category;
    return {
      id,
      name,
      slug: name
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, ""),
      parent: 0,
      count: 0,
      path,
      source: "wordpress",
    };
  };
  const selectedCategories = categoryIds
    .map((id) => categories.find((category) => category.id === id) ?? fallbackCategory(id))
    .filter((category): category is StudioCategory => Boolean(category));
  const selectedCategory = selectedCategories[0] ?? roots[0];
  // The archive is the single place an admin finds anything they posted, so it lists every
  // lifecycle state. Paging happens in SQL: this component asks for one page and receives the
  // real total, so the archive has no row ceiling.
  const pageCount = Math.max(1, Math.ceil(total / ARCHIVE_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageStart = total === 0 ? 0 : (currentPage - 1) * ARCHIVE_PAGE_SIZE + 1;
  const pageEnd = Math.min(currentPage * ARCHIVE_PAGE_SIZE, total);
  // Debounce the search box so a query is not fired on every keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  // A new filter or search always starts at page 1, otherwise the admin lands on an empty page.
  useEffect(() => {
    setPage(1);
  }, [lifecycleFilter, searchTerm]);
  // Fetch the current page. `refreshKey` is bumped by the parent after a save or bulk action, and
  // `page`/`currentPage` are dependencies so a clamped page re-reads rather than showing stale rows.
  useEffect(() => {
    let active = true;
    setArchiveLoading(true);
    void getEditorialArchivePage({
      data: {
        lifecycle: lifecycleFilter,
        query: searchTerm,
        page: currentPage,
        pageSize: ARCHIVE_PAGE_SIZE,
      },
    })
      .then((result) => {
        if (!active) return;
        setPageArticles(result.articles);
        setTotal(result.total);
        setArchiveError("");
      })
      .catch((caught) => {
        if (!active) return;
        // Fall back to the local preview store so the studio still works before D1 is configured.
        const local = readStudioArticles().filter((article) => {
          const lifecycle = getStudioArticleLifecycle(article);
          const matchesStatus = lifecycleFilter === "all" || lifecycle === lifecycleFilter;
          const needle = searchTerm.toLowerCase();
          const matchesQuery =
            !needle ||
            [article.title, article.category, article.author, ...article.tags].some((value) =>
              value.toLowerCase().includes(needle),
            );
          return matchesStatus && matchesQuery;
        });
        setPageArticles(
          local.slice((currentPage - 1) * ARCHIVE_PAGE_SIZE, currentPage * ARCHIVE_PAGE_SIZE),
        );
        setTotal(local.length);
        setArchiveError(
          caught instanceof Error
            ? `${caught.message} Showing the local preview archive instead.`
            : "Showing the local preview archive instead.",
        );
      })
      .finally(() => {
        if (active) setArchiveLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lifecycleFilter, searchTerm, currentPage, refreshKey]);
  // If a bulk action shrinks the archive under the current page, pull the stored page back in
  // range so the next "Next"/"Prev" click moves from what the admin is actually looking at.
  useEffect(() => {
    setPage((current) => (current > pageCount ? pageCount : current));
  }, [pageCount]);
  const lifecycleCounts = counts;
  const allFilteredSelected = total > 0 && selectedSlugs.length >= total;
  const toggleSlug = (slug: string) =>
    setSelectedSlugs((current) =>
      current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug],
    );
  // "Select all in this filter" spans the whole filter, not just the visible page — bulk actions
  // are the reason selection exists. The slugs are fetched from the server so this works for an
  // archive of any size; the bulk endpoint caps how many rows one action may touch, so a truncated
  // list is reported rather than silently acting on a subset.
  const toggleAllFiltered = async () => {
    if (allFilteredSelected) {
      setSelectedSlugs([]);
      return;
    }
    try {
      const result = await listEditorialArchiveSlugs({
        data: { lifecycle: lifecycleFilter, query: searchTerm },
      });
      setSelectedSlugs(result.slugs);
      if (result.truncated) {
        setMessage(
          `Selected the first ${result.slugs.length} of ${result.total} matching articles. Bulk actions are capped per run — repeat to cover the rest.`,
        );
      }
    } catch (caught) {
      setMessage(
        caught instanceof Error ? caught.message : "Could not select every article in this filter.",
      );
    }
  };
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
    if (!selectedId || !editingArticle) return;
    const article = editingArticle;
    setTitle(article.title);
    setSlug(article.slug);
    setCategoryIds(
      article.categoryIds?.length
        ? article.categoryIds
        : article.categoryId
          ? [article.categoryId]
          : [],
    );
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
    // No setMessage here: this effect also runs right after a save (the editor state handlers
    // update selectedId/editingArticle), and overwriting `message` would wipe the
    // "Published …"/"Draft saved for …" notice before it can be read. The legacy-override
    // notice is set where an article is actually opened from the archive instead.
  }, [selectedId, editingArticle]);
  const resetEditor = (
    nextMessage = "New article ready. It will remain a draft until you choose an action.",
  ) => {
    setSelectedId(null);
    setEditingArticle(null);
    setTitle("");
    setSlug("");
    setCategoryIds([]);
    setExcerpt("");
    setContent("");
    setSelectedTags([]);
    setCustomTag("");
    setImage("");
    setImageName("");
    setAuthor("NairaLeap Editorial");
    setStatus("draft");
    setPublishAt("");
    setMessage(nextMessage);
  };
  const deleteArticle = async () => {
    if (!editingArticle) return;
    if (
      !window.confirm(
        `Move \u201c${editingArticle.title}\u201d to trash? You can restore it from the archive.`,
      )
    )
      return;
    setBulkBusy(true);
    try {
      const result = await runEditorialBulkAction({
        data: { action: "delete", slugs: [editingArticle.slug] },
      });
      const trashed = result.updated.length > 0;
      // The trash result is the message the admin needs, so it becomes the reset editor's
      // notice instead of being set before resetEditor() and immediately overwritten.
      resetEditor(
        trashed
          ? `Moved \u201c${editingArticle.title}\u201d to trash. Restore it from the Trash filter.`
          : `Could not move \u201c${editingArticle.title}\u201d to trash.`,
      );
      onSaved();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not move the article to trash.");
    } finally {
      setBulkBusy(false);
    }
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
    // The textarea holds plain text derived from the stored HTML, so a save that re-wrapped it
    // would flatten headings, lists and links. Send the original HTML back when the body is
    // untouched, and only re-wrap the text when the admin actually edited it.
    const loaded = editingArticle;
    const loadedText = loaded
      ? loaded.content
          .replace(/<br\s*\/?>(\n)?/gi, "\n")
          .replace(/<\/p>\s*<p>/gi, "\n")
          .replace(/<[^>]+>/g, "")
          .trim()
      : "";
    const bodyUnchanged = Boolean(loaded) && content.trim() === loadedText;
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
          // Only sent when the body was not edited, so an untouched article keeps its HTML.
          originalContent: bodyUnchanged ? loaded?.content : undefined,
          // Keep the article's own publish date; a new article omits it and gets today.
          date: loaded?.date,
          tags,
          image: image || undefined,
          author,
        },
      });
      setSelectedId(result.article.id);
      setEditingArticle(result.article);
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
      setEditingArticle(localArticle);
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
            onClick={() => resetEditor()}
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
            Select all in filter ({total})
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
          {archiveError ? (
            <p className="rounded-xl border border-[#f3d6d2] bg-[#fdf6f5] px-4 py-3 text-[11px] text-[#b42318]">
              {archiveError}
            </p>
          ) : null}
          {archiveLoading && pageArticles.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#ddd3ea] px-4 py-6 text-center text-sm text-[#77778a]">
              Loading the archive…
            </p>
          ) : total === 0 ? (
            <p className="rounded-xl border border-dashed border-[#ddd3ea] px-4 py-6 text-center text-sm text-[#77778a]">
              No articles match this archive filter.
            </p>
          ) : (
            pageArticles.map((article) => {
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
                    onClick={() => {
                      setSelectedId(article.id);
                      setEditingArticle(article);
                      // Opening an imported story warns that a save creates a managed override;
                      // opening a studio article clears any stale notice from a previous action.
                      setMessage(
                        article.source === "legacy"
                          ? "Editing an imported legacy article. Saving creates a managed studio override."
                          : "",
                      );
                    }}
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
        {total > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#eeeaf6] pt-4">
            <span className="text-[11px] text-[#858598]">
              Showing {pageStart}–{pageEnd} of {total}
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
          {editingArticle ? (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void deleteArticle()}
              className="ml-auto inline-flex items-center gap-2 rounded-xl border border-[#f3d6d2] bg-[#fdf6f5] px-4 py-3 text-xs font-bold text-[#b42318] disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" /> Move to trash
            </button>
          ) : null}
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
