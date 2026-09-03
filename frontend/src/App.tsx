import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createBrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/ui/primitives/Tooltip";
import { FYProvider } from "@/app/FYProvider";
import { routes } from "./routes";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Prices carry their own age, so a short stale window is honest here:
      // the freshness mark, not the cache, is what tells you how old a number is.
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const router = createBrowserRouter(routes);

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <FYProvider>
        <TooltipProvider delayDuration={200}>
          <RouterProvider router={router} />
          <Toaster
            position="bottom-right"
            toastOptions={{
              classNames: {
                toast:
                  "bg-card text-card-foreground border border-border rounded-lg text-[12.5px]",
              },
            }}
          />
        </TooltipProvider>
      </FYProvider>
    </QueryClientProvider>
  );
}
