import fs from "node:fs/promises";
import path from "node:path";

export async function writeReport(reportPath, report) {
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(
    reportPath,
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );
}

export function waitForLegalNoticeStatus(page, timeout) {
  return page.waitForResponse(
    (response) => {
      if (!response.url().includes("/rpc/admin")) return false;
      try {
        return (
          response.request().postDataJSON()?.method === "legal_notice_status"
        );
      } catch {
        return false;
      }
    },
    { timeout },
  );
}
