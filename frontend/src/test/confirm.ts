import { fireEvent, screen, waitFor, within } from "@testing-library/react";

/**
 * Answers the confirmation dialog that replaced `window.confirm` (lib/confirm.ts). `accept` clicks the confirming
 * action (the dialog's last button); otherwise the Cancel button (first). Waits for the dialog to close.
 */
export async function answerConfirm(accept: boolean) {
  const dialog = await screen.findByRole("alertdialog");
  const buttons = within(dialog).getAllByRole("button");
  fireEvent.click(accept ? buttons.at(-1)! : buttons[0]);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
}

/** Opens the account menu in the shell header and chooses Sign out. */
export async function signOut() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Account" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
}
