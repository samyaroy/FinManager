import { lazy, Suspense } from "react";
import { Navigate, type RouteObject } from "react-router-dom";
import { AppShell } from "@/ui/layout/AppShell";
import { Skeleton } from "@/ui/primitives/Skeleton";

/**
 * The route table. Mode is the first URL segment, so it survives a refresh and
 * is linkable (PRODUCT.md §3).
 *
 * Note what is *not* here: sixteen category routes. `/networth/category/:key`
 * resolves through the registry, so adding a category adds no route.
 */

const NetWorthPage = lazy(() => import("@/features/networth/NetWorthPage"));
const HoldingsPage = lazy(() => import("@/features/holdings/HoldingsPage"));
const BrokersPage = lazy(() => import("@/features/brokers/BrokersPage"));
const AssetsPage = lazy(() => import("@/features/assets/AssetsPage"));
const InsurancePage = lazy(() => import("@/features/insurance/InsurancePage"));
const BalancesPage = lazy(() => import("@/features/balances/BalancesPage"));
const CalendarPage = lazy(() => import("@/features/calendar/CalendarPage"));
const TransactionsPage = lazy(() => import("@/features/transactions/TransactionsPage"));
const ImportPage = lazy(() => import("@/features/transactions/import/ImportPage"));
const CategoryPage = lazy(() => import("@/features/categories/CategoryPage"));

const FYSummaryPage = lazy(() => import("@/features/income/FYSummaryPage"));
const IncomeLogPage = lazy(() => import("@/features/income/IncomeLogPage"));
const SchedulesPage = lazy(() => import("@/features/schedules/SchedulesPage"));
const TaxPage = lazy(() => import("@/features/tax/TaxPage"));

/** Route-level fallback sized to a page, so nothing reflows when it resolves. */
function PageFallback() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-4 w-[420px] max-w-full" />
      <Skeleton className="h-[220px] w-full" />
      <Skeleton className="h-[92px] w-full" />
      <Skeleton className="h-[320px] w-full" />
    </div>
  );
}

const page = (element: React.ReactNode) => (
  <Suspense fallback={<PageFallback />}>{element}</Suspense>
);

export const routes: RouteObject[] = [
  { path: "/", element: <Navigate to="/networth" replace /> },

  {
    path: "/networth",
    element: <AppShell mode="networth" />,
    children: [
      { index: true, element: page(<NetWorthPage />) },
      { path: "holdings", element: page(<HoldingsPage />) },
      { path: "brokers", element: page(<BrokersPage />) },
      { path: "assets", element: page(<AssetsPage />) },
      { path: "insurance", element: page(<InsurancePage />) },
      { path: "balances", element: page(<BalancesPage />) },
      { path: "calendar", element: page(<CalendarPage />) },
      { path: "transactions", element: page(<TransactionsPage />) },
      { path: "transactions/import", element: page(<ImportPage />) },
      // One route, sixteen categories.
      { path: "category/:categoryKey", element: page(<CategoryPage />) },
    ],
  },

  {
    path: "/income",
    element: <AppShell mode="income" />,
    children: [
      { index: true, element: page(<FYSummaryPage />) },
      { path: "log", element: page(<IncomeLogPage />) },
      { path: "schedules", element: page(<SchedulesPage />) },
      { path: "tax", element: page(<TaxPage />) },
    ],
  },

  { path: "*", element: <Navigate to="/networth" replace /> },
];
