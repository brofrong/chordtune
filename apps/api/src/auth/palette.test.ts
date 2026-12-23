import { describe, expect, test } from "bun:test";

import { createTestAuth } from "../test/auth";

describe("the colour scheme of an account", () => {
  test("is unset at first, then follows the user", async () => {
    const t = await createTestAuth();
    const { headers } = await t.signIn("vasya@test.local");
    const palette = async () =>
      (await t.auth.api.getSession({ headers }))?.user.palette ?? null;

    expect(await palette()).toBeNull();
    await t.auth.api.updateUser({ body: { palette: "rose" }, headers });
    expect(await palette()).toBe("rose");
  });

  test("rejects a scheme the site does not have", async () => {
    const t = await createTestAuth();
    const { headers } = await t.signIn("vasya@test.local");
    await expect(
      t.auth.api.updateUser({ body: { palette: "neon" }, headers }),
    ).rejects.toThrow();
  });
});
