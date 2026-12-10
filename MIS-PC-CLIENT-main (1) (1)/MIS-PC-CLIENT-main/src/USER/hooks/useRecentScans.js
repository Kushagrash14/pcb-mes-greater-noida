
import { useCallback, useEffect, useRef, useState } from "react";
import { notification } from "antd";
import api from "../../services/API/api";

export default function useRecentScans({
  user,
  productId,
  productionOrderId,
}) {
  const [recentScans, setRecentScans] = useState([]);
  const requestSequenceRef = useRef(0);
  const inFlightKeyRef = useRef(null);

  const factoryId = user?.factory?.id;
  const lineId = user?.line?.id;
  const stageId = user?.stage?.id;

  const fetchLatestScans = useCallback(async () => {
    if (
      !factoryId ||
      !lineId ||
      !stageId ||
      !productId ||
      !productionOrderId
    ) {
      requestSequenceRef.current += 1;
      inFlightKeyRef.current = null;
      setRecentScans([]);
      return;
    }

    const queryKey = `${factoryId}:${productId}:${lineId}:${stageId}:${productionOrderId}`;
    if (inFlightKeyRef.current === queryKey) return;
    inFlightKeyRef.current = queryKey;
    const requestSequence = ++requestSequenceRef.current;

    try {
      const res = await api.get(
        `/scan-history/latest-scans/${factoryId}/${productId}/${lineId}/${stageId}/${productionOrderId}`
      );

      if (requestSequence === requestSequenceRef.current) {
        const rows = res?.data?.data ?? [];
        setRecentScans(Array.isArray(rows) ? rows : []);
      }
    } catch (err) {
      if (requestSequence !== requestSequenceRef.current) return;
      setRecentScans([]);

      notification.error({
        message: "Failed to load latest scans",
        description:
          err?.response?.data?.message ||
          "Could not fetch the latest scans for this production order.",
        placement: "topRight",
      });
    } finally {
      if (requestSequence === requestSequenceRef.current) {
        inFlightKeyRef.current = null;
      }
    }
  }, [
    factoryId,
    lineId,
    stageId,
    productId,
    productionOrderId,
  ]);

  useEffect(() => {
    fetchLatestScans();

    // Keep the right-side scan list current if another station records scans
    // against the same order, and recover automatically from a transient fetch
    // that happens immediately after a successful scan.
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") fetchLatestScans();
    }, 15000);
    const refreshOnFocus = () => fetchLatestScans();
    window.addEventListener("focus", refreshOnFocus);

    return () => {
      window.clearInterval(refreshTimer);
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, [fetchLatestScans]);

  return {
    recentScans,
    setRecentScans,
    fetchLatestScans,
  };
}
