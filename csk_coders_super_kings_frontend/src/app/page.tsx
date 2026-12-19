import OverviewDashboardPage from "./view";

// Signed-in screens load their data in the browser after the session check (showing the
// workspace loader meanwhile), so navigations into them aren't expected to be instant.
export const instant = false;

export default function Page() {
  return <OverviewDashboardPage />;
}
