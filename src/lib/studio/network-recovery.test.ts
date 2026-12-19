import assert from "node:assert/strict";
import { test } from "node:test";
import type { NetworkState } from "expo-network";
import { observeStudioReconnect } from "./network-recovery.ts";

function observe() {
  const initial = Promise.withResolvers<NetworkState>();
  const events: boolean[] = [];
  let emit!: (state: NetworkState) => void;
  let removed = false;
  const stop = observeStudioReconnect({
    addNetworkStateListener(listener) {
      emit = listener;
      return { remove() { removed = true; } };
    },
    getNetworkStateAsync: () => initial.promise,
  }, (first) => events.push(first));
  return { initial, events, emit, stop, removed: () => removed };
}

test("first connected event wins over a stale initial read and repeated events", async () => {
  const { initial, events, emit, stop } = observe();
  emit({ isConnected: true });
  initial.resolve({ isConnected: false });
  await initial.promise;
  emit({ isConnected: true });
  assert.deepEqual(events, [true]);
  emit({ isInternetReachable: false });
  emit({ isInternetReachable: true });
  assert.deepEqual(events, [true, false]);
  stop();
});

test("a rejected initial read leaves the listener active", async () => {
  const { initial, events, emit, stop } = observe();
  initial.reject(new Error("offline"));
  await Promise.resolve();
  emit({ isConnected: true });
  assert.deepEqual(events, [true]);
  stop();
});

test("cleanup ignores late reads and notifications", async () => {
  const { initial, events, emit, stop, removed } = observe();
  stop();
  initial.resolve({ isConnected: true });
  await initial.promise;
  emit({ isConnected: true });
  assert.ok(removed());
  assert.deepEqual(events, []);
});
