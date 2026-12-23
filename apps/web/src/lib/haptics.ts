import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

/** A light tap on phones; nothing in the browser. */
export function tapHaptic() {
  if (Capacitor.isNativePlatform()) {
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
  }
}

/** The double tap of a finished job. */
export function successHaptic() {
  if (Capacitor.isNativePlatform()) {
    void Haptics.notification({ type: NotificationType.Success }).catch(
      () => {},
    );
  }
}
