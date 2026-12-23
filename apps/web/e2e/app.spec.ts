import { expect, test } from "@playwright/test";

/**
 * End-to-end Playwright suite for Twiggy Genie Phase 7.
 * Expects both @twiggy/api (http://127.0.0.1:4000) and @twiggy/web (http://127.0.0.1:3000) running.
 */
test.describe("Twiggy Genie Phase 7 Critical Flows", () => {
  test("renders landing page, toggles dark/light mode, and navigates to discovery", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Your cravings/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Ask Genie AI/i })).toBeVisible();

    // Toggle dark -> light -> dark
    const toggle = page.getByRole("button", { name: /Switch to light mode/i });
    await toggle.click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.getByRole("button", { name: /Switch to dark mode/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("signs up, browses menu, adds safe dish, previews, places order, tracks lifecycle, updates profile, and logs out", async ({
    page,
  }) => {
    const uniqueEmail = `pw-${Date.now()}@example.com`;

    // Signup
    await page.goto("/signup");
    await page.getByLabel(/Full name/i).fill("Playwright User");
    await page.getByLabel(/Email/i).fill(uniqueEmail);
    await page.getByLabel(/Password/i).fill("Playwright!123");
    await page.getByLabel(/Default budget/i).fill("1500");
    await page.getByRole("button", { name: /Create account/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // Restaurants discovery & detail menu
    await page.goto("/restaurants");
    await expect(page.getByRole("heading", { name: "Restaurants" })).toBeVisible();
    await page.goto("/restaurants/R001");
    await expect(page.getByRole("heading", { name: /Chaat Hub 1/i })).toBeVisible();

    // Filter veg and add first available dish
    await page.getByLabel("Filter by diet type").selectOption("veg");
    const addBtn = page.getByRole("button", { name: /^Add$/i }).first();
    await addBtn.click();

    // Live cart drawer opens
    await expect(page.getByRole("dialog", { name: /Live shopping cart/i })).toBeVisible();
    await page.getByRole("link", { name: /Preview order/i }).click();
    await expect(page).toHaveURL(/\/preview/);
    await expect(page.getByText(/Verified preview/i)).toBeVisible();

    // Confirm and place order
    await page.getByRole("button", { name: /Confirm & place/i }).click();
    await expect(page).toHaveURL(/\/orders\/[0-9a-f-]+/);
    await expect(page.getByText("PLACED").first()).toBeVisible();

    // Advance order via controlled simulator
    await page.getByRole("button", { name: /Advance status/i }).click();
    await expect(page.getByText("ACCEPTED").first()).toBeVisible();

    // Update profile
    await page.goto("/profile");
    await page.getByLabel(/^Name$/i).fill("Playwright Updated");
    await page.getByRole("button", { name: /Save changes/i }).click();
    await expect(page.getByText(/Profile updated/i)).toBeVisible();

    // Security settings & logout
    await page.goto("/security");
    await page.getByRole("button", { name: /Sign out & revoke session/i }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});
