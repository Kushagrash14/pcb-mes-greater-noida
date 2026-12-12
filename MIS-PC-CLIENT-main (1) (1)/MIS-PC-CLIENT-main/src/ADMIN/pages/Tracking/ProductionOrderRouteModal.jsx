import { useEffect, useState } from "react";
import { Alert, Button, Modal, Select, Spin, message } from "antd";
import api from "../../../services/API/api";

export default function ProductionOrderRouteModal({ record, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [lineIds, setLineIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!record) return;
    let stale = false;
    api.get(`/production-orders/${record.id}/route`)
      .then(response => {
        if (stale) return;
        const next = response.data.data;
        setData(next);
        setLineIds([...new Set(next.stages.map(stage => Number(stage.line_id)))]);
      })
      .catch(err => {
        if (!stale) setError(err.response?.data?.message || "Failed to load production route");
      })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [record]);

  const options = [...new Map((data?.availableStages || []).map(stage =>
    [Number(stage.line_id), { value: Number(stage.line_id), label: stage.line_name }]
  )).values()];
  const nameOf = id => options.find(option => option.value === id)?.label ||
    data?.stages.find(stage => Number(stage.line_id) === id)?.line_name || String(id);
  const moveLine = (index, direction) => {
    const next = [...lineIds];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    setLineIds(next);
  };
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await api.put(`/production-orders/${record.id}/route`, { lineIds });
      message.success("Production route updated");
      onSaved();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save production route");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`Production Route - ${record?.order_no || ""}`} open={!!record}
      onCancel={() => { if (!saving) onClose(); }} onOk={save} okText="Save Route"
      confirmLoading={saving} okButtonProps={{ disabled: loading || !data || !lineIds.length }}>
      {loading && <Spin />}
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      {data && <>
        <p>Select lines, then use Move up or Move down to set their order. The first line is the start line.</p>
        <Select aria-label="Production route lines" mode="multiple" style={{ width: "100%" }}
          value={lineIds} options={options} onChange={setLineIds} disabled={saving}
          placeholder="Select production lines" />
        <p><strong>{lineIds.map(nameOf).join(" \u2192 ")}</strong></p>
        {lineIds.map((id, index) => <div key={id}
          style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <span style={{ flex: 1 }}>{index + 1}. {nameOf(id)}</span>
          <Button size="small" disabled={saving || index === 0}
            onClick={() => moveLine(index, -1)}>Move up</Button>
          <Button size="small" disabled={saving || index === lineIds.length - 1}
            onClick={() => moveLine(index, 1)}>Move down</Button>
        </div>)}
        <p>Completed scans are preserved. Keep the stages through the last started stage in their current order.</p>
        <p>Missing a line? Configure it for this product in Product Stage Flow.</p>
      </>}
    </Modal>
  );
}
