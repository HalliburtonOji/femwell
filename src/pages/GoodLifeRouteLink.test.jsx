import React from "react";
import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { GoodLifeRouteLink } from "./GoodLifeRoomParts";

it("uses the app router for an exact Good life return", () => {
  render(<MemoryRouter initialEntries={["/Mirror"]}><Routes>
    <Route path="/Mirror" element={<GoodLifeRouteLink href="/Lifestyle?section=good">Back to Good life</GoodLifeRouteLink>}/>
    <Route path="/Lifestyle" element={<p>Good life arrived</p>}/>
  </Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("link", { name: "Back to Good life" }));
  expect(screen.getByText("Good life arrived")).toBeVisible();
});

it("keeps a real external source as a normal anchor", () => {
  render(<MemoryRouter><GoodLifeRouteLink href="https://publisher.example/essay">Read at source</GoodLifeRouteLink></MemoryRouter>);
  expect(screen.getByRole("link", { name: "Read at source" })).toHaveAttribute("href", "https://publisher.example/essay");
});

it("returns to the original Good life history entry and keeps a usable deep link", async () => {
  const source = "/Lifestyle?section=good";
  const state = { goodLifeReturn: { source: "/Lifestyle", room: "Kindred", topic: "family" } };
  function Origin() {
    return <p>{useLocation().key}</p>;
  }
  render(<MemoryRouter initialEntries={[{ pathname: "/Lifestyle", search: "?section=good", key: "origin" }, { pathname: "/Kindred", state }]}>
    <Routes>
      <Route path="/Kindred" element={<GoodLifeRouteLink href={source}>Back to Good life</GoodLifeRouteLink>}/>
      <Route path="/Lifestyle" element={<Origin/>}/>
    </Routes>
  </MemoryRouter>);
  const link = screen.getByRole("link", { name: "Back to Good life" });
  expect(link).toHaveAttribute("href", source + "&room=Kindred&topic=family");
  fireEvent.click(link);
  expect(await screen.findByText("origin")).toBeVisible();
});

it("ignores stale return state for a different room", () => {
  const state = { goodLifeReturn: { source: "/Lifestyle", room: "Move", topic: "rest" } };
  render(<MemoryRouter initialEntries={[{ pathname: "/Kindred", key: "room", state }]}>
    <GoodLifeRouteLink href="/Lifestyle?section=good">Back to Good life</GoodLifeRouteLink>
  </MemoryRouter>);
  expect(screen.getByRole("link")).toHaveAttribute("href", "/Lifestyle?section=good");
});
