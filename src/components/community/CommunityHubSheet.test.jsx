import React, { useState } from "react";
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TWIN_ENABLED } from "@/components/journal/twin/twinConfig";
import CommunityHubSheet from "./CommunityHubSheet";

// Keep the expected IDs independent of the sheet's menu data.
const destinations = [
  ["Question of the day", "qotd"],
  ["Echo Wall", "echo"],
  ["The Lounge", "lounge"],
  ["Circles", "circles"],
  ["Clubs", "clubs"],
  ["The Library", "library"],
  ["The Games Room", "games"],
  ["Love & Relationships", "love"],
  ["Money & Work", "money"],
  ["Style", "style"],
  ["The Lighter Side", "lighter"],
  ["Health", "health"],
  ["Witness", "witness"],
  ...(TWIN_ENABLED ? [["Phase Twin", "twin"]] : []),
];

function renderMenu() {
  const onSelect = vi.fn();
  const onClose = vi.fn();

  function Host() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Jump to</button>
        <CommunityHubSheet
          open={open}
          onSelect={onSelect}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        />
      </>
    );
  }

  render(<Host />);
  const opener = screen.getByRole("button", { name: "Jump to" });
  opener.focus();
  return { opener, onClose, onSelect };
}

function openMenu(opener) {
  fireEvent.click(opener);
  return within(screen.getByRole("dialog", { name: "Community menu" }));
}

it("keeps shortcuts and Escape handling inactive while closed", () => {
  const { opener, onClose, onSelect } = renderMenu();
  expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
  expect(screen.getAllByRole("button")).toEqual([opener]);
  fireEvent.keyDown(opener, { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
  expect(opener).toHaveFocus();
});

it.each(["Escape", "Close"])("returns focus to the opener on %s without selecting", async exit => {
  const { opener, onClose, onSelect } = renderMenu();
  const menu = openMenu(opener);
  const close = menu.getByRole("button", { name: "Close" });
  expect(close).toHaveFocus();
  if (exit === "Escape") {
    const clubs = menu.getByRole("button", { name: "Clubs" });
    clubs.focus();
    fireEvent.keyDown(clubs, { key: "Escape" });
  } else {
    fireEvent.click(close);
  }
  await waitFor(() => expect(opener).toHaveFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onSelect).not.toHaveBeenCalled();
});

it.each(destinations)("selects %s exactly once and closes the menu", async (label, id) => {
  const { opener, onClose, onSelect } = renderMenu();
  const menu = openMenu(opener);
  fireEvent.click(menu.getByRole("button", { name: label }));
  await waitFor(() => expect(opener).toHaveFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(id);
  expect(onClose).toHaveBeenCalledTimes(1);
});
