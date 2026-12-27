import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Exercise the shipped browser script against a fresh window for each check.
export function readYoyoosunCustomerConfigExample() {
  const example = new URL(
    "../../../config/customers/yoyoosun/customer-config.example.js",
    import.meta.url,
  );
  const window = {};
  runInNewContext(readFileSync(example, "utf8"), { window }, {
    filename: example.href,
    timeout: 1000,
  });
  return window.__PLUSH_ERP_CUSTOMER_CONFIG__;
}
