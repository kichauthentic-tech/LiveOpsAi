import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Pager, usePaged, type Paged } from "../src/components/common/Pager";

const seen = (n: number, size: number): Paged<number> => {
  let got!: Paged<number>;
  const P = () => { got = usePaged(Array.from({ length: n }, (_, i) => i), size); return null; };
  renderToStaticMarkup(React.createElement(P));
  return got;
};
const html = (page: number, pages: number, total: number) => renderToStaticMarkup(React.createElement(Pager, { of: { page, pages, size: 10, total, go: () => {} }, label: "Creator" }));

test("chỉ đưa ra một trang, danh sách rỗng vẫn là một trang", () => {
  expect(seen(72, 10)).toMatchObject({ rows: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], page: 0, pages: 8, total: 72 });
  expect(seen(0, 10)).toMatchObject({ rows: [], pages: 1 });
});
test("vừa một trang thì không hiện nút; trang cuối đếm đúng", () => {
  expect(html(0, 1, 10)).toBe("");
  expect(html(7, 8, 72)).toContain("71–72 trong 72");
});
