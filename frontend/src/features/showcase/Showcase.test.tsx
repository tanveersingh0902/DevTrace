import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes, SHOWCASE_PATH } from "../../app/AppRoutes";

describe("design-system showcase", () => {
  it("renders every component section at the internal route without a session", async () => {
    render(<MemoryRouter initialEntries={[SHOWCASE_PATH]}><AppRoutes/></MemoryRouter>);
    expect(await screen.findByRole("heading", { level: 1, name: "Design system showcase" })).toBeInTheDocument();
    for (const title of ["Foundations", "Live contrast", "Buttons", "Inputs", "Badges and status", "Cards", "Alerts", "Tabs",
      "Dialogs and sheets", "Dropdown menus and tooltips", "Tables", "Skeletons", "Notifications", "Motion and focus"])
      expect(screen.getByRole("heading", { level: 2, name: title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Theme:/ })).toBeInTheDocument();
    expect(screen.queryByText("Sign in to DevTrace")).toBeNull();
  });
});
