import type { FollowerOptions, FollowState } from "../follow";

export type FollowRequest =
  | {
      type: "init";
      sampleRate: number;
      options: FollowerOptions;
      port: MessagePort;
    }
  | { type: "seek"; eventId: number }
  | { type: "reset" };

export type FollowResponse = { type: "state"; state: FollowState };
