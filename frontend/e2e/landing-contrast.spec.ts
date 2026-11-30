import { axe, expect, test } from "./fixtures";

test.use({ fixtureMode: "signedIn=0" });

for (const width of [393, 1440]) for (const theme of ["dark", "light"]) {
  test(`landing contrast: ${width}px ${theme}, entry and interactive states`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem("devtrace.ui.theme", value), theme);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    // Sample the actual entry timeline, including the former low-opacity failure.
    // This controls animation time, rather than delaying the test until a defect disappears.
    for (const time of [150, 250, 600]) {
      await page.evaluate(ms => document.getAnimations().forEach(animation => {
        if (animation.effect?.getComputedTiming().endTime !== Infinity) {
          animation.pause();
          animation.currentTime = ms;
        }
      }), time);
      expect(await axe(page), `entry at ${time}ms`).toEqual([]);
    }
    for (const name of ["Get started free", "View on GitHub"]) {
      const button = page.getByRole("link", { name, exact: true });
      for (const state of ["hover", "focus"] as const) {
        if (state === "hover") await button.hover();
        else {
          await page.mouse.move(0, 0);
          await button.focus();
          await expect(button).toBeFocused();
        }
        await button.evaluate(async element => {
          await Promise.all(element.getAnimations().map(animation => animation.finished));
        });
        const colors = await button.evaluate(element => {
          const style = getComputedStyle(element);
          const luminance = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3)
            .map(Number).map(value => value / 255)
            .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
            .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
          const values = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
          let ancestor: Element | null = element;
          let opacity = 1;
          while (ancestor) {
            opacity *= Number(getComputedStyle(ancestor).opacity);
            ancestor = ancestor.parentElement;
          }
          return { ratio: (values[0] + 0.05) / (values[1] + 0.05), opacity,
            background: style.backgroundColor, image: style.backgroundImage };
        });
        expect(colors.opacity).toBe(1);
        expect(colors.image).toBe("none");
        expect(colors.background).toMatch(/^rgb\(/);
        expect(colors.ratio, `${name} ${state}`).toBeGreaterThanOrEqual(4.5);
        expect(await axe(page), `${name} ${state}`).toEqual([]);
      }
    }
  });
}
