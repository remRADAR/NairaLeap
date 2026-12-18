import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";

import appCss from "../styles.css?url";
import { AuthProvider } from "@/features/auth";
import { LocaleProvider } from "@/features/i18n";
import { recordEditorialVisit } from "@/features/editorial/traffic";
import { PageTransition } from "@/components";

const ORGANIZATION_JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "NairaLeap",
  slogan: "Indicator Drivers",
  url: "https://nairaleap.com",
  logo: "https://nairaleap.com/nairaleap-3d-logo.png?v=20261119-official-logo",
});

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "application-name", content: "NairaLeap — Indicator Drivers" },
      { name: "apple-mobile-web-app-title", content: "NairaLeap — Indicator Drivers" },
      { title: "NairaLeap — Indicator Drivers" },
      {
        name: "description",
        content:
          "NairaLeap — Indicator Drivers: insight, opportunity, and editorial coverage across Nigeria.",
      },
      { name: "theme-color", content: "#1a0b2e" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { property: "og:title", content: "NairaLeap — Indicator Drivers" },
      {
        property: "og:description",
        content: "Editorial insights, opportunities, and indicator reporting across Nigeria.",
      },
      { property: "og:type", content: "website" },
      {
        property: "og:image",
        content: "https://nairaleap.com/nairaleap-3d-logo.png?v=20261119-official-logo",
      },
      { property: "og:image:width", content: "2536" },
      { property: "og:image:height", content: "673" },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:alt", content: "Official NairaLeap.com — Indicator Drivers logo" },
      { name: "twitter:card", content: "summary_large_image" },
      {
        name: "twitter:image",
        content: "https://nairaleap.com/nairaleap-3d-logo.png?v=20261119-official-logo",
      },
      { name: "twitter:image:alt", content: "Official NairaLeap.com — Indicator Drivers logo" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico?v=20261119-official-logo", type: "image/x-icon" },
      {
        rel: "icon",
        href: "/icons/favicon-16x16.png?v=20261119-official-logo",
        type: "image/png",
        sizes: "16x16",
      },
      {
        rel: "icon",
        href: "/icons/favicon-32x32.png?v=20261119-official-logo",
        type: "image/png",
        sizes: "32x32",
      },
      {
        rel: "icon",
        href: "/icons/favicon-48x48.png?v=20261119-official-logo",
        type: "image/png",
        sizes: "48x48",
      },
      {
        rel: "icon",
        href: "/icons/favicon-96x96.png?v=20261119-official-logo",
        type: "image/png",
        sizes: "96x96",
      },
      {
        rel: "apple-touch-icon",
        href: "/icons/apple-touch-icon.png?v=20261119-official-logo",
        sizes: "180x180",
      },
      { rel: "manifest", href: "/manifest.webmanifest?v=20261119-official-logo" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
  // The server already rendered the real route, so a pending fallback would
  // replace that markup during hydration and trigger a React #418 mismatch.
  wrapInSuspense: false,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
        {/*
          Rendered here rather than through `head().scripts`: the router's
          script path emits this tag twice on the client (once from the
          head-tag list, once from the hoisting effect), which made the
          client <head> one child longer than the server's and threw
          React #418 on every route. A literal element renders exactly once
          on both sides.
        */}
      </head>
      <body>
        {children}
        {/*
          JSON-LD lives in <body>, not <head>. React 19 hoists inline
          <script> elements out of <head>, which left a second copy behind
          and made the client <head> one child longer than the server's —
          the cause of React #418 on every route. Structured data is valid
          anywhere in the document, so rendering it here keeps both sides
          identical.
        */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ORGANIZATION_JSON_LD }}
        />
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [hydrated, setHydrated] = useState(false);
  const pathname = useRouter().state.location.pathname;

  useEffect(() => {
    setHydrated(true);
  }, []);

  // Anonymous site-traffic recording for the Admin Studio overview: one record per public page
  // view, never on the studio's own surfaces. Failures are silently ignored — traffic recording
  // must never break a page view.
  useEffect(() => {
    if (!hydrated) return;
    if (pathname.startsWith("/admin") || pathname.startsWith("/auth")) return;
    void recordEditorialVisit({ data: { path: pathname } }).catch(() => undefined);
  }, [hydrated, pathname]);

  return (
    <div data-app-hydrated={hydrated ? "true" : "false"}>
      <QueryClientProvider client={queryClient}>
        <LocaleProvider>
          <AuthProvider>
            {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
            <PageTransition>
              <Outlet />
            </PageTransition>
          </AuthProvider>
        </LocaleProvider>
      </QueryClientProvider>
    </div>
  );
}
