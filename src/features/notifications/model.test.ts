import { describe, expect, it } from "vitest";
import { parseNotifications } from "./model";

describe("native notification history preview", () => {
  it("flattens native vehicle groups without filtering records or changing read state", () => {
    const response = {
      payload: [
        {
          modelDesc: "Test hybrid",
          notifications: [
            {
              title: "First",
              message: "<b>Plain text</b>",
              isRead: false,
              notificationDate: "2026-11-29T00:00:00Z",
            },
          ],
        },
        {
          modelDesc: "Test EV",
          notifications: [
            { title: "Second", isRead: true },
            { message: "Third", isRead: 0 },
          ],
        },
      ],
    };
    const before = structuredClone(response);
    expect(parseNotifications(response)).toEqual([
      {
        title: "First",
        message: "<b>Plain text</b>",
        read: false,
        date: "2026-11-29T00:00:00Z",
        model: "Test hybrid",
      },
      {
        title: "Second",
        message: null,
        read: true,
        date: null,
        model: "Test EV",
      },
      {
        title: null,
        message: "Third",
        read: null,
        date: null,
        model: "Test EV",
      },
    ]);
    expect(response).toEqual(before);
  });
  it("accepts explicit native empty/null lists but rejects missing or malformed collections", () => {
    for (const value of [
      { payload: [] },
      { payload: null },
      { payload: [{ notifications: null }] },
    ])
      expect(parseNotifications(value)).toEqual([]);
    for (const value of [
      {},
      { payload: {} },
      { payload: [null] },
      { payload: [{ notifications: {} }] },
      { payload: [{ notifications: [null] }] },
    ])
      expect(() => parseNotifications(value)).toThrow();
  });
});
