import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { TopNav } from "./components/TopNav";
import { createAppQueryClient, useRealtimeChanges } from "./lib/sync";
import { BookingPage } from "./pages/BookingPage";
import { ManagerPage } from "./pages/ManagerPage";

const queryClient = createAppQueryClient();

function resolveRoute(pathname: string): "/" | "/booking" {
  return pathname.startsWith("/booking") ? "/booking" : "/";
}

function AppShell() {
  const [route, setRoute] = useState<"/" | "/booking">(() => resolveRoute(window.location.pathname));
  const changesQuery = useRealtimeChanges();

  useEffect(() => {
    const onPop = () => setRoute(resolveRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = (next: "/" | "/booking") => {
    if (window.location.pathname !== next) {
      window.history.pushState({}, "", next);
    }
    setRoute(next);
  };

  const backendOffline = changesQuery.isError;

  return (
    <>
      <TopNav
        currentPath={route}
        onNavigate={navigate}
        changes={changesQuery.data}
        backendOffline={backendOffline}
      />
      {route === "/booking" ? (
        <BookingPage changes={changesQuery.data} backendOffline={backendOffline} />
      ) : (
        <ManagerPage changes={changesQuery.data} backendOffline={backendOffline} />
      )}
    </>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppShell />
    </QueryClientProvider>
  );
}
