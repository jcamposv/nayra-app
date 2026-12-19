import type { NetworkState } from "expo-network";

/** Una notificación por reconexión, sin consultas periódicas a la red. */
export function observeStudioReconnect(
  network: Pick<typeof import("expo-network"), "addNetworkStateListener" | "getNetworkStateAsync">,
  onReconnect: (initial: boolean) => void,
  onDisconnect: () => void = () => {},
): () => void {
  let reachable: boolean | undefined;
  let receivedEvent = false;
  let stopped = false;

  const update = ({ isConnected, isInternetReachable }: NetworkState) => {
    const next = isConnected === false || isInternetReachable === false
      ? false
      : isInternetReachable ?? isConnected;
    if (stopped || next === undefined) return;
    const previous = reachable;
    reachable = next;
    if (!next && previous !== false) onDisconnect();
    if (next && previous !== true) onReconnect(previous === undefined);
  };

  const subscription = network.addNetworkStateListener((state) => {
    receivedEvent = true;
    update(state);
  });
  void network.getNetworkStateAsync().then(
    (state) => { if (!receivedEvent && !stopped) update(state); },
    () => { /* El listener todavía puede recibir cambios. */ },
  );
  return () => {
    stopped = true;
    subscription.remove();
  };
}
