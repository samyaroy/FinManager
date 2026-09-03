import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/ui/primitives/Tooltip";
import { FYProvider } from "@/app/FYProvider";
import { routes } from "@/routes";

/**
 * Smoke tests against the real route table and the real fixture layer — no
 * mocked hooks, so a broken query, parser or registry entry fails here.
 */
function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <QueryClientProvider client={queryClient}>
      <FYProvider>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </FYProvider>
    </QueryClientProvider>,
  );
}

describe("net worth mode", () => {
  it("renders the overview with the hero figure and the rail", async () => {
    renderAt("/networth");

    expect(await screen.findByText("Investable net worth")).toBeInTheDocument();

    // The rail lists every category group.
    const rail = await screen.findByRole("navigation", { name: "Categories" });
    expect(within(rail).getByText("Mutual funds")).toBeInTheDocument();
    expect(within(rail).getByText("Vehicles")).toBeInTheDocument();
    expect(within(rail).getByText("Credit cards")).toBeInTheDocument();

    // Figures group in the Indian style — a 3-digit tail preceded by 2-digit
    // groups (₹1,08,52,000), never the western ₹10,852,000.
    const indianGrouping = /^₹\d{1,2}(,\d{2})+,\d{3}$/;
    await waitFor(() => {
      expect(screen.getAllByText(indianGrouping).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/^₹\d{1,3}(,\d{3}){2,}$/)).not.toBeInTheDocument();
  });

  it("shows the drift chart and names the rebalance amount", async () => {
    renderAt("/networth");
    expect(await screen.findByText("Allocation drift")).toBeInTheDocument();
    expect(
      await screen.findByText(/A full rebalance would move/),
    ).toBeInTheDocument();
  });

  it("surfaces attention items derived from the data", async () => {
    renderAt("/networth");
    expect(await screen.findByText("Needs attention")).toBeInTheDocument();
    expect(await screen.findByText(/below floor/i)).toBeInTheDocument();
  });

  it("groups holdings by asset class and names each source", async () => {
    renderAt("/networth/holdings");
    expect(await screen.findByText("Equity")).toBeInTheDocument();
    expect(await screen.findByText(/CoinGecko · live/)).toBeInTheDocument();
  });

  it("produces the blended average cost a per-broker sheet cannot", async () => {
    renderAt("/networth/brokers");
    expect(await screen.findByText("Split positions")).toBeInTheDocument();
    expect(await screen.findAllByText("Blended")).not.toHaveLength(0);
  });
});

describe("category pages", () => {
  it("renders a targeted category with its weight-vs-target bar", async () => {
    renderAt("/networth/category/mutual-funds");
    expect(await screen.findByRole("heading", { name: "Mutual funds" })).toBeInTheDocument();
    expect(await screen.findByText("Weight vs target")).toBeInTheDocument();
    expect(await screen.findByText(/By scheme category/)).toBeInTheDocument();
  });

  it("gives an untargeted category a stated reason instead of a drift bar", async () => {
    renderAt("/networth/category/vehicles");
    expect(await screen.findByRole("heading", { name: "Vehicles" })).toBeInTheDocument();
    expect(await screen.findByText("No target")).toBeInTheDocument();
    expect(screen.queryByText("Weight vs target")).not.toBeInTheDocument();
    expect(
      await screen.findByText(/Depreciating — excluded from the allocation denominator/),
    ).toBeInTheDocument();
  });

  it("computes observations from the rows", async () => {
    renderAt("/networth/category/deposits");
    expect(await screen.findByText("Observations")).toBeInTheDocument();
    expect(await screen.findByText(/deposits have matured/)).toBeInTheDocument();
  });

  it("offers a resolve action rather than a blank ISIN cell", async () => {
    renderAt("/networth/category/equity-indian");
    const resolvers = await screen.findAllByRole("button", { name: "resolve" });
    expect(resolvers.length).toBeGreaterThan(0);
  });

  it("redirects an unknown category to the overview", async () => {
    renderAt("/networth/category/does-not-exist");
    expect(await screen.findByText("Investable net worth")).toBeInTheDocument();
  });
});

describe("balances", () => {
  it("adds a savings account from the balances page", async () => {
    const user = userEvent.setup();
    renderAt("/networth/balances");
    await screen.findByRole("heading", { name: "Balances" });

    await user.click(screen.getByRole("button", { name: /add savings account/i }));
    const dialog = screen.getByRole("dialog", { name: "Add savings account" });
    await user.type(within(dialog).getByPlaceholderText("HDFC Bank"), "Test Bank");
    await user.type(within(dialog).getByPlaceholderText("Emergency fund"), "New savings");
    await user.click(within(dialog).getByRole("button", { name: "Add account" }));

    expect(await screen.findByText("New savings")).toBeInTheDocument();
  });
});

describe("income mode", () => {
  it("renders the FY summary and defaults the blur on", async () => {
    renderAt("/income");
    expect(await screen.findByText(/summary$/)).toBeInTheDocument();
    await waitFor(() => expect(document.body.dataset.blur).toBe("on"));
  });

  it("tags every log entry with its origin", async () => {
    renderAt("/income/log");
    expect(await screen.findByText("Income log")).toBeInTheDocument();
    expect(await screen.findAllByText("auto")).not.toHaveLength(0);
    expect(await screen.findAllByText("manual")).not.toHaveLength(0);
  });

  it("labels Schedule FA as running on the calendar year", async () => {
    renderAt("/income/tax");
    expect(await screen.findByText("Foreign asset disclosure")).toBeInTheDocument();
    expect(
      await screen.findByText(/calendar year \d{4} \(1 Jan – 31 Dec\), not the financial year/),
    ).toBeInTheDocument();
  });

  it("shows the advance tax ladder at 15/45/75/100%", async () => {
    renderAt("/income/tax");
    expect(await screen.findByText("Advance tax ladder")).toBeInTheDocument();
    for (const pct of [15, 45, 75, 100]) {
      expect(await screen.findByText(new RegExp(`cumulative ${pct}%`))).toBeInTheDocument();
    }
  });
});

describe("chrome", () => {
  it("groups the mode switch beside the blur control", async () => {
    renderAt("/networth");
    await screen.findByText("Investable net worth");
    const modeSwitch = screen.getByRole("radiogroup", {
      name: "Switch between net worth and income",
    });
    const controls = modeSwitch.parentElement;
    expect(controls).toContainElement(screen.getByRole("button", { name: /blur/i }));
  });

  it("switches modes and swaps the rail", async () => {
    const user = userEvent.setup();
    renderAt("/networth");
    await screen.findByText("Investable net worth");

    await user.click(screen.getByRole("radio", { name: "Income" }));

    expect(await screen.findByRole("navigation", { name: "Income breakdown" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Categories" })).not.toBeInTheDocument();
  });

  it("toggles the privacy blur", async () => {
    const user = userEvent.setup();
    renderAt("/networth");
    await screen.findByText("Investable net worth");

    await waitFor(() => expect(document.body.dataset.blur).toBe("off"));
    await user.click(screen.getByRole("button", { name: /blur/i }));
    await waitFor(() => expect(document.body.dataset.blur).toBe("on"));
  });

  it("names every source and the FX rates in the freshness bar", async () => {
    renderAt("/networth");
    expect(await screen.findByText("NSE & NASDAQ")).toBeInTheDocument();
    expect(await screen.findByText("AMFI NAV")).toBeInTheDocument();
    expect(await screen.findByText(/USD ₹88\.42/)).toBeInTheDocument();
  });
});
