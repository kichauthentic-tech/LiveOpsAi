import React from "react";

// Hiện câu trả lời của trợ lý (Hỏi số liệu ở Phòng Điều Hành cũ đã xoá 15/12 cùng chế độ "Cả tháng";
// còn lại bộ vẽ câu trả lời — dùng cho trợ lý lịch ở Điều Phối).

const bold = (body: string) => body.split(/\*\*(.+?)\*\*/g).map((p, j) => (j % 2 ? <b key={j}>{p}</b> : <React.Fragment key={j}>{p}</React.Fragment>));
const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const isTableLine = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const isTableRule = (line: string) => isTableLine(line) && cellsOf(line).every((c) => /^:?-{2,}:?$/.test(c));

/** Hiện câu trả lời: **đậm**, dòng gạch đầu dòng ("* ", "- ") và bảng dạng `| a | b |` (trợ lý lịch trả bảng đề xuất). Dựng thành phần React (không chèn HTML) nên an toàn. */
export function Answer({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isTableLine(line)) {
      let j = i;
      while (j < lines.length && isTableLine(lines[j])) j++;
      const rows = lines.slice(i, j).filter((l) => !isTableRule(l)).map(cellsOf);
      const [head, ...body] = rows;
      if (!head) continue;
      out.push(
        <div key={i} className="my-1 overflow-x-auto">
          <table className="text-xs border-collapse">
            <thead><tr>{head.map((c, k) => <th key={k} className="text-left font-bold px-2 py-1 border-b border-[var(--border)] whitespace-nowrap">{bold(c)}</th>)}</tr></thead>
            <tbody>{body.map((r, k) => <tr key={k}>{r.map((c, n) => <td key={n} className="px-2 py-1 border-b border-[var(--border)] align-top">{bold(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      i = j - 1;
      continue;
    }
    const bullet = /^\s*[*-]\s+/.test(line);
    out.push(
      <div key={i} className={bullet ? "pl-4 -indent-3" : undefined}>
        {bullet && "• "}
        {bold(line.replace(/^\s*[*-]\s+/, ""))}
        {line.trim() === "" && "\u00a0"}
      </div>
    );
  }
  return <>{out}</>;
}
