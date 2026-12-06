import { describe, expect, it } from "vitest";
import { allowRequest } from "../lib/rate-limit";

describe("per-IP rate limit", () => {
  it("allows RATE_LIMIT_PER_MINUTE requests a minute, then resets", () => {
    process.env.RATE_LIMIT_PER_MINUTE = "3";
    try {
      const t = 1_000_000;
      expect([1, 2, 3, 4].map((i) => allowRequest("192.0.2.1", t + i))).toEqual([true, true, true, false]);
      expect(allowRequest("192.0.2.2", t)).toBe(true); // other IPs are separate
      expect(allowRequest("192.0.2.1", t + 60_001)).toBe(true);
    } finally {
      delete process.env.RATE_LIMIT_PER_MINUTE;
    }
  });
});
