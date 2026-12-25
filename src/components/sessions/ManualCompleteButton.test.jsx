import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import ManualCompleteButton from "./ManualCompleteButton";

vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    functions: { invoke: vi.fn() },
    entities: { ContentHistory: { update: vi.fn(), filter: vi.fn() } },
  },
}));

const user = { id: "a" };
const item = { id: "walk" };
const record = { id: "record", user_id: user.id, content_id: item.id, is_deleted: false };

describe("Session log", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    base44.auth.me.mockResolvedValue(user);
  });

  it.each([null, { ...record, user_id: "b" }, { ...record, content_id: "other" }])(
    "allows retry after an unconfirmed completion %j", async receipt => {
      base44.functions.invoke.mockResolvedValue({ data: { success: true, record: receipt } });
      const done = vi.fn();
      render(<ManualCompleteButton user={user} item={item} onDone={done} />);
      fireEvent.click(screen.getByText("Mark as Complete"));
      await screen.findByRole("alert");
      expect(screen.getByText("Mark as Complete")).toBeEnabled();
      expect(done).not.toHaveBeenCalled();
    },
  );

  it("keeps undo available until deletion is confirmed", async () => {
    base44.functions.invoke.mockResolvedValue({ data: { success: true, record } });
    base44.entities.ContentHistory.filter.mockResolvedValueOnce([record])
      .mockResolvedValueOnce([record]).mockResolvedValueOnce([{ ...record, is_deleted:true }]);
    base44.entities.ContentHistory.update.mockResolvedValueOnce(record)
      .mockResolvedValueOnce({ ...record, is_deleted: true });
    render(<ManualCompleteButton user={user} item={item} />);
    fireEvent.click(screen.getByText("Mark as Complete"));
    fireEvent.click(await screen.findByText("Undo"));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("Undo"));
    await screen.findByText("Mark as Complete");
    expect(base44.entities.ContentHistory.update).toHaveBeenLastCalledWith(record.id, { is_deleted: true });
  });

  it("checks a previously saved undo again without a second mutation", async () => {
    base44.functions.invoke.mockResolvedValue({ data: { success: true, record } });
    const history = base44.entities.ContentHistory;
    history.filter.mockResolvedValueOnce([record]).mockResolvedValueOnce([record])
      .mockResolvedValueOnce([{ ...record, is_deleted:true }]);
    history.update.mockResolvedValue({ ...record, is_deleted:true });
    render(<ManualCompleteButton user={user} item={item} />);
    fireEvent.click(screen.getByText("Mark as Complete"));
    fireEvent.click(await screen.findByText("Undo"));
    expect(await screen.findByRole("alert")).toBeVisible();
    fireEvent.click(screen.getByText("Undo"));
    await screen.findByText("Mark as Complete");
    expect(history.update).toHaveBeenCalledTimes(1);
  });
});
