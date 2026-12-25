import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { CardFrame, FlowerGlyph, FLOWER_VARIANTS } from "./flora";
import { FwFloraHero } from "./PageTop";

it("keeps each static species complete and its own gradient references intact", () => {
  const { container } = render(<>{FLOWER_VARIANTS.map(variant =>
    <FlowerGlyph key={variant} variant={variant} color="#BC2E27" color2="#D9554E" size={30} />)}</>);
  const images = Array.from(container.querySelectorAll("svg"));
  expect(images).toHaveLength(FLOWER_VARIANTS.length);
  for (const svg of images) {
    expect(svg.getAttribute("width")).toBe("30");
    expect(svg.querySelector("stop[stop-color='#BC2E27']")).not.toBeNull();
    for (const node of svg.querySelectorAll('[fill^="url("]')) {
      const id = node.getAttribute("fill").slice(5, -1);
      expect(svg.querySelector(`[id="${id}"]`)).not.toBeNull();
    }
  }
});

it("retains the four corner rotations and their opacity", () => {
  const { container } = render(<CardFrame variant="carved" opacity={0.6} />);
  const corners = Array.from(container.querySelectorAll("svg"));
  expect(corners).toHaveLength(4);
  expect(new Set(corners.map(image => image.style.transform)).size).toBe(4);
  expect(corners[0].querySelector('g[opacity="0.6"]')).not.toBeNull();
});

it("keeps simultaneous heroes independent as their colours and openings change", () => {
  const pair = openness => <>
    <FwFloraHero compactScene title="Health" bloom="camellia" colorway="blush" openness={openness} />
    <FwFloraHero compactScene title="Garden" bloom="peony" colorway="gold" />
  </>;
  const view = render(pair(1));
  const heroes = Array.from(view.container.querySelectorAll(".fw-hero"));
  const heads = heroes.map(hero => hero.querySelector("g[id^='fw-hero-head-']"));
  expect(heads[0].id).not.toBe(heads[1].id);
  for (const [index, hero] of heroes.entries()) {
    const refs = Array.from(hero.querySelectorAll("use[href]"));
    expect(refs).toHaveLength(4);
    expect(refs.every(ref => ref.getAttribute("href") === "#" + heads[index].id)).toBe(true);
  }
  const first = heads[0].closest("svg").parentElement.parentElement;
  const second = heads[1].closest("svg").parentElement.parentElement;
  expect(first.style.opacity).toBe("1");
  view.rerender(pair(0));
  expect(first.style.opacity).toBe("0");
  expect(second.style.opacity).toBe("1");
});
